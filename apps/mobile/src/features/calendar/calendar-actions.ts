import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';

import { isCalendarAccessible } from './calendar-context';
import { type EventProposal, proposalAction } from './event-proposal';

// За скільки хвилин до початку нагадати про нову подію.
const EVENT_ALARM_MINUTES = 15;

/** Календар, у який додаємо події: на iPhone — календар за замовчуванням, інакше перший доступний для запису. */
async function pickWritableCalendarId(): Promise<string> {
    if (Platform.OS === 'ios') {
        try {
            const calendar = await Calendar.getDefaultCalendarAsync();
            if (calendar.allowsModifications) return calendar.id;
        } catch {
            // Календаря за замовчуванням немає: шукаємо інший нижче.
        }
    }

    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    const writable =
        calendars.find((c) => c.allowsModifications && c.isPrimary) ??
        calendars.find((c) => c.allowsModifications);
    if (!writable) {
        throw new Error('На телефоні немає календаря, у який можна додавати події.');
    }
    return writable.id;
}

/** Для повторюваної події змінюємо лише вибраний раз, а не всю серію. */
function singleInstance(proposal: EventProposal): Calendar.RecurringEventOptions | undefined {
    if (!proposal.recurring || proposal.instanceStartMs === undefined) return undefined;
    return { futureEvents: false, instanceStartDate: new Date(proposal.instanceStartMs) };
}

/**
 * Виконує пропозицію з картки: додає, змінює чи видаляє подію в календарі телефона.
 * Викликається лише після натискання кнопки підтвердження.
 */
export async function applyEventProposal(proposal: EventProposal): Promise<void> {
    if (Platform.OS === 'web') {
        throw new Error('Змінювати календар можна лише в застосунку на телефоні.');
    }
    if (!(await isCalendarAccessible())) {
        throw new Error('Немає доступу до календаря. Увімкни його в Налаштуваннях → Доступи.');
    }

    const action = proposalAction(proposal);
    const details = {
        title: proposal.title,
        startDate: new Date(proposal.startMs),
        endDate: new Date(proposal.endMs),
        allDay: proposal.allDay,
        location: proposal.location ?? '',
        notes: proposal.notes ?? '',
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };

    if (action === 'create') {
        const calendarId = await pickWritableCalendarId();
        await Calendar.createEventAsync(calendarId, {
            ...details,
            // Подіям із часом ставимо сигнал; для подій на весь день календар має свої правила.
            alarms: proposal.allDay ? undefined : [{ relativeOffset: -EVENT_ALARM_MINUTES }],
        });
        return;
    }

    if (!proposal.eventId) throw new Error('Невідомо, яку подію змінювати.');

    if (action === 'update') {
        await Calendar.updateEventAsync(proposal.eventId, details, singleInstance(proposal));
        return;
    }
    await Calendar.deleteEventAsync(proposal.eventId, singleInstance(proposal));
}