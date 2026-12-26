import { shiftDayKey } from '@/features/goals/goal-progress';
import { localDateKey } from '@/features/proactive/morning-settings';
import { formatDayMonth, parseDayKey } from '@/lib/day-key';

import { loadBaseCurrency } from './base-currency';
import { getRate } from './exchange-rates';
import { type MonthForecast, loadMonthForecast, monthBounds, pendingCharges } from './money-forecast';
import { baseCurrency, formatMoney, threshold } from './money-format';
import { type MoneyCategory, type MoneyEntry, firstEntryDay, listCategories, listEntries } from './money-repo';
import { type SavingsProgress, savingsProgress } from './savings-progress';
import { type SavingsGoal, listSavingsGoals, listSavingsMovesBetween } from './savings-repo';
import { daysBetween, listSubscriptions } from './subscriptions';

// За скільки повних попередніх місяців рахувати «як зазвичай».
const HISTORY_MONTHS = 3;
// Пороги сум задано в гривнях; для іншої валюти threshold() бере приблизно таку саму суму.
// «Місяць у мінусі» — від 100 ₴: кілька гривень мінуса в оцінці нічого не значать.
const NEGATIVE_MIN = 100;
// Категорія «росте», якщо витрачено щонайменше на 40 % більше, ніж зазвичай на цей день…
const GROWTH_SHARE = 1.4;
// …і різниця не менша за 300 ₴: дрібниці не варті уваги.
const GROWTH_MIN_DIFF = 300;
// Разова витрата «велика», якщо втричі більша за звичайну в категорії…
const BIG_FACTOR = 3;
// …і не менша за 1 000 ₴.
const BIG_MIN_AMOUNT = 1000;
// Скільки витрат категорії в історії потрібно, щоб знати «звичайну».
const BIG_MIN_HISTORY = 5;
// За скільки останніх днів шукати великі витрати.
const BIG_RECENT_DAYS = 7;
// Без історії темп ліміту рахуємо лише з тижня даних цього місяця: інакше одна покупка 1-го числа лякала б.
const BUDGET_MIN_DAYS = 7;
// «Добрий знак»: загальні звичайні витрати щонайменше на 15 % нижчі за звичні…
const DOWN_SHARE = 0.85;
// …на 500 ₴ і більше…
const DOWN_MIN_DIFF = 500;
// …і минуло хоча б 7 днів місяця, щоб не радіти завчасно.
const DOWN_MIN_DAY = 7;
// Про внесок у накопичення нагадуємо лише в останні 10 днів місяця: раніше ще є час.
const SAVINGS_DAYS_LEFT = 10;
// Менше 100 ₴ до плану — не варте нагадування.
const SAVINGS_MIN_LEFT = 100;

/** Що саме помітив застосунок. */
export type SignalKind =
    | 'negative_month'
    | 'budget_pace'
    | 'big_expense'
    | 'category_growth'
    | 'savings_due'
    | 'spending_down';

/** danger — варто зважити зараз; warn — варто знати; good — добрий знак. */
export type SignalLevel = 'danger' | 'warn' | 'good';

export type MoneySignal = {
    /** Стійкий ключ: за ним сигнал можна сховати до кінця місяця. */
    key: string;
    kind: SignalKind;
    level: SignalLevel;
    title: string;
    detail: string;
    /** Значок категорії чи накопичення, якщо сигнал про них. */
    emoji: string | null;
    /** Для впорядкування всередині одного рівня: більше — важливіше. */
    weight: number;
};

export type SignalsInput = {
    today: string;
    /** Записи поточного місяця до сьогодні включно. */
    entries: MoneyEntry[];
    /** Записи попередніх місяців і межі цього проміжку. */
    historyEntries: MoneyEntry[];
    historyStart: string;
    historyEnd: string;
    /** День найпершого запису взагалі. */
    firstDay: string | null;
    /** Категорії витрат: з них ліміти й назви. */
    categories: MoneyCategory[];
    /** Прогноз на кінець місяця; null — не вдалося порахувати. */
    forecast: MonthForecast | null;
    /** Підписки, що ще спишуть до кінця місяця, у копійках основної валюти за категоріями. */
    pendingByCategory: Map<number, number>;
    /** Активні накопичення з їхнім прогресом. */
    savings?: { goal: Pick<SavingsGoal, 'id' | 'title' | 'badge'>; progress: SavingsProgress }[];
};

/** Звичайна витрата: не списання підписки. */
function isVariableExpense(entry: MoneyEntry): boolean {
    return entry.kind === 'expense' && entry.subscriptionId === null;
}

