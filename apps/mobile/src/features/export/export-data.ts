import { type AchievementStats, achievementStates, TIER_LABELS } from '@/features/achievements/achievements';
import { describeEventRepeat, isRepeatEvery } from '@/features/calendar/event-repeat';
import { getDatabase } from '@/features/db/database';
import { SYNC_ENTITIES } from '@/features/db/sync-entities';
import { describeTarget, isGoalPeriod, isGoalUnit } from '@/features/goals/goal-progress';
import { categoryName } from '@/features/money/category-codes';
import { isSubscriptionPeriod, periodWord } from '@/features/money/subscriptions';
import { localDateKey } from '@/features/proactive/morning-settings';
import { describeRepeat, isTaskRepeat } from '@/features/tasks/task-repeat';
import { parseDayKey } from '@/lib/day-key';

import { type Cell, type Sheet, writeXlsx } from './write-xlsx';

// Експорт власних даних. Файл збирається на пристрої й нікуди не надсилається.
// API-ключа, пароля й сесії тут немає: вони лежать не в базі.

/** xlsx — щоб переглядати, json — усе до останнього поля, щоб перенести в іншу програму. */
export type ExportFormat = 'xlsx' | 'json';

export type ExportFile = { name: string; mimeType: string; bytes: Uint8Array };

type Row = Record<string, string | number | null>;
type Tables = Record<string, Row[]>;

// Нова таблиця, додана до синхронізації, потрапляє і в JSON.
const MAIN_TABLES = SYNC_ENTITIES.map(({ table }) => table);
/** Розмови й пам'ять: вони лишаються на пристрої, тож у файл ідуть лише на прохання людини. */
const PRIVATE_TABLES = ['chat_sections', 'chats', 'chat_messages', 'memories'];

/** Читає все в одній транзакції, щоб синхронізація не змінила дані посередині. */
async function readTables(names: string[]): Promise<Tables> {
    const db = await getDatabase();
    const tables: Tables = {};
    await db.withTransactionAsync(async () => {
        for (const name of names) {
            tables[name] = await db.getAllAsync<Row>(`SELECT * FROM ${name} ORDER BY rowid`);
        }
    });
    // У базі назва вбудованої категорії порожня, а у файлі має бути та, яку видно в застосунку.
    tables.money_categories = tables.money_categories.map((row) => ({
        ...row,
        title: categoryName({ code: row.code, title: String(row.title) }),
    }));
    return tables;
}

// --- Клітинки ---

const text = (value: string | number | null): string | null => (value === null ? null : String(value));
const yes = (value: unknown): string | null => (value ? 'так' : null);
const money = (minor: string | number | null): Cell => (typeof minor === 'number' ? { minor } : null);
const time = (ms: string | number | null): Cell =>
    typeof ms === 'number' ? { date: new Date(ms), withTime: true } : null;
const day = (key: string | number | null): Cell =>
    typeof key === 'string' ? (/^\d{4}-\d\d-\d\d$/.test(key) ? { date: parseDayKey(key), withTime: false } : key) : null;
function repeatOf({ repeat, repeat_until: until, start_at: startAt, start_day: startDay }: Row): string | null {
    if (!isRepeatEvery(repeat)) return null;
    const startMs = typeof startDay === 'string' ? parseDayKey(startDay).getTime() : Number(startAt);
    return describeEventRepeat({ every: repeat, until: typeof until === 'string' ? until : null }, startMs);
}
const kind = (value: string | number | null): string => (value === 'income' ? 'Дохід' : 'Витрата');

/** Назва запису за його id. */
function titlesOf(rows: Row[]): (id: string | number | null) => string | null {
    const titles = new Map(rows.map((row) => [row.id, text(row.title)]));
    return (id) => (id === null ? null : (titles.get(id) ?? null));
}

// Назви нагород потрібні без прогресу, тож показники порожні.
const NO_STATS: AchievementStats = {
    longestStreak: 0,
    activeDays: 0,
    goals: 0,
    goalHours: 0,
    goalHits: 0,
    tasksDone: 0,
    moneyStreak: 0,
    budgetMonth: 0,
    savingsDeposits: 0,
    savingsReached: 0,
};

function achievementRows(rows: Row[]): Cell[][] {
    const earned = rows.map((row) => ({
        key: String(row.key),
        step: Number(row.step),
        earnedAt: Number(row.earned_at),
        seenAt: null,
    }));
    return achievementStates(NO_STATS, earned).flatMap(({ title, steps }) =>
        steps.flatMap(({ tier, description, earnedAt }) =>
            earnedAt === null ? [] : [[title, TIER_LABELS[tier], description, time(earnedAt)]],
        ),
    );
}

function describeGoal({ unit, target, period }: Row): string | null {
    return isGoalUnit(unit) && isGoalPeriod(period) ? describeTarget(unit, Number(target), period) : text(target);
}

