import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { SavingsGoalSheet } from '@/components/money/savings-goal-sheet';
import { SavingsBar, SavingsMoveSheet, toneColor } from '@/components/money/savings-move-sheet';
import { TextLink } from '@/components/settings/settings-section';
import { Badge } from '@/components/ui/badge';
import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { monthBounds } from '@/features/money/money-forecast';
import { baseCurrency, formatMoney } from '@/features/money/money-format';
import {
    type SavingsProgress,
    formatDeadline,
    savingsProgress,
    savingsStatusLine,
} from '@/features/money/savings-progress';
import {
    type SavingsGoalDraft,
    type SavingsGoalWithSaved,
    type SavingsMove,
    addSavingsGoal,
    addSavingsMove,
    archiveSavingsGoal,
    deleteSavingsGoal,
    deleteSavingsMove,
    listSavingsGoals,
    listSavingsMoves,
    listSavingsMovesBetween,
    restoreSavingsGoal,
    totalSaved,
    updateSavingsGoal,
} from '@/features/money/savings-repo';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useLiveReload } from '@/hooks/use-live-reload';
import { useTheme } from '@/hooks/use-theme';
import { parseDayKey } from '@/lib/day-key';
import { successHaptic, tapHaptic } from '@/lib/haptics';
import { softFade, usePopIn } from '@/lib/motion';

/** Перший день місяця за три місяці до поточного: звідки брати внески для розрахунку. */
function paceFrom(today: string): string {
    const date = parseDayKey(monthBounds(today).start);
    return localDateKey(new Date(date.getFullYear(), date.getMonth() - 3, 1));
}

function GoalRow({
                     goal,
                     progress,
                     today,
                     onPress,
                 }: {
    goal: SavingsGoalWithSaved;
    progress: SavingsProgress;
    today: string;
    onPress: (goal: SavingsGoalWithSaved) => void;
}) {
    const theme = useTheme();
    const entering = usePopIn();
    const status = savingsStatusLine(progress, goal.deadline, today);
    return (
        <Animated.View entering={entering}>
            <Pressable
                accessibilityRole="button"
                accessibilityHint="Відкласти гроші або подивитися історію"
                onPress={() => {
                    tapHaptic();
                    onPress(goal);
                }}
                style={({ pressed }) => [
                    styles.row,
                    { backgroundColor: pressed ? theme.accentSoft : theme.background, borderColor: theme.border },
                ]}>
                <Badge value={goal.badge} size={38} />
                <View style={styles.rowText}>
                    <View style={styles.rowTop}>
                        <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
                            {goal.title}
                        </Text>
                        <Text style={[styles.rowPercent, { color: theme.textSecondary }]}>
                            {Math.floor(Math.min(1, progress.share) * 100)}%
                        </Text>
                    </View>
                    <Text style={[styles.rowAmount, { color: theme.textSecondary }]} numberOfLines={1}>
                        {formatMoney(goal.saved, goal.currency)} з {formatMoney(goal.target, goal.currency)}
                        {goal.deadline && progress.status !== 'reached' ? ` · до ${formatDeadline(goal.deadline, today)}` : ''}
                    </Text>
                    <SavingsBar share={progress.share} />
                    <Text style={[styles.rowStatus, { color: toneColor(status.tone, theme) }]} numberOfLines={2}>
                        {status.text}
                    </Text>
                </View>
            </Pressable>
        </Animated.View>
    );
}

