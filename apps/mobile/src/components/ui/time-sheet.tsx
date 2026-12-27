import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { RoundButton } from '@/components/ui/round-button';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { formatClock } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

/** Час доби: години 0–23, хвилини 0–59. */
export type Clock = {
    hour: number;
    minute: number;
};

const DAY_MINUTES = 24 * 60;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

/** Час, зсунутий на delta хвилин; через північ переходить по колу. */
export function shiftClock({ hour, minute }: Clock, delta: number): Clock {
    const total = (((hour * 60 + minute + delta) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    return { hour: Math.floor(total / 60), minute: total % 60 };
}

type Props = {
    visible: boolean;
    title: string;
    value: Clock;
    onConfirm: (value: Clock) => void;
    onClose: () => void;
};

/** Вікно вибору часу: година і хвилини кроком 5, а кнопки − / + точно підганяють по хвилині. */
export function TimeSheet({ visible, title, onClose, ...props }: Props) {
    return (
        <BottomSheet visible={visible} title={title} onClose={onClose}>
            <TimePicker onClose={onClose} {...props} />
        </BottomSheet>
    );
}

/** Вміст вікна вибору часу. Окремо — для форм, де час вибирають у тому самому вікні. */
export function TimePicker({ value, onConfirm, onClose }: Omit<Props, 'visible' | 'title'>) {
    const theme = useTheme();
    const [draft, setDraft] = useState(value);

    return (
        <>
            <View style={styles.preview}>
                <RoundButton label="−" hint="На хвилину раніше" size={34} onPress={() => setDraft((c) => shiftClock(c, -1))} />
                <Text style={[styles.time, { color: theme.accent }]}>{formatClock(draft.hour, draft.minute)}</Text>
                <RoundButton label="+" hint="На хвилину пізніше" size={34} onPress={() => setDraft((c) => shiftClock(c, 1))} />
            </View>

            <Text style={[styles.label, { color: theme.textSecondary }]}>Година</Text>
            <View style={styles.grid}>
                {HOURS.map((hour) => (
                    <Cell
                        key={hour}
                        label={String(hour).padStart(2, '0')}
                        selected={hour === draft.hour}
                        onPress={() => setDraft((c) => ({ ...c, hour }))}
                    />
                ))}
            </View>

            <Text style={[styles.label, { color: theme.textSecondary }]}>Хвилини</Text>
            <View style={styles.grid}>
                {MINUTES.map((minute) => (
                    <Cell
                        key={minute}
                        label={`:${String(minute).padStart(2, '0')}`}
                        selected={minute === draft.minute}
                        onPress={() => setDraft((c) => ({ ...c, minute }))}
                    />
                ))}
            </View>

            <SheetButtons onConfirm={() => onConfirm(draft)} onClose={onClose} />
        </>
    );
}

function Cell({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
    const theme = useTheme();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={({ pressed }) => [
                styles.cell,
                {
                    backgroundColor: selected ? theme.accent : theme.surface,
                    borderColor: selected ? theme.accent : theme.border,
                    opacity: pressed ? 0.7 : 1,
                },
            ]}>
            <Text style={[styles.cellText, { color: selected ? theme.onAccent : theme.text }]}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    preview: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.four,
    },
    time: {
        fontFamily: Fonts.extrabold,
        fontSize: 40,
        minWidth: 120,
        textAlign: 'center',
    },
    label: {
        fontFamily: Fonts.bold,
        fontSize: 13,
        marginBottom: -Spacing.two,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        justifyContent: 'center',
    },
    cell: {
        width: 48,
        height: 36,
        borderRadius: Radius.sm,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cellText: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
});