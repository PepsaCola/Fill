import type { EntryKind } from './money-format';
import type { MoneyEntry } from './money-repo';

/** Скільки категорій показувати окремо; решта складається в один рядок. */
export const MAX_STAT_ROWS = 6;

export type CategoryStat = {
    /** Номер категорії; null — «Без категорії» або згорнута «Решта». */
    key: string;
    /** Значок категорії: ключ значка або старий емодзі. */
    emoji: string;
    title: string;
    /** Сума за період, у копійках. */
    amount: number;
    /** Частка від усіх витрат періоду: 0.25 — чверть. */
    share: number;
    /** Сума за попередній період, у копійках. */
    previous: number;
};

export type MoneyStats = {
    total: number;
    previousTotal: number;
    rows: CategoryStat[];
};

/** Зміна у відсотках: +0.12 — на 12 % більше; null, якщо попереднього разу нічого не було. */
export function changeShare(current: number, previous: number): number | null {
    return previous > 0 ? (current - previous) / previous : null;
}

function keyOf(entry: MoneyEntry): string {
    return entry.categoryId === null ? 'none' : String(entry.categoryId);
}

/**
 * Куди пішли гроші: суми по категоріях за період від найбільшої та порівняння з попереднім періодом.
 * Дрібні категорії понад MAX_STAT_ROWS складаються в «Решту».
 */
export function categoryStats(entries: MoneyEntry[], previousEntries: MoneyEntry[], kind: EntryKind = 'expense'): MoneyStats {
    const byKey = new Map<string, CategoryStat>();
    let total = 0;
    for (const entry of entries) {
        if (entry.kind !== kind) continue;
        total += entry.amount;
        const key = keyOf(entry);
        const row = byKey.get(key) ?? {
            key,
            emoji: entry.categoryEmoji,
            title: entry.categoryTitle,
            amount: 0,
            share: 0,
            previous: 0,
        };
        row.amount += entry.amount;
        byKey.set(key, row);
    }

    const previousBy = new Map<string, number>();
    let previousTotal = 0;
    for (const entry of previousEntries) {
        if (entry.kind !== kind) continue;
        previousTotal += entry.amount;
        previousBy.set(keyOf(entry), (previousBy.get(keyOf(entry)) ?? 0) + entry.amount);
    }

    const sorted = [...byKey.values()]
        .map((row) => ({ ...row, previous: previousBy.get(row.key) ?? 0, share: total > 0 ? row.amount / total : 0 }))
        .sort((a, b) => b.amount - a.amount);

    if (sorted.length <= MAX_STAT_ROWS) return { total, previousTotal, rows: sorted };

    // Дрібні категорії — одним рядком, щоб список не розростався.
    const shown = sorted.slice(0, MAX_STAT_ROWS - 1);
    const rest = sorted.slice(MAX_STAT_ROWS - 1);
    const restAmount = rest.reduce((sum, row) => sum + row.amount, 0);
    shown.push({
        key: 'rest',
        emoji: 'box',
        title: `Решта (${rest.length})`,
        amount: restAmount,
        share: total > 0 ? restAmount / total : 0,
        previous: rest.reduce((sum, row) => sum + row.previous, 0),
    });
    return { total, previousTotal, rows: shown };
}