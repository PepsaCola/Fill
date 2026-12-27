import * as Calendar from 'expo-calendar/legacy';
import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { getPhoneCalendarState, hidePhoneEvents, showPhoneEvents } from '@/features/calendar/phone-events';
import { type AccessSettings, loadAccess, updateAccess } from '@/features/settings/access-storage';
import { useTheme } from '@/hooks/use-theme';

import { TextLink, ToggleRow, settingsText } from './settings-section';

/** What the chat may see. Changes work at once, without a «Зберегти» button. */
export function AccessSection() {
    const theme = useTheme();
    return (
        <View style={styles.container}>
            <ChatAccessToggle
                access="fillCalendar"
                title="Календар Fill у чаті"
                hint="Fill бачить події, створені тут, і пропонує зміни, які ти підтверджуєш. Додавати нові події чат може й без цього."
            />
            {Platform.OS === 'web' ? undefined : <PhoneCalendarToggles />}
            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Коли календар у чаті ввімкнено, назви, час і місце подій на найближчі 7 днів надсилаються обраному
                провайдеру ШІ разом із твоїми повідомленнями.
                {Platform.OS === 'web' ? ' Календар телефона доступний лише в застосунку на телефоні.' : ''}
            </Text>
            <ChatAccessToggle
                access="finance"
                title="Фінанси у чаті"
                hint="Fill відповідає про витрати, підказує, де зекономити, і записує витрати з чату. Без цього вкладка «Фінанси» працює як завжди."
            />
            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Коли фінанси в чаті ввімкнено, підсумки місяця, ліміти, підписки, накопичення й останні записи з описами
                надсилаються обраному провайдеру ШІ разом із твоїми повідомленнями. Те, що вже написано в чатах,
                лишається в них і після вимкнення.
            </Text>
        </View>
    );
}

type ChatAccessToggleProps = {
    access: keyof AccessSettings;
    title: string;
    hint: string;
};

/** Whether the chat sees some data of Fill itself. Works on every device, no system permission is needed. */
function ChatAccessToggle({ access: key, title, hint }: ChatAccessToggleProps) {
    const theme = useTheme();
    const [isOn, setIsOn] = useState<boolean | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        void loadAccess().then((access) => {
            if (active) setIsOn(access[key]);
        });
        return () => {
            active = false;
        };
    }, [key]);

    const toggle = async (value: boolean) => {
        setIsOn(value);
        setFailed(false);
        try {
            await updateAccess({ [key]: value });
        } catch {
            setIsOn(!value);
            setFailed(true);
        }
    };

    return (
        <>
            <ToggleRow
                title={title}
                hint={hint}
                value={isOn ?? false}
                disabled={isOn === null}
                onChange={(value) => void toggle(value)}
            />
            {failed ? (
                <Text style={[settingsText.error, { color: theme.danger }]}>Не вдалося змінити доступ.</Text>
            ) : undefined}
        </>
    );
}

/** Календар телефона: окремо показ на вкладці й доступ чату. */
function PhoneCalendarToggles() {
    const theme = useTheme();
    const [calendarOn, setCalendarOn] = useState<boolean | null>(null);
    const [screenOn, setScreenOn] = useState<boolean | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [canOpenSettings, setCanOpenSettings] = useState(false);
    const [isBusy, setIsBusy] = useState(false);

    useEffect(() => {
        let active = true;
        (async () => {
            const access = await loadAccess();
            const permission = await Calendar.getCalendarPermissionsAsync();
            const screen = await getPhoneCalendarState();
            if (!active) return;
            setScreenOn(screen === 'on');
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

    const toggleScreen = async (value: boolean) => {
        setIsBusy(true);
        setMessage(null);
        setCanOpenSettings(false);
        try {
            if (!value) {
                await hidePhoneEvents();
                setScreenOn(false);
                return;
            }
            const state = await showPhoneEvents();
            setScreenOn(state === 'on');
            if (state === 'on') return;
            setMessage(
                state === 'blocked'
                    ? 'Доступ до календаря заборонено. Його можна увімкнути в налаштуваннях iPhone.'
                    : 'Доступ не надано.',
            );
            setCanOpenSettings(state === 'blocked');
        } catch {
            setMessage('Не вдалося змінити доступ до календаря.');
        } finally {
            setIsBusy(false);
        }
    };

    return (
        <View style={styles.container}>
            <ToggleRow
                title="Календар телефона на вкладці"
                hint="Події телефона поруч із подіями й задачами Fill: їх можна відкрити й змінити. У ШІ звідси нічого не йде."
                value={screenOn ?? false}
                disabled={screenOn === null || isBusy}
                onChange={(value) => void toggleScreen(value)}
            />
            <ToggleRow
                title="Календар телефона у чаті"
                hint="Fill бачить події телефона й пропонує зміни, які ти підтверджуєш."
                value={calendarOn ?? false}
                disabled={calendarOn === null || isBusy}
                onChange={(value) => void toggleCalendar(value)}
            />

            {message ? <Text style={[settingsText.error, { color: theme.danger }]}>{message}</Text> : undefined}
            {canOpenSettings ? (
                <TextLink label="Відкрити налаштування iPhone →" onPress={() => void Linking.openSettings()} />
            ) : undefined}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: Spacing.two,
    },
});