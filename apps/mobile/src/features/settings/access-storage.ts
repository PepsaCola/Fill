import AsyncStorage from '@react-native-async-storage/async-storage';

import { isUserFromBeforeFinanceChoice } from '@/features/onboarding/onboarding-storage';

/** What data the user has let Fill use. Everything is off until the person turns it on. */
export type AccessSettings = {
    /** Календар Fill у чаті: власні події надсилаються обраному провайдеру ШІ. */
    fillCalendar: boolean;
    /** Календар телефона в чаті: події надсилаються обраному провайдеру ШІ. */
    calendar: boolean;
    /** Події телефона на вкладці «Календар»: лише показ, нікуди не надсилаються. */
    calendarOnScreen: boolean;
    /** Finances in the chat: totals, limits, subscriptions, savings and recent entries are sent to the chosen AI provider. */
    finance: boolean;
};

const STORAGE_KEY = 'fill.access.v1';

const DEFAULT_ACCESS: AccessSettings = {
    fillCalendar: false,
    calendar: false,
    calendarOnScreen: false,
    finance: false,
};

export async function loadAccess(): Promise<AccessSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        const data: unknown = raw ? JSON.parse(raw) : {};
        if (typeof data !== 'object' || data === null) return DEFAULT_ACCESS;
        const record = data as Record<string, unknown>;
        const calendar = record.calendar === true;
        return {
            // Раніше перемикач був один: хто дозволив календар чату, дозволив його і для подій Fill, і для екрана.
            fillCalendar: typeof record.fillCalendar === 'boolean' ? record.fillCalendar : calendar,
            calendar,
            calendarOnScreen:
                typeof record.calendarOnScreen === 'boolean' ? record.calendarOnScreen : calendar,
            // The chat used to see finances without a switch: for those people it keeps working until they turn it off.
            finance: typeof record.finance === 'boolean' ? record.finance : await isUserFromBeforeFinanceChoice(),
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
