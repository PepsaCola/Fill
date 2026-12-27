-- A database of Fill as version 21 of its schema left it, with made-up data. Do not edit: it must stay old.
PRAGMA foreign_keys = OFF;
CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    notes TEXT,
    due_date TEXT,
    created_at INTEGER NOT NULL,
    completed_at INTEGER
    , remind_at INTEGER, repeat TEXT, goal_id INTEGER REFERENCES goals (id) ON DELETE SET NULL, goal_amount INTEGER, done_count INTEGER NOT NULL DEFAULT 0);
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
    , code TEXT, budget_currency TEXT NOT NULL DEFAULT 'UAH');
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
    , currency TEXT NOT NULL DEFAULT 'UAH');
CREATE TABLE savings_moves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES savings_goals (id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    day TEXT NOT NULL,
    note TEXT,
    created_at INTEGER NOT NULL
);
CREATE TABLE achievements (
    key TEXT NOT NULL,
    step INTEGER NOT NULL,
    earned_at INTEGER NOT NULL,
    seen_at INTEGER,
    PRIMARY KEY (key, step)
);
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
    created_at INTEGER NOT NULL, repeat TEXT, repeat_until TEXT, repeat_skipped TEXT,
    CHECK (
    (start_at IS NOT NULL AND end_at IS NOT NULL AND start_day IS NULL AND end_day IS NULL)
    OR (start_at IS NULL AND end_at IS NULL AND start_day IS NOT NULL AND end_day IS NOT NULL)
    )
);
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
CREATE TABLE sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    account TEXT,
    enabled INTEGER NOT NULL DEFAULT 0,
    cursor INTEGER NOT NULL DEFAULT 0,
    synced_at INTEGER
);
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
INSERT INTO tasks VALUES (1, 'Call the bank', 'Ask about the card', '2026-12-05', 1796083200000, NULL, NULL, NULL, NULL, NULL, 0);
INSERT INTO tasks VALUES (2, 'Lesson', NULL, '2026-12-03', 1796083200000, NULL, 1796342400000, 'daily', 1, 30, 0);
INSERT INTO tasks VALUES (3, 'Done task', NULL, NULL, 1796083200000, 1796083200000, NULL, NULL, NULL, NULL, 0);
INSERT INTO goals VALUES (1, 'Language', 'book', 'minutes', 30, 'day', 1796083200000, NULL);
INSERT INTO goals VALUES (2, 'Old goal', 'flag', 'times', 1, 'week', 1796083200000, 1796083200000);
INSERT INTO goal_logs VALUES (1, 1, 30, '2026-12-01', 1796083200000, 2);
INSERT INTO goal_logs VALUES (2, 1, 30, '2026-12-02', 1796083200000, 2);
INSERT INTO goal_logs VALUES (3, 1, 15, '2026-12-02', 1796083200000, NULL);
INSERT INTO money_categories VALUES (1, 'expense', '', 'cart', NULL, 0, 1796083200000, NULL, 'groceries', 'UAH');
INSERT INTO money_categories VALUES (2, 'expense', 'Food at home', 'food', NULL, 1, 1796083200000, NULL, 'cafe', 'UAH');
INSERT INTO money_categories VALUES (3, 'expense', '', 'bus', 500000, 2, 1796083200000, NULL, 'transport', 'UAH');
INSERT INTO money_categories VALUES (4, 'expense', '', 'home', NULL, 3, 1796083200000, NULL, 'housing', 'UAH');
INSERT INTO money_categories VALUES (5, 'expense', '', 'phone', NULL, 4, 1796083200000, NULL, 'communication', 'UAH');
INSERT INTO money_categories VALUES (6, 'expense', '', 'pill', NULL, 5, 1796083200000, NULL, 'health', 'UAH');
INSERT INTO money_categories VALUES (7, 'expense', '', 'clothes', NULL, 6, 1796083200000, NULL, 'clothes', 'UAH');
INSERT INTO money_categories VALUES (8, 'expense', '', 'party', NULL, 7, 1796083200000, NULL, 'entertainment', 'UAH');
INSERT INTO money_categories VALUES (9, 'expense', '', 'gift', NULL, 8, 1796083200000, NULL, 'gifts', 'UAH');
INSERT INTO money_categories VALUES (10, 'expense', '', 'box', NULL, 9, 1796083200000, NULL, 'other', 'UAH');
INSERT INTO money_categories VALUES (11, 'income', '', 'work', NULL, 10, 1796083200000, NULL, 'salary', 'UAH');
INSERT INTO money_categories VALUES (12, 'income', '', 'laptop', NULL, 11, 1796083200000, NULL, 'side_job', 'UAH');
INSERT INTO money_categories VALUES (13, 'income', '', 'gift', NULL, 12, 1796083200000, NULL, 'gifts', 'UAH');
INSERT INTO money_categories VALUES (14, 'income', '', 'box', NULL, 13, 1796083200000, NULL, 'other', 'UAH');
INSERT INTO money_categories VALUES (15, 'expense', 'My category', 'gift', NULL, 50, 1796083200000, NULL, NULL, 'UAH');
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
INSERT INTO savings_goals VALUES (1, 'Trip', 'plane', 1000000, '2027-06-30', 1796083200000, NULL, NULL, 'UAH');
INSERT INTO savings_moves VALUES (1, 1, 100000, '2026-12-01', 'First', 1796083200000);
INSERT INTO achievements VALUES ('streak', 1, 1796083200000, 1796083200000);
INSERT INTO app_settings VALUES ('base_currency', 'UAH');
INSERT INTO exchange_rates VALUES ('USD', '2026-12-01', 42);
INSERT INTO events VALUES (1, 'Yoga', 1796083200000, 1796086800000, NULL, NULL, 'Park', NULL, 15, 1796083200000, 'weekly', NULL, '[1]');
INSERT INTO sync_records VALUES ('money_categories', 'default:1', '1', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:2', '2', 1798379318682, 0, 3, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:3', '3', 1798379318682, 0, 3, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:4', '4', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:5', '5', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:6', '6', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:7', '7', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:8', '8', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:9', '9', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:10', '10', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:11', '11', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:12', '12', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:13', '13', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('money_categories', 'default:14', '14', 1798379318681, 0, 2, 0);
INSERT INTO sync_records VALUES ('goals', '6504655832a0bf7b354bffa6189dcf29', '1', 1798379318680, 0, 1, 0);
INSERT INTO sync_records VALUES ('goals', '88272ebea6ad068e9a352f8c9f6fccf3', '2', 1798379318680, 0, 1, 0);
INSERT INTO sync_records VALUES ('tasks', 'f2414ac1c92a085456adebedf227a318', '1', 1798379318680, 0, 1, 0);
INSERT INTO sync_records VALUES ('tasks', '6c27dc8221f67a4d2d21d29dc8d749d5', '2', 1798379318680, 0, 1, 0);
INSERT INTO sync_records VALUES ('tasks', '2abe916e2e64d09ac55abe266afe496e', '3', 1798379318680, 0, 1, 0);
INSERT INTO sync_records VALUES ('goal_logs', '5933fb98313868a41a3bd6f6f7ed8860', '1', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('goal_logs', '1d7149809f7afe9106f9d572200901fe', '2', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('goal_logs', '15f85a99591d3c1365d68a4b00849b6c', '3', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_categories', '3377933fd0d76f09e8b0da44e9b392b7', '15', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_entries', '5f41775ba33068cbb78a4db5ae5ecae5', '1', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_entries', '517bc76eb71d7292ca13c2266b78c0bf', '2', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_entries', '5c559249fa0c9e727eb153a0c6c9acce', '3', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_entries', '91b1f9065c1231fa9aedd76086898cdc', '4', 1798379318681, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_entries', 'import:mono|1', '5', 1, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_rules', 'expense:shop', '1', 1798379318682, 0, 1, 0);
INSERT INTO sync_records VALUES ('subscriptions', 'e77a6aa3fc0f514559c9ca1577e8376e', '1', 1798379318682, 0, 1, 0);
INSERT INTO sync_records VALUES ('subscription_dismissed', 'taxi', 'taxi', 1798379318682, 0, 1, 0);
INSERT INTO sync_records VALUES ('money_entries', 'charge:e77a6aa3fc0f514559c9ca1577e8376e:2026-12-03', '6', 1, 0, 1, 0);
INSERT INTO sync_records VALUES ('savings_goals', '764a641b344bdcda8259743932e3c12e', '1', 1798379318682, 0, 1, 0);
INSERT INTO sync_records VALUES ('savings_moves', '13e45f57a4eed662f701104d28b0bb31', '1', 1798379318682, 0, 1, 0);
INSERT INTO sync_records VALUES ('achievements', 'streak:1', 'streak:1', 1, 0, 1, 0);
INSERT INTO sync_records VALUES ('app_settings', 'base_currency', 'base_currency', 1798379318682, 0, 1, 0);
INSERT INTO sync_records VALUES ('events', '10b27a56629f91b02cba260435e7f234', '1', 1798379318682, 0, 1, 0);
INSERT INTO sync_state VALUES (1, '11111111-1111-1111-1111-111111111111', 1, 40, 1796083200000);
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
CREATE INDEX events_start_at ON events (start_at);
CREATE INDEX events_start_day ON events (start_day);
CREATE INDEX sync_records_pending ON sync_records (entity) WHERE revision > synced_revision;
CREATE TRIGGER sync_goals_insert AFTER INSERT ON goals BEGIN
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'goals', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'goals' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_goals_update AFTER UPDATE ON goals WHEN NEW.title IS NOT OLD.title OR NEW.emoji IS NOT OLD.emoji OR NEW.unit IS NOT OLD.unit OR NEW.target IS NOT OLD.target OR NEW.period IS NOT OLD.period OR NEW.created_at IS NOT OLD.created_at OR NEW.archived_at IS NOT OLD.archived_at BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.title IS OLD.title AND NEW.emoji IS OLD.emoji AND NEW.unit IS OLD.unit AND NEW.target IS OLD.target AND NEW.period IS OLD.period AND NEW.created_at IS OLD.created_at AND NEW.archived_at IS OLD.archived_at THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'goals' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_goals_delete AFTER DELETE ON goals BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'goals' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_tasks_insert AFTER INSERT ON tasks BEGIN
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'tasks', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'tasks' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_tasks_update AFTER UPDATE ON tasks WHEN NEW.title IS NOT OLD.title OR NEW.notes IS NOT OLD.notes OR NEW.due_date IS NOT OLD.due_date OR NEW.created_at IS NOT OLD.created_at OR NEW.completed_at IS NOT OLD.completed_at OR NEW.remind_at IS NOT OLD.remind_at OR NEW.repeat IS NOT OLD.repeat OR NEW.goal_amount IS NOT OLD.goal_amount OR NEW.done_count IS NOT OLD.done_count OR NEW.goal_id IS NOT OLD.goal_id BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.title IS OLD.title AND NEW.notes IS OLD.notes AND NEW.created_at IS OLD.created_at AND NEW.completed_at IS OLD.completed_at AND NEW.repeat IS OLD.repeat AND NEW.goal_amount IS OLD.goal_amount AND NEW.done_count IS OLD.done_count AND (NEW.goal_id IS OLD.goal_id OR NEW.goal_id IS NULL) AND ((NEW.repeat IS NOT NULL AND OLD.remind_at < CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)) OR (NEW.remind_at IS OLD.remind_at AND NEW.due_date IS OLD.due_date)) THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'tasks' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_tasks_delete AFTER DELETE ON tasks BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'tasks' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_goal_logs_insert AFTER INSERT ON goal_logs BEGIN
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'goal_logs', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'goal_logs' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_goal_logs_update AFTER UPDATE ON goal_logs WHEN NEW.amount IS NOT OLD.amount OR NEW.day IS NOT OLD.day OR NEW.logged_at IS NOT OLD.logged_at OR NEW.goal_id IS NOT OLD.goal_id OR NEW.task_id IS NOT OLD.task_id BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.amount IS OLD.amount AND NEW.day IS OLD.day AND NEW.logged_at IS OLD.logged_at AND (NEW.goal_id IS OLD.goal_id OR NEW.goal_id IS NULL) AND (NEW.task_id IS OLD.task_id OR NEW.task_id IS NULL) THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'goal_logs' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_goal_logs_delete AFTER DELETE ON goal_logs BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'goal_logs' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_subscriptions_insert AFTER INSERT ON subscriptions BEGIN
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'subscriptions', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'subscriptions' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_subscriptions_update AFTER UPDATE ON subscriptions WHEN NEW.title IS NOT OLD.title OR NEW.amount IS NOT OLD.amount OR NEW.currency IS NOT OLD.currency OR NEW.period IS NOT OLD.period OR NEW.start_day IS NOT OLD.start_day OR NEW.badge IS NOT OLD.badge OR NEW.created_at IS NOT OLD.created_at OR NEW.auto_record IS NOT OLD.auto_record OR NEW.recorded_until IS NOT OLD.recorded_until OR NEW.category_id IS NOT OLD.category_id BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.title IS OLD.title AND NEW.amount IS OLD.amount AND NEW.currency IS OLD.currency AND NEW.period IS OLD.period AND NEW.start_day IS OLD.start_day AND NEW.badge IS OLD.badge AND NEW.created_at IS OLD.created_at AND NEW.auto_record IS OLD.auto_record AND (NEW.category_id IS OLD.category_id OR NEW.category_id IS NULL) THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'subscriptions' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_subscriptions_delete AFTER DELETE ON subscriptions BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'subscriptions' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_money_entries_insert AFTER INSERT ON money_entries BEGIN
    UPDATE sync_records
    SET local_key = CAST(NEW.id AS TEXT), deleted = 0, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'money_entries' AND uid = (CASE
    WHEN NEW.import_key IS NOT NULL THEN 'import:' || NEW.import_key
    WHEN NEW.subscription_id IS NOT NULL THEN 'charge:' || (
    SELECT uid FROM sync_records
    WHERE entity = 'subscriptions' AND local_key = CAST(NEW.subscription_id AS TEXT)
    ) || ':' || NEW.day
    END) AND deleted = 1;
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'money_entries', CASE
    WHEN (CASE
    WHEN NEW.import_key IS NOT NULL THEN 'import:' || NEW.import_key
    WHEN NEW.subscription_id IS NOT NULL THEN 'charge:' || (
    SELECT uid FROM sync_records
    WHERE entity = 'subscriptions' AND local_key = CAST(NEW.subscription_id AS TEXT)
    ) || ':' || NEW.day
    END) IS NULL THEN lower(hex(randomblob(16)))
    WHEN EXISTS (SELECT 1 FROM sync_records WHERE entity = 'money_entries' AND uid = (CASE
    WHEN NEW.import_key IS NOT NULL THEN 'import:' || NEW.import_key
    WHEN NEW.subscription_id IS NOT NULL THEN 'charge:' || (
    SELECT uid FROM sync_records
    WHERE entity = 'subscriptions' AND local_key = CAST(NEW.subscription_id AS TEXT)
    ) || ':' || NEW.day
    END) AND deleted = 0) THEN lower(hex(randomblob(16)))
    ELSE (CASE
    WHEN NEW.import_key IS NOT NULL THEN 'import:' || NEW.import_key
    WHEN NEW.subscription_id IS NOT NULL THEN 'charge:' || (
    SELECT uid FROM sync_records
    WHERE entity = 'subscriptions' AND local_key = CAST(NEW.subscription_id AS TEXT)
    ) || ':' || NEW.day
    END)
    END, CAST(NEW.id AS TEXT), CASE WHEN NEW.import_key IS NOT NULL OR NEW.subscription_id IS NOT NULL THEN 1 ELSE CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER) END
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'money_entries' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_money_entries_update AFTER UPDATE ON money_entries WHEN NEW.kind IS NOT OLD.kind OR NEW.amount IS NOT OLD.amount OR NEW.currency IS NOT OLD.currency OR NEW.original_amount IS NOT OLD.original_amount OR NEW.original_currency IS NOT OLD.original_currency OR NEW.note IS NOT OLD.note OR NEW.day IS NOT OLD.day OR NEW.created_at IS NOT OLD.created_at OR NEW.import_key IS NOT OLD.import_key OR NEW.category_id IS NOT OLD.category_id OR NEW.subscription_id IS NOT OLD.subscription_id BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.kind IS OLD.kind AND NEW.amount IS OLD.amount AND NEW.currency IS OLD.currency AND NEW.original_amount IS OLD.original_amount AND NEW.original_currency IS OLD.original_currency AND NEW.note IS OLD.note AND NEW.day IS OLD.day AND NEW.created_at IS OLD.created_at AND NEW.import_key IS OLD.import_key AND (NEW.category_id IS OLD.category_id OR NEW.category_id IS NULL) AND (NEW.subscription_id IS OLD.subscription_id OR NEW.subscription_id IS NULL) THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'money_entries' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_money_entries_delete AFTER DELETE ON money_entries BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'money_entries' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_money_rules_insert AFTER INSERT ON money_rules BEGIN
    UPDATE sync_records
    SET local_key = CAST(NEW.id AS TEXT), deleted = 0, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'money_rules' AND uid = (NEW.kind || ':' || NEW.pattern) AND deleted = 1;
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'money_rules', CASE
    WHEN (NEW.kind || ':' || NEW.pattern) IS NULL THEN lower(hex(randomblob(16)))
    WHEN EXISTS (SELECT 1 FROM sync_records WHERE entity = 'money_rules' AND uid = (NEW.kind || ':' || NEW.pattern) AND deleted = 0) THEN lower(hex(randomblob(16)))
    ELSE (NEW.kind || ':' || NEW.pattern)
    END, CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'money_rules' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_money_rules_update AFTER UPDATE ON money_rules WHEN NEW.kind IS NOT OLD.kind OR NEW.pattern IS NOT OLD.pattern OR NEW.created_at IS NOT OLD.created_at OR NEW.category_id IS NOT OLD.category_id BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.kind IS OLD.kind AND NEW.pattern IS OLD.pattern AND NEW.created_at IS OLD.created_at AND (NEW.category_id IS OLD.category_id OR NEW.category_id IS NULL) THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'money_rules' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_money_rules_delete AFTER DELETE ON money_rules BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'money_rules' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_subscription_dismissed_insert AFTER INSERT ON subscription_dismissed BEGIN
    UPDATE sync_records
    SET local_key = NEW.key, deleted = 0, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'subscription_dismissed' AND uid = (NEW.key) AND deleted = 1;
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'subscription_dismissed', CASE
    WHEN (NEW.key) IS NULL THEN lower(hex(randomblob(16)))
    WHEN EXISTS (SELECT 1 FROM sync_records WHERE entity = 'subscription_dismissed' AND uid = (NEW.key) AND deleted = 0) THEN lower(hex(randomblob(16)))
    ELSE (NEW.key)
    END, NEW.key, CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'subscription_dismissed' AND local_key = NEW.key
    );
END;
CREATE TRIGGER sync_subscription_dismissed_update AFTER UPDATE ON subscription_dismissed WHEN NEW.key IS NOT OLD.key OR NEW.created_at IS NOT OLD.created_at BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.key IS OLD.key AND NEW.created_at IS OLD.created_at THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'subscription_dismissed' AND local_key = OLD.key;
END;
CREATE TRIGGER sync_subscription_dismissed_delete AFTER DELETE ON subscription_dismissed BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'subscription_dismissed' AND local_key = OLD.key;
END;
CREATE TRIGGER sync_savings_moves_insert AFTER INSERT ON savings_moves BEGIN
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'savings_moves', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'savings_moves' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_savings_moves_update AFTER UPDATE ON savings_moves WHEN NEW.amount IS NOT OLD.amount OR NEW.day IS NOT OLD.day OR NEW.note IS NOT OLD.note OR NEW.created_at IS NOT OLD.created_at OR NEW.goal_id IS NOT OLD.goal_id BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.amount IS OLD.amount AND NEW.day IS OLD.day AND NEW.note IS OLD.note AND NEW.created_at IS OLD.created_at AND (NEW.goal_id IS OLD.goal_id OR NEW.goal_id IS NULL) THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'savings_moves' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_savings_moves_delete AFTER DELETE ON savings_moves BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'savings_moves' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_achievements_insert AFTER INSERT ON achievements BEGIN
    UPDATE sync_records
    SET local_key = NEW.key || ':' || NEW.step, deleted = 0, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'achievements' AND uid = (NEW.key || ':' || NEW.step) AND deleted = 1;
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'achievements', CASE
    WHEN (NEW.key || ':' || NEW.step) IS NULL THEN lower(hex(randomblob(16)))
    WHEN EXISTS (SELECT 1 FROM sync_records WHERE entity = 'achievements' AND uid = (NEW.key || ':' || NEW.step) AND deleted = 0) THEN lower(hex(randomblob(16)))
    ELSE (NEW.key || ':' || NEW.step)
    END, NEW.key || ':' || NEW.step, CASE WHEN 1 THEN 1 ELSE CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER) END
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'achievements' AND local_key = NEW.key || ':' || NEW.step
    );
