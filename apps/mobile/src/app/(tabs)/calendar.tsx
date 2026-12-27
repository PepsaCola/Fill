import { useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AgendaRow } from '@/components/calendar/agenda-row';
import { EventSheet, type EventSheetTarget } from '@/components/calendar/event-sheet';
import { MonthView } from '@/components/calendar/month-view';
import { PhoneCalendarCard } from '@/components/calendar/phone-calendar-card';
import { taskCaption } from '@/components/tasks/task-caption';
import { TaskComposer } from '@/components/tasks/task-composer';
import { TaskEditSheet } from '@/components/tasks/task-edit-sheet';
import { type CaptionLine, TaskRow } from '@/components/tasks/task-row';
import { Button3D } from '@/components/ui/button-3d';
import type { IconName } from '@/components/ui/icon';
import { Fonts, MaxContentWidth, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import { loadDestination, saveDestination } from '@/features/calendar/event-destination';
import { syncEventReminders } from '@/features/calendar/event-reminders';
import { alignToRepeat, describeEventRepeat } from '@/features/calendar/event-repeat';
import {
    type CalendarId,
    type EventSource,
    changeEvent,
    createEvent,
    removeEvent,
    sourceDraft,
} from '@/features/calendar/event-store';
import { type EventDraft, type EventScope, listEventsBetween, toAgendaEvent } from '@/features/calendar/events-repo';
import { setCalendarHidden } from '@/features/calendar/hidden-calendars';
import {
    type AgendaEvent,
    type AgendaItem,
    type DayAgenda,
    type Month,
    buildMonthAgenda,
    isSameMonth,
    monthBounds,
    monthDays,
    monthOf,
    shiftMonth,
} from '@/features/calendar/month-agenda';
import { type ListedCalendar, listPhoneCalendars } from '@/features/calendar/phone-event-store';
import {
    type PhoneCalendarState,
    getPhoneCalendarState,
    listPhoneEvents,
} from '@/features/calendar/phone-events';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { type Goal, listGoals } from '@/features/goals/goals-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { syncTaskReminders } from '@/features/tasks/task-reminders';
import { describeRepeat } from '@/features/tasks/task-repeat';
import { type Task, listTasksBetween } from '@/features/tasks/tasks-repo';
import { useLiveReload } from '@/hooks/use-live-reload';
import { requireNotifications, useTaskActions } from '@/hooks/use-task-actions';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong, parseDayKey } from '@/lib/day-key';
import { tapHaptic } from '@/lib/haptics';

/** З якої ширини вікна місяць і список дня стають поруч. */
const TWO_COLUMNS = 1080;

const EVENT_MESSAGES = {
    failed: 'Не вдалося змінити календар.',
    silent: 'Подію збережено, але сповіщення заборонені в налаштуваннях телефону, тож нагадування не прийде.',
};

const PHONE_MESSAGES = {
    ...EVENT_MESSAGES,
    failed: 'Не вдалося змінити календар телефона. Можливо, подію чи сам календар уже змінили або видалили там.',
};

type LoadedMonth = {
    month: Month;
    days: Map<string, DayAgenda>;
    phone: PhoneCalendarState;
    goals: Goal[];
    /** All phone calendars, including hidden and read-only ones. */
    calendars: ListedCalendar[];
    /** Куди додавали востаннє; null — у календар Fill. */
    destination: string | null;
};

/** «Сьогодні, понеділок, 8 грудня» або просто дата. */
function dayTitle(day: string, today: string): string {
    const date = formatDayLong(day);
    if (day === today) return `Сьогодні, ${date}`;
    if (day === shiftDayKey(today, 1)) return `Завтра, ${date}`;
    if (day === shiftDayKey(today, -1)) return `Вчора, ${date}`;
    return date.charAt(0).toUpperCase() + date.slice(1);
}

/** Підпис задачі в календарі: дата видна зверху, тож показуємо лише, що день уже минув. */
function captionFor(task: Task, goals: Goal[], today: string): CaptionLine[] | undefined {
    const lines = taskCaption(task, false, goals) ?? [];
    if (task.completedAt === null && task.dueDate !== null && task.dueDate < today) {
        lines.unshift({ icon: 'warning', text: 'Прострочена' });
    }
    return lines.length > 0 ? lines : undefined;
}

