import type { BadgeKey } from '@/features/badges/badges';
import { getDatabase } from '@/features/db/database';
import { findGoalByExactTitle } from '@/features/goals/goal-match';
import { localDateKey } from '@/features/proactive/morning-settings';

import { loadBaseCurrency } from './base-currency';
import { type CategoryCode, builtInName, categoryName, isCategoryCode, storedTitle } from './category-codes';
import { type Convert, loadConverter } from './exchange-rates';
import { type Currency, type EntryKind, baseCurrency, isEntryKind } from './money-format';

export type MoneyCategory = {
    id: number;
    kind: EntryKind;
    /** Код вбудованої категорії: за ним її впізнаємо, навіть перейменовану. null — створена людиною. */
    code: CategoryCode | null;
    /** Назва для показу. */
    title: string;
    emoji: string;
    /** Ліміт витрат на місяць у копійках основної валюти; null — без ліміту. */
    monthlyBudget: number | null;
};

export type MoneyEntry = {
    id: number;
    kind: EntryKind;
    /** Сума в копійках основної валюти. */
    amount: number;
    /** Основна валюта. */
    currency: string;
    /** Сума й валюта, як їх ввели, якщо не в основній валюті. */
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

/**
 * Ліміт в основній валюті. Заданий в іншій переводимо за сьогоднішнім курсом до цілих:
 * інакше він щодня трохи «плавав» би.
 */
function convertBudget(budget: number, currency: string, convert: Convert, today: string): number {
    if (currency === baseCurrency()) return budget;
    return Math.max(100, Math.round(convert(budget, currency, today) / 100) * 100);
}

/** Активні категорії в заданому порядку. */
export async function listCategories(kind?: EntryKind): Promise<MoneyCategory[]> {
    await loadBaseCurrency();
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
        id: number;
        kind: string;
        code: string | null;
        title: string;
        emoji: string;
        monthly_budget: number | null;
        budget_currency: string;
    }>(
        `SELECT id, kind, code, title, emoji, monthly_budget, budget_currency
         FROM money_categories
         WHERE archived_at IS NULL AND (? IS NULL OR kind = ?)
         ORDER BY sort_order, id`,
        kind ?? null,
        kind ?? null,
    );
    const today = localDateKey(new Date());
    const limited = rows.filter((row) => row.monthly_budget !== null);
    const convert = await loadConverter(limited.map((row) => ({ currency: row.budget_currency, day: today })));
    return rows.map((row) => ({
        id: row.id,
        kind: isEntryKind(row.kind) ? row.kind : 'expense',
        code: isCategoryCode(row.code) ? row.code : null,
        title: categoryName(row),
        emoji: row.emoji,
        monthlyBudget:
            row.monthly_budget === null ? null : convertBudget(row.monthly_budget, row.budget_currency, convert, today),
    }));
}

/** Найдовша назва категорії. */
export const MAX_CATEGORY_TITLE = 30;

export type CategoryDraft = {
    title: string;
    emoji: string;
    /** Ліміт на місяць у копійках основної валюти; null — без ліміту. Лише для витрат. */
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
    return existing ?? insertCategory(kind, null, { ...draft, title });
}

/** Вбудована категорія серед активних: за кодом, а якщо такої немає — створена людиною з такою самою назвою. */
export function findBuiltIn(categories: MoneyCategory[], code: CategoryCode): MoneyCategory | undefined {
    return categories.find((category) => category.code === code) ?? findGoalByExactTitle(categories, builtInName(code));
}

/** Вбудована категорія, яка потрібна не всім: наявна або нова. */
export async function ensureBuiltIn(kind: EntryKind, code: CategoryCode, badge: BadgeKey): Promise<MoneyCategory> {
    const existing = findBuiltIn(await listCategories(kind), code);
    return existing ?? insertCategory(kind, code, { title: builtInName(code), emoji: badge, monthlyBudget: null });
}

