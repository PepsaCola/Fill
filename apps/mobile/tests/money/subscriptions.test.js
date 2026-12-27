// Subscriptions: on which day money is taken, and that every payment is recorded exactly once.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { setNow } = require('../helpers/dates');

let app;
let subscriptions;
let money;
let recordSubscriptionCharges;

beforeEach(() => {
    setNow('2027-01-15 12:00');
    app = createApp();
    subscriptions = app.load('features/money/subscriptions.ts');
    money = app.load('features/money/money-repo.ts');
    ({ recordSubscriptionCharges } = app.load('features/money/subscription-charges.ts'));
});

const add = (extra) =>
    subscriptions.addSubscription({
        title: 'Music',
        amount: 10000,
        currency: 'UAH',
        period: 'month',
        startDay: '2027-01-15',
        badge: 'music',
        categoryId: null,
        autoRecord: true,
        ...extra,
    });

const recorded = async () =>
    (await money.listEntries('2026-01-01', '2028-12-31')).map(({ day, amount }) => [day, amount]).reverse();

describe('days of payment', () => {
    test('a short month takes its last day, and the next one returns to the usual day', () => {
        const days = [1, 2, 3].map((n) => subscriptions.chargeDay('2027-01-31', 'month', n));
        assert.deepEqual(days, ['2027-02-28', '2027-03-31', '2027-04-30']);
        const years = [1, 4].map((n) => subscriptions.chargeDay('2024-02-29', 'year', n));
        assert.deepEqual(years, ['2025-02-28', '2028-02-29']);
    });

    test('the next payment is today or later', () => {
        const next = subscriptions.nextChargeDay;
        assert.equal(next('2026-01-15', 'month', '2027-01-15'), '2027-01-15');
        assert.equal(next('2026-01-15', 'month', '2027-01-16'), '2027-02-15');
        assert.equal(next('2026-12-31', 'month', '2027-02-10'), '2027-02-28');
        assert.equal(next('2027-01-01', 'week', '2027-01-09'), '2027-01-15');
        assert.equal(next('2025-03-01', 'year', '2027-01-15'), '2027-03-01');
        assert.equal(next('2027-05-01', 'month', '2027-01-15'), '2027-05-01');
    });
});

describe('recording payments', () => {
    test('once, even if it is called several times at once', async () => {
        await add();
        await Promise.all([recordSubscriptionCharges(), recordSubscriptionCharges()]);
        assert.equal(await recordSubscriptionCharges(), 0);
        assert.deepEqual(await recorded(), [['2027-01-15', 10000]]);
    });

    test('payments missed while the app was closed are added, those before the subscription was added are not', async () => {
        await add({ startDay: '2026-06-15' });
        assert.equal(await recordSubscriptionCharges('2027-04-20'), 4);
        assert.deepEqual(
            (await recorded()).map(([day]) => day),
            ['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15'],
        );
    });

    test('a payment that the user deleted does not come back', async () => {
        await add();
        await recordSubscriptionCharges();
        const [entry] = await money.listEntries('2027-01-01', '2027-01-31');
        await money.deleteEntry(entry.id);
        assert.equal(await recordSubscriptionCharges(), 0);
        assert.deepEqual(await recorded(), []);
    });

    test('an expense that the user wrote down is linked, not doubled', async () => {
        const id = await add();
        await money.addEntry({ kind: 'expense', amount: 10100, categoryId: null, note: 'music', day: '2027-01-14' });
        assert.equal(await recordSubscriptionCharges(), 0);
        const entries = await money.listEntries('2027-01-01', '2027-01-31');
        assert.deepEqual(entries.map(({ amount, subscriptionId }) => [amount, subscriptionId]), [[10100, id]]);
    });

    test('nothing is recorded if the user turned it off', async () => {
        await add({ autoRecord: false });
        assert.equal(await recordSubscriptionCharges(), 0);
    });

    test('without the exchange rate the payment waits for the network', async () => {
        await add({ amount: 500, currency: 'USD' });
        app.network.isOnline = false;
        assert.equal(await recordSubscriptionCharges(), 0);
        assert.deepEqual(await recorded(), []);
        app.network.isOnline = true;
        assert.equal(await recordSubscriptionCharges('2027-01-16'), 1);
        assert.deepEqual(await recorded(), [['2027-01-15', 20000]]);
    });
});

test('monthly cost of all subscriptions', async () => {
    await add({ amount: 12000, period: 'year' });
    await add({ amount: 1200, period: 'week' });
    await add({ amount: 500, currency: 'USD' });
    const total = await subscriptions.monthlyTotal(await subscriptions.listSubscriptions(), '2027-01-15');
    // 1 000 a month + 1 200 × 52 / 12 + $5 × 40
    assert.deepEqual(total, { amount: 1000 + 5200 + 20000, partial: false });
});
