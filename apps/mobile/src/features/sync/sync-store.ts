import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from '@/features/db/database';
import { SYNC_ENTITIES, type SyncEntity, type SyncPayload, type SyncRef } from '@/features/db/sync-entities';

// Синхронізація з боку бази: що відправити, куди скласти отримане і як внести його в дані.

const PAGE_SIZE = 300;
// Зміни вносимо невеликими частинами, щоб не блокувати базу надовго.
const APPLY_CHUNK = 100;

type Payload = SyncPayload;

/** Запис у тому вигляді, в якому він лежить на сервері. */
export type RemoteRecord = {
    entity: string;
    uid: string;
    version: number;
    changed_at: number;
    deleted: boolean;
    format: number;
    encrypted: boolean;
    payload: unknown;
};

export type OutgoingChange = {
    entity: string;
    uid: string;
    changed_at: number;
    deleted: boolean;
    format: number;
    payload: Payload | null;
};

/** Зміна разом із номером, який позначимо відправленим. */
export type PendingChange = { change: OutgoingChange; revision: number };

export type SyncState = {
    account: string | null;
    enabled: boolean;
    cursor: number;
    syncedAt: number | null;
};

type Tracked = {
    uid: string;
    local_key: string | null;
    changed_at: number;
    revision: number;
    synced_revision: number;
};

type InboxRow = { entity: string; uid: string; version: number; changed_at: number; deleted: number; payload: string | null };

// Записи з новішої версії Fill або зашифровані чекають, доки застосунок навчиться їх читати.
const formatOf = ({ format = 1 }: SyncEntity): number => format;
// Видалення прочитає будь-яка версія.
const formatFor = (entity: SyncEntity, payload: Payload | null): number =>
    payload === null ? 1 : (entity.formatFor?.(payload) ?? formatOf(entity));
const READABLE = `encrypted = 0 AND format <= CASE entity ${SYNC_ENTITIES.map(
    (entity) => `WHEN '${entity.table}' THEN ${formatOf(entity)}`,
).join(' ')} ELSE 0 END`;

export async function loadSyncState(): Promise<SyncState> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ account: string | null; enabled: number; cursor: number; synced_at: number | null }>(
        'SELECT account, enabled, cursor, synced_at FROM sync_state WHERE id = 1',
    );
    return {
        account: row?.account ?? null,
        enabled: row?.enabled === 1,
        cursor: row?.cursor ?? 0,
        syncedAt: row?.synced_at ?? null,
    };
}

/** Вмикає обмін для акаунта. Якщо раніше тут був інший, обмін починається з нуля. */
export async function linkAccount(account: string): Promise<void> {
    const state = await loadSyncState();
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
        if (state.account !== account) {
            await db.execAsync(`
                DELETE FROM sync_inbox;
                DELETE FROM sync_records WHERE deleted = 1;
                UPDATE sync_records SET synced_revision = 0;
                UPDATE sync_state SET cursor = 0, synced_at = NULL;
            `);
        }
        await db.runAsync('UPDATE sync_state SET account = ?, enabled = 1', account);
    });
}

export async function turnSyncOff(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE sync_state SET enabled = 0');
}

export async function saveSyncedAt(time: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE sync_state SET synced_at = ?', time);
}

/** Чи є зміни, яких сервер ще не бачив. */
export async function hasPendingChanges(): Promise<boolean> {
    const db = await getDatabase();
    const row = await db.getFirstAsync('SELECT 1 FROM sync_records WHERE revision > synced_revision LIMIT 1');
    return row !== null;
}

