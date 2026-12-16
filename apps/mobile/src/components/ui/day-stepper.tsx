import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { DateSheet } from '@/components/ui/date-sheet';
import { Icon } from '@/components/ui/icon';
import { RoundButton } from '@/components/ui/round-button';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { parseDayKey } from '@/lib/day-key';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    /** Вибраний день, YYYY-MM-DD. */
    value: string;
    onChange: (day: string) => void;
    /** Заголовок вікна з календарем. */
    title: string;
    minDay?: string;
    maxDay?: string;
    disabled?: boolean;
};

/** «Сьогодні», «Учора», «Завтра» або «пн, 8 грудня». */
export function describeDay(key: string, today = localDateKey(new Date())): string {
    if (key === today) return 'Сьогодні';
    if (key === shiftDayKey(today, -1)) return 'Учора';
    if (key === shiftDayKey(today, 1)) return 'Завтра';
    const sameYear = key.slice(0, 4) === today.slice(0, 4);
    return parseDayKey(key).toLocaleDateString('uk-UA', {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
        ...(sameYear ? {} : { year: 'numeric' }),
    });
}

/** Вибір дня: стрілки ‹ › на день назад і вперед, а торкання дати відкриває календар. */
export function DayStepper({ value, onChange, title, minDay, maxDay, disabled = false }: Props) {
    const theme = useTheme();
    const [open, setOpen] = useState(false);
    const canGoBack = !disabled && (!minDay || value > minDay);
    const canGoForward = !disabled && (!maxDay || value < maxDay);

    return (
        <View style={[styles.row, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <RoundButton label="‹" hint="На день раніше" size={34} disabled={!canGoBack} onPress={() => onChange(shiftDayKey(value, -1))} />
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${describeDay(value)}. Відкрити календар`}
                disabled={disabled}
                onPress={() => {
                    tapHaptic();
                    // Клавіатура не має закривати календар.
                    Keyboard.dismiss();
                    setOpen(true);
                }}
                style={({ pressed }) => [styles.center, { opacity: pressed ? 0.6 : 1 }]}>
                <Icon name="calendar" size={16} weight="semibold" color={theme.accent} />
                <Text style={[styles.label, { color: theme.text }]} numberOfLines={1}>
                    {describeDay(value)}
                </Text>
            </Pressable>
            <RoundButton label="›" hint="На день пізніше" size={34} disabled={!canGoForward} onPress={() => onChange(shiftDayKey(value, 1))} />

            <DateSheet
                visible={open}
                title={title}
                mode="day"
                value={{ start: value, end: value }}
                minDay={minDay}
                maxDay={maxDay}
                onConfirm={(range) => {
                    setOpen(false);
                    onChange(range.start);
                }}
                onClose={() => setOpen(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.two,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    center: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.one + 2,
        paddingVertical: Spacing.one,
    },
    label: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
});