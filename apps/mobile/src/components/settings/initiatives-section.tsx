import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { RoundButton } from '@/components/ui/round-button';
import { type Clock, TimeSheet, shiftClock } from '@/components/ui/time-sheet';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import {
    type StreakReminderSettings,
    loadStreakReminderSettings,
    syncStreakReminder,
    updateStreakReminderSettings,
} from '@/features/goals/streak-reminder';
import {
    type StatementReminderSettings,
    loadStatementReminderSettings,
    syncStatementReminder,
    updateStatementReminderSettings,
} from '@/features/money/import/statement-reminder';
import {
    REMINDER_LEADS,
    type SubscriptionReminderSettings,
    leadLabel,
    leadPhrase,
    loadSubscriptionReminderSettings,
    syncSubscriptionReminders,
    updateSubscriptionReminderSettings,
} from '@/features/money/subscription-reminder';
import { syncMorningNotification } from '@/features/proactive/morning-notification';
import {
    type MorningSettings,
    formatClock,
    loadMorningSettings,
    updateMorningSettings,
} from '@/features/proactive/morning-settings';
import { ensureNotificationPermission } from '@/features/tasks/task-reminders';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

import { Chip, TextLink, ToggleRow, settingsText } from './settings-section';

// Крок кнопок − / + біля часу; точний час вибирається торканням самого часу.
const STEP_MINUTES = 15;

/** Ініціативи Fill: що він робить сам, без запиту. Зміни діють одразу. */
export function InitiativesSection() {
    const theme = useTheme();
    const [morning, setMorning] = useState<MorningSettings | null>(null);
    const [streak, setStreak] = useState<StreakReminderSettings | null>(null);
    const [statement, setStatement] = useState<StatementReminderSettings | null>(null);
    const [subscription, setSubscription] = useState<SubscriptionReminderSettings | null>(null);
    const [denied, setDenied] = useState(false);
    const [noGoals, setNoGoals] = useState(false);
    const [noSubscriptions, setNoSubscriptions] = useState(false);
    const [isBusy, setIsBusy] = useState(false);

    useEffect(() => {
        let active = true;
        Promise.all([
            loadMorningSettings(),
            loadStreakReminderSettings(),
            loadStatementReminderSettings(),
            loadSubscriptionReminderSettings(),
        ]).then(([m, s, st, sub]) => {
            if (!active) return;
            setMorning(m);
            setStreak(s);
            setStatement(st);
            setSubscription(sub);
        });
        return () => {
            active = false;
        };
    }, []);

    // Виконує зміну, не даючи натиснути щось інше, поки вона триває.
    const withBusy = async (action: () => Promise<void>) => {
        setIsBusy(true);
        try {
            await action();
        } catch {
            // Налаштування лишаються як були; спробувати можна ще раз.
        } finally {
            setIsBusy(false);
        }
    };

    const applyMorning = (patch: Partial<MorningSettings>) =>
        void withBusy(async () => {
            const next = await updateMorningSettings(patch);
            setMorning(next);
            const result = await syncMorningNotification(next);
            setDenied(result === 'denied');
        });

    const applyStreak = (patch: Partial<StreakReminderSettings>) =>
        void withBusy(async () => {
            const next = await updateStreakReminderSettings(patch);
            setStreak(next);
            if (patch.enabled) await ensureNotificationPermission();
            const result = await syncStreakReminder();
            setDenied(result === 'denied');
            setNoGoals(result === 'no-goals');
        });

    const applyStatement = (patch: Partial<StatementReminderSettings>) =>
        void withBusy(async () => {
            const next = await updateStatementReminderSettings(patch);
            setStatement(next);
            if (patch.enabled) await ensureNotificationPermission();
            const result = await syncStatementReminder();
            setDenied(result === 'denied');
        });

    const applySubscription = (patch: Partial<SubscriptionReminderSettings>) =>
        void withBusy(async () => {
            const next = await updateSubscriptionReminderSettings(patch);
            setSubscription(next);
            if (patch.enabled) await ensureNotificationPermission();
            const result = await syncSubscriptionReminders();
            setDenied(result === 'denied');
            setNoSubscriptions(result === 'no-subscriptions');
        });

    if (!morning || !streak || !statement || !subscription) return null;

    const morningTime = formatClock(morning.hour, morning.minute);
    const streakTime = formatClock(streak.hour, streak.minute);
    const statementTime = formatClock(statement.hour, statement.minute);
    const subscriptionTime = formatClock(subscription.hour, subscription.minute);

    return (
        <View style={styles.container}>
            <ToggleRow
                title="Огляд дня"
                hint={`Щодня о ${morningTime} Fill надсилає сповіщення, а коли відкриваєш чат, розповідає про план на сьогодні й прогрес цілей.`}
                value={morning.enabled}
                disabled={isBusy}
                // Під час увімкнення скидаємо «вже показано сьогодні», щоб огляд можна було побачити одразу.
                onChange={(enabled) => applyMorning(enabled ? { enabled, lastDigestDate: null } : { enabled })}
            />
            {morning.enabled ? (
                <TimeRow
                    title="Коли показувати огляд дня?"
                    clock={morning}
                    disabled={isBusy}
                    onChange={(clock) => applyMorning(clock)}
                />
            ) : undefined}

            <ToggleRow
                title="Нагадування про серію"
                hint={`О ${streakTime} Fill нагадає про цілі, якщо за день нічого не записано, щоб серія днів не перервалася.`}
                value={streak.enabled}
                disabled={isBusy}
                onChange={(enabled) => applyStreak({ enabled })}
            />
            {streak.enabled ? (
                <TimeRow
                    title="Коли нагадувати про серію?"
                    clock={streak}
                    disabled={isBusy}
                    onChange={(clock) => applyStreak(clock)}
                />
            ) : undefined}
            {streak.enabled && noGoals ? (
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Нагадування почне приходити, щойно з’явиться перша ціль.
                </Text>
            ) : undefined}

            <ToggleRow
                title="Нагадування про виписку"
                hint={`Першого числа о ${statementTime} Fill нагадає завантажити виписку з банку за минулий місяць.`}
                value={statement.enabled}
                disabled={isBusy}
                onChange={(enabled) => applyStatement({ enabled })}
            />
            {statement.enabled ? (
                <TimeRow
                    title="Коли нагадувати про виписку?"
                    clock={statement}
                    disabled={isBusy}
                    onChange={(clock) => applyStatement(clock)}
                />
            ) : undefined}

            <ToggleRow
                title="Нагадування про підписки"
                hint={`Fill нагадає ${leadPhrase(subscription.daysBefore)} о ${subscriptionTime}: яка підписка і скільки спишуть, щоб встигнути скасувати непотрібну.`}
                value={subscription.enabled}
                disabled={isBusy}
                onChange={(enabled) => applySubscription({ enabled })}
            />
            {subscription.enabled ? (
                <>
                    <View style={styles.chips}>
                        {REMINDER_LEADS.map((lead) => (
                            <Chip
                                key={lead}
                                label={leadLabel(lead)}
                                selected={lead === subscription.daysBefore}
                                onPress={() => {
                                    if (!isBusy) applySubscription({ daysBefore: lead });
                                }}
                            />
                        ))}
                    </View>
                    <TimeRow
                        title="Коли нагадувати про підписки?"
                        clock={subscription}
                        disabled={isBusy}
                        onChange={(clock) => applySubscription(clock)}
                    />
                </>
            ) : undefined}
            {subscription.enabled && noSubscriptions ? (
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Нагадування почнуть приходити, щойно з’явиться перша підписка.
                </Text>
            ) : undefined}

            {denied ? (
                <>
                    <Text style={[settingsText.error, { color: theme.danger }]}>
                        Сповіщення заборонені. Огляд дня все одно з’явиться в чаті, а нагадування не прийдуть.
                    </Text>
                    <TextLink label="Відкрити налаштування iPhone →" onPress={() => void Linking.openSettings()} />
                </>
            ) : undefined}

            {Platform.OS === 'web' ? (
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    У браузері сповіщень немає: огляд з’являється, коли відкриваєш чат, а нагадування працюють
                    у застосунку на телефоні.
                </Text>
            ) : undefined}

            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Кожну ініціативу можна вимкнути тут або просто написавши Fill у чаті.
            </Text>
        </View>
    );
}

