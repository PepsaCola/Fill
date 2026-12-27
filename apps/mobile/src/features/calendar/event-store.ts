// Події обох календарів — Fill і телефона — для форми та карток у чаті.
import { localDateKey } from '@/features/proactive/morning-settings';

import { alignToRepeat, occurrenceStart } from './event-repeat';
import {
    type EventDraft,
    type EventScope,
    type FillEvent,
    MAX_EVENT_LOCATION,
    MAX_EVENT_NOTES,
    MAX_EVENT_TITLE,
    addEvent,
    deleteEvent,
    getEvent,
    listSkippedAfter,
    updateEvent,
} from './events-repo';
import { type PhoneEvent, createPhoneEvent, deletePhoneEvent, updatePhoneEvent } from './phone-event-store';

/** Подія, яку змінюємо: з календаря Fill або з календаря телефона. */
export type EventSource = { event: FillEvent } | { phone: PhoneEvent };

/** Номер календаря телефона; null — календар Fill. */
export type CalendarId = string | null;

const GONE = 'Цієї події в календарі вже немає.';

export function sourceDraft(source: EventSource): EventDraft {
    return 'phone' in source ? source.phone.draft : source.event;
}

export function sourceCalendar(source: EventSource): CalendarId {
    return 'phone' in source ? source.phone.calendarId : null;
}

/** Чому таку зміну зробити не можна; null — можна. */
export function changeProblem(
    source: EventSource,
    draft: EventDraft,
    calendarId: CalendarId,
    scope: EventScope,
): string | null {
    const isCustom = scope === 'future' && draft.repeat === 'custom';
    const before = sourceDraft(source);
    const isMove = calendarId !== sourceCalendar(source);
    if ('phone' in source && source.phone.hasGuests) {
        // І перенесення, і зняття повтору — це нова подія без запрошених, а стара зникає в усіх.
        if (isMove) return 'У події є запрошені, тому перенести її в інший календар не можна.';
        if (scope === 'future' && before.repeat !== null && draft.repeat === null) {
            return 'У події є запрошені: прибрати повтор можна лише в календарі телефона.';
        }
    }
    if (isCustom && calendarId === null) {
        return 'У Fill немає такого складного повтору. Перенеси лише цей раз або вибери інший повтор.';
    }
    if (isCustom && new Date(before.startMs).toDateString() !== new Date(draft.startMs).toDateString()) {
        return 'День складного повтору можна змінити лише для цього разу або в календарі телефона.';
    }
    if (calendarId === null && sourceCalendar(source) !== null) {
        const { title, location = '', notes = '' } = draft;
        if (title.length > MAX_EVENT_TITLE || location.length > MAX_EVENT_LOCATION || notes.length > MAX_EVENT_NOTES) {
            return `Текст задовгий для календаря Fill: нотатка — до ${MAX_EVENT_NOTES} символів, місце — до ${MAX_EVENT_LOCATION}.`;
        }
    }
    return null;
}

export async function createEvent(draft: EventDraft, calendarId: CalendarId): Promise<void> {
    if (calendarId === null) await addEvent(draft);
    else await createPhoneEvent(calendarId, draft);
}

export async function removeEvent(source: EventSource, scope: EventScope): Promise<void> {
    if ('phone' in source) await deletePhoneEvent(source.phone, scope);
    else if (!(await deleteEvent(source.event, scope))) throw new Error(GONE);
}

/** Прибирає в копії серії ті рази, яких уже не було в оригіналі. */
async function skipInCopy(eventId: string, draft: EventDraft, event: FillEvent): Promise<void> {
    if (!draft.repeat || draft.repeat === 'custom' || draft.repeat.every !== event.repeat?.every) return;
    for (const step of await listSkippedAfter(event, draft.startMs)) {
        const instanceStartMs = occurrenceStart(draft.startMs, draft.repeat.every, step);
        if (instanceStartMs === null) continue;
        const { until } = draft.repeat;
        // Далі повтору вже немає, тож і прибирати нічого.
        if (until !== null && localDateKey(new Date(instanceStartMs)) > until) return;
        await deletePhoneEvent({ eventId, recurring: true, instanceStartMs }, 'this');
    }
}

/**
 * Переносить подію: спершу копія на новому місці, і лише потім видалення старої.
 * Якщо щось не вдалося, копію прибираємо, щоб подія не подвоїлася.
 */
async function moveEvent(source: EventSource, draft: EventDraft, calendarId: CalendarId, scope: EventScope): Promise<void> {
    let undo: () => Promise<unknown>;
    let finish = async () => {};
    if (calendarId === null) {
        const id = await addEvent(draft);
        undo = async () => {
            const copy = await getEvent(id);
            if (copy) await deleteEvent(copy, 'future');
        };
    } else {
        const eventId = await createPhoneEvent(calendarId, draft, 'phone' in source ? source.phone : undefined);
        const copy = { eventId, recurring: draft.repeat !== null };
        undo = () => deletePhoneEvent(copy, 'future');
        if ('event' in source && scope === 'future') finish = () => skipInCopy(eventId, draft, source.event);
    }
    try {
        await finish();
        await removeEvent(source, scope);
    } catch (error) {
        await undo().catch(() => {});
        throw error;
    }
}

/** Зберігає зміну події й за потреби переносить її в інший календар. */
export async function changeEvent(
    source: EventSource,
    change: EventDraft,
    calendarId: CalendarId,
    scope: EventScope,
): Promise<void> {
    const problem = changeProblem(source, change, calendarId, scope);
    if (problem) throw new Error(problem);
    const wasRepeating = sourceDraft(source).repeat !== null;
    // Окремий раз серії далі живе сам, без повтору.
    const draft: EventDraft = scope === 'this' && wasRepeating ? { ...change, repeat: null } : alignToRepeat(change);
    // Прибрати повтор у події телефона система не дає, тож замінюємо серію звичайною подією.
    const stopsOnPhone = 'phone' in source && scope === 'future' && wasRepeating && draft.repeat === null;

    if (sourceCalendar(source) !== calendarId || stopsOnPhone) await moveEvent(source, draft, calendarId, scope);
    else if ('phone' in source) await updatePhoneEvent(source.phone, draft, scope);
    else if (!(await updateEvent(source.event, draft, scope))) throw new Error(GONE);
}
