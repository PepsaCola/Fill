import type { EntryKind } from '@/features/money/money-format';

/** Порядок чисел у даті: 31.12.2026, 12/31/2026 чи 2026-12-31. */
export type DateOrder = 'dmy' | 'mdy' | 'ymd';
export type DecimalSign = ',' | '.';

export type StatementDate = {
    /** YYYY-MM-DD. */
    day: string;
    /** Момент за місцевим часом, мс. */
    at: number;
};

const TIME = /(?:^|[\sT,])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap]\.?m\.?)?/i;

// Назви місяців за першими літерами.
const MONTHS: [RegExp, number][] = [
    [/^(січ|jan)/, 1],
    [/^(лют|feb)/, 2],
    [/^(бер|mar)/, 3],
    [/^(кві|apr)/, 4],
    [/^(тра|may)/, 5],
    [/^(чер|jun)/, 6],
    [/^(лип|jul)/, 7],
    [/^(сер|aug)/, 8],
    [/^(вер|sep)/, 9],
    [/^(жов|oct)/, 10],
    [/^(лис|nov)/, 11],
    [/^(гру|dec)/, 12],
];

const pad = (n: number) => String(n).padStart(2, '0');

type Parts = { first: number; second: number; third: number; yearFirst: boolean };

/** Три числа дати без тлумачення, що з них день, а що місяць. */
function dateParts(text: string): Parts | null {
    const iso = /(?:^|\s)(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?!\d)/.exec(text);
    if (iso) return { first: Number(iso[1]), second: Number(iso[2]), third: Number(iso[3]), yearFirst: true };
    const common = /(?:^|\s)(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?!\d)/.exec(text);
    if (!common) return null;
    const year = Number(common[3]);
    return {
        first: Number(common[1]),
        second: Number(common[2]),
        third: common[3].length === 2 ? 2000 + year : year,
        yearFirst: false,
    };
}

/** «1 грудня 2026», «01 Dec 2026», «Dec 1, 2026». */
function namedDate(text: string): { year: number; month: number; date: number } | null {
    const match = /(\d{1,2})[\s-]+([a-zа-яіїєґ]{3,})\.?,?[\s-]+(\d{4})/i.exec(text);
    const american = match ? null : /([a-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(text);
    const name = (match?.[2] ?? american?.[1] ?? '').toLowerCase();
    const month = MONTHS.find(([pattern]) => pattern.test(name))?.[1];
    if (month === undefined) return null;
    return { year: Number(match?.[3] ?? american?.[3]), month, date: Number(match?.[1] ?? american?.[2]) };
}

/** Година, хвилина й секунда з тексту; null, якщо часу немає. */
export function parseTime(text: string): [number, number, number] | null {
    const match = TIME.exec(text.trim());
    if (!match) return null;
    let hour = Number(match[1]);
    const half = match[4]?.[0].toLowerCase();
    if (half) hour = (hour % 12) + (half === 'p' ? 12 : 0);
    const minute = Number(match[2]);
    const second = Number(match[3] ?? 0);
    return hour < 24 && minute < 60 && second < 60 ? [hour, minute, second] : null;
}

/** Порядок дня й місяця за всіма датами колонки: 12/31/2026 можливе лише в американському записі. */
export function detectDateOrder(values: string[]): DateOrder {
    const parts = values.map(dateParts).filter((item) => item !== null);
    if (parts.length > 0 && parts.every((item) => item.yearFirst)) return 'ymd';
    const common = parts.filter((item) => !item.yearFirst);
    const american = common.some((item) => item.second > 12) && common.every((item) => item.first <= 12);
    return american ? 'mdy' : 'dmy';
}

/** Дата з виписки. timeText — час з окремої колонки, якщо вона є. null — це не дата. */
export function parseStatementDate(text: string, order: DateOrder, timeText = ''): StatementDate | null {
    const value = text.trim();
    // Повний запис із часовим поясом переводимо в місцевий час.
    if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) {
        const moment = new Date(value);
        if (Number.isNaN(moment.getTime())) return null;
        const day = `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
        return { day, at: moment.getTime() };
    }

    const parts = dateParts(value);
    let named = parts ? null : namedDate(value);
    if (parts) {
        if (parts.yearFirst) named = { year: parts.first, month: parts.second, date: parts.third };
        else if (order === 'mdy') named = { year: parts.third, month: parts.first, date: parts.second };
        else named = { year: parts.third, month: parts.second, date: parts.first };
    }
    if (!named || named.year < 1990 || named.year > 2100) return null;

    const [hour, minute, second] = parseTime(value) ?? parseTime(timeText) ?? [0, 0, 0];
    const moment = new Date(named.year, named.month - 1, named.date, hour, minute, second);
    // 31.02 перетворилося б на березень: такої дати немає.
    if (moment.getMonth() !== named.month - 1 || moment.getDate() !== named.date) return null;
    return { day: `${named.year}-${pad(named.month)}-${pad(named.date)}`, at: moment.getTime() };
}

const CURRENCY_NAMES: [RegExp, string][] = [
    [/₴|грн|гривн|^980$/i, 'UAH'],
    [/€|євро|^978$/i, 'EUR'],
    [/zł|злот|^985$/i, 'PLN'],
    [/£|фунт|^826$/i, 'GBP'],
    [/\$|долар|^840$/i, 'USD'],
];

/** Код валюти: «UAH», «грн», «₴», «980» → UAH. Невідому валюту повертаємо її кодом. null — валюти немає. */
export function parseCurrency(text: string): string | null {
    const value = text.trim();
    if (!value) return null;
    const code = /(?:^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])/.exec(value)?.[1];
    if (code) return code;
    return CURRENCY_NAMES.find(([pattern]) => pattern.test(value))?.[1] ?? null;
}

/** Сума без пробілів, апострофів, валюти й дужок: «(1 234,50 грн)» → «-1234,50». */
function cleanAmount(text: string): string | null {
    let value = text
        .trim()
        .replace(/[−–—]/g, '-')
        .replace(/[\s'’`]/g, '')
        .replace(/^([-+(]?)(?:[A-Z]{3}|[₴$€£])/, '$1')
        .replace(/(?:[A-Z]{3}|грн\.?|zł|[₴$€£])([-)]?)$/i, '$1');
    if (/^\(.+\)$/.test(value)) value = `-${value.slice(1, -1)}`;
    if (/^[\d.,]+-$/.test(value)) value = `-${value.slice(0, -1)}`;
    return /^[-+]?[$€£₴]?(?=[\d.,]*\d)[\d.,]+$/.test(value) ? value.replace(/[$€£₴]/, '') : null;
}

