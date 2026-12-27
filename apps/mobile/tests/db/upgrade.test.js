// Updating the app must not lose anything that people already have.
// The databases in `old` were made by the code of real old versions. When SCHEMA_VERSION grows,
// add a database of the previous version there and never change the ones that exist.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, test } = require('node:test');

const { createApp } = require('../helpers/app');

const OLD = path.join(__dirname, 'old');
const DATABASES = fs.readdirSync(OLD).map((file) => ({
    version: Number(/^version-(\d+)\.sql$/.exec(file)[1]),
    sql: fs.readFileSync(path.join(OLD, file), 'utf8'),
}));

const openDatabase = (app) => app.load('features/db/database.ts').getDatabase();
const versionOf = (app) => app.rows('PRAGMA user_version')[0].user_version;

/** Tables with their columns, indexes and triggers; the order and the spaces do not matter. */
function schemaOf(app) {
    const items = app.rows("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'");
    return items
        .map(({ type, name, tbl_name, sql }) => {
            if (type === 'trigger') return `trigger ${name}: ${sql.replace(/\s+/g, '')}`;
            const details =
                type === 'table'
                    ? app
                          .rows(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${name}')`)
                          .concat(app.rows(`SELECT "table", "from", "to", on_delete FROM pragma_foreign_key_list('${name}')`))
                    : app.rows(`SELECT name FROM pragma_index_info('${name}')`);
            return `${type} ${name} (${tbl_name}): ${details.map((item) => JSON.stringify(item)).sort().join()}`;
        })
        .sort();
}

describe('a database of every old version', () => {
    const fresh = createApp();

    for (const { version, sql } of DATABASES) {
        describe(`version ${version}`, () => {
            const app = createApp({ database: sql });

            test('gets the same structure as a new one', async () => {
                assert.equal(versionOf(app), version);
                await openDatabase(fresh);
                await openDatabase(app);
                assert.equal(versionOf(app), versionOf(fresh));
                assert.deepEqual(schemaOf(app), schemaOf(fresh));
                assert.deepEqual(app.rows('PRAGMA foreign_key_check'), []);
                assert.deepEqual(app.rows('PRAGMA integrity_check'), [{ integrity_check: 'ok' }]);
            });

            test('keeps tasks and goals', () => {
                assert.deepEqual(app.rows('SELECT title, notes, due_date, repeat, goal_id, goal_amount, done_count FROM tasks'), [
                    { title: 'Call the bank', notes: 'Ask about the card', due_date: '2026-12-05', repeat: null, goal_id: null, goal_amount: null, done_count: 0 },
                    // Before version 15 it was not counted: the number comes from the entries of the goal.
                    { title: 'Lesson', notes: null, due_date: '2026-12-03', repeat: 'daily', goal_id: 1, goal_amount: 30, done_count: version < 15 ? 2 : 0 },
                    { title: 'Done task', notes: null, due_date: null, repeat: null, goal_id: null, goal_amount: null, done_count: 0 },
                ]);
                assert.deepEqual(app.rows('SELECT title, emoji, target, archived_at IS NOT NULL AS archived FROM goals'), [
                    { title: 'Language', emoji: 'book', target: 30, archived: 0 },
                    // There is no icon for this emoji.
                    { title: 'Old goal', emoji: 'flag', target: 1, archived: 1 },
                ]);
                assert.deepEqual(app.rows('SELECT amount, task_id FROM goal_logs'), [
                    { amount: 30, task_id: 2 },
                    { amount: 30, task_id: 2 },
                    { amount: 15, task_id: null },
                ]);
            });

            test('keeps finances, and the names and limits that the user gave', async () => {
                const money = app.load('features/money/money-repo.ts');
                const categories = await money.listCategories('expense');
                assert.deepEqual(
                    [1, 2, 3, 15].map((id) => {
                        const { title, emoji, code, monthlyBudget } = categories.find((category) => category.id === id);
                        return [title, emoji, code, monthlyBudget];
                    }),
                    [
                        ['Продукти', 'cart', 'groceries', null],
                        ['Food at home', 'food', 'cafe', null],
                        ['Транспорт', 'bus', 'transport', 500000],
                        ['My category', 'gift', null, null],
                    ],
                );
                const entries = (await money.listEntries('2026-12-01', '2026-12-31')).map(
                    ({ amount, note, categoryTitle }) => `${amount} ${note ?? ''} ${categoryTitle}`,
                );
                const expected = ['8500 Coffee Food at home', '2000000  Без категорії', '30000 Present My category'];
                if (version >= 6) expected.push('42000 Abroad Транспорт');
                if (version >= 10) expected.push('5000 Shop Продукти');
                if (version >= 13) expected.push('21000 Music Транспорт');
                assert.deepEqual(entries.sort(), expected.sort());
            });

            test('keeps everything else that this version had', () => {
                const LATER = {
                    chat_messages: [7, 'SELECT text FROM chat_messages JOIN chats ON chats.id = chat_id', { text: 'Hello' }],
                    chat_sections: [8, 'SELECT s.title FROM chats JOIN chat_sections s ON s.id = section_id', { title: 'Home' }],
                    money_rules: [10, 'SELECT pattern, category_id FROM money_rules', { pattern: 'shop', category_id: 1 }],
                    memories: [11, 'SELECT text FROM memories', { text: 'Likes tea' }],
                    subscriptions: [12, 'SELECT title, amount, currency FROM subscriptions', { title: 'Music', amount: 500, currency: 'USD' }],
                    savings: [
                        14,
                        'SELECT title, amount, currency FROM savings_goals g JOIN savings_moves m ON m.goal_id = g.id',
                        { title: 'Trip', amount: 100000, currency: 'UAH' },
                    ],
                    achievements: [15, 'SELECT key, step FROM achievements', { key: 'streak', step: 1 }],
                    account: [17, 'SELECT enabled, cursor FROM sync_state', { enabled: 1, cursor: 40 }],
                    events: [20, 'SELECT title, location, repeat FROM events', { title: 'Yoga', location: 'Park', repeat: 'weekly' }],
                };
                for (const [name, [since, query, row]] of Object.entries(LATER)) {
                    if (version >= since) assert.deepEqual(app.rows(query), [row], name);
                }
            });

            test('every record is ready for sync, once', () => {
                const { SYNC_ENTITIES } = app.load('features/db/sync-entities.ts');
                for (const { table, localKey } of SYNC_ENTITIES) {
                    assert.deepEqual(
                        app.rows(`SELECT local_key AS key FROM sync_records WHERE entity = '${table}' AND deleted = 0 ORDER BY 1`),
                        app.rows(`SELECT ${localKey(table)} AS key FROM ${table} ORDER BY 1`),
                        table,
                    );
                }
            });
        });
    }
});

test('there is a database of the version before the current one', async () => {
    const app = createApp();
    await openDatabase(app);
    const newest = Math.max(...DATABASES.map(({ version }) => version));
    assert.ok(newest >= versionOf(app) - 1, `Add a database of version ${versionOf(app) - 1} to tests/db/old`);
});

test('an update that fails halfway changes nothing and can be repeated', async () => {
    const { sql } = DATABASES.find(({ version }) => version === 14);
    // This table is in the way of one of the last steps.
    const app = createApp({ database: `${sql}\nCREATE TABLE events (id INTEGER);` });
    const before = schemaOf(app);
    await assert.rejects(openDatabase(app), /events/);
    assert.equal(versionOf(app), 14);
    assert.deepEqual(schemaOf(app), before);

    app.sql('DROP TABLE events');
    await openDatabase(app);
    assert.ok(versionOf(app) > 14);
    assert.equal(app.rows('SELECT id FROM tasks').length, 3);
});

test('a database from a newer app is not touched', async () => {
    const app = createApp({ database: 'CREATE TABLE future (id INTEGER); PRAGMA user_version = 999;' });
    await assert.rejects(openDatabase(app), /новіша/);
    assert.deepEqual(app.rows('SELECT name FROM sqlite_master'), [{ name: 'future' }]);
});
