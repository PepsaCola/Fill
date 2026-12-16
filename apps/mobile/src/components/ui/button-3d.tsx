import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

export type Button3DVariant = 'primary' | 'highlight' | 'secondary' | 'danger';

type Props = {
    title: string;
    /** Іконка перед назвою. */
    icon?: IconName;
    onPress: () => void;
    variant?: Button3DVariant;
    disabled?: boolean;
    loading?: boolean;
    /** Розтягнути на всю доступну ширину (у рядку кнопок). */
    flex?: boolean;
};

/** «Об'ємна» кнопка стилю B: стоїть на тіні-підставці й опускається під пальцем. */
export function Button3D({
                             title,
                             icon,
                             onPress,
                             variant = 'primary',
                             disabled = false,
                             loading = false,
                             flex = false,
                         }: Props) {
    const theme = useTheme();
    const colors = {
        primary: { face: theme.accent, base: theme.accentShadow, text: theme.onAccent },
        highlight: { face: theme.highlight, base: theme.highlightShadow, text: theme.onHighlight },
        secondary: { face: theme.background, base: theme.border, text: theme.text },
        danger: { face: theme.danger, base: theme.dangerShadow, text: '#FFFFFF' },
    }[variant];
    const inactive = disabled || loading;

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: inactive, busy: loading }}
            disabled={inactive}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={[styles.base, flex && styles.flex, { backgroundColor: colors.base, opacity: disabled ? 0.5 : 1 }]}>
            {({ pressed }) => (
                <View
                    style={[
                        styles.face,
                        {
                            backgroundColor: colors.face,
                            borderColor: variant === 'secondary' ? theme.border : colors.face,
                            transform: [{ translateY: pressed && !inactive ? Depth : 0 }],
                        },
                    ]}>
                    {loading ? (
                        <ActivityIndicator color={colors.text} />
                    ) : (
                        <View style={styles.content}>
                            {icon ? <Icon name={icon} size={17} weight="semibold" color={colors.text} /> : undefined}
                            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
                        </View>
                    )}
                </View>
            )}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    base: {
        borderRadius: Radius.md,
        paddingBottom: Depth,
    },
    flex: {
        flex: 1,
    },
    face: {
        minHeight: 42,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        paddingHorizontal: Spacing.three,
        alignItems: 'center',
        justifyContent: 'center',
    },
    content: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    title: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
});