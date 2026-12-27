// Finances go to the AI only if the user has allowed it.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { setNow } = require('../helpers/dates');

// Everything that must not be sent without permission: names, notes and sums.
const SECRETS = ['Secret shop', 'Secret music', 'Secret trip', '777', '888', '999'];

let app;
let access;
let money;

beforeEach(async () => {
    setNow('2027-01-15 12:00');
    app = createApp();
    access = app.load('features/settings/access-storage.ts');
    money = app.load('features/money/money-repo.ts');
    const [category] = await money.listCategories('expense');
    await money.updateCategory(category, { ...category, monthlyBudget: 50000 });
    await money.addEntry({ kind: 'expense', amount: 77700, categoryId: category.id, note: 'Secret shop', day: '2027-01-10' });
    // More is spent than earned: the morning digest warns about it.
    await money.addEntry({ kind: 'income', amount: 50000, categoryId: null, day: '2027-01-01' });
    await app.load('features/money/savings-repo.ts').addSavingsGoal({
        title: 'Secret trip',
        badge: 'money',
        target: 88800,
        deadline: null,
    });
    await app.load('features/money/subscriptions.ts').addSubscription({
        title: 'Secret music',
        amount: 99900,
        currency: 'UAH',
        period: 'month',
        startDay: '2027-01-20',
        badge: 'music',
        categoryId: null,
        autoRecord: true,
    });
});

const ask = () =>
    app.load('features/chat/fill-reply.ts').getFillReply({}, [{ id: '1', role: 'user', text: 'Hello', createdAt: Date.now() }]);
const expenses = () => app.rows("SELECT id FROM money_entries WHERE kind = 'expense'").length;
const digest = () => app.load('features/proactive/morning-digest.ts').getMorningDigest({}, new Date());

const lastRequest = () => app.ai.requests.at(-1);
const secretsIn = (request) => SECRETS.filter((secret) => JSON.stringify(request).includes(secret));
const financeTools = () =>
    lastRequest().tools.map(({ name }) => name).filter((name) => /money|budget|subscription|saving/.test(name));

describe('when finances in the chat are off', () => {
    test('neither a message nor the morning digest contains anything about them', async () => {
        await ask();
        assert.deepEqual(secretsIn(lastRequest()), []);
        assert.deepEqual(financeTools(), []);
        assert.match(lastRequest().system, /доступ до них у чаті вимкнено/);
        assert.doesNotMatch(lastRequest().system, /\(Фінанси\)/, 'progress of achievements for finances');

        await digest();
        assert.deepEqual(secretsIn(lastRequest()), []);
        assert.doesNotMatch(lastRequest().system, /<money_alert>/);
    });

    test('the AI cannot write anything down even if it tries', async () => {
        const [category] = await money.listCategories('expense');
        const input = { kind: 'expense', amount: 100, category_id: category.id };
        app.ai.reply = { text: '', toolCalls: [{ name: 'add_money_entry', input }] };
        const { text } = await ask();
        assert.match(text, /Фінанси в чаті вимкнено, тому нічого не змінено/);
        assert.equal(expenses(), 1);

        await access.updateAccess({ finance: true });
        await ask();
        assert.equal(expenses(), 2, 'the same call works with access');
    });
});

test('when they are on, the AI sees them and can work with them', async () => {
    await access.updateAccess({ finance: true });
    await ask();
    assert.deepEqual(secretsIn(lastRequest()), SECRETS);
    assert.ok(financeTools().length > 5);
    assert.match(lastRequest().system, /\(Фінанси\)/);

    await digest();
    assert.match(lastRequest().system, /<money_alert>/);
});

describe('who has access from the start', () => {
    const ACCESS_KEY = 'fill.access.v1';
    const hasAccess = async () => (await access.loadAccess()).finance;

    test('a new user does not, before and after the introduction', async () => {
        assert.equal(await hasAccess(), false);
        const onboarding = app.load('features/onboarding/onboarding-storage.ts');
        assert.equal(await onboarding.isOnboardingDone(), false);
        await onboarding.markOnboardingDone();
        assert.equal(await onboarding.isOnboardingDone(), true);
        assert.equal(await hasAccess(), false);
    });

    test('a user from before the switch keeps it until they turn it off', async () => {
        app.storage.set('fill.onboarding.v1', 'done');
        assert.equal(await app.load('features/onboarding/onboarding-storage.ts').isOnboardingDone(), true);
        assert.equal(await hasAccess(), true);
        app.storage.set(ACCESS_KEY, JSON.stringify({ calendar: true }));
        assert.deepEqual(await access.loadAccess(), { fillCalendar: true, calendar: true, calendarOnScreen: true, finance: true });

        await access.updateAccess({ finance: false });
        await access.updateAccess({ calendar: false });
        assert.equal(await hasAccess(), false);
    });

    test('damaged settings close access', async () => {
        app.storage.set('fill.onboarding.v1', 'done');
        app.storage.set(ACCESS_KEY, '{');
        assert.equal(await hasAccess(), false);
    });
});
