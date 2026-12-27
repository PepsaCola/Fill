// Opening a statement file: any encoding, any separator, Excel. The result is always a table of texts.
const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const { strToU8, zipSync } = require('fflate');

const { createApp } = require('../helpers/app');
const { excelDate, utf16, utf8, windows1251, xlsx } = require('../helpers/files');

const { readTable } = createApp().load('features/money/import/read-table.ts');

const rowsOf = (bytes) => {
    const result = readTable(bytes);
    assert.ok(result.ok, result.error);
    return result.rows;
};

describe('text files', () => {
    const TEXT = 'Дата;Опис;Сума\r\n01.12.2026;Їжа, ґанок;-120,50\r\n02.12.2026;"ТОВ ""Є""; Київ";1 500,00\r\n';
    const TABLE = [
        ['Дата', 'Опис', 'Сума'],
        ['01.12.2026', 'Їжа, ґанок', '-120,50'],
        ['02.12.2026', 'ТОВ "Є"; Київ', '1 500,00'],
    ];
    const ENCODINGS = {
        'UTF-8': utf8(TEXT),
        'UTF-8 with a mark': utf8(`\ufeff${TEXT}`),
        'Windows-1251': windows1251(TEXT),
        'UTF-16': utf16(TEXT),
        'UTF-16, big endian': utf16(TEXT, { isBigEndian: true }),
    };
    for (const [name, bytes] of Object.entries(ENCODINGS)) {
        test(name, () => assert.deepEqual(rowsOf(bytes), TABLE));
    }

    test('the separator is found even under a title with commas', () => {
        assert.deepEqual(rowsOf(utf8('Виписка, картка, рахунок, період\nДата;Сума\n1;2,5\n2;3,5')), [
            ['Виписка, картка, рахунок, період'],
            ['Дата', 'Сума'],
            ['1', '2,5'],
            ['2', '3,5'],
        ]);
        assert.deepEqual(rowsOf(utf8('A\tB\n1,5\t2')), [['A', 'B'], ['1,5', '2']]);
    });

    test('the separator hint from Excel is not data', () => {
        assert.deepEqual(rowsOf(utf8('sep=;\r\nA;B\r\n1,5;2,5')), [['A', 'B'], ['1,5', '2,5']]);
    });

    test('a lonely quote does not swallow the rest of the file', () => {
        assert.deepEqual(rowsOf(utf8('A,B\nТОВ "Назва,5\nінше,6')), [['A', 'B'], ['ТОВ "Назва', '5'], ['інше', '6']]);
    });
});

describe('Excel', () => {
    test('dates, numbers and skipped cells; the biggest sheet is taken', () => {
        const file = xlsx(
            [['Довідка']],
            [
                ['Дата', 'Категорія', 'Опис', 'Сума'],
                [excelDate(2026, 12, 1, 10, 15), '', 'Кава & "Ко" <Київ>', -120.55000000000001],
                [excelDate(2026, 12, 2), 'Продукти', 'Сир', -85],
            ],
        );
        assert.deepEqual(rowsOf(file), [
            ['Дата', 'Категорія', 'Опис', 'Сума'],
            ['01.12.2026 10:15:00', '', 'Кава & "Ко" <Київ>', '-120.55'],
            ['02.12.2026', 'Продукти', 'Сир', '-85'],
        ]);
    });
});

test('a file that cannot be read gives a clear answer instead of a crash', () => {
    const FILES = {
        PDF: [utf8('%PDF-1.7'), /PDF поки не підтримується/],
        'old Excel': [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]), /старий формат Excel/],
        'web page': [utf8('<html><table>'), /лише схожий на Excel/],
        empty: [utf8(''), /немає даних/],
        'damaged archive': [new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9]), /пошкоджено/],
        'other archive': [zipSync({ 'a.txt': strToU8('x') }), /архів, а не таблиця/],
    };
    for (const [name, [bytes, message]] of Object.entries(FILES)) {
        const result = readTable(bytes);
        assert.equal(result.ok, false, name);
        assert.match(result.error, message, name);
    }
});
