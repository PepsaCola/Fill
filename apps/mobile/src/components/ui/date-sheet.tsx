import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chip } from '@/components/settings/settings-section';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Calendar, type DayRange } from '@/components/ui/calendar';
import { Spacing } from '@/constants/theme';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { reportRange } from '@/features/goals/goal-report';
import { localDateKey } from '@/features/proactive/morning-settings';

/** Швидкий вибір над календарем. */
type Preset = {
    label: string;
    value: DayRange;
};

function dayPresets(today: string): Preset[] {
    const yesterday = shiftDayKey(today, -1);
    const tomorrow = shiftDayKey(today, 1);
    return [
        { label: 'Сьогодні', value: { start: today, end: today } },
        { label: 'Учора', value: { start: yesterday, end: yesterday } },
        { label: 'Завтра', value: { start: tomorrow, end: tomorrow } },
    ];
}

function rangePresets(now: Date): Preset[] {
    const pick = (kind: 'week' | 'month', offset: number) => {
        const range = reportRange(kind, offset, now);
        return { start: range.start, end: range.end };
    };
    return [
        { label: 'Цей тиждень', value: pick('week', 0) },
        { label: 'Минулий тиждень', value: pick('week', -1) },
        { label: 'Цей місяць', value: pick('month', 0) },
        { label: 'Минулий місяць', value: pick('month', -1) },
    ];
}

function inBounds(range: DayRange, minDay?: string, maxDay?: string): boolean {
    return (!minDay || range.start >= minDay) && (!maxDay || range.end <= maxDay);
}

type Props = {
    visible: boolean;
    title: string;
    mode: 'day' | 'range';
    value: DayRange;
    minDay?: string;
    maxDay?: string;
    onConfirm: (value: DayRange) => void;
    onClose: () => void;
};

/** Вікно з календарем. Зміни застосовуються лише після «Готово». */
export function DateSheet({ visible, title, onClose, ...props }: Props) {
    return (
        <BottomSheet visible={visible} title={title} onClose={onClose}>
            <DateBody onClose={onClose} {...props} />
        </BottomSheet>
    );
}

function DateBody({ mode, value, minDay, maxDay, onConfirm, onClose }: Omit<Props, 'visible' | 'title'>) {
    const [draft, setDraft] = useState(value);
    // Після швидкого вибору календар перемальовується з новим місяцем.
    const [calendarKey, setCalendarKey] = useState(0);

    const now = new Date();
    const presets = (mode === 'day' ? dayPresets(localDateKey(now)) : rangePresets(now)).filter((preset) =>
        inBounds(preset.value, minDay, maxDay),
    );

    return (
        <>
            {presets.length > 0 ? (
                <View style={styles.presets}>
                    {presets.map((preset) => (
                        <Chip
                            key={preset.label}
                            label={preset.label}
                            selected={preset.value.start === draft.start && preset.value.end === draft.end}
                            onPress={() => {
                                setDraft(preset.value);
                                setCalendarKey((k) => k + 1);
                            }}
                        />
                    ))}
                </View>
            ) : undefined}

            <Calendar
                key={calendarKey}
                mode={mode}
                value={draft}
                onChange={setDraft}
                minDay={minDay}
                maxDay={maxDay}
            />

            <SheetButtons onConfirm={() => onConfirm(draft)} onClose={onClose} />
        </>
    );
}

const styles = StyleSheet.create({
    presets: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: Spacing.two,
    },
});