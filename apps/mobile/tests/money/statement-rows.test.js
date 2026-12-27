// Statements of different banks turn into the same list of expenses and incomes.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { at } = require('../helpers/dates');
const { utf8 } = require('../helpers/files');

const app = createApp();
const { readTable } = app.load('features/money/import/read-table.ts');
const { guessLayout } = app.load('features/money/import/statement-columns.ts');
const { parseStatementRows } = app.load('features/money/import/statement-rows.ts');
const values = app.load('features/money/import/statement-values.ts');
const { parseMonobankTable } = app.load('features/money/import/monobank.ts');

const tableOf = (text) => readTable(utf8(text)).rows;

function read(text) {
    const table = tableOf(text);
    const { layout, doubts } = guessLayout(table);
    const { rows, skipped, declined } = parseStatementRows(table, layout);
    return { doubts, skipped, declined, rows };
}

/** Rows in short: [day, amount with a sign, currency, description]. */
const brief = ({ rows }) =>
    rows.map(({ day, kind, amount, currency, description }) => [day, kind === 'expense' ? -amount : amount, currency, description]);

describe('layouts of different banks', () => {
    test('one column with a sign, a purchase in another currency', () => {
        const result = read(
            'Виписка за період 01.12.2026 - 31.12.2026\n' +
                'Дата;Категорія;Картка;Опис операції;Сума в валюті картки;Валюта картки;Сума в валюті транзакції;Валюта транзакції;Залишок на кінець періоду;Валюта залишку\n' +
                '01.12.2026 10:15:00;Продукти;5168 **** 1111;Магазин;-120.5;UAH;120.5;UAH;1000;UAH\n' +
                '02.12.2026 09:00:00;Перекази;5168 **** 1111;Від друга;500;UAH;500;UAH;1500;UAH\n' +
                '03.12.2026 09:30:00;Кафе;5168 **** 1111;Paris;-450;UAH;10;EUR;1050;UAH\n',
        );
        assert.deepEqual(brief(result), [
            ['2026-12-01', -12050, 'UAH', 'Магазин'],
            ['2026-12-02', 50000, 'UAH', 'Від друга'],
            ['2026-12-03', -45000, 'UAH', 'Paris'],
        ]);
        assert.deepEqual(result.rows.map(({ original }) => original), [null, null, { amount: 1000, currency: 'EUR' }]);
        assert.deepEqual(result.rows.map(({ bankCategory }) => bankCategory), ['Продукти', 'Перекази', 'Кафе']);
        assert.equal(result.rows[0].at, at('2026-12-01 10:15'));
        assert.deepEqual(result.doubts, []);
    });

    test('separate columns for debit and credit; the total line is not an operation', () => {
        const result = read(
            'Дата операції;Час;Призначення платежу;Дебет;Кредит;Залишок\n' +
                '01.12.2026;10:15;Кава;85,00;;915,00\n' +
                '02.12.2026;11:00;Зарплата;;20 000,00;20 915,00\n' +
                'Всього;;;85,00;20 000,00;\n',
        );
        assert.deepEqual(brief(result), [
            ['2026-12-01', -8500, 'UAH', 'Кава'],
            ['2026-12-02', 2000000, 'UAH', 'Зарплата'],
        ]);
        assert.equal(result.skipped, 0);
        assert.equal(result.rows[0].at, at('2026-12-01 10:15'));
    });

    test('a column with the type of operation, American dates', () => {
        const result = read(
            'Date,Type,Description,Amount,Currency\n' +
                '12/31/2026,Debit,Shop,"1,250.00",USD\n' +
                '12/05/2026,Credit,Refund,5.00,USD\n',
        );
        assert.deepEqual(brief(result), [
            ['2026-12-31', -125000, 'USD', 'Shop'],
            ['2026-12-05', 500, 'USD', 'Refund'],
        ]);
    });

    test('no names of columns', () => {
        assert.deepEqual(brief(read('01.12.2026;Магазин на розі;-10,00\n02.12.2026;Повернення;20,00')), [
            ['2026-12-01', -1000, 'UAH', 'Магазин на розі'],
            ['2026-12-02', 2000, 'UAH', 'Повернення'],
        ]);
    });

    test('all amounts are positive: they count as expenses, and the user is asked', () => {
        const result = read('Дата;Опис;Сума\n01.12.2026;А;10,00\n02.12.2026;Б;20,00');
        assert.deepEqual(brief(result).map(([, amount]) => amount), [-1000, -2000]);
        assert.deepEqual(result.doubts, ['signs']);
    });
});

