import { localDateKey } from '@/features/proactive/morning-settings';
import { dateKeyOf, formatClockTime, nextOccurrence } from '@/features/tasks/task-repeat';
import type { Task } from '@/features/tasks/tasks-repo';
import { parseDayKey } from '@/lib/day-key';

import type { FillEvent } from './events-repo';
import type { PhoneEvent } from './phone-event-store';

/** Подія для показу на екрані: з календаря Fill або з календаря телефона. */
export type AgendaEvent = {
    id: string;
    title: string;
    startMs: number;
    /** Кінець події; для події на весь день — остання мить останнього дня. */
    endMs: number;
    allDay: boolean;
    location?: string;
    /** Колір календаря, у якому лежить подія. */
    color?: string;
    /** Name of the calendar the event belongs to, for the legend under the month. */
    calendar?: string;
    /** Подія самого Fill: її можна відкрити й змінити тут. */
    own?: FillEvent;
    /** Подія телефона, яку можна змінити; немає, якщо вона лише для читання. */
    phone?: PhoneEvent;
};

/** Рядок у списку дня. */
export type AgendaItem =
    | { type: 'event'; key: string; event: AgendaEvent; time: string }
    | { type: 'task'; key: string; task: Task }
    /** Майбутній раз повторюваної задачі: відмітити його ще не можна. */
    | { type: 'repeat'; key: string; task: Task; time: string };

/** Що є в цей день, для позначок у сітці місяця. */
export type DayAgenda = {
    items: AgendaItem[];
    events: number;
    /** Невиконані задачі разом із майбутніми повторами. */
    openTasks: number;
    doneTasks: number;
};

/** A calendar that has events; no color means the default event color. */
export type EventCalendar = { name?: string; color?: string };

/** Distinct calendars of the given events: Fill first, then by name, so the order is the same on every day. */
export function eventCalendars(items: AgendaItem[]): EventCalendar[] {
    const found = new Map<string, EventCalendar & { isOwn: boolean }>();
    for (const item of items) {
        if (item.type !== 'event') continue;
        const { calendar: name, color, own } = item.event;
        found.set(`${color ?? ''}|${name ?? ''}`, { name, color, isOwn: own !== undefined });
    }
    return [...found.values()]
        .sort((a, b) => Number(b.isOwn) - Number(a.isOwn) || (a.name ?? '').localeCompare(b.name ?? '', 'uk'))
        .map(({ name, color }) => ({ name, color }));
}

/** Місяць: month від 0 до 11, як у Date. */
export type Month = { year: number; month: number };

export function monthOf(day: string): Month {
    const date = parseDayKey(day);
    return { year: date.getFullYear(), month: date.getMonth() };
}

export function shiftMonth({ year, month }: Month, delta: number): Month {
    const next = new Date(year, month + delta, 1);
    return { year: next.getFullYear(), month: next.getMonth() };
}

export function isSameMonth(a: Month, b: Month): boolean {
    return a.year === b.year && a.month === b.month;
}

/** Межі місяця: перша мить і перша мить наступного місяця. */
export function monthBounds({ year, month }: Month): { startMs: number; endMs: number } {
    return { startMs: new Date(year, month, 1).getTime(), endMs: new Date(year, month + 1, 1).getTime() };
}

/** Перший і останній день місяця, YYYY-MM-DD. */
export function monthDays({ year, month }: Month): { first: string; last: string } {
    return { first: localDateKey(new Date(year, month, 1)), last: localDateKey(new Date(year, month + 1, 0)) };
}

function dayStart(ms: number): Date {
    const date = new Date(ms);
    date.setHours(0, 0, 0, 0);
    return date;
}

function nextDay(date: Date): Date {
    const next = new Date(date);
    next.setDate(next.getDate() + 1);
    return next;
}

/** Час події саме в цей день: «10:00–11:00», «з 22:00», «до 01:30» або «весь день». */
export function eventTimeOnDay(event: AgendaEvent, day: Date): string {
    const startMs = day.getTime();
    const endMs = nextDay(day).getTime();
    const startsEarlier = event.startMs < startMs;
    const endsLater = event.endMs > endMs;
    if (event.allDay || (startsEarlier && endsLater)) return 'весь день';
    if (event.startMs === startMs && event.endMs === endMs) return 'весь день';
    if (startsEarlier) return event.endMs === endMs ? 'весь день' : `до ${formatClockTime(event.endMs)}`;
    if (endsLater) return event.startMs === startMs ? 'весь день' : `з ${formatClockTime(event.startMs)}`;
    if (event.startMs === event.endMs) return formatClockTime(event.startMs);
    return `${formatClockTime(event.startMs)}–${formatClockTime(event.endMs)}`;
}

/** Порядок у списку дня: події на весь день, далі все за часом, потім задачі без часу, у кінці виконані. */
type Sortable = { group: 0 | 1 | 2 | 3; at: number; item: AgendaItem };

/**
 * Розкладає задачі й події по днях місяця.
 * Подія на кілька днів є в кожному з них, повторювана задача — у кожному своєму дні.
 */
export function buildMonthAgenda(month: Month, tasks: Task[], events: AgendaEvent[]): Map<string, DayAgenda> {
    const { startMs, endMs } = monthBounds(month);
    const { first, last } = monthDays(month);
    const days = new Map<string, Sortable[]>();
    const put = (day: string, entry: Sortable) => {
        if (day < first || day > last) return;
        const list = days.get(day);
        if (list) list.push(entry);
        else days.set(day, [entry]);
    };

    for (const event of events) {
        // Подія без тривалості займає лише свій момент, інакше кінець опівночі не зачіпає новий день.
        const lastMs = event.endMs > event.startMs ? event.endMs - 1 : event.startMs;
        let day = dayStart(Math.max(event.startMs, startMs));
        while (day.getTime() <= lastMs && day.getTime() < endMs) {
            const time = eventTimeOnDay(event, day);
            const key = localDateKey(day);
            put(key, {
                group: time === 'весь день' ? 0 : 1,
                at: Math.max(event.startMs, day.getTime()),
                item: { type: 'event', key: `event-${event.id}-${event.startMs}`, event, time },
            });
            day = nextDay(day);
        }
    }

    for (const task of tasks) {
        const isDone = task.completedAt !== null;
        // Виконана задача без дати припадає на день, коли її виконали.
        const day = task.dueDate ?? (task.completedAt !== null ? dateKeyOf(task.completedAt) : null);
        if (day !== null) {
            put(day, {
                group: isDone ? 3 : task.remindAt !== null ? 1 : 2,
                at: (isDone ? task.completedAt : task.remindAt) ?? task.createdAt,
                item: { type: 'task', key: `task-${task.id}`, task },
            });
        }

        if (isDone || !task.repeat || task.remindAt === null) continue;
        let at = nextOccurrence(task.remindAt, task.repeat, Math.max(startMs, task.remindAt + 1));
        while (at >= startMs && at < endMs) {
            put(dateKeyOf(at), {
                group: 1,
                at,
                item: { type: 'repeat', key: `repeat-${task.id}-${at}`, task, time: formatClockTime(at) },
            });
            at = nextOccurrence(at, task.repeat, at + 1);
        }
    }

    const result = new Map<string, DayAgenda>();
    for (const [day, entries] of days) {
        entries.sort((a, b) => a.group - b.group || a.at - b.at);
        const items = entries.map((entry) => entry.item);
        const doneTasks = entries.filter((entry) => entry.group === 3).length;
        const eventCount = items.filter((item) => item.type === 'event').length;
        result.set(day, { items, events: eventCount, doneTasks, openTasks: items.length - eventCount - doneTasks });
    }
    return result;
}
