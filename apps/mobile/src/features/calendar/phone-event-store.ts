// Створення, зміна й видалення подій календаря телефона. Самі зміни робить система: Fill їх у себе не зберігає.
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';

import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import { type EventRepeat, type RepeatEvery, alignToRepeat, sameRepeat } from './event-repeat';
import type { EventDraft, EventScope } from './events-repo';
import { loadHiddenCalendars } from './hidden-calendars';

/** Яку саме подію телефона змінюємо. У всіх разів повторюваної події номер спільний, тож потрібен ще й початок. */
export type PhoneEventTarget = {
    eventId: string;
    recurring: boolean;
    /** Початок цього разу, до змін. */
    instanceStartMs?: number;
};

/** Подія телефона, яку можна змінити у Fill. */
export type PhoneEvent = PhoneEventTarget & {
    draft: EventDraft;
    calendarId: string;
    /** Раз, який уже змінили окремо від серії: далі змінюємо лише його. */
    detached: boolean;
    /** У події є запрошені: календар може сам повідомити їх про зміни. */
    hasGuests: boolean;
};

/** Календар телефона, у який можна додати подію. */
export type PhoneCalendar = {
    id: string;
    title: string;
    /** Обліковий запис календаря, наприклад «iCloud» або адреса Google. */
    account?: string;
    color?: string;
};

/** A phone calendar in the list where calendars are shown and hidden. */
export type ListedCalendar = PhoneCalendar & {
    /** Holidays, birthdays and subscriptions are read-only. */
    isWritable: boolean;
    isHidden: boolean;
};

/** All phone calendars, including the ones hidden from Fill. */
export async function listPhoneCalendars(): Promise<ListedCalendar[]> {
    const [calendars, hidden] = await Promise.all([
        Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT),
        loadHiddenCalendars(),
    ]);
    return calendars
        .map((calendar) => ({
            isWritable: calendar.allowsModifications,
            isHidden: hidden.has(calendar.id),
            id: calendar.id,
            title: calendar.title?.trim() || '(без назви)',
            account: calendar.source?.name?.trim() || undefined,
            color: calendar.color || undefined,
        }))
        .sort(
            (a, b) => (a.account ?? '').localeCompare(b.account ?? '', 'uk') || a.title.localeCompare(b.title, 'uk'),
        );
}

/** Calendars that accept new events and are not hidden: without holidays, birthdays and subscriptions. */
export async function listWritableCalendars(): Promise<PhoneCalendar[]> {
    return (await listPhoneCalendars())
        .filter(({ isWritable, isHidden }) => isWritable && !isHidden)
        .map(({ id, title, account, color }) => ({ id, title, account, color }));
}

export function isRecurring(event: Calendar.Event): boolean {
    // Окремо змінений раз повторюваної події має той самий номер, що й уся серія.
    return event.recurrenceRule != null || event.isDetached === true;
}

/** Чужі запрошення, свята й підписки лише показуємо: їх змінює той, хто їх створив. */
export function isEditable(event: Calendar.Event, calendar: Calendar.Calendar | undefined): boolean {
    if (!calendar?.allowsModifications) return false;
    return Platform.OS !== 'ios' || !event.organizer || event.organizer.isCurrentUser;
}

function instanceOf({ recurring, instanceStartMs }: PhoneEventTarget): Calendar.RecurringEventOptions {
    // iPhone знаходить подію за номером і початком: так напевно змінимо саме той раз, який видно на екрані.
    // На Android початок для звичайної події не передаємо: система створила б виняток, якого не має бути.
    if (instanceStartMs === undefined || (Platform.OS !== 'ios' && !recurring)) return {};
    // Рядком, а не Date: під час видалення бібліотека не перетворює дату сама.
    return { futureEvents: false, instanceStartDate: new Date(instanceStartMs).toISOString() };
}

/** Координати iOS віддає під іменем coord, а приймає як coords. */
type SavedLocation = Calendar.AlarmLocation & { coord?: { latitude?: number | null; longitude?: number | null } };

/** Нагадування події у вигляді, який можна записати назад без втрат. */
function keepAlarms(alarms: Calendar.Alarm[] | null | undefined): Calendar.Alarm[] {
    return (alarms ?? []).map(({ structuredLocation, relativeOffset, ...alarm }) => {
        const kept: Calendar.Alarm = { ...alarm };
        if (relativeOffset != null) kept.relativeOffset = Math.round(relativeOffset);
        const place = structuredLocation as SavedLocation | null | undefined;
        const { latitude, longitude } = place?.coords ?? place?.coord ?? {};
        if (place && latitude != null && longitude != null) {
            kept.structuredLocation = {
                title: place.title ?? '',
                proximity: place.proximity,
                radius: place.radius,
                coords: { latitude, longitude },
            };
        }
        return kept;
    });
}

