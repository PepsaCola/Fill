import AsyncStorage from '@react-native-async-storage/async-storage';

/** Позначка, що знайомство з Fill уже пройдено (або пропущено). */
const STORAGE_KEY = 'fill.onboarding.v1';

export async function isOnboardingDone(): Promise<boolean> {
    try {
        return (await AsyncStorage.getItem(STORAGE_KEY)) === 'done';
    } catch {
        // Не вдалося прочитати: краще не показувати знайомство щоразу.
        return true;
    }
}

export async function markOnboardingDone(): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEY, 'done');
}