import { StyleSheet, Text, View, useColorScheme } from 'react-native';
import Animated from 'react-native-reanimated';

import { DonutChart } from '@/components/money/donut-chart';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { type ViewOption, ViewSwitch } from '@/components/ui/view-switch';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { badgeColor, toBadge } from '@/features/badges/badges';
import { formatMoney } from '@/features/money/money-format';
import { type CategoryStat, type MoneyStats, changeShare } from '@/features/money/money-stats';
import { type ChartViews, useChartView } from '@/features/stats/chart-view';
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

const VIEW_OPTIONS: ViewOption<ChartViews['money']>[] = [
    { value: 'bars', icon: 'chart', label: 'Смужки' },
    { value: 'donut', icon: 'donut', label: 'Кільце' },
];

/** «12 % · ↑ 5 %» або «12 % · нове»: частка й зміна проти попереднього періоду. */
function rowMeta(row: CategoryStat): string {
    const change = describeChange(row.amount, row.previous);
    const percent = Math.round(row.share * 100);
    return `${percent < 1 ? '<1' : percent} %${change ? ` · ${change}` : row.previous === 0 ? ' · нове' : ''}`;
}

/** Картка «Куди пішли гроші»: витрати по категоріях і порівняння з попереднім періодом. */
export function CategoryStats({ stats, previousLabel }: { stats: MoneyStats; previousLabel: string }) {
    const theme = useTheme();
    const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
    const [view, setView] = useChartView('money');
    const totalChange = describeChange(stats.total, stats.previousTotal);

    return (
        <Animated.View
            entering={softFade()}
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.header}>
                <View style={styles.headerTop}>
                    <View style={styles.titleRow}>
                        <Icon name="chart" size={17} weight="semibold" color={theme.accent} />
                        <Text style={[styles.title, { color: theme.text }]}>Куди пішли гроші</Text>
                    </View>
                    <ViewSwitch options={VIEW_OPTIONS} value={view} onChange={setView} />
                </View>
                <Text style={[styles.compare, { color: theme.textSecondary }]}>
                    {totalChange
                        ? `${totalChange} проти «${previousLabel}» (${formatMoney(stats.previousTotal)})`
                        : `За «${previousLabel}» витрат не було, порівнювати ні з чим.`}
                </Text>
            </View>

            {view === 'donut' ? (
                <>
                    <View
                        style={styles.donut}
                        accessible
                        accessibilityLabel={`Кільцева діаграма витрат, усього ${formatMoney(stats.total)}`}>
                        <DonutChart
                            slices={stats.rows.map((row) => ({
                                key: row.key,
                                value: row.amount,
                                color: badgeColor(toBadge(row.emoji), scheme),
                            }))}>
                            <Text style={[styles.donutTotal, { color: theme.text }]} numberOfLines={1} adjustsFontSizeToFit>
                                {formatMoney(stats.total)}
                            </Text>
                            <Text style={[styles.donutLabel, { color: theme.textSecondary }]}>витрати</Text>
                        </DonutChart>
                    </View>
                    {stats.rows.map((row) => (
                        <View
                            key={row.key}
                            style={styles.legendRow}
                            accessible
                            accessibilityLabel={`${row.title}: ${formatMoney(row.amount)}, ${Math.round(row.share * 100)} відсотків витрат`}>
                            <Badge value={row.emoji} size={24} />
                            <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
                                {row.title}
                            </Text>
                            <Text style={[styles.meta, styles.legendMeta, { color: theme.textSecondary }]}>{rowMeta(row)}</Text>
                            <Text style={[styles.amount, { color: theme.text }]}>{formatMoney(row.amount)}</Text>
                        </View>
                    ))}
                </>
            ) : (
                stats.rows.map((row) => (
                    <View
                        key={row.key}
                        style={styles.row}
                        accessible
                        accessibilityLabel={`${row.title}: ${formatMoney(row.amount)}, ${Math.round(row.share * 100)} відсотків витрат`}>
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
                            <Text style={[styles.meta, { color: theme.textSecondary }]}>{rowMeta(row)}</Text>
                        </View>
                    </View>
                ))
            )}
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
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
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
    donut: {
        alignItems: 'center',
        paddingVertical: Spacing.two,
    },
    donutTotal: {
        fontFamily: Fonts.extrabold,
        fontSize: 20,
        maxWidth: 110,
    },
    donutLabel: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
    },
    legendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    legendMeta: {
        minWidth: 0,
    },
});