END;
CREATE TRIGGER sync_achievements_update AFTER UPDATE ON achievements WHEN NEW.key IS NOT OLD.key OR NEW.step IS NOT OLD.step OR NEW.earned_at IS NOT OLD.earned_at OR NEW.seen_at IS NOT OLD.seen_at BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.key IS OLD.key AND NEW.step IS OLD.step AND NEW.earned_at IS OLD.earned_at AND NEW.seen_at IS OLD.seen_at THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'achievements' AND local_key = OLD.key || ':' || OLD.step;
END;
CREATE TRIGGER sync_achievements_delete AFTER DELETE ON achievements BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'achievements' AND local_key = OLD.key || ':' || OLD.step;
END;
CREATE TRIGGER sync_money_categories_insert AFTER INSERT ON money_categories BEGIN
    UPDATE sync_records
    SET local_key = CAST(NEW.id AS TEXT), deleted = 0, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'money_categories' AND uid = (CASE
    WHEN NEW.id <= 14 THEN 'default:' || NEW.id
    WHEN NEW.code IS NOT NULL THEN 'built-in:' || NEW.kind || ':' || NEW.code
    END) AND deleted = 1;
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'money_categories', CASE
    WHEN (CASE
    WHEN NEW.id <= 14 THEN 'default:' || NEW.id
    WHEN NEW.code IS NOT NULL THEN 'built-in:' || NEW.kind || ':' || NEW.code
    END) IS NULL THEN lower(hex(randomblob(16)))
    WHEN EXISTS (SELECT 1 FROM sync_records WHERE entity = 'money_categories' AND uid = (CASE
    WHEN NEW.id <= 14 THEN 'default:' || NEW.id
    WHEN NEW.code IS NOT NULL THEN 'built-in:' || NEW.kind || ':' || NEW.code
    END) AND deleted = 0) THEN lower(hex(randomblob(16)))
    ELSE (CASE
    WHEN NEW.id <= 14 THEN 'default:' || NEW.id
    WHEN NEW.code IS NOT NULL THEN 'built-in:' || NEW.kind || ':' || NEW.code
    END)
    END, CAST(NEW.id AS TEXT), CASE WHEN NEW.code IS NOT NULL THEN 1 ELSE CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER) END
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'money_categories' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_money_categories_update AFTER UPDATE ON money_categories WHEN NEW.kind IS NOT OLD.kind OR NEW.code IS NOT OLD.code OR NEW.title IS NOT OLD.title OR NEW.emoji IS NOT OLD.emoji OR NEW.monthly_budget IS NOT OLD.monthly_budget OR NEW.budget_currency IS NOT OLD.budget_currency OR NEW.sort_order IS NOT OLD.sort_order OR NEW.created_at IS NOT OLD.created_at OR NEW.archived_at IS NOT OLD.archived_at BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.kind IS OLD.kind AND NEW.code IS OLD.code AND NEW.title IS OLD.title AND NEW.emoji IS OLD.emoji AND NEW.monthly_budget IS OLD.monthly_budget AND NEW.budget_currency IS OLD.budget_currency AND NEW.sort_order IS OLD.sort_order AND NEW.created_at IS OLD.created_at AND NEW.archived_at IS OLD.archived_at THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'money_categories' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_money_categories_delete AFTER DELETE ON money_categories BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'money_categories' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_savings_goals_insert AFTER INSERT ON savings_goals BEGIN
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'savings_goals', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'savings_goals' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_savings_goals_update AFTER UPDATE ON savings_goals WHEN NEW.title IS NOT OLD.title OR NEW.badge IS NOT OLD.badge OR NEW.target IS NOT OLD.target OR NEW.currency IS NOT OLD.currency OR NEW.deadline IS NOT OLD.deadline OR NEW.created_at IS NOT OLD.created_at OR NEW.reached_at IS NOT OLD.reached_at OR NEW.archived_at IS NOT OLD.archived_at BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.title IS OLD.title AND NEW.badge IS OLD.badge AND NEW.target IS OLD.target AND NEW.currency IS OLD.currency AND NEW.deadline IS OLD.deadline AND NEW.created_at IS OLD.created_at AND NEW.reached_at IS OLD.reached_at AND NEW.archived_at IS OLD.archived_at THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'savings_goals' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_savings_goals_delete AFTER DELETE ON savings_goals BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'savings_goals' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_app_settings_insert AFTER INSERT ON app_settings BEGIN
    UPDATE sync_records
    SET local_key = NEW.key, deleted = 0, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'app_settings' AND uid = (NEW.key) AND deleted = 1;
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'app_settings', CASE
    WHEN (NEW.key) IS NULL THEN lower(hex(randomblob(16)))
    WHEN EXISTS (SELECT 1 FROM sync_records WHERE entity = 'app_settings' AND uid = (NEW.key) AND deleted = 0) THEN lower(hex(randomblob(16)))
    ELSE (NEW.key)
    END, NEW.key, CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'app_settings' AND local_key = NEW.key
    );
