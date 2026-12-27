import { type AiSettings, type ChatTurn, type ToolCall, type ToolDefinition, sendChat } from '@fill/ai';

import { getAchievementsContext } from '@/features/achievements/achievement-context';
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
import { getChatSummariesContext, refreshChatSummaries } from '@/features/memory/chat-summaries';
import { loadMemorySettings } from '@/features/memory/memory-settings';
import {
    MEMORY_TOOLS,
    applyMemoryCall,
    getMemoryContext,
    rememberClaimWarning,
} from '@/features/memory/memory-tools';
import { applyFinanceCall, getFinanceForChat } from '@/features/money/finance-access';
import { loadStatementReminderSettings } from '@/features/money/import/statement-reminder';
import { recordSubscriptionCharges } from '@/features/money/subscription-charges';
import { loadSubscriptionReminderSettings } from '@/features/money/subscription-reminder';
import {
    UPDATE_INITIATIVE_TOOL,
    applyInitiativeCall,
    describeInitiatives,
} from '@/features/proactive/initiative-tools';
import { loadMorningSettings, localDateKey } from '@/features/proactive/morning-settings';
import { TASK_TOOLS, applyTaskCall, getTasksContext } from '@/features/tasks/task-tools';

import { buildSystemPrompt } from './fill-prompt';
import type { ChatMessage } from './types';

// Скільки останніх повідомлень надсилати моделі. Давніше Fill знає з довгої пам'яті.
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
    snapshot: CalendarSnapshot | null,
): EventProposal | string | null {
    if (call.name === PROPOSE_EVENT_TOOL.name) {
        return parseEventProposal(call.input) ?? 'Не вдалося підготувати подію: незрозуміла дата або повтор.';
    }
    if (call.name !== PROPOSE_EVENT_UPDATE_TOOL.name && call.name !== PROPOSE_EVENT_DELETE_TOOL.name) {
        return null;
    }

    const ref = typeof call.input.event_ref === 'string' ? call.input.event_ref.replace(/[[\]\s]/g, '') : '';
    const event = snapshot?.events.get(ref);
    if (!snapshot) return 'Календаря в чаті не видно: увімкни його в Налаштуваннях → Доступи.';
    if (!event) return 'Не знайшов цю подію в календарі.';
    if (!event.editable) return `Подію «${event.title}» не можна змінити: вона лише для читання (чуже запрошення, свята або підписка).`;

    if (call.name === PROPOSE_EVENT_DELETE_TOOL.name) return eventDeleteProposal(event);
    return parseEventUpdate(call.input, event);
}

export async function getFillReply(settings: AiSettings, history: ChatMessage[]): Promise<FillReply> {
    const now = new Date();
    // Календар, задачі, цілі, гроші й пам'ять читаємо перед кожною відповіддю, щоб Fill бачив актуальний стан.
    const memorySettings = await loadMemorySettings();
    const userMessages = history.filter((message) => message.role === 'user').length;
    // Підсумки інших чатів: у новому чаті спершу дочікуємося їх, щоб Fill знав, про що говорили раніше.
    if (memorySettings.enabled) await refreshChatSummaries(settings, userMessages);
    // Списання підписок, день яких настав, записуємо до читання грошей: так Fill бачить їх серед витрат.
    await recordSubscriptionCharges(localDateKey(now)).catch(() => 0);
    const [
        snapshot,
        tasks,
        goalsBase,
        achievements,
        finance,
        morning,
        streakReminder,
        statementReminder,
        subscriptionReminder,
        facts,
        pastChats,
    ] = await Promise.all([
        getCalendarSnapshot(now),
        getTasksContext(now),
        getGoalsContext(now),
        getAchievementsContext(now),
        getFinanceForChat(now),
        loadMorningSettings(),
        loadStreakReminderSettings(),
        loadStatementReminderSettings(),
        loadSubscriptionReminderSettings(),
        getMemoryContext(memorySettings),
        memorySettings.enabled ? getChatSummariesContext() : Promise.resolve(null),
    ]);
    const memory = facts !== null && pastChats ? `${facts}\n\n${pastChats}` : facts;
    // Досягнення йдуть у промпті одразу після цілей; без них чат працює, як і раніше.
    const goals = goalsBase !== null && achievements !== null ? `${goalsBase}\n\n${achievements}` : goalsBase;

    // Нову подію можна запропонувати завжди: вона піде в календар Fill, а наявних подій для цього не видно.
    const tools: ToolDefinition[] = [UPDATE_INITIATIVE_TOOL, PROPOSE_EVENT_TOOL];
    // Змінювати й видаляти — лише коли календар дозволено показувати ШІ.
    if (snapshot) tools.push(PROPOSE_EVENT_UPDATE_TOOL, PROPOSE_EVENT_DELETE_TOOL);
    // Інструменти задач лише тоді, коли база доступна.
    if (tasks !== null) tools.push(...TASK_TOOLS);
    if (goals !== null) tools.push(...GOAL_TOOLS);
    tools.push(...finance.tools);
    // Записувати в пам'ять можна, лише коли вона ввімкнена й база доступна.
    const memoryTools = memorySettings.enabled && memory !== null;
    if (memoryTools) tools.push(...MEMORY_TOOLS);

    const reply = await sendChat(settings, {
        system: buildSystemPrompt({
            now,
            calendar: snapshot ? snapshot.text : null,
            tasks,
            goals,
            money: finance.text,
            initiatives: describeInitiatives(morning, streakReminder, statementReminder, subscriptionReminder),
            memory,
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
        const memoryNote = await applyMemoryCall(call);
        if (memoryNote) {
            notes.push(memoryNote);
            continue;
        }
        const calendarResult = toCalendarProposal(call, snapshot);
        if (typeof calendarResult === 'string') {
            notes.push(calendarResult);
            continue;
        }
        if (calendarResult) {
            proposals.push(calendarResult);
            continue;
        }
        const financeNote = await applyFinanceCall(call);
        if (financeNote) {
            notes.push(financeNote);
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
    if (memoryTools) {
        const warning = rememberClaimWarning(reply.text, reply.toolCalls);
        if (warning) notes.push(warning);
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
