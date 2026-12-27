import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { settingsText } from '@/components/settings/settings-section';
import { BadgePicker } from '@/components/ui/badge-picker';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Button3D } from '@/components/ui/button-3d';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { type BadgeKey, EXPENSE_BADGES, INCOME_BADGES, toBadge } from '@/features/badges/badges';
import { type EntryKind, baseCurrency, currencySign, parseMoney } from '@/features/money/money-format';
import { type CategoryDraft, MAX_CATEGORY_TITLE, type MoneyCategory } from '@/features/money/money-repo';
import { useTheme } from '@/hooks/use-theme';
import { warningHaptic } from '@/lib/haptics';

// Значки на вибір для витрат і доходів.
const PRESETS: Record<EntryKind, BadgeKey[]> = {
    expense: EXPENSE_BADGES,
    income: INCOME_BADGES,
};

type Props = {
    /** Вікно відкрите: нова категорія (category = null) або зміна наявної. */
    visible: boolean;
    kind: EntryKind;
    category: MoneyCategory | null;
    onSave: (draft: CategoryDraft) => void;
    /** Лише для наявної категорії: прибрати її зі списку. */
    onArchive: (category: MoneyCategory) => void;
    onClose: () => void;
};

/** Вікно своєї категорії: значок і назва; для наявної — ще й «Прибрати». */
export function CategorySheet({ visible, kind, category, onSave, onArchive, onClose }: Props) {
    const title = category ? 'Змінити категорію' : kind === 'expense' ? 'Нова категорія витрат' : 'Нова категорія доходів';
    return (
        <BottomSheet visible={visible} title={title} onClose={onClose}>
            <CategoryBody kind={kind} category={category} onSave={onSave} onArchive={onArchive} onClose={onClose} />
        </BottomSheet>
    );
}

function CategoryBody({ kind, category, onSave, onArchive, onClose }: Omit<Props, 'visible'>) {
    const theme = useTheme();
    const presets = PRESETS[kind];
    // Значок — ключ іконки; старий емодзі перекладаємо на найближчу іконку.
    const [emoji, setEmoji] = useState<string>(category ? toBadge(category.emoji) : presets[0]);
    const [name, setName] = useState(category?.title ?? '');
    // Ліміт на місяць як текст в основній валюті; порожньо — без ліміту.
    const [budgetText, setBudgetText] = useState(
        category?.monthlyBudget ? String(category.monthlyBudget / 100).replace('.', ',') : '',
    );
    // Прибрати — у два натискання, щоб не зробити цього випадково.
    const [confirmArchive, setConfirmArchive] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const save = () => {
        if (!name.trim()) {
            setError('Напиши назву категорії.');
            return;
        }
        const budget = budgetText.trim() ? parseMoney(budgetText) : null;
        if (budgetText.trim() && budget === null) {
            setError('Ліміт має бути числом більшим за нуль, наприклад 3000.');
            return;
        }
        onSave({ title: name.trim(), emoji, monthlyBudget: kind === 'expense' ? budget : null });
    };

    return (
        <>
            <BadgePicker options={presets} value={emoji} onChange={setEmoji} />

            <TextInput
                value={name}
                onChangeText={(text) => {
                    setName(text);
                    setError(null);
                }}
                placeholder={kind === 'expense' ? 'Назва, наприклад «Спортзал»' : 'Назва, наприклад «Стипендія»'}
                placeholderTextColor={theme.textSecondary}
                maxLength={MAX_CATEGORY_TITLE}
                returnKeyType="done"
                onSubmitEditing={save}
                style={[
                    settingsText.input,
                    { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                ]}
            />

            {kind === 'expense' ? (
                <View style={styles.budget}>
                    <Text style={[settingsText.label, { color: theme.text }]}>Ліміт на місяць</Text>
                    <View style={[styles.budgetRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                        <TextInput
                            accessibilityLabel="Ліміт на місяць"
                            value={budgetText}
                            onChangeText={(text) => {
                                setBudgetText(text);
                                setError(null);
                            }}
                            placeholder="Без ліміту"
                            placeholderTextColor={theme.textSecondary}
                            keyboardType="decimal-pad"
                            maxLength={12}
                            style={[styles.budgetInput, { color: theme.text }]}
                        />
                        <Text style={[styles.currency, { color: theme.textSecondary }]}>{currencySign(baseCurrency())}</Text>
                    </View>
                    <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                        Fill покаже у «Фінансах», скільки з ліміту вже витрачено цього місяця.
                    </Text>
                </View>
            ) : undefined}

            {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <SheetButtons onConfirm={save} onClose={onClose} />

            {category ? (
                <>
                    <Button3D
                        title={confirmArchive ? 'Точно прибрати? Натисни ще раз' : 'Прибрати категорію'}
                        variant={confirmArchive ? 'danger' : 'secondary'}
                        onPress={() => {
                            if (confirmArchive) {
                                onArchive(category);
                            } else {
                                warningHaptic();
                                setConfirmArchive(true);
                            }
                        }}
                    />
                    <Text style={[styles.note, { color: theme.textSecondary }]}>
                        Старі записи лишаться й показуватимуться з цією категорією, але для нових її не буде.
                    </Text>
                </>
            ) : undefined}
        </>
    );
}

const styles = StyleSheet.create({
    budget: {
        gap: Spacing.one,
    },
    budgetRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    budgetInput: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 17,
        paddingVertical: Spacing.two + 2,
    },
    currency: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    note: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
});