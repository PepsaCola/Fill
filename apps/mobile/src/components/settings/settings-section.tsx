import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Depth, Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type SectionProps = {
    icon: IconName;
    title: string;
    /** Коротке пояснення під заголовком. */
    description?: string;
    children: ReactNode;
};

/** «Об'ємна» картка-розділ налаштувань зі значком і заголовком. */
export function SettingsSection({ icon, title, description, children }: SectionProps) {
    const theme = useTheme();
    return (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.header}>
                <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
                    <Icon name={icon} size={20} weight="semibold" color={theme.accent} />
                </View>
                <View style={styles.headerText}>
                    <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
                    {description ? (
                        <Text style={[styles.description, { color: theme.textSecondary }]}>{description}</Text>
                    ) : undefined}
                </View>
            </View>
            {children}
        </View>
    );
}

type ToggleRowProps = {
    title: string;
    hint?: string;
    value: boolean;
    disabled?: boolean;
    onChange: (value: boolean) => void;
};

/** Рядок із перемикачем: назва, пояснення і Switch праворуч. */
export function ToggleRow({ title, hint, value, disabled = false, onChange }: ToggleRowProps) {
    const theme = useTheme();
    return (
        <View style={styles.toggleRow}>
            <View style={styles.headerText}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{title}</Text>
                {hint ? <Text style={[styles.description, { color: theme.textSecondary }]}>{hint}</Text> : undefined}
            </View>
            <Switch
                value={value}
                disabled={disabled}
                onValueChange={(next) => {
                    tapHaptic();
                    onChange(next);
                }}
                trackColor={{ true: theme.accent, false: theme.border }}
                thumbColor="#FFFFFF"
                ios_backgroundColor={theme.border}
            />
        </View>
    );
}

type ChipProps = {
    label: string;
    /** Іконка перед підписом. */
    icon?: IconName;
    selected: boolean;
    onPress: () => void;
};

/** Вибір з кількох варіантів: вибраний чіп фіолетовий і «об'ємний». */
export function Chip({ label, icon, selected, onPress }: ChipProps) {
    const theme = useTheme();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={({ pressed }) => [
                styles.chip,
                {
                    backgroundColor: selected ? theme.accent : theme.background,
                    borderColor: selected ? theme.accent : theme.border,
                    borderBottomColor: selected ? theme.accentShadow : theme.border,
                    transform: [{ translateY: pressed ? 2 : 0 }],
                },
            ]}>
            {icon ? (
                <Icon name={icon} size={15} weight="semibold" color={selected ? theme.onAccent : theme.accent} />
            ) : undefined}
            <Text style={[styles.chipText, { color: selected ? theme.onAccent : theme.text }]}>{label}</Text>
        </Pressable>
    );
}

/** Посилання-текст фіолетовим кольором, наприклад «Де взяти ключ →». */
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
    const theme = useTheme();
    return (
        <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <Text style={[styles.link, { color: theme.accent }]}>{label}</Text>
        </Pressable>
    );
}

export const settingsText = StyleSheet.create({
    label: {
        fontFamily: Fonts.bold,
        fontSize: 15,
        marginTop: Spacing.two,
    },
    hint: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    error: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
        lineHeight: 18,
    },
    input: {
        minHeight: 46,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        paddingHorizontal: Spacing.three,
        fontFamily: Fonts.regular,
        fontSize: 16,
    },
});

const styles = StyleSheet.create({
    card: {
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 1.5 + Depth,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        marginBottom: Spacing.one,
    },
    badge: {
        width: 40,
        height: 40,
        borderRadius: Radius.md,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerText: {
        flex: 1,
        gap: 2,
    },
    title: {
        fontFamily: Fonts.extrabold,
        fontSize: 18,
    },
    description: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
    },
    toggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
    },
    rowTitle: {
        fontFamily: Fonts.bold,
        fontSize: 16,
    },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderRadius: Radius.lg,
        borderWidth: 1.5,
        borderBottomWidth: 3,
    },
    chipText: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
    link: {
        fontFamily: Fonts.bold,
        fontSize: 14,
    },
});