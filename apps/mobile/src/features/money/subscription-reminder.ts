import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { shiftDayKey } from '@/features/goals/goal-progress';
import { localDateKey } from '@/features/proactive/morning-settings';
import { parseDayKey } from '@/lib/day-key';

import { formatMoney } from './money-format';
import { type Subscription, listSubscriptions, nextChargeDay } from './subscriptions';

/** За скільки днів до списання нагадувати: у сам день, за день чи за три. */
export type ReminderLead = 0 | 1 | 3;

export const REMINDER_LEADS: ReminderLead[] = [0, 1, 3];

/** Нагадування перед списанням підписки. За замовчуванням вимкнено. */
export type SubscriptionReminderSettings = {
    enabled: boolean;
    daysBefore: ReminderLead;
    hour: number;
    minute: number;
};

export type SubscriptionReminderResult = 'scheduled' | 'off' | 'no-subscriptions' | 'denied' | 'unsupported';

const STORAGE_KEY = 'fill.subscription-reminder.v1';
// Ідентифікатори сповіщень: за префіксом відрізняємо їх від інших нагадувань.
const NOTIFICATION_PREFIX = 'fill-subscription-';
// На скільки днів уперед ставимо нагадування. Розклад оновлюється під час кожного відкриття застосунку.
const HORIZON_DAYS = 45;
// iPhone тримає лише 64 заплановані сповіщення на застосунок, а місце потрібне й задачам.
const MAX_NOTIFICATIONS = 10;
// Скільки підписок назвати в одному сповіщенні; решта — «і ще N».
const MAX_NAMES = 3;

export const DEFAULT_SUBSCRIPTION_REMINDER: SubscriptionReminderSettings = {
    enabled: false,
    daysBefore: 1,
    hour: 10,
    minute: 0,
};

/** Позначка в сповіщенні: за нею натискання відкриває «Гроші» → «Підписки». */
export const SUBSCRIPTIONS_NOTIFICATION_SCREEN = 'subscriptions';

function isReminderLead(value: unknown): value is ReminderLead {
    return value === 0 || value === 1 || value === 3;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export async function loadSubscriptionReminderSettings(): Promise<SubscriptionReminderSettings> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_SUBSCRIPTION_REMINDER;
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_SUBSCRIPTION_REMINDER;
        const r = data as Record<string, unknown>;
        return {
            enabled: r.enabled === true,
            daysBefore: isReminderLead(r.daysBefore) ? r.daysBefore : DEFAULT_SUBSCRIPTION_REMINDER.daysBefore,
            hour: clampInt(r.hour, 0, 23, DEFAULT_SUBSCRIPTION_REMINDER.hour),
            minute: clampInt(r.minute, 0, 59, DEFAULT_SUBSCRIPTION_REMINDER.minute),
        };
    } catch {
        return DEFAULT_SUBSCRIPTION_REMINDER;
    }
}

export async function updateSubscriptionReminderSettings(
    patch: Partial<SubscriptionReminderSettings>,
): Promise<SubscriptionReminderSettings> {
    const next = { ...(await loadSubscriptionReminderSettings()), ...patch };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
}

/** «у день списання», «за день до списання», «за 3 дні до списання». */
export function leadPhrase(daysBefore: ReminderLead): string {
    if (daysBefore === 0) return 'у день списання';
    return daysBefore === 1 ? 'за день до списання' : 'за 3 дні до списання';
}

/** Коротко для кнопок вибору: «У день», «За день», «За 3 дні». */
export function leadLabel(daysBefore: ReminderLead): string {
    if (daysBefore === 0) return 'У день';
    return daysBefore === 1 ? 'За день' : 'За 3 дні';
}

/** Одне заплановане сповіщення. */
export type PlannedReminder = {
    /** День списання, YYYY-MM-DD: з нього складається ідентифікатор сповіщення. */
    chargeDay: string;
    at: Date;
    title: string;
    body: string;
};

/** «Завтра спишуть», «Сьогодні спишуть», «Через 3 дні спишуть». */
function whenWord(daysBefore: ReminderLead): string {
    if (daysBefore === 0) return 'Сьогодні';
    return daysBefore === 1 ? 'Завтра' : 'Через 3 дні';
}

