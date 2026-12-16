import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { type ImportDraft, addImportedEntries, findImportedKeys } from '@/features/money/import/import-repo';
import { type ImportedRow, parseMonobankCsv } from '@/features/money/import/monobank';
import { pickStatementFile } from '@/features/money/import/pick-file';
import { type EntryKind, formatMoney } from '@/features/money/money-format';
import { listCategories } from '@/features/money/money-repo';
import { useTheme } from '@/hooks/use-theme';
import { formatDayShort } from '@/lib/day-key';
import { successHaptic, tapHaptic } from '@/lib/haptics';

// На iOS 26 шапка за замовчуванням прозора і налазить на вміст, тому робимо її звичайною.
const SCREEN_OPTIONS = {
    headerShown: true,
    title: 'Імпорт виписки',
    headerTransparent: false,
    headerBackTitle: 'Назад',
} as const;

/** Операція в перегляді: чи вона вже є в базі і чи вибрана для імпорту. */
type PreviewRow = ImportedRow & { duplicate: boolean; selected: boolean };

type Phase =
    | { type: 'idle' }
    | { type: 'preview'; fileName: string; rows: PreviewRow[]; skipped: number }
    | { type: 'done'; added: number };

/** Категорія «Інше» для витрат чи доходів: поки що всі операції з виписки йдуть туди. */
async function fallbackCategoryId(kind: EntryKind): Promise<number | null> {
    const categories = await listCategories(kind);
    const other = categories.find((category) => category.emoji === 'box') ?? categories[categories.length - 1];
    return other?.id ?? null;
}

function Checkbox({ checked, disabled }: { checked: boolean; disabled: boolean }) {
    const theme = useTheme();
    return (
        <View
            style={[
                styles.checkbox,
                {
                    borderColor: checked ? theme.accent : theme.border,
                    backgroundColor: checked ? theme.accent : 'transparent',
                    opacity: disabled ? 0.4 : 1,
                },
            ]}>
            {checked ? <Icon name="check" size={14} color="#FFFFFF" weight="bold" /> : undefined}
        </View>
    );
}

function RowItem({ row, onToggle }: { row: PreviewRow; onToggle: () => void }) {
    const theme = useTheme();
    const isIncome = row.kind === 'income';
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: row.selected, disabled: row.duplicate }}
            disabled={row.duplicate}
            onPress={() => {
                tapHaptic();
                onToggle();
            }}
            style={({ pressed }) => [
                styles.row,
                {
                    backgroundColor: pressed ? theme.accentSoft : theme.surface,
                    borderColor: theme.border,
                    opacity: row.duplicate ? 0.55 : 1,
                },
            ]}>
            <Checkbox checked={row.selected} disabled={row.duplicate} />
            <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
                    {row.description || 'Без опису'}
                </Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]} numberOfLines={1}>
                    {formatDayShort(row.day)}
                    {row.duplicate ? ' · уже є в «Грошах»' : ''}
                </Text>
            </View>
            <View style={styles.rowAmounts}>
                <Text style={[styles.rowAmount, { color: isIncome ? theme.success : theme.text }]}>
                    {isIncome ? '+' : '−'}
                    {row.original ? formatMoney(row.original.amount, row.original.currency) : formatMoney(row.amount)}
                </Text>
                {row.original ? (
                    <Text style={[styles.rowConverted, { color: theme.textSecondary }]}>≈ {formatMoney(row.amount)}</Text>
                ) : undefined}
            </View>
        </Pressable>
    );
}

