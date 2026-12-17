import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { SubscriptionSheet } from '@/components/money/subscription-sheet';
import { Badge } from '@/components/ui/badge';
import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { formatDays } from '@/features/goals/goal-progress';
import { getRate } from '@/features/money/exchange-rates';
import { BASE_CURRENCY, formatMoney } from '@/features/money/money-format';
import { type MoneyCategory, listCategories } from '@/features/money/money-repo';
import { recordSubscriptionCharges } from '@/features/money/subscription-charges';
import {
    type SubscriptionSuggestion,
    detectSubscriptions,
    dismissSuggestion,
    linkSubscriptionEntries,
} from '@/features/money/subscription-detect';
import {
    type Subscription,
    type SubscriptionDraft,
    addSubscription,
    daysBetween,
    deleteSubscription,
    ensureSubscriptionCategory,
    listSubscriptions,
    monthlyAmount,
    nextChargeDay,
    periodShort,
    periodWord,
    updateSubscription,
} from '@/features/money/subscriptions';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayMonth } from '@/lib/day-key';
import { successHaptic, tapHaptic } from '@/lib/haptics';
import { softFade, usePopIn } from '@/lib/motion';

/** Скільки всі підписки коштують за місяць у гривнях; partial — для якоїсь валюти не було курсу. */
type MonthlyTotal = {
    amount: number;
    partial: boolean;
};

/** Підписки в середньому за місяць, у копійках гривні: інші валюти — за сьогоднішнім курсом НБУ. */
async function monthlyTotal(subscriptions: Subscription[], today: string): Promise<MonthlyTotal> {
    let amount = 0;
    let partial = false;
    for (const subscription of subscriptions) {
        const monthly = monthlyAmount(subscription.amount, subscription.period);
        if (subscription.currency === BASE_CURRENCY) {
            amount += monthly;
            continue;
        }
        try {
            const { rate } = await getRate(subscription.currency, today);
            amount += Math.round(monthly * rate);
        } catch {
            partial = true;
        }
    }
    return { amount, partial };
}

/** «сьогодні», «завтра», «через 3 дні» або «12 січня». */
function nextPhrase(day: string, today: string): string {
    const days = daysBetween(today, day);
    if (days === 0) return 'списання сьогодні';
    if (days === 1) return 'списання завтра';
    if (days <= 7) return `через ${formatDays(days)}`;
    return `наступне ${formatDayMonth(day)}`;
}

