import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';

import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { type AchievementKey, type AchievementStepState, TIER_LABELS } from '@/features/achievements/achievements';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic } from '@/lib/haptics';
import { popIn, softFade, zoomPop } from '@/lib/motion';

import { pointsPhrase } from './level-card';
import { Medal } from './medal';

/** Щойно здобутий ступінь разом із назвою нагороди. */
export type NewAward = {
    key: AchievementKey;
    title: string;
    step: AchievementStepState;
};

type Props = {
    awards: NewAward[];
    /** Новий рівень; null — рівень не змінився. */
    newLevel: number | null;
    onClose: () => void;
    /** Відкрити екран «Досягнення»; null — він уже відкритий. */
    onOpenAll: (() => void) | null;
};

/** «1 нагорода», «3 нагороди», «10 нагород». */
function awardsPhrase(n: number): string {
    const lastTwo = n % 100;
    const last = n % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return `${n} нагород`;
    if (last === 1) return `${n} нагорода`;
    return `${n} ${last >= 2 && last <= 4 ? 'нагороди' : 'нагород'}`;
}

/** Одна нагорода: велика медаль, назва й за що її здобуто. */
function SingleAward({ award }: { award: NewAward }) {
    const theme = useTheme();
    return (
        <>
            <Animated.View entering={zoomPop(120)}>
                <Medal achievement={award.key} tier={award.step.tier} size={104} />
            </Animated.View>
            <Text style={[styles.overline, { color: theme.accent }]}>Нова нагорода</Text>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
                {award.title}
            </Text>
            <View style={styles.done}>
                <Icon name="check" size={16} color={theme.success} weight="bold" />
                <Text style={[styles.description, { color: theme.textSecondary }]}>{award.step.description}</Text>
            </View>
            <Text style={[styles.points, { color: theme.text }]}>
                {TIER_LABELS[award.step.tier]} · +{pointsPhrase(award.step.points)}
            </Text>
        </>
    );
}

/** Кілька нагород одразу: одним списком, а не вікно за вікном. */
function AwardList({ awards }: { awards: NewAward[] }) {
    const theme = useTheme();
    const { height } = useWindowDimensions();
    const points = awards.reduce((sum, award) => sum + award.step.points, 0);
    return (
        <>
            <Text style={[styles.overline, { color: theme.accent }]}>+{pointsPhrase(points)}</Text>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
                {awardsPhrase(awards.length)}
            </Text>
            <ScrollView style={[styles.list, { maxHeight: height * 0.45 }]} contentContainerStyle={styles.listContent}>
                {awards.map((award, index) => (
                    <Animated.View
                        key={`${award.key}:${award.step.step}`}
                        entering={popIn(Math.min(index, 8) * 60)}
                        style={styles.row}>
                        <Medal achievement={award.key} tier={award.step.tier} size={40} />
                        <View style={styles.rowText}>
                            <Text style={[styles.rowTitle, { color: theme.text }]}>{award.title}</Text>
                            <Text style={[styles.rowDescription, { color: theme.textSecondary }]}>
                                {award.step.description}
                            </Text>
                        </View>
                    </Animated.View>
                ))}
            </ScrollView>
        </>
    );
}

/** Вікно «нагороду здобуто» поверх екрана. Торкання фону закриває. */
export function AchievementPopup({ awards, newLevel, onClose, onOpenAll }: Props) {
    const theme = useTheme();

    useEffect(() => {
        successHaptic();
    }, []);

    return (
        <Animated.View entering={softFade()} style={[StyleSheet.absoluteFill, styles.backdrop]} accessibilityViewIsModal>
            <Pressable accessibilityLabel="Закрити" style={StyleSheet.absoluteFill} onPress={onClose} />
            <Animated.View
                entering={popIn()}
                role="dialog"
                aria-modal
                onAccessibilityEscape={onClose}
                style={[styles.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
                {awards.length === 1 ? <SingleAward award={awards[0]} /> : <AwardList awards={awards} />}
                {newLevel !== null ? (
                    <Animated.View entering={zoomPop(260)} style={[styles.level, { backgroundColor: theme.accentSoft }]}>
                        <Icon name="trophy" size={18} color={theme.accent} />
                        <Text style={[styles.levelText, { color: theme.accent }]}>Тепер у тебе рівень {newLevel}!</Text>
                    </Animated.View>
                ) : undefined}
                <View style={styles.buttons}>
                    <Button3D flex title="Чудово" variant="primary" onPress={onClose} />
                    {onOpenAll ? (
                        <Button3D flex title="Усі нагороди" variant="secondary" onPress={onOpenAll} />
                    ) : undefined}
                </View>
            </Animated.View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        zIndex: 10,
        alignItems: 'center',
        justifyContent: 'center',
        padding: Spacing.four,
        backgroundColor: 'rgba(10, 6, 30, 0.55)',
    },
    card: {
        width: '100%',
        maxWidth: 380,
        alignItems: 'center',
        gap: Spacing.two,
        padding: Spacing.four,
        borderRadius: Radius.xl,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    overline: {
        fontFamily: Fonts.bold,
        fontSize: 14,
        marginTop: Spacing.one,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 24,
        textAlign: 'center',
    },
    done: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
    },
    description: {
        flexShrink: 1,
        fontFamily: Fonts.regular,
        fontSize: 15,
        lineHeight: 21,
    },
    points: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
    list: {
        alignSelf: 'stretch',
        flexGrow: 0,
    },
    listContent: {
        gap: Spacing.three,
        paddingVertical: Spacing.two,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
    },
    rowText: {
        flex: 1,
    },
    rowTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    rowDescription: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    level: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderRadius: Radius.md,
        marginTop: Spacing.one,
    },
    levelText: {
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    buttons: {
        alignSelf: 'stretch',
        flexDirection: 'row',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
});