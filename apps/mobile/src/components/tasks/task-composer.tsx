import { type ReactNode, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Button3D } from '@/components/ui/button-3d';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import type { Goal } from '@/features/goals/goals-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import type { TaskGoalLink } from '@/features/tasks/tasks-repo';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';
import { popIn } from '@/lib/motion';

import { GoalLinkChip } from './goal-link';
import { type Schedule, ScheduleFields, scheduleError, scheduleRemindAt } from './schedule-fields';

export type TaskDraft = {
    title: string;
    dueDate: string | null;
    /** Коли нагадати (мс) або null. */
    remindAt: number | null;
    goal: TaskGoalLink | null;
};

type Props = {
    busy: boolean;
    /** Активні цілі, до яких можна прив'язати задачу. */
    goals: Goal[];
    /** На який день пропонувати задачу; без нього — сьогодні. */
    day?: string;
    /** Кнопка поруч із «Нова задача», поки форму не відкрито. */
    beside?: ReactNode;
    onAdd: (draft: TaskDraft) => void;
};

/** Нова задача: спершу лише кнопка, а після натискання — форма з назвою, днем, нагадуванням і ціллю. */
export function TaskComposer({ busy, goals, day, beside, onAdd }: Props) {
    const [open, setOpen] = useState(false);

    if (!open) {
        const button = (
            <Button3D
                flex={beside !== undefined}
                title="+ Нова задача"
                variant="primary"
                onPress={() => {
                    tapHaptic();
                    setOpen(true);
                }}
            />
        );
        if (beside === undefined) return button;
        return (
            <View style={styles.buttons}>
                {button}
                {beside}
            </View>
        );
    }

    return (
        <Animated.View entering={popIn()}>
            <TaskForm
                busy={busy}
                goals={goals}
                day={day}
                onAdd={(draft) => {
                    onAdd(draft);
                    setOpen(false);
                }}
                onCancel={() => setOpen(false)}
            />
        </Animated.View>
    );
}

function TaskForm({ busy, goals, day, onAdd, onCancel }: Omit<Props, 'beside'> & { onCancel: () => void }) {
    const theme = useTheme();
    const [title, setTitle] = useState('');
    const [schedule, setSchedule] = useState<Schedule>(() => ({ day: day ?? localDateKey(new Date()), clock: null }));
    const [shownDay, setShownDay] = useState(day);
    const [goal, setGoal] = useState<TaskGoalLink | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Поки форма відкрита, у календарі вибрали інший день: переносимо задачу туди, назва лишається.
    if (day !== undefined && day !== shownDay) {
        setShownDay(day);
        setSchedule((prev) => ({ ...prev, day }));
        setError(null);
    }

    const canAdd = title.trim().length > 0 && !busy;

    const handleAdd = () => {
        const trimmed = title.trim();
        if (!trimmed || busy) return;
        const problem = scheduleError(schedule);
        if (problem) {
            setError(problem);
            return;
        }
        tapHaptic();
        onAdd({ title: trimmed, dueDate: schedule.day, remindAt: scheduleRemindAt(schedule), goal });
    };

    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
            <Text style={[styles.heading, { color: theme.text }]}>Нова задача</Text>

            <TextInput
                style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
                value={title}
                onChangeText={setTitle}
                placeholder="Що треба зробити?"
                placeholderTextColor={theme.textSecondary}
                returnKeyType="done"
                onSubmitEditing={handleAdd}
                autoFocus
                maxLength={200}
            />

            <ScheduleFields
                value={schedule}
                onChange={(next) => {
                    setSchedule(next);
                    setError(null);
                }}
                extra={<GoalLinkChip goals={goals} value={goal} onChange={setGoal} />}
            />

            {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <View style={styles.buttons}>
                <Button3D flex title="Додати" variant="highlight" disabled={!canAdd} onPress={handleAdd} />
                <Button3D flex title="Скасувати" variant="secondary" onPress={onCancel} />
            </View>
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
    },
    heading: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    input: {
        height: 47,
        borderRadius: Radius.md,
        borderWidth: 1,
        paddingHorizontal: Spacing.three,
        fontFamily: Fonts.regular,
        fontSize: 16,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
        marginTop: Spacing.one,
    },
});