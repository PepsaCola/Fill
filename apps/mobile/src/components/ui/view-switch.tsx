import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

export type ViewOption<T extends string> = {
    value: T;
    icon: IconName;
    /** Назва для читачів екрана: «Смужки», «Кільце». */
    label: string;
};

type Props<T extends string> = {
    options: ViewOption<T>[];
    value: T;
    onChange: (value: T) => void;
};

/** Маленький перемикач вигляду статистики: іконки поруч, вибрана — на фіолетовому фоні. */
export function ViewSwitch<T extends string>({ options, value, onChange }: Props<T>) {
    const theme = useTheme();
    return (
        <View style={[styles.group, { backgroundColor: theme.background, borderColor: theme.border }]}>
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <Pressable
                        key={option.value}
                        accessibilityRole="button"
                        accessibilityLabel={`Вигляд: ${option.label}`}
                        accessibilityState={{ selected }}
                        hitSlop={4}
                        onPress={() => {
                            if (selected) return;
                            tapHaptic();
                            onChange(option.value);
                        }}
                        style={({ pressed }) => [
                            styles.button,
                            { backgroundColor: selected ? theme.accent : 'transparent', opacity: pressed ? 0.6 : 1 },
                        ]}>
                        <Icon
                            name={option.icon}
                            size={16}
                            weight="semibold"
                            color={selected ? '#FFFFFF' : theme.textSecondary}
                        />
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    group: {
        flexDirection: 'row',
        padding: 2,
        gap: 2,
        borderRadius: Radius.md,
        borderWidth: 1,
    },
    button: {
        width: 32,
        height: 28,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: Radius.md - 2,
    },
});