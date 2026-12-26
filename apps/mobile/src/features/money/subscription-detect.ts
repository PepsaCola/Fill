import type { BadgeKey } from '@/features/badges/badges';
import { getDatabase } from '@/features/db/database';
import { shiftDayKey } from '@/features/goals/goal-progress';

import { normalizeDescription } from './import/import-repo';
import { type Currency, isCurrency } from './money-format';
import {
    MAX_SUBSCRIPTION_TITLE,
    type Subscription,
    type SubscriptionPeriod,
    chargeDay,
    daysBetween,
    listSubscriptions,
    nextChargeDay,
} from './subscriptions';

/** Витрата, з якої шукаємо регулярні платежі. */
export type RecurringEntry = {
    id: number;
    day: string;
    /** Записана сума і її валюта. */
    amount: number;
    currency: Currency;
    /** Сума у валюті операції, якщо платили в іншій. */
    originalAmount: number | null;
    originalCurrency: string | null;
    note: string;
    categoryId: number | null;
};

/** Знайдений регулярний платіж, який схожий на підписку. */
export type SubscriptionSuggestion = {
    /** Спрощений опис: за ним платіж можна сховати назавжди. */
    key: string;
    title: string;
    /** Сума одного списання в копійках (центах) своєї валюти. */
    amount: number;
    currency: Currency;
    period: SubscriptionPeriod;
    /** Останнє знайдене списання. */
    lastDay: string;
    /** Наступне очікуване списання, сьогодні або пізніше. */
    nextDay: string;
    /** Скільки списань поспіль знайдено. */
    count: number;
    categoryId: number | null;
    badge: BadgeKey;
    /** Записи цих списань: після додавання підписки їх буде прив'язано до неї. */
    entryIds: number[];
};

// Проміжок між списаннями в днях для кожного періоду: місяць буває 28–31 день, а банк проводить із запізненням.
const PERIOD_GAPS: Record<SubscriptionPeriod, [number, number]> = {
    week: [6, 8],
    month: [26, 35],
    year: [350, 380],
};

// Скільки списань поспіль потрібно, щоб повірити в регулярність. Річних за рік виписки буде лише два.
const MIN_CHARGES: Record<SubscriptionPeriod, number> = { week: 3, month: 3, year: 2 };

// Скільки днів після очікуваного списання підписка ще вважається живою: виписку могли ще не завантажити.
const GRACE_DAYS: Record<SubscriptionPeriod, number> = { week: 4, month: 10, year: 20 };

// Наскільки може відрізнятися сума: у валюті картки більше, бо списання в іншій валюті банк перераховує за курсом.
const CARD_TOLERANCE = 0.05;
const FOREIGN_TOLERANCE = 0.02;

// Скільки днів витрат переглядаємо: трохи більше за рік, щоб побачити річні підписки.
const LOOKBACK_DAYS = 400;

// Скільки пропозицій показувати одночасно.
const MAX_SUGGESTIONS = 5;

// Слова в описі → значок підписки.
const BADGE_WORDS: [BadgeKey, string[]][] = [
    ['music', ['spotify', 'deezer', 'music', 'soundcloud', 'tidal']],
    ['game', ['steam', 'playstation', 'xbox', 'nintendo', 'epic games', 'game']],
    ['phone', ['kyivstar', 'vodafone', 'lifecell', 'київстар', 'водафон', 'лайфсел']],
    ['dumbbell', ['gym', 'fitness', 'sport', 'фітнес', 'спорт']],
    ['book', ['book', 'audible', 'kindle', 'yakaboo', 'книг']],
    [
        'laptop',
        [
            'netflix', 'youtube', 'megogo', 'sweet tv', 'disney', 'google', 'apple', 'icloud', 'chatgpt', 'openai',
            'anthropic', 'claude', 'adobe', 'microsoft', 'notion', 'figma', 'github', 'dropbox',
        ],
    ],
];

/** Назва з опису: без номерів і кодів, як-от «Spotify P1234» → «Spotify». */
function titleFromNote(note: string): string {
    const clean = note.replace(/\s+/g, ' ').trim();
    const words = clean.split(' ').filter((word) => !/\d/.test(word));
    return (words.length > 0 ? words.join(' ') : clean).slice(0, MAX_SUBSCRIPTION_TITLE);
}

/** Значок підписки за назвою чи описом платежу. */
export function guessBadge(text: string): BadgeKey {
    const key = normalizeDescription(text);
    for (const [badge, words] of BADGE_WORDS) {
        if (words.some((word) => key.includes(word))) return badge;
    }
    return 'receipt';
}

/** Сума записи у валюті, в якій насправді списують. */
function chargeMoney(entry: RecurringEntry): { amount: number; currency: Currency } {
    if (entry.originalAmount !== null && entry.originalCurrency && isCurrency(entry.originalCurrency)) {
        return { amount: entry.originalAmount, currency: entry.originalCurrency };
    }
    return { amount: entry.amount, currency: entry.currency };
}

function periodOfGap(gap: number): SubscriptionPeriod | null {
    for (const period of ['week', 'month', 'year'] as const) {
        const [min, max] = PERIOD_GAPS[period];
        if (gap >= min && gap <= max) return period;
    }
    return null;
}

