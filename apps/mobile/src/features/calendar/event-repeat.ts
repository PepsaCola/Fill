import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

export type RepeatEvery = 'daily' | 'weekdays' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';

/** Як повторюється подія. */
export type EventRepeat = {
    every: RepeatEvery;
    /** Останній день, коли подія ще може початися, YYYY-MM-DD; null — без кінця. */
    until: string | null;
};

export const REPEAT_OPTIONS: { value: RepeatEvery; label: string }[] = [
    { value: 'daily', label: 'Щодня' },
    { value: 'weekdays', label: 'По буднях' },
    { value: 'weekly', label: 'Щотижня' },
    { value: 'biweekly', label: 'Раз на два тижні' },
    { value: 'monthly', label: 'Щомісяця' },
    { value: 'yearly', label: 'Щороку' },
];

export function isRepeatEvery(value: unknown): value is RepeatEvery {
    return REPEAT_OPTIONS.some((option) => option.value === value);
}

export function isEventRepeat(value: unknown): value is EventRepeat {
    if (typeof value !== 'object' || value === null) return false;
    const { every, until } = value as Record<string, unknown>;
    return isRepeatEvery(every) && (until === null || typeof until === 'string');
}

export function sameRepeat(a: EventRepeat, b: EventRepeat): boolean {
    return a.every === b.every && a.until === b.until;
}

/** «31 грудня 2027» */
export function formatUntil(day: string): string {
    return parseDayKey(day)
        .toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' })
        .replace(/\s*р\.$/, '');
}

const WEEKDAY_NAMES = ['неділі', 'понеділка', 'вівторка', 'середи', 'четверга', 'пʼятниці', 'суботи'];

/** «щовівторка», «щомісяця до 31 грудня 2027». */
export function describeEventRepeat({ every, until }: EventRepeat, startMs: number): string {
    const names: Record<RepeatEvery, string> = {
        daily: 'щодня',
        weekdays: 'по буднях',
        weekly: `що${WEEKDAY_NAMES[new Date(startMs).getDay()]}`,
        biweekly: 'раз на два тижні',
        monthly: 'щомісяця',
        yearly: 'щороку',
    };
    return until === null ? names[every] : `${names[every]} до ${formatUntil(until)}`;
}

function isWeekend(date: Date): boolean {
    return date.getDay() === 0 || date.getDay() === 6;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Скільки днів між північчю двох днів. Округлюємо, бо в день переведення годинника не 24 години. */
function daysBetween(fromMs: number, toMs: number): number {
    return Math.round((toMs - fromMs) / DAY_MS);
}

/**
 * Початок разу номер step (0 — перший). Час доби лишається тим самим і після переведення годинника.
 * null — такого разу немає: вихідний для «по буднях» або місяць без 31 числа.
 */
export function occurrenceStart(firstMs: number, every: RepeatEvery, step: number): number | null {
    const date = new Date(firstMs);
    const day = date.getDate();
    if (every === 'monthly' || every === 'yearly') {
        date.setMonth(date.getMonth() + step * (every === 'yearly' ? 12 : 1));
        return date.getDate() === day || Number.isNaN(date.getTime()) ? date.getTime() : null;
    }
    const size = every === 'weekly' ? 7 : every === 'biweekly' ? 14 : 1;
    date.setDate(day + step * size);
    return every === 'weekdays' && isWeekend(date) ? null : date.getTime();
}

/**
 * Номери прибраних разів для серії, що тепер починається з разу step і, можливо, іншого дня.
 * Для «щодня» й «по буднях» тримаємося дат, для решти — порядку: перенесли з вівторка на середу,
 * і прибраний тиждень лишається прибраним.
 */
export function carrySkipped(skipped: number[], every: RepeatEvery, step: number, fromMs: number, toMs: number): number[] {
    const isByDate = every === 'daily' || every === 'weekdays';
    const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
    const shift = step + (isByDate ? daysBetween(midnight(fromMs), midnight(toMs)) : 0);
    return skipped.filter((item) => item > step && item > shift).map((item) => item - shift);
}

type Span = { startMs: number; endMs: number; allDay: boolean };

/** Переносить подію на інший початок, зберігаючи тривалість. */
export function moveSpan({ startMs, endMs, allDay }: Span, toMs: number): Span {
    if (!allDay) return { startMs: toMs, endMs: toMs + (endMs - startMs), allDay };
    const end = new Date(toMs);
    end.setDate(end.getDate() + daysBetween(startMs, endMs));
    return { startMs: toMs, endMs: end.getTime(), allDay };
}

/** «По буднях» із початком у вихідний починаємо з понеділка. */
export function alignToRepeat<T extends Span & { repeat?: EventRepeat | 'custom' | null }>(event: T): T {
    if (!event.repeat || event.repeat === 'custom' || event.repeat.every !== 'weekdays') return event;
    const start = new Date(event.startMs);
    while (isWeekend(start)) start.setDate(start.getDate() + 1);
    return start.getTime() === event.startMs ? event : { ...event, ...moveSpan(event, start.getTime()) };
}

export type Series = Span & {
    repeat: EventRepeat | null;
    /** Номери разів, які прибрали або змінили окремо. */
    skipped: number[];
};

export type Occurrence = Span & { step: number };

/** Перший момент після події: для події на весь день — північ наступного дня. */
function overMs({ endMs, allDay }: Span): number {
    if (!allDay) return endMs;
    const end = new Date(endMs);
    end.setDate(end.getDate() + 1);
    return end.getTime();
}

/** Номер разу, з якого варто починати пошук, щоб не перебирати все від першого. */
function nearStep(firstMs: number, every: RepeatEvery, ms: number): number {
    const from = new Date(firstMs);
    const to = new Date(ms);
    const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
    const days = Math.floor((ms - firstMs) / DAY_MS);
    const steps =
        every === 'yearly'
            ? months / 12
            : every === 'monthly'
              ? months
              : every === 'biweekly'
                ? days / 14
                : every === 'weekly'
                  ? days / 7
                  : days;
    return Math.max(0, Math.floor(steps) - 1);
}

/**
 * Рази події за порядком, починаючи з того, що ще триває у fromMs. Повтор без кінця дає їх нескінченно:
 * хто перебирає, той і зупиняється.
 */
export function* occurrences(series: Series, fromMs: number): Generator<Occurrence> {
    const { startMs, repeat, skipped } = series;
    const reaches = (span: Span) => overMs(span) > fromMs || span.startMs >= fromMs;
    if (!repeat) {
        const span = { startMs, endMs: series.endMs, allDay: series.allDay };
        if (reaches(span)) yield { ...span, step: 0 };
        return;
    }
    const length = overMs(series) - startMs;
    for (let step = nearStep(startMs, repeat.every, fromMs - length); ; step += 1) {
        const start = occurrenceStart(startMs, repeat.every, step);
        if (start === null) continue;
        // Дуже далеке майбутнє: дати там уже не існують.
        if (Number.isNaN(start)) return;
        if (repeat.until !== null && localDateKey(new Date(start)) > repeat.until) return;
        const span = moveSpan(series, start);
        if (!skipped.includes(step) && reaches(span)) yield { ...span, step };
    }
}