/** Android тримає події на весь день за UTC, а кінцем вважає північ наступного дня. */
function utcDay(ms: number, shift: number): Date {
    const date = new Date(ms);
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() + shift));
}

const WORKDAYS = [2, 3, 4, 5, 6];

/** Чи список із правила порожній або називає лише значення самої події. */
function onlyOwn(list: readonly number[] | null | undefined, own: number): boolean {
    return !list || list.length === 0 || (list.length === 1 && list[0] === own);
}

/** Повтор із календаря телефона. 'custom' — такого у Fill немає: наприклад, «перший вівторок місяця». */
export function readRepeat(rule: Calendar.RecurrenceRule | null | undefined, startMs: number): EventRepeat | 'custom' | null {
    if (!rule) return null;
    const start = new Date(startMs);
    const interval = rule.interval || 1;
    const weekdays = (rule.daysOfTheWeek ?? []).map((day) => Number(day.dayOfTheWeek)).sort((a, b) => a - b);
    const isPlain =
        !rule.occurrence &&
        !rule.setPositions?.length &&
        !rule.daysOfTheYear?.length &&
        !rule.weeksOfTheYear?.length &&
        !(rule.daysOfTheWeek ?? []).some((day) => day.weekNumber);
    if (!isPlain) return 'custom';

    const ownDay = onlyOwn(rule.daysOfTheMonth, start.getDate());
    const ownMonth = onlyOwn(rule.monthsOfTheYear, start.getMonth() + 1);
    let every: RepeatEvery | null = null;
    if (rule.frequency === Calendar.Frequency.WEEKLY) {
        if (onlyOwn(weekdays, start.getDay() + 1)) every = interval === 1 ? 'weekly' : interval === 2 ? 'biweekly' : null;
        else if (interval === 1 && weekdays.join() === WORKDAYS.join()) every = 'weekdays';
    } else if (interval === 1 && weekdays.length === 0) {
        if (rule.frequency === Calendar.Frequency.DAILY) every = 'daily';
        if (rule.frequency === Calendar.Frequency.MONTHLY && ownDay) every = 'monthly';
        if (rule.frequency === Calendar.Frequency.YEARLY && ownDay && ownMonth) every = 'yearly';
    }
    if (every === null) return 'custom';
    return { every, until: rule.endDate ? localDateKey(new Date(rule.endDate)) : null };
}

function toRule({ every, until }: EventRepeat): Calendar.RecurrenceRule {
    const { DAILY, WEEKLY, MONTHLY, YEARLY } = Calendar.Frequency;
    const frequency = { daily: DAILY, weekdays: WEEKLY, weekly: WEEKLY, biweekly: WEEKLY, monthly: MONTHLY, yearly: YEARLY };
    const rule: Calendar.RecurrenceRule = { frequency: frequency[every], interval: every === 'biweekly' ? 2 : 1 };
    if (every === 'weekdays') rule.daysOfTheWeek = WORKDAYS.map((day) => ({ dayOfTheWeek: day, weekNumber: 0 }));
    if (until !== null) {
        // Останній день теж входить у повтор.
        const end = parseDayKey(until);
        end.setHours(23, 59, 59, 0);
        rule.endDate = end;
    }
    return rule;
}

/** За скільки хвилин нагадує телефон; null — ніяк або в точний день і час. */
export function readReminder(alarms: Calendar.Alarm[] | null | undefined): number | null {
    const alarm = alarms?.find(({ absoluteDate, relativeOffset }) => !absoluteDate && relativeOffset != null);
    return alarm?.relativeOffset != null ? -Math.round(alarm.relativeOffset) : null;
}

