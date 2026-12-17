import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip, ToggleRow, settingsText } from '@/components/settings/settings-section';
import { BadgePicker } from '@/components/ui/badge-picker';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Button3D } from '@/components/ui/button-3d';
import { Calendar } from '@/components/ui/calendar';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { CURRENCIES, type Currency, currencySign, parseMoney } from '@/features/money/money-format';
import type { MoneyCategory } from '@/features/money/money-repo';
import {
    MAX_SUBSCRIPTION_TITLE,
    SUBSCRIPTION_CATEGORY_TITLE,
    SUBSCRIPTION_BADGES,
    SUBSCRIPTION_PERIODS,
    type Subscription,
    type SubscriptionDraft,
    type SubscriptionPeriod,
    nextChargeDay,
    periodWord,
} from '@/features/money/subscriptions';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayLong } from '@/lib/day-key';
import { tapHaptic, warningHaptic } from '@/lib/haptics';

type Props = {
    /** Вікно відкрите: нова підписка (subscription = null) або зміна наявної. */
    visible: boolean;
    subscription: Subscription | null;
    /** Заготовка для нової підписки, наприклад знайденої у витратах. */
    draft?: SubscriptionDraft | null;
    /** Категорії витрат, куди можна записувати списання. */
    categories: MoneyCategory[];
    /** categoryId = null — категорія «Підписки», яку ще треба створити. */
    onSave: (draft: SubscriptionDraft) => void;
    onDelete: (subscription: Subscription) => void;
    onClose: () => void;
};

/** Вікно підписки: значок, назва, сума з валютою, як часто й коли списання. */
export function SubscriptionSheet({ visible, ...props }: Props) {
    return (
        <BottomSheet visible={visible} title={props.subscription ? 'Змінити підписку' : 'Нова підписка'} onClose={props.onClose}>
            <SubscriptionBody {...props} />
        </BottomSheet>
    );
}

/** Категорія «Підписки», якщо вона вже є. */
function subscriptionCategoryId(categories: MoneyCategory[]): number | null {
    const title = SUBSCRIPTION_CATEGORY_TITLE.toLocaleLowerCase('uk-UA');
    return categories.find((category) => category.title.toLocaleLowerCase('uk-UA') === title)?.id ?? null;
}

function amountText(value: { amount: number } | null): string {
    return value ? String(value.amount / 100).replace('.', ',') : '';
}