/** Складає отримані зміни у «вхідні» й запам'ятовує, на якій зупинилися. */
export async function saveIncoming(records: RemoteRecord[], cursor: number): Promise<void> {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
        for (const record of records) {
            await db.runAsync(
                `INSERT OR REPLACE INTO sync_inbox (entity, uid, version, changed_at, deleted, format, encrypted, payload)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                record.entity,
                record.uid,
                record.version,
                record.changed_at,
                record.deleted ? 1 : 0,
                record.format,
                record.encrypted ? 1 : 0,
                record.payload === null ? null : JSON.stringify(record.payload),
            );
        }
        await db.runAsync('UPDATE sync_state SET cursor = ?', cursor);
    });
}

// --- Відправлення ---

/** Прибирає те, чого сервер не прийме: нульовий символ і половинки емодзі, які лишає обрізання тексту. */
function cleanText(text: string): string {
    return Array.from(text)
        .filter((char) => char !== '\0' && !(char.length === 1 && char >= '\uD800' && char <= '\uDFFF'))
        .join('');
}

/** Колонки запису; замість id пов'язаних записів — їхні спільні номери. */
function payloadColumns({ table, columns, refs = [] }: SyncEntity): string {
    return [
        ...columns.map((column) => `t.${column} AS ${column}`),
        ...refs.map(
            ({ column, entity }) =>
                `(SELECT uid FROM sync_records WHERE entity = '${entity}' AND local_key = CAST(t.${column} AS TEXT)) AS ${column}`,
        ),
    ].join(', ');
}

function toPayload({ columns, refs = [] }: SyncEntity, row: Payload): Payload {
    const payload: Payload = {};
    for (const column of [...columns, ...refs.map((ref) => ref.column)]) {
        const value = row[column] ?? null;
        payload[column] = typeof value === 'string' ? cleanText(value) : value;
    }
    return payload;
}

async function readLocal(db: SQLiteDatabase, entity: SyncEntity, localKey: string): Promise<Payload | null> {
    const row = await db.getFirstAsync<Payload>(
        `SELECT ${payloadColumns(entity)} FROM ${entity.table} AS t WHERE ${entity.whereKey}`,
        localKey,
    );
    return row ? toPayload(entity, row) : null;
}

/** Проходить невідправлені зміни: спершу записи, на які посилаються інші. */
export async function eachPending(visit: (pending: PendingChange) => Promise<void>): Promise<void> {
    const db = await getDatabase();
    for (const entity of SYNC_ENTITIES) {
        let after = '';
        while (true) {
            const rows = await db.getAllAsync<Tracked>(
                `SELECT uid, local_key, changed_at, revision, synced_revision FROM sync_records AS r
                 WHERE entity = ? AND revision > synced_revision AND uid > ?
                   AND NOT EXISTS (SELECT 1 FROM sync_inbox AS i WHERE i.entity = r.entity AND i.uid = r.uid)
                 ORDER BY uid LIMIT ${PAGE_SIZE}`,
                entity.table,
                after,
            );
            for (const row of rows) {
                const payload = row.local_key === null ? null : await readLocal(db, entity, row.local_key);
                // Запис устигли видалити, поки ми читали: його відправить наступний обмін.
                if (row.local_key !== null && !payload) continue;
                await visit({
                    revision: row.revision,
                    change: {
                        entity: entity.table,
                        uid: row.uid,
                        changed_at: row.changed_at,
                        deleted: payload === null,
                        format: formatFor(entity, payload),
                        payload,
                    },
                });
            }
            if (rows.length < PAGE_SIZE) break;
            after = rows[rows.length - 1].uid;
        }
    }
}

/**
 * Позначає зміни відправленими. Якщо запис тим часом змінили знову, він і далі чекає.
 * cursor задаємо, коли між нашими змінами на сервері не було чужих: свої назад не завантажуємо.
 */
export async function markSent(changes: PendingChange[], cursor: number | null): Promise<void> {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
        for (const { change, revision } of changes) {
            await db.runAsync(
                'UPDATE sync_records SET synced_revision = MAX(synced_revision, ?) WHERE entity = ? AND uid = ?',
                revision,
                change.entity,
                change.uid,
            );
        }
        if (cursor !== null) await db.runAsync('UPDATE sync_state SET cursor = ?', cursor);
    });
}

// --- Внесення отриманого ---

function findTracked(db: SQLiteDatabase, entity: string, uid: string): Promise<Tracked | null> {
    return db.getFirstAsync<Tracked>(
        'SELECT uid, local_key, changed_at, revision, synced_revision FROM sync_records WHERE entity = ? AND uid = ?',
        entity,
        uid,
    );
}

/** Чи перемагає місцева зміна: її ще не відправлено й вона новіша за отриману. */
function localWins(tracked: Tracked | null, changedAt: number): boolean {
    return tracked !== null && tracked.revision > tracked.synced_revision && tracked.changed_at > changedAt;
}

async function dropIncoming(db: SQLiteDatabase, { entity, uid }: InboxRow): Promise<void> {
    await db.runAsync('DELETE FROM sync_inbox WHERE entity = ? AND uid = ?', entity, uid);
}

/**
 * Позначає запис таким, як на сервері. expected — номер зміни після нашого запису:
 * якщо він більший, людина щойно змінила запис знову, і ту зміну ще треба відправити.
 */
async function markApplied(db: SQLiteDatabase, row: InboxRow, expected: number): Promise<void> {
    await db.runAsync(
        `UPDATE sync_records
         SET synced_revision = MIN(revision, ?), changed_at = CASE WHEN revision <= ? THEN ? ELSE changed_at END
         WHERE entity = ? AND uid = ?`,
        expected,
        expected,
        row.changed_at,
        row.entity,
        row.uid,
    );
}

type Resolved = { status: 'ready'; values: Payload } | { status: 'waiting' } | { status: 'orphan' };

/** Замінює спільні номери пов'язаних записів на id цього пристрою. */
async function resolveRefs(db: SQLiteDatabase, refs: readonly SyncRef[], payload: Payload): Promise<Resolved> {
    const values: Payload = {};
    for (const { column, entity, required } of refs) {
        if (!(column in payload)) {
            if (required) return { status: 'waiting' };
            continue;
        }
        const uid = payload[column];
        const parent = uid === null ? null : await findTracked(db, entity, String(uid));
        if (parent?.local_key) {
            values[column] = Number(parent.local_key);
            continue;
        }
        // Пов'язаний запис ще не прийшов або його поки не можна прочитати.
        if (uid !== null && !parent) {
            const isComing = await db.getFirstAsync(
                'SELECT 1 FROM sync_inbox WHERE entity = ? AND uid = ?',
                entity,
                String(uid),
            );
            if (isComing || required) return { status: 'waiting' };
        }
        if (required) return { status: 'orphan' };
        values[column] = null;
    }
    return { status: 'ready', values };
}

/** Дані з «конверта»: лише відомі колонки, лише прості значення. */
function readPayload({ columns, refs = [], upgrade }: SyncEntity, { uid, payload: text }: InboxRow): Payload | null {
    let raw: unknown = null;
    try {
        raw = text === null ? null : JSON.parse(text);
    } catch {
        return null;
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const payload: Payload = {};
    for (const column of [...columns, ...refs.map((ref) => ref.column)]) {
        const value = (raw as Record<string, unknown>)[column];
        if (value === undefined) continue;
        if (value !== null && typeof value !== 'string' && typeof value !== 'number') return null;
        payload[column] = value;
    }
    return upgrade ? upgrade(uid, payload) : payload;
}

/** Спільний номер іншого запису цього пристрою, який уже зайняв ті самі неповторні значення. */
async function findTwin(db: SQLiteDatabase, entity: SyncEntity, uid: string, values: Payload): Promise<Tracked | null> {
    const { table, unique, localKey } = entity;
    if (!unique || unique.some((column) => values[column] === null || values[column] === undefined)) return null;
    return db.getFirstAsync<Tracked>(
        `SELECT r.uid, r.local_key, r.changed_at, r.revision, r.synced_revision
         FROM ${table} JOIN sync_records AS r ON r.entity = '${table}' AND r.local_key = ${localKey(table)}
         WHERE ${unique.map((column) => `${table}.${column} = ?`).join(' AND ')} AND r.uid <> ?`,
        ...unique.map((column) => values[column]),
        uid,
    );
}

async function insertRow(db: SQLiteDatabase, entity: SyncEntity, row: InboxRow, values: Payload): Promise<void> {
    const { table, localKey } = entity;
    const names = Object.keys(values);
    const { lastInsertRowId } = await db.runAsync(
        `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
        ...names.map((name) => values[name]),
    );
    const added = await db.getFirstAsync<{ key: string }>(
        `SELECT ${localKey(table)} AS key FROM ${table} WHERE rowid = ?`,
        lastInsertRowId,
    );
    const key = added?.key ?? String(lastInsertRowId);
    // Тригер дав рядку свій номер. Замінюємо його на спільний.
    await db.runAsync('DELETE FROM sync_records WHERE entity = ? AND local_key = ? AND uid <> ?', table, key, row.uid);
    await db.runAsync(
        `INSERT INTO sync_records (entity, uid, local_key, changed_at, revision, synced_revision) VALUES (?, ?, ?, ?, 1, 1)
             ON CONFLICT (entity, uid) DO UPDATE SET
                local_key = excluded.local_key,
                changed_at = excluded.changed_at,
                deleted = 0,
                synced_revision = revision`,
        table,
        row.uid,
        key,
        row.changed_at,
    );
}

async function updateRow(
    db: SQLiteDatabase,
    { table, whereKey, keepLater = [] }: SyncEntity,
    localKey: string,
    values: Payload,
): Promise<void> {
    const names = Object.keys(values);
    if (names.length === 0) return;
    const set = names.map((name) =>
        keepLater.includes(name) ? `${name} = NULLIF(MAX(COALESCE(${name}, ''), COALESCE(?, '')), '')` : `${name} = ?`,
    );
    await db.runAsync(
        `UPDATE ${table} SET ${set.join(', ')} WHERE ${whereKey}`,
        ...names.map((name) => values[name]),
        localKey,
    );
}

/** Вносить новий або змінений запис. Повертає, чи змінилися дані. */
async function applyUpsert(db: SQLiteDatabase, entity: SyncEntity, row: InboxRow): Promise<boolean> {
    const tracked = await findTracked(db, row.entity, row.uid);
    const payload = readPayload(entity, row);
    if (localWins(tracked, row.changed_at)) {
        // The local change wins, but a column from keepLater never goes back: otherwise a subscription payment
        // that was recorded and then deleted on another device would be recorded here again.
        const later = Object.fromEntries(
            (entity.keepLater ?? []).flatMap((name) => (payload?.[name] ? [[name, payload[name]]] : [])),
        );
        if (tracked?.local_key) await updateRow(db, entity, tracked.local_key, later);
        await dropIncoming(db, row);
        return false;
    }
    // Незрозумілий запис лишаємо у «вхідних»: решті він не заважає.
    if (!payload) return false;
    const refs = await resolveRefs(db, entity.refs ?? [], payload);
    if (refs.status === 'waiting') return false;
    if (refs.status === 'orphan') {
        await dropIncoming(db, row);
        return false;
    }
    const values = { ...payload, ...refs.values };

    // Той самий запис з'явився на двох пристроях під різними номерами. Кожен пристрій лишає менший номер.
    const twin = await findTwin(db, entity, row.uid, values);
    if (twin && twin.uid < row.uid) {
        if (tracked?.local_key) {
            await db.runAsync(`DELETE FROM ${entity.table} WHERE ${entity.whereKey}`, tracked.local_key);
        } else {
            await db.runAsync(
                `INSERT INTO sync_records (entity, uid, changed_at, deleted) VALUES (?, ?, ?, 1)
                     ON CONFLICT (entity, uid) DO UPDATE SET changed_at = excluded.changed_at, revision = revision + 1`,
                row.entity,
                row.uid,
                Math.max(Date.now(), row.changed_at + 1),
            );
        }
        await dropIncoming(db, row);
        return true;
    }
    if (twin?.local_key) await db.runAsync(`DELETE FROM ${entity.table} WHERE ${entity.whereKey}`, twin.local_key);

    let isChanged = true;
    if (tracked?.local_key) {
        const local = await readLocal(db, entity, tracked.local_key);
        isChanged = Object.keys(payload).some((name) => local?.[name] !== payload[name]);
        if (isChanged) await updateRow(db, entity, tracked.local_key, values);
        await markApplied(db, row, tracked.revision + (isChanged ? 1 : 0));
    } else {
        await insertRow(db, entity, row, values);
    }
    await dropIncoming(db, row);
    return isChanged;
}

/** Записи інших таблиць, у яких база прибере посилання на видалений рядок. */
async function listReferrers(db: SQLiteDatabase, table: string, localKey: string): Promise<(Tracked & { entity: string })[]> {
    const result: (Tracked & { entity: string })[] = [];
    for (const child of SYNC_ENTITIES) {
        for (const ref of child.refs ?? []) {
            if (ref.entity !== table || ref.required) continue;
            const rows = await db.getAllAsync<Tracked>(
                `SELECT r.uid, r.local_key, r.changed_at, r.revision, r.synced_revision
                 FROM ${child.table} JOIN sync_records AS r
                   ON r.entity = '${child.table}' AND r.local_key = ${child.localKey(child.table)}
                 WHERE ${child.table}.${ref.column} = CAST(? AS INTEGER)`,
                localKey,
            );
            result.push(...rows.map((row) => ({ ...row, entity: child.table })));
        }
    }
    return result;
}

async function applyDeletion(db: SQLiteDatabase, entity: SyncEntity, row: InboxRow): Promise<boolean> {
    const tracked = await findTracked(db, row.entity, row.uid);
    await dropIncoming(db, row);
    if (localWins(tracked, row.changed_at)) return false;
    if (!tracked) {
        await db.runAsync(
            `INSERT INTO sync_records (entity, uid, changed_at, deleted, revision, synced_revision) VALUES (?, ?, ?, 1, 1, 1)`,
            row.entity,
            row.uid,
            row.changed_at,
        );
        return false;
    }
    if (tracked.local_key === null) {
        await markApplied(db, row, tracked.revision);
        return false;
    }
    const referrers = await listReferrers(db, entity.table, tracked.local_key);
    await db.runAsync(`DELETE FROM ${entity.table} WHERE ${entity.whereKey}`, tracked.local_key);
    // Посилання зникають на кожному пристрої самі: це не зміна, про яку треба повідомляти інші.
    for (const { entity: table, uid, changed_at, revision, synced_revision } of referrers) {
        await db.runAsync(
            `UPDATE sync_records SET changed_at = ?, revision = ?, synced_revision = ?
             WHERE entity = ? AND uid = ? AND deleted = 0 AND revision <= ?`,
            changed_at,
            revision,
            synced_revision,
            table,
            uid,
            revision + 1,
        );
    }
    await markApplied(db, row, tracked.revision + 1);
    return true;
}

/** Проходить «вхідні» одного виду невеликими частинами. Повертає, скільки записів змінилося. */
async function applyPart(entity: SyncEntity, deleted: boolean): Promise<number> {
    const db = await getDatabase();
    let changed = 0;
    let after = 0;
    while (true) {
        const rows = await db.getAllAsync<InboxRow>(
            `SELECT entity, uid, version, changed_at, deleted, payload FROM sync_inbox
             WHERE entity = ? AND deleted = ? AND version > ? AND ${READABLE}
             ORDER BY version LIMIT ${APPLY_CHUNK}`,
            entity.table,
            deleted ? 1 : 0,
            after,
        );
        if (rows.length === 0) return changed;
        await db.withTransactionAsync(async () => {
            for (const row of rows) {
                try {
                    const isChanged = await (deleted ? applyDeletion : applyUpsert)(db, entity, row);
                    if (isChanged) changed += 1;
                } catch {
                    // База не прийняла запис: він лишається у «вхідних», а решта синхронізується далі.
                }
            }
        });
        after = rows[rows.length - 1].version;
    }
}

/** Вносить отримані зміни в дані. Повертає, скільки записів змінилося. */
export async function applyIncoming(): Promise<number> {
    const db = await getDatabase();
    if (!(await db.getFirstAsync(`SELECT 1 FROM sync_inbox WHERE ${READABLE} LIMIT 1`))) return 0;
    // Видалене ще до знайомства з цим пристроєм: тут його й не було, лишаємо тільки позначку.
    await db.withTransactionAsync(async () => {
        const tables = SYNC_ENTITIES.map(({ table }) => `'${table}'`).join(', ');
        const unseen = `deleted = 1 AND ${READABLE} AND entity IN (${tables})`;
        await db.execAsync(`
            INSERT OR IGNORE INTO sync_records (entity, uid, changed_at, deleted, revision, synced_revision)
            SELECT entity, uid, changed_at, 1, 1, 1 FROM sync_inbox WHERE ${unseen};
            DELETE FROM sync_inbox WHERE ${unseen} AND EXISTS (
                SELECT 1 FROM sync_records AS r
                WHERE r.entity = sync_inbox.entity AND r.uid = sync_inbox.uid AND r.deleted = 1
                  AND r.revision = r.synced_revision
            );
        `);
    });
    let changed = 0;
    for (const entity of SYNC_ENTITIES) changed += await applyPart(entity, false);
    // Видалення — в кінці й від залежних записів до головних.
    for (const entity of [...SYNC_ENTITIES].reverse()) changed += await applyPart(entity, true);
    return changed;
}
