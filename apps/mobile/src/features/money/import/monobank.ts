import { type Currency, type EntryKind, isCurrency } from '@/features/money/money-format';

import { parseCsv } from './csv';

/** Одна операція з виписки, готова до перегляду перед імпортом. */
export type ImportedRow = {
    kind: EntryKind;
    /** Сума в копійках основної валюти, завжди додатна; знак — у kind. */
    amount: number;
    /** Сума й валюта операції, якщо вона була не в основній валюті. */
    original: { amount: number; currency: Currency } | null;
    /** День операції, YYYY-MM-DD. */
    day: string;
    /** Момент операції за місцевим часом, мс. */
    at: number;
    /** Опис з виписки: магазин, відправник чи отримувач. */
    description: string;
    /** Код категорії продавця (MCC); null, якщо його немає. */
    mcc: number | null;
    /** Категорія, яку вказав сам банк; null, якщо її немає. */
    bankCategory: string | null;
    /**
     * Відбиток операції: за ним повторний імпорт того самого файлу не створить дублів.
     * Банк + час + сума + опис.
     */
    fingerprint: string;
};

export type ParseResult =
    | { ok: true; rows: ImportedRow[]; /** Рядки, які не вдалося прочитати. */ skipped: number }
    | { ok: false; error: string };

// Порядок колонок у виписці monobank.
const COL = { date: 0, details: 1, mcc: 2, amount: 3, originalAmount: 4, currency: 5 } as const;

// Скільки перших рядків переглядаємо в пошуках заголовка.
const HEADER_ROWS = 60;

/** Чи схожий заголовок на виписку monobank: дата, деталі, MCC, сума у валюті картки. */
export function isMonobankHeader(header: string[]): boolean {
    const cell = (i: number) => (header[i] ?? '').toLowerCase();
    return (
        header.length >= 6 &&
        cell(COL.date).startsWith('дата') &&
        cell(COL.details).includes('деталі') &&
        cell(COL.mcc) === 'mcc' &&
        cell(COL.amount).includes('валюті картки')
    );
}

/** «-4507.34» → -450734 копійок; null, якщо це не число (наприклад, «—»). */
function parseAmount(text: string | undefined): number | null {
    const normalized = (text ?? '').trim().replace(/\s/g, '').replace(',', '.');
    if (!/^[-+]?\d+(\.\d+)?$/.test(normalized)) return null;
    return Math.round(Number(normalized) * 100);
}

/** «24.11.2026 15:46:33» → день і момент за місцевим часом. */
function parseDate(text: string | undefined): { day: string; at: number } | null {
    const match = /^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec((text ?? '').trim());
    if (!match) return null;
    const [, dd, mm, yyyy, hh = '0', min = '0', ss = '0'] = match;
    const date = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(min), Number(ss));
    if (date.getDate() !== Number(dd) || date.getMonth() !== Number(mm) - 1) return null;
    return { day: `${yyyy}-${mm}-${dd}`, at: date.getTime() };
}

/** Розбирає CSV-виписку monobank. */
export function parseMonobankCsv(text: string): ParseResult {
    return parseMonobankTable(parseCsv(text, ','));
}

/**
 * Розбирає виписку monobank, уже прочитану як таблицю: з CSV або Excel.
 * Над заголовком може бути титул. Операції з нульовою сумою пропускаються.
 */
export function parseMonobankTable(table: string[][]): ParseResult {
    const headerIndex = table.slice(0, HEADER_ROWS).findIndex(isMonobankHeader);
    if (headerIndex === -1) {
        return { ok: false, error: 'Це не схоже на CSV-виписку monobank.' };
    }
    const lines = table.slice(headerIndex + 1);

    const rows: ImportedRow[] = [];
    let skipped = 0;
    for (const line of lines) {
        const date = parseDate(line[COL.date]);
        const signed = parseAmount(line[COL.amount]);
        if (!date || signed === null) {
            skipped += 1;
            continue;
        }
        if (signed === 0) continue;

        const description = (line[COL.details] ?? '').trim();
        const mcc = Number.parseInt(line[COL.mcc] ?? '', 10);
        const currency = (line[COL.currency] ?? '').trim().toUpperCase();
        const originalAmount = parseAmount(line[COL.originalAmount]);
        const original =
            currency !== 'UAH' && isCurrency(currency) && originalAmount !== null && originalAmount !== 0
                ? { amount: Math.abs(originalAmount), currency }
                : null;

        rows.push({
            kind: signed < 0 ? 'expense' : 'income',
            amount: Math.abs(signed),
            original,
            day: date.day,
            at: date.at,
            description,
            mcc: Number.isFinite(mcc) ? mcc : null,
            bankCategory: null,
            fingerprint: `mono|${(line[COL.date] ?? '').trim()}|${signed}|${description}`,
        });
    }
    return { ok: true, rows, skipped };
}
