import * as Calendar from 'expo-calendar/legacy';
import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { loadAccess, updateAccess } from '@/features/settings/access-storage';
import { useTheme } from '@/hooks/use-theme';

import { TextLink, ToggleRow, settingsText } from './settings-section';

/** Перемикачі доступу Fill до даних телефона. Зміни діють одразу, без кнопки «Зберегти». */
export function AccessSection() {
    const theme = useTheme();
    const [calendarOn, setCalendarOn] = useState<boolean | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [canOpenSettings, setCanOpenSettings] = useState(false);
    const [isBusy, setIsBusy] = useState(false);

    useEffect(() => {
        if (Platform.OS === 'web') return;
        let active = true;
        (async () => {
            const access = await loadAccess();
            const permission = await Calendar.getCalendarPermissionsAsync();
            if (!active) return;
            setCalendarOn(access.calendar && permission.granted);
            if (access.calendar && !permission.granted) {
                setMessage('Дозвіл на календар було відкликано в налаштуваннях iPhone.');
                setCanOpenSettings(true);
            }
        })();
        return () => {
            active = false;
        };
    }, []);

    if (Platform.OS === 'web') {
        return (
            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Доступ до календаря працює лише в застосунку на телефоні.
            </Text>
        );
    }

    const toggleCalendar = async (value: boolean) => {
        setIsBusy(true);
        setMessage(null);
        setCanOpenSettings(false);
        try {
            if (!value) {
                await updateAccess({ calendar: false });
                setCalendarOn(false);
                return;
            }
            const permission = await Calendar.requestCalendarPermissionsAsync();
            if (!permission.granted) {
                await updateAccess({ calendar: false });
                setCalendarOn(false);
                setMessage(
                    permission.canAskAgain
                        ? 'Доступ не надано.'
                        : 'Доступ до календаря заборонено. Його можна увімкнути в налаштуваннях iPhone.',
                );
                setCanOpenSettings(!permission.canAskAgain);
                return;
            }
            await updateAccess({ calendar: true });
            setCalendarOn(true);
        } catch {
            setMessage('Не вдалося змінити доступ до календаря.');
        } finally {
            setIsBusy(false);
        }
    };

    return (
        <View style={styles.container}>
            <ToggleRow
                title="📅 Календар"
                hint="Fill бачить події на найближчі 7 днів і пропонує зміни, які ти підтверджуєш."
                value={calendarOn ?? false}
                disabled={calendarOn === null || isBusy}
                onChange={(value) => void toggleCalendar(value)}
            />

            {message ? <Text style={[settingsText.error, { color: theme.danger }]}>{message}</Text> : undefined}
            {canOpenSettings ? (
                <TextLink label="Відкрити налаштування iPhone →" onPress={() => void Linking.openSettings()} />
            ) : undefined}

            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Коли доступ увімкнено, назви, час і місце подій надсилаються обраному провайдеру ШІ разом
                із твоїми повідомленнями.
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: Spacing.two,
    },
});