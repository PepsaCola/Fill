import AsyncStorage from '@react-native-async-storage/async-storage';

import { isEventProposal } from '@/features/calendar/event-proposal';
import { getDatabase } from '@/features/db/database';

import { clearLegacyHistory, loadLegacyHistory } from './history-storage';
import type { ChatMessage } from './types';

// Який чат відкрито зараз: щоб після перезапуску повернутися в нього.
const CURRENT_CHAT_KEY = 'fill.current-chat.v1';
// Найдовша назва чату; довше — обрізаємо з «…».
export const MAX_CHAT_TITLE = 40;
// Найдовша назва секції.
export const MAX_SECTION_TITLE = 30;

export type ChatSummary = {
    id: number;
    /** Назва; null — у чаті ще нічого не писали. */
    title: string | null;
    /** Секція; null — чат у «Недавніх». */
    sectionId: number | null;
    createdAt: number;
    updatedAt: number;
};

/** Секція, у яку можна складати чати. */
export type ChatSection = {
    id: number;
    title: string;
};

/** Назва в один рядок без зайвих пробілів, не довша за max. */
function cleanTitle(title: string, max: number): string {
    return title.replace(/\s+/g, ' ').trim().slice(0, max);
}

type MessageRow = {
    id: string;
    role: string;
    text: string;
    created_at: number;
    is_error: number;
    event_proposal: string | null;
};

function rowToMessage(row: MessageRow): ChatMessage | null {
    if (row.role !== 'user' && row.role !== 'fill') return null;
    let eventProposal: ChatMessage['eventProposal'];
    if (row.event_proposal) {
        try {
            const parsed: unknown = JSON.parse(row.event_proposal);
            if (isEventProposal(parsed)) eventProposal = parsed;
        } catch {
            // Пошкоджена картка: показуємо повідомлення без неї.
        }
    }
    return {
        id: row.id,
        role: row.role,
        text: row.text,
        createdAt: row.created_at,
        isError: row.is_error ? true : undefined,
        eventProposal,
    };
}

// Як кожне повідомлення збережено востаннє: записуємо в базу лише нові й змінені.
const savedSnapshots = new Map<string, string>();

function snapshot(message: ChatMessage): string {
    return JSON.stringify([message.text, message.isError === true, message.eventProposal ?? null]);
}

/** Назва чату з першого повідомлення: один рядок, не довше MAX_CHAT_TITLE. */
export function titleFromText(text: string): string | null {
    const line = text.replace(/\s+/g, ' ').trim();
    if (!line) return null;
    return line.length > MAX_CHAT_TITLE ? `${line.slice(0, MAX_CHAT_TITLE - 1).trimEnd()}…` : line;
}

/** Усі чати, від останнього зміненого. */
export async function listChats(): Promise<ChatSummary[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
        id: number;
        title: string | null;
        section_id: number | null;
        created_at: number;
        updated_at: number;
    }>('SELECT id, title, section_id, created_at, updated_at FROM chats ORDER BY updated_at DESC, id DESC');
    return rows.map((row) => ({
        id: row.id,
        title: row.title,
        sectionId: row.section_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    }));
}

/** Секції в тому порядку, як їх створювали. */
export async function listSections(): Promise<ChatSection[]> {
    const db = await getDatabase();
    return db.getAllAsync<ChatSection>('SELECT id, title FROM chat_sections ORDER BY sort_order, id');
}

/**
 * Додає секцію в кінець списку. Якщо секція з такою назвою вже є, нову не створює,
 * а повертає наявну. null — порожня назва.
 */
export async function createSection(title: string): Promise<number | null> {
    const clean = cleanTitle(title, MAX_SECTION_TITLE);
    if (!clean) return null;
    const existing = (await listSections()).find(
        (section) => section.title.toLocaleLowerCase('uk-UA') === clean.toLocaleLowerCase('uk-UA'),
    );
    if (existing) return existing.id;
    const db = await getDatabase();
    const last = await db.getFirstAsync<{ next: number | null }>('SELECT MAX(sort_order) + 1 AS next FROM chat_sections');
    const result = await db.runAsync(
        'INSERT INTO chat_sections (title, sort_order, created_at) VALUES (?, ?, ?)',
        clean,
        last?.next ?? 0,
        Date.now(),
    );
    return result.lastInsertRowId;
}

export async function renameSection(sectionId: number, title: string): Promise<void> {
    const clean = cleanTitle(title, MAX_SECTION_TITLE);
    if (!clean) return;
    const db = await getDatabase();
    await db.runAsync('UPDATE chat_sections SET title = ? WHERE id = ?', clean, sectionId);
}

/** Видаляє секцію; її чати не видаляються, а переходять у «Недавні». */
export async function deleteSection(sectionId: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE chats SET section_id = NULL WHERE section_id = ?', sectionId);
    await db.runAsync('DELETE FROM chat_sections WHERE id = ?', sectionId);
}

/** Переносить чат у секцію; null — у «Недавні». */
export async function moveChat(chatId: number, sectionId: number | null): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE chats SET section_id = ? WHERE id = ?', sectionId, chatId);
}

