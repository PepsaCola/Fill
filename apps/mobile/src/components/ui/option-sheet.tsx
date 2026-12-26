import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Icon } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

export type SheetOption<T> = {
    value: T;
    label: string;
    /** Пояснення або приклад під назвою. */
    hint?: string;
};

type Props<T> = {
    visible: boolean;
    title: string;
    options: SheetOption<T>[];
    value: T;
    onPick: (value: T) => void;
    onClose: () => void;
};

/** Вікно вибору одного варіанта зі списку, з поясненням під кожним. */
export function OptionSheet<T extends string | number | null>({ visible, title, options, value, onPick, onClose }: Props<T>) {
    const theme = useTheme();
    return (
        <BottomSheet visible={visible} title={title} onClose={onClose}>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
                {options.map((option) => {
                    const selected = option.value === value;
                    return (
                        <Pressable
                            key={String(option.value)}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => {
                                tapHaptic();
                                onPick(option.value);
                            }}
                            style={({ pressed }) => [
                                styles.item,
                                {
                                    backgroundColor: pressed || selected ? theme.accentSoft : theme.surface,
                                    borderColor: selected ? theme.accent : theme.border,
                                },
                            ]}>
                            <View style={styles.itemText}>
                                <Text style={[styles.label, { color: theme.text }]} numberOfLines={2}>
                                    {option.label}
                                </Text>
                                {option.hint ? (
                                    <Text style={[styles.hint, { color: theme.textSecondary }]} numberOfLines={2}>
                                        {option.hint}
                                    </Text>
                                ) : undefined}
                            </View>
                            {selected ? <Icon name="check" size={18} color={theme.accent} weight="bold" /> : undefined}
                        </Pressable>
                    );
                })}
            </ScrollView>
        </BottomSheet>
    );
}

const styles = StyleSheet.create({
    list: {
        maxHeight: 420,
    },
    listContent: {
        gap: Spacing.two,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        paddingVertical: Spacing.two + 2,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    itemText: {
        flex: 1,
        gap: 1,
    },
    label: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    hint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
});