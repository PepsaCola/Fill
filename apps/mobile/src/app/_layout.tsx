import {
    Nunito_400Regular,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
    useFonts,
} from '@expo-google-fonts/nunito';
import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform, useColorScheme } from 'react-native';

import { AchievementHost } from '@/components/achievements/achievement-host';
import { Colors, Fonts } from '@/constants/theme';
import { eventNotificationDay, syncEventReminders } from '@/features/calendar/event-reminders';
import { isGoalsNotification, refreshStreakReminder } from '@/features/goals/streak-reminder';
import { isStatementNotification } from '@/features/money/import/statement-reminder';
import { isSubscriptionNotification, refreshSubscriptionReminders } from '@/features/money/subscription-reminder';
import { configureNotifications } from '@/features/proactive/morning-notification';
import { startAutoSync } from '@/features/sync/auto-sync';
import {
    handleReminderResponse,
    setupTaskReminders,
    syncTaskReminders,
} from '@/features/tasks/task-reminders';

// Тримаємо заставку, доки не завантажиться шрифт: інакше текст «стрибне» на інший шрифт.
SplashScreen.preventAutoHideAsync().catch(() => {});

// Налаштовуємо показ сповіщень один раз, під час запуску застосунку.
configureNotifications();
setupTaskReminders().catch(() => {
    // Без кнопок у сповіщеннях нагадування все одно працюють.
});

// Кольори Fill для системних елементів навігації: шапок екранів, фону між переходами.
const NAVIGATION_THEMES = {
    light: {
        ...DefaultTheme,
        colors: {
            ...DefaultTheme.colors,
            primary: Colors.light.accent,
            background: Colors.light.background,
            card: Colors.light.background,
            text: Colors.light.text,
            border: Colors.light.border,
            notification: Colors.light.highlight,
        },
    },
    dark: {
        ...DarkTheme,
        colors: {
            ...DarkTheme.colors,
            primary: Colors.dark.accent,
            background: Colors.dark.background,
            card: Colors.dark.background,
            text: Colors.dark.text,
            border: Colors.dark.border,
            notification: Colors.dark.highlight,
        },
    },
};

async function onReminderResponse(response: Notifications.NotificationResponse): Promise<void> {
    // Нагадування про серію відкриває вкладку «Цілі».
    if (isGoalsNotification(response)) {
        router.navigate('/goals');
        return;
    }
    // Нагадування про виписку відкриває екран імпорту.
    if (isStatementNotification(response)) {
        router.navigate('/money-import');
        return;
    }
    // Нагадування про списання відкриває «Гроші» → «Підписки».
    if (isSubscriptionNotification(response)) {
        router.navigate({ pathname: '/money', params: { section: 'subscriptions' } });
        return;
    }
    // Нагадування про подію відкриває її день у календарі.
    const eventDay = eventNotificationDay(response);
    if (eventDay) {
        router.navigate({ pathname: '/calendar', params: { day: eventDay, tap: String(Date.now()) } });
        return;
    }
    try {
        const openTasks = await handleReminderResponse(response);
        if (openTasks) router.navigate('/tasks');
    } catch {
        // Не вдалося обробити натискання: задачу можна відмітити в застосунку.
    }
}

export default function RootLayout() {
    const scheme = useColorScheme();
    const [fontsLoaded, fontError] = useFonts({
        [Fonts.regular]: Nunito_400Regular,
        [Fonts.semibold]: Nunito_600SemiBold,
        [Fonts.bold]: Nunito_700Bold,
        [Fonts.extrabold]: Nunito_800ExtraBold,
    });
    // Якщо шрифт не завантажився, працюємо із системним, а не зависаємо на заставці.
    const isReady = fontsLoaded || fontError !== null;

    useEffect(() => {
        if (isReady) SplashScreen.hideAsync().catch(() => {});
    }, [isReady]);

    useEffect(() => {
        // Переходити на «Задачі» можна лише тоді, коли навігація вже на екрані.
        if (!isReady || Platform.OS === 'web') return;

        // Застосунок могли запустити натисканням на сповіщення.
        Notifications.getLastNotificationResponseAsync()
            .then(async (response) => {
                if (!response) return;
                await onReminderResponse(response);
                await Notifications.clearLastNotificationResponseAsync();
            })
            .catch(() => {});

        const responses = Notifications.addNotificationResponseReceivedListener((response) => {
            void onReminderResponse(response);
        });

        // Під час запуску й повернення в застосунок оновлюємо розклад нагадувань.
        syncTaskReminders().catch(() => {});
        syncEventReminders().catch(() => {});
        refreshStreakReminder();
        refreshSubscriptionReminders();
        const appState = AppState.addEventListener('change', (state) => {
            if (state !== 'active') return;
            syncTaskReminders().catch(() => {});
            syncEventReminders().catch(() => {});
            refreshStreakReminder();
            refreshSubscriptionReminders();
        });

        return () => {
            responses.remove();
            appState.remove();
        };
    }, [isReady]);

    // Обмін з іншими пристроями, якщо людина його ввімкнула.
    useEffect(() => startAutoSync(), []);

    if (!isReady) return null;

    return (
        <ThemeProvider value={scheme === 'dark' ? NAVIGATION_THEMES.dark : NAVIGATION_THEMES.light}>
            <Stack
                screenOptions={{
                    headerShown: false,
                    headerShadowVisible: false,
                    headerTitleStyle: { fontFamily: Fonts.bold },
                    headerBackTitleStyle: { fontFamily: Fonts.semibold },
                }}
            />
            {/* Поверх усіх екранів: вітає, щойно здобуто нагороду. */}
            <AchievementHost />
            <StatusBar style="auto" />
        </ThemeProvider>
    );
}