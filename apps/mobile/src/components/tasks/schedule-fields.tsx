import { type ReactNode, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/settings/settings-section';
import { DateSheet } from '@/components/ui/date-sheet';
import { describeDay } from '@/components/ui/day-stepper';
import { type Clock, TimeSheet } from '@/components/ui/time-sheet';
import { Fonts, Spacing } from '@/constants/theme';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { formatClock, localDateKey } from '@/features/proactive/morning-settings';
import type { Task } from '@/features/tasks/tasks-repo';
import { useTheme } from '@/hooks/use-theme';
import { parseDayKey } from '@/lib/day-key';

/** Коли задача: день (або без дати) і за бажанням час нагадування. */
export type Schedule = {
    day: string | null;
    clock: Clock | null;
};

/** Момент часу: цей день о цій годині. */
function atClock(day: string, clock: Clock): number {
    const date = parseDayKey(day);
    date.setHours(clock.hour, clock.minute, 0, 0);
    return date.getTime();
}

/** Найближча повна година: з неї зручно починати вибір часу. */
function nextHour(now: Date): Clock {
    return { hour: (now.getHours() + 1) % 24, minute: 0 };
}

/** Коли нагадати (мс) або null, якщо часу не вибрано. */
export function scheduleRemindAt({ day, clock }: Schedule): number | null {
    return day !== null && clock !== null ? atClock(day, clock) : null;
}

/** Чому розклад не підходить, або null, якщо все гаразд. */
export function scheduleError(schedule: Schedule, now = Date.now()): string | null {
    const remindAt = scheduleRemindAt(schedule);
    if (remindAt !== null && remindAt <= now) return 'Цей час уже минув. Вибери пізніший час або інший день.';
    return null;
}

/** Поточний розклад задачі. */
export function scheduleOfTask(task: Task): Schedule {
    if (task.remindAt === null) return { day: task.dueDate, clock: null };
    const date = new Date(task.remindAt);
    return { day: localDateKey(date), clock: { hour: date.getHours(), minute: date.getMinutes() } };
}

type Props = {
    value: Schedule;
    onChange: (value: Schedule) => void;
    /** Додаткові кнопки в ряд із нагадуванням, наприклад вибір цілі. */
    extra?: ReactNode;
};

/** Вибір дня («Сьогодні», «Завтра», календар, «Без дати») і часу нагадування. */
export function ScheduleFields({ value, onChange, extra }: Props) {
    const theme = useTheme();
    const today = localDateKey(new Date());
    const tomorrow = shiftDayKey(today, 1);
    const [dateOpen, setDateOpen] = useState(false);
    const [timeOpen, setTimeOpen] = useState(false);
    const { day, clock } = value;
    const isOtherDay = day !== null && day !== today && day !== tomorrow;

    // Без дня нагадування немає.
    const pickDay = (next: string | null) => onChange({ day: next, clock: next === null ? null : clock });

    const pickClock = (next: Clock) => {
        setTimeOpen(false);
        // Нагадування без дня: сьогодні, а якщо цей час уже минув — завтра.
        const nextDay = day ?? (atClock(today, next) > Date.now() ? today : tomorrow);
        onChange({ day: nextDay, clock: next });
    };

    return (
        <View style={styles.root}>
            <View style={styles.chips}>
                <Chip label="Сьогодні" selected={day === today} onPress={() => pickDay(today)} />
                <Chip label="Завтра" selected={day === tomorrow} onPress={() => pickDay(tomorrow)} />
                <Chip
                    label={isOtherDay ? describeDay(day) : 'Інший день'}
                    icon="calendar"
                    selected={isOtherDay}
                    onPress={() => setDateOpen(true)}
                />
                <Chip label="Без дати" selected={day === null} onPress={() => pickDay(null)} />
            </View>

            <View style={styles.chips}>
                <Chip
                    label={clock ? formatClock(clock.hour, clock.minute) : 'Нагадати'}
                    icon="alarm"
                    selected={clock !== null}
                    onPress={() => setTimeOpen(true)}
                />
                {clock ? (
                    <Chip label="Без нагадування" selected={false} onPress={() => onChange({ day, clock: null })} />
                ) : undefined}
                {extra}
            </View>

            {day !== null && day < today ? (
                <Text style={[styles.note, { color: theme.textSecondary }]}>
                    Цей день уже минув: вибери новий, щоб задача не висіла в прострочених.
                </Text>
            ) : undefined}

            <DateSheet
                visible={dateOpen}
                title="На який день задача?"
                mode="day"
                value={{ start: day && day >= today ? day : today, end: day && day >= today ? day : today }}
                minDay={today}
                onConfirm={(range) => {
                    setDateOpen(false);
                    pickDay(range.start);
                }}
                onClose={() => setDateOpen(false)}
            />
            <TimeSheet
                visible={timeOpen}
                title="О котрій нагадати?"
                value={clock ?? nextHour(new Date())}
                onConfirm={pickClock}
                onClose={() => setTimeOpen(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        gap: Spacing.two,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    note: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
});