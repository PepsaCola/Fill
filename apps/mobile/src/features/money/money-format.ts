/** Витрата чи дохід. */
export type EntryKind = 'expense' | 'income';

export function isEntryKind(value: unknown): value is EntryKind {
    return value === 'expense' || value === 'income';
}

/** Валюти, які знає Fill: у них можна записувати й рахувати підсумки. */
export const CURRENCIES = ['UAH', 'USD', 'EUR', 'PLN', 'GBP'] as const;
export type Currency = (typeof CURRENCIES)[number];
/** Основна валюта, доки людина не вибрала іншу. */
export const DEFAULT_CURRENCY: Currency = 'UAH';

// Основна валюта: у ній підсумки, ліміти й прогноз. null — ще не прочитано з бази (див. base-currency.ts).
let base: Currency | null = null;
const listeners = new Set<() => void>();

/** Основна валюта людини. */
export function baseCurrency(): Currency {
    return base ?? DEFAULT_CURRENCY;
}

/** Основна валюта або null, якщо її ще не прочитано з бази. */
export function knownBaseCurrency(): Currency | null {
    return base;
}

/** Запам'ятовує основну валюту для розрахунків. Щоб змінити її назавжди, є changeBaseCurrency. */
export function applyBaseCurrency(currency: Currency): void {
    if (currency === base) return;
    base = currency;
    for (const listener of listeners) listener();
}

export function subscribeToBaseCurrency(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function isCurrency(value: unknown): value is Currency {
    return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

/** Назви валют: для списку й у реченні «сума в …». */
export const CURRENCY_NAMES: Record<Currency, { title: string; inWords: string }> = {
    UAH: { title: 'Гривня', inWords: 'гривнях' },
    USD: { title: 'Долар США', inWords: 'доларах США' },
    EUR: { title: 'Євро', inWords: 'євро' },
    PLN: { title: 'Злотий', inWords: 'злотих' },
    GBP: { title: 'Фунт', inWords: 'фунтах' },
};

const CURRENCY_SIGNS: Record<string, string> = { UAH: '₴', USD: '$', EUR: '€', PLN: 'zł', GBP: '£' };

/** Знак валюти: «₴», «$»; для невідомої — її код. */
export function currencySign(currency: string): string {
    return CURRENCY_SIGNS[currency] ?? currency;
}

/** Сума в копійках (центах), переведена в іншу валюту за курсом. */
export function convertToBase(minor: number, rate: number): number {
    return Math.round(minor * rate);
}

// Скільки приблизно одиниць валюти в одній гривні: для порогів «дрібна сума» точність не потрібна.
const PER_HRYVNIA: Record<Currency, number> = { UAH: 1, USD: 0.025, EUR: 0.02, PLN: 0.1, GBP: 0.02 };

/** Поріг, заданий у гривнях, приблизно в іншій валюті, у її копійках: 100 ₴ → 10 zł. */
export function threshold(hryvnias: number, currency: string = baseCurrency()): number {
    return Math.round(hryvnias * 100 * (isCurrency(currency) ? PER_HRYVNIA[currency] : 1));
}

/** Курс як текст: 41.2345 → «41,23», а малий — точніше: 0.020812 → «0,0208». */
export function formatRate(rate: number): string {
    return (rate < 1 ? rate.toPrecision(3) : rate.toFixed(2)).replace('.', ',');
}

/** Групує тисячі вузьким пробілом: 12 500. */
function groupThousands(value: number): string {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}

/**
 * Сума в копійках як текст: «1 250 ₴», «85,50 ₴».
 * Копійки показуємо лише тоді, коли вони є. Без валюти — в основній.
 */
export function formatMoney(minor: number, currency: string = baseCurrency()): string {
    const sign = minor < 0 ? '−' : '';
    const abs = Math.abs(Math.round(minor));
    const whole = Math.floor(abs / 100);
    const cents = abs % 100;
    const number = cents === 0 ? groupThousands(whole) : `${groupThousands(whole)},${String(cents).padStart(2, '0')}`;
    return `${sign}${number} ${currencySign(currency)}`;
}

/**
 * Сума запису для показу: в основній валюті або, якщо вводили в іншій, «5 € ≈ 245,80 ₴».
 */
export function formatEntryAmount(entry: {
    amount: number;
    currency: string;
    original: { amount: number; currency: string } | null;
}): string {
    if (!entry.original) return formatMoney(entry.amount, entry.currency);
    return `${formatMoney(entry.original.amount, entry.original.currency)} ≈ ${formatMoney(entry.amount, entry.currency)}`;
}

/**
 * Розбирає введену суму («85», «85,5», «1 250.50») у копійки.
 * null, якщо це не додатне число.
 */
export function parseMoney(text: string): number | null {
    const cleaned = text.replace(/[\s\u00a0\u202f₴$€£]|zł/gi, '').replace(',', '.');
    if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
    const minor = Math.round(Number(cleaned) * 100);
    return minor > 0 ? minor : null;
}