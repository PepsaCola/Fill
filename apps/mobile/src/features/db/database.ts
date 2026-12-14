import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

// Локальна база Fill. Усі дані лишаються на пристрої.
const DATABASE_NAME = 'fill.db';
const SCHEMA_VERSION = 5;

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function migrate(db: SQLite.SQLiteDatabase): Promise<void> {
    // Налаштування з'єднання задаємо поза транзакцією міграції.
    if (Platform.OS !== 'web') {
        await db.execAsync('PRAGMA journal_mode = WAL;');
    }
    await db.execAsync('PRAGMA foreign_keys = ON;');

    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const version = row?.user_version ?? 0;
    if (version > SCHEMA_VERSION) {
        throw new Error('База даних новіша, ніж ця версія Fill.');
    }
    if (version === SCHEMA_VERSION) return;

    // Кожна нова версія схеми додає свій блок нижче; старі дані не видаляються.
    await db.withTransactionAsync(async () => {
        if (version < 1) {
            await db.execAsync(`
                CREATE TABLE tasks (
                                       id INTEGER PRIMARY KEY AUTOINCREMENT,
                                       title TEXT NOT NULL,
                                       notes TEXT,
                                       due_date TEXT,
                                       created_at INTEGER NOT NULL,
                                       completed_at INTEGER
                );
                CREATE INDEX tasks_open ON tasks (completed_at, due_date);
            `);
        }
        if (version < 2) {
            // Нагадування: коли нагадати (мс) і як часто повторювати.
            await db.execAsync(`
                ALTER TABLE tasks ADD COLUMN remind_at INTEGER;
                ALTER TABLE tasks ADD COLUMN repeat TEXT;
            `);
        }
        if (version < 3) {
            // Цілі (скільки часу чи разів на день або тиждень) і записи про виконання.
            await db.execAsync(`
                CREATE TABLE goals (
                                       id INTEGER PRIMARY KEY AUTOINCREMENT,
                                       title TEXT NOT NULL,
                                       emoji TEXT NOT NULL,
                                       unit TEXT NOT NULL,
                                       target INTEGER NOT NULL,
                                       period TEXT NOT NULL,
                                       created_at INTEGER NOT NULL,
                                       archived_at INTEGER
                );
                CREATE TABLE goal_logs (
                                           id INTEGER PRIMARY KEY AUTOINCREMENT,
                                           goal_id INTEGER NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
                                           amount INTEGER NOT NULL,
                                           day TEXT NOT NULL,
                                           logged_at INTEGER NOT NULL
                );
                CREATE INDEX goal_logs_goal_day ON goal_logs (goal_id, day);
                CREATE INDEX goal_logs_day ON goal_logs (day);
            `);
        }
        if (version < 4) {
            // Гроші: категорії витрат і доходів та самі записи.
            // Суми зберігаємо в копійках (цілим числом), щоб не було похибок округлення.
            await db.execAsync(`
                CREATE TABLE money_categories (
                                                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                                                  kind TEXT NOT NULL,
                                                  title TEXT NOT NULL,
                                                  emoji TEXT NOT NULL,
                                                  monthly_budget INTEGER,
                                                  sort_order INTEGER NOT NULL DEFAULT 0,
                                                  created_at INTEGER NOT NULL,
                                                  archived_at INTEGER
                );
                CREATE TABLE money_entries (
                                               id INTEGER PRIMARY KEY AUTOINCREMENT,
                                               kind TEXT NOT NULL,
                                               amount INTEGER NOT NULL,
                                               currency TEXT NOT NULL DEFAULT 'UAH',
                                               category_id INTEGER REFERENCES money_categories (id) ON DELETE SET NULL,
                                               note TEXT,
                                               day TEXT NOT NULL,
                                               created_at INTEGER NOT NULL
                );
                CREATE INDEX money_entries_day ON money_entries (day);
                CREATE INDEX money_entries_category ON money_entries (category_id, day);
            `);
            // Початкові категорії: їх можна буде змінити або додати свої.
            const now = Date.now();
            const defaults: [string, string, string][] = [
                ['expense', 'Продукти', '🛒'],
                ['expense', 'Кафе', '🍽️'],
                ['expense', 'Транспорт', '🚌'],
                ['expense', 'Житло', '🏠'],
                ['expense', "Зв'язок", '📱'],
                ['expense', "Здоров'я", '💊'],
                ['expense', 'Одяг', '👕'],
                ['expense', 'Розваги', '🎉'],
                ['expense', 'Подарунки', '🎁'],
                ['expense', 'Інше', '📦'],
                ['income', 'Зарплата', '💼'],
                ['income', 'Підробіток', '💻'],
                ['income', 'Подарунки', '🎁'],
                ['income', 'Інше', '📦'],
            ];
            for (const [index, [kind, title, emoji]] of defaults.entries()) {
                await db.runAsync(
                    'INSERT INTO money_categories (kind, title, emoji, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
                    kind,
                    title,
                    emoji,
                    index,
                    now,
                );
            }
        }
        if (version < 5) {
            // Задачу можна прив'язати до цілі: виконана задача додає запис цілі.
            // goal_amount — скільки зарахувати (хвилин або разів); task_id у записі цілі
            // дає змогу скасувати запис, якщо задачу повернули в невиконані.
            await db.execAsync(`
                ALTER TABLE tasks ADD COLUMN goal_id INTEGER REFERENCES goals (id) ON DELETE SET NULL;
                ALTER TABLE tasks ADD COLUMN goal_amount INTEGER;
                ALTER TABLE goal_logs ADD COLUMN task_id INTEGER REFERENCES tasks (id) ON DELETE SET NULL;
                CREATE INDEX tasks_goal ON tasks (goal_id);
                CREATE INDEX goal_logs_task ON goal_logs (task_id);
            `);
        }
        await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    });
}

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await migrate(db);
    return db;
}

/** Спільне з'єднання з базою. Відкривається один раз, під час першого звернення. */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
    if (!databasePromise) {
        databasePromise = openDatabase().catch((error: unknown) => {
            // Наступне звернення спробує відкрити базу ще раз.
            databasePromise = null;
            throw error;
        });
    }
    return databasePromise;
}