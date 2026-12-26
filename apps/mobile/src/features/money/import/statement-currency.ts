import { loadBaseCurrency } from '@/features/money/base-currency';
import { getRate, prepareRates } from '@/features/money/exchange-rates';
import { type Currency, convertToBase, isCurrency } from '@/features/money/money-format';

import type { ImportedRow } from './monobank';
import type { StatementRow } from './statement-rows';

export type ConvertedRows = {
    rows: ImportedRow[];
    /** Операції, які не вдалося перевести в основну валюту: невідома валюта або немає курсу. */
    unconverted: number;
};

type Rate = (currency: string, day: string) => Promise<number | null>;

/** Курс НБУ на день. Якщо НБУ не відповів, далі не чекаємо його для кожного дня окремо. */
function createRates(): Rate {
    const known = new Map<string, number | null>();
    const fallback = new Map<string, number | null>();
    return async (currency, day) => {
        if (!isCurrency(currency)) return null;
        const offline = fallback.get(currency);
        if (offline !== undefined) return offline;
        const key = `${currency}:${day}`;
        const saved = known.get(key);
        if (saved !== undefined) return saved;
        try {
            const result = await getRate(currency, day);
            if (!result.exact) fallback.set(currency, result.rate);
            known.set(key, result.rate);
            return result.rate;
        } catch {
            fallback.set(currency, null);
            return null;
        }
    };
}

async function convert(row: StatementRow, base: Currency, rate: Rate): Promise<ImportedRow | null> {
    const { currency, original, ...rest } = row;
    if (currency === base) {
        const known = original && isCurrency(original.currency) ? { amount: original.amount, currency: original.currency } : null;
        return { ...rest, original: known };
    }
    if (!isCurrency(currency)) return null;
    const card = { amount: row.amount, currency };
    // Картка в іншій валюті, а покупка в основній: точна сума вже є у виписці.
    if (original?.currency === base) return { ...rest, amount: original.amount, original: card };
    const value = await rate(currency, row.day);
    const amount = value === null ? 0 : convertToBase(row.amount, value);
    return amount > 0 ? { ...rest, amount, original: card } : null;
}

/** Переводить операції в основну валюту за курсом НБУ на день операції. Виписки в ній самій мережі не потребують. */
export async function toImportedRows(statement: StatementRow[]): Promise<ConvertedRows> {
    const base = await loadBaseCurrency();
    // Курси за всі дні одразу: по одному на довгій виписці було б довго.
    await prepareRates(statement.filter((row) => row.original?.currency !== base), base);
    const rate = createRates();
    const rows: ImportedRow[] = [];
    for (const row of statement) {
        const converted = await convert(row, base, rate);
        if (converted) rows.push(converted);
    }
    return { rows, unconverted: statement.length - rows.length };
}
