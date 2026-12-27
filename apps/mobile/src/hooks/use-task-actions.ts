import { useState } from 'react';

import type { TaskDraft } from '@/components/tasks/task-composer';
import type { TaskChange } from '@/components/tasks/task-edit-sheet';
import { confirmAction } from '@/features/chat/confirm';
import { ensureNotificationPermission } from '@/features/tasks/task-reminders';
import {
    type Task,
    addTask,
    completeTask,
    deleteTask,
    reopenTask,
    rescheduleTask,
    setTaskGoal,
} from '@/features/tasks/tasks-repo';

/** Що сказати, якщо не вийшло змінити або нагадування не прийде. */
type Messages = { failed: string; silent: string };

const TASK_MESSAGES: Messages = {
    failed: 'Не вдалося змінити список задач.',
    silent: 'Задачу збережено, але сповіщення заборонені в налаштуваннях телефону, тож нагадування не прийде.',
};

/** Нагадування без дозволу на сповіщення не прийде: просимо дозвіл одразу. */
export async function requireNotifications(remindAt: number | null): Promise<void> {
    if (remindAt !== null && (await ensureNotificationPermission()) === 'denied') {
        throw new Error('notifications-denied');
    }
}

/**
 * Дії із задачами, спільні для вкладок «Задачі» і «Календар».
 * Після кожної дії екран перечитується через reload, а помилка йде в onError.
 */
export function useTaskActions(reload: () => Promise<unknown>, onError: (message: string) => void) {
    const [isBusy, setIsBusy] = useState(false);

    // Виконує зміну і перечитує список. Поки триває зміна, інші дії неактивні.
    const run = async (action: () => Promise<unknown>, messages = TASK_MESSAGES) => {
        setIsBusy(true);
        let failure: string | null = null;
        try {
            await action();
        } catch (e) {
            failure =
                e instanceof Error && e.message === 'notifications-denied' ? messages.silent : messages.failed;
        }
        // Перечитування очищає старі помилки, тож нову показуємо вже після нього.
        await reload();
        if (failure) onError(failure);
        setIsBusy(false);
    };

    return {
        isBusy,
        /** Інша зміна на екрані, зі своїми текстами помилок. */
        run,
        add: (draft: TaskDraft) =>
            run(async () => {
                await addTask(draft);
                await requireNotifications(draft.remindAt);
            }),
        save: (task: Task, change: TaskChange) =>
            run(async () => {
                await rescheduleTask(task.id, change.dueDate, change.remindAt);
                await setTaskGoal(task.id, change.goal);
                await requireNotifications(change.remindAt);
            }),
        toggle: (task: Task) =>
            run(() => (task.completedAt === null ? completeTask(task.id) : reopenTask(task.id))),
        /** Видалення без запитання: з вікна задачі, де вже було підтвердження другим натисканням. */
        remove: (task: Task) => run(() => deleteTask(task.id)),
        /** Видалення з підтвердженням: для виконаних задач, які не мають свого вікна. */
        confirmRemove: async (task: Task) => {
            const confirmed = await confirmAction({
                title: 'Видалити задачу?',
                message: `«${task.title}» буде видалено назавжди разом із нагадуваннями.`,
                confirmText: 'Видалити',
            });
            if (confirmed) await run(() => deleteTask(task.id));
        },
    };
}
