import AsyncStorage from '@react-native-async-storage/async-storage';

// Phone calendar ids differ on every device, so the list stays on the device and is not synced.
const STORAGE_KEY = 'fill.calendar.hidden.v1';

/** Ids of phone calendars hidden from Fill: from the tab, from the calendar picker and from the AI. */
export async function loadHiddenCalendars(): Promise<Set<string>> {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    try {
        const ids: unknown = JSON.parse(raw);
        return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []);
    } catch {
        return new Set();
    }
}

let queue: Promise<void> = Promise.resolve();

/** Hides a calendar or shows it again. Calls run one by one, so quick taps do not overwrite each other. */
export function setCalendarHidden(id: string, isHidden: boolean): Promise<void> {
    const run = queue.then(async () => {
        const hidden = await loadHiddenCalendars();
        if (isHidden) hidden.add(id);
        else hidden.delete(id);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([...hidden]));
    });
    queue = run.catch(() => {});
    return run;
}
