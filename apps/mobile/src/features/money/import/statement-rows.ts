import type { EntryKind } from '@/features/money/money-format';

import { type ColumnRole, type StatementLayout, columnDecimalSign, isLayoutReady } from './statement-columns';
import { parseCurrency, parseEntryType, parseStatementAmount, parseStatementDate } from './statement-values';

/** Операція з виписки у валюті картки, ще без переведення в основну. */
export type StatementRow = {
    kind: EntryKind;
    /** Сума в копійках (центах) валюти картки, завжди додатна. */
    amount: number;
    /** Код валюти картки. */
    currency: string;
    /** Сума й валюта самої операції, якщо вона не у валюті картки. */
    original: { amount: number; currency: string } | null;
    day: string;
    at: number;
    description: string;
    mcc: number | null;
    /** Категорія, яку вказав банк. */
    bankCategory: string | null;
    fingerprint: string;
};

export type StatementRows = {
    rows: StatementRow[];
    /** Рядки, схожі на операції, які не вдалося прочитати. */
    skipped: number;
    /** Відхилені й скасовані операції: гроші не списано. */
    declined: number;
};

// Статуси операцій, за якими гроші не списано.
const DECLINED = /відхил|скасов|відмов|відмінен|отклон|отмен|declin|cancel|reject|fail|odrzuc|anulow/i;
const TOTALS = /всього|усього|разом|итого|підсум|оборот|залиш|остат|total|balance|saldo|razem/i;

/** Перетворює таблицю на операції за розкладкою колонок. */
export function parseStatementRows(table: string[][], layout: StatementLayout): StatementRows {
    const result: StatementRows = { rows: [], skipped: 0, declined: 0 };
    if (!isLayoutReady(layout)) return result;

    const { columns, amountMode, dateOrder } = layout;
    const body = table.slice(layout.headerIndex + 1);
    const header = (table[layout.headerIndex] ?? []).join('|');
    const decimals = {
        amount: columnDecimalSign(body, columns.amount),
        debit: columnDecimalSign(body, columns.debit),
        credit: columnDecimalSign(body, columns.credit),
        originalAmount: columnDecimalSign(body, columns.originalAmount),
    };
    // Скільки разів уже трапилася така сама операція: дві однакові покупки за день — це дві покупки.
    const repeats = new Map<string, number>();

    for (const row of body) {
        const cell = (role: ColumnRole) => {
            const index = columns[role];
            return index === null ? '' : (row[index] ?? '').trim();
        };
        const money = (role: keyof typeof decimals) => parseStatementAmount(cell(role), decimals[role]);

        /** Сума зі знаком: мінус — витрата. null — не прочиталася. */
        const readSigned = (): number | null => {
            if (amountMode === 'split') {
                const debit = money('debit');
                const credit = money('credit');
                if (debit === null && credit === null) return null;
                return Math.abs(credit ?? 0) - Math.abs(debit ?? 0);
            }
            const amount = money('amount');
            if (amount === null) return null;
            if (amountMode === 'inverted') return -amount;
            if (amountMode === 'signed') return amount;
            const kind = parseEntryType(cell('type'));
            if (kind === null) return null;
            return kind === 'expense' ? -Math.abs(amount) : Math.abs(amount);
        };

        const date = parseStatementDate(cell('date'), dateOrder, cell('time'));
        const signed = readSigned();
        if (!date || signed === null) {
            // Повторений заголовок сторінки, підсумки й примітки пропускаємо мовчки.
            const isService = row.join('|') === header || (!date && TOTALS.test(row.join(' ')));
            if (!isService && (date || signed !== null)) result.skipped += 1;
            continue;
        }
        if (DECLINED.test(cell('status'))) {
            result.declined += 1;
            continue;
        }
        if (signed === 0) continue;

        const amountCell = cell(amountMode === 'split' ? (signed < 0 ? 'debit' : 'credit') : 'amount');
        const currency = parseCurrency(cell('currency')) ?? parseCurrency(amountCell) ?? layout.currency;
        const originalAmount = money('originalAmount');
        const originalCurrency = parseCurrency(cell('originalCurrency')) ?? parseCurrency(cell('originalAmount'));
        const original =
            originalAmount && originalCurrency && originalCurrency !== currency
                ? { amount: Math.abs(originalAmount), currency: originalCurrency }
                : null;

        const description = cell('description').replace(/\s+/g, ' ');
        const mcc = /^\d{3,4}$/.test(cell('mcc')) ? Number(cell('mcc')) : null;
        const key = `stmt|${date.day}|${date.at}|${currency}|${signed}|${description}`;
        const repeat = repeats.get(key) ?? 0;
        repeats.set(key, repeat + 1);

        result.rows.push({
            kind: signed < 0 ? 'expense' : 'income',
            amount: Math.abs(signed),
            currency,
            original,
            day: date.day,
            at: date.at,
            description,
            mcc,
            bankCategory: cell('category') || null,
            fingerprint: repeat === 0 ? key : `${key}|${repeat}`,
        });
    }
    return result;
}
