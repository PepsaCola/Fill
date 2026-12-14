import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Button3D } from '@/components/ui/button-3d';
import { Fonts } from '@/constants/theme';
import type { Goal } from '@/features/goals/goals-repo';
import { describeRepeat } from '@/features/tasks/task-repeat';
import type { Task, TaskGoalLink } from '@/features/tasks/tasks-repo';
import { useTheme } from '@/hooks/use-theme';
import { warningHaptic } from '@/lib/haptics';

import { GoalLinkChip } from './goal-link';
import { type Schedule, ScheduleFields, scheduleError, scheduleOfTask, scheduleRemindAt } from './schedule-fields';

export type TaskChange = {
    dueDate: string | null;
    remindAt: number | null;
    goal: TaskGoalLink | null;
};

type Props = {
    /** Задача, яку редагуємо; null — вікно закрите. */
    task: Task | null;
    /** Активні цілі, до яких можна прив'язати задачу. */
    goals: Goal[];
    onSave: (task: Task, change: TaskChange) => void;
    onDelete: (task: Task) => void;
    onClose: () => void;
};

/** Вікно задачі: перенести на інший день, змінити нагадування чи ціль, видалити. */
export function TaskEditSheet({ task, goals, onSave, onDelete, onClose }: Props) {
    return (
        <BottomSheet visible={task !== null} title={task?.title ?? ''} onClose={onClose}>
            {task ? (
                <EditBody task={task} goals={goals} onSave={onSave} onDelete={onDelete} onClose={onClose} />
            ) : undefined}
        </BottomSheet>
    );
}

function EditBody({ task, goals, onSave, onDelete, onClose }: Omit<Props, 'task'> & { task: Task }) {
    const theme = useTheme();
    const [schedule, setSchedule] = useState<Schedule>(() => scheduleOfTask(task));
    const [goal, setGoal] = useState<TaskGoalLink | null>(() =>
        task.goalId !== null ? { goalId: task.goalId, amount: task.goalAmount ?? 1 } : null,
    );
    const [error, setError] = useState<string | null>(null);
    // Видалення — у два натискання, щоб не стерти задачу випадково.
    const [confirmDelete, setConfirmDelete] = useState(false);

    const save = () => {
        const problem = scheduleError(schedule);
        if (problem) {
            setError(problem);
            return;
        }
        onSave(task, { dueDate: schedule.day, remindAt: scheduleRemindAt(schedule), goal });
    };

    return (
        <>
            <ScheduleFields
                value={schedule}
                onChange={(next) => {
                    setSchedule(next);
                    setError(null);
                }}
                extra={<GoalLinkChip goals={goals} value={goal} onChange={setGoal} />}
            />

            {task.repeat && task.remindAt !== null ? (
                <Text style={[styles.note, { color: theme.textSecondary }]}>
                    {schedule.clock
                        ? `🔁 Повторюється ${describeRepeat(task.repeat, task.remindAt)}. Змінити повтор можна в чаті.`
                        : '🔁 Без нагадування повтор вимкнеться.'}
                </Text>
            ) : undefined}

            {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <SheetButtons onConfirm={save} onClose={onClose} />

            <Button3D
                title={confirmDelete ? 'Точно видалити? Натисни ще раз' : 'Видалити задачу'}
                variant={confirmDelete ? 'danger' : 'secondary'}
                onPress={() => {
                    if (confirmDelete) {
                        onDelete(task);
                    } else {
                        warningHaptic();
                        setConfirmDelete(true);
                    }
                }}
            />
        </>
    );
}

const styles = StyleSheet.create({
    note: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
});