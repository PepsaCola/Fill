import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { Icon, type IconName } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { confirmAction } from '@/features/chat/confirm';
import {
    MAX_MEMORIES,
    MAX_MEMORY_LENGTH,
    type Memory,
    addMemory,
    clearMemories,
    deleteMemory,
    listMemories,
    updateMemory,
} from '@/features/memory/memory-repo';
import { type MemorySettings, loadMemorySettings, updateMemorySettings } from '@/features/memory/memory-settings';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic } from '@/lib/haptics';

import { ToggleRow, settingsText } from './settings-section';

/** Пам'ять Fill: що він знає про користувача з розмов. Можна додати, виправити, видалити чи вимкнути. */
export function MemorySection() {
    const theme = useTheme();
    const [settings, setSettings] = useState<MemorySettings | null>(null);
    const [memories, setMemories] = useState<Memory[]>([]);
    const [draft, setDraft] = useState('');
    const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        Promise.all([loadMemorySettings(), listMemories().catch(() => [])]).then(([s, list]) => {
            if (!active) return;
            setSettings(s);
            setMemories(list);
        });
        return () => {
            active = false;
        };
    }, []);

    // Виконує зміну й перечитує список, не даючи натиснути щось інше, поки вона триває.
    const withBusy = async (action: () => Promise<string | null | void>) => {
        setIsBusy(true);
        setError(null);
        try {
            const problem = await action();
            if (problem) setError(problem);
            setMemories(await listMemories());
        } catch {
            setError('Не вдалося змінити пам’ять: база на пристрої недоступна.');
        } finally {
            setIsBusy(false);
        }
    };

    const add = () =>
        void withBusy(async () => {
            const result = await addMemory(draft);
            if (result.status === 'added' || result.status === 'duplicate') setDraft('');
            if (result.status === 'full') return `Більше ${MAX_MEMORIES} фактів не вміщається. Прибери зайве.`;
            if (result.status === 'duplicate') return 'Такий факт уже є.';
            return null;
        });

    const saveEdit = () => {
        if (!editing) return;
        const { id, text } = editing;
        void withBusy(async () => {
            const ok = await updateMemory(id, text);
            setEditing(null);
            return ok ? null : 'Порожній факт не збережено.';
        });
    };

    const remove = (id: number) =>
        void withBusy(async () => {
            await deleteMemory(id);
            if (editing?.id === id) setEditing(null);
        });

    const clearAll = async () => {
        const ok = await confirmAction({
            title: 'Очистити пам’ять?',
            message: 'Fill забуде все, що записано про тебе. Повернути це не вийде.',
            confirmText: 'Очистити',
        });
        if (!ok) return;
        void withBusy(async () => {
            await clearMemories();
            setEditing(null);
        });
    };

    const toggle = (enabled: boolean) =>
        void withBusy(async () => {
            setSettings(await updateMemorySettings({ enabled }));
        });

    if (!settings) return null;

    const inputStyle = [
        settingsText.input,
        { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
    ];

    return (
        <View style={styles.container}>
            <ToggleRow
                title="Fill може запам’ятовувати"
                hint={
                    settings.enabled
                        ? 'Fill сам записує важливе з розмов і бачить це в усіх чатах. Під відповіддю видно, що саме він запам’ятав.'
                        : 'Пам’ять вимкнена: Fill не бачить цих фактів і не записує нових. Список нижче зберігається.'
                }
                value={settings.enabled}
                disabled={isBusy}
                onChange={toggle}
            />

            <View style={styles.addRow}>
                <TextInput
                    style={[inputStyle, styles.addInput]}
                    value={draft}
                    onChangeText={setDraft}
                    placeholder="Наприклад: працюю з 9 до 18"
                    placeholderTextColor={theme.textSecondary}
                    maxLength={MAX_MEMORY_LENGTH}
                    returnKeyType="done"
                    onSubmitEditing={() => {
                        if (draft.trim()) add();
                    }}
                />
                <Button3D title="Додати" icon="add" disabled={isBusy || !draft.trim()} onPress={add} />
            </View>

            {memories.length === 0 ? (
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Поки нічого не записано. Розкажи Fill про себе в чаті або додай факт тут.
                </Text>
            ) : (
                <View style={[styles.list, { borderColor: theme.border }]}>
                    {memories.map((memory, index) => {
                        const isEditing = editing?.id === memory.id;
                        return (
                            <View
                                key={memory.id}
                                style={[
                                    styles.item,
                                    index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
                                ]}>
                                {isEditing ? (
                                    <TextInput
                                        style={[inputStyle, styles.editInput]}
                                        value={editing.text}
                                        onChangeText={(text) => setEditing({ id: memory.id, text })}
                                        maxLength={MAX_MEMORY_LENGTH}
                                        multiline
                                        autoFocus
                                    />
                                ) : (
                                    <Text style={[styles.itemText, { color: theme.text }]}>{memory.text}</Text>
                                )}
                                {isEditing ? (
                                    <>
                                        <IconButton icon="check" label="Зберегти" disabled={isBusy} onPress={saveEdit} />
                                        <IconButton
                                            icon="undo"
                                            label="Скасувати зміни"
                                            disabled={isBusy}
                                            onPress={() => setEditing(null)}
                                        />
                                    </>
                                ) : (
                                    <>
                                        <IconButton
                                            icon="edit"
                                            label={`Змінити: ${memory.text}`}
                                            disabled={isBusy}
                                            onPress={() => setEditing({ id: memory.id, text: memory.text })}
                                        />
                                        <IconButton
                                            icon="trash"
                                            label={`Видалити: ${memory.text}`}
                                            danger
                                            disabled={isBusy}
                                            onPress={() => remove(memory.id)}
                                        />
                                    </>
                                )}
                            </View>
                        );
                    })}
                </View>
            )}

            {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}

            {memories.length > 0 ? (
                <View style={styles.footer}>
                    <Text style={[settingsText.hint, styles.count, { color: theme.textSecondary }]}>
                        {memories.length} з {MAX_MEMORIES} фактів
                    </Text>
                    <Button3D title="Очистити все" variant="secondary" disabled={isBusy} onPress={() => void clearAll()} />
                </View>
            ) : undefined}

            <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                Пам’ять зберігається лише на цьому пристрої. Щоб Fill щось забув, можна також написати йому в чаті.
            </Text>
        </View>
    );
}

type IconButtonProps = {
    icon: IconName;
    label: string;
    danger?: boolean;
    disabled: boolean;
    onPress: () => void;
};

function IconButton({ icon, label, danger = false, disabled, onPress }: IconButtonProps) {
    const theme = useTheme();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            disabled={disabled}
            hitSlop={6}
            onPress={() => {
                tapHaptic();
                onPress();
            }}
            style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}>
            <Icon name={icon} size={18} weight="semibold" color={danger ? theme.danger : theme.textSecondary} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: Spacing.two,
    },
    addRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        marginTop: Spacing.two,
    },
    addInput: {
        flex: 1,
        // У браузері поле має власну найменшу ширину й на вузькому екрані виштовхувало б кнопку за край.
        minWidth: 0,
    },
    list: {
        borderRadius: Radius.md,
        borderWidth: 1.5,
        paddingHorizontal: Spacing.three,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingVertical: Spacing.two,
    },
    itemText: {
        flex: 1,
        fontFamily: Fonts.regular,
        fontSize: 15,
        lineHeight: 21,
    },
    editInput: {
        flex: 1,
        minWidth: 0,
        paddingVertical: Spacing.two,
    },
    iconButton: {
        width: 32,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    footer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.two,
    },
    count: {
        flex: 1,
    },
});