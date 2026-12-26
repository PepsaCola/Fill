import { getDatabase } from '@/features/db/database';
import { localDateKey } from '@/features/proactive/morning-settings';

import { CURRENCIES, type Currency, baseCurrency, convertToBase, isCurrency } from './money-format';

// Офіційний курс НБУ: відкритий, без ключа. Передаємо лише дату: у відповіді одразу всі валюти.
const NBU_URL = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange';
// НБУ рахує все до гривні, тож інші пари валют виводимо через неї.
const PIVOT: Currency = 'UAH';
// Скільки чекати відповіді НБУ.
const TIMEOUT_MS = 8000;
// Скільки днів питати одночасно.
const PARALLEL = 6;
// Після невдачі показ сум не чекає НБУ щоразу: беремо найближчий збережений курс.
const RETRY_AFTER_MS = 30_000;
// Приблизні курси на 25.12.2026: лише щоб показати суми, коли на пристрої ще немає жодного курсу.
const APPROXIMATE: Record<Currency, number> = { UAH: 1, USD: 44.96, EUR: 48.03, PLN: 10.85, GBP: 57.41 };

export type RateResult = {
    /** Скільки одиниць другої валюти за одиницю першої. */
    rate: number;
    /** За який день курс, YYYY-MM-DD. */
    day: string;
    /** false — курс за інший день, бо свіжий отримати не вдалося. */
    exact: boolean;
};

/** Переводить суму в копійках (центах) за курсом на день. */
export type Convert = (minor: number, currency: string, day: string) => number;

/** Курси до гривні: валюта → день → курс. */
type Rates = Map<Currency, Map<string, number>>;

let ratesPromise: Promise<Rates> | null = null;
let pausedUntil = 0;

async function readRates(): Promise<Rates> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ currency: string; day: string; rate: number }>(
        'SELECT currency, day, rate FROM exchange_rates',
    );
    const rates: Rates = new Map(CURRENCIES.map((currency) => [currency, new Map<string, number>()]));
    for (const { currency, day, rate } of rows) if (isCurrency(currency)) rates.get(currency)?.set(day, rate);
    return rates;
}

/** Збережені курси. З бази читаємо раз, далі тримаємо в пам'яті. */
function loadRates(): Promise<Rates> {
    ratesPromise ??= readRates().catch((error: unknown) => {
        ratesPromise = null;
        throw error;
    });
    return ratesPromise;
}

type DayRate = { day: string; currency: Currency; rate: number };

/** Курси НБУ на день з мережі. Порожньо, якщо НБУ їх ще не оголосив; помилка — немає зв'язку. */
async function fetchDay(day: string): Promise<DayRate[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(`${NBU_URL}?date=${day.replace(/-/g, '')}&json`, { signal: controller.signal });
        if (!response.ok) throw new Error('rate-unavailable');
        const data: unknown = await response.json();
        const found: DayRate[] = [];
        for (const item of Array.isArray(data) ? (data as { cc?: unknown; rate?: unknown }[]) : []) {
            if (isCurrency(item?.cc) && typeof item.rate === 'number' && item.rate > 0) {
                found.push({ day, currency: item.cc, rate: item.rate });
            }
        }
        return found;
    } finally {
        clearTimeout(timer);
    }
}

async function saveRates(rates: Rates, found: DayRate[]): Promise<void> {
    for (const { day, currency, rate } of found) rates.get(currency)?.set(day, rate);
    // Не збереглося — не біда: курси є в пам'яті, а наступного разу спитаємо знову.
    try {
        const db = await getDatabase();
        for (let i = 0; i < found.length; i += 100) {
            const part = found.slice(i, i + 100);
            await db.runAsync(
                `INSERT OR REPLACE INTO exchange_rates (currency, day, rate) VALUES ${part.map(() => '(?, ?, ?)').join(', ')}`,
                ...part.flatMap(({ currency, day, rate }) => [currency, day, rate]),
            );
        }
    } catch {}
}

/** Курс валюти до гривні: на цей день або найближчий збережений — спершу до нього, інакше після. */
function pickRate(rates: Rates, currency: Currency, day: string): RateResult | null {
    if (currency === PIVOT) return { rate: 1, day, exact: true };
    const known = rates.get(currency);
    const exact = known?.get(day);
    if (exact) return { rate: exact, day, exact: true };
    let before: string | null = null;
    let after: string | null = null;
    for (const key of known?.keys() ?? []) {
        if (key <= day) {
            if (before === null || key > before) before = key;
        } else if (after === null || key < after) {
            after = key;
        }
    }
    const chosen = before ?? after;
    return chosen === null ? null : { rate: known?.get(chosen) ?? 0, day: chosen, exact: false };
}

