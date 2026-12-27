import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { localDateKey } from '@/features/proactive/morning-settings';

import { formatEventWhen } from './event-proposal';
import { type FillEvent, eventReminderAt, listEventsToRemind } from './events-repo';

const PREFIX = 'fill-event-';
// iPhone тримає не більше 64 запланованих сповіщень від застосунку; решту займають задачі та інші нагадування.
const MAX_SCHEDULED = 10;
/** Позначка в сповіщенні: за нею натискання відкриває день події в календарі. */
const EVENT_NOTIFICATION_SCREEN = 'calendar';

/** Найближчі нагадування: не більше, ніж вміщає розклад сповіщень. */
export function planEventReminders(events: FillEvent[], nowMs: number): { event: FillEvent; at: number }[] {
    return events
        .flatMap((event) => {
            const at = eventReminderAt(event);
            return at !== null && at > nowMs ? [{ event, at }] : [];
        })
        .sort((a, b) => a.at - b.at)
        .slice(0, MAX_SCHEDULED);
}

async function reschedule(now: Date): Promise<void> {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;

    const [events, scheduled] = await Promise.all([
        listEventsToRemind(now.getTime(), MAX_SCHEDULED),
        Notifications.getAllScheduledNotificationsAsync(),
    ]);
    await Promise.all(
        scheduled
            .map((n) => n.identifier)
            .filter((id) => id.startsWith(PREFIX))
            .map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
    );
    for (const { event, at } of planEventReminders(events, now.getTime())) {
        await Notifications.scheduleNotificationAsync({
            identifier: `${PREFIX}${event.id}${event.repeat ? `-${event.step}` : ''}`,
            content: {
                title: event.title,
                body: [formatEventWhen(event), event.location].filter(Boolean).join(' · '),
                sound: true,
                data: { screen: EVENT_NOTIFICATION_SCREEN, day: localDateKey(new Date(event.startMs)) },
            },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
        });
    }
}

let queue: Promise<void> = Promise.resolve();

/**
 * Узгоджує сповіщення з подіями Fill. Викликається після змін і коли застосунок відкривають.
 * Виклики йдуть по черзі, щоб один не прибрав щойно поставлене іншим.
 */
export function syncEventReminders(now: Date = new Date()): Promise<void> {
    if (Platform.OS === 'web') return Promise.resolve();
    const run = queue.then(() => reschedule(now));
    queue = run.catch(() => {});
    return run;
}

/** День події, якщо натиснули нагадування про неї; інакше null. */
export function eventNotificationDay(response: Notifications.NotificationResponse): string | null {
    const data = response.notification.request.content.data;
    return data?.screen === EVENT_NOTIFICATION_SCREEN && typeof data.day === 'string' ? data.day : null;
}
