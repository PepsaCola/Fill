import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import { DEFAULT_CATEGORY_BADGE, DEFAULT_GOAL_BADGE, toBadge } from '@/features/badges/badges';

// Локальна база Fill. Усі дані лишаються на пристрої.
const DATABASE_NAME = 'fill.db';
const SCHEMA_VERSION = 14;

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
                ['expense', 'Продукти', 'cart'],
                ['expense', 'Кафе', 'food'],
                ['expense', 'Транспорт', 'bus'],
                ['expense', 'Житло', 'home'],
                ['expense', "Зв'язок", 'phone'],
                ['expense', "Здоров'я", 'pill'],
                ['expense', 'Одяг', 'clothes'],
                ['expense', 'Розваги', 'party'],
                ['expense', 'Подарунки', 'gift'],
                ['expense', 'Інше', 'box'],
                ['income', 'Зарплата', 'work'],
                ['income', 'Підробіток', 'laptop'],
                ['income', 'Подарунки', 'gift'],
                ['income', 'Інше', 'box'],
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
        if (version < 6) {
            // Витрати в іншій валюті: amount і currency лишаються в гривнях (для підсумків і бюджетів),
            // а сума й валюта, як їх ввели, зберігаються окремо.
            await db.execAsync(`
                ALTER TABLE money_entries ADD COLUMN original_amount INTEGER;
                ALTER TABLE money_entries ADD COLUMN original_currency TEXT;
            `);
        }
        if (version < 7) {
            // Кілька чатів: самі чати й повідомлення в них.
            // title — назва чату; null, поки користувач нічого не написав.
            // event_proposal — картка події календаря у вигляді JSON.
            await db.execAsync(`
                CREATE TABLE chats (
                                       id INTEGER PRIMARY KEY AUTOINCREMENT,
                                       title TEXT,
                                       created_at INTEGER NOT NULL,
                                       updated_at INTEGER NOT NULL
                );
                CREATE TABLE chat_messages (
                                               id TEXT PRIMARY KEY,
                                               chat_id INTEGER NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
                                               role TEXT NOT NULL,
                                               text TEXT NOT NULL,
                                               created_at INTEGER NOT NULL,
                                               is_error INTEGER NOT NULL DEFAULT 0,
                                               event_proposal TEXT
                );
                CREATE INDEX chat_messages_chat ON chat_messages (chat_id, created_at);
                CREATE INDEX chats_updated ON chats (updated_at);
            `);
        }
        if (version < 8) {
            // Секції, щоб групувати чати. Чат без секції показується в «Недавніх».
            await db.execAsync(`
                CREATE TABLE chat_sections (
                                               id INTEGER PRIMARY KEY AUTOINCREMENT,
                                               title TEXT NOT NULL,
                                               sort_order INTEGER NOT NULL DEFAULT 0,
                                               created_at INTEGER NOT NULL
                );
                ALTER TABLE chats ADD COLUMN section_id INTEGER REFERENCES chat_sections (id) ON DELETE SET NULL;
                CREATE INDEX chats_section ON chats (section_id);
            `);
        }
        if (version < 9) {
            // Значки цілей і категорій: замість емодзі зберігаємо ключ іконки з набору.
            // Емодзі, якого немає в наборі, стає прапорцем (ціль) або коробкою (категорія).
            const goals = await db.getAllAsync<{ id: number; emoji: string }>('SELECT id, emoji FROM goals');
            for (const goal of goals) {
                await db.runAsync('UPDATE goals SET emoji = ? WHERE id = ?', toBadge(goal.emoji, DEFAULT_GOAL_BADGE), goal.id);
            }
            const categories = await db.getAllAsync<{ id: number; emoji: string }>('SELECT id, emoji FROM money_categories');
            for (const category of categories) {
                await db.runAsync(
                    'UPDATE money_categories SET emoji = ? WHERE id = ?',
                    toBadge(category.emoji, DEFAULT_CATEGORY_BADGE),
                    category.id,
                );
            }
        }
        if (version < 10) {
            // Імпорт виписок: import_key — відбиток операції з виписки, щоб повторний імпорт не дублював записи.
            // У записів, доданих вручну, він порожній (у SQLite кілька NULL в унікальному індексі дозволені).
            // money_rules — вивчені правила «опис з виписки → категорія».
            await db.execAsync(`
                ALTER TABLE money_entries ADD COLUMN import_key TEXT;
                CREATE UNIQUE INDEX money_entries_import ON money_entries (import_key);
                CREATE TABLE money_rules (
                                             id INTEGER PRIMARY KEY AUTOINCREMENT,
                                             kind TEXT NOT NULL,
                                             pattern TEXT NOT NULL,
                                             category_id INTEGER NOT NULL REFERENCES money_categories (id) ON DELETE CASCADE,
                                             created_at INTEGER NOT NULL,
                                             UNIQUE (kind, pattern)
                );
            `);
        }
        if (version < 11) {
            // Довга пам'ять Fill: короткі факти про користувача, які видно в усіх чатах.
            // summary і summarized_count у чатах — короткий підсумок розмови для нових чатів
            // і кількість повідомлень, з якої його зроблено (щоб не перераховувати без змін).
            await db.execAsync(`
                CREATE TABLE memories (
                                          id INTEGER PRIMARY KEY AUTOINCREMENT,
                                          text TEXT NOT NULL,
                                          created_at INTEGER NOT NULL
                );
                ALTER TABLE chats ADD COLUMN summary TEXT;
                ALTER TABLE chats ADD COLUMN summarized_count INTEGER NOT NULL DEFAULT 0;
            `);
        }
        if (version < 12) {
            // Підписки: регулярні списання. start_day — перше відоме списання, від нього рахуються наступні.
            // amount — у копійках (центах) своєї валюти.
            // subscription_dismissed — регулярні платежі, які користувач не вважає підписками,
            // щоб Fill більше не пропонував їх додати.
            await db.execAsync(`
                CREATE TABLE subscriptions (
                                               id INTEGER PRIMARY KEY AUTOINCREMENT,
                                               title TEXT NOT NULL,
                                               amount INTEGER NOT NULL,
                                               currency TEXT NOT NULL DEFAULT 'UAH',
                                               period TEXT NOT NULL,
                                               start_day TEXT NOT NULL,
                                               badge TEXT,
                                               category_id INTEGER REFERENCES money_categories (id) ON DELETE SET NULL,
                                               created_at INTEGER NOT NULL
                );
                CREATE TABLE subscription_dismissed (
                                                        key TEXT PRIMARY KEY,
                                                        created_at INTEGER NOT NULL
                );
            `);
        }
        if (version < 13) {
            // Підписки записуються у витрати самі в день списання.
            // auto_record — чи записувати; recorded_until — останній день, до якого списання вже записані
            // (або свідомо пропущені), щоб не записувати двічі й не відновлювати видалені записи.
            // subscription_id у записі — з якої підписки він; так виписка не дублює автозапис.
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            const pad = (n: number) => String(n).padStart(2, '0');
            const yesterdayKey = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
            await db.execAsync(`
                ALTER TABLE subscriptions ADD COLUMN auto_record INTEGER NOT NULL DEFAULT 1;
                ALTER TABLE subscriptions ADD COLUMN recorded_until TEXT;
                ALTER TABLE money_entries ADD COLUMN subscription_id INTEGER REFERENCES subscriptions (id) ON DELETE SET NULL;
                CREATE INDEX money_entries_subscription ON money_entries (subscription_id);
            `);
            // Наявні підписки починають записуватися з сьогодні: минулі списання не додаємо заднім числом.
            await db.runAsync('UPDATE subscriptions SET recorded_until = ?', yesterdayKey);
        }
        if (version < 14) {
            // Накопичення: на що відкладає користувач. target — ціль у копійках гривні, deadline — до якого дня (або NULL).
            // reached_at — коли зібрано всю суму; archived_at — прибране зі списку, але внески лишаються.
            // savings_moves — внески (amount > 0) і зняття (amount < 0) у копійках гривні.
            // Внески зменшують вільний залишок місяця, але витратами не вважаються.
            await db.execAsync(`
                CREATE TABLE savings_goals (
                                               id INTEGER PRIMARY KEY AUTOINCREMENT,
                                               title TEXT NOT NULL,
                                               badge TEXT NOT NULL,
                                               target INTEGER NOT NULL,
                                               deadline TEXT,
                                               created_at INTEGER NOT NULL,
                                               reached_at INTEGER,
                                               archived_at INTEGER
                );
                CREATE TABLE savings_moves (
                                               id INTEGER PRIMARY KEY AUTOINCREMENT,
                                               goal_id INTEGER NOT NULL REFERENCES savings_goals (id) ON DELETE CASCADE,
                                               amount INTEGER NOT NULL,
                                               day TEXT NOT NULL,
                                               note TEXT,
                                               created_at INTEGER NOT NULL
                );
                CREATE INDEX savings_moves_goal ON savings_moves (goal_id, day);
                CREATE INDEX savings_moves_day ON savings_moves (day);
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