// Two devices with one account must end up with the same data, whatever happens on the way.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');
const { setTimeout: wait } = require('node:timers/promises');

const { createDevice, sharedData } = require('../helpers/devices');
const { createServer, refuse } = require('../helpers/server');

let server;
let phone;
let laptop;

beforeEach(async () => {
    server = createServer();
    phone = await createDevice(server);
    laptop = await createDevice(server);
});

const addTask = (device, title) => device.sql(`INSERT INTO tasks (title, created_at) VALUES ('${title}', 1)`);
const tasks = (device) => device.rows('SELECT title FROM tasks ORDER BY title').map(({ title }) => title);

/** Exchanges until every device has seen the changes of the others. */
async function exchangeAll() {
    for (const device of [phone, laptop, phone, laptop]) await device.exchange();
}

function assertSame() {
    assert.deepEqual(sharedData(laptop), sharedData(phone));
    assert.deepEqual([phone.pending(), laptop.pending()], [0, 0]);
}

/** One record in every table that is shared, with all links between them. */
const EVERYTHING = `
    INSERT INTO goals (title, emoji, unit, target, period, created_at) VALUES ('Language', 'book', 'minutes', 30, 'day', 1);
    INSERT INTO tasks (title, notes, due_date, created_at, remind_at, repeat, goal_id, goal_amount, done_count)
    VALUES ('Lesson 🙂', 'Page "5"', '2030-01-05', 1, 1893844800000, 'daily', 1, 30, 4);
    INSERT INTO goal_logs (goal_id, amount, day, logged_at, task_id) VALUES (1, 30, '2027-01-04', 1, 1);
    INSERT INTO money_categories (kind, title, emoji, monthly_budget, budget_currency, sort_order, created_at)
    VALUES ('expense', 'My category', 'gift', 100000, 'EUR', 20, 1);
    INSERT INTO subscriptions (title, amount, currency, period, start_day, badge, category_id, created_at, recorded_until)
    VALUES ('Music', 500, 'USD', 'month', '2027-01-05', 'music', 15, 1, '2027-01-05');
    INSERT INTO money_entries (kind, amount, currency, original_amount, original_currency, category_id, note, day, created_at, subscription_id)
    VALUES ('expense', 21000, 'UAH', 500, 'USD', 15, 'Music', '2027-01-05', 1, 1);
    INSERT INTO money_entries (kind, amount, currency, category_id, day, created_at, import_key)
    VALUES ('expense', 700, 'PLN', 2, '2027-01-05', 1, 'mono|1');
    INSERT INTO money_rules (kind, pattern, category_id, created_at) VALUES ('expense', 'shop', 15, 1);
    INSERT INTO subscription_dismissed VALUES ('taxi', 1);
    INSERT INTO savings_goals (title, badge, target, currency, deadline, created_at) VALUES ('Trip', 'plane', 100, 'EUR', '2027-06-30', 1);
    INSERT INTO savings_moves (goal_id, amount, day, note, created_at) VALUES (1, 50, '2027-01-05', 'First', 1);
    INSERT INTO achievements VALUES ('streak', 1, 1, 1);
    INSERT INTO events (title, start_at, end_at, location, notes, remind_minutes, repeat, repeat_until, repeat_skipped, created_at)
    VALUES ('Yoga', 1893844800000, 1893848400000, 'Park', 'Mat', 15, 'weekly', '2030-06-01', '[1]', 1);
    INSERT INTO app_settings VALUES ('base_currency', 'EUR');
`;

describe('exchange', () => {
    test('every kind of record arrives whole, with its links', async () => {
        phone.sql(EVERYTHING);
        // The same records have other ids on the laptop.
        laptop.sql("INSERT INTO goals (title, emoji, unit, target, period, created_at) VALUES ('Sport', 'run', 'times', 3, 'week', 1)");
        await exchangeAll();
        for (const [table, records] of Object.entries(sharedData(phone))) {
            assert.ok(Object.keys(records).length > 0, `add a record of ${table} to EVERYTHING`);
        }
        assertSame();
        assert.deepEqual(laptop.rows("SELECT g.title FROM tasks t JOIN goals g ON g.id = t.goal_id"), [{ title: 'Language' }]);
    });

    test('no column is forgotten', () => {
        const { SYNC_ENTITIES } = phone.load('features/db/sync-entities.ts');
        for (const { table, columns, refs = [] } of SYNC_ENTITIES) {
            const stored = phone.rows(`SELECT name FROM pragma_table_info('${table}') WHERE name <> 'id'`).map(({ name }) => name);
            assert.deepEqual([...columns, ...refs.map(({ column }) => column)].sort(), stored.sort(), table);
        }
    });

    test('built-in categories are not doubled, and a new device does not undo a new name', async () => {
        phone.sql("UPDATE money_categories SET title = 'Food', monthly_budget = 5000 WHERE id = 1");
        await wait(5);
        laptop = await createDevice(server);
        await exchangeAll();
        assert.equal(laptop.rows('SELECT id FROM money_categories').length, 14);
        assert.deepEqual(laptop.rows('SELECT title, monthly_budget FROM money_categories WHERE id = 1'), [
            { title: 'Food', monthly_budget: 5000 },
        ]);
        assertSame();
    });

    test('more records than fit in one request', async () => {
        await exchangeAll();
        for (let index = 0; index < 1100; index += 1) addTask(phone, `Task ${index}`);
        await phone.exchange();
        await laptop.exchange();
        assert.equal(tasks(laptop).length, 1100);
        assertSame();
    });

    test('nothing is sent again when nothing has changed', async () => {
        addTask(phone, 'One');
        await exchangeAll();
        server.requests.length = 0;
        await exchangeAll();
        assert.deepEqual(server.requests.filter(({ path }) => path === '/rpc/sync_push'), []);
    });
});

