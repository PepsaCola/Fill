import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/settings/settings-section';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { RoundButton } from '@/components/ui/round-button';
import { Fonts, Spacing } from '@/constants/theme';
import { formatMinutes } from '@/features/goals/goal-progress';
import type { Goal } from '@/features/goals/goals-repo';
import {
    DEFAULT_GOAL_MINUTES,
    MAX_GOAL_MINUTES,
    MIN_GOAL_MINUTES,
    describeGoalLink,
} from '@/features/tasks/task-goal';
import type { TaskGoalLink } from '@/features/tasks/tasks-repo';
import { useTheme } from '@/hooks/use-theme';

// На скільки хвилин змінює кнопка «−» або «+».
const STEP_MINUTES = 15;

// Підпис прив'язки тепер живе поруч із задачами; лишаємо його й тут для зручного імпорту.
export { describeGoalLink };

type Props = {
    /** Активні цілі, з яких можна вибрати. */
    goals: Goal[];
    value: TaskGoalLink | null;
    onChange: (value: TaskGoalLink | null) => void;
};

/** Кнопка «Ціль» з прапорцем: відкриває вибір цілі, у яку зарахується виконана задача. */
export function GoalLinkChip({ goals, value, onChange }: Props) {
    const [open, setOpen] = useState(false);
    if (goals.length === 0) return null;
    const goal = value ? goals.find((g) => g.id === value.goalId) : undefined;

    return (
        <>
            <Chip
                label={goal && value ? describeGoalLink(goal, value.amount) : 'Ціль'}
                icon="goals"
                selected={goal !== undefined}
                onPress={() => setOpen(true)}
            />
            <BottomSheet visible={open} title="Для якої цілі ця задача?" onClose={() => setOpen(false)}>
                <GoalLinkBody
                    goals={goals}
                    value={goal ? value : null}
                    onConfirm={(next) => {
                        setOpen(false);
                        onChange(next);
                    }}
                    onClose={() => setOpen(false)}
                />
            </BottomSheet>
        </>
    );
}

function GoalLinkBody({
                          goals,
                          value,
                          onConfirm,
                          onClose,
                      }: {
    goals: Goal[];
    value: TaskGoalLink | null;
    onConfirm: (value: TaskGoalLink | null) => void;
    onClose: () => void;
}) {
    const theme = useTheme();
    const [goalId, setGoalId] = useState<number | null>(value?.goalId ?? null);
    const [minutes, setMinutes] = useState(value?.amount ?? DEFAULT_GOAL_MINUTES);
    const goal = goals.find((g) => g.id === goalId);

    const shift = (delta: number) =>
        setMinutes((m) => Math.min(MAX_GOAL_MINUTES, Math.max(MIN_GOAL_MINUTES, m + delta)));

    return (
        <>
            <View style={styles.chips}>
                {goals.map((g) => (
                    <Chip key={g.id} label={g.title} selected={g.id === goalId} onPress={() => setGoalId(g.id)} />
                ))}
                <Chip label="Без цілі" selected={goalId === null} onPress={() => setGoalId(null)} />
            </View>

            {goal?.unit === 'minutes' ? (
                <View style={styles.amountRow}>
                    <Text style={[styles.label, { color: theme.text }]}>Скільки зарахувати</Text>
                    <View style={styles.stepper}>
                        <RoundButton label="−" hint="Менше" size={34} disabled={minutes <= MIN_GOAL_MINUTES} onPress={() => shift(-STEP_MINUTES)} />
                        <Text style={[styles.amount, { color: theme.accent }]}>{formatMinutes(minutes)}</Text>
                        <RoundButton label="+" hint="Більше" size={34} disabled={minutes >= MAX_GOAL_MINUTES} onPress={() => shift(STEP_MINUTES)} />
                    </View>
                </View>
            ) : undefined}

            <Text style={[styles.hint, { color: theme.textSecondary }]}>
                {goal
                    ? goal.unit === 'minutes'
                        ? `Коли відмітиш задачу виконаною, до «${goal.title}» додасться ${formatMinutes(minutes)}.`
                        : `Коли відмітиш задачу виконаною, до «${goal.title}» додасться 1 раз.`
                    : 'Задача не зараховується в жодну ціль.'}
            </Text>

            <SheetButtons
                onConfirm={() => onConfirm(goal ? { goalId: goal.id, amount: goal.unit === 'minutes' ? minutes : 1 } : null)}
                onClose={onClose}
            />
        </>
    );
}

const styles = StyleSheet.create({
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    amountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
    },
    label: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    stepper: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    amount: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
        minWidth: 90,
        textAlign: 'center',
    },
    hint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
});