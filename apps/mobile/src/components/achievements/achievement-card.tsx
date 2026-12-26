import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { type AchievementState, type AchievementStepState, TIER_LABELS } from '@/features/achievements/achievements';
import { localDateKey } from '@/features/proactive/morning-settings';
import { useTheme } from '@/hooks/use-theme';
import { formatDayMonth } from '@/lib/day-key';

import { Medal, useTierColor } from './medal';
import { ProgressBar } from './progress-bar';

/** Ступені нагороди: пороги, здобуті — кольором свого металу. */
function StepChips({ steps }: { steps: AchievementStepState[] }) {
    const theme = useTheme();
    const tierColor = useTierColor();
    return (
        <View style={styles.chips}>
            {steps.map((step) => {
                const earned = step.earnedAt !== null;
                return (
                    <View
                        key={step.step}
                        accessible
                        accessibilityLabel={`${TIER_LABELS[step.tier]}, ${step.threshold}: ${earned ? 'здобуто' : 'ще ні'}`}
                        style={[
                            styles.chip,
                            earned
                                ? { backgroundColor: tierColor(step.tier), borderColor: tierColor(step.tier) }
                                : { borderColor: theme.border },
                        ]}>
                        {earned ? <Icon name="check" size={12} color="#FFFFFF" weight="bold" /> : undefined}
                        <Text style={[styles.chipText, { color: earned ? '#FFFFFF' : theme.textSecondary }]}>
                            {step.threshold}
                        </Text>
                    </View>
                );
            })}
        </View>
    );
}

/** Одна нагорода: медаль, що зробити далі, прогрес і ступені. */
export function AchievementCard({ state }: { state: AchievementState }) {
    const theme = useTheme();
    const { steps, next, value } = state;
    const best = steps.filter((step) => step.earnedAt !== null).at(-1) ?? null;
    const description = (next ?? steps[steps.length - 1]).description;
    // «0 з 1» нічого не пояснює, тому для разових нагород смужки немає.
    const showProgress = next !== null && next.threshold > 1;

    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Medal achievement={state.key} tier={best?.tier ?? null} />
            <View style={styles.body}>
                <Text style={[styles.title, { color: theme.text }]}>{state.title}</Text>
                <Text style={[styles.description, { color: theme.textSecondary }]}>{description}</Text>
                {showProgress ? (
                    <View style={styles.progress}>
                        <View style={styles.bar}>
                            <ProgressBar share={state.share} />
                        </View>
                        <Text style={[styles.count, { color: theme.text }]}>
                            {Math.min(value, next.threshold)} з {next.threshold}
                        </Text>
                    </View>
                ) : undefined}
                {steps.length > 1 ? <StepChips steps={steps} /> : undefined}
                {best?.earnedAt ? (
                    <Text style={[styles.earned, { color: theme.success }]}>
                        {steps.length > 1 ? `Здобуто: ${TIER_LABELS[best.tier]}` : 'Здобуто'}
                        {` · ${formatDayMonth(localDateKey(new Date(best.earnedAt)))}`}
                    </Text>
                ) : undefined}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        gap: Spacing.three,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    body: {
        flex: 1,
        gap: Spacing.one,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    description: {
        fontFamily: Fonts.regular,
        fontSize: 14,
        lineHeight: 19,
    },
    progress: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.one,
    },
    bar: {
        flex: 1,
    },
    count: {
        fontFamily: Fonts.bold,
        fontSize: 13,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
        marginTop: Spacing.one,
    },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
        paddingHorizontal: Spacing.two,
        paddingVertical: 2,
        borderRadius: Radius.sm,
        borderWidth: 1.5,
    },
    chipText: {
        fontFamily: Fonts.bold,
        fontSize: 12,
    },
    earned: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
        marginTop: 2,
    },
});