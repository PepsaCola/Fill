import { type BadgeKey, toBadge } from '@/features/badges/badges';
import { getDatabase } from '@/features/db/database';
import { localDateKey } from '@/features/proactive/morning-settings';

import { loadBaseCurrency } from './base-currency';
import { loadConverter } from './exchange-rates';

// Найдовша назва накопичення.
export const MAX_SAVINGS_TITLE = 40;
// Найбільша ціль і найбільший внесок: 100 мільйонів у валюті накопичення, у копійках.
export const MAX_SAVINGS_AMOUNT = 100_000_000 * 100;
// Найдовша примітка до внеску.
const MAX_NOTE = 80;

/** Значки на вибір для накопичень. */
export const SAVINGS_BADGES: BadgeKey[] = [
    'money', 'plane', 'home', 'car', 'laptop', 'phone', 'gift', 'heart', 'book', 'game', 'bank', 'growth',
];

export const DEFAULT_SAVINGS_BADGE: BadgeKey = 'money';

/** Накопичення: на що відкладає користувач. Суми — у копійках його валюти. */
export type SavingsGoal = {
    id: number;
    title: string;
    badge: BadgeKey;
    /** Скільки треба зібрати. */
    target: number;
    /** Валюта накопичення: та, що була основною, коли його створили. Далі не змінюється. */
    currency: string;
    /** До якого дня, YYYY-MM-DD; null — без строку. */
    deadline: string | null;
    createdAt: number;
    /** Коли зібрано всю суму; null — ще ні. */
    reachedAt: number | null;
    /** Коли прибрано зі списку; null — активне. */
    archivedAt: number | null;
};

/** Накопичення разом із тим, скільки вже відкладено (внески мінус зняття). */
export type SavingsGoalWithSaved = SavingsGoal & {
    saved: number;
};

/** Внесок (amount > 0) або зняття (amount < 0). */
export type SavingsMove = {
    id: number;
    goalId: number;
    amount: number;
    /** День, YYYY-MM-DD. */
    day: string;
    note: string | null;
    createdAt: number;
};

export type SavingsGoalDraft = {
    title: string;
    badge: BadgeKey;
    target: number;
    deadline: string | null;
};

type GoalRow = {
    id: number;
    title: string;
    badge: string;
    target: number;
    currency: string;
    deadline: string | null;
    created_at: number;
    reached_at: number | null;
    archived_at: number | null;
    saved: number | null;
};

type MoveRow = {
    id: number;
    goal_id: number;
    amount: number;
    day: string;
    note: string | null;
    created_at: number;
};

const GOAL_SELECT = `
    SELECT g.id, g.title, g.badge, g.target, g.currency, g.deadline, g.created_at, g.reached_at, g.archived_at,
           (SELECT SUM(m.amount) FROM savings_moves m WHERE m.goal_id = g.id) AS saved
    FROM savings_goals g`;

function rowToGoal(row: GoalRow): SavingsGoalWithSaved {
    return {
        id: row.id,
        title: row.title,
        badge: toBadge(row.badge, DEFAULT_SAVINGS_BADGE),
        target: row.target,
        currency: row.currency,
        deadline: row.deadline,
        createdAt: row.created_at,
        reachedAt: row.reached_at,
        archivedAt: row.archived_at,
        saved: row.saved ?? 0,
    };
}

function rowToMove(row: MoveRow): SavingsMove {
    return {
        id: row.id,
        goalId: row.goal_id,
        amount: row.amount,
        day: row.day,
        note: row.note,
        createdAt: row.created_at,
    };
}

function cleanTitle(title: string): string {
    return title.replace(/\s+/g, ' ').trim().slice(0, MAX_SAVINGS_TITLE);
}

function isDayKey(value: string | null): value is string {
    return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Чи підходить чернетка: назва є, ціль додатна й не завелика. */
function validDraft(draft: SavingsGoalDraft): boolean {
    return cleanTitle(draft.title) !== '' && draft.target > 0 && draft.target <= MAX_SAVINGS_AMOUNT;
}

/** Активні накопичення (або всі, з архівними), спершу ще не зібрані, далі від найновішого. */
export async function listSavingsGoals(includeArchived = false): Promise<SavingsGoalWithSaved[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<GoalRow>(
        `${GOAL_SELECT}
         WHERE ? = 1 OR g.archived_at IS NULL
         ORDER BY g.archived_at IS NOT NULL, g.reached_at IS NOT NULL, g.created_at DESC, g.id DESC`,
        includeArchived ? 1 : 0,
    );
    return rows.map(rowToGoal);
}

export async function getSavingsGoal(id: number): Promise<SavingsGoalWithSaved | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<GoalRow>(`${GOAL_SELECT} WHERE g.id = ?`, id);
    return row ? rowToGoal(row) : null;
}

/** Позначає, чи зібрано всю суму: після внеску, зняття чи зміни цілі. */
async function refreshReached(id: number): Promise<void> {
    const goal = await getSavingsGoal(id);
    if (!goal) return;
    const reached = goal.saved >= goal.target;
    if (reached && goal.reachedAt === null) {
        const db = await getDatabase();
        await db.runAsync('UPDATE savings_goals SET reached_at = ? WHERE id = ?', Date.now(), id);
    } else if (!reached && goal.reachedAt !== null) {
        const db = await getDatabase();
        await db.runAsync('UPDATE savings_goals SET reached_at = NULL WHERE id = ?', id);
    }
}

