import { localDateKey } from '@/features/proactive/morning-settings';
import { formatDayMonth, parseDayKey } from '@/lib/day-key';

import { monthBounds } from './money-forecast';
import { formatMoney } from './money-format';
import { type SavingsGoalWithSaved, type SavingsMove } from './savings-repo';

// За скільки повних попередніх місяців рахувати звичний внесок.
const PACE_MONTHS = 3;
// «У графіку», якщо звичний внесок не менший за 95 % потрібного: копійки округлення не роблять відставання.
const ON_TRACK_SHARE = 0.95;

/**
 * Стан накопичення:
 * reached — зібрано; no_deadline — без строку; overdue — строк минув, а суму не зібрано;
 * on_track — встигаєш; behind — відстаєш від графіка; starting — нове, звичного внеску ще немає,
 * а цього місяця відкладено менше, ніж треба.
 */
export type SavingsStatus = 'reached' | 'no_deadline' | 'overdue' | 'on_track' | 'behind' | 'starting';

export type SavingsProgress = {
    /** Валюта накопичення: у ній усі суми нижче. */
    currency: string;
    saved: number;
    target: number;
    /** Скільки ще зібрати; 0, якщо вже зібрано. */
    left: number;
    /** Частка зібраного: 0.4 — 40 %; може бути більше 1. */
    share: number;
    /** Відкладено цього місяця (внески мінус зняття). */
    thisMonth: number;
    /** Скільки місяців лишилося до строку, з поточним включно; null — строку немає або минув. */
    monthsLeft: number | null;
    /** Скільки треба відкладати щомісяця, щоб встигнути; рахується від початку місяця, тож не «тане» від внесків. */
    perMonth: number | null;
    /** Скільки ще відкласти цього місяця, щоб іти за графіком; null — строку немає. */
    thisMonthLeft: number | null;
    /** Середній внесок за повні попередні місяці (до трьох); null — таких місяців ще немає. */
    monthlyPace: number | null;
    /** Перший день місяця, коли за звичним внеском буде зібрано, YYYY-MM-01; null — не оцінити. */
    etaMonth: string | null;
    status: SavingsStatus;
};

/** Скільки місяців від місяця a до місяця b: 0 — той самий. */
function monthsBetween(a: string, b: string): number {
    const x = parseDayKey(a);
    const y = parseDayKey(b);
    return (y.getFullYear() - x.getFullYear()) * 12 + (y.getMonth() - x.getMonth());
}

/** Перший день місяця через n місяців після місяця дня. */
function addMonths(day: string, n: number): string {
    const date = parseDayKey(day);
    return localDateKey(new Date(date.getFullYear(), date.getMonth() + n, 1));
}

/**
 * Прогрес накопичення на сьогодні: скільки зібрано, скільки відкладати щомісяця і чи встигаєш до строку.
 * moves — усі внески й зняття цього накопичення.
 */
