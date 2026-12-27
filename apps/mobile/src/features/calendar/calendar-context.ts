// Нова версія API expo-calendar поки не працює в Expo Go, тому беремо «legacy».
// Вона працює і в Expo Go, і у власних збірках застосунку.
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';

import { loadAccess } from '@/features/settings/access-storage';

import { type FillEvent, listEventsBetween } from './events-repo';
import { loadHiddenCalendars } from './hidden-calendars';
import { isEditable, isRecurring } from './phone-event-store';

// На скільки днів уперед Fill бачить календар.
export const CALENDAR_DAYS_AHEAD = 7;
// Обмеження, щоб не надсилати моделі надто багато тексту.
const MAX_EVENTS = 60;

// Номер події Fill у пропозиціях: за префіксом відрізняємо її від події телефона.
const FILL_PREFIX = 'fill:';

/** Подія з календаря, на яку модель може послатися коротким позначенням (e1, e2, …). */
export type CalendarEventRef = {
    ref: string;
    eventId: string;
    title: string;
    startMs: number;
    endMs: number;
    allDay: boolean;
    location?: string;
    notes?: string;
    /** Повторювана подія: змінюємо лише цей раз. */
    recurring: boolean;
    /** Чи дозволяє календар змінювати подію. */
    editable: boolean;
};

export type CalendarSnapshot = {
    /** Події текстом для моделі; '' — подій немає. */
    text: string;
    /** Події за позначенням e1, e2, … з цього ж знімка. */
    events: Map<string, CalendarEventRef>;
};

function formatTime(date: Date): string {
    return date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
}

function formatEvent(event: CalendarEventRef): string {
    const start = new Date(event.startMs);
    const end = new Date(event.endMs);
    const day = start.toLocaleDateString('uk-UA', {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
    });
    const time = event.allDay ? 'весь день' : `${formatTime(start)}–${formatTime(end)}`;
    const place = event.location ? `; місце: ${event.location}` : '';
    const flags = [event.recurring ? 'повторювана' : '', event.editable ? '' : 'лише читання']
        .filter(Boolean)
        .join(', ');
    return `• [${event.ref}] ${day}, ${time}: ${event.title}${place}${flags ? ` (${flags})` : ''}`;
}

function optionalText(value: string | null | undefined): string | undefined {
    const text = value?.trim();
    return text ? text : undefined;
}

/** Номер події Fill або null, якщо це подія телефона. */
export function fillEventId(eventId: string): number | null {
    if (!eventId.startsWith(FILL_PREFIX)) return null;
    const id = Number(eventId.slice(FILL_PREFIX.length));
    return Number.isInteger(id) && id > 0 ? id : null;
}

type ContextEvent = Omit<CalendarEventRef, 'ref'>;

function ofFill(event: FillEvent): ContextEvent {
    const { id, title, startMs, endMs, allDay, location, notes, repeat } = event;
    const recurring = repeat !== null;
    return { eventId: `${FILL_PREFIX}${id}`, title, startMs, endMs, allDay, location, notes, recurring, editable: true };
}

/** Чи дозволено Fill читати календар телефона: і перемикач у налаштуваннях, і дозвіл системи. */
export async function isCalendarAccessible(): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    const access = await loadAccess();
    if (!access.calendar) return false;
    const permission = await Calendar.getCalendarPermissionsAsync();
    return permission.granted;
}

/** Події календаря телефона. null, якщо доступу немає або прочитати не вдалося. */
async function readPhone(start: Date, end: Date): Promise<ContextEvent[] | null> {
    if (!(await isCalendarAccessible())) return null;
    // A calendar hidden from Fill is not sent to the AI either.
    const hidden = await loadHiddenCalendars();
    const calendars = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).filter((c) => !hidden.has(c.id));
    if (calendars.length === 0) return [];
    const byId = new Map(calendars.map((c) => [c.id, c]));
    const raw = await Calendar.getEventsAsync(
        calendars.map((c) => c.id),
        start,
        end,
    );
    return raw.map((event) => ({
        eventId: event.id,
        title: event.title?.trim() || '(без назви)',
        startMs: new Date(event.startDate).getTime(),
        endMs: new Date(event.endDate).getTime(),
        allDay: event.allDay,
        location: optionalText(event.location),
        notes: optionalText(event.notes),
        recurring: isRecurring(event),
        editable: isEditable(event, byId.get(event.calendarId)),
    }));
}

/** Події календаря Fill. null, якщо їх не дозволено показувати ШІ. */
async function readFill(start: Date, end: Date): Promise<ContextEvent[] | null> {
    const access = await loadAccess();
    if (!access.fillCalendar) return null;
    return (await listEventsBetween(start.getTime(), end.getTime())).map(ofFill);
}

/**
 * Події на найближчі дні разом із позначеннями для змін: з календаря Fill і календаря телефона,
 * кожен — лише якщо його дозволено в налаштуваннях. null, якщо не дозволено жодного.
 */
export async function getCalendarSnapshot(now: Date = new Date()): Promise<CalendarSnapshot | null> {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + CALENDAR_DAYS_AHEAD + 1);

    // Якщо один календар прочитати не вдалося, Fill відповідає з іншим або без календаря.
    const sources = await Promise.all([
        readFill(start, end).catch(() => null),
        readPhone(start, end).catch(() => null),
    ]);
    const available = sources.filter((source) => source !== null);
    if (available.length === 0) return null;

    const events = available
        .flat()
        .sort((a, b) => a.startMs - b.startMs)
        .slice(0, MAX_EVENTS)
        .map((event, index): CalendarEventRef => ({ ref: `e${index + 1}`, ...event }));
    return {
        text: events.map(formatEvent).join('\n'),
        events: new Map(events.map((e) => [e.ref, e])),
    };
}

/**
 * Події на найближчі дні у вигляді тексту для моделі.
 * null, якщо доступу немає; порожній рядок, якщо доступ є, але подій немає.
 */
export async function getCalendarContext(now: Date = new Date()): Promise<string | null> {
    const snapshot = await getCalendarSnapshot(now);
    return snapshot ? snapshot.text : null;
}