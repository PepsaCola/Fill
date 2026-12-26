import type { SQLiteDatabase } from 'expo-sqlite';

import type { DEFAULT_CATEGORIES } from '@/features/money/category-codes';

import { NOW_MS, SYNC_ENTITIES, type SyncEntity } from './sync-entities';

// Облік змін для синхронізації між пристроями.
//
// Номери записів (id) у кожного пристрою свої: запис 5 на телефоні й запис 5 у вебі — різні речі.
// Тому поруч із даними ведемо таблицю sync_records: спільний для всіх пристроїв номер запису,
// коли його змінено, чи видалено й чи відправлено. Її заповнюють тригери бази, тож решта коду
// пише дані, як і раніше, і не може забути позначити зміну.

const RANDOM_UID = 'lower(hex(randomblob(16)))';
// Час «слабкої» появи запису: старіший за будь-яку правку людини.
const AUTO_INSERT_TIME = 1;

/** Номер для нового рядка. Якщо спільний номер уже має інший живий запис, беремо випадковий. */
function uidFor({ table, sharedUid }: SyncEntity, row: string): string {
    if (!sharedUid) return RANDOM_UID;
    const uid = sharedUid(row);
    return `CASE
        WHEN (${uid}) IS NULL THEN ${RANDOM_UID}
        WHEN EXISTS (SELECT 1 FROM sync_records WHERE entity = '${table}' AND uid = (${uid}) AND deleted = 0) THEN ${RANDOM_UID}
        ELSE (${uid})
    END`;
}

/** Умова «рядок змінив сам Fill»: решта колонок такі, як були. */
function isAutoUpdate({ columns, refs = [], autoUpdate }: SyncEntity): string {
    const auto = autoUpdate?.columns ?? [];
    const same = (column: string) => `NEW.${column} IS OLD.${column}`;
    const checks = columns.filter((column) => !auto.includes(column)).map(same);
    // Пов'язаний запис видалили, і база сама прибрала посилання на нього.
    for (const { column } of refs) checks.push(`(${same(column)} OR NEW.${column} IS NULL)`);
    if (autoUpdate?.when) checks.push(`((${autoUpdate.when}) OR (${auto.map(same).join(' AND ')}))`);
    return checks.join(' AND ');
}

function triggersFor(entity: SyncEntity): string {
    const { table, columns, refs = [], localKey, sharedUid, autoInsert } = entity;
    // Нова зміна завжди пізніша за попередню, навіть якщо годинник пристрою відстає.
    const nextTime = `MAX(${NOW_MS}, changed_at + 1)`;
    const insertTime = autoInsert ? `CASE WHEN ${autoInsert('NEW')} THEN ${AUTO_INSERT_TIME} ELSE ${NOW_MS} END` : NOW_MS;
    const changed = [...columns, ...refs.map((ref) => ref.column)]
        .map((column) => `NEW.${column} IS NOT OLD.${column}`)
        .join(' OR ');
    // Запис видалили, а потім він з'явився знову (наприклад, повторний імпорт): оживляємо його номер.
    // Без ON CONFLICT: INSERT OR IGNORE, що викликав тригер, підмінив би правило конфлікту.
    const revive = sharedUid
        ? `UPDATE sync_records
           SET local_key = ${localKey('NEW')}, deleted = 0, changed_at = ${nextTime}, revision = revision + 1
           WHERE entity = '${table}' AND uid = (${sharedUid('NEW')}) AND deleted = 1;`
        : '';
    return `
        CREATE TRIGGER sync_${table}_insert AFTER INSERT ON ${table} BEGIN
            ${revive}
            INSERT INTO sync_records (entity, uid, local_key, changed_at)
            SELECT '${table}', ${uidFor(entity, 'NEW')}, ${localKey('NEW')}, ${insertTime}
            WHERE NOT EXISTS (
                SELECT 1 FROM sync_records WHERE entity = '${table}' AND local_key = ${localKey('NEW')}
            );
        END;
        CREATE TRIGGER sync_${table}_update AFTER UPDATE ON ${table} WHEN ${changed} BEGIN
            UPDATE sync_records
            SET changed_at = CASE WHEN ${isAutoUpdate(entity)} THEN changed_at + 1 ELSE ${nextTime} END,
                revision = revision + 1
            WHERE entity = '${table}' AND local_key = ${localKey('OLD')};
        END;
        CREATE TRIGGER sync_${table}_delete AFTER DELETE ON ${table} BEGIN
            UPDATE sync_records
            SET local_key = NULL, deleted = 1, changed_at = ${nextTime}, revision = revision + 1
            WHERE entity = '${table}' AND local_key = ${localKey('OLD')};
        END;
    `;
}

/**
 * Створює облік змін і заносить у нього все, що вже є в базі. Викликається з міграції 16.
 * Для нової таблиці додай її окремою міграцією: ця на пристроях уже виконана.
 */
