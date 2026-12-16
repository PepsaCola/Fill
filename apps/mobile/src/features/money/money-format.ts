/** Витрата чи дохід. */
export type EntryKind = 'expense' | 'income';

export function isEntryKind(value: unknown): value is EntryKind {
    return value === 'expense' || value === 'income';
}

/** Валюти, які можна записувати. Підсумки й бюджети рахуються в гривнях. */
export const CURRENCIES = ['UAH', 'USD', 'EUR', 'PLN', 'GBP'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const BASE_CURRENCY: Currency = 'UAH';

export function isCurrency(value: unknown): value is Currency {
    return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

const CURRENCY_SIGNS: Record<string, string> = { UAH: '₴', USD: '$', EUR: '€', PLN: 'zł', GBP: '£' };

/** Знак валюти: «₴», «$»; для невідомої — її код. */
export function currencySign(currency: string): string {
    return CURRENCY_SIGNS[currency] ?? currency;
}

/** Сума в іншій валюті, переведена в копійки гривні за курсом. */
export function convertToBase(minor: number, rate: number): number {
    return Math.round(minor * rate);
}

/** Курс як текст: 41.2345 → «41,23». */
export function formatRate(rate: number): string {
    return rate.toFixed(2).replace('.', ',');
}

/** Групує тисячі вузьким пробілом: 12 500. */
function groupThousands(value: number): string {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}

/**
 * Сума в копійках як текст: «1 250 ₴», «85,50 ₴».
 * Копійки показуємо лише тоді, коли вони є.
 */
export function formatMoney(minor: number, currency = 'UAH'): string {
    const sign = minor < 0 ? '−' : '';
    const abs = Math.abs(Math.round(minor));
    const whole = Math.floor(abs / 100);
    const cents = abs % 100;
    const number = cents === 0 ? groupThousands(whole) : `${groupThousands(whole)},${String(cents).padStart(2, '0')}`;
    return `${sign}${number} ${currencySign(currency)}`;
}

/**
 * Сума запису для показу: у гривнях або, якщо вводили в іншій валюті, «5 € ≈ 245,80 ₴».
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
    const cleaned = text.replace(/[\s\u00a0\u202f₴$€£]/g, '').replace(',', '.');
    if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
    const minor = Math.round(Number(cleaned) * 100);
    return minor > 0 ? minor : null;
}