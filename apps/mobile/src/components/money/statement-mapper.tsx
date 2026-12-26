import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { OptionSheet, type SheetOption } from '@/components/ui/option-sheet';
import { Depth, Fonts, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import {
    type AmountMode,
    type ColumnRole,
    type LayoutDoubt,
    type StatementLayout,
    isLayoutReady,
} from '@/features/money/import/statement-columns';
import { type StatementRow, parseStatementRows } from '@/features/money/import/statement-rows';
import type { DateOrder } from '@/features/money/import/statement-values';
import { CURRENCIES, currencySign, formatMoney } from '@/features/money/money-format';
import { useTheme } from '@/hooks/use-theme';
import { formatDayShort } from '@/lib/day-key';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    fileName: string;
    table: string[][];
    layout: StatementLayout;
    /** Чого Fill не зміг визначити напевно. */
    doubts: LayoutDoubt[];
    busy: boolean;
    error: string | null;
    onChange: (layout: StatementLayout, doubts: LayoutDoubt[]) => void;
    onConfirm: () => void;
    onOtherFile: () => void;
};

const MODE_OPTIONS: SheetOption<AmountMode>[] = [
    { value: 'signed', label: 'Витрати з мінусом', hint: '−120,50 — витрата, 500 — надходження' },
    { value: 'inverted', label: 'Витрати без мінуса', hint: '120,50 — витрата, −500 — надходження' },
    { value: 'split', label: 'Окремі колонки', hint: 'Списання в одній колонці, надходження в іншій' },
    { value: 'typed', label: 'Є колонка з типом', hint: 'Наприклад, «Дебет» і «Кредит» або «Списання» й «Зарахування»' },
];

const DATE_OPTIONS: SheetOption<DateOrder>[] = [
    { value: 'dmy', label: 'Спершу день', hint: '05.12.2026 — 5 грудня' },
    { value: 'mdy', label: 'Спершу місяць', hint: '05/12/2026 — 12 травня' },
];

const DOUBT_TEXT: Record<LayoutDoubt, string> = {
    signs: 'У сумах немає мінусів, тому Fill вважає все витратами. Якщо у файлі є й надходження, зміни «Витрати й надходження».',
    date: 'Не вдалося знайти дату. Вибери колонку з датою операції.',
    amount: 'Не вдалося знайти суму. Вибери колонку із сумою операції.',
    description: 'Не вдалося знайти опис. Його можна не вказувати.',
};

type Field = { role: ColumnRole; label: string; required?: boolean };

const EXTRA_FIELDS: Field[] = [
    { role: 'time', label: 'Час, якщо він окремо' },
    { role: 'originalAmount', label: 'Сума в іншій валюті' },
    { role: 'originalCurrency', label: 'Валюта цієї суми' },
    { role: 'mcc', label: 'Код магазину (MCC)' },
    { role: 'status', label: 'Статус операції' },
];

function mainFields(mode: AmountMode): Field[] {
    const amounts: Field[] =
        mode === 'split'
            ? [
                { role: 'debit', label: 'Списання' },
                { role: 'credit', label: 'Надходження' },
            ]
            : [{ role: 'amount', label: 'Сума', required: true }];
    if (mode === 'typed') amounts.push({ role: 'type', label: 'Тип операції', required: true });
    return amounts;
}

// Скільки операцій показувати як приклад: і витрати, і надходження, щоб було видно знак.
const EXAMPLE_EXPENSES = 3;
const EXAMPLE_INCOMES = 2;

function pickExamples(rows: StatementRow[]): StatementRow[] {
    const expenses = rows.filter((row) => row.kind === 'expense').slice(0, EXAMPLE_EXPENSES);
    const incomes = rows.filter((row) => row.kind === 'income').slice(0, EXAMPLE_INCOMES);
    return [...expenses, ...incomes];
}

/** Суми за валютами: «1 250 ₴ + 12 €». */
function sumByCurrency(rows: StatementRow[]): string {
    const totals = new Map<string, number>();
    for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amount);
    return [...totals].map(([currency, amount]) => formatMoney(amount, currency)).join(' + ') || formatMoney(0);
}

function Example({ row }: { row: StatementRow }) {
    const theme = useTheme();
    const isIncome = row.kind === 'income';
    return (
        <View style={[styles.example, { borderTopColor: theme.border }]}>
            <View style={styles.exampleText}>
                <Text style={[styles.exampleTitle, { color: theme.text }]} numberOfLines={1}>
                    {row.description || 'Без опису'}
                </Text>
                <Text style={[styles.exampleMeta, { color: theme.textSecondary }]} numberOfLines={1}>
                    {formatDayShort(row.day)} {row.day.slice(0, 4)}
                    {row.bankCategory ? ` · ${row.bankCategory}` : ''}
                </Text>
            </View>
            <Text style={[styles.exampleAmount, { color: isIncome ? theme.success : theme.text }]}>
                {isIncome ? '+' : '−'}
                {formatMoney(row.amount, row.currency)}
            </Text>
        </View>
    );
}

