import { shiftDayKey } from '@/features/goals/goal-progress';
import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import { loadBaseCurrency } from './base-currency';
import { getRate } from './exchange-rates';
import { baseCurrency } from './money-format';
import { type MoneyEntry, firstEntryDay, listEntries } from './money-repo';
import { savedBetween } from './savings-repo';
import { type Subscription, daysBetween, listSubscriptions, nextChargeDay } from './subscriptions';

// За скільки повних попередніх місяців рахувати звичний темп витрат.
const HISTORY_MONTHS = 3;
// Менше днів історії — темп минулих місяців не враховуємо: він ще випадковий.
const MIN_HISTORY_DAYS = 14;

/** Одне списання підписки, яке ще буде до кінця місяця. */
export type PendingCharge = {
    subscription: Subscription;
    /** День списання, YYYY-MM-DD. */
    day: string;
};

/** Звідки взято темп звичайних витрат. */
export type PaceBasis = 'history' | 'current' | 'blend' | 'none';

export type MonthForecast = {
    /** Перший і останній день місяця, YYYY-MM-DD. */
    monthStart: string;
    monthEnd: string;
    /** Скільки днів лишилося після сьогодні. */
    daysLeft: number;
    /** Записано з початку місяця, у копійках. */
    income: number;
    expense: number;
    /** Відкладено в накопичення з початку місяця (внески мінус зняття), у копійках. */
    saved: number;
    /** Підписки, що ще спишуть до кінця місяця, у копійках основної валюти. */
    subscriptions: { amount: number; count: number; partial: boolean };
    /** Звичайні витрати (без підписок) на день, у копійках. */
    dailyPace: number;
    paceBasis: PaceBasis;
    /** Скільки ще піде на звичайні витрати до кінця місяця, у копійках. */
    variableAhead: number;
    /** Вільний залишок зараз (без відкладеного) і очікуваний на кінець місяця, у копійках. */
    balanceNow: number;
    projected: number;
};

/** Перший і останній день місяця, у якому лежить день. */
export function monthBounds(day: string): { start: string; end: string } {
    const date = parseDayKey(day);
    return {
        start: localDateKey(new Date(date.getFullYear(), date.getMonth(), 1)),
        end: localDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0)),
    };
}

/**
 * Списання підписок від сьогодні до кінця місяця, які ще не потрапили у витрати.
 * Те, що записується саме, рахуємо після recordedUntil (наприклад, сьогоднішнє, якщо не було курсу);
 * решту — лише з завтра: минулі й сьогоднішні могли вже записати вручну.
 */
export function pendingCharges(subscriptions: Subscription[], today: string, monthEnd: string): PendingCharge[] {
    const tomorrow = shiftDayKey(today, 1);
    const monthStart = monthBounds(today).start;
    const result: PendingCharge[] = [];
    for (const subscription of subscriptions) {
        let from = tomorrow;
        if (subscription.autoRecord && subscription.recordedUntil !== null && subscription.recordedUntil < today) {
            const afterRecorded = shiftDayKey(subscription.recordedUntil, 1);
            from = afterRecorded > monthStart ? afterRecorded : monthStart;
        }
        let day = nextChargeDay(subscription.startDay, subscription.period, from);
        // Тижнева підписка дає щонайбільше 5 списань за місяць; запас від нескінченного циклу.
        for (let n = 0; day <= monthEnd && n < 10; n += 1) {
            result.push({ subscription, day });
            day = nextChargeDay(subscription.startDay, subscription.period, shiftDayKey(day, 1));
        }
    }
    return result.sort((a, b) => a.day.localeCompare(b.day));
}

/** Звичайні витрати: без списань підписок, бо ті рахуються окремо. */
function variableExpense(entries: MoneyEntry[]): number {
    let sum = 0;
    for (const entry of entries) {
        if (entry.kind === 'expense' && entry.subscriptionId === null) sum += entry.amount;
    }
    return sum;
}

/** Скільки днів у проміжку [from, to], якщо рахувати лише від першого запису. */
function trackedDays(from: string, to: string, firstDay: string | null): number {
    if (firstDay === null || firstDay > to) return 0;
    const start = firstDay > from ? firstDay : from;
    return daysBetween(start, to) + 1;
}

