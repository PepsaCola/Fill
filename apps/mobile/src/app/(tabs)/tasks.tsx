import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
    ActivityIndicator,
    SectionList,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { describeGoalLink } from '@/components/tasks/goal-link';
import { type TaskDraft, TaskComposer } from '@/components/tasks/task-composer';
import { type TaskChange, TaskEditSheet } from '@/components/tasks/task-edit-sheet';
import { type CaptionLine, TaskRow } from '@/components/tasks/task-row';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, MaxContentWidth, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import { confirmAction } from '@/features/chat/confirm';
import { type Goal, listGoals } from '@/features/goals/goals-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { ensureNotificationPermission, syncTaskReminders } from '@/features/tasks/task-reminders';
import { describeRepeat } from '@/features/tasks/task-repeat';
import { formatReminderWhen } from '@/features/tasks/task-tools';
import {
    type Task,
    addTask,
    completeTask,
    deleteTask,
    listCompletedSince,
    listOpenTasks,
    reopenTask,
    rescheduleTask,
    setTaskGoal,
} from '@/features/tasks/tasks-repo';
import { useTheme } from '@/hooks/use-theme';
import { formatDayWeekday } from '@/lib/day-key';
import { softFade } from '@/lib/motion';

type TaskSection = {
    title: string;
    data: Task[];
    /** Чи показувати дату під назвою задачі. */
    showDate: boolean;
};

/** Підпис під задачею: дата, час нагадування, повтор і ціль, кожне з іконкою. */
function taskCaption(task: Task, showDate: boolean, goals: Goal[]): CaptionLine[] | undefined {
    if (task.completedAt !== null) return undefined;
    const lines: CaptionLine[] = [];
    if (task.remindAt !== null) {
        lines.push({ icon: 'alarm', text: formatReminderWhen(task.remindAt) });
        if (task.repeat) lines.push({ icon: 'repeat', text: describeRepeat(task.repeat, task.remindAt) });
    } else if (showDate && task.dueDate) {
        lines.push({ icon: 'calendar', text: formatDayWeekday(task.dueDate) });
    }
    const goal = task.goalId !== null ? goals.find((g) => g.id === task.goalId) : undefined;
    if (goal) lines.push({ icon: 'goals', text: describeGoalLink(goal, task.goalAmount) });
    return lines.length > 0 ? lines : undefined;
}

/** Розкладає задачі по групах: прострочені, сьогодні, заплановані, без дати, виконані сьогодні. */
function buildSections(open: Task[], done: Task[], today: string): TaskSection[] {
    const sections: TaskSection[] = [
        { title: 'Прострочені', data: open.filter((t) => t.dueDate !== null && t.dueDate < today), showDate: true },
        { title: 'Сьогодні', data: open.filter((t) => t.dueDate === today), showDate: false },
        { title: 'Заплановані', data: open.filter((t) => t.dueDate !== null && t.dueDate > today), showDate: true },
        { title: 'Без дати', data: open.filter((t) => t.dueDate === null), showDate: false },
        { title: 'Виконано сьогодні', data: done, showDate: false },
    ];
    return sections.filter((s) => s.data.length > 0);
}

/** Плашка «прогрес дня»: скільки задач на сьогодні вже виконано. */
function DayProgress({ done, total }: { done: number; total: number }) {
    const theme = useTheme();
    const progress = useSharedValue(0);
    const share = total > 0 ? done / total : 0;
    const isComplete = total > 0 && done >= total;

    useEffect(() => {
        progress.value = withTiming(share, { duration: 500 });
    }, [share, progress]);

    const fillStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

    return (
        <Animated.View
            entering={softFade()}
            style={[styles.progressCard, { backgroundColor: theme.accentSoft, borderColor: theme.border }]}>
            <View style={styles.progressTop}>
                <View style={styles.progressLabel}>
                    {isComplete ? <Icon name="check" size={17} weight="bold" color={theme.success} /> : undefined}
                    <Text style={[styles.progressTitle, { color: theme.text }]}>
                        {isComplete ? 'Усе на сьогодні зроблено' : 'Прогрес дня'}
                    </Text>
                </View>
                <Text style={[styles.progressCount, { color: theme.accent }]}>
                    {done} з {total}
                </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: theme.background }]}>
                <Animated.View
                    style={[
                        styles.progressFill,
                        { backgroundColor: isComplete ? theme.success : theme.highlight },
                        fillStyle,
                    ]}
                />
            </View>
        </Animated.View>
    );
}