function FieldRow({ label, value, missing, onPress }: { label: string; value: string; missing?: boolean; onPress: () => void }) {
    const theme = useTheme();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${value}. Змінити`}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={({ pressed }) => [
                styles.field,
                {
                    backgroundColor: pressed ? theme.accentSoft : theme.background,
                    borderColor: missing ? theme.danger : theme.border,
                },
            ]}>
            <View style={styles.fieldText}>
                <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>{label}</Text>
                <Text style={[styles.fieldValue, { color: missing ? theme.danger : theme.text }]} numberOfLines={1}>
                    {value}
                </Text>
            </View>
            <Icon name="chevronDown" size={14} color={theme.textSecondary} />
        </Pressable>
    );
}

type Editing = { type: 'column'; role: ColumnRole; label: string } | { type: 'mode' } | { type: 'dates' } | { type: 'currency' };

/** Показує, як Fill зрозумів виписку, на справжніх операціях із файлу і дає виправити колонки. */
export function StatementMapper({ fileName, table, layout, doubts, busy, error, onChange, onConfirm, onOtherFile }: Props) {
    const theme = useTheme();
    const [editing, setEditing] = useState<Editing | null>(null);
    const [showExtra, setShowExtra] = useState(false);
    const { columns, amountMode, dateOrder, headerIndex } = layout;

    const parsed = useMemo(() => parseStatementRows(table, layout), [table, layout]);
    // Назва кожної колонки й перше значення в ній: за прикладом колонку легше впізнати.
    const columnOptions = useMemo((): SheetOption<number>[] => {
        const body = table.slice(headerIndex + 1);
        const width = table.slice(0, 200).reduce((max, row) => Math.max(max, row.length), 0);
        return Array.from({ length: width }, (_, index) => {
            const name = headerIndex === -1 ? '' : (table[headerIndex][index] ?? '').replace(/\s+/g, ' ').trim();
            const sample = body.find((row) => (row[index] ?? '').trim() !== '')?.[index].replace(/\s+/g, ' ').trim();
            return { value: index, label: name || `Колонка ${index + 1}`, hint: sample ? `Наприклад: ${sample}` : 'Порожня' };
        });
    }, [table, headerIndex]);

    const expenses = parsed.rows.filter((row) => row.kind === 'expense');
    const incomes = parsed.rows.filter((row) => row.kind === 'income');
    const ready = isLayoutReady(layout);

    const setColumn = (role: ColumnRole, index: number | null) => {
        setEditing(null);
        const next = { ...columns };
        // Одна колонка не може означати дві речі: попереднє призначення знімаємо.
        for (const key of Object.keys(next) as ColumnRole[]) {
            if (index !== null && next[key] === index) next[key] = null;
        }
        next[role] = index;
        const solved: LayoutDoubt[] =
            role === 'date' || role === 'description' ? [role] : role === 'amount' || role === 'debit' ? ['amount'] : [];
        onChange({ ...layout, columns: next }, doubts.filter((doubt) => !solved.includes(doubt)));
    };

    const columnField = ({ role, label, required }: Field) => {
        const index = columns[role];
        const option = index === null ? undefined : columnOptions[index];
        // Для окремих колонок вистачає однієї з двох.
        const missing = index === null && (required || ((role === 'debit' || role === 'credit') && !ready && columns.date !== null));
        return (
            <FieldRow
                key={role}
                label={label}
                value={option?.label ?? (missing ? 'Вибери колонку' : 'Немає')}
                missing={missing}
                onPress={() => setEditing({ type: 'column', role, label })}
            />
        );
    };

    const editingRole = editing?.type === 'column' ? editing.role : null;
    // Дату, суму й тип можна лише замінити, а решту — і прибрати.
    const canClear = editingRole !== null && !['date', 'amount', 'type'].includes(editingRole);

    return (
        <View style={styles.screen}>
            <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
                <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <Text style={[styles.heading, { color: theme.text }]}>Перевір, чи все правильно</Text>
                    <Text style={[styles.text, { color: theme.textSecondary }]} numberOfLines={1}>
                        {fileName}
                    </Text>
                    {doubts.map((doubt) => (
                        <View key={doubt} style={[styles.doubt, { backgroundColor: theme.accentSoft }]}>
                            <Icon name="warning" size={18} color={theme.highlight} />
                            <Text style={[styles.doubtText, { color: theme.text }]}>{DOUBT_TEXT[doubt]}</Text>
                        </View>
                    ))}
                    {parsed.rows.length > 0 ? (
                        <>
                            <Text style={[styles.text, { color: theme.text }]}>
                                Витрат: {expenses.length}, на {sumByCurrency(expenses)}.{'\n'}
                                Надходжень: {incomes.length}, на {sumByCurrency(incomes)}.
                            </Text>
                            <View>
                                {pickExamples(parsed.rows).map((row) => (
                                    <Example key={row.fingerprint} row={row} />
                                ))}
                            </View>
                        </>
                    ) : (
                        <Text style={[styles.text, { color: theme.textSecondary }]}>
                            {ready
                                ? 'З такими колонками Fill не бачить жодної операції. Перевір дату й суму.'
                                : 'Вибери колонки нижче, і тут з’являться операції з файлу.'}
                        </Text>
                    )}
                    {parsed.skipped > 0 ? (
                        <Text style={[styles.text, { color: theme.danger }]}>
                            Не вдалося прочитати рядків: {parsed.skipped}.
                        </Text>
                    ) : undefined}
                </View>

                <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <Text style={[styles.heading, { color: theme.text }]}>Колонки у файлі</Text>
                    {columnField({ role: 'date', label: 'Дата', required: true })}
                    {dateOrder === 'ymd' ? undefined : (
                        <FieldRow
                            label="Запис дати"
                            value={DATE_OPTIONS.find((option) => option.value === dateOrder)?.label ?? ''}
                            onPress={() => setEditing({ type: 'dates' })}
                        />
                    )}
                    {columnField({ role: 'description', label: 'Опис' })}
                    <FieldRow
                        label="Витрати й надходження"
                        value={MODE_OPTIONS.find((option) => option.value === amountMode)?.label ?? ''}
                        onPress={() => setEditing({ type: 'mode' })}
                    />
                    {mainFields(amountMode).map(columnField)}
                    {columnField({ role: 'currency', label: 'Колонка валюти' })}
                    {columns.currency === null ? (
                        <FieldRow
                            label="Валюта картки"
                            value={`${layout.currency} ${currencySign(layout.currency)}`}
                            onPress={() => setEditing({ type: 'currency' })}
                        />
                    ) : undefined}
                    {columnField({ role: 'category', label: 'Категорія від банку' })}
                    {showExtra ? (
                        EXTRA_FIELDS.map(columnField)
                    ) : (
                        <Button3D title="Інші колонки" variant="secondary" onPress={() => setShowExtra(true)} />
                    )}
                </View>
            </ScrollView>

            <View style={[styles.footer, { borderTopColor: theme.border, backgroundColor: theme.background }]}>
                {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}
                <Text style={[styles.footerNote, { color: theme.textSecondary }]}>
                    {headerIndex === -1
                        ? 'У файлі немає назв колонок, тому наступного разу Fill спитає знову.'
                        : 'Наступна виписка з такими самими колонками відкриється одразу.'}
                </Text>
                <View style={styles.buttons}>
                    <Button3D
                        flex
                        title="Усе правильно"
                        variant="highlight"
                        disabled={parsed.rows.length === 0 || busy}
                        loading={busy}
                        onPress={onConfirm}
                    />
                    <Button3D flex title="Інший файл" variant="secondary" disabled={busy} onPress={onOtherFile} />
                </View>
            </View>

            <OptionSheet<number | null>
                visible={editing?.type === 'column'}
                title={editing?.type === 'column' ? editing.label : ''}
                options={canClear ? [{ value: null, label: 'Немає такої колонки' }, ...columnOptions] : columnOptions}
                value={editingRole === null ? null : columns[editingRole]}
                onPick={(index) => {
                    if (editingRole) setColumn(editingRole, index);
                }}
                onClose={() => setEditing(null)}
            />
            <OptionSheet
                visible={editing?.type === 'mode'}
                title="Витрати й надходження"
                options={MODE_OPTIONS}
                value={amountMode}
                onPick={(mode) => {
                    setEditing(null);
                    onChange({ ...layout, amountMode: mode }, doubts.filter((doubt) => doubt !== 'signs'));
                }}
                onClose={() => setEditing(null)}
            />
            <OptionSheet
                visible={editing?.type === 'dates'}
                title="Запис дати"
                options={DATE_OPTIONS}
                value={dateOrder}
                onPick={(order) => {
                    setEditing(null);
                    onChange({ ...layout, dateOrder: order }, doubts);
                }}
                onClose={() => setEditing(null)}
            />
            <OptionSheet<string>
                visible={editing?.type === 'currency'}
                title="Валюта картки"
                options={CURRENCIES.map((currency) => ({ value: currency, label: `${currency} ${currencySign(currency)}` }))}
                value={layout.currency}
                onPick={(currency) => {
                    setEditing(null);
                    onChange({ ...layout, currency }, doubts);
                }}
                onClose={() => setEditing(null)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    content: {
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        padding: Spacing.three,
        gap: Spacing.three,
    },
    card: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    heading: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    text: {
        fontFamily: Fonts.regular,
        fontSize: 14,
        lineHeight: 20,
    },
    doubt: {
        flexDirection: 'row',
        gap: Spacing.two,
        padding: Spacing.two + 2,
        borderRadius: Radius.md,
    },
    doubtText: {
        flex: 1,
        fontFamily: Fonts.semibold,
        fontSize: 13,
        lineHeight: 18,
    },
    example: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        paddingVertical: Spacing.two,
        borderTopWidth: 1,
    },
    exampleText: {
        flex: 1,
        gap: 1,
    },
    exampleTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    exampleMeta: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    exampleAmount: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    field: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingVertical: Spacing.two,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    fieldText: {
        flex: 1,
        gap: 1,
    },
    fieldLabel: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
    },
    fieldValue: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    footer: {
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        gap: Spacing.two,
        padding: Spacing.three,
        paddingBottom: Spacing.four,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    footerNote: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
});