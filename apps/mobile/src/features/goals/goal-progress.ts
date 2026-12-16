import { localDateKey } from '@/features/proactive/morning-settings';

export type GoalUnit = 'minutes' | 'times';
export type GoalPeriod = 'day' | 'week' | 'month';

export function isGoalUnit(value: unknown): value is GoalUnit {
    return value === 'minutes' || value === 'times';
}

export function isGoalPeriod(value: unknown): value is GoalPeriod {
    return value === 'day' || value === 'week' || value === 'month';
}

/** Ключ дня (YYYY-MM-DD), зсунутий на кілька днів. */
export function shiftDayKey(key: string, days: number): string {
    const [year, month, day] = key.split('-').map(Number);
    return localDateKey(new Date(year, month - 1, day + days));
}

/** Понеділок поточного тижня. */
export function weekStartKey(date: Date): string {
    const fromMonday = (date.getDay() + 6) % 7;
    return localDateKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - fromMonday));
}

/** Перше число поточного місяця. */
export function monthStartKey(date: Date): string {
    return localDateKey(new Date(date.getFullYear(), date.getMonth(), 1));
}

/** З якого дня рахується прогрес цілі: сьогодні, понеділок або перше число. */
export function periodStartKey(period: GoalPeriod, date: Date): string {
    if (period === 'day') return localDateKey(date);
    return period === 'week' ? weekStartKey(date) : monthStartKey(date);
}

/** «на день», «на тиждень», «на місяць». */
export function periodPhrase(period: GoalPeriod): string {
    return period === 'day' ? 'на день' : period === 'week' ? 'на тиждень' : 'на місяць';
}

/** «сьогодні», «цього тижня», «цього місяця». */
export function currentPeriodWord(period: GoalPeriod): string {
    return period === 'day' ? 'сьогодні' : period === 'week' ? 'цього тижня' : 'цього місяця';
}

/** Українська множина: 1 раз, 2 рази, 5 разів. */
function plural(n: number, one: string, few: string, many: string): string {
    const lastTwo = n % 100;
    const last = n % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return many;
    if (last === 1) return one;
    if (last >= 2 && last <= 4) return few;
    return many;
}

export function formatMinutes(total: number): string {
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    if (hours === 0) return `${minutes} хв`;
    if (minutes === 0) return `${hours} год`;
    return `${hours} год ${minutes} хв`;
}

export function formatAmount(unit: GoalUnit, amount: number): string {
    if (unit === 'minutes') return formatMinutes(amount);
    return `${amount} ${plural(amount, 'раз', 'рази', 'разів')}`;
}

export function formatDays(n: number): string {
    return `${n} ${plural(n, 'день', 'дні', 'днів')}`;
}

export function describeTarget(unit: GoalUnit, target: number, period: GoalPeriod): string {
    return `${formatAmount(unit, target)} ${periodPhrase(period)}`;
}

export type Streak = {
    /** Скільки днів поспіль є хоч якийсь запис. */
    current: number;
    /** Чи є запис сьогодні: якщо ні, серія ще жива, але її треба продовжити. */
    activeToday: boolean;
};

/**
 * Серія днів: рахуємо від сьогодні (або від учора, якщо сьогодні ще нічого немає)
 * назад, доки дні йдуть без пропусків.
 */
export function computeStreak(activeDays: Iterable<string>, today: Date): Streak {
    const days = new Set(activeDays);
    const todayKey = localDateKey(today);
    const activeToday = days.has(todayKey);
    let cursor = activeToday ? todayKey : shiftDayKey(todayKey, -1);
    let current = 0;
    while (days.has(cursor)) {
        current += 1;
        cursor = shiftDayKey(cursor, -1);
    }
    return { current, activeToday };
}