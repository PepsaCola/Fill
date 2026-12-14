import { localDateKey } from '@/features/proactive/morning-settings';
import { formatDayMonth, parseDayKey } from '@/lib/day-key';

import { type GoalUnit, formatAmount, monthStartKey, shiftDayKey, weekStartKey } from './goal-progress';
import type { GoalWithProgress } from './goals-repo';

/** Що переглядаємо в підсумках: тиждень (з понеділка), календарний місяць або свій період. */
export type ReportKind = 'week' | 'month' | 'custom';

export type ReportRange = {
    kind: ReportKind;
    /** Перший і останній день, YYYY-MM-DD. */
    start: string;
    end: string;
    /** Підпис для заголовка: «8–14 грудня», «Грудень 2026» або «5 листопада – 19 грудня». */
    label: string;
};

/** Записане для однієї цілі за один день. */
export type DailyTotal = {
    goalId: number;
    day: string;
    total: number;
};

/** Підсумок одного дня для графіка. */
export type ReportDay = {
    key: string;
    minutes: number;
    times: number;
};

export type GoalResult = {
    goal: GoalWithProgress;
    /** Скільки зроблено за весь період. */
    done: number;
    /** Текст результату: «3 год з 3 год», «5 з 7 днів», «2 з 4 тижнів». */
    summary: string;
    /** true — досягнуто; false — не досягнуто; null — період ще триває і мети поки немає. */
    achieved: boolean | null;
};

/** Період зі зсувом від поточного: 0 — цей, -1 — попередній і так далі. */
export function reportRange(kind: ReportKind, offset: number, now: Date = new Date()): ReportRange {
    if (kind === 'week') {
        const start = shiftDayKey(weekStartKey(now), offset * 7);
        const end = shiftDayKey(start, 6);
        const [startDay, endDay] = [parseDayKey(start), parseDayKey(end)];
        const label =
            startDay.getMonth() === endDay.getMonth()
                ? `${startDay.getDate()}–${formatDayMonth(end)}`
                : `${formatDayMonth(start)} – ${formatDayMonth(end)}`;
        return { kind, start, end, label };
    }

    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    const month = first.toLocaleDateString('uk-UA', { month: 'long' });
    return {
        kind,
        start: localDateKey(first),
        end: localDateKey(last),
        label: `${month.charAt(0).toUpperCase()}${month.slice(1)} ${first.getFullYear()}`,
    };
}

/** Свій період з першого по останній день. */
export function customRange(start: string, end: string, now: Date = new Date()): ReportRange {
    const [first, last] = [parseDayKey(start), parseDayKey(end)];
    const thisYear = now.getFullYear();
    const withYear = (key: string) => {
        const date = parseDayKey(key);
        return date.getFullYear() === thisYear ? formatDayMonth(key) : `${formatDayMonth(key)} ${date.getFullYear()}`;
    };
    let label: string;
    if (start === end) label = withYear(start);
    else if (first.getFullYear() !== last.getFullYear()) label = `${withYear(start)} – ${withYear(end)}`;
    else if (first.getMonth() === last.getMonth()) label = `${first.getDate()}–${withYear(end)}`;
    else label = `${formatDayMonth(start)} – ${withYear(end)}`;
    return { kind: 'custom', start, end, label };
}

/** Скільки днів у періоді, разом з першим і останнім. */
export function rangeLength(range: { start: string; end: string }): number {
    return Math.round((parseDayKey(range.end).getTime() - parseDayKey(range.start).getTime()) / 86_400_000) + 1;
}

/** Свій період, зсунутий на всю його довжину: -1 — попередній такий самий, 1 — наступний. */
export function shiftCustomRange(range: ReportRange, direction: -1 | 1, now: Date = new Date()): ReportRange {
    const step = rangeLength(range) * direction;
    return customRange(shiftDayKey(range.start, step), shiftDayKey(range.end, step), now);
}

/** Усі дні періоду по порядку. */
export function rangeDays(range: ReportRange): string[] {
    const days: string[] = [];
    for (let key = range.start; key <= range.end; key = shiftDayKey(key, 1)) days.push(key);
    return days;
}

/** Останній день місяця, у якому лежить цей день. */
function monthEndKey(key: string): string {
    const date = parseDayKey(key);
    return localDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0));
}

/**
 * Звідки й докуди читати записи: для цілей на тиждень потрібні повні тижні,
 * а для цілей на місяць — повні місяці, навіть якщо вони виходять за межі періоду.
 */
export function totalsWindow(range: ReportRange): { from: string; to: string } {
    const weekFrom = weekStartKey(parseDayKey(range.start));
    const monthFrom = monthStartKey(parseDayKey(range.start));
    const weekTo = shiftDayKey(weekStartKey(parseDayKey(range.end)), 6);
    const monthTo = monthEndKey(range.end);
    return { from: weekFrom < monthFrom ? weekFrom : monthFrom, to: weekTo > monthTo ? weekTo : monthTo };
}

/** Графік періоду: скільки хвилин і разів записано за кожен день. */
export function reportDays(range: ReportRange, goals: GoalWithProgress[], totals: DailyTotal[]): ReportDay[] {
    const unitOf = new Map(goals.map((goal) => [goal.id, goal.unit]));
    const byDay = new Map(rangeDays(range).map((key) => [key, { key, minutes: 0, times: 0 }]));
    for (const row of totals) {
        const day = byDay.get(row.day);
        if (!day) continue;
        if (unitOf.get(row.goalId) === 'times') day.times += row.total;
        else day.minutes += row.total;
    }
    return [...byDay.values()];
}

