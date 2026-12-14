import AsyncStorage from '@react-native-async-storage/async-storage';

/** Налаштування ранкового огляду. За замовчуванням вимкнено. */
export type MorningSettings = {
    enabled: boolean;
    hour: number;
    minute: number;
    /** День останнього огляду (YYYY-MM-DD за місцевим часом), щоб не повторювати його. */
    lastDigestDate: string | null;
};

const STORAGE_KEY = 'fill.morning.v1';

export const DEFAULT_MORNING: MorningSettings = {
    enabled: false,
    hour: 8,
    minute: 0,
    lastDigestDate: null,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : fallback;
}

export async function loadMorningSettings(): Promise<MorningSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_MORNING;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_MORNING;
        const r = data as Record<string, unknown>;
        return {
            enabled: r.enabled === true,
            hour: clampInt(r.hour, 0, 23, DEFAULT_MORNING.hour),
            minute: clampInt(r.minute, 0, 59, DEFAULT_MORNING.minute),
            lastDigestDate: typeof r.lastDigestDate === 'string' ? r.lastDigestDate : null,
        };
    } catch {
        return DEFAULT_MORNING;
    }
}

export async function updateMorningSettings(
    patch: Partial<MorningSettings>,
): Promise<MorningSettings> {
    const next = { ...(await loadMorningSettings()), ...patch };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
}

/** Сьогоднішня дата за місцевим часом у вигляді YYYY-MM-DD. */
export function localDateKey(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

export function formatClock(hour: number, minute: number): string {
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}