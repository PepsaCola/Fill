import { Platform } from 'react-native';

import { ensureNotificationPermission } from '@/features/tasks/task-reminders';

import { fillEventId, isCalendarAccessible } from './calendar-context';
import { defaultReminder, keepReminder } from './event-form';
import { type EventProposal, proposalAction } from './event-proposal';
import { syncEventReminders } from './event-reminders';
import { type CalendarId, createEvent } from './event-store';
import { type EventDraft, deleteEvent, getEvent, updateEvent } from './events-repo';
import { deletePhoneEvent, updatePhoneEvent } from './phone-event-store';

function toDraft(proposal: EventProposal, remindMinutes: number | null): EventDraft {
    const { title, startMs, endMs, allDay, location, notes, repeat = null } = proposal;
    return { title, startMs, endMs, allDay, location, notes, remindMinutes, repeat };
}

/** Після зміни подій Fill ставимо сповіщення заново. Без дозволу подія все одно лишається в календарі. */
async function refreshReminders(remindMinutes: number | null): Promise<void> {
    if (remindMinutes !== null) await ensureNotificationPermission().catch(() => {});
    await syncEventReminders().catch(() => {});
}

/** Змінює чи видаляє подію календаря Fill; у повторюваної — лише цей раз. */
async function applyToFillEvent(id: number, proposal: EventProposal): Promise<void> {
    const event = await getEvent(id, proposal.instanceStartMs);
    if (!event) throw new Error('Цієї події в календарі вже немає.');
    if (proposalAction(proposal) === 'delete') {
        await deleteEvent(event, 'this');
        await refreshReminders(null);
        return;
    }
    const remindMinutes = keepReminder(event, proposal.allDay);
    await updateEvent(event, toDraft(proposal, remindMinutes), 'this');
    await refreshReminders(remindMinutes);
}

/** Змінює чи видаляє подію календаря телефона. */
async function applyToPhoneEvent(eventId: string, proposal: EventProposal): Promise<void> {
    if (Platform.OS === 'web') {
        throw new Error('Події календаря телефона можна змінювати лише в застосунку на телефоні.');
    }
    if (!(await isCalendarAccessible())) {
        throw new Error('Немає доступу до календаря. Увімкни його в Налаштуваннях → Доступи.');
    }
    const target = {
        eventId,
        recurring: proposal.recurring === true,
        instanceStartMs: proposal.instanceStartMs,
    };
    if (proposalAction(proposal) === 'delete') await deletePhoneEvent(target, 'this');
    else await updatePhoneEvent(target, toDraft(proposal, null), 'this');
}

/**
 * Виконує пропозицію з картки. Нова подія потрапляє в календар calendarId (null — Fill, він синхронізується
 * між пристроями); зміна чи видалення — у той, де подія лежить. Викликається лише після натискання кнопки.
 */
export async function applyEventProposal(proposal: EventProposal, calendarId: CalendarId = null): Promise<void> {
    if (proposalAction(proposal) === 'create') {
        const remindMinutes = defaultReminder(proposal.allDay);
        await createEvent(toDraft(proposal, remindMinutes), calendarId);
        // Про подію в календарі телефона нагадує він сам.
        if (calendarId === null) await refreshReminders(remindMinutes);
        return;
    }
    if (!proposal.eventId) throw new Error('Невідомо, яку подію змінювати.');
    const ownId = fillEventId(proposal.eventId);
    if (ownId !== null) await applyToFillEvent(ownId, proposal);
    else await applyToPhoneEvent(proposal.eventId, proposal);
}