/** Картка «Накопичення» на «Огляді»: на що відкладаєш, скільки зібрано і чи встигаєш до строку. */
export function SavingsCard({ onChanged }: { onChanged?: () => void }) {
    const theme = useTheme();
    const today = localDateKey(new Date());
    const [goals, setGoals] = useState<SavingsGoalWithSaved[] | null>(null);
    // Внески за останні місяці: для розрахунку графіка кожного накопичення.
    const [recentMoves, setRecentMoves] = useState<SavingsMove[]>([]);
    // Відкладено разом, в основній валюті.
    const [total, setTotal] = useState(0);
    const [showArchived, setShowArchived] = useState(false);
    // Вікно зміни: 'new' — нове накопичення; null — закрите.
    const [editing, setEditing] = useState<SavingsGoalWithSaved | 'new' | null>(null);
    // Вікно внеску й історії.
    const [open, setOpen] = useState<SavingsGoalWithSaved | null>(null);
    const [openMoves, setOpenMoves] = useState<SavingsMove[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    const reload = useCallback(async () => {
        try {
            const [list, moves] = await Promise.all([listSavingsGoals(true), listSavingsMovesBetween(paceFrom(today), today)]);
            setTotal(await totalSaved(list.filter((goal) => goal.archivedAt === null)));
            setGoals(list);
            setRecentMoves(moves);
            // Накопичення могли змінити або видалити на іншому пристрої.
            setOpen((current) => (current ? (list.find((goal) => goal.id === current.id) ?? null) : null));
            setError(null);
        } catch {
            setError('Не вдалося відкрити накопичення.');
            setGoals((prev) => prev ?? []);
        }
    }, [today]);

    useLiveReload(reload);

    // Відкрите вікно теж показує свіже: після кожного перечитування open — новий об'єкт.
    useEffect(() => {
        if (!open) return;
        let active = true;
        listSavingsMoves(open.id)
            .then((moves) => {
                if (active) setOpenMoves(moves);
            })
            .catch(() => {
                if (active) setOpenMoves((prev) => prev ?? []);
            });
        return () => {
            active = false;
        };
    }, [open]);

    const progressOf = (goal: SavingsGoalWithSaved): SavingsProgress =>
        savingsProgress(
            goal,
            recentMoves.filter((move) => move.goalId === goal.id),
            today,
        );

    const openGoal = (goal: SavingsGoalWithSaved) => {
        setOpenMoves(null);
        setOpen(goal);
    };

    const closeAll = () => {
        setEditing(null);
        setOpen(null);
        setOpenMoves(null);
    };

    const run = async (action: () => Promise<string | null | void>) => {
        try {
            const problem = await action();
            if (problem) {
                setError(problem);
            } else {
                successHaptic();
                onChanged?.();
            }
        } catch {
            setError('Не вдалося зберегти зміну.');
        } finally {
            await reload();
        }
    };

    const handleSave = (draft: SavingsGoalDraft) => {
        const current = editing;
        closeAll();
        void run(async () => {
            if (current && current !== 'new') {
                return (await updateSavingsGoal(current.id, draft)) ? null : 'Не вдалося змінити накопичення.';
            }
            return (await addSavingsGoal(draft)) !== null ? null : 'Не вдалося додати накопичення.';
        });
    };

    const handleMove = (goal: SavingsGoalWithSaved, amount: number, note: string) => {
        closeAll();
        void run(async () => {
            const result = await addSavingsMove({ goalId: goal.id, amount, day: today, note });
            if (result.ok) return null;
            if (result.reason === 'not-enough') return 'Не можна забрати більше, ніж відкладено.';
            return 'Не вдалося записати внесок.';
        });
    };

    const handleDeleteMove = (move: SavingsMove) => {
        // Вікно лишається відкритим: суму й історію в ньому оновить перечитування.
        void run(() => deleteSavingsMove(move.id));
    };

    if (goals === null) return null;

    const active = goals.filter((goal) => goal.archivedAt === null);
    const archived = goals.filter((goal) => goal.archivedAt !== null);
    // Суми в інших валютах переведено за сьогоднішнім курсом.
    const isMixed = active.some((goal) => goal.currency !== baseCurrency());

    return (
        <Animated.View entering={softFade()} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.titleRow}>
                <Icon name="money" size={17} weight="semibold" color={theme.accent} />
                <Text style={[styles.title, { color: theme.text }]}>Накопичення</Text>
                {active.length > 0 ? (
                    <Text style={[styles.titleTotal, { color: theme.accent }]}>
                        {isMixed ? '≈ ' : ''}
                        {formatMoney(total)}
                    </Text>
                ) : undefined}
            </View>

            {active.length === 0 ? (
                <Text style={[styles.text, { color: theme.textSecondary }]}>
                    Збираєш на відпустку, техніку чи подушку безпеки? Додай накопичення: Fill порахує, скільки
                    відкладати щомісяця, щоб встигнути.
                </Text>
            ) : (
                active.map((goal) => (
                    <GoalRow key={goal.id} goal={goal} progress={progressOf(goal)} today={today} onPress={openGoal} />
                ))
            )}

            {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : undefined}

            <Button3D title="+ Накопичення" variant="secondary" onPress={() => setEditing('new')} />

            {archived.length > 0 ? (
                <View style={styles.archive}>
                    <TextLink
                        label={showArchived ? 'Сховати архів' : `Архів (${archived.length})`}
                        onPress={() => setShowArchived((value) => !value)}
                    />
                    {showArchived
                        ? archived.map((goal) => (
                            <View key={goal.id} style={[styles.archivedRow, { borderColor: theme.border }]}>
                                <Badge value={goal.badge} size={30} />
                                <Text style={[styles.archivedText, { color: theme.textSecondary }]} numberOfLines={1}>
                                    {goal.title} · {formatMoney(goal.saved, goal.currency)} з {formatMoney(goal.target, goal.currency)}
                                </Text>
                                <TextLink label="Повернути" onPress={() => void run(() => restoreSavingsGoal(goal.id))} />
                            </View>
                        ))
                        : undefined}
                </View>
            ) : undefined}

            <SavingsMoveSheet
                goal={editing === null ? open : null}
                progress={open ? progressOf(open) : null}
                moves={openMoves}
                onMove={handleMove}
                onDeleteMove={handleDeleteMove}
                // Друге вікно поверх першого відкривається не всюди: закриваємо це й відкриваємо вікно зміни.
                onEdit={(goal) => {
                    setOpen(null);
                    setEditing(goal);
                }}
                onClose={closeAll}
            />
            <SavingsGoalSheet
                visible={editing !== null}
                goal={editing === 'new' ? null : editing}
                onSave={handleSave}
                onArchive={(goal) => {
                    closeAll();
                    void run(() => archiveSavingsGoal(goal.id));
                }}
                onDelete={(goal) => {
                    closeAll();
                    void run(() => deleteSavingsGoal(goal.id));
                }}
                onClose={closeAll}
            />
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    card: {
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
        gap: Spacing.two,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    title: {
        flex: 1,
        fontFamily: Fonts.extrabold,
        fontSize: 17,
    },
    titleTotal: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    text: {
        fontFamily: Fonts.regular,
        fontSize: 14,
        lineHeight: 20,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 14,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: Spacing.three,
        padding: Spacing.two + 2,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    rowText: {
        flex: 1,
        gap: Spacing.one,
    },
    rowTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
    },
    rowTitle: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    rowPercent: {
        fontFamily: Fonts.extrabold,
        fontSize: 14,
    },
    rowAmount: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    rowStatus: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
        lineHeight: 18,
    },
    archive: {
        gap: Spacing.two,
        alignItems: 'flex-start',
    },
    archivedRow: {
        alignSelf: 'stretch',
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingTop: Spacing.two,
        borderTopWidth: 1,
    },
    archivedText: {
        flex: 1,
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
});
