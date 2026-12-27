import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import { DEFAULT_REMIND_MINUTES, type EventDraft, type FillEvent } from './events-repo';

/** Час доби, як у вікні вибору часу. */
type Clock = { hour: number; minute: number };

/** Поля форми події. Час лишається, навіть коли подію роблять «на весь день» і назад. */
export type EventForm = {
    title: string;
    allDay: boolean;
    startDay: string;
    startClock: Clock;
    endDay: string;
    endClock: Clock;
    location: string;
    notes: string;
    remindMinutes: number | null;
    repeat: EventDraft['repeat'];
};

export type ReminderOption = { minutes: number | null; label: string };

// 9:00 ранку: за скільки хвилин «до півночі» дня події це буває.
const MORNING = -9 * 60;
const DAY = 24 * 60;

const TIMED_REMINDERS: ReminderOption[] = [
    { minutes: null, label: 'Не нагадувати' },
    { minutes: 0, label: 'На початку' },
    { minutes: 15, label: 'За 15 хв' },
    { minutes: 60, label: 'За годину' },
    { minutes: DAY, label: 'За день' },
];

const ALL_DAY_REMINDERS: ReminderOption[] = [
    { minutes: null, label: 'Не нагадувати' },
    { minutes: MORNING, label: 'У цей день о 9:00' },
    { minutes: MORNING + DAY, label: 'Напередодні о 9:00' },
];

export function reminderOptions(allDay: boolean): ReminderOption[] {
    return allDay ? ALL_DAY_REMINDERS : TIMED_REMINDERS;
}

export function defaultReminder(allDay: boolean): number | null {
    return allDay ? null : DEFAULT_REMIND_MINUTES;
}

/** Нагадування після зміни події: якщо вона стала «на весь день» чи навпаки, старе вже не підходить. */
export function keepReminder(event: Pick<FillEvent, 'allDay' | 'remindMinutes'>, allDay: boolean): number | null {
    return event.allDay === allDay ? event.remindMinutes : defaultReminder(allDay);
}

function at(day: string, { hour, minute }: Clock): number {
    const date = parseDayKey(day);
    date.setHours(hour, minute, 0, 0);
    return date.getTime();
}

function split(ms: number): { day: string; clock: Clock } {
    const date = new Date(ms);
    return { day: localDateKey(date), clock: { hour: date.getHours(), minute: date.getMinutes() } };
}

const HOUR_MS = 60 * 60 * 1000;

/** Нова подія на вибраний день: сьогодні — з наступної повної години, в інший день — з 10:00. На годину. */
export function newEventForm(day: string, now: Date = new Date()): EventForm {
    const isToday = day === localDateKey(now);
    const startClock = { hour: isToday ? Math.min(now.getHours() + 1, 23) : 10, minute: 0 };
    const end = split(at(day, startClock) + HOUR_MS);
    return {
        title: '',
        allDay: false,
        startDay: day,
        startClock,
        endDay: end.day,
        endClock: end.clock,
        location: '',
        notes: '',
        remindMinutes: defaultReminder(false),
        repeat: null,
    };
}

/** Форма для наявної події: Fill або телефона. */
export function formOfEvent(event: EventDraft): EventForm {
    const start = split(event.startMs);
    const end = split(event.endMs);
    // Для події на весь день час ще не вибирали: пропонуємо звичайний.
    const clocks = event.allDay
        ? { startClock: { hour: 10, minute: 0 }, endClock: { hour: 11, minute: 0 } }
        : { startClock: start.clock, endClock: end.clock };
    return {
        title: event.title,
        allDay: event.allDay,
        startDay: start.day,
        endDay: end.day,
        ...clocks,
        location: event.location ?? '',
        notes: event.notes ?? '',
        remindMinutes: event.remindMinutes,
        repeat: event.repeat,
    };
}

/** Змінює початок, а кінець зсуває разом із ним, щоб тривалість лишилася тією самою. */
export function moveStart(form: EventForm, day: string, clock: Clock): EventForm {
    if (form.allDay) {
        const days = Math.round((parseDayKey(form.endDay).getTime() - parseDayKey(form.startDay).getTime()) / (24 * HOUR_MS));
        const end = parseDayKey(day);
        end.setDate(end.getDate() + Math.max(0, days));
        return { ...form, startDay: day, startClock: clock, endDay: localDateKey(end) };
    }
    const length = at(form.endDay, form.endClock) - at(form.startDay, form.startClock);
    const end = split(at(day, clock) + (length > 0 ? length : HOUR_MS));
    return { ...form, startDay: day, startClock: clock, endDay: end.day, endClock: end.clock };
}

export function setAllDay(form: EventForm, allDay: boolean): EventForm {
    if (form.allDay === allDay) return form;
    const next = { ...form, allDay, remindMinutes: defaultReminder(allDay) };
    // Подія знову з часом: якщо кінець вийшов раніше за початок, повертаємо годину тривалості.
    return allDay || at(next.endDay, next.endClock) > at(next.startDay, next.startClock)
        ? next
        : moveStart({ ...next, endDay: next.startDay, endClock: next.startClock }, next.startDay, next.startClock);
}

/** Готова подія або пояснення, що не так. */
export function draftOfForm(form: EventForm): EventDraft | string {
    const title = form.title.trim();
    if (!title) return 'Напиши назву події, наприклад «Стоматолог».';
    const startMs = form.allDay ? parseDayKey(form.startDay).getTime() : at(form.startDay, form.startClock);
    const endMs = form.allDay ? parseDayKey(form.endDay).getTime() : at(form.endDay, form.endClock);
    if (form.allDay ? endMs < startMs : endMs <= startMs) return 'Кінець події має бути пізніше за початок.';
    const { repeat } = form;
    if (repeat && repeat !== 'custom' && repeat.until !== null && repeat.until < form.startDay) {
        return 'Повтор має закінчуватися не раніше, ніж подія почнеться.';
    }
    return {
        title,
        startMs,
        endMs,
        allDay: form.allDay,
        location: form.location.trim() || undefined,
        notes: form.notes.trim() || undefined,
        remindMinutes: form.remindMinutes,
        repeat,
    };
}