// --- Аркуші ---

function mainSheets(tables: Tables): Sheet[] {
    const goalTitle = titlesOf(tables.goals);
    const taskTitle = titlesOf(tables.tasks);
    const categoryTitle = titlesOf(tables.money_categories);
    const subscriptionTitle = titlesOf(tables.subscriptions);
    const savingsTitle = titlesOf(tables.savings_goals);
    const savingsCurrency = new Map(tables.savings_goals.map((goal) => [goal.id, text(goal.currency)]));
    const goalUnits = new Map(tables.goals.map((goal) => [goal.id, goal.unit === 'times' ? 'рази' : 'хвилини']));
    return [
        {
            name: 'Задачі',
            columns: [
                { title: 'Задача', width: 40 },
                { title: 'Нотатки', width: 40 },
                { title: 'День', width: 12 },
                { title: 'Нагадування', width: 18 },
                { title: 'Повтор', width: 16 },
                { title: 'Ціль', width: 24 },
                { title: 'Додати до цілі', width: 15 },
                { title: 'Виконано', width: 18 },
                { title: 'Виконано разів', width: 15 },
                { title: 'Створено', width: 18 },
            ],
            rows: tables.tasks.map((task) => [
                text(task.title),
                text(task.notes),
                day(task.due_date),
                time(task.remind_at),
                isTaskRepeat(task.repeat) && typeof task.remind_at === 'number'
                    ? describeRepeat(task.repeat, task.remind_at)
                    : text(task.repeat),
                goalTitle(task.goal_id),
                task.goal_amount,
                time(task.completed_at),
                task.done_count || null,
                time(task.created_at),
            ]),
        },
        {
            name: 'Події',
            columns: [
                { title: 'Подія', width: 40 },
                { title: 'Початок', width: 18 },
                { title: 'Кінець', width: 18 },
                { title: 'Весь день', width: 11 },
                { title: 'Повтор', width: 30 },
                { title: 'Місце', width: 32 },
                { title: 'Нотатки', width: 40 },
                { title: 'Створено', width: 18 },
            ],
            rows: tables.events.map((event) => [
                text(event.title),
                event.start_day === null ? time(event.start_at) : day(event.start_day),
                event.end_day === null ? time(event.end_at) : day(event.end_day),
                yes(event.start_day),
                text(repeatOf(event)),
                text(event.location),
                text(event.notes),
                time(event.created_at),
            ]),
        },
        {
            name: 'Цілі',
            columns: [
                { title: 'Ціль', width: 32 },
                { title: 'Скільки', width: 24 },
                { title: 'Створено', width: 18 },
                { title: 'В архіві з', width: 18 },
            ],
            rows: tables.goals.map((goal) => [
                text(goal.title),
                describeGoal(goal),
                time(goal.created_at),
                time(goal.archived_at),
            ]),
        },
        {
            name: 'Записи цілей',
            columns: [
                { title: 'День', width: 12 },
                { title: 'Ціль', width: 32 },
                { title: 'Кількість', width: 12 },
                { title: 'Одиниця', width: 12 },
                { title: 'Із задачі', width: 32 },
            ],
            rows: tables.goal_logs.map((log) => [
                day(log.day),
                goalTitle(log.goal_id),
                log.amount,
                goalUnits.get(log.goal_id) ?? null,
                taskTitle(log.task_id),
            ]),
        },
        {
            name: 'Фінанси',
            columns: [
                { title: 'День', width: 12 },
                { title: 'Тип', width: 10 },
                { title: 'Сума', width: 14 },
                { title: 'Валюта', width: 9 },
                { title: 'Категорія', width: 20 },
                { title: 'Нотатка', width: 40 },
                { title: 'Сума в іншій валюті', width: 21 },
                { title: 'Інша валюта', width: 13 },
                { title: 'Підписка', width: 24 },
                { title: 'З виписки', width: 11 },
            ],
            rows: tables.money_entries.map((entry) => [
                day(entry.day),
                kind(entry.kind),
                money(entry.amount),
                text(entry.currency),
                categoryTitle(entry.category_id),
                text(entry.note),
                money(entry.original_amount),
                text(entry.original_currency),
                subscriptionTitle(entry.subscription_id),
                yes(entry.import_key),
            ]),
        },
        {
            name: 'Категорії',
            columns: [
                { title: 'Категорія', width: 24 },
                { title: 'Тип', width: 10 },
                { title: 'Ліміт на місяць', width: 17 },
                { title: 'Валюта', width: 9 },
                { title: 'В архіві з', width: 18 },
            ],
            rows: tables.money_categories.map((category) => [
                text(category.title),
                kind(category.kind),
                money(category.monthly_budget),
                category.monthly_budget === null ? null : text(category.budget_currency),
                time(category.archived_at),
            ]),
        },
        {
            name: 'Правила категорій',
            columns: [
                { title: 'Опис у виписці', width: 40 },
                { title: 'Тип', width: 10 },
                { title: 'Категорія', width: 24 },
            ],
            rows: tables.money_rules.map((rule) => [
                text(rule.pattern),
                kind(rule.kind),
                categoryTitle(rule.category_id),
            ]),
        },
        {
            name: 'Підписки',
            columns: [
                { title: 'Підписка', width: 28 },
                { title: 'Сума', width: 14 },
                { title: 'Валюта', width: 9 },
                { title: 'Як часто', width: 12 },
                { title: 'Перше списання', width: 16 },
                { title: 'Категорія', width: 20 },
                { title: 'Записувати автоматично', width: 24 },
            ],
            rows: tables.subscriptions.map((item) => [
                text(item.title),
                money(item.amount),
                text(item.currency),
                isSubscriptionPeriod(item.period) ? periodWord(item.period) : text(item.period),
                day(item.start_day),
                categoryTitle(item.category_id),
                yes(item.auto_record),
            ]),
        },
        {
            name: 'Накопичення',
            columns: [
                { title: 'Накопичення', width: 32 },
                { title: 'Скільки треба', width: 16 },
                { title: 'Валюта', width: 9 },
                { title: 'До дня', width: 12 },
                { title: 'Зібрано', width: 18 },
                { title: 'Створено', width: 18 },
                { title: 'В архіві з', width: 18 },
            ],
            rows: tables.savings_goals.map((goal) => [
                text(goal.title),
                money(goal.target),
                text(goal.currency),
                day(goal.deadline),
                time(goal.reached_at),
                time(goal.created_at),
                time(goal.archived_at),
            ]),
        },
        {
            name: 'Внески в накопичення',
            columns: [
                { title: 'День', width: 12 },
                { title: 'Накопичення', width: 32 },
                { title: 'Сума (з мінусом — забрано)', width: 28 },
                { title: 'Валюта', width: 9 },
                { title: 'Нотатка', width: 40 },
            ],
            rows: tables.savings_moves.map((move) => [
                day(move.day),
                savingsTitle(move.goal_id),
                money(move.amount),
                savingsCurrency.get(move.goal_id) ?? null,
                text(move.note),
            ]),
        },
        {
            name: 'Досягнення',
            columns: [
                { title: 'Нагорода', width: 24 },
                { title: 'Ступінь', width: 10 },
                { title: 'За що', width: 50 },
                { title: 'Здобуто', width: 18 },
            ],
            rows: achievementRows(tables.achievements),
        },
    ];
}

