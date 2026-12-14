import { localDateKey } from '@/features/proactive/morning-settings';

/** Як часто повторюється нагадування. */
export type TaskRepeat = 'daily' | 'weekdays' | 'weekly';

export const TASK_REPEATS: TaskRepeat[] = ['daily', 'weekdays', 'weekly'];

export function isTaskRepeat(value: unknown): value is TaskRepeat {
    return typeof value === 'string' && (TASK_REPEATS as string[]).includes(value);
}

const WEEKDAY_NAMES = ['неділі', 'понеділка', 'вівторка', 'середи', 'четверга', 'пʼятниці', 'суботи'];

/** Підпис повтору для людини: «щодня», «по буднях», «щопонеділка». */
export function describeRepeat(repeat: TaskRepeat, remindAt: number): string {
    if (repeat === 'daily') return 'щодня';
    if (repeat === 'weekdays') return 'по буднях';
    return `що${WEEKDAY_NAMES[new Date(remindAt).getDay()]}`;
}

function isWeekend(date: Date): boolean {
    const day = date.getDay();
    return day === 0 || day === 6;
}

/** Наступний раз після вказаного (той самий місцевий час, навіть після переходу на літній час). */
function advance(date: Date, repeat: TaskRepeat): Date {
    const next = new Date(date);
    if (repeat === 'weekly') {
        next.setDate(next.getDate() + 7);
        return next;
    }
    next.setDate(next.getDate() + 1);
    while (repeat === 'weekdays' && isWeekend(next)) {
        next.setDate(next.getDate() + 1);
    }
    return next;
}

/** Перший раз повтору, не раніше notBefore. Для «по буднях» вихідні пропускаються. */
export function nextOccurrence(fromMs: number, repeat: TaskRepeat, notBeforeMs: number): number {
    let date = new Date(fromMs);
    if (repeat === 'weekdays' && isWeekend(date)) date = advance(date, repeat);
    // Обмеження кількості кроків на випадок дуже старої дати.
    for (let i = 0; i < 2000 && date.getTime() < notBeforeMs; i++) {
        date = advance(date, repeat);
    }
    return date.getTime();
}

/** Кілька наступних разів повтору, починаючи з notBefore. */
export function upcomingOccurrences(
    fromMs: number,
    repeat: TaskRepeat,
    notBeforeMs: number,
    count: number,
): number[] {
    const result: number[] = [];
    let next = nextOccurrence(fromMs, repeat, notBeforeMs);
    while (result.length < count) {
        result.push(next);
        next = nextOccurrence(next, repeat, next + 1);
    }
    return result;
}

export function startOfDay(date: Date): number {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    return start.getTime();
}

export function startOfTomorrow(date: Date): number {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() + 1);
    return start.getTime();
}

/** День нагадування у форматі YYYY-MM-DD. */
export function dateKeyOf(ms: number): string {
    return localDateKey(new Date(ms));
}

export function formatClockTime(ms: number): string {
    return new Date(ms).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
}