async function insertCategory(kind: EntryKind, code: CategoryCode | null, draft: CategoryDraft): Promise<MoneyCategory> {
    const { title, emoji } = draft;
    const db = await getDatabase();
    const last = await db.getFirstAsync<{ next: number | null }>(
        'SELECT MAX(sort_order) + 1 AS next FROM money_categories WHERE kind = ?',
        kind,
    );
    const monthlyBudget = budgetFor(kind, draft.monthlyBudget);
    const result = await db.runAsync(
        `INSERT INTO money_categories (kind, code, title, emoji, monthly_budget, budget_currency, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        kind,
        code,
        storedTitle(code, title),
        emoji,
        monthlyBudget,
        baseCurrency(),
        last?.next ?? 0,
        Date.now(),
    );
    return { id: result.lastInsertRowId, kind, code, title, emoji, monthlyBudget };
}

/** Змінює назву, значок і ліміт категорії. Старі записи показуються вже з новою назвою. */
export async function updateCategory(category: MoneyCategory, draft: CategoryDraft): Promise<void> {
    const db = await getDatabase();
    const budget = budgetFor(category.kind, draft.monthlyBudget);
    // Ліміту не торкалися: лишаємо його в тій валюті, у якій задали.
    const sameBudget = budget === category.monthlyBudget ? 1 : 0;
    await db.runAsync(
        `UPDATE money_categories
         SET title = ?, emoji = ?,
             monthly_budget = CASE WHEN ? THEN monthly_budget ELSE ? END,
             budget_currency = CASE WHEN ? THEN budget_currency ELSE ? END
         WHERE id = ?`,
        storedTitle(category.code, draft.title.trim().slice(0, MAX_CATEGORY_TITLE)),
        draft.emoji,
        sameBudget,
        budget,
        sameBudget,
        baseCurrency(),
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
    /** Сума в копійках основної валюти. */
    amount: number;
    categoryId: number | null;
    note?: string;
    day: string;
    /** Якщо вводили в іншій валюті: сума в її центах і сама валюта. */
    original?: { amount: number; currency: Currency } | null;
}): Promise<number> {
    const db = await getDatabase();
    const original = input.original && input.original.currency !== baseCurrency() ? input.original : null;
    const result = await db.runAsync(
        `INSERT INTO money_entries (kind, amount, currency, original_amount, original_currency, category_id, note, day, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.kind,
        Math.round(input.amount),
        baseCurrency(),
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

type StoredMoney = {
    amount: number;
    currency: string;
    original_amount: number | null;
    original_currency: string | null;
    day: string;
};

/**
 * Сума запису в основній валюті. Якщо платили саме в ній, беремо введену суму без перерахунку;
 * інакше переводимо записану за курсом НБУ на день запису.
 */
function inBase(row: StoredMoney, convert: Convert): Pick<MoneyEntry, 'amount' | 'currency' | 'original'> {
    const currency = baseCurrency();
    const stored = { amount: row.amount, currency: row.currency };
    const original =
        row.original_amount !== null && row.original_currency
            ? { amount: row.original_amount, currency: row.original_currency }
            : null;
    if (row.currency === currency) return { ...stored, original };
    if (original?.currency === currency) return { ...original, original: null };
    return { amount: convert(row.amount, row.currency, row.day), currency, original: original ?? stored };
}

/** Записи за період [from, to] (YYYY-MM-DD), від найновішого. */
export async function listEntries(from: string, to: string): Promise<MoneyEntry[]> {
    const base = await loadBaseCurrency();
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
        id: number;
        kind: string;
        amount: number;
        currency: string;
        original_amount: number | null;
        original_currency: string | null;
        category_id: number | null;
        code: string | null;
        title: string | null;
        emoji: string | null;
        note: string | null;
        day: string;
        created_at: number;
        subscription_id: number | null;
    }>(
        `SELECT e.id, e.kind, e.amount, e.currency, e.original_amount, e.original_currency,
                e.category_id, c.code, c.title, c.emoji, e.note, e.day, e.created_at, e.subscription_id
         FROM money_entries e
                  LEFT JOIN money_categories c ON c.id = e.category_id
         WHERE e.day BETWEEN ? AND ?
         ORDER BY e.day DESC, e.created_at DESC, e.id DESC`,
        from,
        to,
    );
    const convert = await loadConverter(rows.filter((row) => row.original_currency !== base));
    return rows.map((row) => ({
        id: row.id,
        kind: isEntryKind(row.kind) ? row.kind : 'expense',
        ...inBase(row, convert),
        categoryId: row.category_id,
        categoryTitle: row.title === null ? 'Без категорії' : categoryName({ code: row.code, title: row.title }),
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