import type { ToolDefinition } from '@fill/ai';

import { localDateKey } from '@/features/proactive/morning-settings';

import type { CalendarEventRef } from './calendar-context';
import {
    type EventRepeat,
    REPEAT_OPTIONS,
    alignToRepeat,
    describeEventRepeat,
    isEventRepeat,
    isRepeatEvery,
} from './event-repeat';

export type EventProposalStatus = 'pending' | 'added' | 'cancelled';
export type EventAction = 'create' | 'update' | 'delete';

/** Як подія виглядала до зміни (для картки «було → стане»). */
export type EventSnapshot = {
    title: string;
    startMs: number;
    endMs: number;
    allDay: boolean;
    location?: string;
};

/** Календар телефона, вибраний на картці; label — його назва для показу. */
export type ProposalCalendar = { id: string; label: string };

/**
 * Зміна календаря, яку пропонує Fill: нова подія, зміна чи видалення.
 * Виконується лише після підтвердження користувачем.
 */
export type EventProposal = {
    /** Відсутнє поле означає 'create' (так зберігалися картки до появи змін). */
    action?: EventAction;
    /** Подія в календарі, яку змінюємо чи видаляємо. */
    eventId?: string;
    /** Для повторюваної події: який саме раз змінюємо. */
    instanceStartMs?: number;
    recurring?: boolean;
    /** Стан до зміни (лише для 'update'). */
    before?: EventSnapshot;
    title: string;
    startMs: number;
    endMs: number;
    allDay: boolean;
    location?: string;
    notes?: string;
    /** Як повторюватиметься нова подія. */
    repeat?: EventRepeat;
    /**
     * Куди додати нову подію: календар телефона або null — Fill. Без поля — туди, куди додавали востаннє.
     * Це вибір людини на картці: ШІ назв календарів не бачить.
     */
    calendar?: ProposalCalendar | null;
    /** 'added' означає «виконано»: додано, змінено чи видалено залежно від action. */
    status: EventProposalStatus;
};

export function proposalAction(proposal: EventProposal): EventAction {
    return proposal.action ?? 'create';
}

const START_DESCRIPTION =
    'Початок за місцевим часом користувача: YYYY-MM-DDTHH:mm, наприклад 2026-12-20T15:00. Для події на весь день: лише дата YYYY-MM-DD.';

export const PROPOSE_EVENT_TOOL: ToolDefinition = {
    name: 'propose_calendar_event',
    description:
        'Пропонує користувачу додати подію в його календар. У чаті з’явиться картка з кнопками «Додати» і «Скасувати»; подію буде створено лише після того, як користувач натисне «Додати». Викликай, коли користувач просить додати, запланувати чи нагадати про щось у конкретний день. Якщо дата чи час незрозумілі, спершу уточни їх.',
    parameters: {
        type: 'object',
        properties: {
            title: {
                type: 'string',
                description: 'Коротка назва події, наприклад «Стоматолог» або «Зустріч з Олею».',
            },
            start: { type: 'string', description: START_DESCRIPTION },
            end: {
                type: 'string',
                description:
                    'Кінець у тому ж форматі. Необов’язково: якщо не вказати, подія триватиме 1 годину (або весь день).',
            },
            location: { type: 'string', description: 'Місце, якщо відоме.' },
            notes: { type: 'string', description: 'Нотатка до події, якщо є що додати.' },
            repeat: {
                type: 'string',
                enum: REPEAT_OPTIONS.map((option) => option.value),
                description:
                    'Повтор, лише якщо користувач про нього просить: daily — щодня, weekdays — по буднях, weekly — щотижня в той самий день, biweekly — раз на два тижні, monthly — щомісяця того самого числа, yearly — щороку. Початок (start) — перший раз.',
            },
            repeat_until: {
                type: 'string',
                description: 'Останній день повтору, YYYY-MM-DD. Не вказуй, якщо подія повторюється без кінця.',
            },
        },
        required: ['title', 'start'],
    },
};

export const PROPOSE_EVENT_UPDATE_TOOL: ToolDefinition = {
    name: 'propose_event_update',
    description:
        'Пропонує змінити наявну подію з календаря: перенести, перейменувати, змінити місце чи нотатку. Користувач побачить картку «було → стане» і сам натисне «Змінити». Вказуй лише поля, які змінюються. Для повторюваної події змінюється лише цей один раз; сам повтор тут змінити не можна.',
    parameters: {
        type: 'object',
        properties: {
            event_ref: {
                type: 'string',
                description: 'Позначення події зі списку календаря, наприклад e3.',
            },
            title: { type: 'string', description: 'Нова назва.' },
            start: {
                type: 'string',
                description: `Новий ${START_DESCRIPTION.charAt(0).toLowerCase()}${START_DESCRIPTION.slice(1)} Якщо змінити лише початок, тривалість збережеться.`,
            },
            end: { type: 'string', description: 'Новий кінець у тому ж форматі.' },
            location: { type: 'string', description: 'Нове місце.' },
            notes: { type: 'string', description: 'Нова нотатка.' },
        },
        required: ['event_ref'],
    },
};

