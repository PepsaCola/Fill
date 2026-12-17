import { useEffect, useState } from 'react';
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native';

import { DayHeatmap, isCompactHeatmap } from '@/components/goals/day-heatmap';
import { DayLogs } from '@/components/goals/day-logs';
import { Chip } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { DateSheet } from '@/components/ui/date-sheet';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { type ViewOption, ViewSwitch } from '@/components/ui/view-switch';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { formatAmount, shiftDayKey } from '@/features/goals/goal-progress';
import {
    type DailyTotal,
    type GoalResult,
    type ReportDay,
    type ReportKind,
    chartUnit,
    customRange,
    goalResults,
    reportDays,
    reportRange,
    shiftCustomRange,
    totalsWindow,
} from '@/features/goals/goal-report';
import { type GoalLog, type GoalWithProgress, getDailyTotals } from '@/features/goals/goals-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { type ChartViews, useChartView } from '@/features/stats/chart-view';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong, formatDayShort, weekdayIndex } from '@/lib/day-key';
import { tapHaptic } from '@/lib/haptics';

const WEEK_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
// Висота області стовпчиків.
const PLOT_HEIGHT = 96;
// Ненульове значення завжди видно, навіть поруч із дуже високим стовпчиком.
const MIN_BAR = 4;
// Як далеко в минуле можна гортати: рік тижнів або рік місяців.
const MAX_BACK: Record<'week' | 'month', number> = { week: 52, month: 12 };
// Свій період можна вибрати не раніше ніж рік тому.
const MAX_DAYS_BACK = 366;
// До скількох днів на графіку підписуємо кожен сьомий; довші періоди підписані лише по краях.
const MAX_LABELED_DAYS = 62;
// Скільки пікселів треба провести пальцем, щоб перегорнути період.
const SWIPE_DISTANCE = 50;

const VIEW_OPTIONS: ViewOption<ChartViews['goals']>[] = [
    { value: 'bars', icon: 'chart', label: 'Стовпчики' },
    { value: 'calendar', icon: 'calendar', label: 'Календар' },
];

type Props = {
    goals: GoalWithProgress[];
    /** Змінюється після кожного запису, щоб підсумки перечиталися. */
    version: number;
    /** Поки триває зміна, кнопки записів неактивні. */
    busy: boolean;
    onDeleteLog: (log: GoalLog) => void;
    onMoveLog: (log: GoalLog, day: string) => void;
};