/** Порожній список: підказка, як додати першу задачу. */
function EmptyState() {
    const theme = useTheme();
    return (
        <Animated.View entering={softFade()} style={styles.empty}>
            <View style={[styles.emptyBadge, { backgroundColor: theme.accentSoft }]}>
                <Icon name="sun" size={40} color={theme.accent} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>Список порожній</Text>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                Додай задачу тут або попроси Fill у чаті: «нагадай завтра о 9:00 подзвонити мамі».
            </Text>
        </Animated.View>
    );
}

export default function TasksScreen() {
    const theme = useTheme();
    const { width } = useWindowDimensions();
    const wide = width >= WideBreakpoint;
    const [open, setOpen] = useState<Task[] | null>(null);
    const [done, setDone] = useState<Task[]>([]);
    const [goals, setGoals] = useState<Goal[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    // Задача, відкрита у вікні редагування.
    const [editing, setEditing] = useState<Task | null>(null);

    const reload = useCallback(async () => {
        // Спершу узгоджуємо нагадування: повторювані задачі могли перейти на новий день.
        await syncTaskReminders().catch(() => {});
        try {
            const startOfDay = new Date();
            startOfDay.setHours(0, 0, 0, 0);
            const [openTasks, doneTasks, activeGoals] = await Promise.all([
                listOpenTasks(500),
                listCompletedSince(startOfDay.getTime(), 100),
                listGoals(),
            ]);
            setOpen(openTasks);
            setDone(doneTasks);
            setGoals(activeGoals);
            setError(null);
        } catch {
            setError('Не вдалося відкрити список задач.');
            setOpen((prev) => prev ?? []);
        }
    }, []);

    // Оновлюємо список щоразу, коли вкладка відкривається: задачі могли змінити в чаті.
    useFocusEffect(
        useCallback(() => {
            void reload();
        }, [reload]),
    );

    // Виконує зміну і перечитує список. Поки триває зміна, інші дії неактивні.
    const run = async (action: () => Promise<unknown>) => {
        setIsBusy(true);
        let failure: string | null = null;
        try {
            await action();
        } catch (e) {
            failure =
                e instanceof Error && e.message === 'notifications-denied'
                    ? 'Задачу збережено, але сповіщення заборонені в налаштуваннях телефону, тож нагадування не прийде.'
                    : 'Не вдалося змінити список задач.';
        }
        // Перечитування очищає старі помилки, тож нову показуємо вже після нього.
        await reload();
        if (failure) setError(failure);
        setIsBusy(false);
    };

    const handleAdd = (draft: TaskDraft) => {
        void run(async () => {
            await addTask(draft);
            // Нагадування без дозволу на сповіщення не прийде: просимо дозвіл одразу.
            if (draft.remindAt !== null && (await ensureNotificationPermission()) === 'denied') {
                throw new Error('notifications-denied');
            }
        });
    };

    const handleSave = (task: Task, change: TaskChange) => {
        setEditing(null);
        void run(async () => {
            await rescheduleTask(task.id, change.dueDate, change.remindAt);
            await setTaskGoal(task.id, change.goal);
            if (change.remindAt !== null && (await ensureNotificationPermission()) === 'denied') {
                throw new Error('notifications-denied');
            }
        });
    };

    // Видалення з вікна задачі: там уже було підтвердження другим натисканням.
    const handleDeleteFromSheet = (task: Task) => {
        setEditing(null);
        void run(() => deleteTask(task.id));
    };

    const handleToggle = (task: Task) => {
        void run(() => (task.completedAt === null ? completeTask(task.id) : reopenTask(task.id)));
    };

    const handleDelete = async (task: Task) => {
        const confirmed = await confirmAction({
            title: 'Видалити задачу?',
            message: `«${task.title}» буде видалено назавжди разом із нагадуваннями.`,
            confirmText: 'Видалити',
        });
        if (confirmed) void run(() => deleteTask(task.id));
    };

    const today = localDateKey(new Date());
    const openCount = open?.length ?? 0;
    const sections = open ? buildSections(open, done, today) : [];
    // На сьогодні: прострочені й сьогоднішні невиконані плюс уже виконані сьогодні.
    const dueToday = open?.filter((t) => t.dueDate !== null && t.dueDate <= today).length ?? 0;
    const dayTotal = dueToday + done.length;

    return (
        <SafeAreaView
            style={[styles.screen, { backgroundColor: theme.background }]}
            edges={wide ? ['top', 'bottom'] : ['top']}>
            <View style={styles.content}>
                <View style={styles.header}>
                    <Text style={[styles.title, { color: theme.text }]}>Задачі</Text>
                    <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                        {openCount > 0 ? `Невиконаних: ${openCount}` : 'Усе зроблено'}
                    </Text>
                </View>

                <TaskComposer busy={isBusy} goals={goals} onAdd={handleAdd} />

                {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}

                {open === null ? (
                    <View style={styles.center}>
                        <ActivityIndicator color={theme.accent} />
                    </View>
                ) : (
                    <SectionList
                        style={styles.list}
                        sections={sections}
                        keyExtractor={(task) => String(task.id)}
                        keyboardShouldPersistTaps="handled"
                        stickySectionHeadersEnabled={false}
                        ListHeaderComponent={
                            dayTotal > 0 ? <DayProgress done={done.length} total={dayTotal} /> : undefined
                        }
                        renderSectionHeader={({ section }) => (
                            <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>
                                {section.title} · {section.data.length}
                            </Text>
                        )}
                        renderItem={({ item, section }) => (
                            <TaskRow
                                task={item}
                                caption={taskCaption(item, section.showDate, goals)}
                                disabled={isBusy}
                                onToggle={handleToggle}
                                onOpen={(task) => (task.completedAt === null ? setEditing(task) : void handleDelete(task))}
                            />
                        )}
                        ListEmptyComponent={<EmptyState />}
                        ListFooterComponent={
                            sections.length > 0 ? (
                                <Text style={[styles.hint, { color: theme.textSecondary }]}>
                                    Натисни на задачу, щоб відмітити. Утримуй, щоб перенести на інший день, змінити
                                    нагадування, прив’язати до цілі чи видалити. Повтор зручно задавати через чат:
                                    «нагадуй щопонеділка о 9:00…».
                                </Text>
                            ) : undefined
                        }
                        contentContainerStyle={styles.listContent}
                    />
                )}
            </View>

            <TaskEditSheet
                task={editing}
                goals={goals}
                onSave={handleSave}
                onDelete={handleDeleteFromSheet}
                onClose={() => setEditing(null)}
            />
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
        gap: Spacing.two,
    },
    header: {
        paddingTop: Spacing.two,
        paddingBottom: Spacing.one,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 30,
    },
    subtitle: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    error: {
        fontFamily: Fonts.regular,
        fontSize: 14,
    },
    list: {
        flex: 1,
    },
    listContent: {
        paddingTop: Spacing.two,
        paddingBottom: Spacing.five,
    },
    progressCard: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    progressTop: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
    },
    progressLabel: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
        flexShrink: 1,
    },
    progressTitle: {
        flexShrink: 1,
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    progressCount: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    progressTrack: {
        height: 12,
        borderRadius: 6,
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: 6,
    },
    sectionTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 13,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        marginTop: Spacing.three,
        marginBottom: Spacing.two,
    },
    empty: {
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.five,
        paddingHorizontal: Spacing.four,
    },
    emptyBadge: {
        width: 88,
        height: 88,
        borderRadius: 44,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: Spacing.two,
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
        marginTop: Spacing.three,
    },
});