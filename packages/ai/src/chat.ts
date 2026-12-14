import { sendAnthropic } from './providers/anthropic';
import { sendOpenAiCompatible } from './providers/openai-compatible';
import { type AiSettings, getProvider, isAiConfigured } from './settings';
import { AiError, type ChatReply, type ChatRequest } from './types';

/** Надсилає розмову обраному провайдеру ШІ і повертає текст відповіді та виклики інструментів. */
export async function sendChat(settings: AiSettings, request: ChatRequest): Promise<ChatReply> {
    if (!isAiConfigured(settings)) {
        throw new AiError('not-configured', 'ШІ ще не налаштовано. Відкрий ⚙︎ і заповни модель та ключ.');
    }
    if (request.messages.length === 0 || request.messages[0].role !== 'user') {
        throw new AiError('other', 'Розмова має починатися з повідомлення користувача.');
    }

    const provider = getProvider(settings.providerId);
    const reply =
        provider.kind === 'anthropic'
            ? await sendAnthropic(settings, request)
            : await sendOpenAiCompatible(settings, request);

    if (!reply.text && reply.toolCalls.length === 0) {
        throw new AiError('empty', 'Модель повернула порожню відповідь.');
    }
    return reply;
}