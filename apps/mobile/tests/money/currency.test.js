// Amounts and currencies: nothing is lost when the base currency changes.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { setNow } = require('../helpers/dates');

let app;
let format;
let base;
let money;

beforeEach(() => {
    setNow('2027-01-15 12:00');
    app = createApp();
    format = app.load('features/money/money-format.ts');
    base = app.load('features/money/base-currency.ts');
    money = app.load('features/money/money-repo.ts');
});

describe('amounts', () => {
    test('typed by the user', () => {
        const AMOUNTS = { 85: 8500, '85,5': 8550, '1 250.50': 125050, '100 ₴': 10000, '19.99': 1999, 0: null, '-5': null, '1,2,3': null, абв: null };
        for (const [text, expected] of Object.entries(AMOUNTS)) assert.equal(format.parseMoney(text), expected, text);
    });

    test('shown to the user', () => {
        assert.equal(format.formatMoney(125000), '1\u202f250 ₴');
        assert.equal(format.formatMoney(-8505), '−85,05 ₴');
        assert.equal(format.formatMoney(123456789, 'USD'), '1\u202f234\u202f567,89 $');
    });
});

describe('changing the base currency', () => {
    const list = async () => (await money.listEntries('2026-01-01', '2027-12-31')).map(({ amount, currency }) => [amount, currency]);
    const storedRows = () => app.rows('SELECT amount, currency, original_amount, original_currency FROM money_entries');

    beforeEach(async () => {
        app.network.ratesByDay['2026-12-01'] = { USD: 41 };
        await money.addEntry({ kind: 'expense', amount: 4100, categoryId: null, day: '2026-12-01' });
        await money.addEntry({
            kind: 'expense',
            amount: 8123,
            categoryId: null,
            day: '2027-01-10',
            original: { amount: 200, currency: 'USD' },
        });
    });

    test('entries are shown by the rate of their day, but stored as they were', async () => {
        const before = storedRows();
        assert.equal(await base.changeBaseCurrency('USD'), true);
        // The second one was paid in dollars: its exact amount is known.
        assert.deepEqual(await list(), [
            [200, 'USD'],
            [100, 'USD'],
        ]);
        assert.deepEqual(storedRows(), before);

        assert.equal(await base.changeBaseCurrency('UAH'), true);
        assert.deepEqual(await list(), [
            [8123, 'UAH'],
            [4100, 'UAH'],
        ]);
    });

    test('without the network nothing changes', async () => {
        app.network.isOnline = false;
        assert.equal(await base.changeBaseCurrency('USD'), false);
        assert.equal(await base.loadBaseCurrency(), 'UAH');
        assert.deepEqual(await list(), [
            [8123, 'UAH'],
            [4100, 'UAH'],
        ]);
    });

    test('the choice is kept after a restart', async () => {
        await base.changeBaseCurrency('EUR');
        assert.deepEqual(app.rows("SELECT value FROM app_settings WHERE key = 'base_currency'"), [{ value: 'EUR' }]);
        format.applyBaseCurrency('UAH');
        assert.equal(await base.loadBaseCurrency(), 'EUR');
    });
});

describe('exchange rates', () => {
    test('are asked once a day and work between any two currencies', async () => {
        const { getRate } = app.load('features/money/exchange-rates.ts');
        assert.deepEqual(await getRate('EUR', '2027-01-10', 'USD'), { rate: 1.25, day: '2027-01-10', exact: true });
        assert.equal((await getRate('USD', '2027-01-10')).rate, 40);
        assert.equal(app.network.requests.length, 1);
    });

    test('without the network the nearest known rate is used and marked as not exact', async () => {
        const { getRate } = app.load('features/money/exchange-rates.ts');
        app.network.isOnline = false;
        await assert.rejects(getRate('USD', '2027-01-10'));
        app.network.isOnline = true;
        await getRate('USD', '2027-01-10');
        app.network.isOnline = false;
        assert.deepEqual(await getRate('USD', '2027-01-12'), { rate: 40, day: '2027-01-10', exact: false });
    });
});