export const PROPOSE_EVENT_DELETE_TOOL: ToolDefinition = {
    name: 'propose_event_delete',
    description:
        'Пропонує видалити подію з календаря. Користувач побачить картку і сам натисне «Видалити». Викликай лише тоді, коли користувач прямо просить прибрати чи скасувати подію. Для повторюваної події видаляється лише цей один раз.',
    parameters: {
        type: 'object',
        properties: {
            event_ref: {
                type: 'string',
                description: 'Позначення події зі списку календаря, наприклад e3.',
            },
        },
        required: ['event_ref'],
    },
};

const HOUR_MS = 60 * 60 * 1000;
const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?)?$/;

/** Розбирає дату за місцевим часом. Повертає null, якщо формат неправильний або такої дати немає. */
function parseLocal(value: unknown): { date: Date; hasTime: boolean } | null {
    if (typeof value !== 'string') return null;
    const match = LOCAL_DATE_TIME.exec(value.trim());
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hasTime = match[4] !== undefined;
    const hour = hasTime ? Number(match[4]) : 0;
    const minute = hasTime ? Number(match[5]) : 0;
    if (hour > 23 || minute > 59) return null;

    const date = new Date(year, month - 1, day, hour, minute);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        return null;
    }
    return { date, hasTime };
}

function optionalText(value: unknown, maxLength: number): string | undefined {
    if (typeof value !== 'string') return undefined;
    const text = value.trim().slice(0, maxLength);
    return text || undefined;
}

/** Повтор від моделі: undefined — його немає, null — незрозумілий. */
function parseRepeat(input: Record<string, unknown>, startMs: number): EventRepeat | null | undefined {
    if (input.repeat === undefined || input.repeat === null || input.repeat === '') return undefined;
    if (!isRepeatEvery(input.repeat)) return null;
    if (!input.repeat_until) return { every: input.repeat, until: null };
    const until = parseLocal(input.repeat_until)?.date;
    if (!until || until.setHours(0, 0, 0, 0) < new Date(startMs).setHours(0, 0, 0, 0)) return null;
    return { every: input.repeat, until: localDateKey(until) };
}

/** Перетворює параметри від моделі на пропозицію нової події. null, якщо дані непридатні. */
export function parseEventProposal(input: Record<string, unknown>): EventProposal | null {
    const title = optionalText(input.title, 200);
    const start = parseLocal(input.start);
    if (!title || !start) return null;

    const end = parseLocal(input.end);
    const allDay = !start.hasTime;
    const startMs = start.date.getTime();

    let endMs: number;
    if (allDay) {
        endMs = end && !end.hasTime && end.date.getTime() >= startMs ? end.date.getTime() : startMs;
    } else {
        endMs = end && end.hasTime && end.date.getTime() > startMs ? end.date.getTime() : startMs + HOUR_MS;
    }

    const repeat = parseRepeat(input, startMs);
    if (repeat === null) return null;

    return {
        action: 'create',
        title,
        ...alignToRepeat({ startMs, endMs, allDay, repeat }),
        location: optionalText(input.location, 300),
        notes: optionalText(input.notes, 1000),
        status: 'pending',
    };
}

/** Пропозиція змінити подію. Повертає текст помилки, якщо зміна неможлива. */
export function parseEventUpdate(
    input: Record<string, unknown>,
    event: CalendarEventRef,
): EventProposal | string {
    let startMs = event.startMs;
    let endMs = event.endMs;
    let allDay = event.allDay;

    if (input.start !== undefined) {
        const start = parseLocal(input.start);
        if (!start) return 'Не зрозумів новий час події.';
        startMs = start.date.getTime();
        allDay = !start.hasTime;
        // Якщо кінець не вказано, зберігаємо тривалість (для події на весь день — той самий день).
        endMs = allDay ? startMs : startMs + Math.max(event.endMs - event.startMs, HOUR_MS / 4);
    }
    if (input.end !== undefined) {
        const end = parseLocal(input.end);
        if (!end) return 'Не зрозумів новий кінець події.';
        endMs = end.date.getTime();
    }
    if (allDay ? endMs < startMs : endMs <= startMs) {
        return 'Кінець події має бути пізніше за початок.';
    }

    const title = optionalText(input.title, 200) ?? event.title;
    const location = input.location !== undefined ? optionalText(input.location, 300) : event.location;
    const notes = input.notes !== undefined ? optionalText(input.notes, 1000) : event.notes;

    const unchanged =
        title === event.title &&
        startMs === event.startMs &&
        endMs === event.endMs &&
        allDay === event.allDay &&
        location === event.location &&
        notes === event.notes;
    if (unchanged) return 'Нічого не змінюється.';

    return {
        action: 'update',
        eventId: event.eventId,
        instanceStartMs: event.startMs,
        recurring: event.recurring,
        before: {
            title: event.title,
            startMs: event.startMs,
            endMs: event.endMs,
            allDay: event.allDay,
            location: event.location,
        },
        title,
        startMs,
        endMs,
        allDay,
        location,
        notes,
        status: 'pending',
    };
}

