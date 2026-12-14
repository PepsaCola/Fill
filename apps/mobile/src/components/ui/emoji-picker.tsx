import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { settingsText } from '@/components/settings/settings-section';
import { Radius, Spacing } from '@/constants/theme';
import { firstSymbol } from '@/features/goals/goal-progress';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    /** Значки на вибір. */
    presets: string[];
    value: string;
    onChange: (emoji: string) => void;
};

/** Вибір значка: готові варіанти або будь-який свій емодзі з клавіатури. */
export function EmojiPicker({ presets, value, onChange }: Props) {
    const theme = useTheme();
    const custom = presets.includes(value) ? '' : value;

    const typeCustom = (text: string) => {
        // Якщо дописали новий значок після старого, беремо новий.
        const fresh = custom && text.startsWith(custom) ? text.slice(custom.length) : text;
        const symbol = firstSymbol(fresh) || firstSymbol(text);
        // Поле очистили: повертаємося до першого значка зі списку.
        onChange(symbol || presets[0]);
    };

    return (
        <View style={styles.root}>
            <View style={styles.emojis}>
                {presets.map((emoji) => {
                    const selected = emoji === value;
                    return (
                        <Pressable
                            key={emoji}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => {
                                tapHaptic();
                                onChange(emoji);
                            }}
                            style={[
                                styles.button,
                                {
                                    backgroundColor: selected ? theme.accentSoft : theme.background,
                                    borderColor: selected ? theme.accent : theme.border,
                                },
                            ]}>
                            <Text style={styles.emoji}>{emoji}</Text>
                        </Pressable>
                    );
                })}
                {/* Свій значок: будь-який емодзі чи символ з клавіатури. */}
                <TextInput
                    accessibilityLabel="Свій значок"
                    value={custom}
                    onChangeText={typeCustom}
                    placeholder="＋"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={16}
                    selectTextOnFocus
                    style={[
                        styles.button,
                        styles.input,
                        {
                            color: theme.text,
                            backgroundColor: custom ? theme.accentSoft : theme.background,
                            borderColor: custom ? theme.accent : theme.border,
                        },
                    ]}
                />
            </View>
            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Не знайшов потрібного значка? Торкнись «＋» і введи будь-який емодзі.
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        gap: Spacing.two,
    },
    emojis: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    button: {
        width: 44,
        height: 44,
        borderRadius: Radius.md,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    input: {
        fontSize: 22,
        textAlign: 'center',
        padding: 0,
    },
    emoji: {
        fontSize: 22,
    },
});