import { type AiSettings, type ChatTurn, type ToolCall, type ToolDefinition, sendChat } from '@fill/ai';

import { type CalendarSnapshot, getCalendarSnapshot } from '@/features/calendar/calendar-context';
import {
    type EventProposal,
    PROPOSE_EVENT_DELETE_TOOL,
    PROPOSE_EVENT_TOOL,
    PROPOSE_EVENT_UPDATE_TOOL,
    describeProposalForModel,
    eventDeleteProposal,
    parseEventProposal,
    parseEventUpdate,
} from '@/features/calendar/event-proposal';
import { GOAL_TOOLS, applyGoalCall, getGoalsContext } from '@/features/goals/goal-tools';
import { loadStreakReminderSettings } from '@/features/goals/streak-reminder';
import { MONEY_TOOLS, applyMoneyCall, getMoneyContext } from '@/features/money/money-tools';
import {
    UPDATE_INITIATIVE_TOOL,
    applyInitiativeCall,
    describeInitiatives,
} from '@/features/proactive/initiative-tools';
import { loadMorningSettings } from '@/features/proactive/morning-settings';
import { TASK_TOOLS, applyTaskCall, getTasksContext } from '@/features/tasks/task-tools';

import { buildSystemPrompt } from './fill-prompt';
import type { ChatMessage } from './types';

// Скільки останніх повідомлень надсилати моделі. Довгу пам'ять додамо пізніше.
const MAX_HISTORY = 40;

export type FillReply = {
    text: string;
    /** Зміни календаря, які Fill пропонує: нові події, зміни, видалення. */
    proposals: EventProposal[];
};

function turnContent(message: ChatMessage): string {
    if (!message.eventProposal) return message.text;
    const card = describeProposalForModel(message.eventProposal);
    return message.text ? `${message.text}\n${card}` : card;
}

export function toChatTurns(messages: ChatMessage[]): ChatTurn[] {
    const turns: ChatTurn[] = [];
    for (const message of messages) {
        if (message.isError) continue;
        const role = message.role === 'user' ? 'user' : 'assistant';
        const content = turnContent(message);
        if (!content) continue;

        // Кілька повідомлень поспіль від одного учасника об'єднуємо в одне:
        // не всі провайдери приймають два повідомлення однієї ролі підряд.
        const last = turns[turns.length - 1];
        if (last && last.role === role) {
            last.content = `${last.content}\n${content}`;
        } else {
            turns.push({ role, content });
        }
    }

    // Розмова для ШІ має починатися з повідомлення користувача,
    // тому вітання Fill та інші початкові відповіді пропускаємо.
    const recent = turns.slice(-MAX_HISTORY);
    const firstUser = recent.findIndex((t) => t.role === 'user');
    return firstUser === -1 ? [] : recent.slice(firstUser);
}

/**
 * Перетворює виклик інструмента календаря на картку.
 * Повертає картку, текст попередження або null, якщо це не інструмент календаря.
 */
function toCalendarProposal(
    call: ToolCall,
    snapshot: CalendarSnapshot,
): EventProposal | string | null {
    if (call.name === PROPOSE_EVENT_TOOL.name) {
        return parseEventProposal(call.input) ?? '⚠︎ Не вдалося підготувати подію: незрозуміла дата.';
    }
    if (call.name !== PROPOSE_EVENT_UPDATE_TOOL.name && call.name !== PROPOSE_EVENT_DELETE_TOOL.name) {
        return null;
    }

    const ref = typeof call.input.event_ref === 'string' ? call.input.event_ref.replace(/[[\]\s]/g, '') : '';
    const event = snapshot.events.get(ref);
    if (!event) return '⚠︎ Не знайшов цю подію в календарі.';
    if (!event.editable) return `⚠︎ Подію «${event.title}» не можна змінити: цей календар лише для читання.`;

    if (call.name === PROPOSE_EVENT_DELETE_TOOL.name) return eventDeleteProposal(event);
    const update = parseEventUpdate(call.input, event);
    return typeof update === 'string' ? `⚠︎ ${update}` : update;
}

export async function getFillReply(settings: AiSettings, history: ChatMessage[]): Promise<FillReply> {
    const now = new Date();
    // Календар, задачі, цілі й гроші читаємо перед кожною відповіддю, щоб Fill бачив актуальний стан.
    const [snapshot, tasks, goals, money, morning, streakReminder] = await Promise.all([
        getCalendarSnapshot(now),
        getTasksContext(now),
        getGoalsContext(now),
        getMoneyContext(now),
        loadMorningSettings(),
        loadStreakReminderSettings(),
    ]);

    const tools: ToolDefinition[] = [UPDATE_INITIATIVE_TOOL];
    // Пропонувати зміни календаря Fill може лише тоді, коли доступ до календаря увімкнено.
    if (snapshot) tools.push(PROPOSE_EVENT_TOOL, PROPOSE_EVENT_UPDATE_TOOL, PROPOSE_EVENT_DELETE_TOOL);
    // Інструменти задач лише тоді, коли база доступна.
    if (tasks !== null) tools.push(...TASK_TOOLS);
    if (goals !== null) tools.push(...GOAL_TOOLS);
    if (money !== null) tools.push(...MONEY_TOOLS);

    const reply = await sendChat(settings, {
        system: buildSystemPrompt({
            now,
            calendar: snapshot ? snapshot.text : null,
            tasks,
            goals,
            money,
            initiatives: describeInitiatives(morning, streakReminder),
        }),
        messages: toChatTurns(history),
        tools,
    });

    const proposals: EventProposal[] = [];
    // Дії, які не потребують підтвердження, виконуємо одразу по черзі
    // і дописуємо підтвердження від застосунку під відповіддю.
    const notes: string[] = [];
    for (const call of reply.toolCalls) {
        if (call.name === UPDATE_INITIATIVE_TOOL.name) {
            notes.push(await applyInitiativeCall(call.input));
            continue;
        }
        const calendarResult = snapshot ? toCalendarProposal(call, snapshot) : null;
        if (typeof calendarResult === 'string') {
            notes.push(calendarResult);
            continue;
        }
        if (calendarResult) {
            proposals.push(calendarResult);
            continue;
        }
        const moneyNote = await applyMoneyCall(call);
        if (moneyNote) {
            notes.push(moneyNote);
            continue;
        }
        const goalNote = await applyGoalCall(call);
        if (goalNote) {
            notes.push(goalNote);
            continue;
        }
        const taskNote = await applyTaskCall(call);
        if (taskNote) notes.push(taskNote);
    }

    let text = [reply.text, ...notes].filter(Boolean).join('\n\n');
    if (!text) {
        text =
            proposals.length > 0
                ? 'Ось що пропоную змінити в календарі. Перевір і підтвердь кнопкою, якщо все правильно:'
                : 'Не вдалося виконати дію. Спробуй сформулювати інакше.';
    }
    return { text, proposals };
}