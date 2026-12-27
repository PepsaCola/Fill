import { getDatabase } from '@/features/db/database';
import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import {
    type TaskRepeat,
    dateKeyOf,
    isTaskRepeat,
    nextOccurrence,
    startOfDay,
    startOfTomorrow,
} from './task-repeat';

export type Task = {
    id: number;
    title: string;
    notes: string | null;
    /** День, на який заплановано задачу (YYYY-MM-DD), або null. */
    dueDate: string | null;
    /** Коли нагадати (мс); для повторюваної задачі — найближчий раз. */
    remindAt: number | null;
    repeat: TaskRepeat | null;
    /** Ціль, у яку зараховується виконання задачі, або null. */
    goalId: number | null;
    /** Скільки зарахувати в ціль: хвилин або разів. */
    goalAmount: number | null;
    createdAt: number;
    completedAt: number | null;
};

/** Прив'язка задачі до цілі: яка ціль і скільки зарахувати. */
export type TaskGoalLink = {
    goalId: number;
    amount: number;
};

type TaskRow = {
    id: number;
    title: string;
    notes: string | null;
    due_date: string | null;
    remind_at: number | null;
    repeat: string | null;
    goal_id: number | null;
    goal_amount: number | null;
    created_at: number;
    completed_at: number | null;
};

function toTask(row: TaskRow): Task {
    return {
        id: row.id,
        title: row.title,
        notes: row.notes,
        dueDate: row.due_date,
        remindAt: row.remind_at,
        repeat: isTaskRepeat(row.repeat) ? row.repeat : null,
        goalId: row.goal_id ?? null,
        goalAmount: row.goal_amount ?? null,
        createdAt: row.created_at,
        completedAt: row.completed_at,
    };
}

