import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    AppState,
    FlatList,
    type NativeScrollEvent,
    type NativeSyntheticEvent,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AiError, type AiSettings, getProvider, isAiConfigured } from '@fill/ai';

import { type ChatChanges, ChatListSheet } from '@/components/chat/chat-list-sheet';
import { calendarLabel } from '@/components/calendar/calendar-options';
import type { EventDecision } from '@/components/chat/event-card';
import { ChatInput } from '@/components/chat/chat-input';
import { MessageBubble } from '@/components/chat/message-bubble';
import { TypingIndicator } from '@/components/chat/typing-indicator';
import { Icon } from '@/components/ui/icon';
import { Fonts, MaxContentWidth, Spacing, WideBreakpoint } from '@/constants/theme';
import { applyEventProposal } from '@/features/calendar/calendar-actions';
import { loadDestination, proposalCalendar, saveDestination } from '@/features/calendar/event-destination';
import {
    type EventAction,
    type EventProposal,
    proposalAction,
} from '@/features/calendar/event-proposal';
import type { CalendarId } from '@/features/calendar/event-store';
import { type PhoneCalendar, listWritableCalendars } from '@/features/calendar/phone-event-store';
import { getPhoneCalendarState } from '@/features/calendar/phone-events';
import {
    type ChatSection,
    type ChatSummary,
    createChat,
    createSection,
    deleteChat,
    deleteEmptyChats,
    deleteSection,
    listChats,
    listSections,
    loadChatMessages,
    moveChat,
    openCurrentChat,
    renameChat,
    renameSection,
    saveChatMessages,
    setCurrentChat,
} from '@/features/chat/chat-repo';
import { type FillReply, getFillReply } from '@/features/chat/fill-reply';
import { createMessage, greetingMessage } from '@/features/chat/messages';
import type { ChatMessage } from '@/features/chat/types';
import { getMorningDigest, isDigestDue } from '@/features/proactive/morning-digest';
import {
    loadMorningSettings,
    localDateKey,
    updateMorningSettings,
} from '@/features/proactive/morning-settings';
import { loadAiSettings } from '@/features/settings/ai-settings-storage';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic, tapHaptic } from '@/lib/haptics';
import { softFade } from '@/lib/motion';

// Список перевернутий: низ розмови — це початок списку (відступ 0).
// Скільки пікселів від низу ще вважається «внизу»: нові повідомлення тоді прокручуються самі.
const BOTTOM_THRESHOLD = 80;
// Від якої відстані від низу з'являється кнопка «вниз».
const SCROLL_BUTTON_THRESHOLD = 300;
// Скільки останніх повідомлень показуємо одразу і скільки дочитуємо, коли гортають угору.
const PAGE_SIZE = 30;

const ACTION_VERB: Record<EventAction, string> = {
    create: 'додати',
    update: 'змінити',
    delete: 'видалити',
};

function describeAi(settings: AiSettings | null): string {
    if (!settings) return '';
    if (!isAiConfigured(settings)) return 'ШІ не налаштовано: відкрий налаштування';
    return `${getProvider(settings.providerId).label} · ${settings.model}`;
}

/** Відповідь Fill у вигляді повідомлень чату: текст і по картці на кожну запропоновану подію. */
function replyToMessages(reply: FillReply): ChatMessage[] {
    if (reply.proposals.length === 0) return [createMessage('fill', reply.text)];
    return reply.proposals.map((eventProposal, index) =>
        createMessage('fill', index === 0 ? reply.text : '', { eventProposal }),
    );
}

/** Календарі телефона, якщо їх показ увімкнено; інакше подію можна додати лише у Fill. */
async function readCalendars(): Promise<PhoneCalendar[]> {
    try {
        return (await getPhoneCalendarState()) === 'on' ? await listWritableCalendars() : [];
    } catch {
        return [];
    }
}