/** Ланцюжок списань від останнього назад, з однаковим проміжком. null — регулярності немає. */
function findChain(entries: RecurringEntry[]): { period: SubscriptionPeriod; chain: RecurringEntry[] } | null {
    const chain = [entries[entries.length - 1]];
    let period: SubscriptionPeriod | null = null;
    for (let i = entries.length - 2; i >= 0; i -= 1) {
        const gap = daysBetween(entries[i].day, chain[chain.length - 1].day);
        const gapPeriod = periodOfGap(gap);
        // Два списання надто близько чи надто далеко: регулярний ряд тут закінчується.
        if (gapPeriod === null || (period !== null && gapPeriod !== period)) break;
        period = gapPeriod;
        chain.push(entries[i]);
    }
    if (period === null || chain.length < MIN_CHARGES[period]) return null;
    return { period, chain };
}

/**
 * Шукає серед витрат регулярні платежі однакової суми з однаковим описом:
 * щотижня, щомісяця чи щороку. Пропускає вже додані підписки й ті, що користувач сховав.
 */
export function findRecurring(
    entries: RecurringEntry[],
    today: string,
    subscriptions: Pick<Subscription, 'title'>[],
    dismissed: Set<string>,
): SubscriptionSuggestion[] {
    const known = subscriptions.map((subscription) => normalizeDescription(subscription.title)).filter(Boolean);
    const groups = new Map<string, RecurringEntry[]>();
    for (const entry of entries) {
        if (entry.day > today) continue;
        const key = normalizeDescription(entry.note);
        if (key.length < 2 || dismissed.has(key)) continue;
        if (known.some((title) => key.includes(title) || title.includes(key))) continue;
        const group = groups.get(key);
        if (group) group.push(entry);
        else groups.set(key, [entry]);
    }

    const suggestions: SubscriptionSuggestion[] = [];
    for (const [key, group] of groups) {
        group.sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
        const latest = group[group.length - 1];
        const { amount, currency } = chargeMoney(latest);
        const tolerance = currency === latest.currency ? CARD_TOLERANCE : FOREIGN_TOLERANCE;
        // Лише списання тієї самої суми, по одному на день: так підписка не плутається з іншими покупками там само.
        const sameAmount: RecurringEntry[] = [];
        for (const entry of group) {
            const money = chargeMoney(entry);
            if (money.currency !== currency || Math.abs(money.amount - amount) > amount * tolerance + 1) continue;
            if (sameAmount.length > 0 && sameAmount[sameAmount.length - 1].day === entry.day) {
                sameAmount[sameAmount.length - 1] = entry;
            } else {
                sameAmount.push(entry);
            }
        }
        const found = findChain(sameAmount);
        if (!found) continue;
        const { period, chain } = found;
        // Підписку, яку давно не списували, мабуть, скасували.
        const expected = chargeDay(latest.day, period, 1);
        if (daysBetween(expected, today) > GRACE_DAYS[period]) continue;
        suggestions.push({
            key,
            title: titleFromNote(latest.note),
            amount,
            currency,
            period,
            lastDay: latest.day,
            nextDay: expected >= today ? expected : nextChargeDay(latest.day, period, today),
            count: chain.length,
            categoryId: latest.categoryId,
            badge: guessBadge(key),
            entryIds: chain.map((entry) => entry.id),
        });
    }
    return suggestions.sort((a, b) => b.lastDay.localeCompare(a.lastDay)).slice(0, MAX_SUGGESTIONS);
}

type EntryRow = {
    id: number;
    day: string;
    amount: number;
    currency: string;
    original_amount: number | null;
    original_currency: string | null;
    note: string;
    category_id: number | null;
};

/** Регулярні платежі з витрат за останній рік, схожі на підписки. */
export async function detectSubscriptions(today: string): Promise<SubscriptionSuggestion[]> {
    const db = await getDatabase();
    const [rows, dismissedRows, subscriptions] = await Promise.all([
        db.getAllAsync<EntryRow>(
            `SELECT id, day, amount, currency, original_amount, original_currency, note, category_id
             FROM money_entries
             WHERE kind = 'expense' AND subscription_id IS NULL AND note IS NOT NULL AND day BETWEEN ? AND ?`,
            shiftDayKey(today, -LOOKBACK_DAYS),
            today,
        ),
        db.getAllAsync<{ key: string }>('SELECT key FROM subscription_dismissed'),
        listSubscriptions(today),
    ]);
    const entries = rows.map(
        (row): RecurringEntry => ({
            id: row.id,
            day: row.day,
            amount: row.amount,
            currency: isCurrency(row.currency) ? row.currency : 'UAH',
            originalAmount: row.original_amount,
            originalCurrency: row.original_currency,
            note: row.note,
            categoryId: row.category_id,
        }),
    );
    return findRecurring(entries, today, subscriptions, new Set(dismissedRows.map((row) => row.key)));
}

/** «Не підписка»: цей платіж більше не пропонуємо. */
export async function dismissSuggestion(key: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('INSERT OR IGNORE INTO subscription_dismissed (key, created_at) VALUES (?, ?)', key, Date.now());
}

/** Прив'язує знайдені списання до щойно доданої підписки. */
export async function linkSubscriptionEntries(subscriptionId: number, entryIds: number[]): Promise<void> {
    if (entryIds.length === 0) return;
    const db = await getDatabase();
    await db.runAsync(
        `UPDATE money_entries SET subscription_id = ?
         WHERE subscription_id IS NULL AND id IN (${entryIds.map(() => '?').join(', ')})`,
        subscriptionId,
        ...entryIds,
    );
}