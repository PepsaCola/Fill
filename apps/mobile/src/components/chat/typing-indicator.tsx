import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
    FadeIn,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withRepeat,
    withSequence,
    withTiming,
} from 'react-native-reanimated';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { FillAvatar } from './message-bubble';

function Dot({ delay }: { delay: number }) {
    const theme = useTheme();
    const lift = useSharedValue(0);

    useEffect(() => {
        lift.value = withDelay(
            delay,
            withRepeat(
                withSequence(withTiming(-5, { duration: 280 }), withTiming(0, { duration: 280 })),
                -1,
            ),
        );
    }, [delay, lift]);

    const style = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }] }));

    return <Animated.View style={[styles.dot, { backgroundColor: theme.accent }, style]} />;
}

/** «Fill думає»: три крапки, що підстрибують, у бульбашці Fill. */
export function TypingIndicator() {
    const theme = useTheme();
    return (
        <Animated.View
            entering={FadeIn.duration(200)}
            style={styles.row}
            accessibilityLabel="Fill думає">
            <FillAvatar />
            <View style={[styles.bubble, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Dot delay={0} />
                <Dot delay={140} />
                <Dot delay={280} />
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: Spacing.two,
        marginVertical: Spacing.one,
    },
    bubble: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 44,
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.lg,
        borderBottomLeftRadius: Radius.sm,
        borderWidth: 1.5,
        borderBottomWidth: 3,
    },
    dot: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
});