export type ForecastInput = {
    today: string;
    /** Записи поточного місяця до сьогодні включно. */
    entries: MoneyEntry[];
    /** Записи попередніх повних місяців і їхні межі. */
    historyEntries: MoneyEntry[];
    historyStart: string;
    historyEnd: string;
    /** День найпершого запису взагалі. */
    firstDay: string | null;
    /** Підписки, що ще спишуть, уже в основній валюті. */
    subscriptions: { amount: number; count: number; partial: boolean };
    /** Відкладено в накопичення з початку місяця; без нього — 0. */
    saved?: number;
};

/**
 * Прогноз залишку на кінець місяця: записане досі, мінус підписки, що ще спишуть,
 * мінус звичайні витрати за темпом. Відкладене в накопичення — не витрата, але вільних грошей
 * стає менше, тож воно теж віднімається від залишку. Темп змішує минулі місяці й поточний:
 * що більше днів місяця минуло, то більша вага поточного. Доходи не прогнозуються.
 */
export function computeForecast(input: ForecastInput): MonthForecast {
    const { start: monthStart, end: monthEnd } = monthBounds(input.today);
    const daysInMonth = daysBetween(monthStart, monthEnd) + 1;
    const daysLeft = daysBetween(input.today, monthEnd);

    let income = 0;
    let expense = 0;
    for (const entry of input.entries) {
        if (entry.kind === 'income') income += entry.amount;
        else expense += entry.amount;
    }

    // Поточний темп: від початку місяця (або від першого запису) до сьогодні включно.
    const currentDays = trackedDays(monthStart, input.today, input.firstDay);
    const currentPace = currentDays > 0 ? variableExpense(input.entries) / currentDays : null;

    const historyDays = trackedDays(input.historyStart, input.historyEnd, input.firstDay);
    const historyPace = historyDays >= MIN_HISTORY_DAYS ? variableExpense(input.historyEntries) / historyDays : null;

    let dailyPace = 0;
    let paceBasis: PaceBasis = 'none';
    if (currentPace !== null && historyPace !== null) {
        const weight = currentDays / daysInMonth;
        dailyPace = weight * currentPace + (1 - weight) * historyPace;
        paceBasis = 'blend';
    } else if (historyPace !== null) {
        dailyPace = historyPace;
        paceBasis = 'history';
    } else if (currentPace !== null) {
        dailyPace = currentPace;
        paceBasis = 'current';
    }

    const variableAhead = Math.round(dailyPace * daysLeft);
    const saved = input.saved ?? 0;
    const balanceNow = income - expense - saved;
    return {
        monthStart,
        monthEnd,
        daysLeft,
        income,
        expense,
        saved,
        subscriptions: input.subscriptions,
        dailyPace: Math.round(dailyPace),
        paceBasis,
        variableAhead,
        balanceNow,
        projected: balanceNow - input.subscriptions.amount - variableAhead,
    };
}

/** Сума списань в основній валюті за сьогоднішнім курсом; partial — для якоїсь валюти не було курсу. */
async function chargesInBase(charges: PendingCharge[], today: string): Promise<MonthForecast['subscriptions']> {
    let amount = 0;
    let partial = false;
    for (const { subscription } of charges) {
        if (subscription.currency === baseCurrency()) {
            amount += subscription.amount;
            continue;
        }
        try {
            const { rate } = await getRate(subscription.currency, today);
            amount += Math.round(subscription.amount * rate);
        } catch {
            partial = true;
        }
    }
    return { amount, count: charges.length, partial };
}

/** Прогноз на кінець поточного місяця з даних у базі. */
export async function loadMonthForecast(now: Date = new Date()): Promise<MonthForecast> {
    await loadBaseCurrency();
    const today = localDateKey(now);
    const { start: monthStart, end: monthEnd } = monthBounds(today);
    const historyEnd = shiftDayKey(monthStart, -1);
    const historyStartDate = parseDayKey(monthStart);
    const historyStart = localDateKey(
        new Date(historyStartDate.getFullYear(), historyStartDate.getMonth() - HISTORY_MONTHS, 1),
    );

    const [entries, historyEntries, firstDay, subscriptionList, saved] = await Promise.all([
        listEntries(monthStart, today),
        listEntries(historyStart, historyEnd),
        firstEntryDay(),
        listSubscriptions(today),
        savedBetween(monthStart, today),
    ]);
    const subscriptions = await chargesInBase(pendingCharges(subscriptionList, today, monthEnd), today);
    return computeForecast({ today, entries, historyEntries, historyStart, historyEnd, firstDay, subscriptions, saved });
}