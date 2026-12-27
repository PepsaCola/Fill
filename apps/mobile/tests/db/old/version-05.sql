-- A database of Fill as version 5 of its schema left it, with made-up data. Do not edit: it must stay old.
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
);
INSERT INTO tasks VALUES (1, 'Call the bank', 'Ask about the card', '2026-12-05', 1796083200000, NULL, NULL, NULL, NULL, NULL);
INSERT INTO tasks VALUES (2, 'Lesson', NULL, '2026-12-03', 1796083200000, NULL, 1796342400000, 'daily', 1, 30);
INSERT INTO tasks VALUES (3, 'Done task', NULL, NULL, 1796083200000, 1796083200000, NULL, NULL, NULL, NULL);
INSERT INTO goals VALUES (1, 'Language', '📚', 'minutes', 30, 'day', 1796083200000, NULL);
INSERT INTO goals VALUES (2, 'Old goal', '🦖', 'times', 1, 'week', 1796083200000, 1796083200000);
INSERT INTO goal_logs VALUES (1, 1, 30, '2026-12-01', 1796083200000, 2);
INSERT INTO goal_logs VALUES (2, 1, 30, '2026-12-02', 1796083200000, 2);
INSERT INTO goal_logs VALUES (3, 1, 15, '2026-12-02', 1796083200000, NULL);
INSERT INTO money_categories VALUES (1, 'expense', 'Продукти', '🛒', NULL, 0, 1796083200000, NULL);
INSERT INTO money_categories VALUES (2, 'expense', 'Food at home', '🍽️', NULL, 1, 1796083200000, NULL);
INSERT INTO money_categories VALUES (3, 'expense', 'Транспорт', '🚌', 500000, 2, 1796083200000, NULL);
INSERT INTO money_categories VALUES (4, 'expense', 'Житло', '🏠', NULL, 3, 1796083200000, NULL);
INSERT INTO money_categories VALUES (5, 'expense', 'Зв''язок', '📱', NULL, 4, 1796083200000, NULL);
INSERT INTO money_categories VALUES (6, 'expense', 'Здоров''я', '💊', NULL, 5, 1796083200000, NULL);
INSERT INTO money_categories VALUES (7, 'expense', 'Одяг', '👕', NULL, 6, 1796083200000, NULL);
INSERT INTO money_categories VALUES (8, 'expense', 'Розваги', '🎉', NULL, 7, 1796083200000, NULL);
INSERT INTO money_categories VALUES (9, 'expense', 'Подарунки', '🎁', NULL, 8, 1796083200000, NULL);
INSERT INTO money_categories VALUES (10, 'expense', 'Інше', '📦', NULL, 9, 1796083200000, NULL);
INSERT INTO money_categories VALUES (11, 'income', 'Зарплата', '💼', NULL, 10, 1796083200000, NULL);
INSERT INTO money_categories VALUES (12, 'income', 'Підробіток', '💻', NULL, 11, 1796083200000, NULL);
INSERT INTO money_categories VALUES (13, 'income', 'Подарунки', '🎁', NULL, 12, 1796083200000, NULL);
INSERT INTO money_categories VALUES (14, 'income', 'Інше', '📦', NULL, 13, 1796083200000, NULL);
INSERT INTO money_categories VALUES (15, 'expense', 'My category', '🎁', NULL, 50, 1796083200000, NULL);
INSERT INTO money_entries VALUES (1, 'expense', 8500, 'UAH', 2, 'Coffee', '2026-12-01', 1796083200000);
INSERT INTO money_entries VALUES (2, 'income', 2000000, 'UAH', NULL, NULL, '2026-12-01', 1796083200000);
INSERT INTO money_entries VALUES (3, 'expense', 30000, 'UAH', 15, 'Present', '2026-12-02', 1796083200000);
CREATE INDEX tasks_open ON tasks (completed_at, due_date);
CREATE INDEX goal_logs_goal_day ON goal_logs (goal_id, day);
CREATE INDEX goal_logs_day ON goal_logs (day);
CREATE INDEX money_entries_day ON money_entries (day);
CREATE INDEX money_entries_category ON money_entries (category_id, day);
CREATE INDEX tasks_goal ON tasks (goal_id);
CREATE INDEX goal_logs_task ON goal_logs (task_id);
PRAGMA user_version = 5;