/** Коли й скільки триває подія — у вигляді, якого чекає система. */
function timing({ startMs, endMs, allDay }: EventDraft) {
    const utc = allDay && Platform.OS === 'android';
    return {
        startDate: utc ? utcDay(startMs, 0) : new Date(startMs),
        endDate: utc ? utcDay(endMs, 1) : new Date(endMs),
        allDay,
        timeZone: utc ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
}

type NewDetails = NonNullable<Parameters<typeof Calendar.createEventAsync>[1]>;

/** Подія, якою вона є в календарі телефона зараз. */
async function readEvent(target: PhoneEventTarget): Promise<Calendar.Event> {
    const current = await Calendar.getEventAsync(target.eventId, instanceOf(target));
    if (!current) throw new Error('Цієї події в календарі телефона вже немає.');
    return current;
}

/**
 * Додає подію в календар телефона й повертає її номер. Нагадає про неї сам телефон, а не Fill.
 * source — подія, яку сюди переносять: беремо з неї нагадування, посилання й складний повтор.
 */
export async function createPhoneEvent(calendarId: string, event: EventDraft, source?: PhoneEvent): Promise<string> {
    const draft = alignToRepeat(event);
    const { remindMinutes, repeat } = draft;
    const calendar = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).find((c) => c.id === calendarId);
    if (!calendar?.allowsModifications) throw new Error('Цього календаря на телефоні вже немає.');
    const original = source ? await readEvent(source) : null;
    const details: NewDetails = {
        title: draft.title,
        ...timing(draft),
        location: draft.location ?? '',
        notes: draft.notes ?? '',
        alarms: original
            ? keepAlarms(original.alarms)
            : remindMinutes === null
              ? []
              : [{ relativeOffset: -remindMinutes }],
    };
    if (original?.url) details.url = original.url;
    if (repeat === 'custom' && source) {
        // Кількість разів рахують від першого: копія з середини серії повторювалася б довше, ніж треба.
        const first = await Calendar.getEventAsync(source.eventId);
        if (original?.recurrenceRule?.occurrence && new Date(first.startDate).getTime() !== source.instanceStartMs) {
            throw new Error('У цього повтору задано кількість разів: перенести серію можна лише з першого разу.');
        }
        details.recurrenceRule = original?.recurrenceRule;
    }
    if (repeat && repeat !== 'custom') details.recurrenceRule = toRule(repeat);
    // Як і в самому календарі телефона: під час події людина зайнята.
    const availability = original?.availability ?? Calendar.Availability.BUSY;
    if (calendar.allowedAvailabilities?.includes(availability as Calendar.Availability)) {
        details.availability = availability;
    }
    return Calendar.createEventAsync(calendarId, details);
}

/**
 * Змінює подію телефона; у повторюваної — лише цей раз або його й усі наступні. Нагадування лишаються.
 * Прибрати повтор так не можна: система лишає старий, коли новий не передано (див. event-store.ts).
 */
export async function updatePhoneEvent(target: PhoneEventTarget, event: EventDraft, scope: EventScope): Promise<void> {
    // Беремо свіжу подію: поля, яких не передати, iPhone стирає, а не лишає як були.
    const current = await readEvent(target);
    const draft = scope === 'future' ? alignToRepeat(event) : event;
    const { timeZone, ...when } = timing(draft);
    const details: Parameters<typeof Calendar.updateEventAsync>[1] = {
        title: draft.title,
        ...when,
        location: draft.location ?? '',
        notes: draft.notes ?? '',
        alarms: keepAlarms(current.alarms),
        availability: current.availability,
    };
    // Часовий пояс чіпаємо лише тоді, коли в події з'являється чи зникає час.
    if (current.allDay !== draft.allDay) details.timeZone = timeZone;

    const { repeat } = draft;
    if (scope === 'future' && repeat && repeat !== 'custom') {
        const startMs = new Date(current.startDate).getTime();
        const before = readRepeat(current.recurrenceRule, startMs);
        const isSame = before !== null && before !== 'custom' && sameRepeat(before, repeat);
        // Правило могло називати день тижня чи число місяця: коли день змінюється, його треба записати заново.
        if (!isSame || new Date(startMs).toDateString() !== new Date(draft.startMs).toDateString()) {
            details.recurrenceRule = toRule(repeat);
        }
    }
    const isSeries = scope === 'future' && (target.recurring || details.recurrenceRule !== undefined);
    await Calendar.updateEventAsync(target.eventId, details, { ...instanceOf(target), futureEvents: isSeries });
}

/** Видаляє подію телефона; у повторюваної — лише цей раз або його й усі наступні. */
export async function deletePhoneEvent(target: PhoneEventTarget, scope: EventScope): Promise<void> {
    // Видалення неіснуючої події система мовчки пропускає, тому спершу перевіряємо, що вона є.
    await readEvent(target);
    await Calendar.deleteEventAsync(target.eventId, {
        ...instanceOf(target),
        futureEvents: scope === 'future' && target.recurring,
    });
}
