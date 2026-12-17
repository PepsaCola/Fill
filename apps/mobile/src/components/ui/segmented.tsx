import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

export type SegmentOption<T extends string> = {
    value: T;
    label: string;
};

type Props<T extends string> = {
    options: SegmentOption<T>[];
    value: T;
    onChange: (value: T) => void;
};

/** Перемикач розділів на всю ширину: однакові сегменти, вибраний — фіолетовий. */
export function Segmented<T extends string>({ options, value, onChange }: Props<T>) {
    const theme = useTheme();
    return (
        <View
            accessibilityRole="tablist"
            style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <Pressable
                        key={option.value}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        onPress={() => {
                            if (selected) return;
                            tapHaptic();
                            onChange(option.value);
                        }}
                        style={({ pressed }) => [
                            styles.segment,
                            { backgroundColor: selected ? theme.accent : 'transparent', opacity: pressed ? 0.7 : 1 },
                        ]}>
                        <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            style={[styles.label, { color: selected ? theme.onAccent : theme.textSecondary }]}>
                            {option.label}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    group: {
        flexDirection: 'row',
        padding: 3,
        gap: 3,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
    },
    segment: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        paddingHorizontal: 4,
        borderRadius: Radius.lg - 4,
    },
    label: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
});