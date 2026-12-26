import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import type { LevelState } from '@/features/achievements/achievements';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

import { ProgressBar } from './progress-bar';

/** «1 бал», «22 бали», «20 балів». */
export function pointsPhrase(n: number): string {
    const lastTwo = n % 100;
    const last = n % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return `${n} балів`;
    if (last === 1) return `${n} бал`;
    return `${n} ${last >= 2 && last <= 4 ? 'бали' : 'балів'}`;
}

type Props = {
    level: LevelState;
    onPress: () => void;
};

/** Картка рівня на вкладці «Цілі»: веде на екран «Досягнення». */
export function LevelCard({ level, onPress }: Props) {
    const theme = useTheme();
    const hint =
        level.pointsLeft === null
            ? 'Найвищий рівень: усі нагороди здобуто'
            : `До наступного рівня ${pointsPhrase(level.pointsLeft)}`;

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Рівень ${level.level}. ${hint}. Відкрити досягнення`}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={({ pressed }) => [
                styles.card,
                { backgroundColor: pressed ? theme.accentSoft : theme.surface, borderColor: theme.border },
            ]}>
            <View style={[styles.icon, { backgroundColor: theme.accent }]}>
                <Icon name="trophy" size={22} color={theme.onAccent} />
            </View>
            <View style={styles.body}>
                <Text style={[styles.title, { color: theme.text }]}>Рівень {level.level}</Text>
                <ProgressBar share={level.share} />
                <Text style={[styles.hint, { color: theme.textSecondary }]}>{hint}</Text>
            </View>
            <Icon name="chevronRight" size={20} color={theme.textSecondary} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    icon: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
    },
    body: {
        flex: 1,
        gap: 6,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    hint: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
});