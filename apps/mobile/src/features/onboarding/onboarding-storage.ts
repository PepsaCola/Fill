import AsyncStorage from '@react-native-async-storage/async-storage';

/** Позначка, що знайомство з Fill уже пройдено (або пропущено). */
const STORAGE_KEY = 'fill.onboarding.v1';

/** The introduction did not ask about finances in the chat yet. */
const DONE_BEFORE_FINANCE_CHOICE = 'done';
/** The introduction asked whether the chat may see finances. */
const DONE = 'done-2';

export async function isOnboardingDone(): Promise<boolean> {
    try {
        const value = await AsyncStorage.getItem(STORAGE_KEY);
        return value === DONE || value === DONE_BEFORE_FINANCE_CHOICE;
    } catch {
        // Не вдалося прочитати: краще не показувати знайомство щоразу.
        return true;
    }
}

/** Whether the person started to use Fill when finances were always visible to the chat. */
export async function isUserFromBeforeFinanceChoice(): Promise<boolean> {
    return (await AsyncStorage.getItem(STORAGE_KEY)) === DONE_BEFORE_FINANCE_CHOICE;
}

export async function markOnboardingDone(): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEY, DONE);
}