/** Додає накопичення в основній валюті. null — порожня назва чи неправильна сума. */
export async function addSavingsGoal(draft: SavingsGoalDraft): Promise<number | null> {
    if (!validDraft(draft)) return null;
    const currency = await loadBaseCurrency();
    const db = await getDatabase();
    const result = await db.runAsync(
        'INSERT INTO savings_goals (title, badge, target, currency, deadline, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        cleanTitle(draft.title),
        draft.badge,
        Math.round(draft.target),
        currency,
        isDayKey(draft.deadline) ? draft.deadline : null,
        Date.now(),
    );
    return result.lastInsertRowId;
}

/** Змінює назву, значок, ціль і строк. false — чернетка не підходить або накопичення немає. */
export async function updateSavingsGoal(id: number, draft: SavingsGoalDraft): Promise<boolean> {
    if (!validDraft(draft)) return false;
    const db = await getDatabase();
    const result = await db.runAsync(
        'UPDATE savings_goals SET title = ?, badge = ?, target = ?, deadline = ? WHERE id = ?',
        cleanTitle(draft.title),
        draft.badge,
        Math.round(draft.target),
        isDayKey(draft.deadline) ? draft.deadline : null,
        id,
    );
    if (result.changes === 0) return false;
    await refreshReached(id);
    return true;
}

/** Прибирає накопичення зі списку. Внески лишаються: залишок минулих місяців не зміниться. */
export async function archiveSavingsGoal(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE savings_goals SET archived_at = ? WHERE id = ?', Date.now(), id);
}

/** Повертає накопичення з архіву. */
export async function restoreSavingsGoal(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE savings_goals SET archived_at = NULL WHERE id = ?', id);
}

/**
 * Видаляє накопичення разом із внесками. Тоді гроші «повертаються» у вільний залишок тих місяців,
 * коли їх відкладали, тому в інтерфейсі краще пропонувати архів.
 */
export async function deleteSavingsGoal(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM savings_goals WHERE id = ?', id);
}

export type SavingsMoveResult =
    | { ok: true; id: number; goal: SavingsGoalWithSaved }
    | { ok: false; reason: 'no-goal' | 'zero' | 'too-big' | 'not-enough' };

/**
 * Записує внесок (amount > 0) або зняття (amount < 0). Зняти більше, ніж відкладено, не можна.
 * Повертає накопичення вже з новою сумою.
 */
export async function addSavingsMove(input: {
    goalId: number;
    amount: number;
    day: string;
    note?: string | null;
}): Promise<SavingsMoveResult> {
    const amount = Math.round(input.amount);
    if (amount === 0) return { ok: false, reason: 'zero' };
    if (Math.abs(amount) > MAX_SAVINGS_AMOUNT) return { ok: false, reason: 'too-big' };
    const goal = await getSavingsGoal(input.goalId);
    if (!goal) return { ok: false, reason: 'no-goal' };
    if (amount < 0 && goal.saved + amount < 0) return { ok: false, reason: 'not-enough' };

    const db = await getDatabase();
    const result = await db.runAsync(
        'INSERT INTO savings_moves (goal_id, amount, day, note, created_at) VALUES (?, ?, ?, ?, ?)',
        goal.id,
        amount,
        input.day,
        input.note?.trim().slice(0, MAX_NOTE) || null,
        Date.now(),
    );
    await refreshReached(goal.id);
    const updated = await getSavingsGoal(goal.id);
    return { ok: true, id: result.lastInsertRowId, goal: updated ?? { ...goal, saved: goal.saved + amount } };
}

/** Видаляє внесок чи зняття, наприклад помилкове. */
export async function deleteSavingsMove(id: number): Promise<void> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ goal_id: number }>('SELECT goal_id FROM savings_moves WHERE id = ?', id);
    if (!row) return;
    await db.runAsync('DELETE FROM savings_moves WHERE id = ?', id);
    await refreshReached(row.goal_id);
}

/** Внески й зняття одного накопичення, від найновішого. */
export async function listSavingsMoves(goalId: number): Promise<SavingsMove[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<MoveRow>(
        `SELECT id, goal_id, amount, day, note, created_at FROM savings_moves
         WHERE goal_id = ?
         ORDER BY day DESC, created_at DESC, id DESC`,
        goalId,
    );
    return rows.map(rowToMove);
}

/** Усі внески й зняття за період [from, to] (YYYY-MM-DD), від найновішого. */
export async function listSavingsMovesBetween(from: string, to: string): Promise<SavingsMove[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<MoveRow>(
        `SELECT id, goal_id, amount, day, note, created_at FROM savings_moves
         WHERE day BETWEEN ? AND ?
         ORDER BY day DESC, created_at DESC, id DESC`,
        from,
        to,
    );
    return rows.map(rowToMove);
}

/**
 * Скільки відкладено за період: внески мінус зняття, у копійках основної валюти. Може бути від'ємним.
 * Внески в іншій валюті переводимо за курсом на їхній день.
 */
export async function savedBetween(from: string, to: string): Promise<number> {
    await loadBaseCurrency();
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ currency: string; day: string; total: number }>(
        `SELECT g.currency, m.day, SUM(m.amount) AS total
         FROM savings_moves m JOIN savings_goals g ON g.id = m.goal_id
         WHERE m.day BETWEEN ? AND ?
         GROUP BY g.currency, m.day`,
        from,
        to,
    );
    const convert = await loadConverter(rows);
    return rows.reduce((sum, row) => sum + convert(row.total, row.currency, row.day), 0);
}

/** Скільки відкладено разом, у копійках основної валюти за сьогоднішнім курсом. */
export async function totalSaved(goals: SavingsGoalWithSaved[]): Promise<number> {
    await loadBaseCurrency();
    const today = localDateKey(new Date());
    const convert = await loadConverter(goals.map(({ currency }) => ({ currency, day: today })));
    return goals.reduce((sum, goal) => sum + convert(goal.saved, goal.currency, today), 0);
}
