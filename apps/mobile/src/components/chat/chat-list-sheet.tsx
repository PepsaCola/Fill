import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { Chip, settingsText } from '@/components/settings/settings-section';
import { BottomSheet, SheetButtons } from '@/components/ui/bottom-sheet';
import { Button3D } from '@/components/ui/button-3d';
import { Icon } from '@/components/ui/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { type ChatSection, type ChatSummary, MAX_CHAT_TITLE, MAX_SECTION_TITLE } from '@/features/chat/chat-repo';
import { useTheme } from '@/hooks/use-theme';
import { tapHaptic, warningHaptic } from '@/lib/haptics';

/** Що змінити в чаті: назву (null — лишити як є) і секцію (null — «Недавні»). */
export type ChatChanges = { title: string | null; sectionId: number | null };

type Props = {
    visible: boolean;
    chats: ChatSummary[];
    sections: ChatSection[];
    /** Який чат відкрито зараз. */
    currentId: number | null;
    onOpen: (chatId: number) => void;
    onNew: () => void;
    onUpdateChat: (chatId: number, changes: ChatChanges) => void;
    onDeleteChat: (chatId: number) => void;
    /** Нова секція (section = null) або нова назва наявної. */
    onSaveSection: (section: ChatSection | null, title: string) => void;
    onDeleteSection: (sectionId: number) => void;
    onClose: () => void;
};

/** Що показує вікно: список, зміну чату чи зміну секції. */
type Screen =
    | { kind: 'list' }
    | { kind: 'chat'; chat: ChatSummary }
    | { kind: 'section'; section: ChatSection | null };

/** Група в списку: секція або «Недавні» (чати без секції). */
type Group = { key: string; section: ChatSection | null; title: string; chats: ChatSummary[] };

/** Назва чату для показу: якщо в ньому ще нічого не писали — «Новий чат». */
export function chatTitle(chat: ChatSummary): string {
    return chat.title ?? 'Новий чат';
}

/** Коли чат змінювали: «14:30» сьогодні, «вчора», «12 груд.», для давніх — із роком. */
function describeWhen(ms: number, now: Date = new Date()): string {
    const date = new Date(ms);
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
    }
    if (date.toDateString() === yesterday.toDateString()) return 'вчора';
    return date.toLocaleDateString('uk-UA', {
        day: 'numeric',
        month: 'short',
        year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    });
}

/** Секції по черзі, а наприкінці «Недавні» — чати, які ні в яку секцію не складені. */
function groupChats(chats: ChatSummary[], sections: ChatSection[]): Group[] {
    const known = new Set(sections.map((section) => section.id));
    return [
        ...sections.map((section) => ({
            key: `section-${section.id}`,
            section,
            title: section.title,
            chats: chats.filter((chat) => chat.sectionId === section.id),
        })),
        {
            key: 'recent',
            section: null,
            title: 'Недавні',
            chats: chats.filter((chat) => chat.sectionId === null || !known.has(chat.sectionId)),
        },
    ];
}

/** Вікно зі списком чатів: секції, «Недавні», новий чат і зміни. */
export function ChatListSheet(props: Props) {
    return (
        <BottomSheet visible={props.visible} title="Чати" onClose={props.onClose}>
            <ChatListBody {...props} />
        </BottomSheet>
    );
}

