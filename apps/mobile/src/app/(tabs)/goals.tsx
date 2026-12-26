import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LevelCard } from '@/components/achievements/level-card';
import { GoalCard } from '@/components/goals/goal-card';
import { type GoalDraft, GoalForm } from '@/components/goals/goal-form';
import { PeriodReport } from '@/components/goals/period-report';
import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, MaxContentWidth, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import type { LevelState } from '@/features/achievements/achievements';
import { syncAchievements } from '@/features/achievements/achievements-repo';
import { confirmAction } from '@/features/chat/confirm';
import { type Streak, formatAmount, formatDays, formatMinutes } from '@/features/goals/goal-progress';
import {
    type GoalTimer,
    LONG_TIMER_MINUTES,
    clearGoalTimer,
    loadGoalTimer,
    startGoalTimer,
    timerMinutes,
} from '@/features/goals/goal-timer';
import {
    type GoalLog,
    type GoalWithProgress,
    addGoal,
    deleteGoal,
    deleteLog,
    getStreak,
    listGoals,
    logGoal,
    moveLog,
    undoLastLog,
    updateGoal,
} from '@/features/goals/goals-repo';
import { refreshStreakReminder } from '@/features/goals/streak-reminder';
import { syncTaskReminders } from '@/features/tasks/task-reminders';
import { type Task, completeTask, listOpenTasks } from '@/features/tasks/tasks-repo';
import { useLiveReload } from '@/hooks/use-live-reload';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic } from '@/lib/haptics';
import { popIn, softFade } from '@/lib/motion';

/** Невиконані задачі, розкладені за цілями. */
function groupTasksByGoal(tasks: Task[]): Map<number, Task[]> {
    const byGoal = new Map<number, Task[]>();
    for (const task of tasks) {
        if (task.goalId === null) continue;
        const list = byGoal.get(task.goalId) ?? [];
        list.push(task);
        byGoal.set(task.goalId, list);
    }
    return byGoal;
}

const NO_TASKS: Task[] = [];

/** Плашка серії днів: кораловий вогник, коли серія жива. */
function StreakCard({ streak }: { streak: Streak }) {
    const theme = useTheme();
    const alive = streak.current > 0;
    const hint = !alive
        ? 'Додай перший запис сьогодні, і почнеться серія днів.'
        : streak.activeToday
            ? 'Сьогодні вже зараховано. Так тримати!'
            : 'Зроби сьогодні хоч щось для будь-якої цілі, щоб не втратити серію.';

    return (
        <View
            style={[
                styles.streak,
                alive
                    ? { backgroundColor: theme.highlight, borderColor: theme.highlight, borderBottomColor: theme.highlightShadow }
                    : { backgroundColor: theme.accentSoft, borderColor: theme.border, borderBottomColor: theme.border },
            ]}>
            <Icon name="flame" size={36} color={alive ? theme.onHighlight : theme.accent} />
            <View style={styles.streakText}>
                <Text style={[styles.streakTitle, { color: alive ? theme.onHighlight : theme.text }]}>
                    {alive ? `${formatDays(streak.current)} поспіль` : 'Серії ще немає'}
                </Text>
                <Text style={[styles.streakHint, { color: alive ? theme.onHighlight : theme.textSecondary }]}>
                    {hint}
                </Text>
            </View>
        </View>
    );
}