function SubscriptionRow({
                             subscription,
                             today,
                             onPress,
                         }: {
    subscription: Subscription;
    today: string;
    onPress: (subscription: Subscription) => void;
}) {
    const theme = useTheme();
    const entering = usePopIn();
    const next = nextChargeDay(subscription.startDay, subscription.period, today);
    const soon = daysBetween(today, next) <= 1;
    return (
        <Animated.View entering={entering}>
            <Pressable
                accessibilityRole="button"
                accessibilityHint="Змінити підписку"
                onPress={() => {
                    tapHaptic();
                    onPress(subscription);
                }}
                style={({ pressed }) => [
                    styles.row,
                    { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
                ]}>
                <Badge value={subscription.badge} size={38} />
                <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
                        {subscription.title}
                    </Text>
                    <Text style={[styles.rowNote, { color: soon ? theme.accent : theme.textSecondary }]} numberOfLines={1}>
                        {periodWord(subscription.period)} · {nextPhrase(next, today)}
                    </Text>
                </View>
                <Text style={[styles.rowAmount, { color: theme.text }]}>
                    {formatMoney(subscription.amount, subscription.currency)}
                    <Text style={[styles.rowPeriod, { color: theme.textSecondary }]}>{periodShort(subscription.period)}</Text>
                </Text>
            </Pressable>
        </Animated.View>
    );
}

/** «2 списання», «5 списань», «21 списання». */
function chargesPhrase(count: number): string {
    const tens = count % 100;
    const few = count % 10 >= 1 && count % 10 <= 4 && (tens < 11 || tens > 14);
    return `${count} ${few ? 'списання' : 'списань'}`;
}

/** Знайдений у витратах регулярний платіж: додати як підписку чи сховати. */
function SuggestionRow({
                           suggestion,
                           onAdd,
                           onDismiss,
                       }: {
    suggestion: SubscriptionSuggestion;
    onAdd: (suggestion: SubscriptionSuggestion) => void;
    onDismiss: (suggestion: SubscriptionSuggestion) => void;
}) {
    const theme = useTheme();
    const entering = usePopIn();
    return (
        <Animated.View entering={entering} style={[styles.suggestion, { borderColor: theme.border }]}>
            <View style={styles.suggestionTop}>
                <Badge value={suggestion.badge} size={34} />
                <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
                        {suggestion.title}
                    </Text>
                    <Text style={[styles.rowNote, { color: theme.textSecondary }]} numberOfLines={2}>
                        {periodWord(suggestion.period)} · {chargesPhrase(suggestion.count)} поспіль, останнє{' '}
                        {formatDayMonth(suggestion.lastDay)}
                    </Text>
                </View>
                <Text style={[styles.rowAmount, { color: theme.text }]}>
                    {formatMoney(suggestion.amount, suggestion.currency)}
                    <Text style={[styles.rowPeriod, { color: theme.textSecondary }]}>{periodShort(suggestion.period)}</Text>
                </Text>
            </View>
            <View style={styles.suggestionButtons}>
                <Button3D flex title="Додати" variant="primary" onPress={() => onAdd(suggestion)} />
                <Button3D flex title="Не підписка" variant="secondary" onPress={() => onDismiss(suggestion)} />
            </View>
        </Animated.View>
    );
}

/** Розділ «Підписки» на «Грошах»: скільки виходить за місяць і список регулярних списань. */
export function SubscriptionsPanel() {
    const theme = useTheme();
    const today = localDateKey(new Date());
    const [subscriptions, setSubscriptions] = useState<Subscription[] | null>(null);
    const [total, setTotal] = useState<MonthlyTotal | null>(null);
    // Категорії витрат для вибору у вікні підписки.
    const [categories, setCategories] = useState<MoneyCategory[]>([]);
    // Яку підписку редагуємо: 'new' — нову; null — вікно закрите.
    const [editing, setEditing] = useState<Subscription | 'new' | null>(null);
    // Регулярні платежі з витрат, схожі на підписки.
    const [suggestions, setSuggestions] = useState<SubscriptionSuggestion[]>([]);
    // Пропозиція, з якої відкрито вікно нової підписки.
    const [adding, setAdding] = useState<SubscriptionSuggestion | null>(null);
    const [error, setError] = useState<string | null>(null);

    const reload = useCallback(async () => {
        try {
            // Спершу записуємо списання, день яких настав: так вони одразу є у «Записах».
            await recordSubscriptionCharges(today).catch(() => 0);
            const [list, expenseCategories] = await Promise.all([listSubscriptions(today), listCategories('expense')]);
            setSubscriptions(list);
            setCategories(expenseCategories);
            setError(null);
            setTotal(await monthlyTotal(list, today));
            // Пошук не головне: якщо він зламається, список підписок однаково показуємо.
            setSuggestions(await detectSubscriptions(today).catch(() => []));
        } catch {
            setError('Не вдалося відкрити підписки.');
            setSubscriptions((prev) => prev ?? []);
        }
    }, [today]);

    useFocusEffect(
        useCallback(() => {
            void reload();
        }, [reload]),
    );

    const close = () => {
        setEditing(null);
        setAdding(null);
    };

    const run = async (action: () => Promise<unknown>) => {
        close();
        try {
            await action();
            successHaptic();
        } catch {
            setError('Не вдалося зберегти зміну.');
        } finally {
            await reload();
        }
    };

    const handleSave = (draft: SubscriptionDraft) => {
        const current = editing;
        const suggestion = adding;
        void run(async () => {
            // Категорію «Підписки» створюємо лише тоді, коли вона справді знадобилась.
            const categoryId = draft.categoryId ?? (draft.autoRecord ? await ensureSubscriptionCategory() : null);
            const next = { ...draft, categoryId };
            if (current && current !== 'new') {
                await updateSubscription(current.id, next);
                return;
            }
            const id = await addSubscription(next);
            // Знайдені списання тепер належать підписці: Fill не запише їх удруге й не запропонує знову.
            if (id !== null && suggestion) await linkSubscriptionEntries(id, suggestion.entryIds);
        });
    };

    const addSuggestion = (suggestion: SubscriptionSuggestion) => {
        tapHaptic();
        setAdding(suggestion);
        setEditing('new');
    };

    const hideSuggestion = (suggestion: SubscriptionSuggestion) => {
        tapHaptic();
        setSuggestions((prev) => prev.filter((item) => item.key !== suggestion.key));
        dismissSuggestion(suggestion.key).catch(() => setError('Не вдалося сховати пропозицію.'));
    };

    if (subscriptions === null) {
        return (
            <View style={styles.loading}>
                <ActivityIndicator color={theme.accent} />
            </View>
        );
    }

    return (
        <View style={styles.panel}>
            <Animated.View
                entering={softFade()}
                style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.titleRow}>
                    <Icon name="repeat" size={17} weight="semibold" color={theme.accent} />
                    <Text style={[styles.title, { color: theme.text }]}>Підписки</Text>
                </View>
                {subscriptions.length === 0 ? (
                    <Text style={[styles.text, { color: theme.textSecondary }]}>
                        Додай регулярні платежі: стрімінги, зв’язок, спортзал. Fill покаже, скільки вони коштують за
                        місяць і коли наступне списання.
                    </Text>
                ) : (
                    <>
                        <Text style={[styles.total, { color: theme.accent }]}>
                            {total ? `≈ ${formatMoney(total.amount)}` : '…'}
                            <Text style={[styles.totalUnit, { color: theme.textSecondary }]}> на місяць</Text>
                        </Text>
                        <Text style={[styles.text, { color: theme.textSecondary }]}>
                            {total ? `≈ ${formatMoney(total.amount * 12)} на рік` : ''}
                            {total?.partial ? ' · без підписок у валюті: немає курсу' : ''}
                        </Text>
                    </>
                )}
            </Animated.View>

            {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <Button3D title="+ Підписка" variant="highlight" onPress={() => setEditing('new')} />

            {suggestions.length > 0 ? (
                <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <View style={styles.titleRow}>
                        <Icon name="sparkles" size={17} weight="semibold" color={theme.accent} />
                        <Text style={[styles.title, { color: theme.text }]}>Схоже на підписки</Text>
                    </View>
                    <Text style={[styles.text, { color: theme.textSecondary }]}>
                        Fill знайшов у витратах платежі, які повторюються з тією самою сумою.
                    </Text>
                    {suggestions.map((suggestion) => (
                        <SuggestionRow
                            key={suggestion.key}
                            suggestion={suggestion}
                            onAdd={addSuggestion}
                            onDismiss={hideSuggestion}
                        />
                    ))}
                </View>
            ) : undefined}

            {subscriptions.length > 0 ? (
                <View>
                    {subscriptions.map((subscription) => (
                        <SubscriptionRow
                            key={subscription.id}
                            subscription={subscription}
                            today={today}
                            onPress={setEditing}
                        />
                    ))}
                    <Text style={[styles.hint, { color: theme.textSecondary }]}>Натисни підписку, щоб змінити її.</Text>
                </View>
            ) : undefined}

            <SubscriptionSheet
                visible={editing !== null}
                subscription={editing === 'new' ? null : editing}
                draft={
                    adding
                        ? {
                            title: adding.title,
                            amount: adding.amount,
                            currency: adding.currency,
                            period: adding.period,
                            startDay: adding.nextDay,
                            badge: adding.badge,
                            categoryId: adding.categoryId,
                            autoRecord: true,
                        }
                        : null
                }
                categories={categories}
                onSave={handleSave}
                onDelete={(subscription) => void run(() => deleteSubscription(subscription.id))}
                onClose={close}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    panel: {
        gap: Spacing.three,
    },
    loading: {
        paddingVertical: Spacing.five,
        alignItems: 'center',
    },
    card: {
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
        gap: Spacing.one,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        marginBottom: Spacing.one,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 17,
    },
    total: {
        fontFamily: Fonts.extrabold,
        fontSize: 26,
    },
    totalUnit: {
        fontFamily: Fonts.semibold,
        fontSize: 15,
    },
    text: {
        fontFamily: Fonts.regular,
        fontSize: 14,
        lineHeight: 20,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        padding: Spacing.two + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        marginBottom: Spacing.two,
    },
    rowText: {
        flex: 1,
        gap: 1,
    },
    rowTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    rowNote: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    rowAmount: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    rowPeriod: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
    },
    suggestion: {
        gap: Spacing.two,
        paddingTop: Spacing.three,
        marginTop: Spacing.two,
        borderTopWidth: 1,
    },
    suggestionTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
    },
    suggestionButtons: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    hint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
        marginTop: Spacing.one,
    },
});