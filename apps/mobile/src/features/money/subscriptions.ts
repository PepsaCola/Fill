import { type BadgeKey, toBadge } from '@/features/badges/badges';
import { getDatabase } from '@/features/db/database';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import { getRate } from './exchange-rates';
import { BASE_CURRENCY, type Currency, isCurrency } from './money-format';
import { addCategory } from './money-repo';

/** Як часто списується підписка. */
export type SubscriptionPeriod = 'week' | 'month' | 'year';

export const SUBSCRIPTION_PERIODS: SubscriptionPeriod[] = ['week', 'month', 'year'];

export function isSubscriptionPeriod(value: unknown): value is SubscriptionPeriod {
    return value === 'week' || value === 'month' || value === 'year';
}

// Найдовша назва підписки.
export const MAX_SUBSCRIPTION_TITLE = 40;

/** Значки на вибір для підписок. */
export const SUBSCRIPTION_BADGES: BadgeKey[] = [
    'music', 'game', 'laptop', 'phone', 'book', 'dumbbell', 'home', 'bulb', 'heart', 'receipt',
];

export type Subscription = {
    id: number;
    title: string;
    /** Сума одного списання в копійках (центах) своєї валюти. */
    amount: number;
    currency: Currency;
    period: SubscriptionPeriod;
    /** День першого відомого списання, YYYY-MM-DD: від нього рахуються наступні. */
    startDay: string;
    badge: BadgeKey;
    /** Категорія витрат, у яку йдуть списання; null — не вибрано. */
    categoryId: number | null;
    /** Записувати списання у витрати самому. */
    autoRecord: boolean;
    /** До якого дня списання вже записані, YYYY-MM-DD; наступні записуються в свій день. */
    recordedUntil: string | null;
    createdAt: number;
};

export type SubscriptionDraft = {
    title: string;
    amount: number;
    currency: Currency;
    period: SubscriptionPeriod;
    startDay: string;
    badge: BadgeKey;
    categoryId: number | null;
    autoRecord: boolean;
};

// Категорія для підписок, якщо користувач не вибрав іншу.
export const SUBSCRIPTION_CATEGORY_TITLE = 'Підписки';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Скільки днів від одного ключа дня до іншого. */
export function daysBetween(from: string, to: string): number {
    const a = parseDayKey(from);
    const b = parseDayKey(to);
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY_MS);
}

/**
 * День n-го списання після першого. Для місяця й року число зберігається,
 * а в коротшому місяці береться останній день: 31 січня → 28 лютого → 31 березня.
 */
export function chargeDay(startDay: string, period: SubscriptionPeriod, n: number): string {
    if (period === 'week') return shiftDayKey(startDay, 7 * n);
    const start = parseDayKey(startDay);
    const months = period === 'month' ? n : 12 * n;
    const year = start.getFullYear();
    const month = start.getMonth() + months;
    const lastDay = new Date(year, month + 1, 0).getDate();
    return localDateKey(new Date(year, month, Math.min(start.getDate(), lastDay)));
}

/** Найближче списання, сьогодні або пізніше. */
export function nextChargeDay(startDay: string, period: SubscriptionPeriod, today: string): string {
    if (startDay >= today) return startDay;
    let n: number;
    if (period === 'week') {
        n = Math.floor(daysBetween(startDay, today) / 7);
    } else {
        const s = parseDayKey(startDay);
        const t = parseDayKey(today);
        const months = (t.getFullYear() - s.getFullYear()) * 12 + (t.getMonth() - s.getMonth());
        n = period === 'month' ? months : Math.floor(months / 12);
    }
    n = Math.max(0, n - 1);
    let day = chargeDay(startDay, period, n);
    while (day < today) {
        n += 1;
        day = chargeDay(startDay, period, n);
    }
    return day;
}

/** Скільки підписка коштує в середньому за місяць, у копійках своєї валюти. */
export function monthlyAmount(amount: number, period: SubscriptionPeriod): number {
    if (period === 'week') return Math.round((amount * 52) / 12);
    if (period === 'year') return Math.round(amount / 12);
    return amount;
}

/** Скільки всі підписки коштують за місяць у гривнях; partial — для якоїсь валюти не було курсу. */
export type MonthlyTotal = {
    amount: number;
    partial: boolean;
};

/** Підписки в середньому за місяць, у копійках гривні: інші валюти — за сьогоднішнім курсом НБУ. */
export async function monthlyTotal(subscriptions: Subscription[], today: string): Promise<MonthlyTotal> {
    let amount = 0;
    let partial = false;
    for (const subscription of subscriptions) {
        const monthly = monthlyAmount(subscription.amount, subscription.period);
        if (subscription.currency === BASE_CURRENCY) {
            amount += monthly;
            continue;
        }
        try {
            const { rate } = await getRate(subscription.currency, today);
            amount += Math.round(monthly * rate);
        } catch {
            partial = true;
        }
    }
    return { amount, partial };
}

