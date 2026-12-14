import AsyncStorage from '@react-native-async-storage/async-storage';

/** До яких даних користувач дозволив Fill доступ. Усе вимкнено, доки людина сама не ввімкне. */
export type AccessSettings = {
    calendar: boolean;
};

const STORAGE_KEY = 'fill.access.v1';

const DEFAULT_ACCESS: AccessSettings = {
    calendar: false,
};

export async function loadAccess(): Promise<AccessSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_ACCESS;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_ACCESS;
        const record = data as Record<string, unknown>;
        return {
            calendar: record.calendar === true,
        };
    } catch {
        return DEFAULT_ACCESS;
    }
}

export async function updateAccess(patch: Partial<AccessSettings>): Promise<AccessSettings> {
    const next = { ...(await loadAccess()), ...patch };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
}