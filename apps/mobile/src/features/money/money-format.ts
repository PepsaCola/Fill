/** Витрата чи дохід. */
export type EntryKind = 'expense' | 'income';

export function isEntryKind(value: unknown): value is EntryKind {
    return value === 'expense' || value === 'income';
}

const CURRENCY_SIGNS: Record<string, string> = { UAH: '₴', USD: '$', EUR: '€' };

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
    return `${sign}${number} ${CURRENCY_SIGNS[currency] ?? currency}`;
}

/**
 * Розбирає введену суму («85», «85,5», «1 250.50») у копійки.
 * null, якщо це не додатне число.
 */
export function parseMoney(text: string): number | null {
    const cleaned = text.replace(/[\s\u00a0\u202f₴]/g, '').replace(',', '.');
    if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
    const minor = Math.round(Number(cleaned) * 100);
    return minor > 0 ? minor : null;
}