/** Пропозиція видалити подію. */
export function eventDeleteProposal(event: CalendarEventRef): EventProposal {
    return {
        action: 'delete',
        eventId: event.eventId,
        instanceStartMs: event.startMs,
        recurring: event.recurring,
        title: event.title,
        startMs: event.startMs,
        endMs: event.endMs,
        allDay: event.allDay,
        location: event.location,
        status: 'pending',
    };
}

function isProposalCalendar(value: unknown): value is ProposalCalendar {
    if (typeof value !== 'object' || value === null) return false;
    const { id, label } = value as Record<string, unknown>;
    return typeof id === 'string' && typeof label === 'string';
}

/** Перевірка пропозиції, прочитаної зі сховища. */
export function isEventProposal(value: unknown): value is EventProposal {
    if (typeof value !== 'object' || value === null) return false;
    const p = value as Record<string, unknown>;
    const action = p.action;
    const validAction =
        action === undefined || action === 'create' || action === 'update' || action === 'delete';
    const needsEvent = action === 'update' || action === 'delete';
    return (
        validAction &&
        (!needsEvent || typeof p.eventId === 'string') &&
        typeof p.title === 'string' &&
        typeof p.startMs === 'number' &&
        typeof p.endMs === 'number' &&
        typeof p.allDay === 'boolean' &&
        (p.repeat === undefined || isEventRepeat(p.repeat)) &&
        (p.calendar === undefined || p.calendar === null || isProposalCalendar(p.calendar)) &&
        (p.status === 'pending' || p.status === 'added' || p.status === 'cancelled')
    );
}

function formatDay(date: Date): string {
    return date.toLocaleDateString('uk-UA', { weekday: 'short', day: 'numeric', month: 'long' });
}

function formatTime(date: Date): string {
    return date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
}

function isSameDay(a: Date, b: Date): boolean {
    return a.toDateString() === b.toDateString();
}

/** Коли відбувається подія, для показу людині. */
export function formatEventWhen(event: Pick<EventSnapshot, 'startMs' | 'endMs' | 'allDay'>): string {
    const start = new Date(event.startMs);
    const end = new Date(event.endMs);

    if (event.allDay) {
        return isSameDay(start, end)
            ? `${formatDay(start)} · весь день`
            : `${formatDay(start)} – ${formatDay(end)} · весь день`;
    }
    return isSameDay(start, end)
        ? `${formatDay(start)}, ${formatTime(start)}–${formatTime(end)}`
        : `${formatDay(start)}, ${formatTime(start)} – ${formatDay(end)}, ${formatTime(end)}`;
}

const DONE_FOR_MODEL: Record<EventAction, string> = {
    create: 'користувач підтвердив, подію додано в календар',
    update: 'користувач підтвердив, подію змінено',
    delete: 'користувач підтвердив, подію видалено з календаря',
};

const KIND_FOR_MODEL: Record<EventAction, string> = {
    create: 'Картка нової події',
    update: 'Картка зміни події',
    delete: 'Картка видалення події',
};

/** Опис картки для історії, яку бачить модель. */
export function describeProposalForModel(proposal: EventProposal): string {
    const action = proposalAction(proposal);
    const status =
        proposal.status === 'added'
            ? DONE_FOR_MODEL[action]
            : proposal.status === 'cancelled'
                ? 'користувач скасував, календар не змінено'
                : 'чекає на рішення користувача';
    const place = proposal.location ? `, місце: ${proposal.location}` : '';
    const before = proposal.before
        ? ` (було: «${proposal.before.title}», ${formatEventWhen(proposal.before)})`
        : '';
    const repeat = proposal.repeat ? `, повтор: ${describeEventRepeat(proposal.repeat, proposal.startMs)}` : '';
    return `[${KIND_FOR_MODEL[action]} «${proposal.title}», ${formatEventWhen(proposal)}${repeat}${place}${before}. Статус: ${status}.]`;
}