import { type ComponentRef, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Fonts, Radius, Spacing } from '@/constants/theme';
import { type GoalUnit, formatAmount } from '@/features/goals/goal-progress';
import type { ReportDay } from '@/features/goals/goal-report';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong, weekdayIndex } from '@/lib/day-key';
import { tapHaptic } from '@/lib/haptics';

const WEEK_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const MONTH_LABELS = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
// Насиченість клітинки за кількістю зробленого: чотири рівні одного кольору.
const LEVELS = [0.3, 0.55, 0.8, 1];
// Найбільша клітинка, щоб тиждень на широкому екрані не розтягувався на всю картку.
const MAX_CELL = 44;
// Більше стількох тижнів — компактний вигляд: тижні стовпчиками, дні тижня рядками.
const MAX_GRID_WEEKS = 6;
// Розмір клітинки в компактному вигляді: не менше, щоб у неї можна було влучити пальцем.
const MIN_COMPACT_CELL = 14;
const MAX_COMPACT_CELL = 22;
const GAP = 4;
const COMPACT_GAP = 3;
// Ширина колонки з підписами днів тижня в компактному вигляді.
const LABEL_WIDTH = 24;

type Cell = ReportDay | null;

type Props = {
    days: ReportDay[];
    unit: GoalUnit;
    valueOf: (day: ReportDay) => number;
    selected: string | null;
    today: string;
    onSelect: (day: string) => void;
};

/** Рівень 1–4 для ненульового значення: частка від найбільшого дня періоду. */
function levelOf(value: number, max: number): number {
    if (value <= 0 || max <= 0) return 0;
    return Math.min(LEVELS.length, Math.ceil((value / max) * LEVELS.length));
}

/** Дні по тижнях з понеділка; порожні місця на початку й у кінці, щоб кожен день став під свій день тижня. */
function splitWeeks(days: ReportDay[]): Cell[][] {
    const lead = days.length > 0 ? weekdayIndex(days[0].key) : 0;
    const cells: Cell[] = [...Array.from({ length: lead }, () => null), ...days];
    while (cells.length % 7 !== 0) cells.push(null);
    const weeks: Cell[][] = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
}

/** Чи покаже календар цей період у компактному вигляді (з гортанням убік замість свайпу періодів). */
export function isCompactHeatmap(days: ReportDay[]): boolean {
    return splitWeeks(days).length > MAX_GRID_WEEKS;
}

/** Календар періоду: чим більше зроблено за день — тим насиченіша клітинка. */
export function DayHeatmap(props: Props) {
    const theme = useTheme();
    const weeks = splitWeeks(props.days);
    const max = Math.max(...props.days.map(props.valueOf), 0);
    const compact = weeks.length > MAX_GRID_WEEKS;

    return (
        <View style={styles.container}>
            {compact ? <CompactGrid {...props} weeks={weeks} max={max} /> : <MonthGrid {...props} weeks={weeks} max={max} />}
            <View style={styles.legend}>
                <Text style={[styles.legendText, { color: theme.textSecondary }]}>Менше</Text>
                <View style={[styles.legendCell, { backgroundColor: theme.background }]} />
                {LEVELS.map((opacity) => (
                    <View key={opacity} style={[styles.legendCell, { backgroundColor: theme.accent, opacity }]} />
                ))}
                <Text style={[styles.legendText, { color: theme.textSecondary }]}>Більше</Text>
            </View>
        </View>
    );
}

type GridProps = Props & { weeks: Cell[][]; max: number };

/** До шести тижнів: звичний календар, тижні рядками, у клітинках числа. */
function MonthGrid({ weeks, max, ...props }: GridProps) {
    const theme = useTheme();
    return (
        <View style={styles.monthGrid}>
            <View style={styles.week}>
                {WEEK_LABELS.map((label) => (
                    <Text key={label} style={[styles.weekday, { color: theme.textSecondary }]}>
                        {label}
                    </Text>
                ))}
            </View>
            {weeks.map((week, row) => (
                <View key={row} style={styles.week}>
                    {week.map((day, column) => (
                        <View key={day ? day.key : `empty-${column}`} style={styles.slot}>
                            {day ? <DayCell {...props} day={day} max={max} numbered /> : undefined}
                        </View>
                    ))}
                </View>
            ))}
        </View>
    );
}

