import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip, settingsText } from '@/components/settings/settings-section';
import { Button3D } from '@/components/ui/button-3d';
import { RoundButton } from '@/components/ui/round-button';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { type GoalPeriod, type GoalUnit, firstSymbol, formatAmount } from '@/features/goals/goal-progress';
import type { Goal } from '@/features/goals/goals-repo';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

const EMOJIS = ['📚', '🏃', '💪', '🧘', '💻', '🎸', '🇬🇧', '✍️', '🎨', '💧'];

/** Початкова кількість для кожного поєднання «що рахуємо» і «за який період». */
function defaultTarget(unit: GoalUnit, period: GoalPeriod): number {
    if (unit === 'minutes') return period === 'day' ? 30 : period === 'week' ? 180 : 600;
    return period === 'day' ? 1 : period === 'week' ? 3 : 12;
}

/** Крок кнопок − / +: для місячних цілей на час — година, інакше 15 хв або 1 раз. */
function stepFor(unit: GoalUnit, period: GoalPeriod): number {
    if (unit === 'times') return 1;
    return period === 'month' ? 60 : 15;
}

export type GoalDraft = {
    title: string;
    emoji: string;
    unit: GoalUnit;
    target: number;
    period: GoalPeriod;
};

type Props = {
    /** Ціль, яку редагуємо; без неї — нова ціль. */
    initial?: Goal;
    busy: boolean;
    onSave: (draft: GoalDraft) => void;
    onCancel: () => void;
    /** Лише під час редагування: видалити ціль. */
    onDelete?: () => void;
};

