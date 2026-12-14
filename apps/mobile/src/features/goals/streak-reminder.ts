import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { formatDays } from './goal-progress';
import { getStreak, listGoals } from './goals-repo';

/** Вечірнє нагадування, якщо за день нічого не записано для цілей. За замовчуванням вимкнено. */
export type StreakReminderSettings = {
    enabled: boolean;
    hour: number;
    minute: number;
};

export type StreakReminderResult = 'scheduled' | 'off' | 'no-goals' | 'denied' | 'unsupported';

const STORAGE_KEY = 'fill.streak-reminder.v1';
// Ідентифікатори сповіщень: за префіксом відрізняємо їх від інших нагадувань.
const NOTIFICATION_PREFIX = 'fill-streak-';
// На скільки днів наперед ставити нагадування. Кожен запис у цілях оновлює розклад.
const DAYS_AHEAD = 7;

export const DEFAULT_STREAK_REMINDER: StreakReminderSettings = {
    enabled: false,
    hour: 20,
    minute: 0,
};

/** Позначка в сповіщенні: за нею натискання відкриває вкладку «Цілі». */
export const GOALS_NOTIFICATION_SCREEN = 'goals';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : fallback;
}

export async function loadStreakReminderSettings(): Promise<StreakReminderSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_STREAK_REMINDER;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_STREAK_REMINDER;
        const r = data as Record<string, unknown>;
        return {
            enabled: r.enabled === true,
            hour: clampInt(r.hour, 0, 23, DEFAULT_STREAK_REMINDER.hour),
            minute: clampInt(r.minute, 0, 59, DEFAULT_STREAK_REMINDER.minute),
        };
    } catch {
        return DEFAULT_STREAK_REMINDER;
    }
}

export async function updateStreakReminderSettings(
    patch: Partial<StreakReminderSettings>,
): Promise<StreakReminderSettings> {
    const next = { ...(await loadStreakReminderSettings()), ...patch };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
}

function reminderContent(streakDays: number): Notifications.NotificationContentInput {
    const body = 'Сьогодні ще нічого не записано для цілей. Кілька хвилин, і день зараховано.';
    return {
        title: streakDays > 0 ? `🔥 Серія ${formatDays(streakDays)} під загрозою` : '🔥 Час для цілей',
        body,
        sound: true,
        data: { screen: GOALS_NOTIFICATION_SCREEN },
    };
}

/**
 * Узгоджує вечірні нагадування з цілями: прибирає старі й ставить на наступні дні.
 * На сьогодні нагадування не ставиться, якщо щось уже записано.
 * Викликається під час запуску і після кожної зміни цілей.
 */
export async function syncStreakReminder(now: Date = new Date()): Promise<StreakReminderResult> {
    if (Platform.OS === 'web') return 'unsupported';

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
        scheduled
            .map((n) => n.identifier)
            .filter((id) => id.startsWith(NOTIFICATION_PREFIX))
            .map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
    );

    const settings = await loadStreakReminderSettings();
    if (!settings.enabled) return 'off';

    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return 'denied';

    const [goals, streak] = await Promise.all([listGoals(now), getStreak(now)]);
    if (goals.length === 0) return 'no-goals';

    for (let offset = 0; offset < DAYS_AHEAD; offset += 1) {
        if (offset === 0 && streak.activeToday) continue;
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, settings.hour, settings.minute);
        if (at.getTime() <= now.getTime()) continue;

        // Яка серія буде під загрозою того дня, якщо до нього нічого не записати.
        const streakDays = offset === 0 ? streak.current : offset === 1 && streak.activeToday ? streak.current : 0;
        await Notifications.scheduleNotificationAsync({
            identifier: `${NOTIFICATION_PREFIX}${offset}`,
            content: reminderContent(streakDays),
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
        });
    }
    return 'scheduled';
}

/** Те саме, що syncStreakReminder, але без помилок: для викликів «у фоні» після змін. */
export function refreshStreakReminder(): void {
    syncStreakReminder().catch(() => {});
}

/** Чи веде це сповіщення на вкладку «Цілі». */
export function isGoalsNotification(response: Notifications.NotificationResponse): boolean {
    return response.notification.request.content.data?.screen === GOALS_NOTIFICATION_SCREEN;
}