export default function ChatScreen() {
    const theme = useTheme();
    const { width } = useWindowDimensions();
    // На широкому екрані налаштування є в бічній панелі.
    const wide = width >= WideBreakpoint;
    // Який чат відкрито; null — базу не вдалося відкрити, і розмова живе лише в пам'яті.
    const [chatId, setChatId] = useState<number | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [isLoaded, setIsLoaded] = useState(false);
    const [isThinking, setIsThinking] = useState(false);
    const [busyMessageId, setBusyMessageId] = useState<string | null>(null);
    const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
    // Календарі телефона для картки нової події і той, куди додавали востаннє.
    const [calendars, setCalendars] = useState<PhoneCalendar[]>([]);
    const [destination, setDestination] = useState<CalendarId>(null);
    const listRef = useRef<FlatList<ChatMessage>>(null);
    const isDigestRunning = useRef(false);
    // Скільки останніх повідомлень показано; старіші дочитуються під час гортання вгору.
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [showScrollButton, setShowScrollButton] = useState(false);
    // Вікно зі списком чатів, самі чати й секції для нього.
    const [chatsOpen, setChatsOpen] = useState(false);
    const [chats, setChats] = useState<ChatSummary[]>([]);
    const [sections, setSections] = useState<ChatSection[]>([]);

    // Під час запуску відкриваємо чат, у якому були востаннє.
    useEffect(() => {
        let active = true;
        openCurrentChat()
            .then((chat) => {
                if (!active) return;
                setChatId(chat.id);
                setMessages(chat.messages.length > 0 ? chat.messages : [greetingMessage()]);
            })
            .catch(() => {
                if (active) setMessages([greetingMessage()]);
            })
            .finally(() => {
                if (active) setIsLoaded(true);
            });
        return () => {
            active = false;
        };
    }, []);

    // Після кожної зміни зберігаємо нові й змінені повідомлення в базу.
    useEffect(() => {
        if (!isLoaded || chatId === null) return;
        saveChatMessages(chatId, messages).catch(() => {
            // Не вдалося зберегти: розмова лишається в пам'яті, спробуємо при наступній зміні.
        });
    }, [messages, chatId, isLoaded]);

    // Огляд дня: якщо він увімкнений, сьогодні його ще не було і вибраний час уже настав.
    const runDigestIfDue = useCallback(async () => {
        // Перевірку можуть запустити кілька подій одночасно: виконуємо лише одну.
        if (isDigestRunning.current) return;
        isDigestRunning.current = true;
        try {
            const morning = await loadMorningSettings();
            const now = new Date();
            if (!isDigestDue(morning, now)) return;
            const settings = await loadAiSettings();
            if (!isAiConfigured(settings)) return;

            // Позначаємо день одразу, щоб огляд не з'явився двічі.
            await updateMorningSettings({ lastDigestDate: localDateKey(now) });
            setIsThinking(true);
            try {
                const text = await getMorningDigest(settings, now);
                setMessages((prev) => [...prev, createMessage('fill', text)]);
            } catch {
                // Не вдалося: спробуємо наступного разу, коли застосунок відкриють.
                await updateMorningSettings({ lastDigestDate: morning.lastDigestDate }).catch(() => {});
            } finally {
                setIsThinking(false);
            }
        } catch {
            // Не вдалося прочитати налаштування: просто пропускаємо огляд.
        } finally {
            isDigestRunning.current = false;
        }
    }, []);

    // Перевіряємо огляд після завантаження чату і щоразу, коли застосунок повертається на екран.
    useEffect(() => {
        if (!isLoaded) return;
        void runDigestIfDue();
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') void runDigestIfDue();
        });
        return () => subscription.remove();
    }, [isLoaded, runDigestIfDue]);

    useFocusEffect(
        useCallback(() => {
            let active = true;
            loadAiSettings().then((settings) => {
                if (active) setAiSettings(settings);
            });
            // Доступ до календаря могли змінити в налаштуваннях, а останній вибір — на вкладці «Календар».
            Promise.all([readCalendars(), loadDestination()]).then(([list, last]) => {
                if (!active) return;
                setCalendars(list);
                setDestination(last);
            });
            // Повернення з налаштувань: огляд могли щойно ввімкнути.
            if (isLoaded) void runDigestIfDue();
            return () => {
                active = false;
            };
        }, [isLoaded, runDigestIfDue]),
    );

    function scrollToBottom(animated = true) {
        listRef.current?.scrollToOffset({ offset: 0, animated });
    }

    async function handleSend(text: string) {
        // Після власного повідомлення завжди показуємо низ розмови.
        scrollToBottom();
        const history = [...messages, createMessage('user', text)];
        setMessages(history);
        setIsThinking(true);
        try {
            const settings = await loadAiSettings();
            setAiSettings(settings);
            const reply = await getFillReply(settings, history);
            setMessages((prev) => [...prev, ...replyToMessages(reply)]);
        } catch (error) {
            const message =
                error instanceof AiError ? error.message : 'Щось пішло не так. Спробуй ще раз.';
            setMessages((prev) => [...prev, createMessage('fill', message, { isError: true })]);
        } finally {
            setIsThinking(false);
        }
    }

    function updateProposal(messageId: string, changes: Partial<EventProposal>) {
        setMessages((prev) =>
            prev.map((m) =>
                m.id === messageId && m.eventProposal
                    ? { ...m, eventProposal: { ...m.eventProposal, ...changes } }
                    : m,
            ),
        );
    }

    /** Запам'ятовуємо й назву: картка має показати, куди додано, навіть коли календаря вже не буде. */
    function chosenCalendar(calendarId: CalendarId): EventProposal['calendar'] {
        const calendar = calendars.find(({ id }) => id === calendarId);
        return calendar ? { id: calendar.id, label: calendarLabel(calendar) } : null;
    }

    async function handleEventDecision(messageId: string, decision: EventDecision) {
        const proposal = messages.find((m) => m.id === messageId)?.eventProposal;
        if (!proposal || proposal.status !== 'pending' || busyMessageId) return;

        if (decision === 'cancel') {
            updateProposal(messageId, { status: 'cancelled' });
            return;
        }

        setBusyMessageId(messageId);
        try {
            const isNew = proposalAction(proposal) === 'create';
            const calendarId = isNew ? proposalCalendar(proposal, calendars, destination) : null;
            await applyEventProposal(proposal, calendarId);
            updateProposal(messageId, { status: 'added', ...(isNew ? { calendar: chosenCalendar(calendarId) } : {}) });
            // Наступну подію запропонуємо додати туди ж.
            if (isNew && calendars.length > 0) {
                setDestination(calendarId);
                await saveDestination(calendarId).catch(() => {});
            }
            successHaptic();
        } catch (error) {
            const reason = error instanceof Error ? error.message : 'Невідома помилка';
            setMessages((prev) => [
                ...prev,
                createMessage('fill', `Не вдалося ${ACTION_VERB[proposalAction(proposal)]} подію: ${reason}`, {
                    isError: true,
                }),
            ]);
        } finally {
            setBusyMessageId(null);
        }
    }

    /** Показує чат: його повідомлення або привітання, якщо він порожній. */
    function showChat(id: number | null, chatMessages: ChatMessage[]) {
        setChatId(id);
        setMessages(chatMessages.length > 0 ? chatMessages : [greetingMessage()]);
        setVisibleCount(PAGE_SIZE);
        setShowScrollButton(false);
    }

    /** Створює порожній чат і відкриває його. */
    async function startFreshChat() {
        let id: number | null = null;
        try {
            id = await createChat();
            await setCurrentChat(id);
        } catch {
            // Базу не вдалося відкрити: новий чат житиме лише в пам'яті.
        }
        showChat(id, []);
    }

    // Новий чат: попередній лишається збереженим.
    async function handleNewChat() {
        setChatsOpen(false);
        // У цьому чаті ще нічого не писали: він і так новий.
        if (!messages.some((m) => m.role === 'user')) {
            scrollToBottom();
            return;
        }
        tapHaptic();
        await startFreshChat();
    }

    async function refreshChats() {
        try {
            const [chatList, sectionList] = await Promise.all([listChats(), listSections()]);
            setChats(chatList);
            setSections(sectionList);
        } catch {
            setChats([]);
            setSections([]);
        }
    }

    async function openChatList() {
        tapHaptic();
        // Порожні чати, у яких нічого не написали, у списку не потрібні.
        await deleteEmptyChats(chatId).catch(() => {});
        await refreshChats();
        setChatsOpen(true);
    }

    async function handleOpenChat(id: number) {
        setChatsOpen(false);
        if (id === chatId) return;
        try {
            const loaded = await loadChatMessages(id);
            await setCurrentChat(id);
            showChat(id, loaded);
        } catch {
            // Не вдалося відкрити: лишаємося в поточному чаті.
        }
    }

    async function handleUpdateChat(id: number, changes: ChatChanges) {
        try {
            if (changes.title !== null) await renameChat(id, changes.title);
            await moveChat(id, changes.sectionId);
        } catch {
            // Не вдалося зберегти: список покаже, як є насправді.
        }
        await refreshChats();
    }

    async function handleSaveSection(section: ChatSection | null, title: string) {
        try {
            if (section) await renameSection(section.id, title);
            else await createSection(title);
            successHaptic();
        } catch {
            // Не вдалося зберегти: список покаже, як є насправді.
        }
        await refreshChats();
    }

    async function handleDeleteSection(sectionId: number) {
        await deleteSection(sectionId).catch(() => {});
        await refreshChats();
    }

    async function handleDeleteChat(id: number) {
        try {
            await deleteChat(id);
        } catch {
            await refreshChats();
            return;
        }
        // Видалили відкритий чат: переходимо в найсвіжіший з решти або в новий.
        if (id === chatId) {
            const rest = await listChats().catch(() => [] as ChatSummary[]);
            const next = rest[0];
            if (next) {
                const loaded = await loadChatMessages(next.id).catch(() => [] as ChatMessage[]);
                await setCurrentChat(next.id).catch(() => {});
                showChat(next.id, loaded);
            } else {
                await startFreshChat();
            }
        }
        await refreshChats();
    }

    // Кнопка «вниз» з'являється, коли користувач відгортав угору історію.
    function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
        const show = event.nativeEvent.contentOffset.y > SCROLL_BUTTON_THRESHOLD;
        setShowScrollButton((prev) => (prev === show ? prev : show));
    }

    // Список перевернутий, тож найновіше повідомлення йде першим.
    const visibleMessages = useMemo(() => messages.slice(-visibleCount).reverse(), [messages, visibleCount]);
    const hasOlder = messages.length > visibleCount;

    const isBusy = !isLoaded || isThinking || busyMessageId !== null;

    return (
        <SafeAreaView
            style={[styles.safeArea, { backgroundColor: theme.background }]}
            // Знизу відступ дає панель вкладок; на широкому екрані її немає.
            edges={wide ? ['top', 'bottom'] : ['top']}>
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <View style={styles.content}>
                    <View style={[styles.header, { borderBottomColor: theme.border }]}>
                        <View style={styles.flex}>
                            <Text style={[styles.title, { color: theme.text }]}>{wide ? 'Чат' : 'Fill'}</Text>
                            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                                {describeAi(aiSettings)}
                            </Text>
                        </View>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Усі чати"
                            hitSlop={12}
                            disabled={isBusy}
                            onPress={() => void openChatList()}
                            style={({ pressed }) => [
                                styles.headerButton,
                                { backgroundColor: theme.surface, opacity: isBusy ? 0.4 : pressed ? 0.6 : 1 },
                            ]}>
                            <Icon name="chat" size={20} color={theme.accent} />
                        </Pressable>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Новий чат"
                            hitSlop={12}
                            disabled={isBusy}
                            onPress={handleNewChat}
                            style={({ pressed }) => [
                                styles.headerButton,
                                { backgroundColor: theme.surface, opacity: isBusy ? 0.4 : pressed ? 0.6 : 1 },
                            ]}>
                            <Icon name="newChat" size={20} color={theme.accent} />
                        </Pressable>
                        {wide ? undefined : (
                            <Link href="/settings" asChild>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel="Налаштування"
                                    hitSlop={12}
                                    style={({ pressed }) => [
                                        styles.headerButton,
                                        { backgroundColor: theme.surface, opacity: pressed ? 0.6 : 1 },
                                    ]}>
                                    <Icon name="settings" size={20} color={theme.accent} />
                                </Pressable>
                            </Link>
                        )}
                    </View>

                    {isLoaded ? (
                        <View style={styles.flex}>
                            <FlatList
                                ref={listRef}
                                style={styles.flex}
                                // Перевернутий список одразу відкривається внизу розмови.
                                inverted
                                data={visibleMessages}
                                keyExtractor={(item) => item.id}
                                renderItem={({ item }) => (
                                    <MessageBubble
                                        message={item}
                                        busyMessageId={busyMessageId}
                                        onEventDecision={isThinking ? undefined : handleEventDecision}
                                        calendars={calendars}
                                        destination={destination}
                                        onPickCalendar={(messageId, calendarId) =>
                                            updateProposal(messageId, { calendar: chosenCalendar(calendarId) })
                                        }
                                    />
                                )}
                                extraData={[busyMessageId, isThinking, calendars, destination]}
                                contentContainerStyle={styles.listContent}
                                keyboardShouldPersistTaps="handled"
                                onScroll={handleScroll}
                                scrollEventThrottle={100}
                                // Біля низу нові повідомлення видно одразу; якщо читають історію, місце не стрибає.
                                maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: BOTTOM_THRESHOLD }}
                                // Угорі історії дочитуємо старіші повідомлення.
                                onEndReached={() => {
                                    if (hasOlder) setVisibleCount((count) => count + PAGE_SIZE);
                                }}
                                onEndReachedThreshold={0.5}
                                initialNumToRender={15}
                                // У перевернутому списку «заголовок» стоїть унизу, під останнім повідомленням.
                                ListHeaderComponent={isThinking ? <TypingIndicator /> : undefined}
                                ListFooterComponent={
                                    hasOlder ? <ActivityIndicator style={styles.older} color={theme.textSecondary} /> : undefined
                                }
                            />
                            {showScrollButton ? (
                                <Animated.View entering={softFade()} style={styles.scrollButtonWrap}>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel="До останніх повідомлень"
                                        hitSlop={8}
                                        onPress={() => {
                                            tapHaptic();
                                            scrollToBottom();
                                        }}
                                        style={({ pressed }) => [
                                            styles.scrollButton,
                                            {
                                                backgroundColor: theme.surface,
                                                borderColor: theme.border,
                                                opacity: pressed ? 0.7 : 1,
                                            },
                                        ]}>
                                        <Icon name="down" size={20} weight="semibold" color={theme.accent} />
                                    </Pressable>
                                </Animated.View>
                            ) : undefined}
                        </View>
                    ) : (
                        <View style={[styles.flex, styles.center]}>
                            <ActivityIndicator color={theme.accent} />
                        </View>
                    )}

                    <ChatInput onSend={handleSend} disabled={isBusy} />
                </View>
            </KeyboardAvoidingView>

            <ChatListSheet
                visible={chatsOpen}
                chats={chats}
                sections={sections}
                currentId={chatId}
                onOpen={(id) => void handleOpenChat(id)}
                onNew={() => void handleNewChat()}
                onUpdateChat={(id, changes) => void handleUpdateChat(id, changes)}
                onDeleteChat={(id) => void handleDeleteChat(id)}
                onSaveSection={(section, title) => void handleSaveSection(section, title)}
                onDeleteSection={(id) => void handleDeleteSection(id)}
                onClose={() => setChatsOpen(false)}
            />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
    },
    flex: {
        flex: 1,
    },
    center: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    content: {
        flex: 1,
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        paddingHorizontal: Spacing.three,
        paddingVertical: Spacing.two,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    title: {
        fontSize: 30,
        fontFamily: Fonts.extrabold,
    },
    subtitle: {
        fontFamily: Fonts.regular,
        fontSize: 13,
    },
    headerButton: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    listContent: {
        padding: Spacing.three,
    },
    older: {
        paddingVertical: Spacing.three,
    },
    scrollButtonWrap: {
        position: 'absolute',
        right: Spacing.three,
        bottom: Spacing.three,
    },
    scrollButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 4,
    },
});