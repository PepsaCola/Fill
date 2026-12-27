import { Link, Redirect } from 'expo-router';
import { type ComponentProps, useEffect, useState } from 'react';
import { TabList, TabSlot, TabTrigger, type TabTriggerSlotProps, Tabs } from 'expo-router/ui';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/icon';
import { Fonts, Radius, SidebarWidth, Spacing, WideBreakpoint } from '@/constants/theme';
import { isOnboardingDone } from '@/features/onboarding/onboarding-storage';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type TabButtonProps = TabTriggerSlotProps & {
    icon: IconName;
    activeIcon: IconName;
    label: string;
    wide: boolean;
};

/** Кнопка вкладки: внизу на телефоні, рядок бічної панелі на широкому екрані. */
function TabButton({ icon, activeIcon, label, wide, isFocused, style: _style, ref, ...props }: TabButtonProps) {
    const theme = useTheme();
    // Типи expo-router описують ref інакше, ніж Pressable, хоча це той самий View.
    const pressableRef = ref as ComponentProps<typeof Pressable>['ref'];
    const color = isFocused ? theme.accent : theme.inactive;

    if (wide) {
        return (
            <Pressable
                {...props}
                ref={pressableRef}
                onPress={(event) => {
                    tapHaptic();
                    props.onPress?.(event);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                style={({ pressed }) => [
                    styles.sideItem,
                    {
                        backgroundColor: isFocused ? theme.accent : pressed ? theme.accentSoft : 'transparent',
                    },
                ]}>
                <Icon name={isFocused ? activeIcon : icon} size={20} color={isFocused ? theme.onAccent : theme.textSecondary} />
                <Text style={[styles.sideLabel, { color: isFocused ? theme.onAccent : theme.text }]}>{label}</Text>
            </Pressable>
        );
    }

    return (
        <Pressable
            {...props}
            ref={pressableRef}
            onPress={(event) => {
                tapHaptic();
                props.onPress?.(event);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: isFocused }}
            style={({ pressed }) => [styles.bottomItem, { opacity: pressed ? 0.6 : 1 }]}>
            <Icon name={isFocused ? activeIcon : icon} size={24} color={color} />
            <Text style={[styles.bottomLabel, { color }]}>{label}</Text>
        </Pressable>
    );
}

export default function TabsLayout() {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const wide = width >= WideBreakpoint;
    // null — ще не знаємо, чи пройдено знайомство.
    const [onboarded, setOnboarded] = useState<boolean | null>(null);

    useEffect(() => {
        let active = true;
        isOnboardingDone().then((done) => {
            if (active) setOnboarded(done);
        });
        return () => {
            active = false;
        };
    }, []);

    if (onboarded === null) return <View style={[styles.slot, { backgroundColor: theme.background }]} />;
    // Перший запуск: спершу знайомство з Fill.
    if (!onboarded) return <Redirect href="/onboarding" />;

    // Вкладки описані один раз; змінюється лише рамка навколо них.
    const triggers = (
        <>
            <TabTrigger name="index" href="/" asChild>
                <TabButton icon="chat" activeIcon="chatActive" label="Чат" wide={wide} />
            </TabTrigger>
            <TabTrigger name="tasks" href="/tasks" asChild>
                <TabButton icon="tasks" activeIcon="tasksActive" label="Задачі" wide={wide} />
            </TabTrigger>
            <TabTrigger name="calendar" href="/calendar" asChild>
                <TabButton icon="calendar" activeIcon="calendar" label="Календар" wide={wide} />
            </TabTrigger>
            <TabTrigger name="goals" href="/goals" asChild>
                <TabButton icon="goals" activeIcon="goalsActive" label="Цілі" wide={wide} />
            </TabTrigger>
            <TabTrigger name="money" href="/money" asChild>
                <TabButton icon="money" activeIcon="moneyActive" label="Гроші" wide={wide} />
            </TabTrigger>
        </>
    );

    if (wide) {
        return (
            <Tabs style={[styles.wideRoot, { backgroundColor: theme.background }]}>
                <TabList
                    style={[
                        styles.sidebar,
                        {
                            backgroundColor: theme.sidebar,
                            borderRightColor: theme.border,
                            paddingTop: insets.top + Spacing.four,
                            paddingBottom: insets.bottom + Spacing.three,
                        },
                    ]}>
                    <Text style={[styles.brand, { color: theme.text }]}>Fill</Text>
                    {triggers}
                    <View style={styles.spacer} />
                    <Link href="/settings" asChild>
                        <Pressable
                            accessibilityRole="button"
                            style={({ pressed }) => [
                                styles.sideItem,
                                { backgroundColor: pressed ? theme.accentSoft : 'transparent' },
                            ]}>
                            <Icon name="settings" size={20} color={theme.textSecondary} />
                            <Text style={[styles.sideLabel, { color: theme.textSecondary }]}>Налаштування</Text>
                        </Pressable>
                    </Link>
                </TabList>
                <TabSlot style={styles.slot} />
            </Tabs>
        );
    }

    return (
        <Tabs style={[styles.narrowRoot, { backgroundColor: theme.background }]}>
            <TabSlot style={styles.slot} />
            <TabList
                style={[
                    styles.bottomBar,
                    {
                        backgroundColor: theme.background,
                        borderTopColor: theme.border,
                        paddingBottom: Math.max(insets.bottom, Spacing.two),
                    },
                ]}>
                {triggers}
            </TabList>
        </Tabs>
    );
}

const styles = StyleSheet.create({
    narrowRoot: {
        flex: 1,
    },
    wideRoot: {
        flex: 1,
        flexDirection: 'row',
    },
    slot: {
        flex: 1,
    },
    bottomBar: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        paddingTop: Spacing.two,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    bottomItem: {
        flex: 1,
        alignItems: 'center',
        gap: 2,
    },
    bottomLabel: {
        fontSize: 11,
        fontFamily: Fonts.bold,
    },
    sidebar: {
        width: SidebarWidth,
        flexDirection: 'column',
        gap: Spacing.one,
        paddingHorizontal: Spacing.three,
        borderRightWidth: StyleSheet.hairlineWidth,
    },
    brand: {
        fontSize: 28,
        fontFamily: Fonts.extrabold,
        paddingHorizontal: Spacing.two,
        marginBottom: Spacing.three,
    },
    sideItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 2,
        borderRadius: Radius.md,
    },
    sideLabel: {
        fontSize: 16,
        fontFamily: Fonts.bold,
    },
    spacer: {
        flex: 1,
    },
});