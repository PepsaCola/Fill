import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { TextLink } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { type BudgetProgress, type BudgetState } from '@/features/money/money-budget';
import { formatMoney } from '@/features/money/money-format';
import { useTheme } from '@/hooks/use-theme';
import { softFade } from '@/lib/motion';

/**
 * Картка бюджетів: скільки витрачено з ліміту в кожній категорії за місяць.
 * Без лімітів — коротке запрошення їх поставити.
 */
export function BudgetCard({ items, onEdit }: { items: BudgetProgress[]; onEdit: () => void }) {
    const theme = useTheme();
    const colorFor = (state: BudgetState) =>
        state === 'over' ? theme.danger : state === 'warn' ? theme.highlight : theme.accent;

    return (
        <Animated.View
            entering={softFade()}
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.header}>
                <View style={styles.titleRow}>
                    <Icon name="goals" size={17} weight="semibold" color={theme.accent} />
                    <Text style={[styles.title, { color: theme.text }]}>Бюджети</Text>
                </View>
                <TextLink label={items.length ? 'Змінити' : 'Поставити ліміти →'} onPress={onEdit} />
            </View>
            {items.length === 0 ? (
                <Text style={[styles.empty, { color: theme.textSecondary }]}>
                    Задай, скільки готовий витрачати на місяць на кафе, продукти чи інше, і Fill покаже, скільки
                    лишилося.
                </Text>
            ) : undefined}
            {items.map((item) => {
                const color = colorFor(item.state);
                const left = item.budget - item.spent;
                return (
                    <View
                        key={item.category.id}
                        style={styles.row}
                        accessible
                        accessibilityLabel={`${item.category.title}: витрачено ${formatMoney(item.spent)} з ${formatMoney(item.budget)}`}>
                        <View style={styles.rowTop}>
                            <View style={styles.nameRow}>
                                <Badge value={item.category.emoji} size={24} />
                                <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
                                    {item.category.title}
                                </Text>
                            </View>
                            <Text style={[styles.amounts, { color: theme.textSecondary }]}>
                                <Text style={{ color: item.state === 'over' ? theme.danger : theme.text }}>
                                    {formatMoney(item.spent)}
                                </Text>{' '}
                                з {formatMoney(item.budget)}
                            </Text>
                        </View>
                        <View style={[styles.track, { backgroundColor: theme.background }]}>
                            <View
                                style={[
                                    styles.fill,
                                    { backgroundColor: color, width: `${Math.min(item.share, 1) * 100}%` },
                                ]}
                            />
                        </View>
                        <Text style={[styles.note, { color: item.state === 'over' ? theme.danger : theme.textSecondary }]}>
                            {item.state === 'over'
                                ? `Перевищено на ${formatMoney(-left)}`
                                : `Лишилося ${formatMoney(left)}`}
                        </Text>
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
    empty: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
        marginTop: -Spacing.one,
    },
    row: {
        gap: Spacing.one,
    },
    rowTop: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
    },
    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        flexShrink: 1,
    },
    name: {
        flexShrink: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    amounts: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    track: {
        height: 10,
        borderRadius: 5,
        overflow: 'hidden',
    },
    fill: {
        height: '100%',
        borderRadius: 5,
    },
    note: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
    },
});