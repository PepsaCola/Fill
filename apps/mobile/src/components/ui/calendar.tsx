import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RoundButton } from '@/components/ui/round-button';
import { Fonts, Spacing } from '@/constants/theme';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong, parseDayKey } from '@/lib/day-key';
import { tapHaptic } from '@/lib/haptics';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const CELL = 40;

/** Вибраний день або період, YYYY-MM-DD. Для одного дня start === end. */
export type DayRange = {
    start: string;
    end: string;
};

type Props = {
    /** day — один день; range — період з першого по останній день. */
    mode: 'day' | 'range';
    value: DayRange;
    onChange: (value: DayRange) => void;
    /** Межі, поза якими дні вибрати не можна. */
    minDay?: string;
    maxDay?: string;
};

/** Дні місяця по тижнях з понеділка; null — порожня клітинка до першого чи після останнього числа. */
export function monthGrid(year: number, month: number): (string | null)[] {
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;
    const cells: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let day = 1; day <= daysInMonth; day += 1) cells.push(localDateKey(new Date(year, month, day)));
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
}

/**
 * Наступне значення після торкання дня.
 * Для періоду: перше торкання починає новий період, друге його завершує.
 */
export function pickDay(mode: 'day' | 'range', value: DayRange, picking: boolean, day: string): { value: DayRange; picking: boolean } {
    if (mode === 'day') return { value: { start: day, end: day }, picking: false };
    if (!picking) return { value: { start: day, end: day }, picking: true };
    return day < value.start
        ? { value: { start: day, end: value.start }, picking: false }
        : { value: { start: value.start, end: day }, picking: false };
}

/** Календар на місяць: вибір дня або періоду, гортання місяців стрілками. */
export function Calendar({ mode, value, onChange, minDay, maxDay }: Props) {
    const theme = useTheme();
    const today = localDateKey(new Date());
    // Спершу показуємо місяць, де закінчується вибране.
    const shown = parseDayKey(value.end);
    const [month, setMonth] = useState({ year: shown.getFullYear(), month: shown.getMonth() });
    // Для періоду: вибрано перший день і чекаємо на останній.
    const [picking, setPicking] = useState(false);

    const cells = monthGrid(month.year, month.month);
    const firstKey = localDateKey(new Date(month.year, month.month, 1));
    const lastKey = localDateKey(new Date(month.year, month.month + 1, 0));
    const monthName = new Date(month.year, month.month, 1).toLocaleDateString('uk-UA', { month: 'long' });
    const canGoBack = !minDay || minDay < firstKey;
    const canGoForward = !maxDay || maxDay > lastKey;

    const shiftMonth = (delta: number) => {
        setMonth((m) => {
            const next = new Date(m.year, m.month + delta, 1);
            return { year: next.getFullYear(), month: next.getMonth() };
        });
    };

    const press = (day: string) => {
        tapHaptic();
        const next = pickDay(mode, value, picking, day);
        setPicking(next.picking);
        onChange(next.value);
    };

    return (
        <View style={styles.root}>
            <View style={styles.header}>
                <RoundButton label="‹" hint="Попередній місяць" size={34} disabled={!canGoBack} onPress={() => shiftMonth(-1)} />
                <Text style={[styles.title, { color: theme.text }]}>
                    {monthName.charAt(0).toUpperCase()}
                    {monthName.slice(1)} {month.year}
                </Text>
                <RoundButton label="›" hint="Наступний місяць" size={34} disabled={!canGoForward} onPress={() => shiftMonth(1)} />
            </View>

            <View style={styles.row}>
                {WEEKDAYS.map((name) => (
                    <Text key={name} style={[styles.weekday, { color: theme.textSecondary }]}>
                        {name}
                    </Text>
                ))}
            </View>

            <View style={styles.grid}>
                {cells.map((day, index) => {
                    if (!day) return <View key={`empty-${index}`} style={styles.cell} />;
                    const disabled = (minDay !== undefined && day < minDay) || (maxDay !== undefined && day > maxDay);
                    const isEdge = day === value.start || day === value.end;
                    const inside = mode === 'range' && day > value.start && day < value.end;
                    const isToday = day === today;
                    const column = index % 7;
                    // Смуга періоду тягнеться між краями, але не за межі тижня.
                    const bandLeft = mode === 'range' && value.start !== value.end && (inside || day === value.end) && column > 0;
                    const bandRight = mode === 'range' && value.start !== value.end && (inside || day === value.start) && column < 6;

                    return (
                        <Pressable
                            key={day}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isEdge || inside, disabled }}
                            accessibilityLabel={formatDayLong(day)}
                            disabled={disabled}
                            onPress={() => press(day)}
                            style={styles.cell}>
                            {bandLeft ? <View style={[styles.band, styles.bandLeft, { backgroundColor: theme.accentSoft }]} /> : undefined}
                            {bandRight ? <View style={[styles.band, styles.bandRight, { backgroundColor: theme.accentSoft }]} /> : undefined}
                            <View
                                style={[
                                    styles.dayCircle,
                                    isEdge
                                        ? { backgroundColor: theme.accent }
                                        : inside
                                            ? { backgroundColor: theme.accentSoft }
                                            : undefined,
                                    isToday && !isEdge ? { borderWidth: 1.5, borderColor: theme.accent } : undefined,
                                ]}>
                                <Text
                                    style={[
                                        styles.dayText,
                                        {
                                            color: isEdge ? theme.onAccent : inside ? theme.accent : theme.text,
                                            opacity: disabled ? 0.3 : 1,
                                            fontFamily: isEdge || isToday ? Fonts.extrabold : Fonts.semibold,
                                        },
                                    ]}>
                                    {Number(day.slice(8))}
                                </Text>
                            </View>
                        </Pressable>
                    );
                })}
            </View>

            {mode === 'range' ? (
                <Text style={[styles.hint, { color: theme.textSecondary }]}>
                    {picking ? 'Тепер торкнись останнього дня періоду.' : 'Торкнись першого дня періоду.'}
                </Text>
            ) : undefined}
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        width: CELL * 7,
        alignSelf: 'center',
        gap: Spacing.two,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 17,
    },
    row: {
        flexDirection: 'row',
    },
    weekday: {
        width: CELL,
        textAlign: 'center',
        fontFamily: Fonts.bold,
        fontSize: 12,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
    },
    cell: {
        width: CELL,
        height: CELL,
        alignItems: 'center',
        justifyContent: 'center',
    },
    band: {
        position: 'absolute',
        top: 4,
        bottom: 4,
        width: CELL / 2,
    },
    bandLeft: {
        left: 0,
    },
    bandRight: {
        right: 0,
    },
    dayCircle: {
        width: CELL - 6,
        height: CELL - 6,
        borderRadius: (CELL - 6) / 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    dayText: {
        fontSize: 15,
    },
    hint: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
        textAlign: 'center',
    },
});