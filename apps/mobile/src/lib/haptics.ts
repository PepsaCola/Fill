import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// Легка вібрація у відповідь на дії. У браузері нічого не робить.
const enabled = Platform.OS === 'ios' || Platform.OS === 'android';

/** Звичайне натискання кнопки. */
export function tapHaptic(): void {
    if (enabled) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Щось вдалося: задачу виконано, подію додано. */
export function successHaptic(): void {
    if (enabled) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** Попередження перед незворотною дією. */
export function warningHaptic(): void {
    if (enabled) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
}