// Що синхронізується між пристроями і як Fill упізнає той самий запис на різних пристроях.
// Чатів, повідомлень і пам'яті тут немає навмисно: вони лишаються на пристрої.

import { upgradeCategory } from '@/features/money/category-codes';

/** Скільки початкових категорій створює база: їхні id завжди 1–14, на кожному пристрої однакові. */
const DEFAULT_CATEGORY_COUNT = 14;

/** Зараз, у мілісекундах, мовою SQLite. */
export const NOW_MS = `CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)`;

/** Вміст запису: колонка → значення. */
export type SyncPayload = Record<string, string | number | null>;

export type SyncRef = {
    /** Колонка з id пов'язаного запису. Між пристроями передаємо не id, а спільний номер. */
    column: string;
    entity: string;
    /** Без пов'язаного запису цей не існує: наприклад, внесок без накопичення. */
    required?: boolean;
};

export type SyncEntity = {
    table: string;
    /** Колонки, які передаємо, крім id та зв'язків. */
    columns: readonly string[];
    refs?: readonly SyncRef[];
    /** Ключ рядка на цьому пристрої. row — псевдонім рядка: NEW, OLD або назва таблиці. */
    localKey: (row: string) => string;
    /** Умова, що знаходить рядок за цим ключем. */
    whereKey: string;
    /**
     * Спільний номер, який на різних пристроях має вийти однаковим, щоб той самий запис не подвоївся.
     * NULL або без функції — номер випадковий.
     */
    sharedUid?: (row: string) => string;
    /** Колонки, що разом не повторюються: двом записам з однаковими значеннями в таблиці не місце. */
    unique?: readonly string[];
    /** Коли новий рядок Fill додав сам. Така зміна «слабка»: правка людини на іншому пристрої важливіша. */
    autoInsert?: (row: string) => string;
    /** Колонки, які Fill змінює сам, і за якої умови. Така зміна теж «слабка». */
    autoUpdate?: { columns: readonly string[]; when?: string };
    /** Дні, які не можна зсувати назад: лишаємо пізніший. */
    keepLater?: readonly string[];
    /**
     * Версія формату запису, з 1. Збільш, якщо старий Fill не зможе правильно прочитати нові:
     * тоді вони чекатимуть у нього у «вхідних», доки його оновлять.
     */
    format?: number;
    /**
     * Найменша версія формату, якої досить, щоб прочитати саме цей запис. Без функції — format.
     * Так запис, у якому нового немає, старий Fill прочитає й далі.
     */
    formatFor?: (payload: SyncPayload) => number;
    /** Приводить запис, надісланий старим Fill, до теперішнього вигляду. */
    upgrade?: (uid: string, payload: SyncPayload) => SyncPayload;
};

const byId = {
    localKey: (row: string) => `CAST(${row}.id AS TEXT)`,
    whereKey: 'id = CAST(? AS INTEGER)',
};

/** Старий Fill знав лише гривню й валюти не надсилав. */
const withCurrency = (column: string, payload: SyncPayload): SyncPayload => ({ [column]: 'UAH', ...payload });

