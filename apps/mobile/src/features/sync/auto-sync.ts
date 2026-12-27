import { addDatabaseChangeListener } from 'expo-sqlite';
import { AppState } from 'react-native';

import { syncEventReminders } from '@/features/calendar/event-reminders';
import { SYNC_ENTITIES } from '@/features/db/sync-entities';
import { refreshStreakReminder } from '@/features/goals/streak-reminder';
import { refreshSubscriptionReminders } from '@/features/money/subscription-reminder';
import { syncTaskReminders } from '@/features/tasks/task-reminders';

import { getSyncStatus, subscribeToRemoteChanges, syncNow } from './sync';
import { hasPendingChanges } from './sync-store';

const SYNCED_TABLES = new Set(SYNC_ENTITIES.map(({ table }) => table));
// Чекаємо, доки зміни вщухнуть: імпорт виписки додає сотні записів поспіль.
const CHANGE_DELAY_MS = 2000;
// Як часто питати про зміни з інших пристроїв, поки Fill на екрані.
const POLL_MS = 60_000;

/**
 * Синхронізує сама: під час запуску й повернення у Fill, після змін і раз на хвилину.
 * Якщо синхронізацію не ввімкнено, нічого не надсилає. Повертає функцію, що все зупиняє.
 */
export function startAutoSync(): () => void {
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const sendChanges = async () => {
        clearTimeout(timeout);
        // Власні зміни бази під час обміну теж приходять сюди: без нових правок сервер не турбуємо.
        if (getSyncStatus()?.isOn && (await hasPendingChanges())) await syncNow();
    };
    const send = () => void sendChanges().catch(() => {});

    const changes = addDatabaseChangeListener(({ tableName }) => {
        if (!SYNCED_TABLES.has(tableName)) return;
        clearTimeout(timeout);
        timeout = setTimeout(send, CHANGE_DELAY_MS);
    });
    const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') void syncNow();
        // Fill згортають: віддаємо останні зміни, не чекаючи.
        else if (state === 'background') send();
    });
    const poll = setInterval(() => {
        if (AppState.currentState === 'active') void syncNow();
    }, POLL_MS);
    // З іншого пристрою могли прийти нові нагадування, виконані цілі чи підписки.
    const stopReminders = subscribeToRemoteChanges(() => {
        syncTaskReminders().catch(() => {});
        syncEventReminders().catch(() => {});
        refreshStreakReminder();
        refreshSubscriptionReminders();
    });
    void syncNow();

    return () => {
        clearTimeout(timeout);
        clearInterval(poll);
        changes.remove();
        appState.remove();
        stopReminders();
    };
}
