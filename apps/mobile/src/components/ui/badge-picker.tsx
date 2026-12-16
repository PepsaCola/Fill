import { Pressable, StyleSheet, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { Radius, Spacing } from '@/constants/theme';
import { type BadgeKey, badgeLabel, toBadge } from '@/features/badges/badges';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    /** Значки на вибір. */
    options: BadgeKey[];
    /** Вибраний значок: ключ або старий емодзі. */
    value: string;
    onChange: (key: BadgeKey) => void;
};

/** Вибір значка з набору: кольорові іконки, вибрана — у фіолетовій рамці. */
export function BadgePicker({ options, value, onChange }: Props) {
    const theme = useTheme();
    const selectedKey = toBadge(value, options[0]);

    return (
        <View style={styles.grid}>
            {options.map((key) => {
                const selected = key === selectedKey;
                return (
                    <Pressable
                        key={key}
                        accessibilityRole="button"
                        accessibilityLabel={`Значок: ${badgeLabel(key)}`}
                        accessibilityState={{ selected }}
                        onPress={() => {
                            tapHaptic();
                            onChange(key);
                        }}
                        style={({ pressed }) => [
                            styles.button,
                            {
                                borderColor: selected ? theme.accent : 'transparent',
                                opacity: pressed ? 0.6 : 1,
                            },
                        ]}>
                        <Badge value={key} size={40} />
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.one,
    },
    button: {
        padding: 2,
        borderRadius: Radius.md + 2,
        borderWidth: 2,
    },
});