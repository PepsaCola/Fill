// Saving a statement: no doubles, right categories, right currency, and nothing about it leaves the device.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { at, setNow } = require('../helpers/dates');

let app;
let repo;
let money;

beforeEach(() => {
    setNow('2027-01-15 12:00');
    app = createApp();
    repo = app.load('features/money/import/import-repo.ts');
    money = app.load('features/money/money-repo.ts');
});

const operation = (day, amount, description, extra) => ({
    kind: 'expense',
    amount,
    original: null,
    day,
    at: at(`${day} 10:00`),
    description,
    mcc: null,
    bankCategory: null,
    fingerprint: `${day}|${amount}|${description}`,
    categoryId: null,
    ...extra,
});

const stored = async () => (await money.listEntries('2026-01-01', '2027-12-31')).map(({ day, amount, note }) => [day, amount, note]);

describe('doubles', () => {
    test('a statement imported twice, and then one that overlaps with it', async () => {
        const december = [operation('2026-12-01', 1000, 'Coffee'), operation('2026-12-02', 2000, 'Cheese')];
        assert.equal(await repo.addImportedEntries(december), 2);
        assert.equal(await repo.addImportedEntries(december), 0);
        assert.equal(await repo.addImportedEntries([december[1], operation('2026-12-03', 3000, 'Bread')]), 1);
        assert.deepEqual(await stored(), [
            ['2026-12-03', 3000, 'Bread'],
            ['2026-12-02', 2000, 'Cheese'],
            ['2026-12-01', 1000, 'Coffee'],
        ]);
        const keys = [...december.map(({ fingerprint }) => fingerprint), 'new'];
        assert.deepEqual([...(await repo.findImportedKeys(keys))].sort(), keys.slice(0, 2));
    });

    test('if something fails, nothing is saved', async () => {
        const broken = operation('2026-12-02', 2000, 'Broken', { categoryId: 9999 });
        await assert.rejects(repo.addImportedEntries([operation('2026-12-01', 1000, 'Coffee'), broken]));
        assert.deepEqual(await stored(), []);
    });

    /** Subscriptions for $5 whose payment Fill has just recorded itself. */
    const recordSubscriptions = async (...titles) => {
        const subscriptions = app.load('features/money/subscriptions.ts');
        for (const title of titles) {
            await subscriptions.addSubscription({
                title,
                amount: 500,
                currency: 'USD',
                period: 'month',
                startDay: '2027-01-15',
                badge: 'music',
                categoryId: null,
                autoRecord: true,
            });
        }
        return app.load('features/money/subscription-charges.ts').recordSubscriptionCharges();
    };

    test('a subscription payment that Fill recorded itself gets the exact data from the statement', async () => {
        assert.equal(await recordSubscriptions('Music'), 1);
        assert.deepEqual(await stored(), [['2027-01-15', 20000, 'Music']]);

        const paid = operation('2027-01-17', 20700, 'MUSIC.COM', { original: { amount: 500, currency: 'USD' } });
        const other = operation('2027-01-17', 90000, 'Shoes');
        assert.equal(await repo.addImportedEntries([paid, other]), 1);
        assert.deepEqual((await stored()).sort(), [
            ['2027-01-17', 20700, 'Music'],
            ['2027-01-17', 90000, 'Shoes'],
        ]);
    });

    test('the same statement again does not take over the payment of another subscription', async () => {
        assert.equal(await recordSubscriptions('Music', 'Films'), 2);
        const paid = operation('2027-01-17', 20700, 'MUSIC.COM', { original: { amount: 500, currency: 'USD' } });
        await repo.addImportedEntries([paid]);
        const afterFirst = await stored();
        assert.equal(await repo.addImportedEntries([paid]), 0);
        assert.deepEqual(await stored(), afterFirst);
        assert.deepEqual(afterFirst.map(([day, amount]) => [day, amount]), [
            ['2027-01-17', 20700],
            ['2027-01-15', 20000],
        ]);
    });
});

