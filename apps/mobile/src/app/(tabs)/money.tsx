import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BudgetCard } from '@/components/money/budget-card';
import { type BudgetChanges, BudgetSheet } from '@/components/money/budget-sheet';
import { CategoryStats } from '@/components/money/category-stats';
import { type EntryDraft, EntryForm } from '@/components/money/entry-form';
import { SubscriptionsPanel } from '@/components/money/subscriptions-panel';
import { Chip } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { Button3D } from '@/components/ui/button-3d';
import { DateSheet } from '@/components/ui/date-sheet';
import { RoundButton } from '@/components/ui/round-button';
import { type SegmentOption, Segmented } from '@/components/ui/segmented';
import { Depth, Fonts, MaxContentWidth, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import { confirmAction } from '@/features/chat/confirm';
import { customRange, reportRange, shiftCustomRange } from '@/features/goals/goal-report';
import { budgetProgress } from '@/features/money/money-budget';
import { type EntryKind, formatEntryAmount, formatMoney } from '@/features/money/money-format';
import { categoryStats } from '@/features/money/money-stats';
import { recordSubscriptionCharges } from '@/features/money/subscription-charges';
import {
    type MoneyCategory,
    type MoneyEntry,
    addEntry,
    deleteEntry,
    listCategories,
    listEntries,
    sumEntries,
    updateCategory,
} from '@/features/money/money-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong } from '@/lib/day-key';
import { successHaptic, tapHaptic, warningHaptic } from '@/lib/haptics';
import { popIn, softFade, usePopIn } from '@/lib/motion';

// Як далеко в минуле можна гортати місяці.
const MAX_MONTHS_BACK = 24;

/** Розділи вкладки: огляд місяця, список записів і підписки. */
type MoneySection = 'overview' | 'entries' | 'subscriptions';

const SECTIONS: SegmentOption<MoneySection>[] = [
    { value: 'overview', label: 'Огляд' },
    { value: 'entries', label: 'Записи' },
    { value: 'subscriptions', label: 'Підписки' },
];

/** Рядок списку: заголовок дня або сам запис. */
type ListItem =
    | { type: 'day'; key: string; day: string; expense: number; income: number }
    | { type: 'entry'; key: string; entry: MoneyEntry };

/** Записи, згруповані по днях: перед кожним днем — його підсумок. */
function groupByDay(entries: MoneyEntry[]): ListItem[] {
    const items: ListItem[] = [];
    let current: Extract<ListItem, { type: 'day' }> | null = null;
    for (const entry of entries) {
        if (!current || current.day !== entry.day) {
            current = { type: 'day', key: `day-${entry.day}`, day: entry.day, expense: 0, income: 0 };
            items.push(current);
        }
        current[entry.kind] += entry.amount;
        items.push({ type: 'entry', key: `entry-${entry.id}`, entry });
    }
    return items;
}

/** Підсумок місяця чи свого періоду: гортання, доходи, витрати й залишок. */
function MonthSummary({
                          label,
                          isCustom,
                          income,
                          expense,
                          canGoBack,
                          canGoForward,
                          onBack,
                          onForward,
                          onMonth,
                          onPickPeriod,
                      }: {
    label: string;
    /** true — показано свій період, вибраний у календарі. */
    isCustom: boolean;
    income: number;
    expense: number;
    canGoBack: boolean;
    canGoForward: boolean;
    onBack: () => void;
    onForward: () => void;
    onMonth: () => void;
    onPickPeriod: () => void;
}) {
    const theme = useTheme();
    const balance = income - expense;

    return (
        <View style={[styles.summary, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.kindRow}>
                <Chip label="Місяць" selected={!isCustom} onPress={onMonth} />
                <Chip label="Свій період" icon="calendar" selected={isCustom} onPress={onPickPeriod} />
            </View>
            <View style={styles.navRow}>
                <RoundButton label="‹" hint="Попередній період" disabled={!canGoBack} onPress={onBack} />
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${label}. Вибрати період у календарі`}
                    onPress={() => {
                        tapHaptic();
                        onPickPeriod();
                    }}
                    style={({ pressed }) => [styles.monthButton, { opacity: pressed ? 0.6 : 1 }]}>
                    <Text style={[styles.month, { color: theme.text }]} numberOfLines={1} adjustsFontSizeToFit>
                        {label}
                    </Text>
                </Pressable>
                <RoundButton label="›" hint="Наступний період" disabled={!canGoForward} onPress={onForward} />
            </View>
            <View style={styles.totals}>
                <View style={styles.totalBox}>
                    <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>Доходи</Text>
                    <Text style={[styles.totalValue, { color: theme.success }]} numberOfLines={1} adjustsFontSizeToFit>
                        +{formatMoney(income)}
                    </Text>
                </View>
                <View style={styles.totalBox}>
                    <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>Витрати</Text>
                    <Text style={[styles.totalValue, { color: theme.text }]} numberOfLines={1} adjustsFontSizeToFit>
                        −{formatMoney(expense)}
                    </Text>
                </View>
            </View>
            <View style={[styles.balanceRow, { borderTopColor: theme.border }]}>
                <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>Залишок</Text>
                <Text style={[styles.balance, { color: balance < 0 ? theme.danger : theme.accent }]}>
                    {balance > 0 ? '+' : ''}
                    {formatMoney(balance)}
                </Text>
            </View>
        </View>
    );
}

/** Заголовок дня з підсумком: випливає разом із записами. */
function DayHeader({ day, expense, income }: { day: string; expense: number; income: number }) {
    const theme = useTheme();
    const entering = usePopIn();
    return (
        <Animated.View entering={entering} style={styles.dayHeader}>
            <Text style={[styles.dayTitle, { color: theme.textSecondary }]}>{formatDayLong(day)}</Text>
            <Text style={[styles.dayTotal, { color: theme.textSecondary }]}>
                {expense > 0 ? `−${formatMoney(expense)}` : ''}
                {expense > 0 && income > 0 ? '  ' : ''}
                {income > 0 ? `+${formatMoney(income)}` : ''}
            </Text>
        </Animated.View>
    );
}

function EntryRow({ entry, onDelete }: { entry: MoneyEntry; onDelete: (entry: MoneyEntry) => void }) {
    const theme = useTheme();
    const isIncome = entry.kind === 'income';
    // Записи випливають по черзі, коли відкривається вкладка або змінюється період.
    const entering = usePopIn();
    return (
        <Animated.View entering={entering}>
            <Pressable
                accessibilityHint="Утримуй, щоб видалити запис"
                onLongPress={() => {
                    warningHaptic();
                    onDelete(entry);
                }}
                style={({ pressed }) => [
                    styles.entry,
                    { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
                ]}>
                <Badge value={entry.categoryEmoji} size={38} />
                <View style={styles.entryText}>
                    <Text style={[styles.entryTitle, { color: theme.text }]} numberOfLines={1}>
                        {entry.categoryTitle}
                    </Text>
                    {entry.note ? (
                        <Text style={[styles.entryNote, { color: theme.textSecondary }]} numberOfLines={1}>
                            {entry.note}
                        </Text>
                    ) : undefined}
                </View>
                <View style={styles.entryAmounts}>
                    <Text style={[styles.entryAmount, { color: isIncome ? theme.success : theme.text }]}>
                        {isIncome ? '+' : '−'}
                        {entry.original
                            ? formatMoney(entry.original.amount, entry.original.currency)
                            : formatMoney(entry.amount, entry.currency)}
                    </Text>
                    {/* Запис в іншій валюті: під ним — скільки це в гривнях за курсом дня запису. */}
                    {entry.original ? (
                        <Text style={[styles.entryConverted, { color: theme.textSecondary }]}>
                            ≈ {formatMoney(entry.amount, entry.currency)}
                        </Text>
                    ) : undefined}
                </View>
            </Pressable>
        </Animated.View>
    );
}

export default function MoneyScreen() {
    const theme = useTheme();
    const { width } = useWindowDimensions();
    const wide = width >= WideBreakpoint;
    const [section, setSection] = useState<MoneySection>('overview');
    const [offset, setOffset] = useState(0);
    // Свій період, вибраний у календарі; null — гортаємо місяці.
    const [custom, setCustom] = useState<{ start: string; end: string } | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [budgetsOpen, setBudgetsOpen] = useState(false);
    const [entries, setEntries] = useState<MoneyEntry[] | null>(null);
    // Записи попереднього періоду: для порівняння в статистиці.
    const [previousEntries, setPreviousEntries] = useState<MoneyEntry[]>([]);
    // Категорії витрат: з них беремо ліміти на місяць.
    const [categories, setCategories] = useState<MoneyCategory[]>([]);
    // Яку форму відкрито: витрати, доходу або жодної.
    const [adding, setAdding] = useState<EntryKind | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const now = new Date();
    const today = localDateKey(now);
    // Найраніший день, до якого можна гортати й вибирати.
    const minDay = reportRange('month', -MAX_MONTHS_BACK, now).start;
    const range = custom ? customRange(custom.start, custom.end, now) : reportRange('month', offset, now);
    // Попередній період такої ж довжини: минулий місяць або стільки ж днів перед своїм періодом.
    const previousRange = custom ? shiftCustomRange(range, -1, now) : reportRange('month', offset - 1, now);
    const canGoBack = custom ? shiftCustomRange(range, -1, now).start >= minDay : offset > -MAX_MONTHS_BACK;
    const canGoForward = custom ? range.end < today : offset < 0;

    const goBack = () => {
        if (!canGoBack) return;
        if (custom) setCustom(shiftCustomRange(range, -1, now));
        else setOffset((o) => o - 1);
    };
    const goForward = () => {
        if (!canGoForward) return;
        if (custom) setCustom(shiftCustomRange(range, 1, now));
        else setOffset((o) => o + 1);
    };

    const reload = useCallback(async () => {
        try {
            // Списання підписок, день яких настав, з'являються в записах самі.
            await recordSubscriptionCharges().catch(() => 0);
            const [list, previousList, expenseCategories] = await Promise.all([
                listEntries(range.start, range.end),
                listEntries(previousRange.start, previousRange.end),
                listCategories('expense'),
            ]);
            setEntries(list);
            setPreviousEntries(previousList);
            setCategories(expenseCategories);
            setError(null);
        } catch {
            setError('Не вдалося відкрити записи.');
            setEntries((prev) => prev ?? []);
        }
    }, [range.start, range.end, previousRange.start, previousRange.end]);

    // Перечитуємо, коли вкладка відкривається і коли змінюється період.
    useFocusEffect(
        useCallback(() => {
            void reload();
        }, [reload]),
    );

    const run = async (action: () => Promise<unknown>) => {
        setIsBusy(true);
        try {
            await action();
        } catch {
            setError('Не вдалося зберегти зміну.');
        } finally {
            await reload();
            setIsBusy(false);
        }
    };

    const handleSave = (draft: EntryDraft) => {
        void run(async () => {
            await addEntry(draft);
            successHaptic();
            setAdding(null);
        });
    };

    const handleBudgets = (changes: BudgetChanges) => {
        setBudgetsOpen(false);
        if (changes.size === 0) return;
        void run(async () => {
            for (const category of categories) {
                if (!changes.has(category.id)) continue;
                await updateCategory(category, {
                    title: category.title,
                    emoji: category.emoji,
                    monthlyBudget: changes.get(category.id) ?? null,
                });
            }
            successHaptic();
        });
    };

    const handleDelete = async (entry: MoneyEntry) => {
        const confirmed = await confirmAction({
            title: 'Видалити запис?',
            message: `${entry.categoryTitle}: ${formatEntryAmount(entry)}.`,
            confirmText: 'Видалити',
        });
        if (confirmed) void run(() => deleteEntry(entry.id));
    };

    const totals = sumEntries(entries ?? []);
    const items = groupByDay(entries ?? []);
    const budgets = budgetProgress(categories, entries ?? []);
    const stats = categoryStats(entries ?? [], previousEntries);

    return (
        <SafeAreaView
            style={[styles.screen, { backgroundColor: theme.background }]}
            edges={wide ? ['top', 'bottom'] : ['top']}>
            <View style={styles.content}>
                <View style={styles.header}>
                    <Text style={[styles.title, { color: theme.text }]}>Гроші</Text>
                    <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                        Витрати й доходи, щоб бачити, куди йдуть гроші
                    </Text>
                </View>
                <View style={styles.sections}>
                    <Segmented options={SECTIONS} value={section} onChange={setSection} />
                </View>

                {entries === null ? (
                    <View style={styles.center}>
                        <ActivityIndicator color={theme.accent} />
                    </View>
                ) : (
                    <FlatList
                        style={styles.list}
                        // В огляді лише картки над списком, самі записи — у розділі «Записи».
                        data={section === 'entries' ? items : []}
                        keyExtractor={(item) => item.key}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.listContent}
                        ListHeaderComponent={
                            section === 'subscriptions' ? (
                                <View style={styles.listHeader}>
                                    <SubscriptionsPanel />
                                </View>
                            ) : (
                                <View style={styles.listHeader}>
                                    <MonthSummary
                                        label={range.label}
                                        isCustom={custom !== null}
                                        income={totals.income}
                                        expense={totals.expense}
                                        canGoBack={canGoBack}
                                        canGoForward={canGoForward}
                                        onBack={goBack}
                                        onForward={goForward}
                                        onMonth={() => {
                                            setCustom(null);
                                            setOffset(0);
                                        }}
                                        onPickPeriod={() => setPickerOpen(true)}
                                    />
                                    {error ? (
                                        <Text style={[styles.error, { color: theme.danger }]}>{error}</Text>
                                    ) : undefined}
                                    {adding ? (
                                        <Animated.View key={adding} entering={popIn()}>
                                            <EntryForm
                                                kind={adding}
                                                busy={isBusy}
                                                onSave={handleSave}
                                                onCancel={() => setAdding(null)}
                                                onCategoriesChange={() => void reload()}
                                            />
                                        </Animated.View>
                                    ) : (
                                        <View style={styles.addRow}>
                                            <Button3D flex title="− Витрата" variant="highlight" onPress={() => setAdding('expense')} />
                                            <Button3D flex title="+ Дохід" variant="secondary" onPress={() => setAdding('income')} />
                                        </View>
                                    )}
                                    {section === 'entries' ? (
                                        <Button3D
                                            title="Імпорт виписки"
                                            icon="folder"
                                            variant="secondary"
                                            onPress={() => router.push('/money-import')}
                                        />
                                    ) : (
                                        <>
                                            {/* Ліміти — місячні, тож для свого періоду картки бюджетів немає. */}
                                            {custom ? undefined : (
                                                <BudgetCard items={budgets} onEdit={() => setBudgetsOpen(true)} />
                                            )}
                                            {stats.rows.length > 0 ? (
                                                <CategoryStats stats={stats} previousLabel={previousRange.label} />
                                            ) : (
                                                <Text style={[styles.hint, { color: theme.textSecondary }]}>
                                                    Коли з’являться витрати, тут буде видно, куди пішли гроші.
                                                </Text>
                                            )}
                                        </>
                                    )}
                                </View>
                            )
                        }
                        renderItem={({ item }) =>
                            item.type === 'day' ? (
                                <DayHeader day={item.day} expense={item.expense} income={item.income} />
                            ) : (
                                <EntryRow entry={item.entry} onDelete={(entry) => void handleDelete(entry)} />
                            )
                        }
                        ListEmptyComponent={
                            adding || section !== 'entries' ? undefined : (
                                <Animated.View entering={softFade()} style={styles.empty}>
                                    <Text style={[styles.emptyTitle, { color: theme.text }]}>
                                        {custom
                                            ? 'За цей період записів немає'
                                            : offset === 0
                                                ? 'Цього місяця записів ще немає'
                                                : 'У цьому місяці записів немає'}
                                    </Text>
                                    <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                                        Натисни «− Витрата», коли щось купуєш, і «+ Дохід», коли отримуєш гроші.
                                        Fill порахує, скільки лишилося.
                                    </Text>
                                </Animated.View>
                            )
                        }
                        ListFooterComponent={
                            section === 'entries' && items.length > 0 ? (
                                <Text style={[styles.hint, { color: theme.textSecondary }]}>
                                    Утримуй запис, щоб видалити його.
                                </Text>
                            ) : undefined
                        }
                    />
                )}
            </View>

            <DateSheet
                visible={pickerOpen}
                title="За який період показати?"
                mode="range"
                value={{ start: range.start, end: range.end }}
                minDay={minDay}
                onConfirm={(value) => {
                    setPickerOpen(false);
                    setCustom(value);
                }}
                onClose={() => setPickerOpen(false)}
            />

            <BudgetSheet
                visible={budgetsOpen}
                categories={categories}
                onSave={handleBudgets}
                onClose={() => setBudgetsOpen(false)}
            />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    center: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    content: {
        flex: 1,
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        paddingHorizontal: Spacing.three,
    },
    header: {
        paddingTop: Spacing.two,
        paddingBottom: Spacing.two,
    },
    sections: {
        paddingBottom: Spacing.two,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 30,
    },
    subtitle: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    list: {
        flex: 1,
    },
    listContent: {
        paddingTop: Spacing.one,
        paddingBottom: Spacing.five,
    },
    listHeader: {
        gap: Spacing.three,
        marginBottom: Spacing.two,
    },
    summary: {
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
        gap: Spacing.three,
    },
    kindRow: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    navRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
    },
    monthButton: {
        flex: 1,
        alignItems: 'center',
    },
    month: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    totals: {
        flexDirection: 'row',
        gap: Spacing.three,
    },
    totalBox: {
        flex: 1,
        gap: 2,
    },
    totalLabel: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    totalValue: {
        fontFamily: Fonts.extrabold,
        fontSize: 20,
    },
    balanceRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        paddingTop: Spacing.two,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    balance: {
        fontFamily: Fonts.extrabold,
        fontSize: 24,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
    addRow: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    dayHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        marginTop: Spacing.three,
        marginBottom: Spacing.two,
    },
    dayTitle: {
        fontFamily: Fonts.bold,
        fontSize: 13,
    },
    dayTotal: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    entry: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        padding: Spacing.two + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        marginBottom: Spacing.two,
    },
    entryText: {
        flex: 1,
        gap: 1,
    },
    entryTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    entryNote: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    entryAmounts: {
        alignItems: 'flex-end',
    },
    entryAmount: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    entryConverted: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
    },
    empty: {
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.four,
        paddingHorizontal: Spacing.three,
    },
    emptyTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 20,
        textAlign: 'center',
    },
    emptyText: {
        fontFamily: Fonts.regular,
        fontSize: 15,
        lineHeight: 21,
        textAlign: 'center',
    },
    hint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
        marginTop: Spacing.two,
    },
});