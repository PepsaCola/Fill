import { baseCurrency } from '@/features/money/money-format';

import {
    type DateOrder,
    detectDateOrder,
    detectDecimalSign,
    parseCurrency,
    parseEntryType,
    parseStatementAmount,
    parseStatementDate,
    parseTime,
} from './statement-values';

/** Що може означати колонка виписки. */
export const COLUMN_ROLES = [
    'date',
    'time',
    'description',
    // Сума у валюті картки.
    'amount',
    // Окремі колонки списань і надходжень.
    'debit',
    'credit',
    // Витрата це чи надходження, якщо сума без знака.
    'type',
    'currency',
    // Сума й валюта самої операції, якщо вона не у валюті картки.
    'originalAmount',
    'originalCurrency',
    'category',
    'mcc',
    'status',
] as const;
export type ColumnRole = (typeof COLUMN_ROLES)[number];

/** Номер колонки для кожної ролі; null — такої колонки немає. */
export type StatementColumns = Record<ColumnRole, number | null>;

/**
 * Як відрізнити витрату від надходження:
 * signed — витрати з мінусом; inverted — витрати без мінуса, надходження з мінусом;
 * split — окремі колонки; typed — окрема колонка з типом.
 */
export type AmountMode = 'signed' | 'inverted' | 'split' | 'typed';

export type StatementLayout = {
    /** Рядок із назвами колонок; -1, якщо його немає. */
    headerIndex: number;
    columns: StatementColumns;
    amountMode: AmountMode;
    dateOrder: DateOrder;
    /** Валюта сум, коли окремої колонки валюти немає. */
    currency: string;
};

/** Чого Fill не зміг визначити напевно: це варто показати людині. */
export type LayoutDoubt = 'date' | 'amount' | 'signs' | 'description';

export type LayoutGuess = { layout: StatementLayout; doubts: LayoutDoubt[] };

const NO_COLUMNS: StatementColumns = {
    date: null,
    time: null,
    description: null,
    amount: null,
    debit: null,
    credit: null,
    type: null,
    currency: null,
    originalAmount: null,
    originalCurrency: null,
    category: null,
    mcc: null,
    status: null,
};

// Скільки перших рядків переглядаємо в пошуках заголовка й скільки — щоб зрозуміти вміст колонок.
export const HEADER_ROWS = 60;
const SAMPLE_ROWS = 500;
// Яка частка заповнених клітинок має підходити, щоб колонка вважалася датою, сумою тощо.
const MATCH_SHARE = 0.8;

// Числа, які не є сумою операції.
const NOT_AMOUNT = /залиш|остат|баланс|balance|saldo|коміс|комис|кешб|кэшб|cashback|\bfee|prowizj|курс|\brate|ліміт|лимит|limit/;
const AMOUNT = /сум|amount|kwota|betrag|\bvalue/;
const DEBIT = /списан|витрат|расход|дебет|видат|debit|withdraw|paid out|money out|obciąż/;
const CREDIT = /надходж|зарахув|приход|поступл|кредит|credit|deposit|paid in|money in|uznan/;
const CARD = /карт|рахунк|сч[её]т|account|card/;
const OPERATION = /операц|транзакц|оригінал|original|transaction|zlecen/;
const CURRENCY = /валют|currency|walut|währung/;
const DATE = /дата|date|datum|\bdata\b|день/;
const POSTED = /списан|провед|обробк|зарах|post|book|księg|odrzuc|value/;
const TIME = /^час|врем|time|godzin/;
const TYPE = /тип|вид|type|\btyp|напрям|direction|rodzaj|знак/;
const CATEGORY = /категор|categor|kategori/;
const MCC = /mcc|мсс/;
const STATUS = /статус|status|^стан/;
// Від найточнішої назви до запасної.
const DESCRIPTIONS = [
    /опис|деталі|детал|descri|details|opis/,
    /призначен|назначен|purpose|narrative|tytuł|verwendung|коментар|комментар/,
    /merchant|продав|торгов|контрагент|отримувач|одержувач|получател|payee|odbiorca|назва|name/,
];

