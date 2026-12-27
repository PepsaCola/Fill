import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from '@/features/db/database';
import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import {
    type EventRepeat,
    type Occurrence,
    type Series,
    alignToRepeat,
    carrySkipped,
    isRepeatEvery,
    occurrences,
} from './event-repeat';
import type { AgendaEvent } from './month-agenda';

export const MAX_EVENT_TITLE = 200;
export const MAX_EVENT_LOCATION = 300;
export const MAX_EVENT_NOTES = 1000;

/** Коли нагадати за замовчуванням: за 15 хвилин. Про події на весь день без прохання не нагадуємо. */
export const DEFAULT_REMIND_MINUTES = 15;

/** Що записати в подію. */
export type EventDraft = {
    title: string;
    /** Початок; для події на весь день — північ першого дня за місцевим часом. */
    startMs: number;
    /** Кінець; для події на весь день — північ останнього дня (він теж входить у подію). */
    endMs: number;
    allDay: boolean;
    location?: string;
    notes?: string;
    /** За скільки хвилин до початку нагадати; від'ємне — вже після півночі дня події. null — не нагадувати. */
    remindMinutes: number | null;
    /** null — подія одна; 'custom' — складний повтор із календаря телефона, якого у Fill немає. */
    repeat: EventRepeat | 'custom' | null;
};

/**
 * Подія календаря Fill. Синхронізується між пристроями, як і задачі.
 * Для повторюваної — один її раз: startMs і endMs саме цього разу.
 */
export type FillEvent = EventDraft & {
    id: number;
    repeat: EventRepeat | null;
    /** Номер цього разу в серії; 0 — перший. */
    step: number;
};

/** Що змінити в повторюваній події: лише цей раз чи його й усі наступні. */
export type EventScope = 'this' | 'future';

type EventRow = {
    id: number;
    title: string;
    start_at: number | null;
    end_at: number | null;
    start_day: string | null;
    end_day: string | null;
    location: string | null;
    notes: string | null;
    remind_minutes: number | null;
    repeat: string | null;
    repeat_until: string | null;
    repeat_skipped: string | null;
};

function readSkipped(text: string | null): number[] {
    if (!text) return [];
    try {
        const steps: unknown = JSON.parse(text);
        return Array.isArray(steps) ? steps.filter((step): step is number => Number.isInteger(step)) : [];
    } catch {
        return [];
    }
}

function toSeries(row: EventRow): Series {
    const startMs = row.start_day !== null ? parseDayKey(row.start_day).getTime() : (row.start_at ?? 0);
    const endMs = row.end_day !== null ? parseDayKey(row.end_day).getTime() : (row.end_at ?? startMs);
    return {
        startMs,
        endMs: Math.max(startMs, endMs),
        allDay: row.start_day !== null,
        repeat: isRepeatEvery(row.repeat) ? { every: row.repeat, until: row.repeat_until } : null,
        skipped: readSkipped(row.repeat_skipped),
    };
}

function toEvent(row: EventRow, { repeat }: Series, { startMs, endMs, allDay, step }: Occurrence): FillEvent {
    return {
        id: row.id,
        title: row.title,
        startMs,
        endMs,
        allDay,
        location: row.location ?? undefined,
        notes: row.notes ?? undefined,
        remindMinutes: row.remind_minutes,
        repeat,
        step,
    };
}

/**
 * Значення колонок для запису. Подію на весь день тримаємо днями, а не миттю:
 * у пристрою з іншим часовим поясом вона лишиться на тому самому дні.
 */
function toColumns(event: EventDraft, skipped: number[]): (string | number | null)[] {
    const draft = alignToRepeat(event);
    const { repeat } = draft;
    if (repeat === 'custom') throw new Error('Такого повтору в календарі Fill немає.');
    const dayOf = (ms: number) => localDateKey(new Date(ms));
    return [
        draft.title.trim().slice(0, MAX_EVENT_TITLE),
        draft.allDay ? null : draft.startMs,
        draft.allDay ? null : draft.endMs,
        draft.allDay ? dayOf(draft.startMs) : null,
        draft.allDay ? dayOf(draft.endMs) : null,
        draft.location?.trim().slice(0, MAX_EVENT_LOCATION) || null,
        draft.notes?.trim().slice(0, MAX_EVENT_NOTES) || null,
        draft.remindMinutes,
        repeat?.every ?? null,
        repeat?.until ?? null,
        repeat && skipped.length > 0 ? JSON.stringify(skipped) : null,
    ];
}

