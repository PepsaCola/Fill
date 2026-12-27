-- A database of Fill as version 14 of its schema left it, with made-up data. Do not edit: it must stay old.
PRAGMA foreign_keys = OFF;
CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    notes TEXT,
    due_date TEXT,
    created_at INTEGER NOT NULL,
    completed_at INTEGER
    , remind_at INTEGER, repeat TEXT, goal_id INTEGER REFERENCES goals (id) ON DELETE SET NULL, goal_amount INTEGER);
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
    , task_id INTEGER REFERENCES tasks (id) ON DELETE SET NULL);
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
    , original_amount INTEGER, original_currency TEXT, import_key TEXT, subscription_id INTEGER REFERENCES subscriptions (id) ON DELETE SET NULL);
CREATE TABLE chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
    , section_id INTEGER REFERENCES chat_sections (id) ON DELETE SET NULL, summary TEXT, summarized_count INTEGER NOT NULL DEFAULT 0);
CREATE TABLE chat_messages (
    id TEXT PRIMARY KEY,
    chat_id INTEGER NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    is_error INTEGER NOT NULL DEFAULT 0,
    event_proposal TEXT
);
CREATE TABLE chat_sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
CREATE TABLE money_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    pattern TEXT NOT NULL,
    category_id INTEGER NOT NULL REFERENCES money_categories (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    UNIQUE (kind, pattern)
);
CREATE TABLE memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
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
    , auto_record INTEGER NOT NULL DEFAULT 1, recorded_until TEXT);
