import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Icon } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import type { MoneyCategory } from '@/features/money/money-repo';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

type Props = {
    visible: boolean;
    title: string;
    categories: MoneyCategory[];
    selectedId: number | null;
    onPick: (category: MoneyCategory) => void;
    onClose: () => void;
};

/** Вікно вибору категорії: список з іконками, вибрана позначена галочкою. */
export function CategoryPickSheet({ visible, title, categories, selectedId, onPick, onClose }: Props) {
    const theme = useTheme();
    return (
        <BottomSheet visible={visible} title={title} onClose={onClose}>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
                {categories.map((category) => {
                    const selected = category.id === selectedId;
                    return (
                        <Pressable
                            key={category.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => {
                                tapHaptic();
                                onPick(category);
                            }}
                            style={({ pressed }) => [
                                styles.item,
                                {
                                    backgroundColor: pressed || selected ? theme.accentSoft : theme.surface,
                                    borderColor: selected ? theme.accent : theme.border,
                                },
                            ]}>
                            <Badge value={category.emoji} size={32} />
                            <Text style={[styles.itemTitle, { color: theme.text }]} numberOfLines={1}>
                                {category.title}
                            </Text>
                            {selected ? <Icon name="check" size={18} color={theme.accent} weight="bold" /> : undefined}
                        </Pressable>
                    );
                })}
            </ScrollView>
        </BottomSheet>
    );
}

const styles = StyleSheet.create({
    list: {
        maxHeight: 420,
    },
    listContent: {
        gap: Spacing.two,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
        padding: Spacing.two,
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    itemTitle: {
        flex: 1,
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
});