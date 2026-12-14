import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { currentPeriodWord, describeTarget, formatAmount } from '@/features/goals/goal-progress';
import type { GoalWithProgress } from '@/features/goals/goals-repo';
import { DEFAULT_GOAL_MINUTES } from '@/features/tasks/task-goal';
import type { Task } from '@/features/tasks/tasks-repo';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';
import { softFade, usePopIn } from '@/lib/motion';

/** Швидкі кнопки: скільки додати одним натисканням. */
const QUICK_MINUTES = [15, 30, 60];
/** Скільки задач цілі показувати на картці; решта — у вкладці «Задачі». */
const MAX_TASKS = 3;

type Props = {
    goal: GoalWithProgress;
    /** Невиконані задачі, прив'язані до цієї цілі. */
    tasks: Task[];
    disabled: boolean;
    onLog: (goal: GoalWithProgress, amount: number) => void;
    onUndo: (goal: GoalWithProgress) => void;
    onEdit: (goal: GoalWithProgress) => void;
    onCompleteTask: (task: Task) => void;
};

/** Картка цілі: прогрес за день, тиждень чи місяць, задачі цілі і кнопки «+15 хв», «+1 раз». */
export function GoalCard({ goal, tasks, disabled, onLog, onUndo, onEdit, onCompleteTask }: Props) {
    const theme = useTheme();
    const share = Math.min(1, goal.done / goal.target);
    const isComplete = goal.done >= goal.target;
    const progress = useSharedValue(share);
    // Картки цілей випливають по черзі, коли відкривається вкладка.
    const entering = usePopIn();

    useEffect(() => {
        progress.value = withTiming(share, { duration: 450 });
    }, [share, progress]);

    const fillStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
    const periodLabel = currentPeriodWord(goal.period);
    const amounts = goal.unit === 'minutes' ? QUICK_MINUTES : [1];

    return (
        <Animated.View entering={entering}>
            <Pressable
                accessibilityHint="Утримуй, щоб змінити ціль"
                onLongPress={() => {
                    tapHaptic();
                    onEdit(goal);
                }}
                style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.header}>
                    <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
                        <Text style={styles.emoji}>{goal.emoji}</Text>
                    </View>
                    <View style={styles.headerText}>
                        <Text style={[styles.title, { color: theme.text }]} numberOfLines={2}>
                            {goal.title}
                        </Text>
                        <Text style={[styles.target, { color: theme.textSecondary }]}>
                            {describeTarget(goal.unit, goal.target, goal.period)}
                        </Text>
                    </View>
                    {goal.done > 0 ? (
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Скасувати останній запис"
                            hitSlop={10}
                            disabled={disabled}
                            onPress={() => {
                                tapHaptic();
                                onUndo(goal);
                            }}
                            style={({ pressed }) => [
                                styles.undo,
                                { backgroundColor: theme.background, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 },
                            ]}>
                            <Icon name="undo" size={16} color={theme.textSecondary} />
                        </Pressable>
                    ) : undefined}
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Змінити ціль"
                        hitSlop={10}
                        disabled={disabled}
                        onPress={() => {
                            tapHaptic();
                            onEdit(goal);
                        }}
                        style={({ pressed }) => [
                            styles.undo,
                            { backgroundColor: theme.background, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 },
                        ]}>
                        <Icon name="edit" size={16} color={theme.textSecondary} />
                    </Pressable>
                </View>

                <View style={styles.progressRow}>
                    <Text style={[styles.progressText, { color: isComplete ? theme.success : theme.text }]}>
                        {isComplete
                            ? `🎉 Виконано ${periodLabel}: ${formatAmount(goal.unit, goal.done)}`
                            : `${formatAmount(goal.unit, goal.done)} з ${formatAmount(goal.unit, goal.target)} ${periodLabel}`}
                    </Text>
                </View>
                <View style={[styles.track, { backgroundColor: theme.background }]}>
                    <Animated.View
                        style={[styles.fill, { backgroundColor: isComplete ? theme.success : theme.highlight }, fillStyle]}
                    />
                </View>

                {tasks.length > 0 ? (
                    <View style={[styles.tasks, { borderColor: theme.border }]}>
                        <Text style={[styles.tasksTitle, { color: theme.textSecondary }]}>Задачі для цілі</Text>
                        {tasks.slice(0, MAX_TASKS).map((task) => (
                            <Animated.View key={task.id} entering={softFade()}>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Позначити виконаною: ${task.title}`}
                                    disabled={disabled}
                                    onPress={() => onCompleteTask(task)}
                                    style={({ pressed }) => [styles.taskRow, { opacity: disabled ? 0.5 : pressed ? 0.6 : 1 }]}>
                                    <View style={[styles.checkbox, { borderColor: theme.accent }]} />
                                    <Text style={[styles.taskTitle, { color: theme.text }]} numberOfLines={1}>
                                        {task.title}
                                    </Text>
                                    {goal.unit === 'minutes' ? (
                                        <Text style={[styles.taskAmount, { color: theme.textSecondary }]}>
                                            +{formatAmount(goal.unit, task.goalAmount ?? DEFAULT_GOAL_MINUTES)}
                                        </Text>
                                    ) : undefined}
                                </Pressable>
                            </Animated.View>
                        ))}
                        {tasks.length > MAX_TASKS ? (
                            <Text style={[styles.tasksMore, { color: theme.textSecondary }]}>
                                І ще {tasks.length - MAX_TASKS} у вкладці «Задачі»
                            </Text>
                        ) : undefined}
                    </View>
                ) : undefined}

                <View style={styles.quickRow}>
                    {amounts.map((amount) => (
                        <Pressable
                            key={amount}
                            accessibilityRole="button"
                            accessibilityLabel={`Додати ${formatAmount(goal.unit, amount)}`}
                            disabled={disabled}
                            onPress={() => onLog(goal, amount)}
                            style={({ pressed }) => [
                                styles.quick,
                                {
                                    backgroundColor: theme.background,
                                    borderColor: theme.border,
                                    opacity: disabled ? 0.5 : 1,
                                    transform: [{ translateY: pressed ? 2 : 0 }],
                                },
                            ]}>
                            <Text style={[styles.quickText, { color: theme.accent }]}>
                                +{formatAmount(goal.unit, amount)}
                            </Text>
                        </Pressable>
                    ))}
                </View>
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
        marginBottom: Spacing.three,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
    },
    badge: {
        width: 44,
        height: 44,
        borderRadius: Radius.md,
        alignItems: 'center',
        justifyContent: 'center',
    },
    emoji: {
        fontSize: 22,
    },
    headerText: {
        flex: 1,
        gap: 2,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 17,
    },
    target: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    undo: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    progressRow: {
        marginTop: Spacing.one,
    },
    progressText: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
    track: {
        height: 12,
        borderRadius: 6,
        overflow: 'hidden',
    },
    fill: {
        height: '100%',
        borderRadius: 6,
    },
    tasks: {
        gap: Spacing.two,
        paddingTop: Spacing.two,
        borderTopWidth: 1,
    },
    tasksTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 12,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    taskRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    checkbox: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
    },
    taskTitle: {
        flex: 1,
        fontFamily: Fonts.semibold,
        fontSize: 15,
    },
    taskAmount: {
        fontFamily: Fonts.bold,
        fontSize: 13,
    },
    tasksMore: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    quickRow: {
        flexDirection: 'row',
        gap: Spacing.two,
        marginTop: Spacing.one,
    },
    quick: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        borderBottomWidth: 3,
    },
    quickText: {
        fontFamily: Fonts.extrabold,
        fontSize: 14,
    },
});