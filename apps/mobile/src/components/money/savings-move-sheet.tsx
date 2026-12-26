import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip, TextLink, settingsText } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Icon } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { Fonts, Radius, Spacing, type Theme } from '@/constants/theme';
import { currencySign, formatMoney, parseMoney } from '@/features/money/money-format';
import { type SavingsProgress, type SavingsTone, savingsStatusLine } from '@/features/money/savings-progress';
import { MAX_SAVINGS_AMOUNT, type SavingsGoalWithSaved, type SavingsMove } from '@/features/money/savings-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayMonth } from '@/lib/day-key';
import { tapHaptic, warningHaptic } from '@/lib/haptics';

// Скільки останніх внесків показувати в історії.
const HISTORY_LIMIT = 20;

type Direction = 'in' | 'out';

/** Колір рядка стану накопичення. */
export function toneColor(tone: SavingsTone, theme: Theme): string {
    if (tone === 'good') return theme.success;
    if (tone === 'bad') return theme.danger;
    return theme.textSecondary;
}

/** Смужка прогресу: скільки зібрано від цілі. Зібране повністю — зелене. */
export function SavingsBar({ share }: { share: number }) {
    const theme = useTheme();
    const filled = Math.max(0, Math.min(1, share));
    return (
        <View style={[styles.bar, { backgroundColor: theme.accentSoft }]}>
            <View
                style={[
                    styles.barFill,
                    { width: `${filled * 100}%`, backgroundColor: filled >= 1 ? theme.success : theme.accent },
                ]}
            />
        </View>
    );
}

type Props = {
    /** Вікно відкрите, коли goal не null. */
    goal: SavingsGoalWithSaved | null;
    progress: SavingsProgress | null;
    /** Історія внесків цього накопичення; null — ще завантажується. */
    moves: SavingsMove[] | null;
    /** amount > 0 — внесок, amount < 0 — зняття. */
    onMove: (goal: SavingsGoalWithSaved, amount: number, note: string) => void;
    onDeleteMove: (move: SavingsMove) => void;
    onEdit: (goal: SavingsGoalWithSaved) => void;
    onClose: () => void;
};

/** Вікно накопичення: скільки зібрано, відкласти чи забрати гроші й історія внесків. */
export function SavingsMoveSheet({ goal, ...props }: Props) {
    return (
        <BottomSheet visible={goal !== null} title={goal?.title ?? ''} onClose={props.onClose}>
            {goal ? <SavingsMoveBody goal={goal} {...props} /> : undefined}
        </BottomSheet>
    );
}

