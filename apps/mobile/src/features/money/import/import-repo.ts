import { getDatabase } from '@/features/db/database';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { type EntryKind, baseCurrency } from '@/features/money/money-format';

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

// Наскільки дні й суми можуть відрізнятися, щоб операція з виписки вважалася автозаписом підписки.
const SUBSCRIPTION_MATCH_DAYS = 3;

/**
 * Автозапис підписки, якому відповідає операція з виписки: та сама витрата ±3 дні,
 * сума в тій самій валюті майже однакова (до 2 %) або в основній близька (до 5 %, бо курс банку інший).
 */
async function findSubscriptionEntry(
    db: Awaited<ReturnType<typeof getDatabase>>,
    draft: ImportDraft,
): Promise<number | null> {
    if (draft.kind !== 'expense') return null;
    const from = shiftDayKey(draft.day, -SUBSCRIPTION_MATCH_DAYS);
    const to = shiftDayKey(draft.day, SUBSCRIPTION_MATCH_DAYS);
    const row = await db.getFirstAsync<{ id: number }>(
        `SELECT id FROM money_entries
         WHERE subscription_id IS NOT NULL AND import_key IS NULL AND kind = 'expense'
           AND day BETWEEN ? AND ?
           AND ((original_currency IS NOT NULL AND original_currency = ? AND ABS(original_amount - ?) <= original_amount * 0.02 + 1)
                OR (currency = ? AND ABS(amount - ?) <= amount * 0.05))
         ORDER BY ABS(julianday(day) - julianday(?))
         LIMIT 1`,
        from,
        to,
        draft.original?.currency ?? null,
        draft.original?.amount ?? 0,
        baseCurrency(),
        draft.amount,
        draft.day,
    );
    return row?.id ?? null;
}

/**
 * Додає операції з виписки одним заходом. Ті, що вже є в базі (за відбитком), пропускаються.
 * Операція, яку Fill уже записав сам як списання підписки, не дублюється: автозапис
 * отримує точну суму й день з виписки.
 * Повертає, скільки нових записів додано.
 */
export async function addImportedEntries(drafts: ImportDraft[]): Promise<number> {
    if (drafts.length === 0) return 0;
    const db = await getDatabase();
    let added = 0;
    await db.withTransactionAsync(async () => {
        const now = Date.now();
        for (const draft of drafts) {
            const known = await db.getFirstAsync<{ id: number }>('SELECT id FROM money_entries WHERE import_key = ?', draft.fingerprint);
            if (known) continue;
            const subscriptionEntry = await findSubscriptionEntry(db, draft);
            if (subscriptionEntry !== null) {
                await db.runAsync(
                    `UPDATE money_entries
                     SET amount = ?, currency = ?, original_amount = ?, original_currency = ?, day = ?, import_key = ?
                     WHERE id = ?`,
                    draft.amount,
                    baseCurrency(),
                    draft.original?.amount ?? null,
                    draft.original?.currency ?? null,
                    draft.day,
                    draft.fingerprint,
                    subscriptionEntry,
                );
                continue;
            }
            const result = await db.runAsync(
                `INSERT OR IGNORE INTO money_entries
                     (kind, amount, currency, original_amount, original_currency, category_id, note, day, created_at, import_key)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                draft.kind,
                draft.amount,
                baseCurrency(),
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