type TimeRowProps = {
    /** Заголовок вікна вибору часу. */
    title: string;
    clock: Clock;
    disabled: boolean;
    onChange: (clock: Clock) => void;
};

/** Рядок «Час  − 08:00 +»: кнопки зсувають на 15 хв, а торкання часу відкриває точний вибір. */
function TimeRow({ title, clock, disabled, onChange }: TimeRowProps) {
    const theme = useTheme();
    const [open, setOpen] = useState(false);
    const time = formatClock(clock.hour, clock.minute);
    return (
        <View style={[styles.timeRow, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <Text style={[styles.timeLabel, { color: theme.text }]}>Час</Text>
            <View style={styles.stepper}>
                <RoundButton
                    label="−"
                    hint="Раніше на 15 хвилин"
                    disabled={disabled}
                    onPress={() => onChange(shiftClock(clock, -STEP_MINUTES))}
                />
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${time}. Вибрати точний час`}
                    disabled={disabled}
                    onPress={() => {
                        tapHaptic();
                        setOpen(true);
                    }}
                    style={({ pressed }) => [
                        styles.timeButton,
                        { backgroundColor: theme.accentSoft, opacity: pressed ? 0.6 : 1 },
                    ]}>
                    <Text style={[styles.time, { color: theme.accent }]}>{time}</Text>
                </Pressable>
                <RoundButton
                    label="+"
                    hint="Пізніше на 15 хвилин"
                    disabled={disabled}
                    onPress={() => onChange(shiftClock(clock, STEP_MINUTES))}
                />
            </View>

            <TimeSheet
                visible={open}
                title={title}
                value={clock}
                onConfirm={(next) => {
                    setOpen(false);
                    onChange(next);
                }}
                onClose={() => setOpen(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: Spacing.two,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    timeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    timeLabel: {
        fontFamily: Fonts.bold,
        fontSize: 16,
    },
    stepper: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
    },
    timeButton: {
        paddingHorizontal: Spacing.two,
        paddingVertical: Spacing.one,
        borderRadius: Radius.sm,
    },
    time: {
        fontFamily: Fonts.extrabold,
        fontSize: 20,
        minWidth: 60,
        textAlign: 'center',
    },
});