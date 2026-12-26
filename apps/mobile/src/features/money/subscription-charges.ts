import { getDatabase } from '@/features/db/database';
import { shiftDayKey } from '@/features/goals/goal-progress';
import { localDateKey } from '@/features/proactive/morning-settings';

import { loadBaseCurrency } from './base-currency';
import { getRate } from './exchange-rates';
import { baseCurrency, convertToBase } from './money-format';
import { type Subscription, listSubscriptions, nextChargeDay } from './subscriptions';

// Скільки пропущених списань однієї підписки дописати за раз (якщо застосунок довго не відкривали).
const MAX_CATCH_UP = 24;
// Наскільки день і сума наявного запису можуть відрізнятися, щоб вважати його цим списанням.
const MATCH_DAYS = 3;

// Записування йде одне за раз: два одночасні проходи записали б списання двічі.
let running: Promise<number> | null = null;

/**
 * Запис, який користувач уже зробив сам для цього списання: витрата ±3 дні,
 * сума майже та сама (до 2 % у валюті підписки або до 5 % в основній),
 * а категорія та сама чи в примітці є назва підписки.
 */
async function findExistingEntry(subscription: Subscription, day: string, baseAmount: number): Promise<number | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ id: number }>(
        `SELECT id FROM money_entries
         WHERE kind = 'expense' AND subscription_id IS NULL
           AND day BETWEEN ? AND ?
           AND ((original_currency = ? AND ABS(original_amount - ?) <= ? * 0.02 + 1)
                OR (currency = ? AND ABS(amount - ?) <= ? * 0.05))
           AND (category_id IS ? OR instr(lower(COALESCE(note, '')), lower(?)) > 0)
         ORDER BY ABS(julianday(day) - julianday(?))
         LIMIT 1`,
        shiftDayKey(day, -MATCH_DAYS),
        shiftDayKey(day, MATCH_DAYS),
        subscription.currency,
        subscription.amount,
        subscription.amount,
        baseCurrency(),
        baseAmount,
        baseAmount,
        subscription.categoryId,
        subscription.title,
        day,
    );
    return row?.id ?? null;
}

/** Записує одне списання: прив'язує наявний запис або додає новий. */
async function recordCharge(subscription: Subscription, day: string): Promise<boolean> {
    const isBase = subscription.currency === baseCurrency();
    // Курс на день списання; без курсу спробуємо пізніше.
    const rate = isBase ? 1 : (await getRate(subscription.currency, day)).rate;
    const baseAmount = isBase ? subscription.amount : convertToBase(subscription.amount, rate);
    const db = await getDatabase();
    const existing = await findExistingEntry(subscription, day, baseAmount);
    if (existing !== null) {
        await db.runAsync('UPDATE money_entries SET subscription_id = ? WHERE id = ?', subscription.id, existing);
        return false;
    }
    await db.runAsync(
        `INSERT INTO money_entries
             (kind, amount, currency, original_amount, original_currency, category_id, note, day, created_at, subscription_id)
         VALUES ('expense', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        baseAmount,
        baseCurrency(),
        isBase ? null : subscription.amount,
        isBase ? null : subscription.currency,
        subscription.categoryId,
        subscription.title,
        day,
        Date.now(),
        subscription.id,
    );
    return true;
}

async function recordAll(today: string): Promise<number> {
    await loadBaseCurrency();
    const db = await getDatabase();
    let added = 0;
    for (const subscription of await listSubscriptions(today)) {
        if (!subscription.autoRecord) continue;
        let after = subscription.recordedUntil ? shiftDayKey(subscription.recordedUntil, 1) : today;
        for (let i = 0; i < MAX_CATCH_UP; i += 1) {
            const day = nextChargeDay(subscription.startDay, subscription.period, after);
            if (day > today) break;
            try {
                if (await recordCharge(subscription, day)) added += 1;
            } catch {
                // Немає курсу чи база зайнята: це списання запишемо наступного разу.
                break;
            }
            await db.runAsync('UPDATE subscriptions SET recorded_until = ? WHERE id = ?', day, subscription.id);
            after = shiftDayKey(day, 1);
        }
    }
    return added;
}

/**
 * Записує у витрати списання підписок, день яких настав. Повертає, скільки записів додано.
 * Безпечно викликати часто: кожне списання записується лише раз.
 */
export function recordSubscriptionCharges(today: string = localDateKey(new Date())): Promise<number> {
    if (!running) {
        running = recordAll(today).finally(() => {
            running = null;
        });
    }
    return running;
}