/** Створює порожній чат і повертає його номер. */
export async function createChat(): Promise<number> {
    const db = await getDatabase();
    const now = Date.now();
    const result = await db.runAsync('INSERT INTO chats (title, created_at, updated_at) VALUES (NULL, ?, ?)', now, now);
    return result.lastInsertRowId;
}

/** Перейменовує чат. Порожню назву не приймає. */
export async function renameChat(chatId: number, title: string): Promise<void> {
    const clean = cleanTitle(title, MAX_CHAT_TITLE);
    if (!clean) return;
    const db = await getDatabase();
    await db.runAsync('UPDATE chats SET title = ? WHERE id = ?', clean, chatId);
}

/** Видаляє чат разом з усіма повідомленнями. */
export async function deleteChat(chatId: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM chat_messages WHERE chat_id = ?', chatId);
    await db.runAsync('DELETE FROM chats WHERE id = ?', chatId);
}

/** Прибирає чати, у яких користувач нічого не написав, крім відкритого зараз. */
export async function deleteEmptyChats(keepId: number | null): Promise<void> {
    const db = await getDatabase();
    const empty = `SELECT id FROM chats c
                   WHERE c.id IS NOT ?
                     AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.chat_id = c.id AND m.role = 'user')`;
    await db.runAsync(`DELETE FROM chat_messages WHERE chat_id IN (${empty})`, keepId);
    await db.runAsync(`DELETE FROM chats WHERE id IN (${empty})`, keepId);
}

/** Повідомлення чату від найстарішого. */
export async function loadChatMessages(chatId: number): Promise<ChatMessage[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<MessageRow>(
        `SELECT id, role, text, created_at, is_error, event_proposal
         FROM chat_messages
         WHERE chat_id = ?
         ORDER BY created_at, rowid`,
        chatId,
    );
    const messages = rows.map(rowToMessage).filter((m): m is ChatMessage => m !== null);
    for (const message of messages) savedSnapshots.set(message.id, snapshot(message));
    return messages;
}

async function writeMessages(chatId: number, messages: ChatMessage[]): Promise<void> {
    const changed = messages.filter((message) => savedSnapshots.get(message.id) !== snapshot(message));
    if (changed.length === 0) return;
    const firstUser = messages.find((message) => message.role === 'user');
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
        for (const message of changed) {
            await db.runAsync(
                `INSERT INTO chat_messages (id, chat_id, role, text, created_at, is_error, event_proposal)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                     ON CONFLICT (id) DO UPDATE SET
                    text = excluded.text,
                                             is_error = excluded.is_error,
                                             event_proposal = excluded.event_proposal`,
                message.id,
                chatId,
                message.role,
                message.text,
                message.createdAt,
                message.isError ? 1 : 0,
                message.eventProposal ? JSON.stringify(message.eventProposal) : null,
            );
        }
        // Назву беремо з першого повідомлення користувача, якщо її ще немає.
        await db.runAsync(
            'UPDATE chats SET updated_at = ?, title = COALESCE(title, ?) WHERE id = ?',
            Date.now(),
            firstUser ? titleFromText(firstUser.text) : null,
            chatId,
        );
    });
    for (const message of changed) savedSnapshots.set(message.id, snapshot(message));
}

// Збереження йдуть по черзі: дві транзакції одночасно база не приймає.
let saveQueue: Promise<void> = Promise.resolve();

/** Зберігає нові й змінені повідомлення чату. */
export function saveChatMessages(chatId: number, messages: ChatMessage[]): Promise<void> {
    const run = saveQueue.then(() => writeMessages(chatId, messages));
    saveQueue = run.catch(() => {});
    return run;
}

/** Запам'ятовує, який чат відкрито. */
export async function setCurrentChat(chatId: number): Promise<void> {
    await AsyncStorage.setItem(CURRENT_CHAT_KEY, String(chatId));
}

/** Номер чату, відкритого зараз; null — ще не відомо. */
export async function getCurrentChatId(): Promise<number | null> {
    const stored = Number(await AsyncStorage.getItem(CURRENT_CHAT_KEY));
    return Number.isInteger(stored) && stored > 0 ? stored : null;
}

/** Переносить стару розмову (до появи кількох чатів) у перший чат. */
async function importLegacyHistory(): Promise<void> {
    const legacy = await loadLegacyHistory();
    if (!legacy) return;
    const chatId = await createChat();
    await saveChatMessages(chatId, legacy);
    await clearLegacyHistory();
}

/**
 * Чат, який треба відкрити: той, що був відкритий востаннє, інакше найсвіжіший,
 * інакше новий. Під час першого запуску переносить стару розмову.
 */
export async function openCurrentChat(): Promise<{ id: number; messages: ChatMessage[] }> {
    const db = await getDatabase();
    const count = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM chats');
    if (!count?.n) await importLegacyHistory();

    const stored = Number(await AsyncStorage.getItem(CURRENT_CHAT_KEY));
    const current = Number.isInteger(stored) && stored > 0
        ? await db.getFirstAsync<{ id: number }>('SELECT id FROM chats WHERE id = ?', stored)
        : null;
    const latest = current ?? (await db.getFirstAsync<{ id: number }>('SELECT id FROM chats ORDER BY updated_at DESC, id DESC LIMIT 1'));
    const id = latest?.id ?? (await createChat());
    await setCurrentChat(id);
    return { id, messages: await loadChatMessages(id) };
}