CREATE TABLE subscription_dismissed (
    key TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
);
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
INSERT INTO tasks VALUES (1, 'Call the bank', 'Ask about the card', '2026-12-05', 1796083200000, NULL, NULL, NULL, NULL, NULL);
INSERT INTO tasks VALUES (2, 'Lesson', NULL, '2026-12-03', 1796083200000, NULL, 1796342400000, 'daily', 1, 30);
INSERT INTO tasks VALUES (3, 'Done task', NULL, NULL, 1796083200000, 1796083200000, NULL, NULL, NULL, NULL);
INSERT INTO goals VALUES (1, 'Language', 'book', 'minutes', 30, 'day', 1796083200000, NULL);
INSERT INTO goals VALUES (2, 'Old goal', 'flag', 'times', 1, 'week', 1796083200000, 1796083200000);
INSERT INTO goal_logs VALUES (1, 1, 30, '2026-12-01', 1796083200000, 2);
INSERT INTO goal_logs VALUES (2, 1, 30, '2026-12-02', 1796083200000, 2);
INSERT INTO goal_logs VALUES (3, 1, 15, '2026-12-02', 1796083200000, NULL);
INSERT INTO money_categories VALUES (1, 'expense', 'Продукти', 'cart', NULL, 0, 1796083200000, NULL);
INSERT INTO money_categories VALUES (2, 'expense', 'Food at home', 'food', NULL, 1, 1796083200000, NULL);
INSERT INTO money_categories VALUES (3, 'expense', 'Транспорт', 'bus', 500000, 2, 1796083200000, NULL);
INSERT INTO money_categories VALUES (4, 'expense', 'Житло', 'home', NULL, 3, 1796083200000, NULL);
INSERT INTO money_categories VALUES (5, 'expense', 'Зв''язок', 'phone', NULL, 4, 1796083200000, NULL);
INSERT INTO money_categories VALUES (6, 'expense', 'Здоров''я', 'pill', NULL, 5, 1796083200000, NULL);
INSERT INTO money_categories VALUES (7, 'expense', 'Одяг', 'clothes', NULL, 6, 1796083200000, NULL);
INSERT INTO money_categories VALUES (8, 'expense', 'Розваги', 'party', NULL, 7, 1796083200000, NULL);
INSERT INTO money_categories VALUES (9, 'expense', 'Подарунки', 'gift', NULL, 8, 1796083200000, NULL);
INSERT INTO money_categories VALUES (10, 'expense', 'Інше', 'box', NULL, 9, 1796083200000, NULL);
INSERT INTO money_categories VALUES (11, 'income', 'Зарплата', 'work', NULL, 10, 1796083200000, NULL);
INSERT INTO money_categories VALUES (12, 'income', 'Підробіток', 'laptop', NULL, 11, 1796083200000, NULL);
INSERT INTO money_categories VALUES (13, 'income', 'Подарунки', 'gift', NULL, 12, 1796083200000, NULL);
INSERT INTO money_categories VALUES (14, 'income', 'Інше', 'box', NULL, 13, 1796083200000, NULL);
INSERT INTO money_categories VALUES (15, 'expense', 'My category', 'gift', NULL, 50, 1796083200000, NULL);
INSERT INTO money_entries VALUES (1, 'expense', 8500, 'UAH', 2, 'Coffee', '2026-12-01', 1796083200000, NULL, NULL, NULL, NULL);
INSERT INTO money_entries VALUES (2, 'income', 2000000, 'UAH', NULL, NULL, '2026-12-01', 1796083200000, NULL, NULL, NULL, NULL);
INSERT INTO money_entries VALUES (3, 'expense', 30000, 'UAH', 15, 'Present', '2026-12-02', 1796083200000, NULL, NULL, NULL, NULL);
INSERT INTO money_entries VALUES (4, 'expense', 42000, 'UAH', 3, 'Abroad', '2026-12-02', 1796083200000, 1000, 'USD', NULL, NULL);
INSERT INTO money_entries VALUES (5, 'expense', 5000, 'UAH', 1, 'Shop', '2026-12-03', 1796083200000, NULL, NULL, 'mono|1', NULL);
INSERT INTO money_entries VALUES (6, 'expense', 21000, 'UAH', 3, 'Music', '2026-12-03', 1796083200000, 500, 'USD', NULL, 1);
INSERT INTO chats VALUES (1, 'Plans', 1796083200000, 1796083200000, 1, NULL, 0);
INSERT INTO chat_messages VALUES ('m1', 1, 'user', 'Hello', 1796083200000, 0, NULL);
INSERT INTO chat_sections VALUES (1, 'Home', 0, 1796083200000);
INSERT INTO money_rules VALUES (1, 'expense', 'shop', 1, 1796083200000);
INSERT INTO memories VALUES (1, 'Likes tea', 1796083200000);
INSERT INTO subscriptions VALUES (1, 'Music', 500, 'USD', 'month', '2026-12-03', 'music', 3, 1796083200000, 1, '2026-12-03');
INSERT INTO subscription_dismissed VALUES ('taxi', 1796083200000);
INSERT INTO savings_goals VALUES (1, 'Trip', 'plane', 1000000, '2027-06-30', 1796083200000, NULL, NULL);
INSERT INTO savings_moves VALUES (1, 1, 100000, '2026-12-01', 'First', 1796083200000);
CREATE INDEX tasks_open ON tasks (completed_at, due_date);
CREATE INDEX goal_logs_goal_day ON goal_logs (goal_id, day);
CREATE INDEX goal_logs_day ON goal_logs (day);
CREATE INDEX money_entries_day ON money_entries (day);
CREATE INDEX money_entries_category ON money_entries (category_id, day);
CREATE INDEX tasks_goal ON tasks (goal_id);
CREATE INDEX goal_logs_task ON goal_logs (task_id);
CREATE INDEX chat_messages_chat ON chat_messages (chat_id, created_at);
CREATE INDEX chats_updated ON chats (updated_at);
CREATE INDEX chats_section ON chats (section_id);
CREATE UNIQUE INDEX money_entries_import ON money_entries (import_key);
CREATE INDEX money_entries_subscription ON money_entries (subscription_id);
CREATE INDEX savings_moves_goal ON savings_moves (goal_id, day);
CREATE INDEX savings_moves_day ON savings_moves (day);
PRAGMA user_version = 14;