function privateSheets(tables: Tables): Sheet[] {
    const sectionTitle = titlesOf(tables.chat_sections);
    const chats = new Map(tables.chats.map((chat) => [chat.id, chat]));
    return [
        {
            name: 'Чати',
            columns: [
                { title: 'Чат', width: 28 },
                { title: 'Розділ', width: 20 },
                { title: 'Коли', width: 18 },
                { title: 'Хто', width: 8 },
                { title: 'Повідомлення', width: 100 },
            ],
            rows: tables.chat_messages.map((message) => {
                const chat = chats.get(message.chat_id);
                return [
                    text(chat?.title ?? null) ?? 'Без назви',
                    sectionTitle(chat?.section_id ?? null),
                    time(message.created_at),
                    message.role === 'user' ? 'Я' : 'Fill',
                    text(message.text),
                ];
            }),
        },
        {
            name: 'Пам’ять',
            columns: [
                { title: 'Що Fill пам’ятає', width: 80 },
                { title: 'Відколи', width: 18 },
            ],
            rows: tables.memories.map((memory) => [text(memory.text), time(memory.created_at)]),
        },
    ];
}

function toJson(tables: Tables, now: Date): string {
    return JSON.stringify(
        {
            app: 'Fill',
            format: 1,
            exportedAt: now.toISOString(),
            about: 'Суми — у сотих частках валюти (копійках). Час — у мілісекундах від 1 січня 1970 року за UTC. Дні — рік-місяць-день.',
            tables,
        },
        null,
        2,
    );
}

/** Збирає файл з усіма даними людини. Чати й пам'ять — лише якщо includePrivate. */
export async function buildExport(
    format: ExportFormat,
    includePrivate: boolean,
    now: Date = new Date(),
): Promise<ExportFile> {
    const tables = await readTables(includePrivate ? [...MAIN_TABLES, ...PRIVATE_TABLES] : MAIN_TABLES);
    const name = `fill-${localDateKey(now)}.${format}`;
    if (format === 'json') {
        return { name, mimeType: 'application/json', bytes: new TextEncoder().encode(toJson(tables, now)) };
    }
    const sheets = [...mainSheets(tables), ...(includePrivate ? privateSheets(tables) : [])];
    return {
        name,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes: writeXlsx(sheets),
    };
}
