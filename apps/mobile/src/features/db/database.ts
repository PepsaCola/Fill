import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import { DEFAULT_CATEGORY_BADGE, DEFAULT_GOAL_BADGE, toBadge } from '@/features/badges/badges';
import { DEFAULT_CATEGORIES, LATER_CATEGORIES } from '@/features/money/category-codes';

import { createSyncExchange, createSyncTracking, createSyncTriggers, dropSyncTriggers } from './sync-tracking';

// Локальна база Fill: застосунок завжди працює з нею, навіть без інтернету.
// Якщо людина ввімкнула синхронізацію, копія частини даних є і в її акаунті.
const DATABASE_NAME = 'fill.db';
const SCHEMA_VERSION = 21;

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Вбудованим категоріям дає коди, а їхні назви прибирає з бази: тепер вони в category-codes.ts.
 * Перейменовані лишаються зі своєю назвою. Облік змін на цей час вимкнено: кожен пристрій робить те саме,
 * а якби це рахувалося за свіжу правку, вона затерла б перейменування, зроблене на іншому пристрої.
 */
async function addCategoryCodes(db: SQLite.SQLiteDatabase): Promise<void> {
    await dropSyncTriggers(db, 'money_categories');
    for (const [index, [kind, oldTitle, , code]] of DEFAULT_CATEGORIES.entries()) {
        await db.runAsync(
            `UPDATE money_categories SET code = ?, title = CASE WHEN title = ? THEN '' ELSE title END
             WHERE id = ? AND kind = ?`,
            code,
            oldTitle,
            index + 1,
            kind,
        );
    }
    for (const [kind, oldTitle, code] of LATER_CATEGORIES) {
        await db.runAsync(
            "UPDATE money_categories SET code = ?, title = '' WHERE code IS NULL AND kind = ? AND title = ?",
            code,
            kind,
            oldTitle,
        );
    }
    await createSyncTriggers(db, 'money_categories');
}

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
            for (const [index, [kind, title, emoji]] of DEFAULT_CATEGORIES.entries()) {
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
        if (version < 15) {
            // Досягнення: отримані нагороди. Рядок не зникає, навіть якщо лічильник потім зменшився.
            // key — нагорода, step — її ступінь (з 1); seen_at — коли показано користувачу (NULL — ще ні).
            // done_count у задачі — скільки разів виконано повторювану: вона не закривається, а йде на наступний раз.
            await db.execAsync(`
                CREATE TABLE achievements (
                                              key TEXT NOT NULL,
                                              step INTEGER NOT NULL,
                                              earned_at INTEGER NOT NULL,
                                              seen_at INTEGER,
                                              PRIMARY KEY (key, step)
                );
                ALTER TABLE tasks ADD COLUMN done_count INTEGER NOT NULL DEFAULT 0;
            `);
            // Минулі виконання повторюваних задач відомі лише з записів цілей.
            await db.runAsync(
                `UPDATE tasks
                 SET done_count = (SELECT COUNT(*) FROM goal_logs WHERE goal_logs.task_id = tasks.id)
                 WHERE repeat IS NOT NULL AND completed_at IS NULL`,
            );
        }
        if (version < 18) {
            // Раніше за кроки 16 і 17: облік змін, який вони створюють, уже враховує цю колонку.
            await db.execAsync('ALTER TABLE money_categories ADD COLUMN code TEXT;');
        }
        if (version < 19) {
            // Основна валюта на вибір. Теж раніше за кроки 16 і 17.
            // app_settings — налаштування, спільні для всіх пристроїв людини.
            // exchange_rates — курси НБУ до гривні за днями; вони відкриті, тож не синхронізуються.
            // Ліміт і накопичення тепер пам'ятають свою валюту: досі вони були в гривнях.
            await db.execAsync(`
                CREATE TABLE app_settings (
                                              key TEXT PRIMARY KEY,
                                              value TEXT NOT NULL
                );
                CREATE TABLE exchange_rates (
                                                currency TEXT NOT NULL,
                                                day TEXT NOT NULL,
                                                rate REAL NOT NULL,
                                                PRIMARY KEY (currency, day)
                );
                ALTER TABLE money_categories ADD COLUMN budget_currency TEXT NOT NULL DEFAULT 'UAH';
                ALTER TABLE savings_goals ADD COLUMN currency TEXT NOT NULL DEFAULT 'UAH';
            `);
        }
        if (version < 20) {
            // Власні події календаря. Теж раніше за кроки 16 і 17.
            // Подія з часом має start_at і end_at (мс), подія на весь день — start_day і end_day (обидва входять).
            // remind_minutes — за скільки хвилин до початку нагадати; NULL — не нагадувати.
            await db.execAsync(`
                CREATE TABLE events (
                                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                                        title TEXT NOT NULL,
                                        start_at INTEGER,
                                        end_at INTEGER,
                                        start_day TEXT,
                                        end_day TEXT,
                                        location TEXT,
                                        notes TEXT,
                                        remind_minutes INTEGER,
                                        created_at INTEGER NOT NULL,
                                        CHECK (
                                            (start_at IS NOT NULL AND end_at IS NOT NULL AND start_day IS NULL AND end_day IS NULL)
                                            OR (start_at IS NULL AND end_at IS NULL AND start_day IS NOT NULL AND end_day IS NOT NULL)
                                        )
                );
                CREATE INDEX events_start_at ON events (start_at);
                CREATE INDEX events_start_day ON events (start_day);
            `);
        }
        if (version < 21) {
            // Повтор подій: частота, останній день (NULL — без кінця) і номери прибраних разів, JSON.
            await db.execAsync(`
                ALTER TABLE events ADD COLUMN repeat TEXT;
                ALTER TABLE events ADD COLUMN repeat_until TEXT;
                ALTER TABLE events ADD COLUMN repeat_skipped TEXT;
            `);
        }
        if (version < 16) {
            // Облік змін для синхронізації: спільні номери записів, час зміни й позначки видалення.
            await createSyncTracking(db, DEFAULT_CATEGORIES);
        }
        if (version < 17) {
            // Обмін із сервером: отримані зміни, стан обміну й тригери, що відрізняють правки людини від автоматичних.
            await createSyncExchange(db);
        }
        if (version < 18) {
            await addCategoryCodes(db);
        }
        if (version < 19) {
            // Облік змін має знати про нові колонки й таблицю.
            for (const table of ['money_categories', 'savings_goals', 'app_settings']) {
                await dropSyncTriggers(db, table);
                await createSyncTriggers(db, table);
            }
        }
        if (version < 21) {
            await dropSyncTriggers(db, 'events');
            await createSyncTriggers(db, 'events');
        }
        await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    });
}

/**
 * Транзакції йдуть по черзі: дві одночасно база не приймає, а синхронізація працює у фоні,
 * поки людина імпортує виписку чи пише в чат. Одну транзакцію всередині іншої не починай: вона чекатиме вічно.
 */
function queueTransactions(db: SQLite.SQLiteDatabase): void {
    const start = db.withTransactionAsync.bind(db);
    let last: Promise<void> = Promise.resolve();
    db.withTransactionAsync = (task) => {
        const run = last.then(() => start(task));
        last = run.catch(() => {});
        return run;
    };
}

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
    // enableChangeListener: база повідомляє про змінені таблиці, і Fill одразу помічає нові досягнення.
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME, { enableChangeListener: true });
    await migrate(db);
    queueTransactions(db);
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