/** Довгий період: тижні стовпчиками, дні тижня рядками, маленькі клітинки без чисел; довше за екран гортається вбік. */
function CompactGrid({ weeks, max, ...props }: GridProps) {
    const theme = useTheme();
    const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
    const [width, setWidth] = useState(0);

    const available = Math.max(width - LABEL_WIDTH - COMPACT_GAP, 0);
    const fitted = Math.floor((available - COMPACT_GAP * (weeks.length - 1)) / weeks.length);
    const cell = Math.min(MAX_COMPACT_CELL, Math.max(MIN_COMPACT_CELL, fitted));

    // Підпис місяця над тижнем, у якому місяць починається (і над першим тижнем).
    const monthLabels = weeks.map((week, index) => {
        const first = week.find((day) => day && (index === 0 || Number(day.key.slice(8)) === 1));
        return first ? MONTH_LABELS[Number(first.key.slice(5, 7)) - 1] : '';
    });

    return (
        <View style={styles.compactRow} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
            <View style={[styles.labels, { marginTop: 16 }]}>
                {WEEK_LABELS.map((label, index) => (
                    <Text
                        key={label}
                        style={[styles.compactWeekday, { height: cell, lineHeight: cell, color: theme.textSecondary }]}>
                        {index % 2 === 0 ? label : ''}
                    </Text>
                ))}
            </View>
            {width > 0 ? (
                <ScrollView
                    ref={scrollRef}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    // Найсвіжіші тижні праворуч: одразу показуємо їх.
                    onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
                    contentContainerStyle={{ gap: COMPACT_GAP }}>
                    {weeks.map((week, index) => (
                        <View key={index} style={{ width: cell, gap: COMPACT_GAP }}>
                            <View style={styles.monthSlot}>
                                <Text numberOfLines={1} style={[styles.monthLabel, { color: theme.textSecondary }]}>
                                    {monthLabels[index]}
                                </Text>
                            </View>
                            {week.map((day, row) => (
                                <View key={day ? day.key : `empty-${row}`} style={{ width: cell, height: cell }}>
                                    {day ? <DayCell {...props} day={day} max={max} numbered={false} /> : undefined}
                                </View>
                            ))}
                        </View>
                    ))}
                </ScrollView>
            ) : undefined}
        </View>
    );
}

type DayCellProps = Props & { day: ReportDay; max: number; numbered: boolean };

function DayCell({ day, max, numbered, unit, valueOf, selected, today, onSelect }: DayCellProps) {
    const theme = useTheme();
    const value = valueOf(day);
    const level = levelOf(value, max);
    const isFuture = day.key > today;
    const isSelected = day.key === selected;
    const background = level > 0 ? theme.accent : isFuture ? 'transparent' : theme.background;
    const textColor = level >= 3 ? '#FFFFFF' : day.key === today ? theme.text : theme.textSecondary;

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={`${formatDayLong(day.key)}: ${formatAmount(unit, value)}`}
            hitSlop={numbered ? 0 : 2}
            onPress={() => {
                tapHaptic();
                onSelect(day.key);
            }}
            style={({ pressed }) => [
                styles.cell,
                numbered ? styles.cellLarge : styles.cellSmall,
                {
                    borderColor: isSelected ? theme.text : isFuture ? theme.border : 'transparent',
                    opacity: pressed ? 0.7 : 1,
                },
            ]}>
            {/* Колір окремим шаром, щоб прозорість не зачіпала рамку й число. */}
            <View
                style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: background, opacity: level > 0 ? LEVELS[level - 1] : 1 },
                ]}
            />
            {numbered ? (
                <Text
                    style={[
                        styles.dayNumber,
                        {
                            color: textColor,
                            fontFamily: day.key === today || isSelected ? Fonts.extrabold : Fonts.semibold,
                        },
                    ]}>
                    {Number(day.key.slice(8))}
                </Text>
            ) : undefined}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: Spacing.two,
    },
    monthGrid: {
        gap: GAP,
        alignSelf: 'center',
        width: '100%',
        maxWidth: MAX_CELL * 7 + GAP * 6,
    },
    week: {
        flexDirection: 'row',
        gap: GAP,
    },
    weekday: {
        flex: 1,
        textAlign: 'center',
        fontFamily: Fonts.semibold,
        fontSize: 11,
    },
    slot: {
        flex: 1,
        aspectRatio: 1,
    },
    cell: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    cellLarge: {
        borderRadius: Radius.sm,
        borderWidth: 2,
    },
    cellSmall: {
        borderRadius: 3,
        borderWidth: 1.5,
    },
    dayNumber: {
        fontSize: 12,
    },
    compactRow: {
        flexDirection: 'row',
        gap: COMPACT_GAP,
    },
    labels: {
        width: LABEL_WIDTH,
        gap: COMPACT_GAP,
    },
    compactWeekday: {
        fontFamily: Fonts.semibold,
        fontSize: 10,
    },
    monthSlot: {
        height: 16 - COMPACT_GAP,
        overflow: 'visible',
    },
    monthLabel: {
        position: 'absolute',
        left: 0,
        width: 40,
        fontFamily: Fonts.semibold,
        fontSize: 10,
    },
    legend: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 4,
    },
    legendCell: {
        width: 12,
        height: 12,
        borderRadius: 3,
    },
    legendText: {
        fontFamily: Fonts.semibold,
        fontSize: 11,
        marginHorizontal: 2,
    },
});