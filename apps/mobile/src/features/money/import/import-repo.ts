import { getDatabase } from '@/features/db/database';
import type { EntryKind } from '@/features/money/money-format';

import type { ImportedRow } from './monobank';

/** Операція з виписки, яку користувач вирішив додати, з вибраною категорією. */
export type ImportDraft = ImportedRow & { categoryId: number | null };

/** Вивчене правило: опис з виписки → категорія. */
export type MoneyRule = {
    kind: EntryKind;
    /** Опис у спрощеному вигляді, див. normalizeDescription. */
    pattern: string;
    categoryId: number;
};

/**
 * Спрощений опис для правил: малі літери, без цифр і розділових знаків.
 * «SILPO 1234, Kyiv» і «Silpo 5678 Kyiv» дають однаковий «silpo kyiv».
 * Лишаються латиниця, кирилиця й німецькі літери.
 */
export function normalizeDescription(description: string): string {
    return description
        .toLowerCase()
        .replace(/[^a-zа-яёіїєґäöüß\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Які з відбитків уже є в базі: ці операції імпортували раніше. */
export async function findImportedKeys(keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const db = await getDatabase();
    const found = new Set<string>();
    // SQLite обмежує кількість параметрів в одному запиті, тож перевіряємо частинами.
    for (let i = 0; i < keys.length; i += 500) {
        const part = keys.slice(i, i + 500);
        const rows = await db.getAllAsync<{ import_key: string }>(
            `SELECT import_key FROM money_entries WHERE import_key IN (${part.map(() => '?').join(', ')})`,
            ...part,
        );
        for (const row of rows) found.add(row.import_key);
    }
    return found;
}

/**
 * Додає операції з виписки одним заходом. Ті, що вже є в базі (за відбитком), пропускаються.
 * Повертає, скільки записів додано.
 */
export async function addImportedEntries(drafts: ImportDraft[]): Promise<number> {
    if (drafts.length === 0) return 0;
    const db = await getDatabase();
    let added = 0;
    await db.withTransactionAsync(async () => {
        const now = Date.now();
        for (const draft of drafts) {
            const result = await db.runAsync(
                `INSERT OR IGNORE INTO money_entries
                     (kind, amount, currency, original_amount, original_currency, category_id, note, day, created_at, import_key)
                 VALUES (?, ?, 'UAH', ?, ?, ?, ?, ?, ?, ?)`,
                draft.kind,
                draft.amount,
                draft.original?.amount ?? null,
                draft.original?.currency ?? null,
                draft.categoryId,
                draft.description || null,
                draft.day,
                // Час операції з виписки, щоб записи одного дня стояли в правильному порядку.
                Number.isFinite(draft.at) ? draft.at : now,
                draft.fingerprint,
            );
            added += result.changes;
        }
    });
    return added;
}

/** Усі вивчені правила. */
export async function listRules(): Promise<MoneyRule[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ kind: EntryKind; pattern: string; category_id: number }>(
        'SELECT kind, pattern, category_id FROM money_rules',
    );
    return rows.map((row) => ({ kind: row.kind, pattern: row.pattern, categoryId: row.category_id }));
}

/** Запам'ятовує правило: такий опис — у цю категорію. Наявне правило для того самого опису замінюється. */
export async function saveRule(kind: EntryKind, description: string, categoryId: number): Promise<void> {
    const pattern = normalizeDescription(description);
    if (!pattern) return;
    const db = await getDatabase();
    await db.runAsync(
        `INSERT INTO money_rules (kind, pattern, category_id, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (kind, pattern) DO UPDATE SET category_id = excluded.category_id`,
        kind,
        pattern,
        categoryId,
        Date.now(),
    );
}