import { getDatabase } from '@/features/db/database';
import { findGoalByExactTitle } from '@/features/goals/goal-match';

import { type Currency, type EntryKind, isEntryKind } from './money-format';

export type MoneyCategory = {
    id: number;
    kind: EntryKind;
    title: string;
    emoji: string;
    /** Ліміт витрат на місяць у копійках; null — без ліміту. */
    monthlyBudget: number | null;
};

export type MoneyEntry = {
    id: number;
    kind: EntryKind;
    /** Сума в копійках. */
    amount: number;
    currency: string;
    /** Сума й валюта, як їх ввели, якщо не в гривнях; null — запис у гривнях. */
    original: { amount: number; currency: string } | null;
    categoryId: number | null;
    /** Назва й значок категорії; для видаленої категорії — «Без категорії». */
    categoryTitle: string;
    categoryEmoji: string;
    note: string | null;
    /** День, YYYY-MM-DD. */
    day: string;
    createdAt: number;
    /** Підписка, списання якої записане цим рядком; null — звичайний запис. */
    subscriptionId: number | null;
};

/** Доходи й витрати за період, у копійках. */
export type MoneyTotals = {
    income: number;
    expense: number;
};

/** Активні категорії в заданому порядку. */
export async function listCategories(kind?: EntryKind): Promise<MoneyCategory[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
        id: number;
        kind: string;
        title: string;
        emoji: string;
        monthly_budget: number | null;
    }>(
        `SELECT id, kind, title, emoji, monthly_budget
         FROM money_categories
         WHERE archived_at IS NULL AND (? IS NULL OR kind = ?)
         ORDER BY sort_order, id`,
        kind ?? null,
        kind ?? null,
    );
    return rows.map((row) => ({
        id: row.id,
        kind: isEntryKind(row.kind) ? row.kind : 'expense',
        title: row.title,
        emoji: row.emoji,
        monthlyBudget: row.monthly_budget,
    }));
}

/** Найдовша назва категорії. */
export const MAX_CATEGORY_TITLE = 30;

export type CategoryDraft = {
    title: string;
    emoji: string;
    /** Ліміт на місяць у копійках; null — без ліміту. Лише для витрат. */
    monthlyBudget: number | null;
};

/** Ліміт лише для витрат і лише додатний. */
function budgetFor(kind: EntryKind, value: number | null): number | null {
    return kind === 'expense' && value !== null && value > 0 ? Math.round(value) : null;
}

/**
 * Додає свою категорію в кінець списку. Якщо категорія з такою назвою вже є,
 * нову не створює, а повертає наявну.
 */
export async function addCategory(kind: EntryKind, draft: CategoryDraft): Promise<MoneyCategory> {
    const title = draft.title.trim().slice(0, MAX_CATEGORY_TITLE);
    const existing = findGoalByExactTitle(await listCategories(kind), title);
    if (existing) return existing;
    const db = await getDatabase();
    const last = await db.getFirstAsync<{ next: number | null }>(
        'SELECT MAX(sort_order) + 1 AS next FROM money_categories WHERE kind = ?',
        kind,
    );
    const monthlyBudget = budgetFor(kind, draft.monthlyBudget);
    const result = await db.runAsync(
        `INSERT INTO money_categories (kind, title, emoji, monthly_budget, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        kind,
        title,
        draft.emoji,
        monthlyBudget,
        last?.next ?? 0,
        Date.now(),
    );
    return { id: result.lastInsertRowId, kind, title, emoji: draft.emoji, monthlyBudget };
}

/** Змінює назву, значок і ліміт категорії. Старі записи показуються вже з новою назвою. */
export async function updateCategory(category: MoneyCategory, draft: CategoryDraft): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
        'UPDATE money_categories SET title = ?, emoji = ?, monthly_budget = ? WHERE id = ?',
        draft.title.trim().slice(0, MAX_CATEGORY_TITLE),
        draft.emoji,
        budgetFor(category.kind, draft.monthlyBudget),
        category.id,
    );
}

/**
 * Прибирає категорію зі списку для нових записів. Старі записи лишаються
 * й далі показуються з її назвою та значком.
 */
export async function archiveCategory(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE money_categories SET archived_at = ? WHERE id = ?', Date.now(), id);
}

export async function addEntry(input: {
    kind: EntryKind;
    /** Сума в копійках гривні: з неї рахуються підсумки й бюджети. */
    amount: number;
    categoryId: number | null;
    note?: string;
    day: string;
    /** Якщо вводили в іншій валюті: сума в її центах і сама валюта. */
    original?: { amount: number; currency: Currency } | null;
}): Promise<number> {
    const db = await getDatabase();
    const original = input.original && input.original.currency !== 'UAH' ? input.original : null;
    const result = await db.runAsync(
        `INSERT INTO money_entries (kind, amount, currency, original_amount, original_currency, category_id, note, day, created_at)
         VALUES (?, ?, 'UAH', ?, ?, ?, ?, ?, ?)`,
        input.kind,
        Math.round(input.amount),
        original ? Math.round(original.amount) : null,
        original?.currency ?? null,
        input.categoryId,
        input.note?.trim() || null,
        input.day,
        Date.now(),
    );
    return result.lastInsertRowId;
}

export async function deleteEntry(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM money_entries WHERE id = ?', id);
}

/** Записи за період [from, to] (YYYY-MM-DD), від найновішого. */
export async function listEntries(from: string, to: string): Promise<MoneyEntry[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
        id: number;
        kind: string;
        amount: number;
        currency: string;
        original_amount: number | null;
        original_currency: string | null;
        category_id: number | null;
        title: string | null;
        emoji: string | null;
        note: string | null;
        day: string;
        created_at: number;
        subscription_id: number | null;
    }>(
        `SELECT e.id, e.kind, e.amount, e.currency, e.original_amount, e.original_currency,
                e.category_id, c.title, c.emoji, e.note, e.day, e.created_at, e.subscription_id
         FROM money_entries e
                  LEFT JOIN money_categories c ON c.id = e.category_id
         WHERE e.day BETWEEN ? AND ?
         ORDER BY e.day DESC, e.created_at DESC, e.id DESC`,
        from,
        to,
    );
    return rows.map((row) => ({
        id: row.id,
        kind: isEntryKind(row.kind) ? row.kind : 'expense',
        amount: row.amount,
        currency: row.currency,
        original:
            row.original_amount !== null && row.original_currency
                ? { amount: row.original_amount, currency: row.original_currency }
                : null,
        categoryId: row.category_id,
        categoryTitle: row.title ?? 'Без категорії',
        // Запис без категорії: значок «інше».
        categoryEmoji: row.emoji ?? 'box',
        note: row.note,
        day: row.day,
        createdAt: row.created_at,
        subscriptionId: row.subscription_id,
    }));
}

/** День найпершого запису, YYYY-MM-DD; null — записів ще немає. */
export async function firstEntryDay(): Promise<string | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ first: string | null }>('SELECT MIN(day) AS first FROM money_entries');
    return row?.first ?? null;
}

/** Скільки зароблено й витрачено за період. */
export function sumEntries(entries: MoneyEntry[]): MoneyTotals {
    const totals: MoneyTotals = { income: 0, expense: 0 };
    for (const entry of entries) totals[entry.kind] += entry.amount;
    return totals;
}