test('declined operations do not count, unreadable ones are reported', () => {
    const result = read(
        'Дата;Опис;Сума;Статус\n' +
            '01.12.2026;А;-10,00;Успішно\n' +
            '01.12.2026;Б;-5,00;Відхилено\n' +
            ';В;-7,00;Успішно\n' +
            '02.12.2026;Г;xx;Успішно',
    );
    assert.deepEqual(brief(result), [['2026-12-01', -1000, 'UAH', 'А']]);
    assert.deepEqual([result.skipped, result.declined], [2, 1]);
});

describe('fingerprints', () => {
    // They are stored in the database of every user. If they change, the same statement will be imported twice.
    test('of an ordinary statement stay the same; equal purchases differ', () => {
        const { rows } = read('Дата;Опис;Сума\n01.12.2026;Кава;-10,00\n01.12.2026;Кава;-10,00\n02.12.2026;Сир;20,00');
        const coffee = `stmt|2026-12-01|${at('2026-12-01')}|UAH|-1000|Кава`;
        assert.deepEqual(rows.map(({ fingerprint }) => fingerprint), [
            coffee,
            `${coffee}|1`,
            `stmt|2026-12-02|${at('2026-12-02')}|UAH|2000|Сир`,
        ]);
    });

    test('of a monobank statement stay the same', () => {
        const result = parseMonobankTable(
            tableOf(
                '"Дата i час операції","Деталі операції",MCC,"Сума в валюті картки (UAH)","Сума в валюті операції",Валюта\n' +
                    '"24.11.2026 15:46:33","Магазин, ""Л""",5411,-45.34,-1.00,EUR\n' +
                    '"25.11.2026 10:00:00",Перевірка картки,5411,0.00,0.00,UAH\n',
            ),
        );
        assert.equal(result.ok, true);
        assert.deepEqual(result.rows, [
            {
                kind: 'expense',
                amount: 4534,
                original: { amount: 100, currency: 'EUR' },
                day: '2026-11-24',
                at: at('2026-11-24 15:46') + 33_000,
                description: 'Магазин, "Л"',
                mcc: 5411,
                bankCategory: null,
                fingerprint: 'mono|24.11.2026 15:46:33|-4534|Магазин, "Л"',
            },
        ]);
    });
});

describe('amounts and dates in any notation', () => {
    test('amounts', () => {
        const AMOUNTS = {
            '-120,50': -12050,
            '1 234,50 грн': 123450,
            '(1,234.50)': -123450,
            '120.50-': -12050,
            '−5': -500,
            '-₴85.5': -8550,
            '1.234.567,89': 123456789,
            'UAH -10.00': -1000,
            '$1,234.5': 123450,
            "1'000.10": 100010,
            '0.00': 0,
            '12.3.4x': null,
            '—': null,
            '': null,
        };
        for (const [text, expected] of Object.entries(AMOUNTS)) {
            assert.equal(values.parseStatementAmount(text, values.detectDecimalSign([text])), expected, text);
        }
        // Three digits after the dot are cents or thousands: the rest of the column tells which.
        assert.equal(values.parseStatementAmount('1.500', ','), 150000);
    });

    test('dates', () => {
        const DATES = {
            '31.12.2026 10:15': '2026-12-31',
            '2026-12-31T10:15:07': '2026-12-31',
            '31/12/26': '2026-12-31',
            '1 грудня 2026': '2026-12-01',
            'Dec 1, 2026': '2026-12-01',
            '10:15 31.12.2026': '2026-12-31',
            '31.02.2026': undefined,
            '12.5': undefined,
            абв: undefined,
        };
        for (const [text, expected] of Object.entries(DATES)) {
            assert.equal(values.parseStatementDate(text, 'dmy')?.day, expected, text);
        }
    });
});

describe('a remembered format', () => {
    let formats;
    let fresh;
    beforeEach(() => {
        fresh = createApp();
        formats = fresh.load('features/money/import/statement-format.ts');
    });

    test('opens the next statement of the same bank the way the user confirmed', async () => {
        const first = tableOf('Дата;Опис;Сума\n01.12.2026;Таємна покупка;10,00');
        const layout = { ...guessLayout(first).layout, amountMode: 'signed' };
        assert.equal(await formats.findStatementFormat(first), null);
        await formats.saveStatementFormat(first, layout);

        const next = tableOf('Виписка за січень\nДата;Опис;Сума\n05.01.2027;Інше;20,00');
        assert.deepEqual(await formats.findStatementFormat(next), { ...layout, headerIndex: 1 });
        assert.equal(await formats.findStatementFormat(tableOf('Дата;Сума\n05.01.2027;20,00')), null);
        assert.ok(![...fresh.storage.values()].join().includes('Таємна'), 'operations are not stored with the format');
    });
});
