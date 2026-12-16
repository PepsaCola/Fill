import AsyncStorage from '@react-native-async-storage/async-storage';

import { BASE_CURRENCY, type Currency } from './money-format';

// Офіційний курс НБУ: відкритий, без ключа. Передаємо лише код валюти й дату.
const NBU_URL = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange';
// Збережені курси, щоб не питати НБУ двічі й мати запас без інтернету.
const STORAGE_KEY = 'fill.exchange-rates.v1';
// Скільки курсів тримати в пам'яті пристрою.
const MAX_CACHED = 300;
// Скільки чекати відповіді НБУ.
const TIMEOUT_MS = 8000;

export type RateResult = {
    /** Скільки гривень за одиницю валюти. */
    rate: number;
    /** За який день курс, YYYY-MM-DD. */
    day: string;
    /** false — курс за інший день, бо свіжий отримати не вдалося. */
    exact: boolean;
};

/** Ключ курсу в пам'яті: «USD:2026-12-15». */
type RateCache = Record<string, number>;

async function loadCache(): Promise<RateCache> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        const data: unknown = raw ? JSON.parse(raw) : null;
        if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
        const cache: RateCache = {};
        for (const [key, value] of Object.entries(data)) {
            if (typeof value === 'number' && value > 0) cache[key] = value;
        }
        return cache;
    } catch {
        return {};
    }
}

async function saveCache(cache: RateCache): Promise<void> {
    // Лишаємо найсвіжіші курси: після коду валюти й двокрапки в ключі йде дата.
    const keys = Object.keys(cache).sort((a, b) => a.slice(4).localeCompare(b.slice(4)));
    const kept = Object.fromEntries(keys.slice(-MAX_CACHED).map((key) => [key, cache[key]]));
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
}

/** Курс НБУ з мережі; null, якщо відповідь не схожа на курс. */
async function fetchNbuRate(currency: Currency, day: string): Promise<number | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const url = `${NBU_URL}?valcode=${currency}&date=${day.replace(/-/g, '')}&json`;
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) return null;
        const data: unknown = await response.json();
        const rate = Array.isArray(data) ? (data[0] as { rate?: unknown } | undefined)?.rate : undefined;
        return typeof rate === 'number' && rate > 0 ? rate : null;
    } finally {
        clearTimeout(timer);
    }
}

/** Збережений курс, найближчий до дня: спершу найсвіжіший до нього, інакше найраніший після. */
function closestCached(cache: RateCache, currency: Currency, day: string): RateResult | null {
    const days = Object.keys(cache)
        .filter((key) => key.startsWith(`${currency}:`))
        .map((key) => key.slice(currency.length + 1))
        .sort();
    if (days.length === 0) return null;
    const before = days.filter((d) => d <= day);
    const chosen = before.length > 0 ? before[before.length - 1] : days[0];
    return { rate: cache[`${currency}:${chosen}`], day: chosen, exact: false };
}

/**
 * Курс валюти до гривні на день (YYYY-MM-DD) за даними НБУ.
 * Без інтернету повертає найсвіжіший збережений курс (exact: false) або кидає помилку.
 */
export async function getRate(currency: Currency, day: string): Promise<RateResult> {
    if (currency === BASE_CURRENCY) return { rate: 1, day, exact: true };
    const cache = await loadCache();
    const key = `${currency}:${day}`;
    if (cache[key]) return { rate: cache[key], day, exact: true };

    try {
        const rate = await fetchNbuRate(currency, day);
        if (rate !== null) {
            cache[key] = rate;
            await saveCache(cache).catch(() => {});
            return { rate, day, exact: true };
        }
    } catch {
        // Немає інтернету чи НБУ не відповів: спробуємо збережений курс.
    }
    const fallback = closestCached(cache, currency, day);
    if (fallback) return fallback;
    throw new Error('rate-unavailable');
}