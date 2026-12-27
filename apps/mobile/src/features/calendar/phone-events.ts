// Події календаря телефона для вкладки «Календар». Fill їх у себе не зберігає:
// у ШІ календар потрапляє окремим перемикачем (див. calendar-context.ts).
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';

import { loadAccess, updateAccess } from '@/features/settings/access-storage';

import { loadHiddenCalendars } from './hidden-calendars';
import type { AgendaEvent } from './month-agenda';
import { isEditable, isRecurring, readReminder, readRepeat } from './phone-event-store';

/**
 * unsupported — у браузері календаря телефона немає;
 * off — показ вимкнено; blocked — система заборонила доступ; on — події видно.
 */
export type PhoneCalendarState = 'unsupported' | 'off' | 'blocked' | 'on';

export async function getPhoneCalendarState(): Promise<PhoneCalendarState> {
    if (Platform.OS === 'web') return 'unsupported';
    const access = await loadAccess();
    if (!access.calendarOnScreen) return 'off';
    const permission = await Calendar.getCalendarPermissionsAsync();
    if (permission.granted) return 'on';
    return permission.canAskAgain ? 'off' : 'blocked';
}

/** Вмикає показ подій; якщо треба, система запитає дозвіл. */
export async function showPhoneEvents(): Promise<PhoneCalendarState> {
    if (Platform.OS === 'web') return 'unsupported';
    const permission = await Calendar.requestCalendarPermissionsAsync();
    if (!permission.granted) return permission.canAskAgain ? 'off' : 'blocked';
    await updateAccess({ calendarOnScreen: true });
    return 'on';
}

/** Ховає події телефона з вкладки. Дозвіл системи лишається: він може бути потрібен чату. */
export async function hidePhoneEvents(): Promise<void> {
    await updateAccess({ calendarOnScreen: false });
}

/** Android зберігає події на весь день за UTC: переносимо їх на той самий день за місцевим часом. */
function utcDayToLocal(ms: number): number {
    const date = new Date(ms);
    return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()).getTime();
}

/** Північ останнього дня події: її кінець — або остання мить того дня, або північ наступного. */
function lastDay(startMs: number, endMs: number): number {
    return new Date(Math.max(startMs, endMs - 1)).setHours(0, 0, 0, 0);
}

function optionalText(value: string | null | undefined): string | undefined {
    const text = value?.trim();
    return text ? text : undefined;
}

/** Events between two moments from all phone calendars that are not hidden. */
export async function listPhoneEvents(startMs: number, endMs: number): Promise<AgendaEvent[]> {
    const hidden = await loadHiddenCalendars();
    const calendars = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).filter((c) => !hidden.has(c.id));
    if (calendars.length === 0) return [];
    const byId = new Map(calendars.map((c) => [c.id, c]));
    const raw = await Calendar.getEventsAsync(
        calendars.map((c) => c.id),
        new Date(startMs),
        new Date(endMs),
    );
    return raw.map((event): AgendaEvent => {
        const utcDays = event.allDay && Platform.OS === 'android';
        const start = new Date(event.startDate).getTime();
        const end = new Date(event.endDate).getTime();
        const calendar = byId.get(event.calendarId);
        const shown = {
            title: event.title?.trim() || '(без назви)',
            startMs: utcDays ? utcDayToLocal(start) : start,
            endMs: utcDays ? utcDayToLocal(end) : end,
            allDay: event.allDay,
            location: optionalText(event.location),
        };
        const phone = isEditable(event, calendar)
            ? {
                  eventId: event.id,
                  recurring: isRecurring(event),
                  instanceStartMs: start,
                  calendarId: event.calendarId,
                  detached: event.isDetached === true,
                  hasGuests: event.organizer != null,
                  draft: {
                      ...shown,
                      title: event.title?.trim() ?? '',
                      endMs: event.allDay ? lastDay(shown.startMs, shown.endMs) : shown.endMs,
                      notes: optionalText(event.notes),
                      // Поки подія в календарі телефона, нагадує він сам; це значення — на випадок перенесення у Fill.
                      remindMinutes: readReminder(event.alarms),
                      repeat: readRepeat(event.recurrenceRule, start),
                  },
              }
            : undefined;
        return { id: event.id, ...shown, color: calendar?.color || undefined, calendar: optionalText(calendar?.title), phone };
    });
}
