import AsyncStorage from '@react-native-async-storage/async-storage';

import {
    type AmountMode,
    COLUMN_ROLES,
    HEADER_ROWS,
    type StatementColumns,
    type StatementLayout,
    isLayoutReady,
} from './statement-columns';
import type { DateOrder } from './statement-values';

// Підтверджені розкладки колонок: наступна виписка того самого банку відкриється без запитань.
// Зберігаємо лише назви й номери колонок, без самих операцій.
const STORAGE_KEY = 'fill.statement-formats.v1';
const MAX_FORMATS = 20;

const AMOUNT_MODES: AmountMode[] = ['signed', 'inverted', 'split', 'typed'];
const DATE_ORDERS: DateOrder[] = ['dmy', 'mdy', 'ymd'];

type SavedFormat = {
    /** Назви колонок підряд: за ними впізнаємо формат. */
    key: string;
    layout: Omit<StatementLayout, 'headerIndex'>;
};

function headerKey(row: string[]): string {
    const names = row.map((cell) => cell.toLowerCase().replace(/\s+/g, ' ').trim());
    while (names.length > 0 && names[names.length - 1] === '') names.pop();
    return names.join('|');
}

function parseColumns(value: unknown): StatementColumns | null {
    if (typeof value !== 'object' || value === null) return null;
    const data = value as Record<string, unknown>;
    const entries = COLUMN_ROLES.map((role) => {
        const index = data[role];
        return [role, typeof index === 'number' && Number.isInteger(index) && index >= 0 ? index : null] as const;
    });
    return Object.fromEntries(entries) as StatementColumns;
}

function parseFormat(value: unknown): SavedFormat | null {
    if (typeof value !== 'object' || value === null) return null;
    const { key, layout } = value as { key?: unknown; layout?: Record<string, unknown> | null };
    if (typeof key !== 'string' || !key || typeof layout !== 'object' || layout === null) return null;
    const columns = parseColumns(layout.columns);
    const amountMode = AMOUNT_MODES.find((mode) => mode === layout.amountMode);
    const dateOrder = DATE_ORDERS.find((order) => order === layout.dateOrder);
    if (!columns || !amountMode || !dateOrder || typeof layout.currency !== 'string') return null;
    return { key, layout: { columns, amountMode, dateOrder, currency: layout.currency } };
}

async function loadFormats(): Promise<SavedFormat[]> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        const data: unknown = raw ? JSON.parse(raw) : null;
        return Array.isArray(data) ? data.map(parseFormat).filter((format) => format !== null) : [];
    } catch {
        return [];
    }
}

/** Розкладка, яку раніше підтвердили для таблиці з такими самими колонками; null — такої ще не було. */
export async function findStatementFormat(table: string[][]): Promise<StatementLayout | null> {
    const formats = await loadFormats();
    if (formats.length === 0) return null;
    const keys = table.slice(0, HEADER_ROWS).map(headerKey);
    for (const { key, layout } of formats) {
        const headerIndex = keys.indexOf(key);
        const found = { ...layout, headerIndex };
        if (headerIndex !== -1 && isLayoutReady(found)) return found;
    }
    return null;
}

/** Запам'ятовує підтверджену розкладку. Таблицю без назв колонок упізнати не вийде, тому її не зберігаємо. */
export async function saveStatementFormat(table: string[][], layout: StatementLayout): Promise<void> {
    const { headerIndex, ...rest } = layout;
    const key = headerIndex === -1 ? '' : headerKey(table[headerIndex] ?? []);
    if (!key) return;
    const others = (await loadFormats()).filter((format) => format.key !== key);
    const next: SavedFormat[] = [{ key, layout: rest }, ...others].slice(0, MAX_FORMATS);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}