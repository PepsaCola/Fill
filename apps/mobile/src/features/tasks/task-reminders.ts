import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { describeRepeat, upcomingOccurrences } from './task-repeat';
import {
    type Task,
    completeTask,
    getTask,
    listOpenTasks,
    listTasksWithReminders,
    rollRepeatingTasks,
} from './tasks-repo';

// Ідентифікатори сповіщень: за префіксом відрізняємо їх від огляду дня.
const REMINDER_PREFIX = 'fill-task-';
const SNOOZE_PREFIX = 'fill-snooze-';
const CATEGORY_ID = 'fill-task';
const ACTION_DONE = 'done';
const ACTION_SNOOZE = 'snooze';

const SNOOZE_MS = 60 * 60 * 1000;
// iPhone тримає не більше 64 запланованих сповіщень від застосунку; лишаємо місце подіям та іншим.
const MAX_SCHEDULED = 40;
// Скільки наступних разів повторюваної задачі планувати наперед.
const REPEAT_AHEAD = 7;

export type PermissionResult = 'granted' | 'denied' | 'unsupported';

/** Кнопки в сповіщенні нагадування. Викликається один раз під час запуску. */
export async function setupTaskReminders(): Promise<void> {
    if (Platform.OS === 'web') return;
    await Notifications.setNotificationCategoryAsync(CATEGORY_ID, [
        { identifier: ACTION_DONE, buttonTitle: 'Виконано', options: { opensAppToForeground: true } },
        { identifier: ACTION_SNOOZE, buttonTitle: 'Через годину', options: { opensAppToForeground: true } },
    ]);
}

/** Просить дозвіл на сповіщення, якщо його ще не давали. */
export async function ensureNotificationPermission(): Promise<PermissionResult> {
    if (Platform.OS === 'web') return 'unsupported';
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
        permission = await Notifications.requestPermissionsAsync();
    }
    return permission.granted ? 'granted' : 'denied';
}

function reminderContent(task: Task): Notifications.NotificationContentInput {
    const body =
        task.notes ??
        (task.repeat && task.remindAt !== null
            ? `Нагадування ${describeRepeat(task.repeat, task.remindAt)}`
            : 'Нагадування від Fill');
    return {
        title: task.title,
        body,
        sound: true,
        categoryIdentifier: CATEGORY_ID,
        data: { taskId: task.id },
    };
}

/** Найближчі моменти нагадування для задачі. */
function occurrencesOf(task: Task, now: number): number[] {
    if (task.remindAt === null) return [];
    if (!task.repeat) return task.remindAt > now ? [task.remindAt] : [];
    return upcomingOccurrences(task.remindAt, task.repeat, now + 1, REPEAT_AHEAD);
}

/**
 * Узгоджує заплановані сповіщення з базою: прибирає старі й ставить заново.
 * Викликається після кожної зміни задач і коли застосунок відкривають.
 */
export async function syncTaskReminders(now: Date = new Date()): Promise<void> {
    await rollRepeatingTasks(now);
    if (Platform.OS === 'web') return;

    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;

    const [tasks, open, scheduled] = await Promise.all([
        listTasksWithReminders(),
        listOpenTasks(1000),
        Notifications.getAllScheduledNotificationsAsync(),
    ]);
    const openIds = new Set(open.map((t) => String(t.id)));

    // Прибираємо всі нагадування задач; «відкласти» лишаємо, якщо задача ще не виконана.
    await Promise.all(
        scheduled
            .map((n) => n.identifier)
            .filter(
                (id) =>
                    id.startsWith(REMINDER_PREFIX) ||
                    (id.startsWith(SNOOZE_PREFIX) && !openIds.has(id.slice(SNOOZE_PREFIX.length))),
            )
            .map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
    );

    const nowMs = now.getTime();
    const plan = tasks
        .flatMap((task) => occurrencesOf(task, nowMs).map((at, index) => ({ task, at, index })))
        .sort((a, b) => a.at - b.at)
        .slice(0, MAX_SCHEDULED);

    for (const { task, at, index } of plan) {
        await Notifications.scheduleNotificationAsync({
            identifier: `${REMINDER_PREFIX}${task.id}-${index}`,
            content: reminderContent(task),
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
        });
    }
}

async function snoozeTask(task: Task): Promise<void> {
    await Notifications.scheduleNotificationAsync({
        identifier: `${SNOOZE_PREFIX}${task.id}`,
        content: reminderContent(task),
        trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: Date.now() + SNOOZE_MS,
        },
    });
}

// Одне й те саме натискання може надійти двічі (під час запуску і через слухача).
const handledResponses = new Set<string>();

/**
 * Обробляє натискання на сповіщення нагадування.
 * Повертає true, якщо користувач просто відкрив сповіщення (тоді показуємо список задач).
 */
export async function handleReminderResponse(
    response: Notifications.NotificationResponse,
): Promise<boolean> {
    const { request, date } = response.notification;
    const taskId = Number(request.content.data?.taskId);
    if (!Number.isInteger(taskId) || taskId <= 0) return false;

    const key = `${request.identifier}:${date}:${response.actionIdentifier}`;
    if (handledResponses.has(key)) return false;
    handledResponses.add(key);

    const task = await getTask(taskId);
    if (!task || task.completedAt !== null) return response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER;

    if (response.actionIdentifier === ACTION_DONE) {
        await completeTask(taskId);
        await syncTaskReminders();
        return false;
    }
    if (response.actionIdentifier === ACTION_SNOOZE) {
        await snoozeTask(task);
        return false;
    }
    return response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER;
}