END;
CREATE TRIGGER sync_app_settings_update AFTER UPDATE ON app_settings WHEN NEW.key IS NOT OLD.key OR NEW.value IS NOT OLD.value BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.key IS OLD.key AND NEW.value IS OLD.value THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'app_settings' AND local_key = OLD.key;
END;
CREATE TRIGGER sync_app_settings_delete AFTER DELETE ON app_settings BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'app_settings' AND local_key = OLD.key;
END;
CREATE TRIGGER sync_events_insert AFTER INSERT ON events BEGIN
    INSERT INTO sync_records (entity, uid, local_key, changed_at)
    SELECT 'events', lower(hex(randomblob(16))), CAST(NEW.id AS TEXT), CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)
    WHERE NOT EXISTS (
    SELECT 1 FROM sync_records WHERE entity = 'events' AND local_key = CAST(NEW.id AS TEXT)
    );
END;
CREATE TRIGGER sync_events_update AFTER UPDATE ON events WHEN NEW.title IS NOT OLD.title OR NEW.start_at IS NOT OLD.start_at OR NEW.end_at IS NOT OLD.end_at OR NEW.start_day IS NOT OLD.start_day OR NEW.end_day IS NOT OLD.end_day OR NEW.location IS NOT OLD.location OR NEW.notes IS NOT OLD.notes OR NEW.remind_minutes IS NOT OLD.remind_minutes OR NEW.repeat IS NOT OLD.repeat OR NEW.repeat_until IS NOT OLD.repeat_until OR NEW.repeat_skipped IS NOT OLD.repeat_skipped OR NEW.created_at IS NOT OLD.created_at BEGIN
    UPDATE sync_records
    SET changed_at = CASE WHEN NEW.title IS OLD.title AND NEW.start_at IS OLD.start_at AND NEW.end_at IS OLD.end_at AND NEW.start_day IS OLD.start_day AND NEW.end_day IS OLD.end_day AND NEW.location IS OLD.location AND NEW.notes IS OLD.notes AND NEW.remind_minutes IS OLD.remind_minutes AND NEW.repeat IS OLD.repeat AND NEW.repeat_until IS OLD.repeat_until AND NEW.repeat_skipped IS OLD.repeat_skipped AND NEW.created_at IS OLD.created_at THEN changed_at + 1 ELSE MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1) END,
    revision = revision + 1
    WHERE entity = 'events' AND local_key = CAST(OLD.id AS TEXT);
END;
CREATE TRIGGER sync_events_delete AFTER DELETE ON events BEGIN
    UPDATE sync_records
    SET local_key = NULL, deleted = 1, changed_at = MAX(CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER), changed_at + 1), revision = revision + 1
    WHERE entity = 'events' AND local_key = CAST(OLD.id AS TEXT);
END;
PRAGMA user_version = 21;
