import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { CategoryPickSheet } from '@/components/money/category-pick-sheet';
import { StatementMapper } from '@/components/money/statement-mapper';
import { Badge } from '@/components/ui/badge';
import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import {
    type CategorizeContext,
    type GuessSource,
    guessCategory,
    isTransfer,
} from '@/features/money/import/categorize';
import {
    type ImportDraft,
    addImportedEntries,
    findImportedKeys,
    listRules,
    normalizeDescription,
    saveRule,
} from '@/features/money/import/import-repo';
import { type ImportedRow, parseMonobankCsv, parseMonobankTable } from '@/features/money/import/monobank';
import { pickStatementFile } from '@/features/money/import/pick-file';
import { readTable } from '@/features/money/import/read-table';
import { type LayoutDoubt, type StatementLayout, guessLayout } from '@/features/money/import/statement-columns';
import { toImportedRows } from '@/features/money/import/statement-currency';
import { findStatementFormat, saveStatementFormat } from '@/features/money/import/statement-format';
import { parseStatementRows } from '@/features/money/import/statement-rows';
import { type EntryKind, formatMoney } from '@/features/money/money-format';
import { type MoneyCategory, ensureBuiltIn, listCategories } from '@/features/money/money-repo';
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

/** Операція в перегляді: чи вона вже є в базі, чи вибрана і в яку категорію піде. */
type PreviewRow = ImportedRow & {
    duplicate: boolean;
    selected: boolean;
    categoryId: number | null;
    source: GuessSource;
    /** Категорію змінив користувач: після імпорту Fill запам'ятає це як правило. */
    manual: boolean;
};

/** Таблиця з файлу і те, як Fill її прочитав. */
type Source = { fileName: string; table: string[][]; layout: StatementLayout };

/** Операції, які не потрапили в перегляд, і чому. */
type Omitted = {
    skipped: number;
    declined: number;
    unconverted: number;
};

type Phase =
    | { type: 'idle' }
    /** Незнайомий формат: просимо перевірити, що означають колонки. */
    | ({ type: 'columns'; doubts: LayoutDoubt[] } & Source)
    | ({
          type: 'preview';
          fileName: string;
          rows: PreviewRow[];
          categories: Record<EntryKind, MoneyCategory[]>;
          /** Звідки взято операції; null — виписка monobank, у ній колонки відомі. */
          source: Source | null;
      } & Omitted)
    | { type: 'done'; added: number; learned: number };

const NO_ROWS = 'У цьому файлі немає операцій. Вибери період, коли були витрати чи надходження.';
const NO_RATE =
    'Не вдалося перевести операції в основну валюту. Перевір інтернет або валюту: Fill знає гривню, долар, євро, злотий і фунт.';

/**
 * Готує все, щоб вгадати категорії: правила, категорії і, якщо у виписці є перекази,
 * категорію «Перекази» потрібного виду (створює її, якщо ще немає).
 */
async function loadContext(rows: ImportedRow[]): Promise<CategorizeContext> {
    const needsTransfer = (kind: EntryKind) => rows.some((row) => row.kind === kind && isTransfer(row));
    const transferId = async (kind: EntryKind) => {
        if (!needsTransfer(kind)) return null;
        return (await ensureBuiltIn(kind, 'transfers', 'handshake')).id;
    };
    const [expenseTransfer, incomeTransfer] = await Promise.all([transferId('expense'), transferId('income')]);
    const [rules, expense, income] = await Promise.all([listRules(), listCategories('expense'), listCategories('income')]);
    return {
        rules,
        categories: { expense, income },
        transfers: { expense: expenseTransfer, income: incomeTransfer },
    };
}

/** Підпис для способу, яким вгадано категорію. */
const SOURCE_HINT: Record<GuessSource, string> = {
    rule: 'за твоїм правилом',
    transfer: 'переказ',
    mcc: 'за типом магазину',
    fallback: '',
};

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

