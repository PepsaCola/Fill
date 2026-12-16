import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
    useAnimatedStyle,
    useSharedValue,
    withSequence,
    withSpring,
    withTiming,
} from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import type { Task } from '@/features/tasks/tasks-repo';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic, tapHaptic } from '@/lib/haptics';
import { usePopIn } from '@/lib/motion';

/** Скільки показуємо анімацію галочки, перш ніж задача переїде в інший розділ. */
const CHECK_ANIMATION_MS = 350;

/** Рядок підпису під задачею: іконка і текст, наприклад час нагадування. */
export type CaptionLine = { icon: IconName; text: string };

type Props = {
    task: Task;
    /** Підпис під назвою: дата, нагадування, ціль. */
    caption?: CaptionLine[];
    disabled: boolean;
    onToggle: (task: Task) => void;
    /** Довге натискання: вікно задачі (перенести, нагадування, видалити). */
    onOpen: (task: Task) => void;
};

/** Рядок задачі: натискання відмічає виконання, довге натискання відкриває вікно задачі. */
export function TaskRow({ task, caption, disabled, onToggle, onOpen }: Props) {
    const theme = useTheme();
    const isDone = task.completedAt !== null;
    // Галочку показуємо одразу, ще до того, як зміна збережеться.
    const [checking, setChecking] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const scale = useSharedValue(1);
    // Задачі, що з'являються разом, випливають по черзі.
    const entering = usePopIn();
    const checked = isDone || checking;

    useEffect(() => {
        return () => {
            if (timer.current) clearTimeout(timer.current);
        };
    }, []);

    const checkStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

    function handlePress() {
        if (checking) return;
        if (isDone) {
            tapHaptic();
            onToggle(task);
            return;
        }
        // Галочка «вистрибує», телефон вібрує, і лише потім задача зберігається.
        setChecking(true);
        successHaptic();
        scale.value = withSequence(withTiming(1.3, { duration: 120 }), withSpring(1, { damping: 8 }));
        timer.current = setTimeout(() => {
            timer.current = null;
            setChecking(false);
            onToggle(task);
        }, CHECK_ANIMATION_MS);
    }

    return (
        <Animated.View entering={entering}>
            <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked, disabled }}
                accessibilityLabel={task.title}
                accessibilityHint={isDone ? 'Утримуй, щоб видалити' : 'Утримуй, щоб перенести, змінити нагадування чи видалити'}
                disabled={disabled}
                onPress={handlePress}
                onLongPress={() => {
                    tapHaptic();
                    onOpen(task);
                }}
                style={({ pressed }) => [
                    styles.row,
                    {
                        backgroundColor: isDone ? theme.background : theme.surface,
                        borderColor: theme.border,
                        transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                ]}>
                <Animated.View
                    style={[
                        styles.check,
                        {
                            borderColor: checked ? theme.success : theme.inactive,
                            backgroundColor: checked ? theme.success : 'transparent',
                        },
                        checkStyle,
                    ]}>
                    {checked ? <Icon name="check" size={16} weight="bold" color="#FFFFFF" /> : undefined}
                </Animated.View>
                <View style={styles.texts}>
                    <Text
                        style={[
                            styles.title,
                            { color: checked ? theme.textSecondary : theme.text },
                            checked && styles.titleDone,
                        ]}>
                        {task.title}
                    </Text>
                    {caption?.map((line) => (
                        <View key={line.icon} style={styles.captionLine}>
                            <Icon name={line.icon} size={13} weight="semibold" color={theme.textSecondary} />
                            <Text style={[styles.caption, styles.captionText, { color: theme.textSecondary }]}>
                                {line.text}
                            </Text>
                        </View>
                    ))}
                    {task.notes && !isDone ? (
                        <Text style={[styles.caption, { color: theme.textSecondary }]} numberOfLines={2}>
                            {task.notes}
                        </Text>
                    ) : undefined}
                </View>
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 4,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        borderBottomWidth: 3,
        marginBottom: Spacing.two,
    },
    check: {
        width: 28,
        height: 28,
        borderRadius: 14,
        borderWidth: 2.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    texts: {
        flex: 1,
        gap: 2,
    },
    title: {
        fontFamily: Fonts.semibold,
        fontSize: 16,
    },
    titleDone: {
        textDecorationLine: 'line-through',
    },
    caption: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    captionLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.one,
    },
    captionText: {
        flexShrink: 1,
    },
});