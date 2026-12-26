import { getDatabase } from '@/features/db/database';
import { localDateKey } from '@/features/proactive/morning-settings';

import { type RateNeed, prepareRates } from './exchange-rates';
import { type Currency, DEFAULT_CURRENCY, applyBaseCurrency, baseCurrency, isCurrency } from './money-format';
import { guessCurrency } from './region-currency';

// Основна валюта: у ній Fill показує підсумки, ліміти й прогноз. Вона одна на всіх пристроях людини,
// тож лежить у базі поруч із даними. Самі записи від неї не змінюються: їх переводимо під час показу.

const KEY = 'base_currency';
// Час «слабкої» зміни: старіший за будь-яку правку людини (див. sync-tracking.ts).
const WEAK_TIME = 1;

/** Валюта, збережена в базі; null — її ще не вибирали. */
async function readSaved(): Promise<Currency | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', KEY);
    return isCurrency(row?.value) ? row.value : null;
}

/** Читає основну валюту з бази. Викликай перед розрахунками: її могли змінити на іншому пристрої. */
export async function loadBaseCurrency(): Promise<Currency> {
    applyBaseCurrency((await readSaved()) ?? DEFAULT_CURRENCY);
    return baseCurrency();
}

/** Суми, які з новою основною валютою доведеться переводити. */
async function listNeeds(currency: Currency): Promise<RateNeed[]> {
    const db = await getDatabase();
    return db.getAllAsync<RateNeed>(
        `SELECT DISTINCT currency, day FROM money_entries WHERE currency <> ? AND original_currency IS NOT ?
         UNION
         SELECT DISTINCT g.currency, m.day FROM savings_moves m JOIN savings_goals g ON g.id = m.goal_id WHERE g.currency <> ?
         UNION
         SELECT DISTINCT budget_currency, ? FROM money_categories WHERE monthly_budget IS NOT NULL AND budget_currency <> ?
         UNION
         SELECT DISTINCT currency, ? FROM subscriptions WHERE currency <> ?`,
        currency,
        currency,
        currency,
        localDateKey(new Date()),
        currency,
        localDateKey(new Date()),
        currency,
    );
}

/**
 * Змінює основну валюту. Спершу завантажує курси для всіх наявних сум, щоб екрани відкривалися одразу.
 * false — курсів отримати не вдалося, і валюта лишилася та сама.
 */
export async function changeBaseCurrency(
    currency: Currency,
    onProgress?: (done: number, total: number) => void,
): Promise<boolean> {
    if (!(await prepareRates(await listNeeds(currency), currency, onProgress))) return false;
    const db = await getDatabase();
    await db.runAsync(
        `INSERT INTO app_settings (key, value) VALUES (?, ?)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        KEY,
        currency,
    );
    applyBaseCurrency(currency);
    return true;
}

/** Валюта, яку варто запропонувати під час першого запуску. */
export async function suggestBaseCurrency(): Promise<Currency> {
    const saved = await readSaved();
    if (saved) return saved;
    const db = await getDatabase();
    // Записи є, а валюту не вибирали: людина вже рахує в гривнях, тож нічого не міняємо.
    const hasMoney = await db.getFirstAsync('SELECT 1 FROM money_entries UNION ALL SELECT 1 FROM savings_goals LIMIT 1');
    return hasMoney ? DEFAULT_CURRENCY : (guessCurrency() ?? DEFAULT_CURRENCY);
}

/**
 * Зберігає валюту, вибрану під час першого запуску. Така зміна «слабка»: якщо людина потім увійде в акаунт,
 * де валюту вже вибрано, залишиться та, що в акаунті. Інакше новий телефон перемкнув би валюту на всіх пристроях.
 * false — курсів для вже наявних сум отримати не вдалося, і валюта лишилася та сама.
 */
export async function setFirstBaseCurrency(currency: Currency): Promise<boolean> {
    const saved = await readSaved();
    if (saved === currency) return true;
    if (saved) return changeBaseCurrency(currency);
    if (!(await prepareRates(await listNeeds(currency), currency))) return false;
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
        const { changes } = await db.runAsync('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)', KEY, currency);
        // Поки завантажувалися курси, валюта могла прийти з іншого пристрою: тоді лишаємо її.
        if (changes === 0) return;
        await db.runAsync(
            "UPDATE sync_records SET changed_at = ? WHERE entity = 'app_settings' AND local_key = ?",
            WEAK_TIME,
            KEY,
        );
    });
    await loadBaseCurrency();
    return true;
}