export function savingsProgress(goal: SavingsGoalWithSaved, moves: SavingsMove[], today: string): SavingsProgress {
    const { start: monthStart } = monthBounds(today);
    const saved = goal.saved;
    const left = Math.max(0, goal.target - saved);
    const share = goal.target > 0 ? saved / goal.target : 0;

    let thisMonth = 0;
    for (const move of moves) if (move.day >= monthStart && move.day <= today) thisMonth += move.amount;

    // Звичний внесок: попередні місяці від створення накопичення, не більше трьох останніх.
    // Місяць створення теж рахується: зазвичай перший внесок роблять одразу.
    const createdMonth = monthBounds(localDateKey(new Date(goal.createdAt))).start;
    const paceMonths = Math.min(PACE_MONTHS, Math.max(0, monthsBetween(createdMonth, monthStart)));
    const paceStart = addMonths(monthStart, -paceMonths);
    let paceSum = 0;
    for (const move of moves) if (move.day >= paceStart && move.day < monthStart) paceSum += move.amount;
    const monthlyPace = paceMonths > 0 ? paceSum / paceMonths : null;

    let monthsLeft: number | null = null;
    let perMonth: number | null = null;
    let thisMonthLeft: number | null = null;
    if (goal.deadline !== null && goal.deadline >= today) {
        monthsLeft = monthsBetween(today, goal.deadline) + 1;
        // План на місяць рахуємо від суми на його початок: внески цього місяця план не зменшують.
        // Округлюємо вгору до цілих: так зручніше відкладати й не забракне копійок.
        const leftAtMonthStart = Math.max(0, goal.target - (saved - thisMonth));
        perMonth = Math.ceil(leftAtMonthStart / monthsLeft / 100) * 100;
        thisMonthLeft = Math.min(left, Math.max(0, perMonth - thisMonth));
    }

    let etaMonth: string | null = null;
    if (left === 0) {
        etaMonth = null;
    } else if (monthlyPace !== null && monthlyPace > 0) {
        // Якщо цього місяця звичний внесок ще не зроблено, перший з потрібних припаде на цей місяць.
        const months = Math.ceil(left / monthlyPace) - (thisMonth < monthlyPace ? 1 : 0);
        etaMonth = addMonths(today, Math.max(0, months));
    }

    let status: SavingsStatus;
    if (left === 0) status = 'reached';
    else if (goal.deadline === null) status = 'no_deadline';
    else if (goal.deadline < today) status = 'overdue';
    else if (thisMonthLeft === 0) status = 'on_track';
    else if (monthlyPace === null) status = 'starting';
    else status = perMonth !== null && monthlyPace >= perMonth * ON_TRACK_SHARE ? 'on_track' : 'behind';

    return {
        currency: goal.currency,
        saved,
        target: goal.target,
        left,
        share,
        thisMonth,
        monthsLeft,
        perMonth,
        thisMonthLeft,
        monthlyPace: monthlyPace === null ? null : Math.round(monthlyPace),
        etaMonth,
        status,
    };
}

const MONTHS_IN = [
    'у січні', 'у лютому', 'у березні', 'у квітні', 'у травні', 'у червні',
    'у липні', 'у серпні', 'у вересні', 'у жовтні', 'у листопаді', 'у грудні',
];

/** «у березні» або «у березні 2027», якщо рік інший, ніж сьогодні. */
export function formatMonthIn(monthKey: string, today: string): string {
    const date = parseDayKey(monthKey);
    const sameYear = date.getFullYear() === parseDayKey(today).getFullYear();
    const month = MONTHS_IN[date.getMonth()];
    return sameYear ? month : `${month} ${date.getFullYear()}`;
}

/** «30 червня» або «30 червня 2027», якщо рік інший, ніж сьогодні. */
export function formatDeadline(day: string, today: string): string {
    const year = parseDayKey(day).getFullYear();
    return year === parseDayKey(today).getFullYear() ? formatDayMonth(day) : `${formatDayMonth(day)} ${year}`;
}

/** Як підсвітити рядок стану: good — усе добре, bad — варто зважити, neutral — просто відомості. */
export type SavingsTone = 'good' | 'bad' | 'neutral';

/** Стан накопичення одним рядком для картки й чату, наприклад «У графіку · цього місяця ще 1 500 ₴». */
export function savingsStatusLine(progress: SavingsProgress, deadline: string | null, today: string): { text: string; tone: SavingsTone } {
    const money = (amount: number) => formatMoney(Math.round(amount / 100) * 100, progress.currency);
    switch (progress.status) {
        case 'reached':
            return { text: 'Зібрано повністю', tone: 'good' };
        case 'overdue':
            return { text: `Строк минув, лишилося зібрати ${money(progress.left)}`, tone: 'bad' };
        case 'no_deadline':
            return progress.etaMonth
                ? { text: `Без строку · за звичним внеском збереш ${formatMonthIn(progress.etaMonth, today)}`, tone: 'neutral' }
                : { text: 'Без строку', tone: 'neutral' };
        case 'on_track':
            return progress.thisMonthLeft
                ? { text: `У графіку · цього місяця ще ${money(progress.thisMonthLeft)}`, tone: 'good' }
                : { text: 'У графіку · план цього місяця виконано', tone: 'good' };
        case 'behind':
            return {
                text: `Відстаєш · треба ≈ ${money(progress.perMonth ?? 0)} на місяць, а зазвичай ${money(progress.monthlyPace ?? 0)}`,
                tone: 'bad',
            };
        case 'starting':
            return {
                text: `Цього місяця відклади ${money(progress.thisMonthLeft ?? 0)}, щоб встигнути до ${deadline ? formatDeadline(deadline, today) : 'строку'}`,
                tone: 'neutral',
            };
    }
}