export async function createSyncTracking(
    db: SQLiteDatabase,
    defaultCategories: typeof DEFAULT_CATEGORIES,
): Promise<void> {
    // uid — спільний номер; local_key — ключ рядка на цьому пристрої, NULL після видалення.
    // revision зростає з кожною зміною, synced_revision — яку з них уже відправлено:
    // запис чекає на відправлення, доки revision > synced_revision.
    await db.execAsync(`
        CREATE TABLE sync_records (
                                      entity TEXT NOT NULL,
                                      uid TEXT NOT NULL,
                                      local_key TEXT,
                                      changed_at INTEGER NOT NULL,
                                      deleted INTEGER NOT NULL DEFAULT 0,
                                      revision INTEGER NOT NULL DEFAULT 1,
                                      synced_revision INTEGER NOT NULL DEFAULT 0,
                                      PRIMARY KEY (entity, uid),
                                      UNIQUE (entity, local_key)
        );
        CREATE INDEX sync_records_pending ON sync_records (entity) WHERE revision > synced_revision;
    `);

    // Номер списання будується з номера підписки, тож підписки йдуть раніше за витрати.
    // INSERT OR IGNORE з другим проходом: два списання однієї підписки за день не мають зламати міграцію.
    for (const { table, localKey, sharedUid } of SYNC_ENTITIES) {
        const shared = sharedUid ? `COALESCE(${sharedUid(table)}, ${RANDOM_UID})` : RANDOM_UID;
        await db.execAsync(`
            INSERT OR IGNORE INTO sync_records (entity, uid, local_key, changed_at)
            SELECT '${table}', ${shared}, ${localKey(table)}, ${NOW_MS} FROM ${table};
            INSERT INTO sync_records (entity, uid, local_key, changed_at)
            SELECT '${table}', ${RANDOM_UID}, ${localKey(table)}, ${NOW_MS} FROM ${table}
            WHERE NOT EXISTS (
                SELECT 1 FROM sync_records WHERE entity = '${table}' AND local_key = ${localKey(table)}
            );
        `);
    }

    // Початкова категорія, якої не торкалися, — «найдавніша зміна»: на новому пристрої
    // вона не перезапише назву чи бюджет, які людина задала на старому.
    for (const [index, [kind, title, badge]] of defaultCategories.entries()) {
        await db.runAsync(
            `UPDATE sync_records SET changed_at = 0
             WHERE entity = 'money_categories' AND EXISTS (
                 SELECT 1 FROM money_categories
                 WHERE id = ? AND CAST(id AS TEXT) = sync_records.local_key AND kind = ? AND title = ? AND emoji = ?
                   AND monthly_budget IS NULL AND archived_at IS NULL
             )`,
            index + 1,
            kind,
            title,
            badge,
        );
    }
}

/** Вимикає облік змін таблиці, наприклад на час міграції. */
export async function dropSyncTriggers(db: SQLiteDatabase, table: string): Promise<void> {
    await db.execAsync(`
        DROP TRIGGER IF EXISTS sync_${table}_insert;
        DROP TRIGGER IF EXISTS sync_${table}_update;
        DROP TRIGGER IF EXISTS sync_${table}_delete;
    `);
}

/** Вмикає облік змін таблиці. Після зміни її колонок у SYNC_ENTITIES тригери треба створити наново. */
export async function createSyncTriggers(db: SQLiteDatabase, table: string): Promise<void> {
    const entity = SYNC_ENTITIES.find((item) => item.table === table);
    if (entity) await db.execAsync(triggersFor(entity));
}

/** Тригери обліку й таблиці обміну із сервером. Викликається з міграції 17. */
export async function createSyncExchange(db: SQLiteDatabase): Promise<void> {
    for (const { table } of SYNC_ENTITIES) {
        await dropSyncTriggers(db, table);
        await createSyncTriggers(db, table);
    }
    // sync_state — один рядок: з яким акаунтом обмінюється пристрій і яку зміну отримав останньою.
    // sync_inbox — отримані зміни, які ще не внесено в дані. Тут чекають і записи з новішої версії Fill.
    await db.execAsync(`
        CREATE TABLE sync_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            account TEXT,
            enabled INTEGER NOT NULL DEFAULT 0,
            cursor INTEGER NOT NULL DEFAULT 0,
            synced_at INTEGER
        );
        INSERT INTO sync_state (id) VALUES (1);
        CREATE TABLE sync_inbox (
            entity TEXT NOT NULL,
            uid TEXT NOT NULL,
            version INTEGER NOT NULL,
            changed_at INTEGER NOT NULL,
            deleted INTEGER NOT NULL,
            format INTEGER NOT NULL,
            encrypted INTEGER NOT NULL,
            payload TEXT,
            PRIMARY KEY (entity, uid)
        );
    `);
}