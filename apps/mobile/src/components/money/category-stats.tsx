import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { formatMoney } from '@/features/money/money-format';
import { type MoneyStats, changeShare } from '@/features/money/money-stats';
import { useTheme } from '@/hooks/use-theme';
import { softFade } from '@/lib/motion';

/** Зміна як текст: «↑ 12 %», «↓ 5 %», «≈ як раніше»; null, якщо порівнювати нема з чим. */
function describeChange(current: number, previous: number): string | null {
    const change = changeShare(current, previous);
    if (change === null) return null;
    const percent = Math.round(Math.abs(change) * 100);
    if (percent === 0) return '≈ як раніше';
    return `${change > 0 ? '↑' : '↓'} ${percent} %`;
}

/** Картка «Куди пішли гроші»: витрати по категоріях і порівняння з попереднім періодом. */
export function CategoryStats({ stats, previousLabel }: { stats: MoneyStats; previousLabel: string }) {
    const theme = useTheme();
    const totalChange = describeChange(stats.total, stats.previousTotal);

    return (
        <Animated.View
            entering={softFade()}
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.header}>
                <View style={styles.titleRow}>
                    <Icon name="chart" size={17} weight="semibold" color={theme.accent} />
                    <Text style={[styles.title, { color: theme.text }]}>Куди пішли гроші</Text>
                </View>
                <Text style={[styles.compare, { color: theme.textSecondary }]}>
                    {totalChange
                        ? `${totalChange} проти «${previousLabel}» (${formatMoney(stats.previousTotal)})`
                        : `За «${previousLabel}» витрат не було, порівнювати ні з чим.`}
                </Text>
            </View>

            {stats.rows.map((row) => {
                const change = describeChange(row.amount, row.previous);
                const percent = Math.round(row.share * 100);
                return (
                    <View
                        key={row.key}
                        style={styles.row}
                        accessible
                        accessibilityLabel={`${row.title}: ${formatMoney(row.amount)}, ${percent} відсотків витрат`}>
                        <View style={styles.rowTop}>
                            <Badge value={row.emoji} size={24} />
                            <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
                                {row.title}
                            </Text>
                            <Text style={[styles.amount, { color: theme.text }]}>{formatMoney(row.amount)}</Text>
                        </View>
                        <View style={styles.barRow}>
                            <View style={[styles.track, { backgroundColor: theme.background }]}>
                                <View
                                    style={[
                                        styles.fill,
                                        { backgroundColor: theme.accent, width: `${Math.max(row.share * 100, 2)}%` },
                                    ]}
                                />
                            </View>
                            <Text style={[styles.meta, { color: theme.textSecondary }]}>
                                {percent < 1 ? '<1' : percent} %{change ? ` · ${change}` : row.previous === 0 ? ' · нове' : ''}
                            </Text>
                        </View>
                    </View>
                );
            })}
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
    header: {
        gap: 2,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        flexShrink: 1,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    compare: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    row: {
        gap: Spacing.one,
    },
    rowTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    name: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    amount: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    barRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingLeft: 24 + Spacing.two,
    },
    track: {
        flex: 1,
        height: 8,
        borderRadius: 4,
        overflow: 'hidden',
    },
    fill: {
        height: '100%',
        borderRadius: 4,
    },
    meta: {
        minWidth: 92,
        textAlign: 'right',
        fontFamily: Fonts.semibold,
        fontSize: 12,
    },
});