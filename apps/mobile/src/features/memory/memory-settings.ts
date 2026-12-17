import AsyncStorage from '@react-native-async-storage/async-storage';

/** Чи може Fill пам'ятати факти про користувача між чатами. За замовчуванням увімкнено. */
export type MemorySettings = {
    enabled: boolean;
};

const STORAGE_KEY = 'fill.memory.v1';

export const DEFAULT_MEMORY_SETTINGS: MemorySettings = { enabled: true };

export async function loadMemorySettings(): Promise<MemorySettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_MEMORY_SETTINGS;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_MEMORY_SETTINGS;
        const r = data as Record<string, unknown>;
        return { enabled: r.enabled !== false };
    } catch {
        return DEFAULT_MEMORY_SETTINGS;
    }
}

export async function updateMemorySettings(patch: Partial<MemorySettings>): Promise<MemorySettings> {
    const next = { ...(await loadMemorySettings()), ...patch };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
}