function RowItem({
                     row,
                     category,
                     onToggle,
                     onChangeCategory,
                 }: {
    row: PreviewRow;
    category: MoneyCategory | undefined;
    onToggle: () => void;
    onChangeCategory: () => void;
}) {
    const theme = useTheme();
    const isIncome = row.kind === 'income';
    const hint = row.manual ? 'змінено' : SOURCE_HINT[row.source];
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
                    {row.duplicate ? ' · уже є у «Фінансах»' : hint ? ` · ${hint}` : ''}
                </Text>
                {row.duplicate ? undefined : (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Категорія: ${category?.title ?? 'без категорії'}. Змінити`}
                        hitSlop={6}
                        onPress={() => {
                            tapHaptic();
                            onChangeCategory();
                        }}
                        style={({ pressed }) => [
                            styles.categoryChip,
                            { borderColor: theme.border, backgroundColor: pressed ? theme.accentSoft : theme.background },
                        ]}>
                        {category ? <Badge value={category.emoji} size={18} plain /> : undefined}
                        <Text style={[styles.categoryText, { color: theme.text }]} numberOfLines={1}>
                            {category?.title ?? 'Без категорії'}
                        </Text>
                        <Icon name="chevronDown" size={12} color={theme.textSecondary} />
                    </Pressable>
                )}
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
    // Операція, для якої відкрито вибір категорії.
    const [editing, setEditing] = useState<string | null>(null);

    /** Відкриває перегляд операцій: позначає вже імпортовані й підбирає категорії. */
    const openPreview = async (fileName: string, imported: ImportedRow[], omitted: Omitted, source: Source | null) => {
        const [existing, context] = await Promise.all([
            findImportedKeys(imported.map((row) => row.fingerprint)),
            loadContext(imported),
        ]);
        const rows = imported.map((row): PreviewRow => {
            const duplicate = existing.has(row.fingerprint);
            const guess = guessCategory(row, context);
            return { ...row, duplicate, selected: !duplicate, ...guess, manual: false };
        });
        setPhase({ type: 'preview', fileName, rows, ...omitted, categories: context.categories, source });
    };

    /** Читає операції за розкладкою колонок і відкриває перегляд. Повертає текст помилки або null. */
    const openStatement = async (source: Source): Promise<string | null> => {
        const parsed = parseStatementRows(source.table, source.layout);
        if (parsed.rows.length === 0) return NO_ROWS;
        const { rows, unconverted } = await toImportedRows(parsed.rows);
        if (rows.length === 0) return NO_RATE;
        await openPreview(source.fileName, rows, { skipped: parsed.skipped, declined: parsed.declined, unconverted }, source);
        return null;
    };

    const chooseFile = async () => {
        setError(null);
        setIsBusy(true);
        try {
            const file = await pickStatementFile();
            if (!file) return;
            const read = readTable(file.bytes);
            if (!read.ok) {
                setError(read.error);
                return;
            }

            const monoTable = parseMonobankTable(read.rows);
            if (monoTable.ok) {
                // CSV monobank читаємо так само, як раніше: інакше старі записи не впізналися б як дублі.
                const monoCsv = parseMonobankCsv(file.text);
                const mono = monoCsv.ok ? monoCsv : monoTable;
                if (mono.rows.length === 0) {
                    setError(NO_ROWS);
                    return;
                }
                // У виписці monobank суми картки завжди в гривнях.
                const { rows, unconverted } = await toImportedRows(mono.rows.map((row) => ({ ...row, currency: 'UAH' })));
                if (rows.length === 0) setError(NO_RATE);
                else await openPreview(file.name, rows, { skipped: mono.skipped, declined: 0, unconverted }, null);
                return;
            }

            const saved = await findStatementFormat(read.rows);
            if (saved) {
                const source: Source = { fileName: file.name, table: read.rows, layout: saved };
                const problem = await openStatement(source);
                if (problem) {
                    // Збережені колонки не підійшли: даємо їх виправити.
                    setPhase({ type: 'columns', doubts: [], ...source });
                    setError(problem);
                }
                return;
            }
            const { layout, doubts } = guessLayout(read.rows);
            setPhase({ type: 'columns', fileName: file.name, table: read.rows, layout, doubts });
        } catch {
            setError('Не вдалося прочитати файл.');
        } finally {
            setIsBusy(false);
        }
    };

    /** Користувач підтвердив колонки: запам'ятовуємо їх для наступних виписок і показуємо операції. */
    const confirmColumns = async () => {
        if (phase.type !== 'columns') return;
        const { fileName, table, layout } = phase;
        setError(null);
        setIsBusy(true);
        try {
            const problem = await openStatement({ fileName, table, layout });
            if (problem) setError(problem);
            // Не вдалося зберегти — не біда: наступного разу Fill просто спитає ще раз.
            else await saveStatementFormat(table, layout).catch(() => {});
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

    /**
     * Змінює категорію операції. Іншим операціям з тим самим описом, які користувач ще не чіпав,
     * ставимо ту саму категорію: так одне виправлення одразу стосується всіх покупок у цьому магазині.
     */
    const changeCategory = (fingerprint: string, category: MoneyCategory) => {
        setEditing(null);
        if (phase.type !== 'preview') return;
        const target = phase.rows.find((row) => row.fingerprint === fingerprint);
        if (!target) return;
        const pattern = normalizeDescription(target.description);
        setPhase({
            ...phase,
            rows: phase.rows.map((row) => {
                if (row.fingerprint === fingerprint) return { ...row, categoryId: category.id, manual: true };
                const same = !row.manual && row.kind === target.kind && pattern !== '' && normalizeDescription(row.description) === pattern;
                return same ? { ...row, categoryId: category.id, source: 'rule' } : row;
            }),
        });
    };

    const importSelected = async () => {
        if (phase.type !== 'preview') return;
        setError(null);
        setIsBusy(true);
        try {
            const chosen = phase.rows.filter((row) => row.selected && !row.duplicate);
            const drafts: ImportDraft[] = chosen.map(
                ({ duplicate: _duplicate, selected: _selected, source: _source, manual: _manual, ...row }) => row,
            );
            const added = await addImportedEntries(drafts);
            // Запам'ятовуємо виправлення: наступного разу такий опис одразу піде в цю категорію.
            const learned = new Map<string, PreviewRow>();
            for (const row of phase.rows) {
                if (row.manual && row.categoryId !== null) learned.set(`${row.kind}|${normalizeDescription(row.description)}`, row);
            }
            for (const row of learned.values()) {
                if (row.categoryId !== null) await saveRule(row.kind, row.description, row.categoryId);
            }
            successHaptic();
            setPhase({ type: 'done', added, learned: learned.size });
        } catch {
            setError('Не вдалося додати записи.');
        } finally {
            setIsBusy(false);
        }
    };

    const errorText = error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined;

    if (phase.type === 'columns') {
        return (
            <View style={[styles.screen, { backgroundColor: theme.background }]}>
                <Stack.Screen options={SCREEN_OPTIONS} />
                <StatementMapper
                    fileName={phase.fileName}
                    table={phase.table}
                    layout={phase.layout}
                    doubts={phase.doubts}
                    busy={isBusy}
                    error={error}
                    onChange={(layout, doubts) => {
                        setError(null);
                        setPhase({ ...phase, layout, doubts });
                    }}
                    onConfirm={() => void confirmColumns()}
                    onOtherFile={() => void chooseFile()}
                />
            </View>
        );
    }

    if (phase.type === 'preview') {
        const { source } = phase;
        const fresh = phase.rows.filter((row) => !row.duplicate);
        const selected = fresh.filter((row) => row.selected);
        const duplicates = phase.rows.length - fresh.length;
        const expense = selected.filter((row) => row.kind === 'expense').reduce((sum, row) => sum + row.amount, 0);
        const income = selected.filter((row) => row.kind === 'income').reduce((sum, row) => sum + row.amount, 0);
        const allSelected = fresh.length > 0 && selected.length === fresh.length;
        const editingRow = editing ? phase.rows.find((row) => row.fingerprint === editing) : undefined;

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
                                {phase.skipped > 0 ? `. Не вдалося прочитати рядків: ${phase.skipped}` : ''}
                                {phase.declined > 0 ? `. Відхилених банком, їх пропущено: ${phase.declined}` : ''}.
                            </Text>
                            {phase.unconverted > 0 ? (
                                <Text style={[styles.text, { color: theme.danger }]}>
                                    Не вдалося перевести в основну валюту, тож їх тут немає: {phase.unconverted}. Перевір
                                    інтернет або валюту операцій і вибери файл ще раз.
                                </Text>
                            ) : undefined}
                            <Text style={[styles.text, { color: theme.textSecondary }]}>
                                Fill підібрав категорії за типом магазину й твоїми минулими виправленнями. Торкнися
                                категорії, щоб змінити її: Fill запам'ятає це для наступних виписок. Зніми позначку з
                                операцій, які не треба додавати.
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
                            {source ? (
                                <Button3D
                                    title="Змінити колонки"
                                    variant="secondary"
                                    disabled={isBusy}
                                    onPress={() => {
                                        setError(null);
                                        setPhase({ type: 'columns', doubts: [], ...source });
                                    }}
                                />
                            ) : undefined}
                        </View>
                    }
                    renderItem={({ item }) => (
                        <RowItem
                            row={item}
                            category={phase.categories[item.kind].find((category) => category.id === item.categoryId)}
                            onToggle={() => toggle(item.fingerprint)}
                            onChangeCategory={() => setEditing(item.fingerprint)}
                        />
                    )}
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
                <CategoryPickSheet
                    visible={editingRow !== undefined}
                    title={editingRow?.description || 'Категорія'}
                    categories={editingRow ? phase.categories[editingRow.kind] : []}
                    selectedId={editingRow?.categoryId ?? null}
                    onPick={(category) => {
                        if (editingRow) changeCategory(editingRow.fingerprint, category);
                    }}
                    onClose={() => setEditing(null)}
                />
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
                                ? 'Вони вже на вкладці «Фінанси», кожен у своїй категорії.'
                                : 'Усі операції з цього файлу вже були у «Фінансах».'}
                            {phase.learned > 0 ? ` Fill запам'ятав виправлень: ${phase.learned}.` : ''}
                        </Text>
                        <Button3D title="До «Фінансів»" variant="primary" onPress={() => router.back()} />
                        <Button3D title="Ще один файл" variant="secondary" onPress={() => void chooseFile()} />
                    </View>
                ) : (
                    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                        <Text style={[styles.heading, { color: theme.text }]}>Виписка з банку</Text>
                        <Text style={[styles.text, { color: theme.textSecondary }]}>
                            У застосунку банку завантаж виписку за потрібний період у форматі CSV або Excel (.xlsx).
                            Збережи файл, а потім вибери його тут.
                        </Text>
                        <Text style={[styles.text, { color: theme.textSecondary }]}>
                            Якщо формат незнайомий, Fill попросить перевірити, чи правильно його зрозумів. Перед
                            додаванням побачиш усі операції. Те, що вже імпортовано раніше, не додасться вдруге.
                        </Text>
                        <View style={styles.privacy}>
                            <Icon name="lock" size={16} color={theme.textSecondary} />
                            <Text style={[styles.privacyText, { color: theme.textSecondary }]}>
                                Файл читається лише на цьому пристрої й нікуди не відправляється. Додані операції стануть
                                звичайними записами: ШІ бачить їх, лише якщо ввімкнено «Фінанси у чаті» (Налаштування →
                                Доступи).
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
    categoryChip: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: Spacing.one,
        marginTop: Spacing.one,
        paddingHorizontal: Spacing.two,
        paddingVertical: 3,
        borderRadius: Radius.md,
        borderWidth: 1,
        maxWidth: '100%',
    },
    categoryText: {
        flexShrink: 1,
        fontFamily: Fonts.semibold,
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
