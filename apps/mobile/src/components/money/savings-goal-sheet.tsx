import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ToggleRow, settingsText } from '@/components/settings/settings-section';
import { BadgePicker } from '@/components/ui/badge-picker';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Button3D } from '@/components/ui/button-3d';
import { Calendar } from '@/components/ui/calendar';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { baseCurrency, currencySign, parseMoney } from '@/features/money/money-format';
import {
    DEFAULT_SAVINGS_BADGE,
    MAX_SAVINGS_AMOUNT,
    MAX_SAVINGS_TITLE,
    SAVINGS_BADGES,
    type SavingsGoalDraft,
    type SavingsGoalWithSaved,
} from '@/features/money/savings-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong } from '@/lib/day-key';
import { tapHaptic, warningHaptic } from '@/lib/haptics';

// Строк за замовчуванням, коли його вмикають: через пів року.
const DEFAULT_DEADLINE_DAYS = 182;

type Props = {
    /** Вікно відкрите: нове накопичення (goal = null) або зміна наявного. */
    visible: boolean;
    goal: SavingsGoalWithSaved | null;
    onSave: (draft: SavingsGoalDraft) => void;
    onArchive: (goal: SavingsGoalWithSaved) => void;
    onDelete: (goal: SavingsGoalWithSaved) => void;
    onClose: () => void;
};

/** Вікно накопичення: значок, назва, скільки зібрати і до якого дня. */
export function SavingsGoalSheet({ visible, ...props }: Props) {
    return (
        <BottomSheet visible={visible} title={props.goal ? 'Змінити накопичення' : 'Нове накопичення'} onClose={props.onClose}>
            <SavingsGoalBody {...props} />
        </BottomSheet>
    );
}

function amountText(minor: number | undefined): string {
    return minor ? String(minor / 100).replace('.', ',') : '';
}

function SavingsGoalBody({ goal, onSave, onArchive, onDelete, onClose }: Omit<Props, 'visible'>) {
    const theme = useTheme();
    const today = localDateKey(new Date());
    const [badge, setBadge] = useState<string>(goal?.badge ?? DEFAULT_SAVINGS_BADGE);
    const [title, setTitle] = useState(goal?.title ?? '');
    const [target, setTarget] = useState(amountText(goal?.target));
    const [hasDeadline, setHasDeadline] = useState(goal ? goal.deadline !== null : true);
    const [deadline, setDeadline] = useState(goal?.deadline ?? shiftDayKey(today, DEFAULT_DEADLINE_DAYS));
    // Замість форми — календар для вибору дня (друге вікно поверх першого відкривається не всюди).
    const [pickingDay, setPickingDay] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (pickingDay) {
        return (
            <>
                <Calendar
                    mode="day"
                    value={{ start: deadline, end: deadline }}
                    minDay={today}
                    onChange={(value) => setDeadline(value.start)}
                />
                <Button3D title="Готово" onPress={() => setPickingDay(false)} />
            </>
        );
    }

    const save = () => {
        if (!title.trim()) {
            setError('Напиши, на що збираєш, наприклад «Відпустка».');
            return;
        }
        const minor = parseMoney(target);
        if (minor === null || minor > MAX_SAVINGS_AMOUNT) {
            setError('Сума має бути числом більшим за нуль, наприклад 30 000.');
            return;
        }
        if (hasDeadline && deadline < today) {
            setError('Строк уже минув: вибери день у майбутньому або вимкни строк.');
            return;
        }
        onSave({
            title: title.trim(),
            badge: SAVINGS_BADGES.find((key) => key === badge) ?? DEFAULT_SAVINGS_BADGE,
            target: minor,
            deadline: hasDeadline ? deadline : null,
        });
    };

    return (
        <>
            {/* На телефоні з клавіатурою форму можна гортати, а кнопки лишаються внизу. */}
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.form}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                <BadgePicker options={SAVINGS_BADGES} value={badge} onChange={setBadge} />

                <TextInput
                    value={title}
                    onChangeText={(text) => {
                        setTitle(text);
                        setError(null);
                    }}
                    placeholder="На що збираєш, наприклад «Відпустка»"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={MAX_SAVINGS_TITLE}
                    style={[settingsText.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
                />

                <View style={[styles.amountRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <TextInput
                        accessibilityLabel="Скільки треба зібрати"
                        value={target}
                        onChangeText={(text) => {
                            setTarget(text);
                            setError(null);
                        }}
                        placeholder="Скільки треба зібрати"
                        placeholderTextColor={theme.textSecondary}
                        keyboardType="decimal-pad"
                        maxLength={14}
                        style={[styles.amountInput, { color: theme.text }]}
                    />
                    <Text style={[styles.currency, { color: theme.textSecondary }]}>{currencySign(goal?.currency ?? baseCurrency())}</Text>
                </View>

                <ToggleRow
                    title="Зі строком"
                    hint="Fill порахує, скільки відкладати щомісяця, і підкаже, якщо відстаєш."
                    value={hasDeadline}
                    onChange={(value) => {
                        setHasDeadline(value);
                        setError(null);
                    }}
                />
                {hasDeadline ? (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Строк: ${formatDayLong(deadline)}. Змінити`}
                        onPress={() => {
                            tapHaptic();
                            setPickingDay(true);
                        }}
                        style={({ pressed }) => [
                            styles.dayRow,
                            { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
                        ]}>
                        <Text style={[styles.dayLabel, { color: theme.textSecondary }]}>Зібрати до</Text>
                        <Text style={[styles.dayValue, { color: theme.accent }]}>{formatDayLong(deadline)}</Text>
                    </Pressable>
                ) : undefined}

                {goal ? (
                    <>
                        <Button3D title="Прибрати в архів" variant="secondary" onPress={() => onArchive(goal)} />
                        <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                            Архів прибирає накопичення зі списку, а внески лишаються в історії грошей.
                        </Text>
                        <Button3D
                            title={confirmDelete ? 'Точно видалити? Натисни ще раз' : 'Видалити разом із внесками'}
                            variant={confirmDelete ? 'danger' : 'secondary'}
                            onPress={() => {
                                if (confirmDelete) {
                                    onDelete(goal);
                                } else {
                                    warningHaptic();
                                    setConfirmDelete(true);
                                }
                            }}
                        />
                    </>
                ) : undefined}
            </ScrollView>

            {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <SheetButtons onConfirm={save} onClose={onClose} />
        </>
    );
}

const styles = StyleSheet.create({
    scroll: {
        flexShrink: 1,
    },
    form: {
        gap: Spacing.three,
    },
    amountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    amountInput: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 17,
        paddingVertical: Spacing.two + 2,
    },
    currency: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    dayRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    dayLabel: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
    dayValue: {
        flexShrink: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
        textAlign: 'right',
    },
});
