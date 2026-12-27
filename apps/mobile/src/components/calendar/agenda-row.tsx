import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';
import { usePopIn } from '@/lib/motion';

type Props = {
    title: string;
    time: string;
    /** Кольорова смужка ліворуч: колір календаря події або акцент для повтору. */
    color: string;
    /** Рядок під часом: місце події чи частота повтору. */
    detail?: { icon: IconName; text: string };
    /** Відкрити рядок. Без цього він лише показується: подія лише для читання чи майбутній раз повторюваної задачі. */
    onPress?: () => void;
};

/** Рядок дня: подія календаря або майбутній раз повторюваної задачі. */
export function AgendaRow({ title, time, color, detail, onPress }: Props) {
    const theme = useTheme();
    const entering = usePopIn();
    return (
        <Animated.View entering={entering}>
            <Pressable
                accessible
                accessibilityRole={onPress ? 'button' : undefined}
                accessibilityLabel={[title, time, detail?.text].filter(Boolean).join(', ')}
                disabled={!onPress}
                onPress={() => {
                    tapHaptic();
                    onPress?.();
                }}
                style={({ pressed }) => [
                    styles.row,
                    {
                        backgroundColor: theme.surface,
                        borderColor: theme.border,
                        transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                ]}>
                <View style={[styles.bar, { backgroundColor: color }]} />
                <View style={styles.texts}>
                    <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
                    <View style={styles.line}>
                        <Icon name="clock" size={13} weight="semibold" color={theme.textSecondary} />
                        <Text style={[styles.caption, { color: theme.textSecondary }]}>{time}</Text>
                    </View>
                    {detail ? (
                        <View style={styles.line}>
                            <Icon name={detail.icon} size={13} weight="semibold" color={theme.textSecondary} />
                            <Text style={[styles.caption, { color: theme.textSecondary }]} numberOfLines={2}>
                                {detail.text}
                            </Text>
                        </View>
                    ) : undefined}
                </View>
                {onPress ? <Icon name="chevronRight" size={18} color={theme.inactive} /> : undefined}
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 4,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        borderBottomWidth: 3,
        marginBottom: Spacing.two,
    },
    bar: {
        width: 5,
        alignSelf: 'stretch',
        borderRadius: 3,
    },
    texts: {
        flex: 1,
        gap: 2,
    },
    title: {
        fontFamily: Fonts.semibold,
        fontSize: 16,
    },
    line: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
    },
    caption: {
        flexShrink: 1,
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
});