/** Чи є в пам'яті точні курси обох валют на день. */
function hasRates(rates: Rates, currencies: Currency[], day: string): boolean {
    return currencies.every((currency) => pickRate(rates, currency, day)?.exact);
}

/**
 * Курс валюти до основної (або до заданої) на день (YYYY-MM-DD) за даними НБУ.
 * Без інтернету повертає найближчий збережений курс (exact: false) або кидає помилку.
 */
export async function getRate(from: Currency, day: string, to: Currency = baseCurrency()): Promise<RateResult> {
    if (from === to) return { rate: 1, day, exact: true };
    const rates = await loadRates();
    if (!hasRates(rates, [from, to], day)) {
        try {
            await saveRates(rates, await fetchDay(day));
        } catch {
            // Немає інтернету чи НБУ не відповів: спробуємо збережений курс.
        }
    }
    const source = pickRate(rates, from, day);
    const target = pickRate(rates, to, day);
    if (!source || !target) throw new Error('rate-unavailable');
    return {
        rate: source.rate / target.rate,
        day: source.exact ? target.day : source.day,
        exact: source.exact && target.exact,
    };
}

/** Завантажує курси, яких бракує для цих днів. false — не всі вдалося отримати. */
async function fetchMissing(
    rates: Rates,
    days: Map<string, Set<Currency>>,
    onProgress?: (done: number, total: number) => void,
): Promise<boolean> {
    const missing = [...days].filter(([day, currencies]) => !hasRates(rates, [...currencies], day)).map(([day]) => day);
    const total = missing.length;
    if (total === 0) return true;
    const found: DayRate[] = [];
    let done = 0;
    let failed = false;
    const worker = async () => {
        for (let day = missing.pop(); day !== undefined && !failed; day = missing.pop()) {
            try {
                found.push(...(await fetchDay(day)));
                done += 1;
                onProgress?.(done, total);
            } catch {
                failed = true;
            }
        }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    await saveRates(rates, found);
    if (failed) pausedUntil = Date.now() + RETRY_AFTER_MS;
    return !failed;
}

/** Суми, які треба перевести: у якій вони валюті й за який день. */
export type RateNeed = { currency: string; day: string };

/** Які курси потрібні за днями. Для майбутнього дня беремо сьогоднішній курс. */
function groupByDay(needs: RateNeed[], to: Currency, today: string): Map<string, Set<Currency>> {
    const days = new Map<string, Set<Currency>>();
    for (const { currency, day } of needs) {
        if (currency === to || !isCurrency(currency)) continue;
        const key = day > today ? today : day;
        const currencies = days.get(key);
        if (currencies) currencies.add(currency);
        else days.set(key, new Set([currency, to]));
    }
    return days;
}

/** Завчасно завантажує курси, щоб потім суми показувалися одразу. false — не всі вдалося отримати. */
export async function prepareRates(
    needs: RateNeed[],
    to: Currency,
    onProgress?: (done: number, total: number) => void,
): Promise<boolean> {
    const days = groupByDay(needs, to, localDateKey(new Date()));
    return days.size === 0 || fetchMissing(await loadRates(), days, onProgress);
}

/**
 * Готує переведення багатьох сум в основну валюту. Без інтернету бере найближчі збережені курси,
 * тож показ сум ніколи не ламається: точними вони стануть, щойно з'явиться зв'язок.
 */
export async function loadConverter(needs: RateNeed[], to: Currency = baseCurrency()): Promise<Convert> {
    const today = localDateKey(new Date());
    const days = groupByDay(needs, to, today);
    if (days.size === 0) return (minor, currency) => (currency === to ? minor : 0);
    const rates = await loadRates();
    if (Date.now() >= pausedUntil) await fetchMissing(rates, days);

    const cache = new Map<string, number>();
    return (minor, currency, day) => {
        if (currency === to) return minor;
        // Валюта з новішої версії Fill: курсу для неї ця версія не знає.
        if (!isCurrency(currency)) return 0;
        const key = day > today ? today : day;
        let rate = cache.get(currency + key);
        if (rate === undefined) {
            const source = pickRate(rates, currency, key)?.rate ?? APPROXIMATE[currency];
            const target = pickRate(rates, to, key)?.rate ?? APPROXIMATE[to];
            rate = source / target;
            cache.set(currency + key, rate);
        }
        return convertToBase(minor, rate);
    };
}
