import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip, settingsText } from '@/components/settings/settings-section';
import { BadgePicker } from '@/components/ui/badge-picker';
import { Button3D } from '@/components/ui/button-3d';
import { RoundButton } from '@/components/ui/round-button';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { GOAL_BADGES, toBadge } from '@/features/badges/badges';
import { type GoalPeriod, type GoalUnit, formatAmount } from '@/features/goals/goal-progress';
import type { Goal } from '@/features/goals/goals-repo';
import { useTheme } from '@/hooks/use-theme';

/** Початкова кількість для кожного поєднання «що рахуємо» і «за який період». */
function defaultTarget(unit: GoalUnit, period: GoalPeriod): number {
    if (unit === 'minutes') return period === 'day' ? 30 : period === 'week' ? 180 : 600;
    return period === 'day' ? 1 : period === 'week' ? 3 : 12;
}

/** Крок кнопок − / +: для місячних цілей на час — година, інакше 15 хв або 1 раз. */
function stepFor(unit: GoalUnit, period: GoalPeriod): number {
    if (unit === 'times') return 1;
    return period === 'month' ? 60 : 15;
}

export type GoalDraft = {
    title: string;
    emoji: string;
    unit: GoalUnit;
    target: number;
    period: GoalPeriod;
};

type Props = {
    /** Ціль, яку редагуємо; без неї — нова ціль. */
    initial?: Goal;
    busy: boolean;
    onSave: (draft: GoalDraft) => void;
    onCancel: () => void;
    /** Лише під час редагування: видалити ціль. */
    onDelete?: () => void;
};

/** Форма цілі: назва, значок з набору, що рахуємо, скільки і за який період. */
export function GoalForm({ initial, busy, onSave, onCancel, onDelete }: Props) {
    const theme = useTheme();
    const isEdit = initial !== undefined;
    const [title, setTitle] = useState(initial?.title ?? '');
    // Значок — ключ іконки з набору; старий емодзі перекладаємо на найближчу іконку.
    const [emoji, setEmoji] = useState<string>(initial ? toBadge(initial.emoji, 'flag') : GOAL_BADGES[0]);
    const [unit, setUnit] = useState<GoalUnit>(initial?.unit ?? 'minutes');
    const [period, setPeriod] = useState<GoalPeriod>(initial?.period ?? 'week');
    const [target, setTarget] = useState(initial?.target ?? defaultTarget('minutes', 'week'));

    const step = stepFor(unit, period);
    const canSave = title.trim().length > 0 && emoji.length > 0 && !busy;

    const changeKind = (nextUnit: GoalUnit, nextPeriod: GoalPeriod) => {
        setUnit(nextUnit);
        setPeriod(nextPeriod);
        setTarget(defaultTarget(nextUnit, nextPeriod));
    };

    const shift = (delta: number) => {
        setTarget((t) => Math.max(step, t + delta));
    };

    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
            <Text style={[styles.heading, { color: theme.text }]}>{isEdit ? 'Редагувати ціль' : 'Нова ціль'}</Text>

            <BadgePicker options={GOAL_BADGES} value={emoji} onChange={setEmoji} />

            <TextInput
                style={[
                    settingsText.input,
                    { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
                ]}
                value={title}
                onChangeText={setTitle}
                placeholder="Наприклад, англійська"
                placeholderTextColor={theme.textSecondary}
                maxLength={60}
                autoFocus={!isEdit}
            />

            <Text style={[settingsText.label, { color: theme.text }]}>Що рахуємо</Text>
            {isEdit ? (
                // Записи цілі вже в хвилинах чи разах, тому одиницю не змінюємо.
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Рахуємо {unit === 'minutes' ? 'час' : 'рази'}. Змінити не можна, бо записи вже зроблені в цих
                    одиницях. Якщо треба інакше, створи нову ціль.
                </Text>
            ) : (
                <View style={styles.row}>
                    <Chip label="Час" icon="timer" selected={unit === 'minutes'} onPress={() => changeKind('minutes', period)} />
                    <Chip label="Рази" icon="check" selected={unit === 'times'} onPress={() => changeKind('times', period)} />
                </View>
            )}

            <Text style={[settingsText.label, { color: theme.text }]}>Як часто</Text>
            <View style={styles.row}>
                <Chip label="Щодня" selected={period === 'day'} onPress={() => changeKind(unit, 'day')} />
                <Chip label="На тиждень" selected={period === 'week'} onPress={() => changeKind(unit, 'week')} />
                <Chip label="На місяць" selected={period === 'month'} onPress={() => changeKind(unit, 'month')} />
            </View>

            <View style={[styles.stepperRow, { backgroundColor: theme.background, borderColor: theme.border }]}>
                <Text style={[styles.stepperLabel, { color: theme.text }]}>Мета</Text>
                <View style={styles.stepper}>
                    <RoundButton label="−" hint="Менше" onPress={() => shift(-step)} />
                    <Text style={[styles.amount, { color: theme.accent }]}>{formatAmount(unit, target)}</Text>
                    <RoundButton label="+" hint="Більше" onPress={() => shift(step)} />
                </View>
            </View>

            <View style={styles.buttons}>
                <Button3D
                    flex
                    title={isEdit ? 'Зберегти' : 'Додати ціль'}
                    variant="highlight"
                    disabled={!canSave}
                    loading={busy}
                    onPress={() => onSave({ title: title.trim(), emoji, unit, target, period })}
                />
                <Button3D flex title="Скасувати" variant="secondary" disabled={busy} onPress={onCancel} />
            </View>
            {isEdit && onDelete ? (
                <Button3D title="Видалити ціль" variant="danger" disabled={busy} onPress={onDelete} />
            ) : undefined}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 2,
        borderBottomWidth: 2 + Depth,
        marginBottom: Spacing.three,
    },
    heading: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    row: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    stepperRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    stepperLabel: {
        fontFamily: Fonts.bold,
        fontSize: 16,
    },
    stepper: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    amount: {
        fontFamily: Fonts.extrabold,
        fontSize: 17,
        minWidth: 96,
        textAlign: 'center',
    },
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
});