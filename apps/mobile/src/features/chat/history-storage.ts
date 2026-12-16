import AsyncStorage from '@react-native-async-storage/async-storage';

import { isEventProposal } from '@/features/calendar/event-proposal';

import type { ChatMessage } from './types';

// Так розмова зберігалася до появи кількох чатів. Тепер чати лежать у базі,
// а звідси стару розмову один раз переносимо в перший чат.
const LEGACY_KEY = 'fill.chat-history.v1';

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

/** Стара розмова з пам'яті пристрою; null, якщо її немає чи вона пошкоджена. */
export async function loadLegacyHistory(): Promise<ChatMessage[] | null> {
    try {
        const raw = await AsyncStorage.getItem(LEGACY_KEY);
        if (!raw) return null;
        const data: unknown = JSON.parse(raw);
        if (!Array.isArray(data)) return null;
        const messages = data.map(toChatMessage).filter((m): m is ChatMessage => m !== null);
        return messages.length > 0 ? messages : null;
    } catch {
        return null;
    }
}

/** Прибирає стару розмову після перенесення в базу. */
export async function clearLegacyHistory(): Promise<void> {
    await AsyncStorage.removeItem(LEGACY_KEY);
}