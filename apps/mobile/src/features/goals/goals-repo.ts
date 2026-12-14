import { getDatabase } from '@/features/db/database';
import { localDateKey } from '@/features/proactive/morning-settings';

import {
    type GoalPeriod,
    type GoalUnit,
    type Streak,
    computeStreak,
    isGoalPeriod,
    isGoalUnit,
    periodStartKey,
} from './goal-progress';
import type { DailyTotal } from './goal-report';

export type Goal = {
    id: number;
    title: string;
    emoji: string;
    /** Хвилини або рази. */
    unit: GoalUnit;
    /** Скільки треба за період: хвилин або разів. */
    target: number;
    period: GoalPeriod;
    createdAt: number;
};

/** Ціль разом зі зробленим за поточний період (сьогодні або цей тиждень). */
export type GoalWithProgress = Goal & {
    done: number;
};

type GoalRow = {
    id: number;
    title: string;
    emoji: string;
    unit: string;
    target: number;
    period: string;
    created_at: number;
    done: number | null;
};

function toGoal(row: GoalRow): GoalWithProgress {
    return {
        id: row.id,
        title: row.title,
        emoji: row.emoji,
        unit: isGoalUnit(row.unit) ? row.unit : 'minutes',
        target: row.target,
        period: isGoalPeriod(row.period) ? row.period : 'week',
        createdAt: row.created_at,
        done: row.done ?? 0,
    };
}

/** Активні цілі з прогресом на поточний день або тиждень. */
export async function listGoals(now = new Date()): Promise<GoalWithProgress[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<GoalRow>(
        `SELECT g.*,
                (SELECT SUM(l.amount) FROM goal_logs l
                 WHERE l.goal_id = g.id
                   AND l.day >= CASE g.period WHEN 'day' THEN ? WHEN 'month' THEN ? ELSE ? END) AS done
         FROM goals g
         WHERE g.archived_at IS NULL
         ORDER BY g.created_at`,
        periodStartKey('day', now),
        periodStartKey('month', now),
        periodStartKey('week', now),
    );
    return rows.map(toGoal);
}

export async function getGoal(id: number, now = new Date()): Promise<GoalWithProgress | null> {
    const goals = await listGoals(now);
    return goals.find((goal) => goal.id === id) ?? null;
}

export async function addGoal(input: {
    title: string;
    emoji: string;
    unit: GoalUnit;
    target: number;
    period: GoalPeriod;
}): Promise<Goal> {
    const db = await getDatabase();
    const createdAt = Date.now();
    const target = Math.max(1, Math.round(input.target));
    const result = await db.runAsync(
        'INSERT INTO goals (title, emoji, unit, target, period, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        input.title.trim(),
        input.emoji,
        input.unit,
        target,
        input.period,
        createdAt,
    );
    return {
        id: result.lastInsertRowId,
        title: input.title.trim(),
        emoji: input.emoji,
        unit: input.unit,
        target,
        period: input.period,
        createdAt,
    };
}

/** Змінює назву, значок, мету або період цілі. Що рахуємо (хвилини чи рази), не змінюється: інакше старі записи втратять сенс. */
export async function updateGoal(
    id: number,
    patch: { title?: string; emoji?: string; target?: number; period?: GoalPeriod },
): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
        `UPDATE goals
         SET title = COALESCE(?, title),
             emoji = COALESCE(?, emoji),
             target = COALESCE(?, target),
             period = COALESCE(?, period)
         WHERE id = ?`,
        patch.title?.trim() || null,
        patch.emoji || null,
        patch.target !== undefined ? Math.max(1, Math.round(patch.target)) : null,
        patch.period ?? null,
        id,
    );
}

/** Записує зроблене: хвилини або кількість разів. */
export async function logGoal(goalId: number, amount: number, at = new Date()): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
        'INSERT INTO goal_logs (goal_id, amount, day, logged_at) VALUES (?, ?, ?, ?)',
        goalId,
        Math.max(1, Math.round(amount)),
        localDateKey(at),
        at.getTime(),
    );
}

/** Скасовує останній запис цілі (якщо натиснули випадково). Повертає false, якщо записів немає. */
export async function undoLastLog(goalId: number): Promise<boolean> {
    const db = await getDatabase();
    const result = await db.runAsync(
        `DELETE FROM goal_logs
         WHERE id = (SELECT id FROM goal_logs WHERE goal_id = ? ORDER BY logged_at DESC, id DESC LIMIT 1)`,
        goalId,
    );
    return result.changes > 0;
}

/** Видаляє ціль разом з усіма її записами. */
export async function deleteGoal(goalId: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM goals WHERE id = ?', goalId);
}

/** Серія днів, коли було зроблено хоч щось для будь-якої цілі. */
export async function getStreak(now = new Date()): Promise<Streak> {
    const db = await getDatabase();
    // Більше ніж рік поспіль не перевіряємо: цього досить для показу.
    const rows = await db.getAllAsync<{ day: string }>(
        'SELECT DISTINCT day FROM goal_logs ORDER BY day DESC LIMIT 400',
    );
    return computeStreak(
        rows.map((row) => row.day),
        now,
    );
}

/** Записане для кожної цілі по днях у межах [from, to], YYYY-MM-DD. */
export async function getDailyTotals(from: string, to: string): Promise<DailyTotal[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ goal_id: number; day: string; total: number }>(
        `SELECT goal_id, day, SUM(amount) AS total
         FROM goal_logs
         WHERE day BETWEEN ? AND ?
         GROUP BY goal_id, day`,
        from,
        to,
    );
    return rows.map((row) => ({ goalId: row.goal_id, day: row.day, total: row.total }));
}

/** Один запис цілі: скільки й коли. */
export type GoalLog = {
    id: number;
    goalId: number;
    title: string;
    emoji: string;
    unit: GoalUnit;
    amount: number;
    day: string;
    loggedAt: number;
};

/** Усі записи за день, від найновішого. */
export async function listLogsForDay(day: string): Promise<GoalLog[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
        id: number;
        goal_id: number;
        title: string;
        emoji: string;
        unit: string;
        amount: number;
        day: string;
        logged_at: number;
    }>(
        `SELECT l.id, l.goal_id, g.title, g.emoji, g.unit, l.amount, l.day, l.logged_at
           FROM goal_logs l
           JOIN goals g ON g.id = l.goal_id
          WHERE l.day = ?
          ORDER BY l.logged_at DESC, l.id DESC`,
        day,
    );
    return rows.map((row) => ({
        id: row.id,
        goalId: row.goal_id,
        title: row.title,
        emoji: row.emoji,
        unit: isGoalUnit(row.unit) ? row.unit : 'minutes',
        amount: row.amount,
        day: row.day,
        loggedAt: row.logged_at,
    }));
}

/** Видаляє один запис. */
export async function deleteLog(logId: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM goal_logs WHERE id = ?', logId);
}

/** Переносить запис на інший день (YYYY-MM-DD). У майбутнє переносити не можна. */
export async function moveLog(logId: number, day: string, now = new Date()): Promise<void> {
    if (day > localDateKey(now)) throw new Error('future day');
    const db = await getDatabase();
    await db.runAsync('UPDATE goal_logs SET day = ? WHERE id = ?', day, logId);
}