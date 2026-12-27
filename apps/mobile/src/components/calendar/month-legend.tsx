import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ToggleRow } from '@/components/settings/settings-section';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button3D } from '@/components/ui/button-3d';
import { Fonts, Spacing } from '@/constants/theme';
import type { ListedCalendar } from '@/features/calendar/phone-event-store';
import { useTheme } from '@/hooks/use-theme';

type Props = {
    visible: boolean;
    colors: boolean;
    onChangeColors: (isOn: boolean) => void;
    calendars: ListedCalendar[];
    onToggleCalendar: (id: string, isShown: boolean) => void;
    onClose: () => void;
};

/** Explains the dots of the month, switches to the simple view and hides phone calendars from Fill. */
export function MonthLegend({ visible, colors, onChangeColors, calendars, onToggleCalendar, onClose }: Props) {
    const theme = useTheme();
    const section = [styles.section, { color: theme.textSecondary }];
    // The account is only needed to tell apart calendars with the same name.
    const accountOf = ({ title, account }: ListedCalendar) =>
        calendars.filter((other) => other.title === title).length > 1 ? account : undefined;

    const legendRow = (label: string, color: string) => (
        <View style={styles.item}>
            <View style={[styles.dot, { backgroundColor: color }]} />
            <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
        </View>
    );

    return (
        <BottomSheet visible={visible} title="Позначки в календарі" onClose={onClose}>
            <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
                <ToggleRow
                    title="Кольори календарів"
                    hint={colors ? 'Окремий кружок для кожного календаря' : 'Один кружок для всіх подій дня'}
                    value={colors}
                    onChange={onChangeColors}
                />

                <Text style={section}>Кружки під днями</Text>
                {legendRow(colors ? 'Події Fill' : 'Події', theme.highlight)}
                {legendRow('Задачі', theme.accent)}
                {legendRow('Виконані задачі', theme.success)}

                {calendars.length > 0 ? (
                    <>
                        <Text style={section}>Календарі телефона</Text>
                        <Text style={[styles.hint, { color: theme.textSecondary }]}>
                            Вимкнений календар не видно у Fill, і ШІ його теж не бачить. На телефоні він лишається.
                        </Text>
                        {calendars.map((calendar) => (
                            <View key={calendar.id} style={styles.item}>
                                <View
                                    style={[
                                        styles.dot,
                                        {
                                            backgroundColor: calendar.color ?? theme.highlight,
                                            opacity: calendar.isHidden ? 0.3 : 1,
                                        },
                                    ]}
                                />
                                <View style={styles.toggle}>
                                    <ToggleRow
                                        title={calendar.title}
                                        hint={accountOf(calendar)}
                                        value={!calendar.isHidden}
                                        onChange={(isShown) => onToggleCalendar(calendar.id, isShown)}
                                    />
                                </View>
                            </View>
                        ))}
                    </>
                ) : undefined}
            </ScrollView>
            <Button3D title="Готово" onPress={onClose} />
        </BottomSheet>
    );
}

const styles = StyleSheet.create({
    scroll: {
        // The list shrinks and scrolls when there are many calendars; the button stays visible.
        flexGrow: 0,
        flexShrink: 1,
    },
    list: {
        gap: Spacing.two + 2,
    },
    section: {
        marginTop: Spacing.two,
        fontFamily: Fonts.bold,
        fontSize: 13,
    },
    hint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two + 2,
    },
    toggle: {
        flex: 1,
    },
    dot: {
        width: 12,
        height: 12,
        borderRadius: 6,
    },
    label: {
        flexShrink: 1,
        fontFamily: Fonts.semibold,
        fontSize: 15,
    },
});
