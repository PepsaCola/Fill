import { Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AchievementCard } from '@/components/achievements/achievement-card';
import { pointsPhrase } from '@/components/achievements/level-card';
import { ProgressBar } from '@/components/achievements/progress-bar';
import { Depth, Fonts, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { type AchievementGroup, GROUP_LABELS } from '@/features/achievements/achievements';
import { type AchievementsSnapshot, syncAchievements } from '@/features/achievements/achievements-repo';
import { useLiveReload } from '@/hooks/use-live-reload';
import { useTheme } from '@/hooks/use-theme';

// На iOS 26 шапка за замовчуванням прозора і налазить на вміст, тому робимо її звичайною.
const SCREEN_OPTIONS = {
    headerShown: true,
    title: 'Досягнення',
    headerTransparent: false,
    headerBackTitle: 'Назад',
} as const;

const GROUPS: AchievementGroup[] = ['streaks', 'goals', 'tasks', 'money'];

/** Великий блок угорі: рівень, бали й скільки ступенів здобуто. */
function LevelHero({ snapshot }: { snapshot: AchievementsSnapshot }) {
    const theme = useTheme();
    const { level, states } = snapshot;
    const steps = states.flatMap((state) => state.steps);
    const earned = steps.filter((step) => step.earnedAt !== null).length;
    return (
        <View
            style={[
                styles.hero,
                { backgroundColor: theme.accentSoft, borderColor: theme.border },
            ]}>
            <View style={styles.heroTop}>
                <Text style={[styles.heroLevel, { color: theme.text }]}>Рівень {level.level}</Text>
                <Text style={[styles.heroPoints, { color: theme.accent }]}>{pointsPhrase(level.points)}</Text>
            </View>
            <ProgressBar share={level.share} height={12} trackColor={theme.background} />
            <Text style={[styles.heroHint, { color: theme.textSecondary }]}>
                {level.pointsLeft === null
                    ? 'Найвищий рівень: усі нагороди здобуто.'
                    : `До рівня ${level.level + 1} лишилося ${pointsPhrase(level.pointsLeft)}. Здобуто нагород: ${earned} з ${steps.length}.`}
            </Text>
        </View>
    );
}

export default function AchievementsScreen() {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const [snapshot, setSnapshot] = useState<AchievementsSnapshot | null>(null);
    const [failed, setFailed] = useState(false);

    const reload = useCallback(async () => {
        try {
            setSnapshot(await syncAchievements());
            setFailed(false);
        } catch {
            setFailed(true);
        }
    }, []);
    useLiveReload(reload);

    return (
        <View style={[styles.screen, { backgroundColor: theme.background }]}>
            <Stack.Screen options={SCREEN_OPTIONS} />
            {snapshot === null ? (
                <View style={styles.center}>
                    {failed ? (
                        <Text style={[styles.error, { color: theme.danger }]}>Не вдалося відкрити досягнення.</Text>
                    ) : (
                        <ActivityIndicator color={theme.accent} />
                    )}
                </View>
            ) : (
                <ScrollView
                    contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.five }]}>
                    <LevelHero snapshot={snapshot} />
                    {GROUPS.map((group) => (
                        <View key={group} style={styles.group}>
                            <Text accessibilityRole="header" style={[styles.groupTitle, { color: theme.text }]}>
                                {GROUP_LABELS[group]}
                            </Text>
                            {snapshot.states
                                .filter((state) => state.group === group)
                                .map((state) => (
                                    <AchievementCard key={state.key} state={state} />
                                ))}
                        </View>
                    ))}
                    <Text style={[styles.note, { color: theme.textSecondary }]}>
                        Здобуте лишається назавжди: перервана серія чи видалена ціль нічого не забирає.
                    </Text>
                </ScrollView>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    center: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: Spacing.three,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 15,
    },
    content: {
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        padding: Spacing.three,
        gap: Spacing.four,
    },
    hero: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    heroTop: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: Spacing.two,
    },
    heroLevel: {
        fontFamily: Fonts.extrabold,
        fontSize: 28,
    },
    heroPoints: {
        fontFamily: Fonts.extrabold,
        fontSize: 16,
    },
    heroHint: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
        lineHeight: 18,
    },
    group: {
        gap: Spacing.two,
    },
    groupTitle: {
        fontFamily: Fonts.extrabold,
        fontSize: 20,
    },
    note: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
});