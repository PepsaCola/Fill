import AsyncStorage from '@react-native-async-storage/async-storage';

// Запущений таймер цілі. Зберігаємо час старту, тож таймер іде далі,
// навіть якщо застосунок закрили чи телефон перезавантажився.
const STORAGE_KEY = 'fill.goal-timer.v1';
// Довший за це таймер перед записом перепитуємо: можливо, його забули зупинити.
export const LONG_TIMER_MINUTES = 180;

export type GoalTimer = {
    goalId: number;
    /** Коли запустили, мс. */
    startedAt: number;
};

export async function loadGoalTimer(): Promise<GoalTimer | null> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return null;
        const record = data as Record<string, unknown>;
        if (typeof record.goalId !== 'number' || typeof record.startedAt !== 'number') return null;
        return { goalId: record.goalId, startedAt: record.startedAt };
    } catch {
        return null;
    }
}

export async function startGoalTimer(goalId: number, now = Date.now()): Promise<GoalTimer> {
    const timer = { goalId, startedAt: now };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(timer));
    return timer;
}

export async function clearGoalTimer(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEY);
}

/** Скільки повних хвилин натікало; годинник телефона могли перевести назад — тоді 0. */
export function timerMinutes(timer: GoalTimer, now = Date.now()): number {
    return Math.max(0, Math.round((now - timer.startedAt) / 60000));
}

/** Час таймера як на годиннику: «4:05», «1:02:09». */
export function formatElapsed(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}