export async function addTask(input: {
    title: string;
    dueDate?: string | null;
    notes?: string | null;
    remindAt?: number | null;
    repeat?: TaskRepeat | null;
    goal?: TaskGoalLink | null;
}): Promise<Task> {
    const db = await getDatabase();
    const createdAt = Date.now();
    const remindAt = input.remindAt ?? null;
    const repeat = remindAt !== null ? (input.repeat ?? null) : null;
    // Якщо є нагадування, задача припадає на день нагадування.
    const dueDate = remindAt !== null ? dateKeyOf(remindAt) : (input.dueDate ?? null);
    const goalId = input.goal?.goalId ?? null;
    const goalAmount = input.goal ? Math.max(1, Math.round(input.goal.amount)) : null;
    const result = await db.runAsync(
        `INSERT INTO tasks (title, notes, due_date, remind_at, repeat, goal_id, goal_amount, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [input.title, input.notes ?? null, dueDate, remindAt, repeat, goalId, goalAmount, createdAt],
    );
    return {
        id: result.lastInsertRowId,
        title: input.title,
        notes: input.notes ?? null,
        dueDate,
        remindAt,
        repeat,
        goalId,
        goalAmount,
        createdAt,
        completedAt: null,
    };
}

export async function getTask(id: number): Promise<Task | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id = ?', [id]);
    return row ? toTask(row) : null;
}

/** Невиконані задачі: спершу з датою (найближчі першими), потім без дати. */
export async function listOpenTasks(limit = 100): Promise<Task[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<TaskRow>(
        `SELECT * FROM tasks
         WHERE completed_at IS NULL
         ORDER BY due_date IS NULL, due_date, remind_at IS NULL, remind_at, created_at
             LIMIT ?`,
        [limit],
    );
    return rows.map(toTask);
}

/** Невиконані задачі з нагадуванням. */
export async function listTasksWithReminders(): Promise<Task[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<TaskRow>(
        'SELECT * FROM tasks WHERE completed_at IS NULL AND remind_at IS NOT NULL ORDER BY remind_at',
    );
    return rows.map(toTask);
}

/** Задачі, виконані після вказаного моменту, нові першими. */
export async function listCompletedSince(since: number, limit = 20): Promise<Task[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<TaskRow>(
        `SELECT * FROM tasks
         WHERE completed_at IS NOT NULL AND completed_at >= ?
         ORDER BY completed_at DESC
             LIMIT ?`,
        [since, limit],
    );
    return rows.map(toTask);
}

/**
 * Задачі для календаря між двома днями (включно): заплановані на ці дні,
 * виконані без дати, а також повторювані, чиї наступні рази можуть сюди потрапити.
 */
export async function listTasksBetween(first: string, last: string): Promise<Task[]> {
    const db = await getDatabase();
    const startMs = parseDayKey(first).getTime();
    const endMs = startOfTomorrow(parseDayKey(last));
    const rows = await db.getAllAsync<TaskRow>(
        `SELECT * FROM tasks
         WHERE due_date BETWEEN ? AND ?
            OR (completed_at IS NULL AND repeat IS NOT NULL AND remind_at < ?)
            OR (due_date IS NULL AND completed_at >= ? AND completed_at < ?)
         ORDER BY created_at, id`,
        [first, last, endMs, startMs, endMs],
    );
    return rows.map(toTask);
}

async function moveToOccurrence(id: number, remindAt: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE tasks SET remind_at = ?, due_date = ? WHERE id = ?', [
        remindAt,
        dateKeyOf(remindAt),
        id,
    ]);
}

export type CompleteResult =
    | { kind: 'done' }
    /** Повторювана задача переходить на наступний раз. */
    | { kind: 'next'; remindAt: number }
    | { kind: 'already' };

/** Записує виконання задачі в її ціль (якщо ціль є і не в архіві). */
async function logTaskToGoal(task: Task, now: Date): Promise<void> {
    if (task.goalId === null) return;
    const db = await getDatabase();
    await db.runAsync(
        `INSERT INTO goal_logs (goal_id, amount, day, logged_at, task_id)
         SELECT id, ?, ?, ?, ? FROM goals WHERE id = ? AND archived_at IS NULL`,
        [Math.max(1, task.goalAmount ?? 1), localDateKey(now), now.getTime(), task.id, task.goalId],
    );
}

/**
 * Позначає задачу виконаною і зараховує її в ціль.
 * Повторювана задача замість цього переходить на наступний раз (і теж зараховується).
 */
export async function completeTask(id: number, now: Date = new Date()): Promise<CompleteResult> {
    const task = await getTask(id);
    if (!task || task.completedAt !== null) return { kind: 'already' };

    if (task.repeat && task.remindAt !== null) {
        const next = nextOccurrence(
            task.remindAt,
            task.repeat,
            Math.max(startOfTomorrow(now), task.remindAt + 1),
        );
        await moveToOccurrence(id, next);
        // Повторювана задача не закривається, тому виконання рахуємо окремо — для досягнень.
        const db = await getDatabase();
        await db.runAsync('UPDATE tasks SET done_count = done_count + 1 WHERE id = ?', [id]);
        await logTaskToGoal(task, now);
        return { kind: 'next', remindAt: next };
    }

    const db = await getDatabase();
    const result = await db.runAsync(
        'UPDATE tasks SET completed_at = ? WHERE id = ? AND completed_at IS NULL',
        [now.getTime(), id],
    );
    if (result.changes === 0) return { kind: 'already' };
    await logTaskToGoal(task, now);
    return { kind: 'done' };
}

/** Повертає виконану задачу назад у список і прибирає її запис із цілі. */
export async function reopenTask(id: number): Promise<boolean> {
    const db = await getDatabase();
    const result = await db.runAsync(
        'UPDATE tasks SET completed_at = NULL WHERE id = ? AND completed_at IS NOT NULL',
        [id],
    );
    if (result.changes === 0) return false;
    await db.runAsync(
        `DELETE FROM goal_logs
         WHERE id = (SELECT id FROM goal_logs WHERE task_id = ? ORDER BY logged_at DESC, id DESC LIMIT 1)`,
        [id],
    );
    return true;
}

/** Прив'язує задачу до цілі або відв'язує (null). Уже зараховане лишається в цілі. */
export async function setTaskGoal(id: number, goal: TaskGoalLink | null): Promise<boolean> {
    const db = await getDatabase();
    const result = await db.runAsync('UPDATE tasks SET goal_id = ?, goal_amount = ? WHERE id = ?', [
        goal?.goalId ?? null,
        goal ? Math.max(1, Math.round(goal.amount)) : null,
        id,
    ]);
    return result.changes > 0;
}

/** Ставить, змінює або прибирає (remindAt = null) нагадування. */
export async function setTaskReminder(
    id: number,
    remindAt: number | null,
    repeat: TaskRepeat | null,
): Promise<boolean> {
    const db = await getDatabase();
    const result =
        remindAt === null
            ? await db.runAsync('UPDATE tasks SET remind_at = NULL, repeat = NULL WHERE id = ?', [id])
            : await db.runAsync(
                'UPDATE tasks SET remind_at = ?, repeat = ?, due_date = ? WHERE id = ?',
                [remindAt, repeat, dateKeyOf(remindAt), id],
            );
    return result.changes > 0;
}

/**
 * Переносить задачу на інший день і ставить або прибирає нагадування.
 * Повтор лишається, поки є нагадування; без нагадування повтор вимикається.
 */
export async function rescheduleTask(id: number, dueDate: string | null, remindAt: number | null): Promise<boolean> {
    const db = await getDatabase();
    const result =
        remindAt === null
            ? await db.runAsync('UPDATE tasks SET due_date = ?, remind_at = NULL, repeat = NULL WHERE id = ?', [
                dueDate,
                id,
            ])
            : await db.runAsync('UPDATE tasks SET due_date = ?, remind_at = ? WHERE id = ?', [
                dateKeyOf(remindAt),
                remindAt,
                id,
            ]);
    return result.changes > 0;
}

/**
 * Повторювані задачі, чий день минув, переносимо на найближчий раз від сьогодні.
 * Сьогоднішній раз лишається в списку, доки його не виконають або не закінчиться день.
 */
export async function rollRepeatingTasks(now: Date = new Date()): Promise<void> {
    const today = startOfDay(now);
    for (const task of await listTasksWithReminders()) {
        if (!task.repeat || task.remindAt === null || task.remindAt >= today) continue;
        await moveToOccurrence(task.id, nextOccurrence(task.remindAt, task.repeat, today));
    }
}

export async function deleteTask(id: number): Promise<boolean> {
    const db = await getDatabase();
    const result = await db.runAsync('DELETE FROM tasks WHERE id = ?', [id]);
    return result.changes > 0;
}