export default function GoalsScreen() {
    const theme = useTheme();
    const { width } = useWindowDimensions();
    const wide = width >= WideBreakpoint;
    const [goals, setGoals] = useState<GoalWithProgress[] | null>(null);
    const [streak, setStreak] = useState<Streak>({ current: 0, activeToday: false });
    const [tasksByGoal, setTasksByGoal] = useState<Map<number, Task[]>>(() => new Map());
    // Рівень досягнень; null — ще рахується або не вдалося порахувати.
    const [level, setLevel] = useState<LevelState | null>(null);
    // Лічильник оновлень: підсумки перечитують записи, коли він змінюється.
    const [version, setVersion] = useState(0);
    const [isAdding, setIsAdding] = useState(false);
    // Яку ціль зараз редагуємо: її картка замінюється формою.
    const [editingId, setEditingId] = useState<number | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Запущений таймер цілі; null — жоден не йде.
    const [timer, setTimer] = useState<GoalTimer | null>(null);

    const reload = useCallback(async () => {
        try {
            const [list, nextStreak, openTasks, savedTimer] = await Promise.all([
                listGoals(),
                getStreak(),
                listOpenTasks(500),
                loadGoalTimer(),
            ]);
            // Ціль таймера видалили чи змінили на «рази»: такий таймер уже нікуди записати.
            const timerGoal = savedTimer ? list.find((goal) => goal.id === savedTimer.goalId) : undefined;
            if (savedTimer && timerGoal?.unit !== 'minutes') {
                await clearGoalTimer().catch(() => {});
                setTimer(null);
            } else {
                setTimer(savedTimer);
            }
            setGoals(list);
            setStreak(nextStreak);
            setTasksByGoal(groupTasksByGoal(openTasks));
            setVersion((v) => v + 1);
            setError(null);
        } catch {
            setError('Не вдалося відкрити цілі.');
            setGoals((prev) => prev ?? []);
        }
        // Рівень рахуємо окремо: якщо не вдасться, цілі все одно працюють.
        syncAchievements()
            .then((snapshot) => setLevel(snapshot.level))
            .catch(() => {});
    }, []);

    // Оновлюємо щоразу, коли вкладка відкривається: новий день або тиждень змінює прогрес.
    useLiveReload(reload);

    // Виконує зміну і перечитує дані. Поки триває зміна, інші дії неактивні.
    const run = async (action: () => Promise<unknown>) => {
        setIsBusy(true);
        try {
            await action();
        } catch {
            setError('Не вдалося зберегти зміну.');
        } finally {
            await reload();
            setIsBusy(false);
            // Записали щось сьогодні: вечірнє нагадування на сьогодні вже не потрібне.
            refreshStreakReminder();
        }
    };

    const handleSave = (draft: GoalDraft) => {
        void run(async () => {
            await addGoal(draft);
            successHaptic();
            setIsAdding(false);
        });
    };

    const handleStartTimer = (goal: GoalWithProgress) => {
        if (timer) return;
        startGoalTimer(goal.id)
            .then(setTimer)
            .catch(() => setError('Не вдалося запустити таймер.'));
    };

    // Зупинка: час записується в ціль; менше хвилини — нічого не записуємо.
    const handleStopTimer = async (goal: GoalWithProgress) => {
        if (!timer || timer.goalId !== goal.id) return;
        const minutes = timerMinutes(timer);
        if (minutes < 1) {
            await clearGoalTimer().catch(() => {});
            setTimer(null);
            return;
        }
        if (minutes >= LONG_TIMER_MINUTES) {
            const confirmed = await confirmAction({
                title: 'Записати весь час?',
                message: `Таймер працював ${formatMinutes(minutes)}. Можливо, його забули зупинити. Записати все в «${goal.title}»?`,
                confirmText: 'Записати',
            });
            if (!confirmed) return;
        }
        setTimer(null);
        successHaptic();
        // Спершу запис, потім очищення: якщо запис не вдасться, таймер лишиться.
        void run(async () => {
            await logGoal(goal.id, minutes);
            await clearGoalTimer();
        });
    };

    const handleCancelTimer = async () => {
        const confirmed = await confirmAction({
            title: 'Скасувати таймер?',
            message: 'Час із таймера не запишеться.',
            confirmText: 'Не записувати',
        });
        if (!confirmed) return;
        await clearGoalTimer().catch(() => {});
        setTimer(null);
    };

    const handleLog = (goal: GoalWithProgress, amount: number) => {
        successHaptic();
        void run(() => logGoal(goal.id, amount));
    };

    // Виконана задача сама зараховується в ціль; нагадування про неї більше не потрібне.
    const handleCompleteTask = (task: Task) => {
        successHaptic();
        void run(async () => {
            await completeTask(task.id);
            await syncTaskReminders().catch(() => {});
        });
    };

    const handleUpdate = (goal: GoalWithProgress, draft: GoalDraft) => {
        void run(async () => {
            await updateGoal(goal.id, {
                title: draft.title,
                emoji: draft.emoji,
                target: draft.target,
                period: draft.period,
            });
            successHaptic();
            setEditingId(null);
        });
    };

    const handleDelete = async (goal: GoalWithProgress) => {
        const confirmed = await confirmAction({
            title: 'Видалити ціль?',
            message: (tasksByGoal.get(goal.id)?.length ?? 0) > 0
                ? `«${goal.title}» буде видалено разом з усіма записами. Задачі цілі лишаться в списку, але вже без цілі.`
                : `«${goal.title}» буде видалено разом з усіма записами.`,
            confirmText: 'Видалити',
        });
        if (!confirmed) return;
        setEditingId(null);
        void run(() => deleteGoal(goal.id));
    };

    const handleDeleteLog = async (log: GoalLog) => {
        const confirmed = await confirmAction({
            title: 'Видалити запис?',
            message: `«${log.title}»: ${formatAmount(log.unit, log.amount)}.`,
            confirmText: 'Видалити',
        });
        if (confirmed) void run(() => deleteLog(log.id));
    };

    const handleMoveLog = (log: GoalLog, day: string) => {
        void run(async () => {
            await moveLog(log.id, day);
            successHaptic();
        });
    };

    return (
        <SafeAreaView
            style={[styles.screen, { backgroundColor: theme.background }]}
            edges={wide ? ['top', 'bottom'] : ['top']}>
            <View style={styles.content}>
                <View style={styles.header}>
                    <Text style={[styles.title, { color: theme.text }]}>Цілі</Text>
                    <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                        Години й звички, які важливі для тебе
                    </Text>
                </View>

                {goals === null ? (
                    <View style={styles.center}>
                        <ActivityIndicator color={theme.accent} />
                    </View>
                ) : (
                    <FlatList
                        style={styles.list}
                        data={goals}
                        keyExtractor={(goal) => String(goal.id)}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.listContent}
                        ListHeaderComponent={
                            <View style={styles.listHeader}>
                                <StreakCard streak={streak} />
                                {level ? (
                                    <LevelCard level={level} onPress={() => router.push('/achievements')} />
                                ) : undefined}
                                {goals.length > 0 ? (
                                    <PeriodReport
                                        goals={goals}
                                        version={version}
                                        busy={isBusy}
                                        onDeleteLog={(log) => void handleDeleteLog(log)}
                                        onMoveLog={handleMoveLog}
                                    />
                                ) : undefined}
                                {error ? (
                                    <Text style={[styles.error, { color: theme.danger }]}>{error}</Text>
                                ) : undefined}
                                {isAdding ? (
                                    <Animated.View entering={popIn()}>
                                        <GoalForm busy={isBusy} onSave={handleSave} onCancel={() => setIsAdding(false)} />
                                    </Animated.View>
                                ) : (
                                    <Button3D
                                        title="Нова ціль"
                                        icon="add"
                                        variant="primary"
                                        onPress={() => {
                                            setEditingId(null);
                                            setIsAdding(true);
                                        }}
                                    />
                                )}
                            </View>
                        }
                        renderItem={({ item }) =>
                            item.id === editingId ? (
                                <Animated.View entering={softFade()}>
                                    <GoalForm
                                        initial={item}
                                        busy={isBusy}
                                        onSave={(draft) => handleUpdate(item, draft)}
                                        onCancel={() => setEditingId(null)}
                                        onDelete={() => void handleDelete(item)}
                                    />
                                </Animated.View>
                            ) : (
                                <GoalCard
                                    goal={item}
                                    tasks={tasksByGoal.get(item.id) ?? NO_TASKS}
                                    disabled={isBusy}
                                    onLog={handleLog}
                                    onCompleteTask={handleCompleteTask}
                                    onUndo={(goal) => void run(() => undoLastLog(goal.id))}
                                    onEdit={(goal) => {
                                        setIsAdding(false);
                                        setEditingId(goal.id);
                                    }}
                                    timer={timer}
                                    onStartTimer={handleStartTimer}
                                    onStopTimer={(goal) => void handleStopTimer(goal)}
                                    onCancelTimer={() => void handleCancelTimer()}
                                />
                            )
                        }
                        ListEmptyComponent={
                            isAdding ? undefined : (
                                <Animated.View entering={softFade()} style={styles.empty}>
                                    <Text style={[styles.emptyTitle, { color: theme.text }]}>Постав першу ціль</Text>
                                    <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                                        Наприклад, «англійська 3 години на тиждень» або «спорт 3 рази на тиждень».
                                        Відмічай зроблене кнопками на картці, і Fill рахуватиме прогрес і серію днів.
                                    </Text>
                                </Animated.View>
                            )
                        }
                        ListFooterComponent={
                            goals.length > 0 ? (
                                <Text style={[styles.hint, { color: theme.textSecondary }]}>
                                    Таймер на картці рахує час сам: коли зупиниш, він запишеться в ціль. Стрілка назад скасовує останній запис, олівець змінює ціль: назву, значок, мету чи період, там же її можна видалити. Торкнись дня в підсумках, щоб видалити чи перенести його записи. Задачу можна прив’язати до цілі у вкладці «Задачі»: виконана, вона зарахується сюди сама.
                                </Text>
                            ) : undefined
                        }
                    />
                )}
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    center: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    content: {
        flex: 1,
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        paddingHorizontal: Spacing.three,
    },
    header: {
        paddingTop: Spacing.two,
        paddingBottom: Spacing.two,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 30,
    },
    subtitle: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    list: {
        flex: 1,
    },
    listContent: {
        paddingTop: Spacing.one,
        paddingBottom: Spacing.five,
    },
    listHeader: {
        gap: Spacing.three,
        marginBottom: Spacing.three,
    },
    streak: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    streakText: {
        flex: 1,
        gap: 2,
    },
    streakTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 20,
    },
    streakHint: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
        lineHeight: 18,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
    empty: {
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.four,
        paddingHorizontal: Spacing.three,
    },
    emptyTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 20,
    },
    emptyText: {
        fontFamily: Fonts.regular,
        fontSize: 15,
        lineHeight: 21,
        textAlign: 'center',
    },
    hint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
        marginTop: Spacing.one,
    },
});