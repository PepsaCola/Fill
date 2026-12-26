import { StyleSheet, View, useColorScheme } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import type { AchievementKey, AchievementTier } from '@/features/achievements/achievements';
import { useTheme } from '@/hooks/use-theme';

/** Кольори ступенів: свій відтінок для світлої й темної теми. */
const TIER_COLORS: Record<AchievementTier, { light: string; dark: string }> = {
    bronze: { light: '#B4693A', dark: '#C47A48' },
    silver: { light: '#7D879C', dark: '#8F99AE' },
    gold: { light: '#C98A00', dark: '#D99A12' },
};

const ACHIEVEMENT_ICONS: Record<AchievementKey, IconName> = {
    streak_start: 'sparkles',
    streak: 'flame',
    active_days: 'calendar',
    first_goal: 'goalsActive',
    goal_hours: 'timer',
    goal_hits: 'target',
    first_task: 'check',
    tasks_done: 'tasksActive',
    money_week: 'edit',
    budget_month: 'shield',
    first_saving: 'savings',
    savings_reached: 'trophy',
};

export function useTierColor(): (tier: AchievementTier) => string {
    const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
    return (tier) => TIER_COLORS[tier][scheme];
}

type Props = {
    achievement: AchievementKey;
    /** Найвищий здобутий ступінь; null — нагороду ще не здобуто. */
    tier: AchievementTier | null;
    size?: number;
};

/** Кругла медаль нагороди: колір показує ступінь, сіра — ще не здобуто. */
export function Medal({ achievement, tier, size = 48 }: Props) {
    const theme = useTheme();
    const tierColor = useTierColor();
    return (
        <View
            style={[
                styles.medal,
                {
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    backgroundColor: tier ? tierColor(tier) : theme.accentSoft,
                },
            ]}>
            <Icon
                name={ACHIEVEMENT_ICONS[achievement]}
                size={size * 0.5}
                color={tier ? '#FFFFFF' : theme.inactive}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    medal: {
        alignItems: 'center',
        justifyContent: 'center',
    },
});