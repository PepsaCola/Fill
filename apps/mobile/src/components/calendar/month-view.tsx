import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { monthGrid } from '@/components/ui/calendar';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import {
    type AgendaItem,
    type DayAgenda,
    type EventCalendar,
    type Month,
    eventCalendars,
    monthDays,
} from '@/features/calendar/month-agenda';
import { loadMonthColors, saveMonthColors } from '@/features/calendar/month-colors';
import type { ListedCalendar } from '@/features/calendar/phone-event-store';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong } from '@/lib/day-key';
import { tapHaptic } from '@/lib/haptics';

import { MonthLegend } from './month-legend';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

/** How many dots fit under a day on a narrow phone. */
const MAX_DOTS = 5;

type Props = {
    month: Month;
    selected: string;
    today: string;
    /** Що є в кожному дні; undefined — ще читаємо. */
    days: Map<string, DayAgenda> | undefined;
    /** Phone calendars that can be shown or hidden. */
    calendars: ListedCalendar[];
    onToggleCalendar: (id: string, isShown: boolean) => void;
    onSelect: (day: string) => void;
    onShift: (delta: number) => void;
};

/** Підпис дня для екранного читача: «понеділок, 8 грудня, подій: 2, задач: 1». */
function dayLabel(day: string, agenda: DayAgenda | undefined): string {
    const parts = [formatDayLong(day)];
    if (agenda?.events) parts.push(`подій: ${agenda.events}`);
    if (agenda?.openTasks) parts.push(`задач: ${agenda.openTasks}`);
    if (agenda?.doneTasks) parts.push(`виконано: ${agenda.doneTasks}`);
    return parts.join(', ');
}

/** Full-width month: the selected day and dots in calendar colors on days that have something. */
export function MonthView({
    month,
    selected,
    today,
    days,
    calendars,
    onToggleCalendar,
    onSelect,
    onShift,
}: Props) {
    const theme = useTheme();
    // undefined: the saved choice is still being read, so no dots yet instead of a flash of the wrong ones.
    const [colors, setColors] = useState<boolean | undefined>(undefined);
    const [isLegendOpen, setIsLegendOpen] = useState(false);
    const { first } = monthDays(month);
    const cells = monthGrid(month.year, month.month);
    const weeks = Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
    const name = new Date(month.year, month.month, 1).toLocaleDateString('uk-UA', { month: 'long' });

    useEffect(() => {
        let isActive = true;
        void loadMonthColors().then((isOn) => {
            if (isActive) setColors(isOn);
        });
        return () => {
            isActive = false;
        };
    }, []);

    const changeColors = (isOn: boolean) => {
        setColors(isOn);
        void saveMonthColors(isOn).catch(() => {});
    };

    /** Calendars to tell apart; in the simple view all events look the same. */
    const calendarsOf = (items: AgendaItem[]): EventCalendar[] => {
        if (colors) return eventCalendars(items);
        return items.some((item) => item.type === 'event') ? [{}] : [];
    };

    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.header}>
                <RoundButton label="‹" hint="Попередній місяць" size={34} onPress={() => onShift(-1)} />
                <View style={styles.titleRow}>
                    <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
                        {name.charAt(0).toUpperCase()}
                        {name.slice(1)} {month.year}
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Кольори й календарі"
                        hitSlop={12}
                        onPress={() => {
                            tapHaptic();
                            setIsLegendOpen(true);
                        }}
                        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
                        <Icon name="info" size={20} color={theme.textSecondary} />
                    </Pressable>
                </View>
                <RoundButton label="›" hint="Наступний місяць" size={34} onPress={() => onShift(1)} />
            </View>

            <View style={styles.week}>
                {WEEKDAYS.map((weekday) => (
                    <Text key={weekday} style={[styles.weekday, { color: theme.textSecondary }]}>
                        {weekday}
                    </Text>
                ))}
            </View>

            {weeks.map((week, index) => (
                <View key={`${first}-${index}`} style={styles.week}>
                    {week.map((day, column) => {
                        if (!day) return <View key={`empty-${column}`} style={styles.cell} />;
                        const agenda = days?.get(day);
                        const isSelected = day === selected;
                        const isToday = day === today;
                        const taskDots = [
                            agenda?.openTasks ? theme.accent : undefined,
                            agenda?.doneTasks ? theme.success : undefined,
                        ].filter((color) => color !== undefined);
                        // Calendars that share a color get one dot; tasks always keep their place.
                        const eventDots = [
                            ...new Set(calendarsOf(agenda?.items ?? []).map(({ color }) => color ?? theme.highlight)),
                        ].slice(0, MAX_DOTS - taskDots.length);
                        const dots = colors === undefined ? [] : [...eventDots, ...taskDots];
                        return (
                            <Pressable
                                key={day}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isSelected }}
                                accessibilityLabel={dayLabel(day, agenda)}
                                onPress={() => {
                                    tapHaptic();
                                    onSelect(day);
                                }}
                                style={styles.cell}>
                                <View
                                    style={[
                                        styles.dayCircle,
                                        isSelected ? { backgroundColor: theme.accent } : undefined,
                                        isToday && !isSelected
                                            ? { borderWidth: 1.5, borderColor: theme.accent }
                                            : undefined,
                                    ]}>
                                    <Text
                                        style={[
                                            styles.dayText,
                                            {
                                                color: isSelected ? theme.onAccent : theme.text,
                                                fontFamily: isSelected || isToday ? Fonts.extrabold : Fonts.semibold,
                                            },
                                        ]}>
                                        {Number(day.slice(8))}
                                    </Text>
                                </View>
                                <View style={styles.dots}>
                                    {dots.map((color, dot) => (
                                        <View key={dot} style={[styles.dot, { backgroundColor: color }]} />
                                    ))}
                                </View>
                            </Pressable>
                        );
                    })}
                </View>
            ))}

            <MonthLegend
                visible={isLegendOpen}
                calendars={calendars}
                onToggleCalendar={onToggleCalendar}
                colors={colors !== false}
                onChangeColors={changeColors}
                onClose={() => setIsLegendOpen(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: Spacing.one,
        padding: Spacing.two + 4,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: Spacing.one,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    week: {
        flexDirection: 'row',
    },
    weekday: {
        flex: 1,
        textAlign: 'center',
        fontFamily: Fonts.bold,
        fontSize: 12,
    },
    cell: {
        flex: 1,
        height: 46,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
    },
    dayCircle: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
    },
    dayText: {
        fontSize: 15,
    },
    dots: {
        flexDirection: 'row',
        gap: 2,
        height: 6,
    },
    dot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
});