describe('changes on both devices', () => {
    beforeEach(async () => {
        addTask(phone, 'Original');
        await exchangeAll();
    });

    const rename = (device, title) => device.sql(`UPDATE tasks SET title = '${title}'`);

    for (const order of ['phone first', 'laptop first']) {
        test(`the later one stays, ${order}`, async () => {
            rename(phone, 'Earlier');
            await wait(5);
            rename(laptop, 'Later');
            const devices = order === 'phone first' ? [phone, laptop, phone] : [laptop, phone, laptop];
            for (const device of devices) await device.exchange();
            assert.deepEqual([tasks(phone), tasks(laptop)], [['Later'], ['Later']]);
            assertSame();
        });
    }

    test('deleted on one and then changed on the other: the change stays', async () => {
        phone.sql('DELETE FROM tasks');
        await wait(5);
        rename(laptop, 'Still needed');
        await exchangeAll();
        assert.deepEqual([tasks(phone), tasks(laptop)], [['Still needed'], ['Still needed']]);
        assertSame();
    });

    test('changed on one and then deleted on the other: it disappears from both', async () => {
        rename(phone, 'Changed');
        await wait(5);
        laptop.sql('DELETE FROM tasks');
        await exchangeAll();
        assert.deepEqual([tasks(phone), tasks(laptop)], [[], []]);
        assertSame();
        // Only a mark is left on the server.
        assert.deepEqual(server.records('me@example.com').find(({ entity }) => entity === 'tasks').payload, null);
    });

    test('a deleted goal takes its entries, but not its tasks', async () => {
        phone.sql(`
            INSERT INTO goals (title, emoji, unit, target, period, created_at) VALUES ('Language', 'book', 'minutes', 30, 'day', 1);
            INSERT INTO goal_logs (goal_id, amount, day, logged_at) VALUES (1, 30, '2027-01-04', 1);
            UPDATE tasks SET goal_id = 1;
        `);
        await exchangeAll();
        laptop.sql('DELETE FROM goals');
        await exchangeAll();
        assert.deepEqual(phone.rows('SELECT id FROM goal_logs'), []);
        assert.deepEqual(phone.rows('SELECT title, goal_id FROM tasks'), [{ title: 'Original', goal_id: null }]);
        assertSame();
    });
});

