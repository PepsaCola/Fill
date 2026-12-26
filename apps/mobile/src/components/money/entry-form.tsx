import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CategorySheet } from '@/components/money/category-sheet';
import { settingsText } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { Button3D } from '@/components/ui/button-3d';
import { DayStepper } from '@/components/ui/day-stepper';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { type RateResult, getRate } from '@/features/money/exchange-rates';
import {
    CURRENCIES,
    CURRENCY_NAMES,
    type Currency,
    type EntryKind,
    baseCurrency,
    convertToBase,
    currencySign,
    formatMoney,
    formatRate,
    parseMoney,
} from '@/features/money/money-format';
import {
    type CategoryDraft,
    type MoneyCategory,
    addCategory,
    archiveCategory,
    listCategories,
    updateCategory,
} from '@/features/money/money-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic, tapHaptic, warningHaptic } from '@/lib/haptics';

export type EntryDraft = {
    kind: EntryKind;
    /** Сума в копійках основної валюти. */
    amount: number;
    categoryId: number | null;
    note: string;
    day: string;
    /** Сума й валюта, як їх ввели, якщо не в основній. */
    original: { amount: number; currency: Currency } | null;
};

/** Курс для вибраної валюти й дня: ще вантажиться, є або не вдалося отримати. */
type RateState = { status: 'loading' } | { status: 'ready'; rate: RateResult } | { status: 'error' };

type Props = {
    kind: EntryKind;
    busy: boolean;
    onSave: (draft: EntryDraft) => void;
    onCancel: () => void;
    /** Категорії змінили (додали, змінили ліміт чи прибрали): екран перечитує бюджети. */
    onCategoriesChange?: () => void;
};

/** Вікно категорії: закрите, нова категорія чи зміна наявної. */
type SheetState = { open: false } | { open: true; category: MoneyCategory | null };

