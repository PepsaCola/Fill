import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    onSend: (text: string) => void;
    disabled?: boolean;
};

export function ChatInput({ onSend, disabled = false }: Props) {
    const theme = useTheme();
    const [text, setText] = useState('');

    const trimmed = text.trim();
    const canSend = trimmed.length > 0 && !disabled;

    function handleSend() {
        if (!canSend) return;
        tapHaptic();
        onSend(trimmed);
        setText('');
    }

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <View style={[styles.field, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <TextInput
                    style={[styles.input, { color: theme.text }]}
                    value={text}
                    onChangeText={setText}
                    placeholder="Напиши Fill…"
                    placeholderTextColor={theme.textSecondary}
                    multiline
                    maxLength={2000}
                />
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Надіслати"
                    onPress={handleSend}
                    disabled={!canSend}
                    style={({ pressed }) => [
                        styles.send,
                        {
                            backgroundColor: canSend ? theme.accent : theme.border,
                            transform: [{ scale: pressed ? 0.92 : 1 }],
                        },
                    ]}>
                    <Icon name="send" size={18} weight="bold" color={canSend ? theme.onAccent : theme.inactive} />
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
    },
    field: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: Spacing.two,
        borderRadius: Radius.xl,
        borderWidth: 1,
        paddingLeft: Spacing.three,
        padding: Spacing.one + 2,
    },
    input: {
        flex: 1,
        minHeight: 36,
        maxHeight: 120,
        paddingTop: 8,
        paddingBottom: 8,
        fontFamily: Fonts.regular,
        fontSize: 16,
    },
    send: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
});