/** Номер дня в місяці з ключа YYYY-MM-DD. */
function dayOfMonth(day: string): number {
    return Number(day.slice(8, 10));
}

/** Скільки днів у проміжку [from, to], якщо рахувати лише від першого запису. */
function trackedDays(from: string, to: string, firstDay: string | null): number {
    if (firstDay === null || firstDay > to) return 0;
    const start = firstDay > from ? firstDay : from;
    return daysBetween(start, to) + 1;
}

/** Повні місяці історії: ті, що почалися не раніше першого запису. Інакше «зазвичай» вийде заниженим. */
function fullHistoryMonths(historyStart: string, historyEnd: string, firstDay: string | null): string[] {
    const months: string[] = [];
    if (firstDay === null) return months;
    for (let start = historyStart; start <= historyEnd; start = shiftDayKey(monthBounds(start).end, 1)) {
        if (start >= firstDay) months.push(start);
    }
    return months;
}

/**
 * Скільки зазвичай витрачено з 1-го числа до цього ж дня місяця: середнє за повні місяці історії.
 * null — повних місяців немає.
 */
function usualByDay(
    historyEntries: MoneyEntry[],
    months: string[],
    day: number,
    filter: (entry: MoneyEntry) => boolean,
): number | null {
    if (months.length === 0) return null;
    let total = 0;
    for (const monthStart of months) {
        const { end } = monthBounds(monthStart);
        // У коротшому місяці беремо його останній день.
        const cutoff = Math.min(day, dayOfMonth(end));
        for (const entry of historyEntries) {
            if (entry.day < monthStart || entry.day > end || dayOfMonth(entry.day) > cutoff) continue;
            if (filter(entry)) total += entry.amount;
        }
    }
    return total / months.length;
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Оцінка до цілих: «≈ 4 429 ₴», а не «≈ 4 428,57 ₴». */
function rough(amount: number, currency?: string): string {
    return formatMoney(Math.round(amount / 100) * 100, currency);
}

function percent(share: number): string {
    return `${Math.round(share * 100)} %`;
}

/**
 * Сигнали щодо витрат за поточний місяць: від важливих до добрих.
 * Усе рахується з записів на пристрої; ШІ тут не бере участі.
 */
export function computeSignals(input: SignalsInput): MoneySignal[] {
    const { today, entries, historyEntries, categories, forecast } = input;
    const { start: monthStart, end: monthEnd } = monthBounds(today);
    const daysInMonth = daysBetween(monthStart, monthEnd) + 1;
    const daysLeft = daysBetween(today, monthEnd);
    const todayNumber = dayOfMonth(today);
    const months = fullHistoryMonths(input.historyStart, input.historyEnd, input.firstDay);
    const signals: MoneySignal[] = [];

    // 1. Місяць у мінусі. Лише коли доходи цього місяця вже записані: інакше в мінусі був би кожен місяць до зарплати.
    if (forecast && forecast.income > 0 && forecast.projected <= -threshold(NEGATIVE_MIN)) {
        signals.push({
            key: `negative_month:${monthStart}`,
            kind: 'negative_month',
            level: 'danger',
            title: 'Місяць може закінчитися в мінусі',
            detail: `За прогнозом ${rough(forecast.projected)} на кінець місяця. Доходи, які ще прийдуть, не враховано.`,
            emoji: null,
            weight: -forecast.projected,
        });
    }

    // Витрати поточного місяця за категоріями: усі (для лімітів) і звичайні (для темпу).
    const spentAll = new Map<number, number>();
    const spentVariable = new Map<number, number>();
    for (const entry of entries) {
        if (entry.kind !== 'expense' || entry.categoryId === null) continue;
        spentAll.set(entry.categoryId, (spentAll.get(entry.categoryId) ?? 0) + entry.amount);
        if (isVariableExpense(entry)) {
            spentVariable.set(entry.categoryId, (spentVariable.get(entry.categoryId) ?? 0) + entry.amount);
        }
    }
    const currentDays = trackedDays(monthStart, today, input.firstDay);
    const historyDays = trackedDays(input.historyStart, input.historyEnd, input.firstDay);

    // 2. Ліміт закінчиться раніше: ще не перевищено, але за темпом і підписками буде.
    for (const category of categories) {
        const budget = category.monthlyBudget;
        if (category.kind !== 'expense' || budget === null || budget <= 0 || daysLeft === 0) continue;
        const spent = spentAll.get(category.id) ?? 0;
        if (spent > budget) continue;
        if (historyDays === 0 && currentDays < BUDGET_MIN_DAYS) continue;
        // Темп категорії змішуємо так само, як у прогнозі: що більше днів минуло, то більша вага цього місяця.
        const currentPace = currentDays > 0 ? (spentVariable.get(category.id) ?? 0) / currentDays : 0;
        let historyVariable = 0;
        for (const entry of historyEntries) {
            if (entry.categoryId === category.id && isVariableExpense(entry)) historyVariable += entry.amount;
        }
        const weight = historyDays > 0 ? currentDays / daysInMonth : 1;
        const historyPace = historyDays > 0 ? historyVariable / historyDays : 0;
        const pace = weight * currentPace + (1 - weight) * historyPace;
        const pending = input.pendingByCategory.get(category.id) ?? 0;
        const projected = spent + pending + pace * daysLeft;
        if (projected <= budget) continue;

        // День, коли закінчиться ліміт, — лише якщо його вичерпає сам темп, а не одне списання підписки.
        let when = '';
        if (pace > 0 && spent + pace * daysLeft > budget) {
            const day = shiftDayKey(today, Math.max(1, Math.ceil((budget - spent) / pace)));
            if (day <= monthEnd) when = ` Ліміт закінчиться ≈ ${formatDayMonth(day)}.`;
        }
        signals.push({
            key: `budget_pace:${category.id}:${monthStart}`,
            kind: 'budget_pace',
            level: 'warn',
            title: `${category.title}: ліміт закінчиться раніше`,
            detail: `За таким темпом до кінця місяця вийде ≈ ${rough(projected)} з ліміту ${formatMoney(budget)}.${when}`,
            emoji: category.emoji,
            weight: projected / budget,
        });
    }

    // 3. Велика разова витрата за останні дні.
    const recentFrom = shiftDayKey(today, -(BIG_RECENT_DAYS - 1));
    const bigCategories = new Set<number>();
    for (const entry of entries) {
        if (!isVariableExpense(entry) || entry.categoryId === null || entry.day < recentFrom) continue;
        if (entry.amount < threshold(BIG_MIN_AMOUNT)) continue;
        const past = historyEntries
            .filter((e) => e.categoryId === entry.categoryId && isVariableExpense(e))
            .map((e) => e.amount);
        if (past.length < BIG_MIN_HISTORY) continue;
        const typical = median(past);
        if (entry.amount < typical * BIG_FACTOR) continue;
        bigCategories.add(entry.categoryId);
        signals.push({
            key: `big_expense:${entry.id}`,
            kind: 'big_expense',
            level: 'warn',
            title: `Велика витрата: ${entry.categoryTitle}`,
            detail: `${formatMoney(entry.amount)} ${formatDayMonth(entry.day)}, а зазвичай у цій категорії ≈ ${rough(typical)} за раз.`,
            emoji: entry.categoryEmoji,
            weight: entry.amount / typical,
        });
    }

    // 4. Категорія росте порівняно з тим самим днем у попередні місяці.
    for (const category of categories) {
        // Про категорію з великою витратою вже сказано: другий сигнал про те саме — зайвий.
        if (category.kind !== 'expense' || bigCategories.has(category.id)) continue;
        // Якщо вже є сигнал про ліміт цієї категорії, теж не повторюємось.
        if (signals.some((s) => s.key === `budget_pace:${category.id}:${monthStart}`)) continue;
        const current = spentVariable.get(category.id) ?? 0;
        const usual = usualByDay(historyEntries, months, todayNumber, (e) => e.categoryId === category.id && isVariableExpense(e));
        if (usual === null || usual <= 0) continue;
        if (current < usual * GROWTH_SHARE || current - usual < threshold(GROWTH_MIN_DIFF)) continue;
        signals.push({
            key: `category_growth:${category.id}:${monthStart}`,
            kind: 'category_growth',
            level: 'warn',
            title: `${category.title}: більше, ніж зазвичай`,
            detail: `${formatMoney(current)} з початку місяця, а зазвичай на цей день ≈ ${rough(usual)} (+${percent(current / usual - 1)}).`,
            emoji: category.emoji,
            weight: current / usual,
        });
    }

    // 5. Наприкінці місяця: до плану накопичення ще бракує внеску.
    // Якщо місяць і так іде в мінус, радити відкладати ще не варто.
    const goingNegative = signals.some((s) => s.kind === 'negative_month');
    if (daysLeft <= SAVINGS_DAYS_LEFT && !goingNegative) {
        for (const { goal, progress } of input.savings ?? []) {
            const { thisMonthLeft, perMonth, currency } = progress;
            if (thisMonthLeft === null || perMonth === null || thisMonthLeft < threshold(SAVINGS_MIN_LEFT, currency)) continue;
            signals.push({
                key: `savings_due:${goal.id}:${monthStart}`,
                kind: 'savings_due',
                level: 'warn',
                title: `${goal.title}: відклади ще ${rough(thisMonthLeft, currency)}`,
                detail: `Щоб устигнути до строку, цього місяця треба ${rough(perMonth, currency)}, а відкладено ${formatMoney(progress.thisMonth, currency)}.`,
                emoji: goal.badge,
                weight: thisMonthLeft / perMonth,
            });
        }
    }

    // 6. Добрий знак: загалом витрачаєш помітно менше, ніж зазвичай на цей день.
    if (todayNumber >= DOWN_MIN_DAY) {
        let current = 0;
        for (const entry of entries) if (isVariableExpense(entry)) current += entry.amount;
        const usual = usualByDay(historyEntries, months, todayNumber, isVariableExpense);
        if (usual !== null && usual > 0 && current <= usual * DOWN_SHARE && usual - current >= threshold(DOWN_MIN_DIFF)) {
            signals.push({
                key: `spending_down:${monthStart}`,
                kind: 'spending_down',
                level: 'good',
                title: 'Витрачаєш менше, ніж зазвичай',
                detail: `${formatMoney(current)} з початку місяця, а зазвичай на цей день ≈ ${rough(usual)} (−${percent(1 - current / usual)}).`,
                emoji: null,
                weight: usual - current,
            });
        }
    }

    const levelOrder: Record<SignalLevel, number> = { danger: 0, warn: 1, good: 2 };
    return signals.sort((a, b) => levelOrder[a.level] - levelOrder[b.level] || b.weight - a.weight);
}

/** Підписки, що ще спишуть до кінця місяця, за категоріями, в основній валюті за сьогоднішнім курсом. */
async function pendingByCategory(today: string): Promise<Map<number, number>> {
    const result = new Map<number, number>();
    const charges = pendingCharges(await listSubscriptions(today), today, monthBounds(today).end);
    for (const { subscription } of charges) {
        if (subscription.categoryId === null) continue;
        let amount = subscription.amount;
        if (subscription.currency !== baseCurrency()) {
            try {
                amount = Math.round(subscription.amount * (await getRate(subscription.currency, today)).rate);
            } catch {
                // Без курсу цю підписку пропускаємо: краще недорахувати, ніж вигадати суму.
                continue;
            }
        }
        result.set(subscription.categoryId, (result.get(subscription.categoryId) ?? 0) + amount);
    }
    return result;
}

/** Активні накопичення з прогресом на сьогодні; внески беремо від початку історії. */
async function loadSavings(today: string, from: string): Promise<NonNullable<SignalsInput['savings']>> {
    const [goals, moves] = await Promise.all([listSavingsGoals(), listSavingsMovesBetween(from, today)]);
    return goals.map((goal) => ({
        goal,
        progress: savingsProgress(
            goal,
            moves.filter((move) => move.goalId === goal.id),
            today,
        ),
    }));
}

/**
 * Сигнали з даних у базі. Прогноз можна передати готовий, щоб не рахувати його вдруге;
 * якщо не передано — порахується тут.
 */
export async function loadMoneySignals(now: Date = new Date(), forecast?: MonthForecast | null): Promise<MoneySignal[]> {
    await loadBaseCurrency();
    const today = localDateKey(now);
    const { start: monthStart } = monthBounds(today);
    const historyEnd = shiftDayKey(monthStart, -1);
    const startDate = parseDayKey(monthStart);
    const historyStart = localDateKey(new Date(startDate.getFullYear(), startDate.getMonth() - HISTORY_MONTHS, 1));

    const [entries, historyEntries, firstDay, categories, pending, monthForecast, savings] = await Promise.all([
        listEntries(monthStart, today),
        listEntries(historyStart, historyEnd),
        firstEntryDay(),
        listCategories('expense'),
        pendingByCategory(today),
        forecast !== undefined ? Promise.resolve(forecast) : loadMonthForecast(now).catch(() => null),
        // Без накопичень решта сигналів однаково корисна.
        loadSavings(today, historyStart).catch(() => []),
    ]);
    return computeSignals({
        today,
        entries,
        historyEntries,
        historyStart,
        historyEnd,
        firstDay,
        categories,
        forecast: monthForecast,
        pendingByCategory: pending,
        savings,
    });
}
