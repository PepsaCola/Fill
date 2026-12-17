import { getDatabase } from '@/features/db/database';

/** Найдовший факт у пам'яті, символів. */
export const MAX_MEMORY_LENGTH = 300;
/** Скільки фактів можна зберігати: щоб пам'ять не роздувала кожен запит до ШІ. */
export const MAX_MEMORIES = 150;

export type Memory = {
    id: number;
    text: string;
    createdAt: number;
};

type MemoryRow = {
    id: number;
    text: string;
    created_at: number;
};

function rowToMemory(row: MemoryRow): Memory {
    return { id: row.id, text: row.text, createdAt: row.created_at };
}

/** Факт в один рядок без зайвих пробілів, не довший за ліміт. */
export function cleanMemoryText(text: string): string {
    return text.replace(/\s+/g, ' ').trim().slice(0, MAX_MEMORY_LENGTH);
}

/** Усі факти, від найстаріших до найновіших. */
export async function listMemories(): Promise<Memory[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<MemoryRow>('SELECT id, text, created_at FROM memories ORDER BY created_at, id');
    return rows.map(rowToMemory);
}

export async function getMemory(id: number): Promise<Memory | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<MemoryRow>('SELECT id, text, created_at FROM memories WHERE id = ?', id);
    return row ? rowToMemory(row) : null;
}

export type AddMemoryResult = { status: 'added'; memory: Memory } | { status: 'duplicate' | 'full' | 'empty' };

/** Додає факт. Такий самий (без різниці у великих літерах) удруге не записується. */
export async function addMemory(text: string): Promise<AddMemoryResult> {
    const clean = cleanMemoryText(text);
    if (!clean) return { status: 'empty' };
    const db = await getDatabase();
    const same = await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM memories WHERE lower(text) = lower(?)',
        clean,
    );
    if (same) return { status: 'duplicate' };
    const count = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM memories');
    if ((count?.count ?? 0) >= MAX_MEMORIES) return { status: 'full' };

    const createdAt = Date.now();
    const result = await db.runAsync('INSERT INTO memories (text, created_at) VALUES (?, ?)', clean, createdAt);
    return { status: 'added', memory: { id: result.lastInsertRowId, text: clean, createdAt } };
}

/** Змінює текст факту. false, якщо факту немає або текст порожній. */
export async function updateMemory(id: number, text: string): Promise<boolean> {
    const clean = cleanMemoryText(text);
    if (!clean) return false;
    const db = await getDatabase();
    const result = await db.runAsync('UPDATE memories SET text = ? WHERE id = ?', clean, id);
    return result.changes > 0;
}

export async function deleteMemory(id: number): Promise<boolean> {
    const db = await getDatabase();
    const result = await db.runAsync('DELETE FROM memories WHERE id = ?', id);
    return result.changes > 0;
}

export async function clearMemories(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM memories');
}