/** «2 підписки», «5 підписок», «21 підписка». */
function subscriptionsPhrase(count: number): string {
    const tens = count % 100;
    const last = count % 10;
    if (tens >= 11 && tens <= 14) return `${count} підписок`;
    if (last === 1) return `${count} підписка`;
    if (last >= 2 && last <= 4) return `${count} підписки`;
    return `${count} підписок`;
}

/**
 * Розклад нагадувань: по одному сповіщенню на день списання, де названо всі підписки того дня.
 * Минулі моменти пропускає; бере найближчі, не більше MAX_NOTIFICATIONS.
 */
export function planSubscriptionReminders(
    subscriptions: Pick<Subscription, 'title' | 'amount' | 'currency' | 'period' | 'startDay'>[],
    settings: Pick<SubscriptionReminderSettings, 'daysBefore' | 'hour' | 'minute'>,
    now: Date,
): PlannedReminder[] {
    const today = localDateKey(now);
    const horizon = shiftDayKey(today, HORIZON_DAYS);
    const byDay = new Map<string, typeof subscriptions>();
    for (const subscription of subscriptions) {
        // Перше списання, про яке ще можна нагадати вчасно, і всі наступні до горизонту.
        let day = nextChargeDay(subscription.startDay, subscription.period, today);
        for (let n = 1; day <= horizon && n <= 60; n += 1) {
            const list = byDay.get(day);
            if (list) list.push(subscription);
            else byDay.set(day, [subscription]);
            day = nextChargeDay(subscription.startDay, subscription.period, shiftDayKey(day, 1));
        }
    }

    const planned: PlannedReminder[] = [];
    for (const day of [...byDay.keys()].sort()) {
        const remindDay = parseDayKey(shiftDayKey(day, -settings.daysBefore));
        const at = new Date(
            remindDay.getFullYear(),
            remindDay.getMonth(),
            remindDay.getDate(),
            settings.hour,
            settings.minute,
        );
        if (at.getTime() <= now.getTime()) continue;
        const list = [...(byDay.get(day) ?? [])].sort((a, b) => a.title.localeCompare(b.title, 'uk-UA'));
        const names = list.slice(0, MAX_NAMES).map((item) => `${item.title} — ${formatMoney(item.amount, item.currency)}`);
        const rest = list.length - names.length;
        const title =
            list.length === 1
                ? `${whenWord(settings.daysBefore)} спишуть ${list[0].title}`
                : `${whenWord(settings.daysBefore)} спишуть ${subscriptionsPhrase(list.length)}`;
        const body = `${names.join(', ')}${rest > 0 ? ` і ще ${rest}` : ''}. Якщо вже не користуєшся, саме час скасувати.`;
        planned.push({ chargeDay: day, at, title, body });
        if (planned.length >= MAX_NOTIFICATIONS) break;
    }
    return planned;
}

/**
 * Узгоджує нагадування з підписками: прибирає старі й ставить на найближчі списання.
 * Викликається під час запуску, повернення в застосунок і після змін підписок.
 */
export async function syncSubscriptionReminders(now: Date = new Date()): Promise<SubscriptionReminderResult> {
    if (Platform.OS === 'web') return 'unsupported';

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
        scheduled
            .map((n) => n.identifier)
            .filter((id) => id.startsWith(NOTIFICATION_PREFIX))
            .map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
    );

    const settings = await loadSubscriptionReminderSettings();
    if (!settings.enabled) return 'off';

    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return 'denied';

    const subscriptions = await listSubscriptions(localDateKey(now));
    if (subscriptions.length === 0) return 'no-subscriptions';

    for (const reminder of planSubscriptionReminders(subscriptions, settings, now)) {
        await Notifications.scheduleNotificationAsync({
            identifier: `${NOTIFICATION_PREFIX}${reminder.chargeDay}`,
            content: {
                title: reminder.title,
                body: reminder.body,
                sound: true,
                data: { screen: SUBSCRIPTIONS_NOTIFICATION_SCREEN },
            },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.at },
        });
    }
    return 'scheduled';
}

/** Те саме, що syncSubscriptionReminders, але без помилок: для викликів «у фоні» після змін. */
export function refreshSubscriptionReminders(): void {
    syncSubscriptionReminders().catch(() => {});
}

/** Чи веде це сповіщення до підписок. */
export function isSubscriptionNotification(response: Notifications.NotificationResponse): boolean {
    return response.notification.request.content.data?.screen === SUBSCRIPTIONS_NOTIFICATION_SCREEN;
}