/** Що в цій колонці відділяє копійки: кома («1.234,50») чи крапка («1,234.50»). */
export function detectDecimalSign(values: string[]): DecimalSign {
    let commas = 0;
    let dots = 0;
    for (const item of values) {
        const value = cleanAmount(item) ?? '';
        const sign = /([.,])\d{1,2}$/.exec(value)?.[1] ?? /,.*(\.)\d+$|\..*(,)\d+$/.exec(value)?.slice(1).find(Boolean);
        if (sign === ',') commas += 1;
        if (sign === '.') dots += 1;
    }
    return commas > dots ? ',' : '.';
}

/** Сума з виписки в копійках разом зі знаком. null — це не сума. */
export function parseStatementAmount(text: string, decimal: DecimalSign): number | null {
    const value = cleanAmount(text);
    if (value === null) return null;
    const thousands = decimal === ',' ? '.' : ',';
    let number = value.split(thousands).join('');
    // «1.234.567»: якщо знак трапився кілька разів, він відділяє тисячі.
    if (number.split(decimal).length > 2) number = number.split(decimal).join('');
    const amount = Number(number.replace(decimal, '.'));
    if (!Number.isFinite(amount)) return null;
    return Math.sign(amount) * Math.round(Math.abs(amount) * 100) || 0;
}

const INCOME_TYPE =
    /^(\+|c|cr|кт|кредит|credit)$|зарах|надход|дохід|доход|поповн|приход|поступ|повернен|возврат|przychodz|uznan|deposit|refund|income|incoming|top-?up/i;
const EXPENSE_TYPE =
    /^(-|−|d|dr|дт|дебет|debit)$|списан|витрат|расход|оплат|покупк|купівл|зняття|видат|wychodz|obciąż|purchase|payment|withdraw|expense|outgoing/i;

/** Витрата чи надходження за текстом у колонці типу; null, якщо незрозуміло. */
export function parseEntryType(text: string): EntryKind | null {
    const value = text.trim();
    // Спершу надходження: «Повернення оплати» — це не витрата.
    if (INCOME_TYPE.test(value)) return 'income';
    return EXPENSE_TYPE.test(value) ? 'expense' : null;
}