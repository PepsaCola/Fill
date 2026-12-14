import { Pressable, StyleSheet, Text } from 'react-native';

import { Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    /** Знак на кнопці: ‹ › − +. */
    label: string;
    /** Що робить кнопка, для екранного читача: «Попередній місяць». */
    hint: string;
    onPress: () => void;
    disabled?: boolean;
    /** Діаметр у пікселях. */
    size?: number;
};

/** Кругла «об'ємна» кнопка зі знаком: гортання періодів, крок дня, − / + у формах. */
export function RoundButton({ label, hint, onPress, disabled = false, size = 38 }: Props) {
    const theme = useTheme();
    const fontSize = Math.round(size * 0.55);
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={hint}
            disabled={disabled}
            hitSlop={8}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={({ pressed }) => [
                styles.button,
                {
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    backgroundColor: theme.accentSoft,
                    borderColor: theme.border,
                    opacity: disabled ? 0.3 : 1,
                    transform: [{ translateY: pressed ? 2 : 0 }],
                },
            ]}>
            <Text style={[styles.label, { color: theme.accent, fontSize, lineHeight: fontSize + 4 }]}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    button: {
        borderWidth: 1.5,
        borderBottomWidth: 3,
        alignItems: 'center',
        justifyContent: 'center',
    },
    label: {
        fontFamily: Fonts.extrabold,
    },
});