describe('categories', () => {
    let categorize;
    let categories;
    let context;
    const idOf = (badge) => categories.expense.find(({ emoji }) => emoji === badge).id;

    beforeEach(async () => {
        categorize = app.load('features/money/import/categorize.ts');
        categories = { expense: await money.listCategories('expense'), income: await money.listCategories('income') };
        context = { rules: [], categories, transfers: { expense: null, income: null } };
    });

    const guess = (extra) => categorize.guessCategory(operation('2026-12-01', 1000, 'SILPO 1234, Kyiv', extra), context);

    test('by the type of the shop, by the name from the bank, otherwise «Інше»', () => {
        assert.deepEqual(guess({ mcc: 5411 }), { categoryId: idOf('cart'), source: 'mcc' });
        assert.deepEqual(guess({ bankCategory: 'Кафе, бари, ресторани' }), { categoryId: idOf('food'), source: 'mcc' });
        assert.deepEqual(guess({}), { categoryId: idOf('box'), source: 'fallback' });
    });

    test('a correction of the user is stronger and works for other shops of the same chain', async () => {
        await repo.saveRule('expense', 'Silpo 5678 Kyiv', idOf('cart'));
        await repo.saveRule('expense', 'Silpo 5678 Kyiv', idOf('gift'));
        context.rules = await repo.listRules();
        assert.equal(context.rules.length, 1, 'the new correction replaces the old one');
        assert.deepEqual(guess({ mcc: 5411 }), { categoryId: idOf('gift'), source: 'rule' });
        assert.notEqual(guess({ kind: 'income' }).source, 'rule');
    });

    test('a rule for an archived category is ignored', async () => {
        await repo.saveRule('expense', 'Silpo Kyiv', idOf('gift'));
        const gifts = idOf('gift');
        await money.archiveCategory(gifts);
        context.rules = await repo.listRules();
        categories.expense = await money.listCategories('expense');
        assert.equal(guess({}).source, 'fallback');
    });

    test('transfers', () => {
        context.transfers.expense = 77;
        assert.deepEqual(guess({ mcc: 4829 }), { categoryId: 77, source: 'transfer' });
        assert.deepEqual(guess({ bankCategory: 'Перекази' }), { categoryId: 77, source: 'transfer' });
    });
});

describe('currency and privacy', () => {
    const row = (currency, amount, original = null) => ({ ...operation('2026-12-01', amount, 'Secret shop'), currency, original });
    const convert = (...rows) => app.load('features/money/import/statement-currency.ts').toImportedRows(rows);
    const brief = ({ rows, unconverted }) => [rows.map(({ amount, original }) => [amount, original]), unconverted];

    test('a statement in the base currency needs no network at all', async () => {
        const result = await convert(row('UAH', 45000, { amount: 1000, currency: 'EUR' }));
        assert.deepEqual(brief(result), [[[45000, { amount: 1000, currency: 'EUR' }]], 0]);
        assert.deepEqual(app.network.requests, []);
    });

    test('another currency is converted by the rate of the day, and only the date is sent', async () => {
        app.network.ratesByDay['2026-12-01'] = { USD: 41 };
        assert.deepEqual(brief(await convert(row('USD', 100))), [[[4100, { amount: 100, currency: 'USD' }]], 0]);
        assert.deepEqual(app.network.requests, [
            'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?date=20261201&json',
        ]);
    });

    test('a purchase in the base currency by another card keeps its exact amount', async () => {
        const result = await convert(row('USD', 100, { amount: 4123, currency: 'UAH' }));
        assert.deepEqual(brief(result), [[[4123, { amount: 100, currency: 'USD' }]], 0]);
        assert.deepEqual(app.network.requests, []);
    });

    test('an unknown currency or no network: the operation is reported, not guessed', async () => {
        assert.deepEqual(brief(await convert(row('CHF', 100))), [[], 1]);
        app.network.isOnline = false;
        assert.deepEqual(brief(await convert(row('USD', 100), row('UAH', 200))), [[[200, null]], 1]);
    });
});
