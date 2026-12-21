import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { formatDays } from '@/features/goals/goal-progress';
import { type MonthForecast, type PaceBasis } from '@/features/money/money-forecast';
import { formatMoney } from '@/features/money/money-format';
import { useTheme } from '@/hooks/use-theme';
import { softFade } from '@/lib/motion';

/** Сума зі знаком: «+1 200 ₴», «−300 ₴», «0 ₴». */
function signed(amount: number): string {
    if (amount > 0) return `+${formatMoney(amount)}`;
    if (amount < 0) return `−${formatMoney(-amount)}`;
    return formatMoney(0);
}

/** Звідки взято темп звичайних витрат — коротко для підпису. */
function basisNote(basis: PaceBasis): string {
    if (basis === 'blend') return 'Темп витрат — за цей і три попередні місяці.';
    if (basis === 'history') return 'Темп витрат — за попередні місяці.';
    if (basis === 'current') return 'Темп витрат — за цей місяць.';
    return 'Записів ще замало, щоб оцінити темп витрат.';
}

function Row({ label, value, color }: { label: string; value: string; color: string }) {
    const theme = useTheme();
    return (
        <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.textSecondary }]} numberOfLines={2}>
                {label}
            </Text>
            <Text style={[styles.rowValue, { color }]}>{value}</Text>
        </View>
    );
}

/**
 * Прогноз залишку на кінець поточного місяця: що є зараз, що ще спишуть підписки
 * і скільки піде на звичайні витрати за звичним темпом.
 */
export function ForecastCard({ forecast }: { forecast: MonthForecast }) {
    const theme = useTheme();
    const { subscriptions, daysLeft, projected } = forecast;
    const projectedColor = projected < 0 ? theme.danger : theme.accent;

    const notes = [basisNote(forecast.paceBasis), 'Доходи, які ще прийдуть, не враховано.'];
    if (forecast.saved > 0) notes.unshift(`Відкладене цього місяця (${formatMoney(forecast.saved)}) уже віднято.`);
    if (subscriptions.partial) notes.push('Частину підписок у валюті не пораховано: немає курсу.');

    return (
        <Animated.View
            entering={softFade()}
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
            accessible
            accessibilityLabel={`Прогноз на кінець місяця: ${signed(projected)}`}>
            <View style={styles.titleRow}>
                <Icon name="chart" size={17} weight="semibold" color={theme.accent} />
                <Text style={[styles.title, { color: theme.text }]}>Прогноз на кінець місяця</Text>
            </View>

            <Text style={[styles.projected, { color: projectedColor }]} numberOfLines={1} adjustsFontSizeToFit>
                {signed(projected)}
            </Text>

            <View style={styles.rows}>
                <Row
                    label={forecast.saved !== 0 ? 'Вільний залишок зараз' : 'Залишок зараз'}
                    value={signed(forecast.balanceNow)}
                    color={theme.text}
                />
                {subscriptions.count > 0 ? (
                    <Row
                        label={`Підписки ще спишуть (${subscriptions.count})`}
                        value={signed(-subscriptions.amount)}
                        color={theme.text}
                    />
                ) : undefined}
                {daysLeft > 0 ? (
                    <Row
                        label={`Звичайні витрати: ≈${formatMoney(forecast.dailyPace)} на день × ${formatDays(daysLeft)}`}
                        value={signed(-forecast.variableAhead)}
                        color={theme.text}
                    />
                ) : (
                    <Row label="Сьогодні останній день місяця" value="" color={theme.text} />
                )}
            </View>

            <Text style={[styles.note, { color: theme.textSecondary }]}>{notes.join(' ')}</Text>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: Spacing.two,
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
    projected: {
        fontFamily: Fonts.extrabold,
        fontSize: 28,
    },
    rows: {
        gap: Spacing.one,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: Spacing.two,
    },
    rowLabel: {
        flexShrink: 1,
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    rowValue: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
    note: {
        fontFamily: Fonts.regular,
        fontSize: 12,
        lineHeight: 17,
    },
});