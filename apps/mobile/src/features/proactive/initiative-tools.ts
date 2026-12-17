import type { ToolDefinition } from '@fill/ai';

import {
    type StreakReminderSettings,
    syncStreakReminder,
    updateStreakReminderSettings,
} from '@/features/goals/streak-reminder';
import {
    type StatementReminderSettings,
    syncStatementReminder,
    updateStatementReminderSettings,
} from '@/features/money/import/statement-reminder';
import { ensureNotificationPermission } from '@/features/tasks/task-reminders';

import { syncMorningNotification } from './morning-notification';
import {
    type MorningSettings,
    formatClock,
    localDateKey,
    updateMorningSettings,
} from './morning-settings';

export const UPDATE_INITIATIVE_TOOL: ToolDefinition = {
    name: 'update_initiative',
    description:
        'Вмикає, вимикає або переносить на інший час ініціативу Fill, тобто те, що Fill робить сам, без запиту. Викликай, коли користувач прямо просить щось вимкнути, увімкнути чи змінити час. Зміна застосовується одразу, і користувач бачить підтвердження в чаті.',
    parameters: {
        type: 'object',
        properties: {
            initiative: {
                type: 'string',
                enum: ['morning_digest', 'streak_reminder', 'statement_reminder'],
                description:
                    'morning_digest: щоденне сповіщення і огляд дня в чаті. streak_reminder: вечірнє нагадування, якщо за день нічого не записано для цілей. statement_reminder: нагадування першого числа завантажити виписку з банку.',
            },
            enabled: {
                type: 'boolean',
                description: 'true, щоб увімкнути; false, щоб вимкнути. Не вказуй, якщо змінюється лише час.',
            },
            time: {
                type: 'string',
                description: 'Новий час за місцевим часом у форматі HH:mm, наприклад 07:30. Необов’язково.',
            },
        },
        required: ['initiative'],
    },
};

const CLOCK = /^(\d{1,2}):(\d{2})$/;

function parseClock(value: unknown): { hour: number; minute: number } | null {
    if (typeof value !== 'string') return null;
    const match = CLOCK.exec(value.trim());
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}

/** Поточний стан ініціатив для системного промпту. */
export function describeInitiatives(
    morning: MorningSettings,
    streak: StreakReminderSettings,
    statement: StatementReminderSettings,
): string {
    const digest = morning.enabled
        ? `увімкнено, щодня о ${formatClock(morning.hour, morning.minute)}`
        : 'вимкнено';
    const reminder = streak.enabled
        ? `увімкнено, о ${formatClock(streak.hour, streak.minute)}`
        : 'вимкнено';
    const statementText = statement.enabled
        ? `увімкнено, першого числа о ${formatClock(statement.hour, statement.minute)}`
        : 'вимкнено';
    return `Ініціативи Fill (що ти робиш сам, без запиту):
• огляд дня (morning_digest): ${digest}. Це сповіщення у вибраний час і короткий план на день у чаті.
• нагадування про серію (streak_reminder): ${reminder}. Це вечірнє сповіщення, якщо за день нічого не записано для цілей.
• нагадування про виписку (statement_reminder): ${statementText}. Це сповіщення першого числа місяця завантажити виписку з банку на «Гроші» → «Імпорт виписки».
Якщо користувач просить вимкнути, увімкнути чи перенести ініціативу, виклич інструмент ${UPDATE_INITIATIVE_TOOL.name}. Те саме можна зробити в Налаштуваннях → Ініціативи Fill. Якщо в користувача є цілі, а нагадування про серію вимкнене, можеш один раз запропонувати його ввімкнути.`;
}

async function applyMorning(
    enabled: boolean | undefined,
    clock: { hour: number; minute: number } | null,
): Promise<string> {
    const patch: Partial<MorningSettings> = { ...clock };
    if (enabled !== undefined) {
        patch.enabled = enabled;
        // Увімкнули з чату: сьогоднішній огляд не показуємо, перший буде вже за розкладом.
        if (enabled) patch.lastDigestDate = localDateKey(new Date());
    }
    if (Object.keys(patch).length === 0) return 'Не зрозумів, що саме змінити в огляді дня.';

    try {
        const next = await updateMorningSettings(patch);
        const notification = await syncMorningNotification(next);
        if (!next.enabled) return 'Огляд дня вимкнено.';

        const base = `Огляд дня увімкнено: щодня о ${formatClock(next.hour, next.minute)}.`;
        return notification === 'denied'
            ? `${base} Сповіщення заборонені в налаштуваннях iPhone, тому огляд з’являтиметься лише в чаті.`
            : base;
    } catch {
        return 'Не вдалося змінити налаштування огляду дня.';
    }
}

async function applyStreak(
    enabled: boolean | undefined,
    clock: { hour: number; minute: number } | null,
): Promise<string> {
    const patch: Partial<StreakReminderSettings> = { ...clock };
    if (enabled !== undefined) patch.enabled = enabled;
    if (Object.keys(patch).length === 0) return 'Не зрозумів, що саме змінити в нагадуванні про серію.';

    try {
        const next = await updateStreakReminderSettings(patch);
        if (next.enabled) await ensureNotificationPermission();
        const result = await syncStreakReminder();
        if (!next.enabled) return 'Нагадування про серію вимкнено.';

        const base = `Нагадування про серію увімкнено: о ${formatClock(next.hour, next.minute)}, якщо за день нічого не записано.`;
        if (result === 'denied') return `${base} Але сповіщення заборонені в налаштуваннях iPhone, тому воно не прийде.`;
        if (result === 'unsupported') return `${base} У браузері сповіщень немає: воно працює в застосунку на телефоні.`;
        if (result === 'no-goals') return `${base} Почне приходити, щойно з’явиться перша ціль.`;
        return base;
    } catch {
        return 'Не вдалося змінити нагадування про серію.';
    }
}

async function applyStatement(
    enabled: boolean | undefined,
    clock: { hour: number; minute: number } | null,
): Promise<string> {
    const patch: Partial<StatementReminderSettings> = { ...clock };
    if (enabled !== undefined) patch.enabled = enabled;
    if (Object.keys(patch).length === 0) return 'Не зрозумів, що саме змінити в нагадуванні про виписку.';

    try {
        const next = await updateStatementReminderSettings(patch);
        if (next.enabled) await ensureNotificationPermission();
        const result = await syncStatementReminder();
        if (!next.enabled) return 'Нагадування про виписку вимкнено.';

        const base = `Нагадування про виписку увімкнено: першого числа о ${formatClock(next.hour, next.minute)}.`;
        if (result === 'denied') return `${base} Але сповіщення заборонені в налаштуваннях iPhone, тому воно не прийде.`;
        if (result === 'unsupported') return `${base} У браузері сповіщень немає: воно працює в застосунку на телефоні.`;
        return base;
    } catch {
        return 'Не вдалося змінити нагадування про виписку.';
    }
}

/**
 * Виконує виклик інструмента і повертає підтвердження для чату.
 * Зміна безпечна й легко повертається назад, тому окремого підтвердження не питаємо.
 */
export async function applyInitiativeCall(input: Record<string, unknown>): Promise<string> {
    const clock = parseClock(input.time);
    if (input.time !== undefined && !clock) {
        return 'Не зрозумів час. Напиши його у форматі 07:30.';
    }
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : undefined;

    if (input.initiative === 'morning_digest') return applyMorning(enabled, clock);
    if (input.initiative === 'streak_reminder') return applyStreak(enabled, clock);
    if (input.initiative === 'statement_reminder') return applyStatement(enabled, clock);
    return 'Такої ініціативи поки немає.';
}