/** Форма цілі: назва, значок (зі списку або свій), що рахуємо, скільки і за який період. */
export function GoalForm({ initial, busy, onSave, onCancel, onDelete }: Props) {
    const theme = useTheme();
    const isEdit = initial !== undefined;
    const [title, setTitle] = useState(initial?.title ?? '');
    const [emoji, setEmoji] = useState(initial?.emoji ?? EMOJIS[0]);
    const [customEmoji, setCustomEmoji] = useState(
        initial && !EMOJIS.includes(initial.emoji) ? initial.emoji : '',
    );
    const [unit, setUnit] = useState<GoalUnit>(initial?.unit ?? 'minutes');
    const [period, setPeriod] = useState<GoalPeriod>(initial?.period ?? 'week');
    const [target, setTarget] = useState(initial?.target ?? defaultTarget('minutes', 'week'));

    const step = stepFor(unit, period);
    const canSave = title.trim().length > 0 && emoji.length > 0 && !busy;

    const changeKind = (nextUnit: GoalUnit, nextPeriod: GoalPeriod) => {
        setUnit(nextUnit);
        setPeriod(nextPeriod);
        setTarget(defaultTarget(nextUnit, nextPeriod));
    };

    const shift = (delta: number) => {
        setTarget((t) => Math.max(step, t + delta));
    };

    const pickPreset = (value: string) => {
        tapHaptic();
        setEmoji(value);
        setCustomEmoji('');
    };

    const typeCustom = (text: string) => {
        // Якщо дописали новий значок після старого, беремо новий.
        const fresh = customEmoji && text.startsWith(customEmoji) ? text.slice(customEmoji.length) : text;
        const symbol = firstSymbol(fresh) || firstSymbol(text);
        setCustomEmoji(symbol);
        // Поле очистили: повертаємося до першого значка зі списку.
        setEmoji(symbol || EMOJIS[0]);
    };

    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
            <Text style={[styles.heading, { color: theme.text }]}>{isEdit ? 'Редагувати ціль' : 'Нова ціль'}</Text>

            <View style={styles.emojis}>
                {EMOJIS.map((e) => (
                    <Pressable
                        key={e}
                        accessibilityRole="button"
                        accessibilityState={{ selected: e === emoji && !customEmoji }}
                        onPress={() => pickPreset(e)}
                        style={[
                            styles.emojiButton,
                            {
                                backgroundColor: e === emoji && !customEmoji ? theme.accentSoft : theme.background,
                                borderColor: e === emoji && !customEmoji ? theme.accent : theme.border,
                            },
                        ]}>
                        <Text style={styles.emoji}>{e}</Text>
                    </Pressable>
                ))}
                {/* Свій значок: будь-який емодзі чи символ з клавіатури. */}
                <TextInput
                    accessibilityLabel="Свій значок"
                    value={customEmoji}
                    onChangeText={typeCustom}
                    placeholder="＋"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={16}
                    selectTextOnFocus
                    style={[
                        styles.emojiButton,
                        styles.emojiInput,
                        {
                            color: theme.text,
                            backgroundColor: customEmoji ? theme.accentSoft : theme.background,
                            borderColor: customEmoji ? theme.accent : theme.border,
                        },
                    ]}
                />
            </View>
            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Не знайшов потрібного значка? Торкнись «＋» і введи будь-який емодзі.
            </Text>

            <TextInput
                style={[
                    settingsText.input,
                    { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
                ]}
                value={title}
                onChangeText={setTitle}
                placeholder="Наприклад, англійська"
                placeholderTextColor={theme.textSecondary}
                maxLength={60}
                autoFocus={!isEdit}
            />

            <Text style={[settingsText.label, { color: theme.text }]}>Що рахуємо</Text>
            {isEdit ? (
                // Записи цілі вже в хвилинах чи разах, тому одиницю не змінюємо.
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    {unit === 'minutes' ? '⏱ Час' : '✓ Рази'}. Змінити не можна, бо записи вже зроблені в цих
                    одиницях. Якщо треба інакше, створи нову ціль.
                </Text>
            ) : (
                <View style={styles.row}>
                    <Chip label="⏱ Час" selected={unit === 'minutes'} onPress={() => changeKind('minutes', period)} />
                    <Chip label="✓ Рази" selected={unit === 'times'} onPress={() => changeKind('times', period)} />
                </View>
            )}

            <Text style={[settingsText.label, { color: theme.text }]}>Як часто</Text>
            <View style={styles.row}>
                <Chip label="Щодня" selected={period === 'day'} onPress={() => changeKind(unit, 'day')} />
                <Chip label="На тиждень" selected={period === 'week'} onPress={() => changeKind(unit, 'week')} />
                <Chip label="На місяць" selected={period === 'month'} onPress={() => changeKind(unit, 'month')} />
            </View>

            <View style={[styles.stepperRow, { backgroundColor: theme.background, borderColor: theme.border }]}>
                <Text style={[styles.stepperLabel, { color: theme.text }]}>Мета</Text>
                <View style={styles.stepper}>
                    <RoundButton label="−" hint="Менше" onPress={() => shift(-step)} />
                    <Text style={[styles.amount, { color: theme.accent }]}>{formatAmount(unit, target)}</Text>
                    <RoundButton label="+" hint="Більше" onPress={() => shift(step)} />
                </View>
            </View>

            <View style={styles.buttons}>
                <Button3D
                    flex
                    title={isEdit ? 'Зберегти' : 'Додати ціль'}
                    variant="highlight"
                    disabled={!canSave}
                    loading={busy}
                    onPress={() => onSave({ title: title.trim(), emoji, unit, target, period })}
                />
                <Button3D flex title="Скасувати" variant="secondary" disabled={busy} onPress={onCancel} />
            </View>
            {isEdit && onDelete ? (
                <Button3D title="Видалити ціль" variant="danger" disabled={busy} onPress={onDelete} />
            ) : undefined}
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
        marginBottom: Spacing.three,
    },
    heading: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    emojis: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    emojiButton: {
        width: 44,
        height: 44,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    emojiInput: {
        fontSize: 22,
        textAlign: 'center',
        padding: 0,
    },
    emoji: {
        fontSize: 22,
    },
    row: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    stepperRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    stepperLabel: {
        fontFamily: Fonts.bold,
        fontSize: 16,
    },
    stepper: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    amount: {
        fontFamily: Fonts.extrabold,
        fontSize: 17,
        minWidth: 96,
        textAlign: 'center',
    },
    buttons: {
        flexDirection: 'row',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
});