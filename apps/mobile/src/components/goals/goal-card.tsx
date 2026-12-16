import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Badge } from '@/components/ui/badge';
import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { currentPeriodWord, describeTarget, formatAmount, formatMinutes } from '@/features/goals/goal-progress';
import { type GoalTimer, formatElapsed, timerMinutes } from '@/features/goals/goal-timer';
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
    /** Запущений таймер (будь-якої цілі); null — жоден не йде. */
    timer: GoalTimer | null;
    onStartTimer: (goal: GoalWithProgress) => void;
    onStopTimer: (goal: GoalWithProgress) => void;
    onCancelTimer: () => void;
};

/** Таймер, що йде: час як на годиннику, скільки запишеться, і кнопки «Зупинити» та «Скасувати». */
function TimerPanel({
                        timer,
                        disabled,
                        onStop,
                        onCancel,
                    }: {
    timer: GoalTimer;
    disabled: boolean;
    onStop: () => void;
    onCancel: () => void;
}) {
    const theme = useTheme();
    const [now, setNow] = useState(() => Date.now());

    // Оновлюємо раз на секунду; сам час рахуємо від старту, тож він не збивається.
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);

    const minutes = timerMinutes(timer, now);
    return (
        <Animated.View entering={softFade()} style={[styles.timer, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
            <View style={styles.timerClockRow}>
                <Icon name="timer" size={30} weight="semibold" color={theme.accent} />
                <Text
                    style={[styles.timerClock, { color: theme.accent }]}
                    accessibilityRole="timer"
                    accessibilityLabel={`Таймер: ${formatMinutes(minutes)}`}>
                    {formatElapsed(now - timer.startedAt)}
                </Text>
            </View>
            <Text style={[styles.timerHint, { color: theme.textSecondary }]}>
                {minutes > 0
                    ? `Запишеться ${formatMinutes(minutes)}. Таймер іде, навіть якщо закрити застосунок.`
                    : 'Менше хвилини: поки нічого записувати. Таймер іде, навіть якщо закрити застосунок.'}
            </Text>
            <View style={styles.timerButtons}>
                <Button3D flex title="Зупинити" icon="stop" variant="highlight" disabled={disabled} onPress={onStop} />
                <Button3D flex title="Скасувати" variant="secondary" disabled={disabled} onPress={onCancel} />
            </View>
        </Animated.View>
    );
}

/** Картка цілі: прогрес за день, тиждень чи місяць, задачі цілі і кнопки «+15 хв», «+1 раз». */
export function GoalCard({
                             goal,
                             tasks,
                             disabled,
                             onLog,
                             onUndo,
                             onEdit,
                             onCompleteTask,
                             timer,
                             onStartTimer,
                             onStopTimer,
                             onCancelTimer,
                         }: Props) {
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
    // Таймер — лише для цілей у хвилинах; одночасно може йти лише один.
    const isTiming = timer?.goalId === goal.id;
    const otherTiming = timer !== null && !isTiming;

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
                    <Badge value={goal.emoji} fallback="flag" size={44} />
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
                    {isComplete ? <Icon name="check" size={16} weight="bold" color={theme.success} /> : undefined}
                    <Text style={[styles.progressText, { color: isComplete ? theme.success : theme.text }]}>
                        {isComplete
                            ? `Виконано ${periodLabel}: ${formatAmount(goal.unit, goal.done)}`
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

                {isTiming && timer ? (
                    <TimerPanel
                        timer={timer}
                        disabled={disabled}
                        onStop={() => onStopTimer(goal)}
                        onCancel={onCancelTimer}
                    />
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

                {goal.unit === 'minutes' && !isTiming ? (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Запустити таймер"
                        accessibilityHint={otherTiming ? 'Спершу зупини таймер іншої цілі' : undefined}
                        disabled={disabled || otherTiming}
                        onPress={() => {
                            tapHaptic();
                            onStartTimer(goal);
                        }}
                        style={({ pressed }) => [
                            styles.quick,
                            styles.timerStart,
                            {
                                backgroundColor: theme.background,
                                borderColor: theme.border,
                                opacity: disabled || otherTiming ? 0.5 : 1,
                                transform: [{ translateY: pressed ? 2 : 0 }],
                            },
                        ]}>
                        <Icon name={otherTiming ? 'timer' : 'play'} size={15} weight="semibold" color={theme.accent} />
                        <Text style={[styles.quickText, { color: theme.accent }]}>
                            {otherTiming ? 'Таймер уже йде в іншій цілі' : 'Запустити таймер'}
                        </Text>
                    </Pressable>
                ) : undefined}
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
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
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
    timerStart: {
        flex: 0,
        flexDirection: 'row',
        justifyContent: 'center',
        gap: Spacing.two,
    },
    timer: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        alignItems: 'center',
    },
    timerClockRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    timerClock: {
        fontFamily: Fonts.extrabold,
        fontSize: 36,
        fontVariant: ['tabular-nums'],
    },
    timerHint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
        textAlign: 'center',
    },
    timerButtons: {
        flexDirection: 'row',
        gap: Spacing.two,
        alignSelf: 'stretch',
    },
});