import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CategorySheet } from '@/components/money/category-sheet';
import { settingsText } from '@/components/settings/settings-section';
import { Button3D } from '@/components/ui/button-3d';
import { DayStepper } from '@/components/ui/day-stepper';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { type EntryKind, parseMoney } from '@/features/money/money-format';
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
    /** Сума в копійках. */
    amount: number;
    categoryId: number | null;
    note: string;
    day: string;
};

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
    const [categories, setCategories] = useState<MoneyCategory[]>([]);
    const [categoryId, setCategoryId] = useState<number | null>(null);
    const [amountText, setAmountText] = useState('');
    const [note, setNote] = useState('');
    const [day, setDay] = useState(today);
    const [sheet, setSheet] = useState<SheetState>({ open: false });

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

    const amount = parseMoney(amountText);
    const canSave = amount !== null && !busy;
    const isExpense = kind === 'expense';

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
                <Text style={[styles.currency, { color: theme.textSecondary }]}>₴</Text>
            </View>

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
                            <Text style={styles.categoryEmoji}>{category.emoji}</Text>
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
                    <Text style={[styles.categoryTitle, { color: theme.accent }]}>＋ Своя</Text>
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
                        if (amount === null) return;
                        onSave({ kind, amount, categoryId, note, day });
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
    categoryEmoji: {
        fontSize: 16,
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