function SubscriptionBody({ subscription, draft, categories, onSave, onDelete, onClose }: Omit<Props, 'visible'>) {
    const theme = useTheme();
    const today = localDateKey(new Date());
    // Звідки взяти початкові значення: наявна підписка, заготовка або порожня форма.
    const base = subscription ?? draft ?? null;
    const [badge, setBadge] = useState<string>(base?.badge ?? SUBSCRIPTION_BADGES[0]);
    const [title, setTitle] = useState(base?.title ?? '');
    const [amount, setAmount] = useState(amountText(base));
    const [currency, setCurrency] = useState<Currency>(base?.currency ?? 'UAH');
    const [period, setPeriod] = useState<SubscriptionPeriod>(base?.period ?? 'month');
    // Показуємо найближче списання; якщо день не міняли, перше списання лишається як було.
    const [day, setDay] = useState(
        subscription ? nextChargeDay(subscription.startDay, subscription.period, today) : (draft?.startDay ?? today),
    );
    const [dayChanged, setDayChanged] = useState(false);
    // Куди записувати списання; null — у категорію «Підписки», яку створимо під час збереження.
    // Категорію заготовки беремо, лише якщо вона ще є серед категорій витрат.
    const [categoryId, setCategoryId] = useState<number | null>(
        subscription
            ? subscription.categoryId
            : draft?.categoryId != null && categories.some((item) => item.id === draft.categoryId)
                ? draft.categoryId
                : subscriptionCategoryId(categories),
    );
    const [autoRecord, setAutoRecord] = useState(base?.autoRecord ?? true);
    const [pickingCategory, setPickingCategory] = useState(false);
    // Замість форми — календар для вибору дня (друге вікно поверх першого відкривається не всюди).
    const [pickingDay, setPickingDay] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const category = categories.find((item) => item.id === categoryId) ?? null;
    // Категорію прибрали зі списку чи ще не створили: показуємо, що піде в «Підписки».
    const categoryLabel = category ? category.title : `${SUBSCRIPTION_CATEGORY_TITLE} (нова)`;
    const hasSubscriptionCategory = subscriptionCategoryId(categories) !== null;

    if (pickingCategory) {
        return (
            <>
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    У яку категорію записувати списання цієї підписки?
                </Text>
                <View style={styles.chips}>
                    {hasSubscriptionCategory ? undefined : (
                        <Chip
                            label={`${SUBSCRIPTION_CATEGORY_TITLE} (нова)`}
                            selected={category === null}
                            onPress={() => setCategoryId(null)}
                        />
                    )}
                    {categories.map((item) => (
                        <Chip key={item.id} label={item.title} selected={item.id === categoryId} onPress={() => setCategoryId(item.id)} />
                    ))}
                </View>
                <Button3D title="Готово" onPress={() => setPickingCategory(false)} />
            </>
        );
    }

    if (pickingDay) {
        return (
            <>
                <Calendar
                    mode="day"
                    value={{ start: day, end: day }}
                    onChange={(value) => {
                        setDay(value.start);
                        setDayChanged(true);
                    }}
                />
                <Button3D title="Готово" onPress={() => setPickingDay(false)} />
            </>
        );
    }

    const save = () => {
        if (!title.trim()) {
            setError('Напиши назву, наприклад «Netflix».');
            return;
        }
        const minor = parseMoney(amount);
        if (minor === null) {
            setError('Сума має бути числом більшим за нуль, наприклад 199.');
            return;
        }
        onSave({
            title: title.trim(),
            amount: minor,
            currency,
            period,
            startDay: subscription && !dayChanged ? subscription.startDay : day,
            badge: SUBSCRIPTION_BADGES.find((key) => key === badge) ?? base?.badge ?? SUBSCRIPTION_BADGES[0],
            categoryId: category ? category.id : null,
            autoRecord,
        });
    };

    return (
        <>
            {/* Форма довга: на телефоні, особливо з клавіатурою, її можна гортати, а кнопки лишаються внизу. */}
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.form}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                <BadgePicker options={SUBSCRIPTION_BADGES} value={badge} onChange={setBadge} />

                <TextInput
                    value={title}
                    onChangeText={(text) => {
                        setTitle(text);
                        setError(null);
                    }}
                    placeholder="Назва, наприклад «Spotify»"
                    // Назви сервісів — бренди: автовиправлення робило б зі «Spotify» «Spotty».
                    autoCorrect={false}
                    placeholderTextColor={theme.textSecondary}
                    maxLength={MAX_SUBSCRIPTION_TITLE}
                    style={[settingsText.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
                />

                <View style={[styles.amountRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <TextInput
                        accessibilityLabel="Сума одного списання"
                        value={amount}
                        onChangeText={(text) => {
                            setAmount(text);
                            setError(null);
                        }}
                        placeholder="Сума"
                        placeholderTextColor={theme.textSecondary}
                        keyboardType="decimal-pad"
                        maxLength={12}
                        style={[styles.amountInput, { color: theme.text }]}
                    />
                    <Text style={[styles.currency, { color: theme.textSecondary }]}>{currencySign(currency)}</Text>
                </View>
                <View style={styles.chips}>
                    {CURRENCIES.map((code) => (
                        <Chip key={code} label={code} selected={code === currency} onPress={() => setCurrency(code)} />
                    ))}
                </View>

                <View style={styles.chips}>
                    {SUBSCRIPTION_PERIODS.map((value) => (
                        <Chip key={value} label={periodWord(value)} selected={value === period} onPress={() => setPeriod(value)} />
                    ))}
                </View>

                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`День списання: ${formatDayLong(day)}. Змінити`}
                    onPress={() => {
                        tapHaptic();
                        setPickingDay(true);
                    }}
                    style={({ pressed }) => [
                        styles.dayRow,
                        { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
                    ]}>
                    <Text style={[styles.dayLabel, { color: theme.textSecondary }]}>
                        {subscription ? 'Наступне списання' : 'День списання'}
                    </Text>
                    <Text style={[styles.dayValue, { color: theme.accent }]}>{formatDayLong(day)}</Text>
                </Pressable>
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Можна вибрати останнє чи найближче списання: наступні Fill порахує сам.
                </Text>

                <ToggleRow
                    title="Записувати у витрати"
                    hint="У день списання Fill сам додасть витрату. Якщо її вже записано чи вона прийде з виписки, дубля не буде."
                    value={autoRecord}
                    onChange={setAutoRecord}
                />
                {autoRecord ? (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Категорія: ${categoryLabel}. Змінити`}
                        onPress={() => {
                            tapHaptic();
                            setPickingCategory(true);
                        }}
                        style={({ pressed }) => [
                            styles.dayRow,
                            { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
                        ]}>
                        <Text style={[styles.dayLabel, { color: theme.textSecondary }]}>Категорія</Text>
                        <Text style={[styles.dayValue, { color: theme.accent }]} numberOfLines={1}>
                            {categoryLabel}
                        </Text>
                    </Pressable>
                ) : undefined}

                {subscription ? (
                    <Button3D
                        title={confirmDelete ? 'Точно видалити? Натисни ще раз' : 'Видалити підписку'}
                        variant={confirmDelete ? 'danger' : 'secondary'}
                        onPress={() => {
                            if (confirmDelete) {
                                onDelete(subscription);
                            } else {
                                warningHaptic();
                                setConfirmDelete(true);
                            }
                        }}
                    />
                ) : undefined}
            </ScrollView>

            {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <SheetButtons onConfirm={save} onClose={onClose} />
        </>
    );
}

const styles = StyleSheet.create({
    scroll: {
        flexShrink: 1,
    },
    form: {
        gap: Spacing.three,
    },
    amountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    amountInput: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 17,
        paddingVertical: Spacing.two + 2,
    },
    currency: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    dayRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    dayLabel: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
    dayValue: {
        flexShrink: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
        textAlign: 'right',
    },
});