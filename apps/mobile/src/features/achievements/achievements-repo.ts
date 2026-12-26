import { getDatabase } from '@/features/db/database';
import { isGoalPeriod, periodStartKey, shiftDayKey } from '@/features/goals/goal-progress';
import { reportRange } from '@/features/goals/goal-report';
import { budgetProgress } from '@/features/money/money-budget';
import { listCategories, listEntries } from '@/features/money/money-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import {
    type AchievementState,
    type AchievementStats,
    type EarnedStep,
    type LevelState,
    achievementStates,
    earnedPoints,
    levelFor,
    reachedSteps,
} from './achievements';

// Скільки днів із витратами має бути в місяці, щоб зарахувати «місяць у межах лімітів»:
// інакше нагороду дав би й майже порожній місяць.
const MIN_BUDGET_DAYS = 7;

export type AchievementsSnapshot = {
    states: AchievementState[];
    level: LevelState;
    /** Здобуті, але ще не показані користувачу. */
    unseen: EarnedStep[];
};

type EarnedRow = {
    key: string;
    step: number;
    earned_at: number;
    seen_at: number | null;
};

async function countOf(sql: string, ...params: (string | number)[]): Promise<number> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ n: number | null }>(sql, ...params);
    return row?.n ?? 0;
}

/** Найдовша серія днів без пропусків. Дні мають бути різні й від найдавнішого. */
function longestRun(days: string[]): number {
    let best = 0;
    let run = 0;
    let expected = '';
    for (const day of days) {
        run = day === expected ? run + 1 : 1;
        best = Math.max(best, run);
        expected = shiftDayKey(day, 1);
    }
    return best;
}

/** Скільки разів цілі виконано за їхній період. Рахуємо за нинішньою нормою цілі. */
async function countGoalHits(today: string): Promise<number> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ goal_id: number; day: string; total: number; target: number; period: string }>(
        `SELECT l.goal_id, l.day, SUM(l.amount) AS total, g.target, g.period
         FROM goal_logs l JOIN goals g ON g.id = l.goal_id
         WHERE l.day <= ?
         GROUP BY l.goal_id, l.day`,
        today,
    );
    const periods = new Map<string, { total: number; target: number }>();
    for (const row of rows) {
        const period = isGoalPeriod(row.period) ? row.period : 'week';
        const key = `${row.goal_id}:${periodStartKey(period, parseDayKey(row.day))}`;
        periods.set(key, { total: (periods.get(key)?.total ?? 0) + row.total, target: row.target });
    }
    return [...periods.values()].filter((item) => item.total >= item.target).length;
}

/** Чи пройшов минулий місяць у межах лімітів. Давніші не перевіряємо: якими тоді були ліміти, невідомо. */
async function keptLastMonthBudget(now: Date): Promise<boolean> {
    const month = reportRange('month', -1, now);
    const [categories, entries] = await Promise.all([listCategories('expense'), listEntries(month.start, month.end)]);
    const days = new Set(entries.filter((entry) => entry.kind === 'expense').map((entry) => entry.day));
    if (days.size < MIN_BUDGET_DAYS) return false;
    const budgets = budgetProgress(categories, entries);
    return budgets.length > 0 && budgets.every((budget) => budget.state !== 'over');
}

/** Рахує показники для нагород з усіх даних застосунку. */
export async function loadAchievementStats(now: Date = new Date()): Promise<AchievementStats> {
    const db = await getDatabase();
    const today = localDateKey(now);
    const [goalDays, moneyDays, goals, minutes, goalHits, tasksDone, budgetKept, savingsDeposits, savingsReached] =
        await Promise.all([
            db.getAllAsync<{ day: string }>('SELECT DISTINCT day FROM goal_logs WHERE day <= ? ORDER BY day', today),
            // Записи з виписок і автозаписи підписок не рахуємо: їх додає застосунок, а не людина.
            db.getAllAsync<{ day: string }>(
                `SELECT DISTINCT day FROM money_entries
                 WHERE day <= ? AND import_key IS NULL AND subscription_id IS NULL
                 ORDER BY day`,
                today,
            ),
            countOf('SELECT COUNT(*) AS n FROM goals'),
            countOf(
                `SELECT SUM(l.amount) AS n FROM goal_logs l JOIN goals g ON g.id = l.goal_id WHERE g.unit = 'minutes'`,
            ),
            countGoalHits(today),
            countOf('SELECT SUM(done_count + (completed_at IS NOT NULL)) AS n FROM tasks'),
            keptLastMonthBudget(now),
            countOf('SELECT COUNT(*) AS n FROM savings_moves WHERE amount > 0'),
            // Зібране лишається зібраним, навіть якщо гроші потім забрали на покупку,
            // тому дивимося на найбільшу суму за весь час, а не на нинішню.
            countOf(
                `SELECT COUNT(*) AS n FROM savings_goals g
                 WHERE g.target <= (
                     SELECT MAX(running) FROM (
                         SELECT SUM(m.amount) OVER (ORDER BY m.created_at, m.id) AS running
                         FROM savings_moves m WHERE m.goal_id = g.id
                     )
                 )`,
            ),
        ]);

    return {
        longestStreak: longestRun(goalDays.map((row) => row.day)),
        activeDays: goalDays.length,
        goals,
        goalHours: Math.floor(minutes / 60),
        goalHits,
        tasksDone,
        moneyStreak: longestRun(moneyDays.map((row) => row.day)),
        budgetMonth: budgetKept ? 1 : 0,
        savingsDeposits,
        savingsReached,
    };
}

async function listEarned(): Promise<EarnedStep[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<EarnedRow>(
        'SELECT key, step, earned_at, seen_at FROM achievements ORDER BY earned_at, key, step',
    );
    return rows.map((row) => ({ key: row.key, step: row.step, earnedAt: row.earned_at, seenAt: row.seen_at }));
}

/**
 * Перевіряє показники, записує щойно здобуті нагороди й повертає повний стан.
 * Уже здобуте не забирає, навіть якщо показник зменшився.
 */
export async function syncAchievements(now: Date = new Date()): Promise<AchievementsSnapshot> {
    const stats = await loadAchievementStats(now);
    const db = await getDatabase();
    const known = new Set((await listEarned()).map((row) => `${row.key}:${row.step}`));
    for (const { key, step } of reachedSteps(stats)) {
        if (known.has(`${key}:${step}`)) continue;
        // OR IGNORE: дві перевірки одночасно не мають завадити одна одній.
        await db.runAsync(
            'INSERT OR IGNORE INTO achievements (key, step, earned_at) VALUES (?, ?, ?)',
            key,
            step,
            now.getTime(),
        );
    }
    const earned = await listEarned();
    const states = achievementStates(stats, earned);
    return {
        states,
        level: levelFor(earnedPoints(states)),
        unseen: earned.filter((row) => row.seenAt === null),
    };
}

/** Позначає нагороди показаними. */
export async function markAchievementsSeen(steps: Pick<EarnedStep, 'key' | 'step'>[]): Promise<void> {
    const db = await getDatabase();
    const now = Date.now();
    for (const { key, step } of steps) {
        await db.runAsync(
            'UPDATE achievements SET seen_at = ? WHERE key = ? AND step = ? AND seen_at IS NULL',
            now,
            key,
            step,
        );
    }
}