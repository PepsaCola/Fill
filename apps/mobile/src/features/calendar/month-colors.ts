import AsyncStorage from '@react-native-async-storage/async-storage';

// How the month looks is a matter of the screen, so the choice stays on the device and is not synced.
const STORAGE_KEY = 'fill.calendar.colors.v1';

/** Whether dots use calendar colors (default) or one color for all events. */
export async function loadMonthColors(): Promise<boolean> {
    try {
        return (await AsyncStorage.getItem(STORAGE_KEY)) !== 'off';
    } catch {
        return true;
    }
}

export async function saveMonthColors(isOn: boolean): Promise<void> {
    if (isOn) await AsyncStorage.removeItem(STORAGE_KEY);
    else await AsyncStorage.setItem(STORAGE_KEY, 'off');
}
