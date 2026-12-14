import AsyncStorage from '@react-native-async-storage/async-storage';

import { isEventProposal } from '@/features/calendar/event-proposal';

import type { ChatMessage } from './types';

// Версія в ключі: якщо колись змінимо формат, стара історія просто не підхопиться.
const STORAGE_KEY = 'fill.chat-history.v1';

// Скільки останніх повідомлень зберігати на пристрої.
const MAX_STORED_MESSAGES = 200;

/** Перевіряє збережене повідомлення. Пошкоджені повідомлення відкидаємо. */
function toChatMessage(value: unknown): ChatMessage | null {
    if (typeof value !== 'object' || value === null) return null;
    const m = value as Record<string, unknown>;
    if (
        typeof m.id !== 'string' ||
        (m.role !== 'user' && m.role !== 'fill') ||
        typeof m.text !== 'string' ||
        typeof m.createdAt !== 'number'
    ) {
        return null;
    }
    return {
        id: m.id,
        role: m.role,
        text: m.text,
        createdAt: m.createdAt,
        isError: m.isError === true ? true : undefined,
        eventProposal: isEventProposal(m.eventProposal) ? m.eventProposal : undefined,
    };
}

/** Повертає збережену розмову або null, якщо її немає чи вона пошкоджена. */
export async function loadChatHistory(): Promise<ChatMessage[] | null> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const data: unknown = JSON.parse(raw);
        if (!Array.isArray(data)) return null;
        const messages = data
            .map(toChatMessage)
            .filter((m): m is ChatMessage => m !== null);
        return messages.length > 0 ? messages : null;
    } catch {
        return null;
    }
}

export async function saveChatHistory(messages: ChatMessage[]): Promise<void> {
    await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)),
    );
}

export async function clearChatHistory(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEY);
}