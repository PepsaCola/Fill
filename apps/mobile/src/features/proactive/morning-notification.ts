import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { MorningSettings } from './morning-settings';

// Постійний ідентифікатор: так старе сповіщення легко замінити новим.
const MORNING_NOTIFICATION_ID = 'fill-morning-digest';

export type MorningNotificationResult = 'scheduled' | 'off' | 'denied' | 'unsupported';

/** Як показувати сповіщення, коли Fill відкритий. Викликається один раз під час запуску. */
export function configureNotifications(): void {
    if (Platform.OS === 'web') return;
    Notifications.setNotificationHandler({
        handleNotification: async () => ({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: false,
            shouldSetBadge: false,
        }),
    });
}

/** Ставить (або прибирає) щоденне сповіщення відповідно до налаштувань. */
export async function syncMorningNotification(
    settings: MorningSettings,
): Promise<MorningNotificationResult> {
    if (Platform.OS === 'web') return 'unsupported';

    await Notifications.cancelScheduledNotificationAsync(MORNING_NOTIFICATION_ID).catch(() => {});
    if (!settings.enabled) return 'off';

    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
        permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) return 'denied';

    await Notifications.scheduleNotificationAsync({
        identifier: MORNING_NOTIFICATION_ID,
        content: {
            title: 'Доброго ранку ☀️',
            body: 'Fill підготував план на сьогодні. Відкрий, щоб подивитися.',
        },
        trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: settings.hour,
            minute: settings.minute,
        },
    });
    return 'scheduled';
}