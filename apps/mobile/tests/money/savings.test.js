// Savings: money put aside for something.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { setNow } = require('../helpers/dates');

let savings;
let goalId;

beforeEach(async () => {
    setNow('2027-01-05 12:00');
    savings = createApp().load('features/money/savings-repo.ts');
    goalId = await savings.addSavingsGoal({ title: 'Trip', badge: 'money', target: 120000, deadline: '2027-06-30' });
});

const move = (amount, day) => savings.addSavingsMove({ goalId, amount, day });

describe('putting aside and taking back', () => {
    test('the sum follows every move', async () => {
        await move(50000, '2027-01-05');
        const result = await move(-20000, '2027-01-06');
        assert.equal(result.goal.saved, 30000);
        await savings.deleteSavingsMove(result.id);
        assert.equal((await savings.getSavingsGoal(goalId)).saved, 50000);
        assert.equal(await savings.savedBetween('2027-01-01', '2027-01-31'), 50000);
    });

    test('it is impossible to take more than there is', async () => {
        await move(1000, '2027-01-05');
        assert.deepEqual(await move(-1001, '2027-01-05'), { ok: false, reason: 'not-enough' });
        assert.deepEqual(await move(0, '2027-01-05'), { ok: false, reason: 'zero' });
        assert.equal((await savings.getSavingsGoal(goalId)).saved, 1000);
    });

    test('an archived goal keeps the past months as they were, a deleted one does not', async () => {
        await move(50000, '2027-01-05');
        await savings.archiveSavingsGoal(goalId);
        assert.deepEqual(await savings.listSavingsGoals(), []);
        assert.equal(await savings.savedBetween('2027-01-01', '2027-01-31'), 50000);
        await savings.deleteSavingsGoal(goalId);
        assert.equal(await savings.savedBetween('2027-01-01', '2027-01-31'), 0);
    });
});

describe('will it be enough by the deadline', () => {
    let progressOn;
    beforeEach(() => {
        const { savingsProgress } = createApp().load('features/money/savings-progress.ts');
        progressOn = async (today) =>
            savingsProgress(await savings.getSavingsGoal(goalId), await savings.listSavingsMoves(goalId), today);
    });

    test('the plan for a month does not melt while the user follows it', async () => {
        // 1 200 for six months.
        const before = await progressOn('2027-01-05');
        assert.deepEqual([before.monthsLeft, before.perMonth, before.thisMonthLeft, before.status], [6, 20000, 20000, 'starting']);
        await move(15000, '2027-01-05');
        const after = await progressOn('2027-01-05');
        assert.deepEqual([after.perMonth, after.thisMonthLeft, after.left], [20000, 5000, 105000]);
        await move(5000, '2027-01-06');
        assert.equal((await progressOn('2027-01-06')).status, 'on_track');
    });

    test('falling behind, being late and reaching the goal', async () => {
        await move(6000, '2027-01-10');
        const february = await progressOn('2027-02-01');
        assert.deepEqual([february.status, february.monthlyPace], ['behind', 6000]);
        assert.equal((await progressOn('2027-07-01')).status, 'overdue');
        await move(114000, '2027-02-02');
        const reached = await progressOn('2027-02-02');
        assert.deepEqual([reached.status, reached.left, reached.share], ['reached', 0, 1]);
    });
});