/** Підсумки: графік і результати цілей за тиждень, місяць або свій період, з гортанням у минуле. */
export function PeriodReport({ goals, version, busy, onDeleteLog, onMoveLog }: Props) {
    const theme = useTheme();
    const [kind, setKind] = useState<ReportKind>('week');
    const [view, setView] = useChartView('goals');
    const [offset, setOffset] = useState(0);
    // Свій період, вибраний у календарі.
    const [custom, setCustom] = useState<{ start: string; end: string } | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [totals, setTotals] = useState<DailyTotal[] | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    // Де почався дотик на графіку: щоб розпізнати свайп.
    const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null);

    const now = new Date();
    const today = localDateKey(now);
    const minDay = shiftDayKey(today, -MAX_DAYS_BACK);
    const range =
        kind === 'custom' && custom ? customRange(custom.start, custom.end, now) : reportRange(kind === 'custom' ? 'week' : kind, offset, now);
    const canGoBack =
        kind === 'custom' ? shiftCustomRange(range, -1, now).start >= minDay : offset > -MAX_BACK[kind];
    const canGoForward = kind === 'custom' ? range.end < today : offset < 0;
    const { from, to } = totalsWindow(range);

    useEffect(() => {
        let active = true;
        getDailyTotals(from, to)
            .then((rows) => {
                if (active) setTotals(rows);
            })
            .catch(() => {
                if (active) setTotals([]);
            });
        return () => {
            active = false;
        };
        // version у залежностях: після нового запису підсумки перечитуються.
    }, [from, to, version]);

    // Новий період: вибираємо сьогодні, якщо воно в ньому, інакше останній день.
    useEffect(() => {
        setSelected(today >= range.start && today <= range.end ? today : range.end);
    }, [range.start, range.end, today]);

    const unit = chartUnit(goals);
    const days = reportDays(range, goals, totals ?? []);
    const results = goalResults(range, goals, totals ?? []);

    const valueOf = (day: ReportDay) => (unit === 'minutes' ? day.minutes : day.times);
    const total = days.reduce((sum, day) => sum + valueOf(day), 0);
    const max = Math.max(...days.map(valueOf), 1);
    const selectedDay = days.find((day) => day.key === selected);
    // Більше тижня: тонкі стовпчики без вогників.
    const dense = days.length > 7;
    const labeled = days.length <= MAX_LABELED_DAYS;
    const isCurrent = kind !== 'custom' && offset === 0;
    const compactCalendar = isCompactHeatmap(days);

    const goBack = () => {
        if (!canGoBack) return;
        if (kind === 'custom') setCustom(shiftCustomRange(range, -1, now));
        else setOffset((o) => o - 1);
    };
    const goForward = () => {
        if (!canGoForward) return;
        if (kind === 'custom') setCustom(shiftCustomRange(range, 1, now));
        else setOffset((o) => o + 1);
    };

    // Свайп по графіку: вправо — у минуле, вліво — ближче до сьогодні.
    const handleTouchEnd = (event: GestureResponderEvent) => {
        if (!touchStart) return;
        const dx = event.nativeEvent.pageX - touchStart.x;
        const dy = event.nativeEvent.pageY - touchStart.y;
        setTouchStart(null);
        if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        tapHaptic();
        if (dx > 0) goBack();
        else goForward();
    };

    const changeKind = (next: 'week' | 'month') => {
        setKind(next);
        setOffset(0);
    };

    const pickPeriod = (value: { start: string; end: string }) => {
        setPickerOpen(false);
        setCustom(value);
        setKind('custom');
    };

    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.kindRow}>
                <Chip label="Тиждень" selected={kind === 'week'} onPress={() => changeKind('week')} />
                <Chip label="Місяць" selected={kind === 'month'} onPress={() => changeKind('month')} />
                <Chip label="Свій" icon="calendar" selected={kind === 'custom'} onPress={() => setPickerOpen(true)} />
            </View>

            <View style={styles.navRow}>
                <RoundButton label="‹" hint="Попередній період" disabled={!canGoBack} onPress={goBack} />
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${range.label}. Вибрати період у календарі`}
                    onPress={() => {
                        tapHaptic();
                        setPickerOpen(true);
                    }}
                    style={({ pressed }) => [styles.navCenter, { opacity: pressed ? 0.6 : 1 }]}>
                    <Text style={[styles.rangeLabel, { color: theme.text }]} numberOfLines={1} adjustsFontSizeToFit>
                        {range.label}
                    </Text>
                    <Text style={[styles.total, { color: theme.textSecondary }]}>
                        {isCurrent ? (kind === 'month' ? 'цей місяць' : 'цей тиждень') : 'разом'}: {formatAmount(unit, total)}
                    </Text>
                </Pressable>
                <RoundButton label="›" hint="Наступний період" disabled={!canGoForward} onPress={goForward} />
            </View>

            <View style={styles.captionRow}>
                <Text style={[styles.caption, styles.captionText, { color: theme.textSecondary }]}>
                    {selectedDay
                        ? `${formatDayLong(selectedDay.key)}: ${formatAmount(unit, valueOf(selectedDay))}${
                            unit === 'minutes' && selectedDay.times > 0
                                ? ` і ${formatAmount('times', selectedDay.times)}`
                                : ''
                        }`
                        : ' '}
                </Text>
                <ViewSwitch options={VIEW_OPTIONS} value={view} onChange={setView} />
            </View>

            {view === 'calendar' ? (
                // Довгий період у календарі гортається вбік, тож свайп періодів там вимкнено.
                <View
                    onTouchStart={
                        compactCalendar
                            ? undefined
                            : (event) => setTouchStart({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })
                    }
                    onTouchEnd={compactCalendar ? undefined : handleTouchEnd}
                    onTouchCancel={() => setTouchStart(null)}>
                    <DayHeatmap
                        days={days}
                        unit={unit}
                        valueOf={valueOf}
                        selected={selected}
                        today={today}
                        onSelect={setSelected}
                    />
                </View>
            ) : (
                <>
                    <View
                        style={[styles.plot, { gap: !dense ? Spacing.two : labeled ? 2 : 0 }]}
                        onTouchStart={(event) => setTouchStart({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY })}
                        onTouchEnd={handleTouchEnd}
                        onTouchCancel={() => setTouchStart(null)}>
                        {days.map((day, index) => {
                            const value = valueOf(day);
                            const isFuture = day.key > today;
                            const isSelected = day.key === selected;
                            const height = value > 0 ? Math.max(MIN_BAR, (value / max) * PLOT_HEIGHT) : 0;
                            const dayNumber = Number(day.key.slice(8));
                            // У довгому періоді підписуємо лише кожен сьомий день, щоб підписи не злипалися.
                            const label = !dense ? WEEK_LABELS[weekdayIndex(day.key)] : labeled && index % 7 === 0 ? String(dayNumber) : '';

                            return (
                                <Pressable
                                    key={day.key}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: isSelected }}
                                    accessibilityLabel={`${formatDayLong(day.key)}: ${formatAmount(unit, value)}`}
                                    onPress={() => {
                                        tapHaptic();
                                        setSelected(day.key);
                                    }}
                                    style={styles.column}>
                                    <View style={[styles.track, { height: PLOT_HEIGHT }]}>
                                        {value > 0 ? (
                                            <View
                                                style={[
                                                    styles.bar,
                                                    dense ? styles.barMonth : styles.barWeek,
                                                    {
                                                        height,
                                                        backgroundColor: theme.accent,
                                                        opacity: isSelected ? 1 : 0.55,
                                                    },
                                                ]}
                                            />
                                        ) : (
                                            <View
                                                style={[
                                                    styles.empty,
                                                    dense ? styles.barMonth : styles.barWeek,
                                                    { backgroundColor: isFuture ? 'transparent' : theme.border },
                                                ]}
                                            />
                                        )}
                                    </View>
                                    {labeled ? (
                                        <Text
                                            numberOfLines={1}
                                            style={[
                                                styles.dayLabel,
                                                {
                                                    color: day.key === today ? theme.text : theme.textSecondary,
                                                    fontFamily: day.key === today || isSelected ? Fonts.extrabold : Fonts.semibold,
                                                },
                                            ]}>
                                            {label || ' '}
                                        </Text>
                                    ) : undefined}
                                    {/* Вогник: день зараховано в серію. У довгому періоді місця для нього немає. */}
                                    {dense ? undefined : (
                                        <View style={styles.flame}>
                                            {day.minutes > 0 || day.times > 0 ? (
                                                <Icon name="flame" size={13} color={theme.highlight} />
                                            ) : undefined}
                                        </View>
                                    )}
                                </Pressable>
                            );
                        })}
                    </View>

                    {labeled ? undefined : (
                        <View style={styles.edgeRow}>
                            <Text style={[styles.dayLabel, { color: theme.textSecondary }]}>{formatDayShort(range.start)}</Text>
                            <Text style={[styles.dayLabel, { color: theme.textSecondary }]}>{formatDayShort(range.end)}</Text>
                        </View>
                    )}
                </>
            )}

            {selected ? (
                <DayLogs day={selected} version={version} busy={busy} onDelete={onDeleteLog} onMove={onMoveLog} />
            ) : undefined}

            {results.length > 0 ? (
                <View style={[styles.results, { borderTopColor: theme.border }]}>
                    {results.map((result) => (
                        <ResultRow key={result.goal.id} result={result} />
                    ))}
                </View>
            ) : (
                <Text style={[styles.caption, { color: theme.textSecondary, marginTop: Spacing.three }]}>
                    У цьому періоді цілей ще не було.
                </Text>
            )}

            <DateSheet
                visible={pickerOpen}
                title="Який період показати?"
                mode="range"
                value={{ start: range.start, end: range.end }}
                minDay={minDay}
                onConfirm={pickPeriod}
                onClose={() => setPickerOpen(false)}
            />
        </View>
    );
}

function ResultRow({ result }: { result: GoalResult }) {
    const theme = useTheme();
    const status =
        result.achieved === true
            ? { text: 'Досягнуто', color: theme.success }
            : result.achieved === false
                ? { text: 'Не досягнуто', color: theme.textSecondary }
                : { text: 'Триває', color: theme.accent };

    return (
        <View style={styles.resultRow}>
            <Badge value={result.goal.emoji} fallback="flag" size={32} />
            <View style={styles.resultText}>
                <Text style={[styles.resultTitle, { color: theme.text }]} numberOfLines={1}>
                    {result.goal.title}
                </Text>
                <Text style={[styles.resultSummary, { color: theme.textSecondary }]}>{result.summary}</Text>
            </View>
            <Text style={[styles.status, { color: status.color }]}>{status.text}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    kindRow: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    navRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.three,
    },
    navCenter: {
        flex: 1,
        alignItems: 'center',
    },
    rangeLabel: {
        fontFamily: Fonts.extrabold,
        fontSize: 17,
    },
    total: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    caption: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
        marginTop: Spacing.two,
        marginBottom: Spacing.three,
        textAlign: 'center',
    },
    captionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.two,
        marginBottom: Spacing.three,
    },
    captionText: {
        flex: 1,
        marginTop: 0,
        marginBottom: 0,
        textAlign: 'left',
    },
    plot: {
        flexDirection: 'row',
    },
    edgeRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    column: {
        flex: 1,
        alignItems: 'center',
    },
    track: {
        width: '100%',
        justifyContent: 'flex-end',
        alignItems: 'center',
    },
    bar: {
        borderTopLeftRadius: 4,
        borderTopRightRadius: 4,
    },
    barWeek: {
        width: '70%',
        maxWidth: 28,
    },
    barMonth: {
        width: '100%',
    },
    empty: {
        height: 2,
        borderRadius: 1,
    },
    dayLabel: {
        fontSize: 12,
        marginTop: Spacing.one,
    },
    flame: {
        height: 14,
        marginTop: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    results: {
        marginTop: Spacing.three,
        paddingTop: Spacing.two,
        borderTopWidth: StyleSheet.hairlineWidth,
        gap: Spacing.two,
    },
    resultRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    resultText: {
        flex: 1,
    },
    resultTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    resultSummary: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    status: {
        fontFamily: Fonts.extrabold,
        fontSize: 13,
    },
});