import type { MoneyCategory, MoneyEntry } from './money-repo';

/** Від якої частки ліміту бюджет «майже вичерпано». */
export const BUDGET_WARN_SHARE = 0.8;

export type BudgetState = 'ok' | 'warn' | 'over';

export type BudgetProgress = {
    category: MoneyCategory;
    /** Витрачено за період, у копійках. */
    spent: number;
    /** Ліміт на місяць, у копійках. */
    budget: number;
    /** Частка ліміту: 0.5 — половина, 1.2 — перевищено на 20 %. */
    share: number;
    state: BudgetState;
};

/** Скільки витрачено в кожній категорії з лімітом; спершу ті, що ближчі до межі. */
export function budgetProgress(categories: MoneyCategory[], entries: MoneyEntry[]): BudgetProgress[] {
    const spentBy = new Map<number, number>();
    for (const entry of entries) {
        if (entry.kind !== 'expense' || entry.categoryId === null) continue;
        spentBy.set(entry.categoryId, (spentBy.get(entry.categoryId) ?? 0) + entry.amount);
    }
    const result: BudgetProgress[] = [];
    for (const category of categories) {
        if (category.kind !== 'expense' || category.monthlyBudget === null || category.monthlyBudget <= 0) continue;
        const spent = spentBy.get(category.id) ?? 0;
        const share = spent / category.monthlyBudget;
        const state: BudgetState = share > 1 ? 'over' : share >= BUDGET_WARN_SHARE ? 'warn' : 'ok';
        result.push({ category, spent, budget: category.monthlyBudget, share, state });
    }
    return result.sort((a, b) => b.share - a.share);
}