/** Форма нової витрати чи доходу: сума, категорія, день і примітка. */
export function EntryForm({ kind, busy, onSave, onCancel, onCategoriesChange }: Props) {
    const theme = useTheme();
    const today = localDateKey(new Date());
    // Поки форму відкрито, основна валюта та сама: коли її змінюють, вкладка відкривається наново.
    const [base] = useState(baseCurrency);
    const [categories, setCategories] = useState<MoneyCategory[]>([]);
    const [categoryId, setCategoryId] = useState<number | null>(null);
    const [amountText, setAmountText] = useState('');
    const [note, setNote] = useState('');
    const [day, setDay] = useState(today);
    const [sheet, setSheet] = useState<SheetState>({ open: false });
    const [currency, setCurrency] = useState<Currency>(base);
    const [rate, setRate] = useState<RateState>({ status: 'loading' });

    // Курс НБУ на день запису: для переведення суми в основну валюту й підказки під полем.
    useEffect(() => {
        if (currency === base) return;
        let cancelled = false;
        setRate({ status: 'loading' });
        getRate(currency, day, base)
            .then((result) => {
                if (!cancelled) setRate({ status: 'ready', rate: result });
            })
            .catch(() => {
                if (!cancelled) setRate({ status: 'error' });
            });
        return () => {
            cancelled = true;
        };
    }, [base, currency, day]);

    /** Перечитує категорії; вибирає задану або лишає вибрану, якщо вона ще є. */
    const loadCategories = useCallback(
        async (select?: number) => {
            try {
                const list = await listCategories(kind);
                setCategories(list);
                setCategoryId((current) => {
                    const wanted = select ?? current;
                    return list.some((c) => c.id === wanted) ? (wanted ?? null) : (list[0]?.id ?? null);
                });
            } catch {
                setCategories([]);
            }
        },
        [kind],
    );

    useEffect(() => {
        void loadCategories();
    }, [loadCategories]);

    const saveCategory = async (draft: CategoryDraft) => {
        const editing = sheet.open ? sheet.category : null;
        setSheet({ open: false });
        try {
            if (editing) {
                await updateCategory(editing, draft);
                await loadCategories();
            } else {
                const created = await addCategory(kind, draft);
                await loadCategories(created.id);
            }
            successHaptic();
        } catch {
            await loadCategories();
        }
        onCategoriesChange?.();
    };

    const removeCategory = async (category: MoneyCategory) => {
        setSheet({ open: false });
        try {
            await archiveCategory(category.id);
        } finally {
            await loadCategories();
            onCategoriesChange?.();
        }
    };

    const entered = parseMoney(amountText);
    const isBase = currency === base;
    // Сума в основній валюті: для іншої валюти — лише коли курс уже є.
    const amount =
        entered === null ? null : isBase ? entered : rate.status === 'ready' ? convertToBase(entered, rate.rate.rate) : null;
    const canSave = amount !== null && !busy;
    const isExpense = kind === 'expense';

    const rateHint = (() => {
        if (isBase) return null;
        if (rate.status === 'loading') return 'Дізнаюся курс НБУ…';
        if (rate.status === 'error') return `Не вдалося отримати курс НБУ: схоже, немає інтернету. Спробуй пізніше або введи суму в ${CURRENCY_NAMES[base].inWords}.`;
        const official = `курс НБУ ${formatRate(rate.rate.rate)}${rate.rate.exact ? '' : ', свіжого не вдалося отримати'}`;
        return amount !== null ? `≈ ${formatMoney(amount)} · ${official}` : `1 ${currencySign(currency)} = ${formatRate(rate.rate.rate)} ${currencySign(base)} · ${official}`;
    })();

    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
            <Text style={[styles.heading, { color: theme.text }]}>{isExpense ? 'Нова витрата' : 'Новий дохід'}</Text>

            <View style={[styles.amountRow, { backgroundColor: theme.background, borderColor: theme.border }]}>
                <Text style={[styles.amountSign, { color: isExpense ? theme.text : theme.success }]}>
                    {isExpense ? '−' : '+'}
                </Text>
                <TextInput
                    accessibilityLabel="Сума"
                    value={amountText}
                    onChangeText={setAmountText}
                    placeholder="0"
                    placeholderTextColor={theme.textSecondary}
                    keyboardType="decimal-pad"
                    autoFocus
                    maxLength={12}
                    style={[styles.amountInput, { color: theme.text }]}
                />
                <Text style={[styles.currency, { color: theme.textSecondary }]}>{currencySign(currency)}</Text>
            </View>

            <View style={styles.currencies}>
                {/* Основна валюта — перша. */}
                {[base, ...CURRENCIES.filter((code) => code !== base)].map((code) => {
                    const selected = code === currency;
                    return (
                        <Pressable
                            key={code}
                            accessibilityRole="button"
                            accessibilityLabel={`Валюта ${code}`}
                            accessibilityState={{ selected }}
                            onPress={() => {
                                tapHaptic();
                                setCurrency(code);
                            }}
                            style={[
                                styles.currencyChip,
                                {
                                    backgroundColor: selected ? theme.accentSoft : theme.background,
                                    borderColor: selected ? theme.accent : theme.border,
                                },
                            ]}>
                            <Text style={[styles.currencyChipText, { color: selected ? theme.accent : theme.text }]}>
                                {currencySign(code)}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
            {rateHint ? (
                <Text
                    style={[
                        settingsText.hint,
                        { color: rate.status === 'error' ? theme.danger : theme.textSecondary },
                    ]}>
                    {rateHint}
                </Text>
            ) : undefined}

            <Text style={[settingsText.label, { color: theme.text }]}>Категорія</Text>
            <View style={styles.categories}>
                {categories.map((category) => {
                    const selected = category.id === categoryId;
                    return (
                        <Pressable
                            key={category.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            accessibilityHint="Утримуй, щоб змінити категорію, задати ліміт чи прибрати"
                            onPress={() => {
                                tapHaptic();
                                setCategoryId(category.id);
                            }}
                            onLongPress={() => {
                                warningHaptic();
                                setSheet({ open: true, category });
                            }}
                            style={[
                                styles.category,
                                {
                                    backgroundColor: selected ? theme.accentSoft : theme.background,
                                    borderColor: selected ? theme.accent : theme.border,
                                },
                            ]}>
                            <Badge value={category.emoji} size={16} plain />
                            <Text
                                style={[
                                    styles.categoryTitle,
                                    { color: selected ? theme.accent : theme.text },
                                ]}>
                                {category.title}
                            </Text>
                        </Pressable>
                    );
                })}
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Нова категорія"
                    onPress={() => {
                        tapHaptic();
                        setSheet({ open: true, category: null });
                    }}
                    style={({ pressed }) => [
                        styles.category,
                        styles.newCategory,
                        { borderColor: theme.accent, opacity: pressed ? 0.6 : 1 },
                    ]}>
                    <Icon name="add" size={16} weight="semibold" color={theme.accent} />
                    <Text style={[styles.categoryTitle, { color: theme.accent }]}>Своя</Text>
                </Pressable>
            </View>
            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Утримуй категорію, щоб змінити її, задати ліміт на місяць чи прибрати.
            </Text>

            <DayStepper value={day} onChange={setDay} title="Коли це було?" maxDay={today} />

            <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Примітка, наприклад «обід з колегами»"
                placeholderTextColor={theme.textSecondary}
                maxLength={80}
                style={[
                    settingsText.input,
                    { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
                ]}
            />

            <View style={styles.buttons}>
                <Button3D
                    flex
                    title="Зберегти"
                    variant="highlight"
                    disabled={!canSave}
                    loading={busy}
                    onPress={() => {
                        if (amount === null || entered === null) return;
                        onSave({
                            kind,
                            amount,
                            categoryId,
                            note,
                            day,
                            original: isBase ? null : { amount: entered, currency },
                        });
                    }}
                />
                <Button3D flex title="Скасувати" variant="secondary" disabled={busy} onPress={onCancel} />
            </View>

            <CategorySheet
                // Нове вікно щоразу: поля починаються з даних вибраної категорії.
                key={sheet.open ? `cat-${sheet.category?.id ?? 'new'}` : 'closed'}
                visible={sheet.open}
                kind={kind}
                category={sheet.open ? sheet.category : null}
                onSave={(draft) => void saveCategory(draft)}
                onArchive={(category) => void removeCategory(category)}
                onClose={() => setSheet({ open: false })}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 2,
        borderBottomWidth: 2 + Depth,
    },
    heading: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    amountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    amountSign: {
        fontFamily: Fonts.extrabold,
        fontSize: 28,
    },
    amountInput: {
        flex: 1,
        fontFamily: Fonts.extrabold,
        fontSize: 32,
        paddingVertical: Spacing.two,
    },
    currency: {
        fontFamily: Fonts.extrabold,
        fontSize: 24,
    },
    currencies: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    currencyChip: {
        minWidth: 44,
        alignItems: 'center',
        paddingHorizontal: Spacing.two,
        paddingVertical: Spacing.one + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    currencyChipText: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    categories: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    category: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
        paddingHorizontal: Spacing.two + 2,
        paddingVertical: Spacing.one + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    newCategory: {
        borderStyle: 'dashed',
    },
    categoryTitle: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
});