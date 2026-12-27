// Devices of people who use Fill with an account.
const assert = require('node:assert/strict');

const { createApp } = require('./app');

const PASSWORD = 'a long password 1';

/** A device where the person has signed in; the account is created if there is none. Sync is still off. */
async function createDevice(server, email = 'me@example.com', options = {}) {
    const app = createApp({ server, ...options });
    const account = app.load('features/account/account.ts');
    const sync = app.load('features/sync/sync.ts');
    if (!server.accounts.has(email)) {
        await account.signUp(email, PASSWORD);
        await account.confirmEmail(email, server.code);
    }
    assert.deepEqual(await account.signIn(email, PASSWORD), { ok: true });
    await app.load('features/db/database.ts').getDatabase();
    return {
        ...app,
        account,
        sync,
        /** Exchanges data and checks that nothing went wrong. */
        async exchange() {
            await (sync.getSyncStatus()?.isOn ? sync.syncNow() : sync.enableSync());
            assert.equal(sync.getSyncStatus().error, null);
        },
        pending: () => app.rows('SELECT entity, uid FROM sync_records WHERE revision > synced_revision').length,
    };
}

/**
 * Everything on the device that is shared between devices: { table: { common number: record } }.
 * Links are shown as common numbers too, because ids differ.
 */
function sharedData(app) {
    const { SYNC_ENTITIES } = app.load('features/db/sync-entities.ts');
    const data = {};
    for (const { table, columns, refs = [], localKey } of SYNC_ENTITIES) {
        const links = refs.map(
            ({ column, entity }) =>
                `(SELECT uid FROM sync_records WHERE entity = '${entity}' AND local_key = CAST(${table}.${column} AS TEXT)) AS ${column}`,
        );
        const rows = app.rows(
            `SELECT r.uid AS uid, ${[...columns.map((column) => `${table}.${column}`), ...links].join(', ')}
             FROM ${table} LEFT JOIN sync_records r ON r.entity = '${table}' AND r.local_key = ${localKey(table)} ORDER BY r.uid`,
        );
        data[table] = Object.fromEntries(rows.map(({ uid, ...row }) => [uid, row]));
        assert.equal(Object.keys(data[table]).length, rows.length, `every record in ${table} has its own common number`);
    }
    return data;
}

module.exports = { PASSWORD, createDevice, sharedData };