describe('the same thing done on both devices is not doubled', () => {
    test('a bank statement', async () => {
        const statement = `INSERT INTO money_entries (kind, amount, day, created_at, import_key)
                           VALUES ('expense', 100, '2027-01-05', 1, 'mono|1'), ('expense', 200, '2027-01-06', 1, 'mono|2')`;
        phone.sql(statement);
        laptop.sql(statement);
        await exchangeAll();
        assert.equal(laptop.rows('SELECT id FROM money_entries').length, 2);
        assertSame();
        // This number is the same in every version of the app, so it must not change.
        assert.ok(server.records('me@example.com').some(({ uid }) => uid === 'import:mono|1'));
    });

    for (const uid of ['0', 'z']) {
        test(`a bank operation that already has another number, ${uid === '0' ? 'smaller' : 'bigger'} than here`, async () => {
            await exchangeAll();
            const insert = "INSERT INTO money_entries (kind, amount, day, created_at, import_key) VALUES ('expense', 100, '2027-01-05', 1, 'mono|1')";
            phone.sql(insert);
            await phone.exchange();
            const { payload } = server.records('me@example.com').find((record) => record.uid === 'import:mono|1');
            server.put('me@example.com', { entity: 'money_entries', uid, changed_at: Date.now(), payload });
            await exchangeAll();
            assert.deepEqual(Object.keys(sharedData(phone).money_entries), [uid === '0' ? '0' : 'import:mono|1']);
            assertSame();
        });
    }

    test('a deleted subscription payment does not come back after the subscription is renamed elsewhere', async () => {
        phone.sql(`INSERT INTO subscriptions (title, amount, period, start_day, created_at, recorded_until)
                   VALUES ('Music', 10000, 'month', '2027-01-15', 1, '2027-01-14')`);
        await exchangeAll();
        const record = (device) =>
            device.load('features/money/subscription-charges.ts').recordSubscriptionCharges('2027-01-16');
        assert.equal(await record(laptop), 1);
        laptop.sql('DELETE FROM money_entries');
        await laptop.exchange();
        await wait(5);
        phone.sql("UPDATE subscriptions SET title = 'Songs'");
        await exchangeAll();
        assert.deepEqual(laptop.rows('SELECT title, recorded_until FROM subscriptions'), [{ title: 'Songs', recorded_until: '2027-01-15' }]);
        assert.equal(await record(laptop), 0, 'on the laptop');
        assert.equal(await record(phone), 0, 'on the phone');
        assertSame();
    });

    test('a subscription payment that each device recorded itself', async () => {
        phone.sql(`INSERT INTO subscriptions (title, amount, period, start_day, created_at, recorded_until)
                   VALUES ('Music', 10000, 'month', '2027-01-15', 1, '2027-01-14')`);
        await exchangeAll();
        for (const device of [phone, laptop]) {
            const { recordSubscriptionCharges } = device.load('features/money/subscription-charges.ts');
            assert.equal(await recordSubscriptionCharges('2027-01-16'), 1);
        }
        await exchangeAll();
        assert.equal(phone.rows('SELECT id FROM money_entries').length, 1);
        assert.equal(await phone.load('features/money/subscription-charges.ts').recordSubscriptionCharges('2027-01-17'), 0);
        assertSame();
    });

    test('a category rule', async () => {
        for (const [device, category] of [[phone, 1], [laptop, 2]]) {
            device.sql(`INSERT INTO money_rules (kind, pattern, category_id, created_at) VALUES ('expense', 'shop', ${category}, 1)`);
            await wait(5);
        }
        await exchangeAll();
        assert.deepEqual(phone.rows('SELECT category_id FROM money_rules'), [{ category_id: 2 }]);
        assertSame();
    });
});

describe('a bad connection', () => {
    test('without the network changes wait on the device', async () => {
        await exchangeAll();
        server.isOnline = false;
        addTask(phone, 'Offline');
        await phone.sync.syncNow();
        assert.equal(phone.sync.getSyncStatus().error, 'offline');
        assert.equal(phone.pending(), 1);
        server.isOnline = true;
        await exchangeAll();
        assert.deepEqual(tasks(laptop), ['Offline']);
        assertSame();
    });

    test('the answer is lost after the server has saved the changes', async () => {
        await exchangeAll();
        addTask(phone, 'Sent');
        server.intercept = ({ path }) => void (server.losesAnswer = path === '/rpc/sync_push');
        await phone.sync.syncNow();
        assert.equal(phone.sync.getSyncStatus().error, 'offline');
        server.intercept = () => undefined;
        server.losesAnswer = false;
        await exchangeAll();
        assert.deepEqual([tasks(phone), tasks(laptop)], [['Sent'], ['Sent']]);
        assertSame();
    });

    test('a change made while the previous one is being sent is not lost', async () => {
        addTask(phone, 'First');
        server.intercept = ({ path }) => {
            if (path !== '/rpc/sync_push') return;
            server.intercept = () => undefined;
            phone.sql("UPDATE tasks SET title = 'Second'");
        };
        await exchangeAll();
        assert.deepEqual(tasks(laptop), ['Second']);
        assertSame();
    });

    test('another device sends its changes in the middle of the exchange', async () => {
        await exchangeAll();
        addTask(phone, 'From the phone');
        addTask(laptop, 'From the laptop');
        server.intercept = async ({ path }) => {
            if (path !== '/rpc/sync_push') return;
            server.intercept = () => undefined;
            await laptop.exchange();
        };
        await phone.exchange();
        assert.deepEqual(tasks(phone), ['From the laptop', 'From the phone']);
        await laptop.exchange();
        assertSame();
    });

    test('one record that the server refuses does not stop the others', async () => {
        for (let index = 0; index < 20; index += 1) addTask(phone, index === 7 ? 'Bad' : `Good ${index}`);
        server.intercept = ({ path, body }) => {
            const isBad = path === '/rpc/sync_push' && body.changes.some(({ payload }) => payload?.title === 'Bad');
            return isBad ? refuse(400, '22P05') : undefined;
        };
        await exchangeAll();
        assert.equal(tasks(laptop).length, 19);
        assert.equal(tasks(phone).length, 20);
        assert.equal(phone.pending(), 1);
    });
});

