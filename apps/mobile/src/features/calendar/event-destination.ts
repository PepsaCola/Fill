import AsyncStorage from '@react-native-async-storage/async-storage';

import type { EventProposal } from './event-proposal';
import type { CalendarId } from './event-store';
import type { PhoneCalendar } from './phone-event-store';

// Номери календарів у кожного телефона свої, тож вибір лишається на пристрої й не синхронізується.
const STORAGE_KEY = 'fill.calendar.destination.v1';

/** Календар телефона, куди востаннє додавали подію; null — календар Fill. */
export async function loadDestination(): Promise<string | null> {
    try {
        return (await AsyncStorage.getItem(STORAGE_KEY)) || null;
    } catch {
        return null;
    }
}

export async function saveDestination(calendarId: string | null): Promise<void> {
    if (calendarId === null) await AsyncStorage.removeItem(STORAGE_KEY);
    else await AsyncStorage.setItem(STORAGE_KEY, calendarId);
}

/** Куди додати подію з картки: вибраний на ній календар або останній. Якщо його вже немає — у Fill. */
export function proposalCalendar(
    { calendar }: Pick<EventProposal, 'calendar'>,
    calendars: PhoneCalendar[],
    destination: CalendarId,
): CalendarId {
    const wanted = calendar === undefined ? destination : (calendar?.id ?? null);
    return calendars.some(({ id }) => id === wanted) ? wanted : null;
}