const normalize = (text: string | undefined) => (text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Скільки знайомих назв є в рядку: так заголовок відрізняється від титулу й даних. */
function headerScore(row: string[]): number {
    const known = [DATE, AMOUNT, DEBIT, CREDIT, CURRENCY, CATEGORY, MCC, TYPE, STATUS, ...DESCRIPTIONS];
    // Довгий текст — це речення з титулу, а не назва колонки.
    const cells = row.map(normalize).filter((cell) => cell && cell.length <= 60);
    return cells.filter((cell) => known.some((pattern) => pattern.test(cell))).length;
}

const isDate = (text: string) =>
    parseStatementDate(text, 'dmy') !== null || parseStatementDate(text, 'mdy') !== null;
const isAmount = (text: string) => parseStatementAmount(text, '.') !== null;

/** Рядок схожий на операцію: є дата й число. */
function isDataRow(row: string[]): boolean {
    return row.some(isDate) && row.some((cell) => !isDate(cell) && isAmount(cell));
}

function findHeader(rows: string[][]): number {
    const firstData = rows.findIndex(isDataRow);
    const limit = Math.min(firstData === -1 ? rows.length : firstData, HEADER_ROWS);
    let best = -1;
    let bestScore = 1;
    for (let i = 0; i < limit; i += 1) {
        const score = headerScore(rows[i]);
        // За однакової оцінки беремо нижчий рядок: він ближче до даних.
        if (score >= bestScore && score > 1) {
            best = i;
            bestScore = score;
        }
    }
    if (best !== -1) return best;
    // Назви незнайомі, наприклад іншою мовою: заголовком вважаємо рядок просто над даними.
    const above = firstData > 0 ? rows[firstData - 1] : undefined;
    return above && above.filter((cell) => cell.trim() !== '').length > 1 ? firstData - 1 : -1;
}

type Column = { index: number; name: string; values: string[] };

function matches(column: Column, test: (value: string) => boolean): boolean {
    const passed = column.values.filter(test).length;
    return passed > 0 && passed >= column.values.length * MATCH_SHARE;
}

/** Вгадує, що означає кожна колонка, за назвами й вмістом. rows — таблиця з readTable. */
export function guessLayout(rows: string[][]): LayoutGuess {
    const headerIndex = findHeader(rows);
    const header = headerIndex === -1 ? [] : rows[headerIndex];
    const body = rows.slice(headerIndex + 1);
    const data = body.filter(isDataRow);
    const sample = (data.length > 0 ? data : body).slice(0, SAMPLE_ROWS);
    const width = Math.max(header.length, ...sample.map((row) => row.length), 0);
    const all: Column[] = Array.from({ length: width }, (_, index) => ({
        index,
        name: normalize(header[index]),
        values: sample.map((row) => (row[index] ?? '').trim()).filter((value) => value !== ''),
    }));

    const columns: StatementColumns = { ...NO_COLUMNS };
    const used = new Set<number>();
    const take = (role: ColumnRole, column: Column | undefined) => {
        if (!column) return;
        columns[role] = column.index;
        used.add(column.index);
    };
    const free = () => all.filter((column) => !used.has(column.index));

    // Дата: спершу день самої операції, а не день, коли банк її провів.
    const dates = all.filter((column) => matches(column, isDate));
    take(
        'date',
        dates.find((column) => DATE.test(column.name) && !POSTED.test(column.name)) ??
            dates.find((column) => DATE.test(column.name)) ??
            dates[0],
    );
    for (const column of dates) used.add(column.index);
    const isPureTime = (value: string) => /^\d{1,2}:\d{2}(:\d{2})?(\s*[ap]\.?m\.?)?$/i.test(value) && parseTime(value) !== null;
    take('time', free().find((column) => matches(column, isPureTime) && (TIME.test(column.name) || !column.name)));

    take('mcc', free().find((column) => MCC.test(column.name)));
    take('status', free().find((column) => STATUS.test(column.name)));
    take('category', free().find((column) => CATEGORY.test(column.name)));

    // Суми.
    const numeric = free().filter((column) => matches(column, isAmount) && !NOT_AMOUNT.test(column.name));
    const debit = numeric.find((column) => DEBIT.test(column.name) && !CREDIT.test(column.name));
    const credit = numeric.find((column) => CREDIT.test(column.name) && !DEBIT.test(column.name));
    let amountMode: AmountMode = 'signed';
    if (debit && credit) {
        amountMode = 'split';
        take('debit', debit);
        take('credit', credit);
    } else {
        const named = numeric.filter((column) => AMOUNT.test(column.name) || DEBIT.test(column.name) || CREDIT.test(column.name));
        const amount =
            named.find((column) => CARD.test(column.name)) ??
            named.find((column) => !OPERATION.test(column.name)) ??
            named[0] ??
            // Назви не допомогли: беремо число з копійками або знаком, а не номер чи код.
            numeric.find((column) => column.values.some((value) => /[.,]\d{1,2}\D*$|^[-−–+]/.test(value)));
        take('amount', amount);
        take('originalAmount', named.find((column) => column !== amount && OPERATION.test(column.name)));
    }

    // Валюта: назва колонки або самі коди в ній.
    const currencies = free().filter(
        (column) =>
            matches(column, (value) => parseCurrency(value) !== null && !/\d/.test(value.replace(/^\d{3}$/, ''))) &&
            (CURRENCY.test(column.name) || !column.name),
    );
    const originalCurrency =
        columns.originalAmount === null
            ? undefined
            : (currencies.find((column) => OPERATION.test(column.name) && !CARD.test(column.name)) ??
              // Єдина «Валюта» одразу за сумою операції стосується саме її.
              currencies.find((column) => column.index === (columns.originalAmount ?? 0) + 1 && !CARD.test(column.name)));
    take('originalCurrency', originalCurrency);
    take('currency', currencies.find((column) => column !== originalCurrency));

    // Знак: мінуси в сумах, інакше колонка типу, інакше лишається спитати людину.
    const doubts: LayoutDoubt[] = [];
    if (columns.amount !== null) {
        const index = columns.amount;
        const values = data.map((row) => (row[index] ?? '').trim());
        const hasSigns = values.some((value) => /^\(|^\D{0,4}[-−–+]|-$/.test(value));
        const types = free().filter((column) => matches(column, (value) => parseEntryType(value) !== null));
        if (!hasSigns) {
            const type =
                // «Тип» або «Дебет/Кредит», інакше колонка з короткими позначками.
                types.find(({ name }) => TYPE.test(name) || (DEBIT.test(name) && CREDIT.test(name))) ??
                types.find((column) => column.values.every((value) => value.length <= 12));
            if (type) {
                amountMode = 'typed';
                take('type', type);
            } else {
                // Жодного мінуса: найімовірніше, у файлі самі витрати.
                amountMode = 'inverted';
                doubts.push('signs');
            }
        }
    }

    // Опис: за назвою, інакше найдовший текст.
    const texts = free().filter((column) => column.values.length > 0 && !matches(column, isAmount));
    const described = DESCRIPTIONS.map((pattern) => texts.find((column) => pattern.test(column.name))).find(Boolean);
    const averageLength = (column: Column) =>
        column.values.reduce((sum, value) => sum + value.length, 0) / column.values.length;
    const longest = [...texts].sort((a, b) => averageLength(b) - averageLength(a))[0];
    take('description', described ?? longest);

    if (columns.date === null) doubts.push('date');
    if (columns.amount === null && columns.debit === null) doubts.push('amount');
    if (columns.description === null) doubts.push('description');

    const dateIndex = columns.date;
    const amountIndex = columns.amount ?? columns.debit;
    return {
        layout: {
            headerIndex,
            columns,
            amountMode,
            dateOrder: detectDateOrder(dateIndex === null ? [] : body.map((row) => row[dateIndex] ?? '')),
            // «Сума в валюті картки (UAH)».
            currency: (amountIndex === null ? null : parseCurrency(header[amountIndex] ?? '')) ?? baseCurrency(),
        },
        doubts,
    };
}

/** Чи вистачає колонок, щоб прочитати операції. */
export function isLayoutReady({ columns, amountMode }: StatementLayout): boolean {
    if (columns.date === null) return false;
    if (amountMode === 'split') return columns.debit !== null || columns.credit !== null;
    return columns.amount !== null && (amountMode !== 'typed' || columns.type !== null);
}

/** Знак дробової частини для колонки з сумами. */
export function columnDecimalSign(rows: string[][], index: number | null) {
    return detectDecimalSign(index === null ? [] : rows.map((row) => row[index] ?? ''));
}
