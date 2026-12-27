// How much will be left at the end of the month.
const assert = require('node:assert/strict');
const { describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { setNow } = require('../helpers/dates');

setNow('2027-01-15 12:00');
const app = createApp();
const forecast = app.load('features/money/money-forecast.ts');

const entry = (amount, extra) => ({ kind: 'expense', amount, subscriptionId: null, ...extra });
const compute = (input) =>
    forecast.computeForecast({
        today: '2027-01-15',
        entries: [],
        historyEntries: [],
        historyStart: '2026-10-01',
        historyEnd: '2026-12-31',
        firstDay: '2027-01-01',
        subscriptions: { amount: 0, count: 0, partial: false },
        ...input,
    });

describe('the calculation', () => {
    const entries = [entry(100000, { kind: 'income' }), entry(30000)];

    test('what is left now, minus usual expenses for the remaining days', () => {
        // 300 a day for 15 days is 20 a day, and 16 days are left.
        const result = compute({ entries });
        assert.deepEqual([result.balanceNow, result.dailyPace, result.daysLeft], [70000, 2000, 16]);
        assert.deepEqual([result.variableAhead, result.projected, result.paceBasis], [32000, 38000, 'current']);
    });

    test('minus future subscriptions and money put aside', () => {
        const result = compute({ entries, saved: 10000, subscriptions: { amount: 5000, count: 1, partial: false } });
        assert.deepEqual([result.balanceNow, result.projected], [60000, 60000 - 5000 - 32000]);
    });

    test('a subscription payment does not make every day look expensive', () => {
        const result = compute({ entries: [...entries, entry(15000, { subscriptionId: 1 })] });
        assert.deepEqual([result.expense, result.dailyPace], [45000, 2000]);
    });

    test('past months are taken into account, less and less with every day of this month', () => {
        // 10 a day in the past 92 days, 20 a day in 15 of the 31 days of January.
        const result = compute({ entries, historyEntries: [entry(92000)], firstDay: '2026-05-01' });
        assert.deepEqual([result.paceBasis, result.dailyPace, result.variableAhead], ['blend', 1484, 23742]);
    });

    test('a history of only a few days is not used', () => {
        const result = compute({ entries, historyEntries: [entry(500000)], firstDay: '2026-12-25' });
        assert.deepEqual([result.paceBasis, result.dailyPace], ['current', 2000]);
    });

    test('no entries at all', () => {
        const result = compute({ firstDay: null });
        assert.deepEqual([result.paceBasis, result.projected], ['none', 0]);
    });
});

describe('subscriptions that are still to be paid this month', () => {
    const daysOf = (extra) =>
        forecast
            .pendingCharges(
                [{ period: 'month', startDay: '2026-06-15', autoRecord: true, recordedUntil: '2027-01-14', ...extra }],
                '2027-01-15',
                '2027-01-31',
            )
            .map(({ day }) => day);

    test('later this month', () => assert.deepEqual(daysOf({ startDay: '2026-06-25' }), ['2027-01-25']));
    test('already paid', () => assert.deepEqual(daysOf({ startDay: '2026-06-05' }), []));
    test('today, not recorded yet', () => assert.deepEqual(daysOf({}), ['2027-01-15']));
    test('today, already recorded', () => assert.deepEqual(daysOf({ recordedUntil: '2027-01-15' }), []));
    test('today, but the user records it by hand', () => assert.deepEqual(daysOf({ autoRecord: false }), []));
    test('every week', () => {
        assert.deepEqual(daysOf({ period: 'week', startDay: '2027-01-04' }), ['2027-01-18', '2027-01-25']);
    });
});

test('the forecast from real data in the database', async () => {
    const money = app.load('features/money/money-repo.ts');
    const savings = app.load('features/money/savings-repo.ts');
    const subscriptions = app.load('features/money/subscriptions.ts');
    await money.addEntry({ kind: 'income', amount: 1000000, categoryId: null, day: '2027-01-01' });
    await money.addEntry({ kind: 'expense', amount: 150000, categoryId: null, day: '2027-01-10' });
    const goalId = await savings.addSavingsGoal({ title: 'Trip', badge: 'money', target: 500000, deadline: null });
    await savings.addSavingsMove({ goalId, amount: 100000, day: '2027-01-12' });
    await subscriptions.addSubscription({
        title: 'Music',
        amount: 500,
        currency: 'USD',
        period: 'month',
        startDay: '2026-12-20',
        badge: 'music',
        categoryId: null,
        autoRecord: true,
    });

    const result = await forecast.loadMonthForecast();
    assert.equal(result.balanceNow, 1000000 - 150000 - 100000);
    assert.deepEqual(result.subscriptions, { amount: 20000, count: 1, partial: false });
    assert.equal(result.projected, 750000 - 20000 - 160000);
});

test('limits of categories', () => {
    const { budgetProgress } = app.load('features/money/money-budget.ts');
    const category = (id, monthlyBudget) => ({ id, kind: 'expense', monthlyBudget });
    const spent = (categoryId, amount) => entry(amount, { categoryId });
    const result = budgetProgress(
        [category(1, 10000), category(2, 10000), category(3, 10000), category(4, null)],
        [spent(1, 7900), spent(2, 6000), spent(2, 4100), spent(3, 8000), spent(4, 99999), spent(null, 500)],
    );
    assert.deepEqual(result.map(({ category: { id }, spent: sum, state }) => [id, sum, state]), [
        [2, 10100, 'over'],
        [3, 8000, 'warn'],
        [1, 7900, 'ok'],
    ]);
});