// Порядок важливий: спершу ті, на кого посилаються інші.
export const SYNC_ENTITIES: readonly SyncEntity[] = [
    {
        table: 'goals',
        ...byId,
        columns: ['title', 'emoji', 'unit', 'target', 'period', 'created_at', 'archived_at'],
    },
    {
        table: 'tasks',
        ...byId,
        columns: [
            'title',
            'notes',
            'due_date',
            'created_at',
            'completed_at',
            'remind_at',
            'repeat',
            'goal_amount',
            'done_count',
        ],
        refs: [{ column: 'goal_id', entity: 'goals' }],
        // Пропущену повторювану задачу Fill переносить на новий день сам, щойно його відкрили.
        autoUpdate: {
            columns: ['remind_at', 'due_date'],
            when: `NEW.repeat IS NOT NULL AND OLD.remind_at < ${NOW_MS}`,
        },
    },
    {
        table: 'goal_logs',
        ...byId,
        columns: ['amount', 'day', 'logged_at'],
        refs: [
            { column: 'goal_id', entity: 'goals', required: true },
            { column: 'task_id', entity: 'tasks' },
        ],
    },
    {
        table: 'money_categories',
        ...byId,
        // Порожня назва — вбудована категорія, назву якої Fill бере за кодом.
        columns: [
            'kind',
            'code',
            'title',
            'emoji',
            'monthly_budget',
            'budget_currency',
            'sort_order',
            'created_at',
            'archived_at',
        ],
        // «Підписки» чи «Перекази» кожен пристрій може створити сам, а має вийти одна категорія.
        sharedUid: (row) => `CASE
            WHEN ${row}.id <= ${DEFAULT_CATEGORY_COUNT} THEN 'default:' || ${row}.id
            WHEN ${row}.code IS NOT NULL THEN 'built-in:' || ${row}.kind || ':' || ${row}.code
        END`,
        autoInsert: (row) => `${row}.code IS NOT NULL`,
        // Формат 2 — коди категорій, 3 — ліміт не в гривнях.
        format: 3,
        formatFor: ({ monthly_budget, budget_currency }) => (monthly_budget !== null && budget_currency !== 'UAH' ? 3 : 2),
        upgrade: (uid, payload) => withCurrency('budget_currency', upgradeCategory(uid, payload)),
    },
    {
        table: 'subscriptions',
        ...byId,
        columns: [
            'title',
            'amount',
            'currency',
            'period',
            'start_day',
            'badge',
            'created_at',
            'auto_record',
            'recorded_until',
        ],
        refs: [{ column: 'category_id', entity: 'money_categories' }],
        autoUpdate: { columns: ['recorded_until'] },
        // Інакше списання, які цей пристрій уже записав, записалися б удруге.
        keepLater: ['recorded_until'],
    },
    {
        // Ту саму виписку можуть імпортувати на двох пристроях, а списання підписки кожен записує сам.
        table: 'money_entries',
        ...byId,
        columns: [
            'kind',
            'amount',
            'currency',
            'original_amount',
            'original_currency',
            'note',
            'day',
            'created_at',
            'import_key',
        ],
        refs: [
            { column: 'category_id', entity: 'money_categories' },
            { column: 'subscription_id', entity: 'subscriptions' },
        ],
        sharedUid: (row) => `CASE
            WHEN ${row}.import_key IS NOT NULL THEN 'import:' || ${row}.import_key
            WHEN ${row}.subscription_id IS NOT NULL THEN 'charge:' || (
                SELECT uid FROM sync_records
                WHERE entity = 'subscriptions' AND local_key = CAST(${row}.subscription_id AS TEXT)
            ) || ':' || ${row}.day
        END`,
        unique: ['import_key'],
        autoInsert: (row) => `${row}.import_key IS NOT NULL OR ${row}.subscription_id IS NOT NULL`,
        // Формат 1 завжди в гривнях: старий Fill прийняв би злоті за гривні.
        format: 2,
        formatFor: ({ currency }) => (currency === 'UAH' ? 1 : 2),
    },
    {
        table: 'money_rules',
        ...byId,
        columns: ['kind', 'pattern', 'created_at'],
        refs: [{ column: 'category_id', entity: 'money_categories', required: true }],
        sharedUid: (row) => `${row}.kind || ':' || ${row}.pattern`,
        unique: ['kind', 'pattern'],
    },
    {
        table: 'subscription_dismissed',
        columns: ['key', 'created_at'],
        localKey: (row) => `${row}.key`,
        whereKey: 'key = ?',
        sharedUid: (row) => `${row}.key`,
    },
    {
        table: 'savings_goals',
        ...byId,
        columns: ['title', 'badge', 'target', 'currency', 'deadline', 'created_at', 'reached_at', 'archived_at'],
        format: 2,
        formatFor: ({ currency }) => (currency === 'UAH' ? 1 : 2),
        upgrade: (_, payload) => withCurrency('currency', payload),
    },
    {
        table: 'savings_moves',
        ...byId,
        columns: ['amount', 'day', 'note', 'created_at'],
        refs: [{ column: 'goal_id', entity: 'savings_goals', required: true }],
    },
    {
        table: 'achievements',
        columns: ['key', 'step', 'earned_at', 'seen_at'],
        localKey: (row) => `${row}.key || ':' || ${row}.step`,
        whereKey: `key || ':' || step = ?`,
        sharedUid: (row) => `${row}.key || ':' || ${row}.step`,
        autoInsert: () => '1',
    },
    {
        // Власні події календаря Fill. Події телефона сюди не потрапляють: вони лишаються на ньому.
        table: 'events',
        ...byId,
        columns: [
            'title',
            'start_at',
            'end_at',
            'start_day',
            'end_day',
            'location',
            'notes',
            'remind_minutes',
            'repeat',
            'repeat_until',
            'repeat_skipped',
            'created_at',
        ],
        // Формат 1 повтору не знає: старий Fill показав би всю серію одним днем.
        format: 2,
        formatFor: ({ repeat }) => (repeat === null ? 1 : 2),
    },
    {
        // Налаштування, спільні для всіх пристроїв: зараз це основна валюта.
        table: 'app_settings',
        columns: ['key', 'value'],
        localKey: (row) => `${row}.key`,
        whereKey: 'key = ?',
        sharedUid: (row) => `${row}.key`,
    },
];
