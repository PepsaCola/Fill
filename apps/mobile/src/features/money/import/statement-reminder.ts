import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/** Нагадування першого числа завантажити виписку за минулий місяць. За замовчуванням вимкнено. */
export type StatementReminderSettings = {
    enabled: boolean;
    hour: number;
    minute: number;
};

export type StatementReminderResult = 'scheduled' | 'off' | 'denied' | 'unsupported';

const STORAGE_KEY = 'fill.statement-reminder.v1';
// Постійний ідентифікатор: так старе нагадування легко замінити новим.
const NOTIFICATION_ID = 'fill-statement-reminder';
// Нагадуємо першого числа: виписка за минулий місяць уже повна.
const DAY_OF_MONTH = 1;

export const DEFAULT_STATEMENT_REMINDER: StatementReminderSettings = {
    enabled: false,
    hour: 10,
    minute: 0,
};

/** Позначка в сповіщенні: за нею натискання відкриває екран імпорту. */
export const STATEMENT_NOTIFICATION_SCREEN = 'money-import';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : fallback;
}

export async function loadStatementReminderSettings(): Promise<StatementReminderSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_STATEMENT_REMINDER;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_STATEMENT_REMINDER;
        const r = data as Record<string, unknown>;
        return {
            enabled: r.enabled === true,
            hour: clampInt(r.hour, 0, 23, DEFAULT_STATEMENT_REMINDER.hour),
            minute: clampInt(r.minute, 0, 59, DEFAULT_STATEMENT_REMINDER.minute),
        };
    } catch {
        return DEFAULT_STATEMENT_REMINDER;
    }
}

export async function updateStatementReminderSettings(
    patch: Partial<StatementReminderSettings>,
): Promise<StatementReminderSettings> {
    const next = { ...(await loadStatementReminderSettings()), ...patch };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
}

/** Ставить (або прибирає) щомісячне нагадування відповідно до налаштувань. */
export async function syncStatementReminder(): Promise<StatementReminderResult> {
    if (Platform.OS === 'web') return 'unsupported';

    await Notifications.cancelScheduledNotificationAsync(NOTIFICATION_ID).catch(() => {});
    const settings = await loadStatementReminderSettings();
    if (!settings.enabled) return 'off';

    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return 'denied';

    await Notifications.scheduleNotificationAsync({
        identifier: NOTIFICATION_ID,
        content: {
            title: 'Час завантажити виписку',
            body: 'Новий місяць: імпортуй виписку з банку за минулий, щоб у «Фінансах» були всі витрати. Якщо банків кілька — з кожного.',
            sound: true,
            data: { screen: STATEMENT_NOTIFICATION_SCREEN },
        },
        trigger: {
            type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
            day: DAY_OF_MONTH,
            hour: settings.hour,
            minute: settings.minute,
        },
    });
    return 'scheduled';
}

/** Чи веде це сповіщення на екран імпорту виписки. */
export function isStatementNotification(response: Notifications.NotificationResponse): boolean {
    return response.notification.request.content.data?.screen === STATEMENT_NOTIFICATION_SCREEN;
}