export default function MoneyImportScreen() {
    const theme = useTheme();
    const [phase, setPhase] = useState<Phase>({ type: 'idle' });
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const chooseFile = async () => {
        setError(null);
        setIsBusy(true);
        try {
            const file = await pickStatementFile();
            if (!file) return;
            const parsed = parseMonobankCsv(file.text);
            if (!parsed.ok) {
                setError(parsed.error);
                return;
            }
            if (parsed.rows.length === 0) {
                setError('У цьому файлі немає операцій. Вибери період, коли були витрати чи надходження.');
                return;
            }
            const existing = await findImportedKeys(parsed.rows.map((row) => row.fingerprint));
            const rows = parsed.rows.map((row) => {
                const duplicate = existing.has(row.fingerprint);
                return { ...row, duplicate, selected: !duplicate };
            });
            setPhase({ type: 'preview', fileName: file.name, rows, skipped: parsed.skipped });
        } catch {
            setError('Не вдалося прочитати файл.');
        } finally {
            setIsBusy(false);
        }
    };

    const toggle = (fingerprint: string) => {
        if (phase.type !== 'preview') return;
        setPhase({
            ...phase,
            rows: phase.rows.map((row) => (row.fingerprint === fingerprint ? { ...row, selected: !row.selected } : row)),
        });
    };

    const importSelected = async () => {
        if (phase.type !== 'preview') return;
        setError(null);
        setIsBusy(true);
        try {
            const [expenseId, incomeId] = await Promise.all([
                fallbackCategoryId('expense'),
                fallbackCategoryId('income'),
            ]);
            const drafts: ImportDraft[] = phase.rows
                .filter((row) => row.selected && !row.duplicate)
                .map(({ duplicate: _duplicate, selected: _selected, ...row }) => ({
                    ...row,
                    categoryId: row.kind === 'expense' ? expenseId : incomeId,
                }));
            const added = await addImportedEntries(drafts);
            successHaptic();
            setPhase({ type: 'done', added });
        } catch {
            setError('Не вдалося додати записи.');
        } finally {
            setIsBusy(false);
        }
    };

    const errorText = error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined;

    if (phase.type === 'preview') {
        const fresh = phase.rows.filter((row) => !row.duplicate);
        const selected = fresh.filter((row) => row.selected);
        const duplicates = phase.rows.length - fresh.length;
        const expense = selected.filter((row) => row.kind === 'expense').reduce((sum, row) => sum + row.amount, 0);
        const income = selected.filter((row) => row.kind === 'income').reduce((sum, row) => sum + row.amount, 0);
        const allSelected = fresh.length > 0 && selected.length === fresh.length;

        return (
            <View style={[styles.screen, { backgroundColor: theme.background }]}>
                <Stack.Screen options={SCREEN_OPTIONS} />
                <FlatList
                    style={styles.list}
                    contentContainerStyle={styles.content}
                    data={phase.rows}
                    keyExtractor={(row) => row.fingerprint}
                    ListHeaderComponent={
                        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                            <Text style={[styles.fileName, { color: theme.text }]} numberOfLines={1}>
                                {phase.fileName}
                            </Text>
                            <Text style={[styles.text, { color: theme.textSecondary }]}>
                                Операцій у файлі: {phase.rows.length}. Нових: {fresh.length}
                                {duplicates > 0 ? `, уже імпортовано раніше: ${duplicates}` : ''}
                                {phase.skipped > 0 ? `. Не вдалося прочитати рядків: ${phase.skipped}` : ''}.
                            </Text>
                            <Text style={[styles.text, { color: theme.textSecondary }]}>
                                Поки що всі записи потраплять у категорію «Інше». Зніми позначку з операцій, які не
                                треба додавати.
                            </Text>
                            <View style={styles.totals}>
                                <Text style={[styles.total, { color: theme.text }]}>−{formatMoney(expense)}</Text>
                                <Text style={[styles.total, { color: theme.success }]}>+{formatMoney(income)}</Text>
                            </View>
                            {fresh.length > 0 ? (
                                <Button3D
                                    title={allSelected ? 'Зняти всі позначки' : 'Позначити всі'}
                                    variant="secondary"
                                    onPress={() =>
                                        setPhase({
                                            ...phase,
                                            rows: phase.rows.map((row) =>
                                                row.duplicate ? row : { ...row, selected: !allSelected },
                                            ),
                                        })
                                    }
                                />
                            ) : undefined}
                        </View>
                    }
                    renderItem={({ item }) => <RowItem row={item} onToggle={() => toggle(item.fingerprint)} />}
                />
                <View style={[styles.footer, { borderTopColor: theme.border, backgroundColor: theme.background }]}>
                    {errorText}
                    <View style={styles.buttons}>
                        <Button3D
                            flex
                            title={selected.length > 0 ? `Додати ${selected.length}` : 'Нічого не вибрано'}
                            variant="highlight"
                            disabled={selected.length === 0 || isBusy}
                            loading={isBusy}
                            onPress={() => void importSelected()}
                        />
                        <Button3D
                            flex
                            title="Інший файл"
                            variant="secondary"
                            disabled={isBusy}
                            onPress={() => void chooseFile()}
                        />
                    </View>
                </View>
            </View>
        );
    }

    return (
        <View style={[styles.screen, { backgroundColor: theme.background }]}>
            <Stack.Screen options={SCREEN_OPTIONS} />
            <View style={styles.content}>
                {phase.type === 'done' ? (
                    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                        <Text style={[styles.heading, { color: theme.text }]}>
                            {phase.added > 0 ? `Додано записів: ${phase.added}` : 'Нових записів немає'}
                        </Text>
                        <Text style={[styles.text, { color: theme.textSecondary }]}>
                            {phase.added > 0
                                ? 'Вони вже на вкладці «Гроші», у категорії «Інше». Категорію запису можна побачити в списку за днями.'
                                : 'Усі операції з цього файлу вже були в «Грошах».'}
                        </Text>
                        <Button3D title="До «Грошей»" variant="primary" onPress={() => router.back()} />
                        <Button3D title="Ще один файл" variant="secondary" onPress={() => void chooseFile()} />
                    </View>
                ) : (
                    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                        <Text style={[styles.heading, { color: theme.text }]}>Виписка monobank у CSV</Text>
                        <Text style={[styles.text, { color: theme.textSecondary }]}>
                            У застосунку monobank відкрий картку, натисни «Виписка», вибери період і формат CSV. Збережи
                            файл, а потім вибери його тут.
                        </Text>
                        <Text style={[styles.text, { color: theme.textSecondary }]}>
                            Перед додаванням Fill покаже всі операції. Те, що вже імпортовано раніше, не додасться вдруге.
                        </Text>
                        <View style={styles.privacy}>
                            <Icon name="lock" size={16} color={theme.textSecondary} />
                            <Text style={[styles.privacyText, { color: theme.textSecondary }]}>
                                Файл читається лише на цьому пристрої й нікуди не відправляється.
                            </Text>
                        </View>
                        <Button3D
                            title="Вибрати файл"
                            icon="folder"
                            variant="highlight"
                            loading={isBusy}
                            disabled={isBusy}
                            onPress={() => void chooseFile()}
                        />
                    </View>
                )}
                {errorText}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    list: {
        flex: 1,
    },
    content: {
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        padding: Spacing.three,
        gap: Spacing.two,
    },
    card: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
        marginBottom: Spacing.two,
    },
    heading: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    fileName: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    text: {
        fontFamily: Fonts.regular,
        fontSize: 14,
        lineHeight: 20,
    },
    privacy: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    privacyText: {
        flex: 1,
        fontFamily: Fonts.semibold,
        fontSize: 13,
        lineHeight: 18,
    },
    totals: {
        flexDirection: 'row',
        gap: Spacing.three,
    },
    total: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        padding: Spacing.two + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    checkbox: {
        width: 22,
        height: 22,
        borderRadius: 6,
        borderWidth: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    rowText: {
        flex: 1,
        gap: 1,
    },
    rowTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    rowMeta: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    rowAmounts: {
        alignItems: 'flex-end',
    },
    rowAmount: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    rowConverted: {
        fontFamily: Fonts.semibold,
        fontSize: 12,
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
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
});