// Нова версія API expo-calendar поки не працює в Expo Go, тому беремо «legacy».
// Вона працює і в Expo Go, і у власних збірках застосунку.
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';

import { loadAccess } from '@/features/settings/access-storage';

// На скільки днів уперед Fill бачить календар.
export const CALENDAR_DAYS_AHEAD = 7;
// Обмеження, щоб не надсилати моделі надто багато тексту.
const MAX_EVENTS = 60;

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

/** Чи дозволено Fill читати календар: і перемикач у налаштуваннях, і дозвіл системи. */
export async function isCalendarAccessible(): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    const access = await loadAccess();
    if (!access.calendar) return false;
    const permission = await Calendar.getCalendarPermissionsAsync();
    return permission.granted;
}

/** Події на найближчі дні разом із позначеннями для змін. null, якщо доступу немає. */
export async function getCalendarSnapshot(now: Date = new Date()): Promise<CalendarSnapshot | null> {
    try {
        if (!(await isCalendarAccessible())) return null;

        const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
        if (calendars.length === 0) return { text: '', events: new Map() };
        const editableCalendars = new Set(
            calendars.filter((c) => c.allowsModifications).map((c) => c.id),
        );

        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setDate(end.getDate() + CALENDAR_DAYS_AHEAD + 1);

        const raw = await Calendar.getEventsAsync(
            calendars.map((c) => c.id),
            start,
            end,
        );

        const events = raw
            .map((event) => ({
                event,
                startMs: new Date(event.startDate).getTime(),
                endMs: new Date(event.endDate).getTime(),
            }))
            .sort((a, b) => a.startMs - b.startMs)
            .slice(0, MAX_EVENTS)
            .map(
                ({ event, startMs, endMs }, index): CalendarEventRef => ({
                    ref: `e${index + 1}`,
                    eventId: event.id,
                    title: event.title?.trim() || '(без назви)',
                    startMs,
                    endMs,
                    allDay: event.allDay,
                    location: optionalText(event.location),
                    notes: optionalText(event.notes),
                    recurring: event.recurrenceRule != null,
                    editable: editableCalendars.has(event.calendarId),
                }),
            );

        return {
            text: events.map(formatEvent).join('\n'),
            events: new Map(events.map((e) => [e.ref, e])),
        };
    } catch {
        // Якщо календар прочитати не вдалося, Fill просто відповідає без нього.
        return null;
    }
}

/**
 * Події на найближчі дні у вигляді тексту для моделі.
 * null, якщо доступу немає; порожній рядок, якщо доступ є, але подій немає.
 */
export async function getCalendarContext(now: Date = new Date()): Promise<string | null> {
    const snapshot = await getCalendarSnapshot(now);
    return snapshot ? snapshot.text : null;
}