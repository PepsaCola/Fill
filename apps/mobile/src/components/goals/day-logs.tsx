import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { DayStepper } from '@/components/ui/day-stepper';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { formatAmount, shiftDayKey } from '@/features/goals/goal-progress';
import { type GoalLog, listLogsForDay } from '@/features/goals/goals-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    /** День, записи якого показуємо, YYYY-MM-DD. */
    day: string;
    /** Змінюється після кожної зміни, щоб список перечитався. */
    version: number;
    busy: boolean;
    onDelete: (log: GoalLog) => void;
    onMove: (log: GoalLog, day: string) => void;
};

/** Записи вибраного дня: кожен можна видалити або перенести на інший день. */
export function DayLogs({ day, version, busy, onDelete, onMove }: Props) {
    const theme = useTheme();
    const [logs, setLogs] = useState<GoalLog[] | null>(null);
    // Який запис зараз переносимо і на який день.
    const [moving, setMoving] = useState<{ id: number; day: string } | null>(null);
    const today = localDateKey(new Date());

    useEffect(() => {
        let active = true;
        setMoving(null);
        listLogsForDay(day)
            .then((rows) => {
                if (active) setLogs(rows);
            })
            .catch(() => {
                if (active) setLogs([]);
            });
        return () => {
            active = false;
        };
        // version у залежностях: після видалення чи перенесення список перечитується.
    }, [day, version]);

    // Майбутні дні без записів: показувати нічого.
    if (logs === null || day > today) return null;

    return (
        <View style={[styles.box, { borderTopColor: theme.border }]}>
            {logs.length === 0 ? (
                <Text style={[styles.empty, { color: theme.textSecondary }]}>Цього дня записів немає.</Text>
            ) : (
                logs.map((log) => {
                    const isMoving = moving?.id === log.id;
                    return (
                        <View key={log.id} style={styles.item}>
                            <View style={styles.row}>
                                <Badge value={log.emoji} fallback="flag" size={26} />
                                <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
                                    {log.title}
                                </Text>
                                <Text style={[styles.amount, { color: theme.accent }]}>
                                    +{formatAmount(log.unit, log.amount)}
                                </Text>
                            </View>

                            {isMoving ? (
                                <View style={[styles.movePanel, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                    <Text style={[styles.moveLabel, { color: theme.textSecondary }]}>Перенести на</Text>
                                    <DayStepper
                                        value={moving.day}
                                        onChange={(next) => setMoving({ id: log.id, day: next })}
                                        title="На який день перенести?"
                                        maxDay={today}
                                        disabled={busy}
                                    />
                                    <View style={styles.actions}>
                                        <TextButton
                                            label="Перенести"
                                            color={theme.accent}
                                            disabled={busy || moving.day === log.day}
                                            onPress={() => onMove(log, moving.day)}
                                        />
                                        <TextButton
                                            label="Скасувати"
                                            color={theme.textSecondary}
                                            disabled={busy}
                                            onPress={() => setMoving(null)}
                                        />
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.actions}>
                                    <TextButton
                                        label="Перенести"
                                        color={theme.accent}
                                        disabled={busy}
                                        onPress={() => setMoving({ id: log.id, day: shiftDayKey(log.day, -1) })}
                                    />
                                    <TextButton
                                        label="Видалити"
                                        color={theme.danger}
                                        disabled={busy}
                                        onPress={() => onDelete(log)}
                                    />
                                </View>
                            )}
                        </View>
                    );
                })
            )}
        </View>
    );
}

function TextButton({
                        label,
                        color,
                        disabled,
                        onPress,
                    }: {
    label: string;
    color: string;
    disabled: boolean;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            disabled={disabled}
            hitSlop={8}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={({ pressed }) => ({ opacity: disabled ? 0.35 : pressed ? 0.6 : 1 })}>
            <Text style={[styles.textButton, { color }]}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    box: {
        marginTop: Spacing.three,
        paddingTop: Spacing.two,
        borderTopWidth: StyleSheet.hairlineWidth,
        gap: Spacing.three,
    },
    empty: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
        textAlign: 'center',
    },
    item: {
        gap: Spacing.one,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    title: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    amount: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    actions: {
        flexDirection: 'row',
        gap: Spacing.four,
        paddingLeft: 26 + Spacing.two,
    },
    textButton: {
        fontFamily: Fonts.bold,
        fontSize: 13,
    },
    movePanel: {
        gap: Spacing.two,
        padding: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    moveLabel: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
        textAlign: 'center',
    },
});