/** «щотижня», «щомісяця», «щороку». */
export function periodWord(period: SubscriptionPeriod): string {
    return period === 'week' ? 'щотижня' : period === 'month' ? 'щомісяця' : 'щороку';
}

/** Коротко для суми: «/тиж», «/міс», «/рік». */
export function periodShort(period: SubscriptionPeriod): string {
    return period === 'week' ? '/тиж' : period === 'month' ? '/міс' : '/рік';
}

type Row = {
    id: number;
    title: string;
    amount: number;
    currency: string;
    period: string;
    start_day: string;
    badge: string | null;
    category_id: number | null;
    auto_record: number;
    recorded_until: string | null;
    created_at: number;
};

const COLUMNS = 'id, title, amount, currency, period, start_day, badge, category_id, auto_record, recorded_until, created_at';

function rowToSubscription(row: Row): Subscription {
    return {
        id: row.id,
        title: row.title,
        amount: row.amount,
        currency: isCurrency(row.currency) ? row.currency : 'UAH',
        period: isSubscriptionPeriod(row.period) ? row.period : 'month',
        startDay: row.start_day,
        badge: toBadge(row.badge, 'receipt'),
        categoryId: row.category_id,
        autoRecord: row.auto_record !== 0,
        recordedUntil: row.recorded_until,
        createdAt: row.created_at,
    };
}

function cleanTitle(title: string): string {
    return title.replace(/\s+/g, ' ').trim().slice(0, MAX_SUBSCRIPTION_TITLE);
}

/** Усі підписки, від найближчого списання. */
export async function listSubscriptions(today: string = localDateKey(new Date())): Promise<Subscription[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<Row>(`SELECT ${COLUMNS} FROM subscriptions`);
    return rows
        .map(rowToSubscription)
        .sort(
            (a, b) =>
                nextChargeDay(a.startDay, a.period, today).localeCompare(nextChargeDay(b.startDay, b.period, today)) ||
                a.title.localeCompare(b.title, 'uk-UA'),
        );
}

export async function getSubscription(id: number): Promise<Subscription | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<Row>(`SELECT ${COLUMNS} FROM subscriptions WHERE id = ?`, id);
    return row ? rowToSubscription(row) : null;
}

/** Вчорашній день: списання до нього включно не записуємо заднім числом. */
function yesterdayKey(): string {
    return shiftDayKey(localDateKey(new Date()), -1);
}

/** Категорія «Підписки»: наявна або нова. */
export async function ensureSubscriptionCategory(): Promise<number> {
    const category = await addCategory('expense', { title: SUBSCRIPTION_CATEGORY_TITLE, emoji: 'receipt', monthlyBudget: null });
    return category.id;
}

/** Додає підписку. null — порожня назва чи сума. Списання записуються з сьогоднішнього дня. */
export async function addSubscription(draft: SubscriptionDraft): Promise<number | null> {
    const title = cleanTitle(draft.title);
    if (!title || draft.amount <= 0) return null;
    const db = await getDatabase();
    const result = await db.runAsync(
        `INSERT INTO subscriptions (title, amount, currency, period, start_day, badge, category_id, auto_record, recorded_until, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        title,
        Math.round(draft.amount),
        draft.currency,
        draft.period,
        draft.startDay,
        draft.badge,
        draft.categoryId,
        draft.autoRecord ? 1 : 0,
        yesterdayKey(),
        Date.now(),
    );
    return result.lastInsertRowId;
}

/**
 * Змінює підписку. Якщо змінився розклад або автозапис щойно ввімкнули,
 * списання знову рахуються з сьогодні, щоб не записати минулі.
 */
export async function updateSubscription(id: number, draft: SubscriptionDraft): Promise<void> {
    const title = cleanTitle(draft.title);
    if (!title || draft.amount <= 0) return;
    const current = await getSubscription(id);
    if (!current) return;
    const scheduleChanged =
        current.startDay !== draft.startDay || current.period !== draft.period || (draft.autoRecord && !current.autoRecord);
    const db = await getDatabase();
    await db.runAsync(
        `UPDATE subscriptions
         SET title = ?, amount = ?, currency = ?, period = ?, start_day = ?, badge = ?, category_id = ?,
             auto_record = ?, recorded_until = ?
         WHERE id = ?`,
        title,
        Math.round(draft.amount),
        draft.currency,
        draft.period,
        draft.startDay,
        draft.badge,
        draft.categoryId,
        draft.autoRecord ? 1 : 0,
        scheduleChanged ? yesterdayKey() : current.recordedUntil,
        id,
    );
}

export async function deleteSubscription(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM subscriptions WHERE id = ?', id);
}