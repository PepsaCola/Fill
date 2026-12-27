import type { ToolCall, ToolDefinition } from '@fill/ai';

import { loadAccess } from '@/features/settings/access-storage';

import { MONEY_TOOLS, applyMoneyCall, getMoneyAlert, getMoneyContext } from './money-tools';
import { SAVINGS_TOOLS, applySavingsCall, getSavingsContext } from './savings-tools';
import { SUBSCRIPTION_TOOLS, applySubscriptionCall, getSubscriptionsContext } from './subscription-tools';

// The only way for finances to get to the AI and for the AI to change them.
// Every function here checks the «Фінанси у чаті» switch first.

/** What the AI is told when it may not see finances: otherwise it could say that it wrote an expense down. */
const FINANCE_IS_OFF = `Фінансів користувача (вкладка «Фінанси») ти не бачиш: доступ до них у чаті вимкнено. Записати витрату чи дохід, змінити ліміт, підписку чи накопичення ти не можеш, тому не кажи, що зробив це.
Якщо про фінанси питають або просять щось записати, поясни це одним реченням і підкажи: увімкнути доступ можна в Налаштуваннях → Доступи → «Фінанси у чаті», а записати самостійно — на вкладці «Фінанси». Суми з попередніх повідомлень можуть бути застарілими. Сам розмову про цей доступ не починай.`;

const CALL_REFUSED =
    'Фінанси в чаті вимкнено, тому нічого не змінено. Увімкнути їх можна в Налаштуваннях → Доступи → «Фінанси у чаті».';

const FINANCE_TOOLS: ToolDefinition[] = [...MONEY_TOOLS, ...SUBSCRIPTION_TOOLS, ...SAVINGS_TOOLS];

export type FinanceForChat = {
    /** The part of the system prompt about finances; null if the database could not be opened. */
    text: string | null;
    /** What the AI may do with finances. */
    tools: ToolDefinition[];
};

/** Everything about finances that goes to the AI with a message from the user. */
export async function getFinanceForChat(now: Date): Promise<FinanceForChat> {
    if (!(await loadAccess()).finance) return { text: FINANCE_IS_OFF, tools: [] };
    const [money, subscriptions, savings] = await Promise.all([
        getMoneyContext(now),
        getSubscriptionsContext(now),
        getSavingsContext(now),
    ]);
    if (money === null) return { text: null, tools: [] };
    return {
        text: [money, subscriptions, savings].filter((part) => part !== null).join('\n\n'),
        tools: [
            ...MONEY_TOOLS,
            ...(subscriptions === null ? [] : SUBSCRIPTION_TOOLS),
            ...(savings === null ? [] : SAVINGS_TOOLS),
        ],
    };
}

/** The important thing about finances for the morning digest; null if there is none or it may not be shown to the AI. */
export async function getFinanceAlert(now: Date): Promise<string | null> {
    return (await loadAccess()).finance ? getMoneyAlert(now) : null;
}

/** Runs a finance tool and returns a confirmation for the chat; null if it is not a finance tool. */
export async function applyFinanceCall(call: ToolCall): Promise<string | null> {
    if (!FINANCE_TOOLS.some((tool) => tool.name === call.name)) return null;
    // The AI may repeat a call from an old message even when it was not given the tool.
    if (!(await loadAccess()).finance) return CALL_REFUSED;
    return (await applyMoneyCall(call)) ?? (await applySubscriptionCall(call)) ?? (await applySavingsCall(call));
}
