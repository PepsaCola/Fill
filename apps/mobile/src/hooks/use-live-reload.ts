import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { getSyncStatus, subscribeToRemoteChanges, syncNow } from '@/features/sync/sync';

// Частіше сервер не питаємо, навіть якщо швидко перемикати вкладки.
const MIN_CHECK_INTERVAL_MS = 10_000;

let lastCheck = 0;

/** Екран щойно відкрили: питаємо про зміни з інших пристроїв, не чекаючи чергового обміну. */
function checkForChanges(): void {
    const now = Date.now();
    if (!getSyncStatus()?.isOn || now - lastCheck < MIN_CHECK_INTERVAL_MS) return;
    lastCheck = now;
    void syncNow();
}

/**
 * Перечитує дані екрана щоразу, коли його відкривають, і поки він відкритий —
 * коли з іншого пристрою приходять зміни. reload загорни в useCallback.
 */
export function useLiveReload(reload: () => Promise<unknown>): void {
    useFocusEffect(
        useCallback(() => {
            void reload();
            checkForChanges();
            return subscribeToRemoteChanges(() => void reload());
        }, [reload]),
    );
}