async function insertRow(db: SQLiteDatabase, draft: EventDraft, skipped: number[] = []): Promise<number> {
    const { lastInsertRowId } = await db.runAsync(
        `INSERT INTO events (title, start_at, end_at, start_day, end_day, location, notes, remind_minutes,
                             repeat, repeat_until, repeat_skipped, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...toColumns(draft, skipped), Date.now()],
    );
    return lastInsertRowId;
}

async function writeRow(db: SQLiteDatabase, id: number, draft: EventDraft, skipped: number[] = []): Promise<void> {
    await db.runAsync(
        `UPDATE events
         SET title = ?, start_at = ?, end_at = ?, start_day = ?, end_day = ?, location = ?, notes = ?, remind_minutes = ?,
             repeat = ?, repeat_until = ?, repeat_skipped = ?
         WHERE id = ?`,
        [...toColumns(draft, skipped), id],
    );
}

async function readRow(db: SQLiteDatabase, id: number): Promise<EventRow | null> {
    return db.getFirstAsync<EventRow>('SELECT * FROM events WHERE id = ?', [id]);
}

/** Перший раз серії, який лишився; null — жодного. */
function firstOccurrence(series: Series): Occurrence | null {
    return occurrences(series, series.startMs).next().value ?? null;
}

/** Прибирає із серії один раз. */
async function skipStep(db: SQLiteDatabase, id: number, series: Series, step: number): Promise<void> {
    const skipped = [...new Set([...series.skipped, step])].sort((a, b) => a - b);
    if (firstOccurrence({ ...series, skipped })) {
        await db.runAsync('UPDATE events SET repeat_skipped = ? WHERE id = ?', [JSON.stringify(skipped), id]);
    } else {
        await db.runAsync('DELETE FROM events WHERE id = ?', [id]);
    }
}

/** Закінчує серію перед цим разом. */
async function endBefore(db: SQLiteDatabase, id: number, startMs: number): Promise<void> {
    const last = new Date(startMs);
    last.setDate(last.getDate() - 1);
    await db.runAsync('UPDATE events SET repeat_until = ? WHERE id = ?', [localDateKey(last), id]);
}

export async function addEvent(draft: EventDraft): Promise<number> {
    return insertRow(await getDatabase(), draft);
}

/** Змінює подію. false — її вже немає (наприклад, видалили на іншому пристрої). */
export async function updateEvent(event: FillEvent, change: EventDraft, scope: EventScope): Promise<boolean> {
    const draft = scope === 'future' ? alignToRepeat(change) : change;
    const db = await getDatabase();
    const row = await readRow(db, event.id);
    if (!row) return false;
    const series = toSeries(row);
    if (!series.repeat) {
        await writeRow(db, event.id, draft);
        return true;
    }
    if (scope === 'this') {
        // Змінений раз живе далі окремою подією.
        await db.withTransactionAsync(async () => {
            await skipStep(db, event.id, series, event.step);
            await insertRow(db, { ...draft, repeat: null });
        });
        return true;
    }
    // Прибрані рази лишаються прибраними, якщо частота та сама; номери рахуємо від нового початку.
    const every = draft.repeat && draft.repeat !== 'custom' ? draft.repeat.every : null;
    const skipped =
        every === series.repeat.every
            ? carrySkipped(series.skipped, every, event.step, event.startMs, draft.startMs)
            : [];
    if (firstOccurrence(series)?.step === event.step) {
        await writeRow(db, event.id, draft, skipped);
        return true;
    }
    await db.withTransactionAsync(async () => {
        await endBefore(db, event.id, event.startMs);
        await insertRow(db, draft, skipped);
    });
    return true;
}

/** Видаляє подію: повторювану — лише цей раз або його й усі наступні. false — її вже немає. */
export async function deleteEvent(event: Pick<FillEvent, 'id' | 'startMs' | 'step'>, scope: EventScope): Promise<boolean> {
    const db = await getDatabase();
    const row = await readRow(db, event.id);
    if (!row) return false;
    const series = toSeries(row);
    if (series.repeat && scope === 'this') await skipStep(db, event.id, series, event.step);
    else if (series.repeat && firstOccurrence(series)?.step !== event.step) await endBefore(db, event.id, event.startMs);
    else await db.runAsync('DELETE FROM events WHERE id = ?', [event.id]);
    return true;
}

/** Номери прибраних разів для копії серії, що починається з цього разу в момент startMs. */
export async function listSkippedAfter(event: FillEvent, startMs: number): Promise<number[]> {
    const row = await readRow(await getDatabase(), event.id);
    if (!row || !event.repeat) return [];
    return carrySkipped(toSeries(row).skipped, event.repeat.every, event.step, event.startMs, startMs);
}

/** Подія за номером; для повторюваної — раз із цим початком. null — такої вже немає. */
export async function getEvent(id: number, startMs?: number): Promise<FillEvent | null> {
    const row = await readRow(await getDatabase(), id);
    if (!row) return null;
    const series = toSeries(row);
    const found =
        series.repeat && startMs !== undefined
            ? occurrences(series, startMs).next().value
            : { ...series, step: 0 };
    if (!found || (series.repeat && startMs !== undefined && found.startMs !== startMs)) return null;
    return toEvent(row, series, found);
}

/** Події, які хоч частково припадають на проміжок [startMs, endMs), найраніші першими. */
export async function listEventsBetween(startMs: number, endMs: number): Promise<FillEvent[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<EventRow>(
        `SELECT * FROM events
         WHERE (start_at < ? AND (repeat IS NOT NULL OR end_at > ? OR start_at >= ?))
            OR (start_day <= ? AND (repeat IS NOT NULL OR end_day >= ?))`,
        [endMs, startMs, startMs, localDateKey(new Date(endMs - 1)), localDateKey(new Date(startMs))],
    );
    const events: FillEvent[] = [];
    for (const row of rows) {
        const series = toSeries(row);
        for (const occurrence of occurrences(series, startMs)) {
            if (occurrence.startMs >= endMs) break;
            events.push(toEvent(row, series, occurrence));
        }
    }
    return events.sort((a, b) => a.startMs - b.startMs || a.id - b.id);
}

/** Момент нагадування або null, якщо про подію не нагадуємо. */
export function eventReminderAt({ startMs, remindMinutes }: Pick<FillEvent, 'startMs' | 'remindMinutes'>): number | null {
    return remindMinutes === null ? null : startMs - remindMinutes * 60_000;
}

/** Події, про які ще треба нагадати після вказаного моменту; з повторюваної — не більше perEvent найближчих разів. */
export async function listEventsToRemind(nowMs: number, perEvent: number): Promise<FillEvent[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<EventRow>(
        `SELECT * FROM events
         WHERE remind_minutes IS NOT NULL
           AND (repeat IS NOT NULL OR start_at - remind_minutes * 60000 > ? OR start_day >= ?)`,
        [nowMs, localDateKey(new Date(nowMs))],
    );
    const events: FillEvent[] = [];
    for (const row of rows) {
        const series = toSeries(row);
        let count = 0;
        // Про подію на весь день нагадуємо вже після її початку, тож шукаємо трохи раніше.
        for (const occurrence of occurrences(series, nowMs + Math.min(0, row.remind_minutes ?? 0) * 60_000)) {
            const event = toEvent(row, series, occurrence);
            if ((eventReminderAt(event) ?? 0) <= nowMs) continue;
            events.push(event);
            count += 1;
            if (count >= perEvent) break;
        }
    }
    return events;
}

/** Подія Fill для списку дня й сітки місяця. */
export function toAgendaEvent(event: FillEvent): AgendaEvent {
    let endMs = event.endMs;
    if (event.allDay) {
        // Останній день теж входить у подію: тягнемо її до його останньої миті.
        const end = new Date(event.endMs);
        end.setDate(end.getDate() + 1);
        endMs = end.getTime() - 1;
    }
    return {
        id: `fill-${event.id}`,
        title: event.title,
        startMs: event.startMs,
        endMs,
        allDay: event.allDay,
        location: event.location,
        calendar: 'Fill',
        own: event,
    };
}
