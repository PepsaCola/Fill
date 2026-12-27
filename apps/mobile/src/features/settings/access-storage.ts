import AsyncStorage from '@react-native-async-storage/async-storage';

/** До яких даних користувач дозволив Fill доступ. Усе вимкнено, доки людина сама не ввімкне. */
export type AccessSettings = {
    /** Календар Fill у чаті: власні події надсилаються обраному провайдеру ШІ. */
    fillCalendar: boolean;
    /** Календар телефона в чаті: події надсилаються обраному провайдеру ШІ. */
    calendar: boolean;
    /** Події телефона на вкладці «Календар»: лише показ, нікуди не надсилаються. */
    calendarOnScreen: boolean;
};

const STORAGE_KEY = 'fill.access.v1';

const DEFAULT_ACCESS: AccessSettings = {
    fillCalendar: false,
    calendar: false,
    calendarOnScreen: false,
};

export async function loadAccess(): Promise<AccessSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_ACCESS;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_ACCESS;
        const record = data as Record<string, unknown>;
        const calendar = record.calendar === true;
        return {
            // Раніше перемикач був один: хто дозволив календар чату, дозволив його і для подій Fill, і для екрана.
            fillCalendar: typeof record.fillCalendar === 'boolean' ? record.fillCalendar : calendar,
            calendar,
            calendarOnScreen:
                typeof record.calendarOnScreen === 'boolean' ? record.calendarOnScreen : calendar,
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
