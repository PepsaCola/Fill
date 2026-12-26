import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { settingsText } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { baseCurrency, currencySign, parseMoney } from '@/features/money/money-format';
import type { MoneyCategory } from '@/features/money/money-repo';
import { useTheme } from '@/hooks/use-theme';

/** Нові ліміти: номер категорії → ліміт у копійках або null (без ліміту). */
export type BudgetChanges = Map<number, number | null>;

type Props = {
    visible: boolean;
    /** Категорії витрат. */
    categories: MoneyCategory[];
    onSave: (changes: BudgetChanges) => void;
    onClose: () => void;
};

/** Вікно бюджетів: ліміт на місяць для кожної категорії витрат в одному місці. */
export function BudgetSheet({ visible, categories, onSave, onClose }: Props) {
    return (
        <BottomSheet visible={visible} title="Ліміти на місяць" onClose={onClose}>
            <BudgetBody categories={categories} onSave={onSave} onClose={onClose} />
        </BottomSheet>
    );
}

/** Копійки як текст для поля: 300000 → «3000», 12550 → «125,5». */
function budgetText(value: number | null): string {
    return value ? String(value / 100).replace('.', ',') : '';
}

function BudgetBody({ categories, onSave, onClose }: Omit<Props, 'visible'>) {
    const theme = useTheme();
    const { height } = useWindowDimensions();
    const [texts, setTexts] = useState<Record<number, string>>(() =>
        Object.fromEntries(categories.map((c) => [c.id, budgetText(c.monthlyBudget)])),
    );
    const [error, setError] = useState<string | null>(null);

    const save = () => {
        const changes: BudgetChanges = new Map();
        for (const category of categories) {
            const text = (texts[category.id] ?? '').trim();
            const value = text ? parseMoney(text) : null;
            if (text && value === null) {
                setError(`Ліміт для «${category.title}» має бути числом більшим за нуль.`);
                return;
            }
            if (value !== category.monthlyBudget) changes.set(category.id, value);
        }
        onSave(changes);
    };

    return (
        <>
            <Text style={[settingsText.hint, styles.intro, { color: theme.textSecondary }]}>
                Скільки готовий витрачати на місяць. Порожнє поле — без ліміту.
            </Text>

            {/* Категорій може бути багато, тож список гортається, а кнопки лишаються видно. */}
            <ScrollView
                style={{ maxHeight: height * 0.45 }}
                contentContainerStyle={styles.list}
                keyboardShouldPersistTaps="handled">
                {categories.map((category) => (
                    <View key={category.id} style={styles.row}>
                        <Badge value={category.emoji} size={28} />
                        <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
                            {category.title}
                        </Text>
                        <View style={[styles.field, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <TextInput
                                accessibilityLabel={`Ліміт для ${category.title}`}
                                value={texts[category.id] ?? ''}
                                onChangeText={(text) => {
                                    setTexts((prev) => ({ ...prev, [category.id]: text }));
                                    setError(null);
                                }}
                                placeholder="—"
                                placeholderTextColor={theme.textSecondary}
                                keyboardType="decimal-pad"
                                maxLength={12}
                                style={[styles.input, { color: theme.text }]}
                            />
                            <Text style={[styles.currency, { color: theme.textSecondary }]}>{currencySign(baseCurrency())}</Text>
                        </View>
                    </View>
                ))}
            </ScrollView>

            {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <SheetButtons onConfirm={save} onClose={onClose} />
        </>
    );
}

const styles = StyleSheet.create({
    intro: {
        textAlign: 'center',
        marginTop: -Spacing.two,
    },
    list: {
        gap: Spacing.two,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    title: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    field: {
        width: 130,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
        paddingHorizontal: Spacing.two + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    input: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 16,
        textAlign: 'right',
        paddingVertical: Spacing.two,
    },
    currency: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
});