/** Одиниця графіка: хвилини, якщо є хоч одна ціль на час, інакше рази. */
export function chartUnit(goals: GoalWithProgress[]): GoalUnit {
    return goals.some((goal) => goal.unit === 'minutes') ? 'minutes' : 'times';
}

function plural(n: number, one: string, few: string, many: string): string {
    const lastTwo = n % 100;
    const last = n % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return many;
    if (last === 1) return one;
    if (last >= 2 && last <= 4) return few;
    return many;
}

/**
 * Результат цілі за період. Порівнюємо з метою в її власному ритмі:
 * ціль на день — скільки днів мету виконано, ціль на тиждень — скільки тижнів.
 */
function goalResult(
    goal: GoalWithProgress,
    range: ReportRange,
    totals: DailyTotal[],
    today: string,
): GoalResult {
    const created = localDateKey(new Date(goal.createdAt));
    const perDay = new Map<string, number>();
    for (const row of totals) {
        if (row.goalId === goal.id) perDay.set(row.day, (perDay.get(row.day) ?? 0) + row.total);
    }
    const sumBetween = (from: string, to: string) => {
        let sum = 0;
        for (const [day, total] of perDay) if (day >= from && day <= to) sum += total;
        return sum;
    };
    const done = sumBetween(range.start, range.end);
    const amount = formatAmount(goal.unit, done);

    if (goal.period === 'day') {
        // Рахуємо лише дні, коли ціль уже існувала, і не майбутні.
        const days = rangeDays(range).filter((day) => day >= created && day <= today);
        const met = days.filter((day) => (perDay.get(day) ?? 0) >= goal.target).length;
        const ongoing = range.end >= today;
        const achieved = days.length === 0 ? null : met === days.length ? true : ongoing ? null : false;
        return {
            goal,
            done,
            summary: `${amount} · мета ${met} з ${days.length} ${plural(days.length, 'дня', 'днів', 'днів')}`,
            achieved,
        };
    }

    if (goal.period === 'month') {
        // Свій період на кілька місяців: скільки місяців мету виконано.
        const months: string[] = [];
        for (let first = monthStartKey(parseDayKey(range.start)); first <= range.end; first = shiftDayKey(monthEndKey(first), 1)) {
            months.push(first);
        }
        if (range.kind === 'custom' && months.length > 1) {
            const counted = months.filter((first) => monthEndKey(first) >= created && first <= today);
            const met = counted.filter((first) => sumBetween(first, monthEndKey(first)) >= goal.target).length;
            const ongoing = counted.some((first) => monthEndKey(first) >= today);
            const achieved =
                counted.length === 0 ? null : met === counted.length ? true : ongoing && met === counted.length - 1 ? null : false;
            return {
                goal,
                done,
                summary: `${amount} · мета ${met} з ${counted.length} ${plural(counted.length, 'місяця', 'місяців', 'місяців')}`,
                achieved,
            };
        }

        // Місяць, до якого належить період: для тижня — місяць його понеділка.
        const monthStart = monthStartKey(parseDayKey(range.start));
        const monthEnd = monthEndKey(monthStart);
        const monthDone = sumBetween(monthStart, monthEnd);
        const ongoing = monthEnd >= today;
        const achieved = monthDone >= goal.target ? true : ongoing ? null : false;
        const target = formatAmount(goal.unit, goal.target);
        return {
            goal,
            done,
            summary:
                range.kind === 'month'
                    ? `${amount} з ${target}`
                    : `${amount} за ${range.kind === 'week' ? 'тиждень' : 'період'} · у місяці ${formatAmount(goal.unit, monthDone)} з ${target}`,
            achieved,
        };
    }

    // Ціль на тиждень: для місяця — тижні, що в ньому починаються, для тижня і свого періоду — усі, що його зачіпають.
    const weeks: string[] = [];
    for (let monday = weekStartKey(parseDayKey(range.start)); monday <= range.end; monday = shiftDayKey(monday, 7)) {
        if (monday >= range.start || range.kind !== 'month') weeks.push(monday);
    }
    const counted = weeks.filter((monday) => shiftDayKey(monday, 6) >= created && monday <= today);
    const met = counted.filter((monday) => sumBetween(monday, shiftDayKey(monday, 6)) >= goal.target).length;
    const ongoing = counted.some((monday) => shiftDayKey(monday, 6) >= today);

    if (weeks.length === 1 && range.kind !== 'month') {
        const achieved = met > 0 ? true : ongoing || counted.length === 0 ? null : false;
        return {
            goal,
            done,
            summary: `${amount} з ${formatAmount(goal.unit, goal.target)}`,
            achieved,
        };
    }
    const achieved = counted.length === 0 ? null : met === counted.length ? true : ongoing && met === counted.length - 1 ? null : false;
    return {
        goal,
        done,
        summary: `${amount} · мета ${met} з ${counted.length} ${plural(counted.length, 'тижня', 'тижнів', 'тижнів')}`,
        achieved,
    };
}

/** Результати всіх цілей, які вже існували в цьому періоді. */
export function goalResults(
    range: ReportRange,
    goals: GoalWithProgress[],
    totals: DailyTotal[],
    now: Date = new Date(),
): GoalResult[] {
    const today = localDateKey(now);
    return goals
        .filter((goal) => localDateKey(new Date(goal.createdAt)) <= range.end)
        .map((goal) => goalResult(goal, range, totals, today));
}