/** Під часом події — місце, а якщо його немає, як вона повторюється. */
function eventDetail({ location, own, phone, startMs }: AgendaEvent): { icon: IconName; text: string } | undefined {
    if (location) return { icon: 'location', text: location };
    const repeat = own?.repeat ?? phone?.draft.repeat;
    if (!repeat) return undefined;
    return { icon: 'repeat', text: repeat === 'custom' ? 'Повторюється' : `Повтор ${describeEventRepeat(repeat, startMs)}` };
}

/** День з адреси екрана, наприклад із нагадування; null, якщо його немає або він неправильний. */
function dayFromLink(day: string | undefined): string | null {
    return day && /^\d{4}-\d\d-\d\d$/.test(day) && localDateKey(parseDayKey(day)) === day ? day : null;
}

export default function CalendarScreen() {
    const theme = useTheme();
    const { width } = useWindowDimensions();
    const wide = width >= WideBreakpoint;
    const twoColumns = width >= TWO_COLUMNS;
    const today = localDateKey(new Date());

    // tap відрізняє нове натискання нагадування від попереднього на той самий день.
    const link = useLocalSearchParams<{ day?: string; tap?: string }>();
    const linkedDay = dayFromLink(link.day);
    const linkKey = `${link.day ?? ''}|${link.tap ?? ''}`;
    const [openedLink, setOpenedLink] = useState(linkKey);
    const [selected, setSelected] = useState(linkedDay ?? today);
    const [month, setMonth] = useState<Month>(() => monthOf(linkedDay ?? today));
    const [loaded, setLoaded] = useState<LoadedMonth | null>(null);
    const [error, setError] = useState<string | null>(null);
    // Задача, відкрита у вікні редагування.
    const [editing, setEditing] = useState<Task | null>(null);
    // Подія, яку створюємо чи змінюємо у вікні.
    const [eventTarget, setEventTarget] = useState<EventSheetTarget | null>(null);
    // Номер останнього читання: якщо місяць уже перегорнули, старий результат відкидаємо.
    const request = useRef(0);

    // Натиснули нагадування про подію: відкриваємо її день.
    if (linkKey !== openedLink) {
        setOpenedLink(linkKey);
        if (linkedDay) {
            setSelected(linkedDay);
            setMonth(monthOf(linkedDay));
        }
    }

    const reload = useCallback(async () => {
        request.current += 1;
        const id = request.current;
        // Повторювані задачі могли перейти на новий день.
        await syncTaskReminders().catch(() => {});
        try {
            const { first, last } = monthDays(month);
            const { startMs, endMs } = monthBounds(month);
            const [tasks, own, goals, phone] = await Promise.all([
                listTasksBetween(first, last),
                listEventsBetween(startMs, endMs),
                listGoals(),
                getPhoneCalendarState().catch((): PhoneCalendarState => 'off'),
            ]);
            // Без календаря телефона задачі все одно показуємо.
            const [events, calendars, destination] =
                phone === 'on'
                    ? await Promise.all([
                          listPhoneEvents(startMs, endMs).catch(() => null),
                          listPhoneCalendars().catch((): ListedCalendar[] => []),
                          loadDestination(),
                      ])
                    : [[], [], null];
            if (request.current !== id) return;
            const days = buildMonthAgenda(month, tasks, [...own.map(toAgendaEvent), ...(events ?? [])]);
            setLoaded({ month, days, phone, goals, calendars, destination });
            setError(events === null ? 'Не вдалося прочитати календар телефона.' : null);
        } catch {
            if (request.current !== id) return;
            setLoaded({
                month,
                days: new Map(),
                phone: 'unsupported',
                goals: [],
                calendars: [],
                destination: null,
            });
            setError('Не вдалося відкрити календар.');
        }
    }, [month]);

    // Перечитуємо, коли вкладку відкрили, перегорнули місяць або прийшли зміни з іншого пристрою.
    useLiveReload(reload);
    const actions = useTaskActions(reload, setError);

    const showDay = (day: string) => {
        setMonth(monthOf(day));
        setSelected(day);
    };

    const phoneCalendars = loaded?.calendars ?? [];
    // Where an event can be added or moved.
    const calendars = phoneCalendars.filter(({ isWritable, isHidden }) => isWritable && !isHidden);

    const toggleCalendar = (id: string, isShown: boolean) => {
        // Drop a read that is still running: it does not know about this change.
        request.current += 1;
        setLoaded(
            (prev) =>
                prev && {
                    ...prev,
                    calendars: prev.calendars.map((item) => (item.id === id ? { ...item, isHidden: !isShown } : item)),
                },
        );
        setCalendarHidden(id, !isShown)
            .then(reload)
            .catch(async () => {
                await reload();
                setError('Не вдалося зберегти, які календарі показувати.');
            });
    };

    // Подія Fill змінилася: просимо дозвіл на сповіщення, якщо він потрібен, і ставимо нагадування заново.
    const remindAgain = async (remindMinutes: number | null) => {
        try {
            await requireNotifications(remindMinutes);
        } finally {
            await syncEventReminders().catch(() => {});
        }
    };

    const saveEvent = (
        change: EventDraft,
        target: EventSheetTarget,
        calendarId: CalendarId,
        scope: EventScope,
    ) => {
        setEventTarget(null);
        const source = 'day' in target ? null : target;
        const draft = scope === 'future' ? alignToRepeat(change) : change;
        // Подію могли перенести: показуємо день, на якому вона тепер.
        if (!source || sourceDraft(source).startMs !== draft.startMs) showDay(localDateKey(new Date(draft.startMs)));
        const usesPhone = calendarId !== null || (source !== null && 'phone' in source);
        void actions.run(async () => {
            if (source) {
                await changeEvent(source, draft, calendarId, scope);
            } else {
                await createEvent(draft, calendarId);
                // Наступну подію запропонуємо додати туди ж.
                if (calendars.length > 0) await saveDestination(calendarId).catch(() => {});
            }
            await remindAgain(calendarId === null ? draft.remindMinutes : null);
        }, usesPhone ? PHONE_MESSAGES : EVENT_MESSAGES);
    };

    const deleteFromCalendar = (source: EventSource, scope: EventScope) => {
        setEventTarget(null);
        void actions.run(
            async () => {
                await removeEvent(source, scope);
                await remindAgain(null);
            },
            'phone' in source ? PHONE_MESSAGES : EVENT_MESSAGES,
        );
    };

    const goToMonth = (next: Month) => {
        setMonth(next);
        // У поточному місяці вибираємо сьогодні, в інших — перше число.
        setSelected(isSameMonth(next, monthOf(today)) ? today : monthDays(next).first);
    };

    const goToToday = () => {
        tapHaptic();
        goToMonth(monthOf(today));
    };

    // Дані попереднього місяця не показуємо як порожні дні нового.
    const current = loaded && isSameMonth(loaded.month, month) ? loaded : null;
    const goals = loaded?.goals ?? [];
    const items = current?.days.get(selected)?.items ?? [];

    const renderItem = (item: AgendaItem) => {
        if (item.type === 'event') {
            const { event } = item;
            const { own, phone } = event;
            const target = own ? { event: own } : phone ? { phone } : null;
            return (
                <AgendaRow
                    key={item.key}
                    title={event.title}
                    time={item.time}
                    color={event.color ?? theme.highlight}
                    detail={eventDetail(event)}
                    onPress={target ? () => setEventTarget(target) : undefined}
                />
            );
        }
        if (item.type === 'repeat') {
            const { task } = item;
            return (
                <AgendaRow
                    key={item.key}
                    title={task.title}
                    time={item.time}
                    color={theme.accent}
                    detail={
                        task.repeat && task.remindAt !== null
                            ? { icon: 'repeat', text: `Повтор ${describeRepeat(task.repeat, task.remindAt)}` }
                            : undefined
                    }
                />
            );
        }
        return (
            <TaskRow
                key={item.key}
                task={item.task}
                caption={captionFor(item.task, goals, today)}
                disabled={actions.isBusy}
                onToggle={(task) => void actions.toggle(task)}
                onOpen={(task) =>
                    task.completedAt === null ? setEditing(task) : void actions.confirmRemove(task)
                }
            />
        );
    };

    const phoneCard = loaded ? (
        <PhoneCalendarCard state={loaded.phone} onChange={() => void reload()} />
    ) : undefined;

    const monthPane = (
        <View style={twoColumns ? styles.monthColumn : undefined}>
            <MonthView
                month={month}
                selected={selected}
                today={today}
                days={current?.days}
                calendars={phoneCalendars}
                onToggleCalendar={toggleCalendar}
                onSelect={setSelected}
                onShift={(delta) => goToMonth(shiftMonth(month, delta))}
            />
            {twoColumns ? phoneCard : undefined}
        </View>
    );

    const newEventButton = (
        <Button3D
            flex={selected >= today}
            title="+ Нова подія"
            variant="highlight"
            onPress={() => setEventTarget({ day: selected })}
        />
    );

    const dayPane = (
        <View style={[styles.day, twoColumns && styles.dayColumn]}>
            <Text accessibilityRole="header" style={[styles.dayTitle, { color: theme.text }]}>
                {dayTitle(selected, today)}
            </Text>
            {/* У минулий день нову задачу не додаємо: вона одразу стала б простроченою. */}
            {selected >= today ? (
                <TaskComposer
                    busy={actions.isBusy}
                    goals={goals}
                    day={selected}
                    beside={newEventButton}
                    onAdd={(draft) => {
                        void actions.add(draft);
                        // Показуємо день, на який задачу справді додано.
                        if (draft.dueDate !== null && draft.dueDate !== selected) showDay(draft.dueDate);
                    }}
                />
            ) : (
                newEventButton
            )}
            {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}
            {current === null ? (
                <ActivityIndicator style={styles.loading} color={theme.accent} />
            ) : items.length > 0 ? (
                <View style={styles.items}>{items.map(renderItem)}</View>
            ) : (
                <Text style={[styles.empty, { color: theme.textSecondary }]}>
                    {selected < today ? 'Цього дня нічого не було.' : 'На цей день нічого не заплановано.'}
                </Text>
            )}
        </View>
    );

    return (
        <SafeAreaView
            style={[styles.screen, { backgroundColor: theme.background }]}
            edges={wide ? ['top', 'bottom'] : ['top']}>
            <ScrollView
                keyboardShouldPersistTaps="handled"
                automaticallyAdjustKeyboardInsets
                contentContainerStyle={[styles.content, twoColumns && styles.contentWide]}>
                <View style={styles.header}>
                    <Text style={[styles.title, { color: theme.text }]}>Календар</Text>
                    {selected !== today ? (
                        <Pressable
                            accessibilityRole="button"
                            hitSlop={8}
                            onPress={goToToday}
                            style={({ pressed }) => [
                                styles.todayButton,
                                { backgroundColor: theme.accentSoft, opacity: pressed ? 0.6 : 1 },
                            ]}>
                            <Text style={[styles.todayText, { color: theme.accent }]}>Сьогодні</Text>
                        </Pressable>
                    ) : undefined}
                </View>
                <View style={twoColumns ? styles.columns : styles.stack}>
                    {monthPane}
                    {dayPane}
                    {/* На телефоні пропозиція йде після списку, щоб не відсувати його вниз. */}
                    {twoColumns ? undefined : phoneCard}
                </View>
            </ScrollView>

            <EventSheet
                target={eventTarget}
                calendars={calendars}
                destination={loaded?.destination ?? null}
                onSave={saveEvent}
                onDelete={deleteFromCalendar}
                onClose={() => setEventTarget(null)}
            />
            <TaskEditSheet
                task={editing}
                goals={goals}
                onSave={(task, change) => {
                    setEditing(null);
                    void actions.save(task, change);
                }}
                onDelete={(task) => {
                    setEditing(null);
                    void actions.remove(task);
                }}
                onClose={() => setEditing(null)}
            />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    content: {
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        paddingHorizontal: Spacing.three,
        paddingBottom: Spacing.five,
        gap: Spacing.two,
    },
    contentWide: {
        maxWidth: 1040,
    },
    header: {
        minHeight: 50,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: Spacing.two,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 30,
    },
    todayButton: {
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
    },
    todayText: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
    stack: {
        gap: Spacing.three,
    },
    columns: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: Spacing.four,
    },
    monthColumn: {
        width: 400,
    },
    day: {
        gap: Spacing.two,
    },
    dayColumn: {
        flex: 1,
    },
    dayTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    items: {
        marginTop: Spacing.one,
    },
    error: {
        fontFamily: Fonts.regular,
        fontSize: 14,
    },
    loading: {
        marginTop: Spacing.four,
    },
    empty: {
        fontFamily: Fonts.regular,
        fontSize: 15,
        textAlign: 'center',
        marginTop: Spacing.three,
    },
});
