import AsyncStorage from '@react-native-async-storage/async-storage';

import { localDateKey } from '@/features/proactive/morning-settings';

import { monthBounds } from './money-forecast';

const STORAGE_KEY = 'fill.money-signals.v1';
// Більше сигналів за місяць не буває; запас, щоб сховище не росло без меж.
const MAX_KEYS = 50;

/** Сховані сигнали поточного місяця. З новим місяцем список починається з нуля. */
type Stored = {
    month: string;
    keys: string[];
};

async function load(month: string): Promise<string[]> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return [];
        const r = data as Record<string, unknown>;
        if (r.month !== month || !Array.isArray(r.keys)) return [];
        return r.keys.filter((key): key is string => typeof key === 'string');
    } catch {
        return [];
    }
}

/** Ключі сигналів, які сховано цього місяця. */
export async function loadDismissedSignals(now: Date = new Date()): Promise<Set<string>> {
    return new Set(await load(monthBounds(localDateKey(now)).start));
}

/** Ховає сигнал до кінця місяця. */
export async function dismissSignal(key: string, now: Date = new Date()): Promise<void> {
    const month = monthBounds(localDateKey(now)).start;
    const keys = await load(month);
    if (keys.includes(key)) return;
    const stored: Stored = { month, keys: [...keys, key].slice(-MAX_KEYS) };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
}