function ChatListBody(props: Omit<Props, 'visible'>) {
    const { chats, sections, currentId, onOpen, onNew, onClose } = props;
    const theme = useTheme();
    const { height } = useWindowDimensions();
    const [screen, setScreen] = useState<Screen>({ kind: 'list' });
    // Згорнуті групи: показуємо лише заголовок.
    const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
    const back = () => setScreen({ kind: 'list' });

    if (screen.kind === 'chat') {
        return (
            <ChatEditor
                key={screen.chat.id}
                chat={screen.chat}
                sections={sections}
                onSave={(changes) => {
                    props.onUpdateChat(screen.chat.id, changes);
                    back();
                }}
                onDelete={() => {
                    props.onDeleteChat(screen.chat.id);
                    back();
                }}
                onBack={back}
            />
        );
    }

    if (screen.kind === 'section') {
        return (
            <SectionEditor
                key={screen.section?.id ?? 'new'}
                section={screen.section}
                onSave={(title) => {
                    props.onSaveSection(screen.section, title);
                    back();
                }}
                onDelete={(sectionId) => {
                    props.onDeleteSection(sectionId);
                    back();
                }}
                onBack={back}
            />
        );
    }

    const toggle = (key: string) => {
        tapHaptic();
        setCollapsed((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    return (
        <>
            <View style={styles.topButtons}>
                <Button3D flex icon="newChat" title="Новий чат" variant="primary" onPress={onNew} />
                <Button3D
                    flex
                    icon="add"
                    title="Секція"
                    variant="secondary"
                    onPress={() => setScreen({ kind: 'section', section: null })}
                />
            </View>
            <ScrollView style={{ maxHeight: height * 0.55 }} contentContainerStyle={styles.list}>
                {groupChats(chats, sections).map((group) => {
                    const isCollapsed = collapsed.has(group.key);
                    const section = group.section;
                    return (
                        <View key={group.key} style={styles.group}>
                            <View style={styles.groupHeader}>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityState={{ expanded: !isCollapsed }}
                                    accessibilityLabel={`${group.title}, чатів: ${group.chats.length}`}
                                    onPress={() => toggle(group.key)}
                                    style={({ pressed }) => [styles.groupToggle, { opacity: pressed ? 0.6 : 1 }]}>
                                    <Icon
                                        name={isCollapsed ? 'chevronRight' : 'chevronDown'}
                                        size={14}
                                        weight="semibold"
                                        color={theme.textSecondary}
                                    />
                                    <Icon name={section ? 'folder' : 'recent'} size={17} color={theme.accent} />
                                    <Text style={[styles.groupTitle, { color: theme.text }]} numberOfLines={1}>
                                        {group.title}
                                    </Text>
                                    <Text style={[styles.groupCount, { color: theme.textSecondary }]}>
                                        {group.chats.length}
                                    </Text>
                                </Pressable>
                                {section ? (
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={`Змінити секцію «${section.title}»`}
                                        hitSlop={8}
                                        onPress={() => {
                                            tapHaptic();
                                            setScreen({ kind: 'section', section });
                                        }}
                                        style={({ pressed }) => [styles.editButton, { opacity: pressed ? 0.5 : 1 }]}>
                                        <Icon name="edit" size={16} color={theme.textSecondary} />
                                    </Pressable>
                                ) : undefined}
                            </View>

                            {isCollapsed ? undefined : group.chats.length === 0 ? (
                                <Text style={[styles.empty, { color: theme.textSecondary }]}>
                                    {section
                                        ? 'Порожньо. Щоб перенести сюди чат, торкнись олівця біля нього.'
                                        : 'Тут з’являтимуться нові розмови.'}
                                </Text>
                            ) : (
                                group.chats.map((chat) => (
                                    <ChatRow
                                        key={chat.id}
                                        chat={chat}
                                        current={chat.id === currentId}
                                        onOpen={() => onOpen(chat.id)}
                                        onEdit={() => setScreen({ kind: 'chat', chat })}
                                    />
                                ))
                            )}
                        </View>
                    );
                })}
            </ScrollView>
            <Button3D title="Закрити" variant="secondary" onPress={onClose} />
        </>
    );
}

function ChatRow({
                     chat,
                     current,
                     onOpen,
                     onEdit,
                 }: {
    chat: ChatSummary;
    current: boolean;
    onOpen: () => void;
    onEdit: () => void;
}) {
    const theme = useTheme();
    return (
        <View
            style={[
                styles.row,
                {
                    backgroundColor: current ? theme.accentSoft : theme.surface,
                    borderColor: current ? theme.accent : theme.border,
                },
            ]}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${chatTitle(chat)}${current ? ', відкритий зараз' : ''}`}
                accessibilityHint="Утримуй, щоб перейменувати, перенести в секцію чи видалити"
                onPress={() => {
                    tapHaptic();
                    onOpen();
                }}
                onLongPress={() => {
                    warningHaptic();
                    onEdit();
                }}
                style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.6 : 1 }]}>
                <Text style={[styles.rowTitle, { color: current ? theme.accent : theme.text }]} numberOfLines={1}>
                    {chatTitle(chat)}
                </Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                    {current ? 'Відкритий зараз · ' : ''}
                    {describeWhen(chat.updatedAt)}
                </Text>
            </Pressable>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Змінити чат «${chatTitle(chat)}»`}
                hitSlop={8}
                onPress={() => {
                    tapHaptic();
                    onEdit();
                }}
                style={({ pressed }) => [styles.editButton, { opacity: pressed ? 0.5 : 1 }]}>
                <Icon name="edit" size={18} color={theme.textSecondary} />
            </Pressable>
        </View>
    );
}

/** Кнопка видалення у два натискання, щоб не видалити випадково. */
function DeleteButton({ title, confirmTitle, onDelete }: { title: string; confirmTitle: string; onDelete: () => void }) {
    const [confirm, setConfirm] = useState(false);
    return (
        <Button3D
            title={confirm ? confirmTitle : title}
            variant={confirm ? 'danger' : 'secondary'}
            onPress={() => {
                if (confirm) {
                    onDelete();
                } else {
                    warningHaptic();
                    setConfirm(true);
                }
            }}
        />
    );
}

function ChatEditor({
                        chat,
                        sections,
                        onSave,
                        onDelete,
                        onBack,
                    }: {
    chat: ChatSummary;
    sections: ChatSection[];
    onSave: (changes: ChatChanges) => void;
    onDelete: () => void;
    onBack: () => void;
}) {
    const theme = useTheme();
    const [name, setName] = useState(chat.title ?? '');
    const [sectionId, setSectionId] = useState<number | null>(
        sections.some((section) => section.id === chat.sectionId) ? chat.sectionId : null,
    );

    // Порожня назва — лишаємо стару.
    const save = () => onSave({ title: name.trim() ? name : null, sectionId });

    return (
        <>
            <Text style={[settingsText.label, { color: theme.text }]}>Назва чату</Text>
            <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Наприклад, «План на тиждень»"
                placeholderTextColor={theme.textSecondary}
                maxLength={MAX_CHAT_TITLE}
                returnKeyType="done"
                onSubmitEditing={save}
                style={[
                    settingsText.input,
                    { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                ]}
            />

            <Text style={[settingsText.label, { color: theme.text }]}>Секція</Text>
            <View style={styles.chips}>
                <Chip icon="recent" label="Недавні" selected={sectionId === null} onPress={() => setSectionId(null)} />
                {sections.map((section) => (
                    <Chip
                        key={section.id}
                        icon="folder"
                        label={section.title}
                        selected={sectionId === section.id}
                        onPress={() => setSectionId(section.id)}
                    />
                ))}
            </View>
            {sections.length === 0 ? (
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Секцій поки немає: створи її кнопкою «Секція» у списку чатів.
                </Text>
            ) : undefined}

            <SheetButtons onConfirm={save} onClose={onBack} />

            <DeleteButton title="Видалити чат" confirmTitle="Точно видалити? Натисни ще раз" onDelete={onDelete} />
            <Text style={[styles.note, { color: theme.textSecondary }]}>
                Розмову буде видалено з цього пристрою назавжди. Задачі, цілі й фінансові записи, які Fill створив у ній, лишаться.
            </Text>
        </>
    );
}

function SectionEditor({
                           section,
                           onSave,
                           onDelete,
                           onBack,
                       }: {
    section: ChatSection | null;
    onSave: (title: string) => void;
    onDelete: (sectionId: number) => void;
    onBack: () => void;
}) {
    const theme = useTheme();
    const [name, setName] = useState(section?.title ?? '');
    const [error, setError] = useState<string | null>(null);

    const save = () => {
        if (!name.trim()) {
            setError('Напиши назву секції.');
            return;
        }
        onSave(name);
    };

    return (
        <>
            <Text style={[settingsText.label, { color: theme.text }]}>
                {section ? 'Назва секції' : 'Нова секція'}
            </Text>
            <TextInput
                value={name}
                onChangeText={(text) => {
                    setName(text);
                    setError(null);
                }}
                placeholder="Наприклад, «Робота» чи «Навчання»"
                placeholderTextColor={theme.textSecondary}
                maxLength={MAX_SECTION_TITLE}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={save}
                style={[
                    settingsText.input,
                    { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                ]}
            />
            {error ? <Text style={[settingsText.error, { color: theme.danger }]}>{error}</Text> : undefined}
            {section ? undefined : (
                <Text style={[settingsText.hint, { color: theme.textSecondary }]}>
                    Щоб покласти чат у секцію, торкнись олівця біля чату й вибери її.
                </Text>
            )}

            <SheetButtons onConfirm={save} onClose={onBack} />

            {section ? (
                <>
                    <DeleteButton
                        title="Видалити секцію"
                        confirmTitle="Точно видалити? Натисни ще раз"
                        onDelete={() => onDelete(section.id)}
                    />
                    <Text style={[styles.note, { color: theme.textSecondary }]}>
                        Чати із секції не видаляться, а перейдуть у «Недавні».
                    </Text>
                </>
            ) : undefined}
        </>
    );
}

const styles = StyleSheet.create({
    topButtons: {
        flexDirection: 'row',
        gap: Spacing.two,
    },
    list: {
        gap: Spacing.three,
        paddingVertical: Spacing.one,
    },
    group: {
        gap: Spacing.two,
    },
    groupHeader: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    groupToggle: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingVertical: Spacing.one,
    },
    groupTitle: {
        flexShrink: 1,
        fontFamily: Fonts.extrabold,
        fontSize: 15,
    },
    groupCount: {
        fontFamily: Fonts.semibold,
        fontSize: 13,
    },
    empty: {
        fontFamily: Fonts.regular,
        fontSize: 13,
        lineHeight: 18,
        paddingLeft: 14 + 17 + Spacing.two * 2,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: Radius.md,
        borderWidth: 1.5,
    },
    rowMain: {
        flex: 1,
        gap: 2,
        paddingVertical: Spacing.two + 2,
        paddingLeft: Spacing.three,
    },
    rowTitle: {
        fontFamily: Fonts.bold,
        fontSize: 15,
    },
    rowMeta: {
        fontFamily: Fonts.regular,
        fontSize: 12,
    },
    editButton: {
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two + 2,
    },
    chips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: Spacing.two,
    },
    note: {
        fontFamily: Fonts.regular,
        fontSize: 12,
        lineHeight: 17,
        textAlign: 'center',
    },
});