function SavingsMoveBody({
                             goal,
                             progress,
                             moves,
                             onMove,
                             onDeleteMove,
                             onEdit,
                             onClose,
                         }: Omit<Props, 'goal'> & { goal: SavingsGoalWithSaved }) {
    const theme = useTheme();
    const today = localDateKey(new Date());
    const [direction, setDirection] = useState<Direction>('in');
    const [amount, setAmount] = useState('');
    const [note, setNote] = useState('');
    // Який запис історії чекає другого натискання, щоб видалитися.
    const [confirmId, setConfirmId] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);

    const status = progress ? savingsStatusLine(progress, goal.deadline, today) : null;
    // Підказка суми: скільки ще відкласти цього місяця за графіком.
    const suggested = direction === 'in' && progress?.thisMonthLeft ? progress.thisMonthLeft : null;

    const submit = () => {
        const minor = parseMoney(amount);
        if (minor === null || minor > MAX_SAVINGS_AMOUNT) {
            setError('Сума має бути числом більшим за нуль, наприклад 1 000.');
            return;
        }
        if (direction === 'out' && minor > goal.saved) {
            setError(`Тут відкладено лише ${formatMoney(goal.saved, goal.currency)}: більше забрати не вийде.`);
            return;
        }
        onMove(goal, direction === 'in' ? minor : -minor, note);
    };

    return (
        <>
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.form}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                <View style={styles.summary}>
                    <Badge value={goal.badge} size={44} />
                    <View style={styles.summaryText}>
                        <Text style={[styles.saved, { color: theme.text }]}>
                            {formatMoney(goal.saved, goal.currency)}
                            <Text style={[styles.of, { color: theme.textSecondary }]}> з {formatMoney(goal.target, goal.currency)}</Text>
                        </Text>
                        <SavingsBar share={progress?.share ?? goal.saved / goal.target} />
                    </View>
                </View>
                {status ? (
                    <Text style={[styles.status, { color: toneColor(status.tone, theme) }]}>{status.text}</Text>
                ) : undefined}

                <Segmented
                    options={[
                        { value: 'in', label: 'Відкласти' },
                        { value: 'out', label: 'Забрати' },
                    ]}
                    value={direction}
                    onChange={(value) => {
                        setDirection(value);
                        setError(null);
                    }}
                />

                <View style={[styles.amountRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <TextInput
                        accessibilityLabel={direction === 'in' ? 'Скільки відкласти' : 'Скільки забрати'}
                        value={amount}
                        onChangeText={(text) => {
                            setAmount(text);
                            setError(null);
                        }}
                        placeholder={direction === 'in' ? 'Скільки відкласти' : 'Скільки забрати'}
                        placeholderTextColor={theme.textSecondary}
                        keyboardType="decimal-pad"
                        maxLength={14}
                        style={[styles.amountInput, { color: theme.text }]}
                    />
                    <Text style={[styles.currency, { color: theme.textSecondary }]}>{currencySign(goal.currency)}</Text>
                </View>
                {suggested ? (
                    <View style={styles.chips}>
                        <Chip
                            label={`За графіком: ${formatMoney(suggested, goal.currency)}`}
                            selected={parseMoney(amount) === suggested}
                            onPress={() => {
                                setAmount(String(suggested / 100).replace('.', ','));
                                setError(null);
                            }}
                        />
                    </View>
                ) : undefined}
                <TextInput
                    value={note}
                    onChangeText={setNote}
                    placeholder="Примітка, необов’язково"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={80}
                    style={[settingsText.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
                />

                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Відкладене зменшує вільний залишок місяця, але витратою не рахується.
                </Text>

                {moves && moves.length > 0 ? (
                    <View style={styles.history}>
                        <Text style={[styles.historyTitle, { color: theme.text }]}>Історія</Text>
                        {moves.slice(0, HISTORY_LIMIT).map((move) => {
                            const confirming = confirmId === move.id;
                            return (
                                <View key={move.id} style={[styles.moveRow, { borderColor: theme.border }]}>
                                    <View style={styles.moveText}>
                                        <Text style={[styles.moveAmount, { color: move.amount > 0 ? theme.success : theme.text }]}>
                                            {move.amount > 0 ? '+' : ''}
                                            {formatMoney(move.amount, goal.currency)}
                                        </Text>
                                        <Text style={[styles.moveNote, { color: theme.textSecondary }]} numberOfLines={1}>
                                            {formatDayMonth(move.day)}
                                            {move.note ? ` · ${move.note}` : ''}
                                        </Text>
                                    </View>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={confirming ? 'Точно видалити запис' : 'Видалити запис'}
                                        hitSlop={8}
                                        onPress={() => {
                                            if (confirming) {
                                                setConfirmId(null);
                                                // Без цього внеску відкладене стало б мінусовим: спершу треба прибрати зняття.
                                                if (goal.saved - move.amount < 0) {
                                                    setError('Спершу видали зняття: без цього внеску сума стала б мінусовою.');
                                                    return;
                                                }
                                                onDeleteMove(move);
                                            } else {
                                                warningHaptic();
                                                setConfirmId(move.id);
                                            }
                                        }}
                                        style={({ pressed }) => [styles.moveDelete, { opacity: pressed ? 0.6 : 1 }]}>
                                        {confirming ? (
                                            <Text style={[styles.moveConfirm, { color: theme.danger }]}>Видалити?</Text>
                                        ) : (
                                            <Icon name="trash" size={16} color={theme.textSecondary} />
                                        )}
                                    </Pressable>
                                </View>
                            );
                        })}
                        {moves.length > HISTORY_LIMIT ? (
                            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                                Показано останні {HISTORY_LIMIT} з {moves.length}.
                            </Text>
                        ) : undefined}
                    </View>
                ) : undefined}

                <TextLink
                    label="Змінити назву, суму чи строк"
                    onPress={() => {
                        tapHaptic();
                        onEdit(goal);
                    }}
                />
            </ScrollView>

            {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <SheetButtons onConfirm={submit} onClose={onClose} />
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
    summary: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
    },
    summaryText: {
        flex: 1,
        gap: Spacing.two,
    },
    saved: {
        fontFamily: Fonts.extrabold,
        fontSize: 22,
    },
    of: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
    status: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
        lineHeight: 20,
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
    history: {
        gap: Spacing.one,
    },
    historyTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
        marginBottom: Spacing.one,
    },
    moveRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingVertical: Spacing.two,
        borderTopWidth: 1,
    },
    moveText: {
        flex: 1,
        gap: 1,
    },
    moveAmount: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    moveNote: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    moveDelete: {
        minWidth: 32,
        alignItems: 'flex-end',
        paddingVertical: Spacing.one,
    },
    bar: {
        height: 8,
        borderRadius: 4,
        overflow: 'hidden',
    },
    barFill: {
        height: '100%',
        borderRadius: 4,
    },
    moveConfirm: {
        fontFamily: Fonts.bold,
        fontSize: 13,
    },
});