describe('privacy', () => {
    test('chats, memory, settings and keys stay on the device', async () => {
        phone.sql(`
            INSERT INTO chats (title, created_at, updated_at, summary) VALUES ('Secret chat', 1, 1, 'Secret summary');
            INSERT INTO chat_messages (id, chat_id, role, text, created_at) VALUES ('1', 1, 'user', 'Secret message', 1);
            INSERT INTO memories (text, created_at) VALUES ('Secret memory', 1);
        `);
        phone.storage.set('settings', 'Secret key');
        phone.sql(EVERYTHING);
        await exchangeAll();
        assert.doesNotMatch(JSON.stringify(server.requests.map(({ body }) => body)), /Secret/);
        // A new table must get here only on purpose.
        assert.deepEqual([...new Set(server.records('me@example.com').map(({ entity }) => entity))].sort(), [
            'achievements',
            'app_settings',
            'events',
            'goal_logs',
            'goals',
            'money_categories',
            'money_entries',
            'money_rules',
            'savings_goals',
            'savings_moves',
            'subscription_dismissed',
            'subscriptions',
            'tasks',
        ]);
    });

    test('nothing is sent until sync is turned on, and after it is turned off', async () => {
        const dataRequests = () => server.requests.filter(({ path }) => /sync/.test(path)).length;
        addTask(phone, 'Mine');
        await phone.sync.syncNow();
        assert.equal(dataRequests(), 0);
        await phone.exchange();
        const before = dataRequests();
        await phone.sync.disableSync();
        addTask(phone, 'Later');
        await phone.sync.syncNow();
        assert.equal(dataRequests(), before);
        assert.deepEqual(tasks(phone), ['Later', 'Mine']);
    });

    test('another account on the same device gets the data only if the user agrees', async () => {
        addTask(phone, 'Mine');
        await phone.exchange();
        const mine = server.records('me@example.com');
        await createDevice(server, 'other@example.com');
        await phone.account.signOut('here');
        await phone.account.signIn('other@example.com', 'a long password 1');
        await phone.sync.syncNow();
        const { isOn, isOtherAccount } = phone.sync.getSyncStatus();
        assert.deepEqual({ isOn, isOtherAccount }, { isOn: false, isOtherAccount: true });
        assert.deepEqual(server.records('other@example.com'), []);

        await phone.exchange();
        assert.equal(server.records('other@example.com').length, mine.length);
        assert.deepEqual(server.records('me@example.com'), mine);
    });

    test('signing in to another account in the middle of an exchange does not mix the data', async () => {
        await createDevice(server, 'other@example.com');
        addTask(phone, 'Mine');
        server.intercept = async ({ path }) => {
            if (path !== '/sync_records') return;
            server.intercept = () => undefined;
            await phone.account.signIn('other@example.com', 'a long password 1');
        };
        await phone.sync.enableSync();
        assert.deepEqual(server.records('other@example.com'), []);
        assert.equal(phone.pending() > 0, true);
    });
});

describe('records that this version does not understand', () => {
    const FUTURE = { entity: 'tasks', uid: 'future', changed_at: 1, payload: { title: 'From the future', created_at: 1 } };

    test('from a newer app or encrypted: they wait and do not stop the others', async () => {
        server.put('me@example.com', { ...FUTURE, format: 99 });
        server.put('me@example.com', { ...FUTURE, uid: 'encrypted', encrypted: true });
        server.put('me@example.com', { ...FUTURE, entity: 'unknown_table' });
        server.put('me@example.com', { ...FUTURE, uid: 'usual' });
        await phone.exchange();
        assert.deepEqual(tasks(phone), ['From the future']);
        assert.equal(phone.rows('SELECT uid FROM sync_inbox').length, 3);
        // They are still on the server as they were.
        assert.equal(server.records('me@example.com').find(({ uid }) => uid === 'future').format, 99);
    });

    test('records of old apps get the currency that they did not know about', async () => {
        const payload = { title: 'Trip', badge: 'plane', target: 100, deadline: null, created_at: 1, reached_at: null, archived_at: null };
        server.put('me@example.com', { entity: 'savings_goals', uid: 'old', changed_at: 1, payload });
        await phone.exchange();
        assert.deepEqual(phone.rows('SELECT title, currency FROM savings_goals'), [{ title: 'Trip', currency: 'UAH' }]);
    });

    test('an entry in another currency is marked so that an old app does not take it for hryvnias', async () => {
        phone.sql(`INSERT INTO money_entries (kind, amount, currency, day, created_at)
                   VALUES ('expense', 1, 'UAH', '2027-01-05', 1), ('expense', 2, 'PLN', '2027-01-05', 1)`);
        await phone.exchange();
        const formats = server.records('me@example.com').filter(({ entity }) => entity === 'money_entries');
        assert.deepEqual(formats.map(({ payload, format }) => [payload.currency, format]).sort(), [['PLN', 2], ['UAH', 1]]);
    });
});
