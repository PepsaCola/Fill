import { formatMinutes } from '@/features/goals/goal-progress';
import type { Goal } from '@/features/goals/goals-repo';

// Скільки хвилин зараховувати в ціль за замовчуванням і в яких межах.
export const DEFAULT_GOAL_MINUTES = 30;
export const MIN_GOAL_MINUTES = 5;
export const MAX_GOAL_MINUTES = 12 * 60;

/** Скільки зарахувати в ціль: хвилини в межах, для «разів» завжди 1. */
export function goalLinkAmount(goal: Goal, minutes: number | null): number {
    if (goal.unit !== 'minutes') return 1;
    if (minutes === null || !Number.isFinite(minutes)) return DEFAULT_GOAL_MINUTES;
    return Math.min(MAX_GOAL_MINUTES, Math.max(MIN_GOAL_MINUTES, Math.round(minutes)));
}

/** Підпис прив'язки: «📚 Навчання · 30 хв» або «💪 Спорт». */
export function describeGoalLink(goal: Goal, amount: number | null): string {
    const minutes = goal.unit === 'minutes' ? ` · ${formatMinutes(amount ?? DEFAULT_GOAL_MINUTES)}` : '';
    return `${goal.emoji} ${goal.title}${minutes}`;
}