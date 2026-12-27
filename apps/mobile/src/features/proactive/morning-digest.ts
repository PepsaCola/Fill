import { type AiSettings, sendChat } from '@fill/ai';

import { getCalendarContext } from '@/features/calendar/calendar-context';
import { buildSystemPrompt } from '@/features/chat/fill-prompt';
import { getGoalsContext } from '@/features/goals/goal-tools';
import { getFinanceAlert } from '@/features/money/finance-access';
import { getTasksContext } from '@/features/tasks/task-tools';

import { type MorningSettings, localDateKey } from './morning-settings';

// Запит від застосунку, а не від людини. У чаті він не показується.
const DIGEST_REQUEST = `(Це автоматичний запит застосунку Fill, а не повідомлення користувача.)
Користувач уперше за сьогодні відкрив Fill. Напиши короткий огляд дня:
• привітайся відповідно до часу доби;
• перелічи сьогоднішні події з календаря: час і назва;
• назви задачі на сьогодні і прострочені, якщо є;
• якщо на завтра є щось важливе, коротко згадай;
• якщо є цілі, одним-двома рядками скажи, скільки лишилося до мети (найважливіше, без повного списку), і згадай серію днів, якщо вона є;
• якщо нижче є блок <money_alert>, одним рядком спокійно згадай про це і запропонуй разом переглянути витрати; без повчань;
• дай одну практичну пораду на день, наприклад коли зручно взятися за задачі.
Якщо на сьогодні нічого немає, так і скажи й запропонуй разом спланувати день. Якщо доступу до календаря немає, підкажи, що його можна ввімкнути в Налаштуваннях → Доступи.
Не більше 9 рядків. Нічого не змінюй і не додавай. Не згадуй, що це автоматичний запит.`;

/** Чи час показати огляд: увімкнено, сьогодні ще не було і вже настав вибраний час. */
export function isDigestDue(settings: MorningSettings, now: Date): boolean {
    if (!settings.enabled) return false;
    if (settings.lastDigestDate === localDateKey(now)) return false;
    const minutesNow = now.getHours() * 60 + now.getMinutes();
    return minutesNow >= settings.hour * 60 + settings.minute;
}

/** Просить модель написати огляд дня на основі календаря, задач, цілей і важливого про гроші. */
export async function getMorningDigest(settings: AiSettings, now: Date): Promise<string> {
    const [calendar, tasks, goals, moneyAlert] = await Promise.all([
        getCalendarContext(now),
        getTasksContext(now),
        getGoalsContext(now),
        // Про гроші — лише коли є щось важливе; помилка тут огляд не зупиняє.
        getFinanceAlert(now).catch(() => null),
    ]);
    const reply = await sendChat(settings, {
        system: buildSystemPrompt({ now, calendar, tasks, goals, money: moneyAlert }),
        messages: [{ role: 'user', content: DIGEST_REQUEST }],
    });
    if (!reply.text) throw new Error('Порожній огляд');
    return reply.text;
}