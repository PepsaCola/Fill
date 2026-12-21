import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { TextLink } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { type MoneySignal, type SignalLevel } from '@/features/money/money-signals';
import { useTheme } from '@/hooks/use-theme';
import { softFade } from '@/lib/motion';

// Скільки сигналів показувати одразу; решта з'являється, коли сховати показані.
const MAX_SHOWN = 3;

/**
 * Картка сигналів щодо витрат: що варто знати цього місяця. Кожен сигнал можна сховати до кінця місяця.
 * Без сигналів картки немає.
 */
export function SignalsCard({ signals, onDismiss }: { signals: MoneySignal[]; onDismiss: (signal: MoneySignal) => void }) {
    const theme = useTheme();
    if (signals.length === 0) return null;

    const colorFor = (level: SignalLevel) =>
        level === 'danger' ? theme.danger : level === 'warn' ? theme.highlight : theme.success;
    const shown = signals.slice(0, MAX_SHOWN);
    const rest = signals.length - shown.length;

    return (
        <Animated.View
            entering={softFade()}
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.titleRow}>
                <Icon name="sparkles" size={17} weight="semibold" color={theme.accent} />
                <Text style={[styles.title, { color: theme.text }]}>Що варто знати</Text>
            </View>

            {shown.map((signal) => {
                const color = colorFor(signal.level);
                return (
                    <View key={signal.key} style={styles.row}>
                        <View style={[styles.stripe, { backgroundColor: color }]} />
                        {signal.emoji ? (
                            <Badge value={signal.emoji} size={32} />
                        ) : (
                            <View style={styles.iconBox}>
                                <Icon
                                    name={signal.level === 'good' ? 'sparkles' : 'warning'}
                                    size={20}
                                    weight="semibold"
                                    color={color}
                                />
                            </View>
                        )}
                        <View style={styles.text} accessible accessibilityLabel={`${signal.title}. ${signal.detail}`}>
                            <Text style={[styles.signalTitle, { color: theme.text }]}>{signal.title}</Text>
                            <Text style={[styles.detail, { color: theme.textSecondary }]}>{signal.detail}</Text>
                            <View style={styles.actions}>
                                <TextLink label="Сховати" onPress={() => onDismiss(signal)} />
                            </View>
                        </View>
                    </View>
                );
            })}

            {rest > 0 ? (
                <Text style={[styles.note, { color: theme.textSecondary }]}>
                    Ще {rest}: з’являться, коли сховаєш ці.
                </Text>
            ) : undefined}
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: Spacing.three,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: Spacing.two,
    },
    stripe: {
        width: 4,
        alignSelf: 'stretch',
        borderRadius: 2,
    },
    iconBox: {
        width: 32,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    text: {
        flex: 1,
        gap: 2,
    },
    signalTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    detail: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    actions: {
        flexDirection: 'row',
        marginTop: Spacing.one,
    },
    note: {
        fontFamily: Fonts.regular,
        fontSize: 12,
    },
});