import Anthropic from '@anthropic-ai/sdk';

import type { AiSettings } from '../settings';
import { AiError, type ChatReply, type ChatRequest, type ToolCall, isRecord } from '../types';

// Моделі, які підтримують параметр effort. Для чату достатньо 'low':
// відповіді швидші й дешевші, а якість розмови не страждає.
// Старішим моделям (Sonnet 4.5, Haiku 4.5, Claude 3) цей параметр не можна передавати.
const EFFORT_MODEL = /^claude-(fable-|mythos-|opus-5|sonnet-5|haiku-5|opus-4-[5-8]|sonnet-4-6)/;

// Моделі, для яких вмикаємо серверний резерв: якщо модель відмовиться
// відповідати, API саме повторить запит на іншій моделі в тому ж виклику.
const FALLBACK_MODELS = new Set([
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-opus-5-5',
    'claude-opus-5',
    'claude-sonnet-5-5',
]);

// Моделі Claude 3 (крім 3.7) не дозволяють відповідь довшу за 4096 токенів.
const SHORT_OUTPUT_MODEL = /^claude-3-(opus|sonnet|haiku|5-)/;

function maxOutputTokens(model: string): number {
    return SHORT_OUTPUT_MODEL.test(model) ? 4096 : 16000;
}

function createClient(settings: AiSettings): Anthropic {
    // Ключ належить самому користувачу і зберігається лише на його пристрої,
    // тому прямий виклик API з браузера (веб-версія) тут допустимий.
    return new Anthropic({ apiKey: settings.apiKey.trim(), dangerouslyAllowBrowser: true });
}

function toAiError(error: unknown, model?: string): AiError {
    if (error instanceof AiError) return error;
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
        return new AiError('auth', 'Ключ API не підходить. Перевір його в налаштуваннях.');
    }
    if (error instanceof Anthropic.RateLimitError) {
        return new AiError('rate-limit', 'Забагато запитів або закінчився баланс. Спробуй трохи пізніше.');
    }
    if (error instanceof Anthropic.NotFoundError) {
        return new AiError(
            'other',
            model ? `Модель «${model}» не знайдена. Обери іншу в налаштуваннях.` : 'Не знайдено.',
        );
    }
    if (error instanceof Anthropic.APIConnectionError) {
        return new AiError('network', 'Немає з’єднання з Claude. Перевір інтернет.');
    }
    if (error instanceof Anthropic.APIError) {
        return new AiError('other', `Помилка Claude API (${error.status ?? '?'}): ${error.message}`);
    }
    return new AiError('other', error instanceof Error ? error.message : 'Невідома помилка');
}

export async function sendAnthropic(settings: AiSettings, request: ChatRequest): Promise<ChatReply> {
    const client = createClient(settings);
    const model = settings.model.trim();
    const tools = request.tools ?? [];

    try {
        const response = await client.beta.messages.create({
            model,
            max_tokens: maxOutputTokens(model),
            system: request.system,
            messages: request.messages,
            ...(tools.length > 0
                ? {
                    tools: tools.map((tool) => ({
                        name: tool.name,
                        description: tool.description,
                        input_schema: tool.parameters,
                    })),
                }
                : {}),
            ...(EFFORT_MODEL.test(model) ? { output_config: { effort: 'low' as const } } : {}),
            ...(FALLBACK_MODELS.has(model)
                ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
                : {}),
        });

        if (response.stop_reason === 'refusal') {
            throw new AiError('refusal', 'Модель відмовилась відповідати на це повідомлення.');
        }
        if (response.stop_reason === 'max_tokens' && response.content.every((block) => block.type !== 'text')) {
            throw new AiError('empty', 'Модель не встигла відповісти: відповідь вийшла задовгою. Спробуй ще раз.');
        }

        let text = '';
        const toolCalls: ToolCall[] = [];
        for (const block of response.content) {
            if (block.type === 'text') text += block.text;
            if (block.type === 'tool_use') {
                toolCalls.push({ name: block.name, input: isRecord(block.input) ? block.input : {} });
            }
        }
        return { text: text.trim(), toolCalls };
    } catch (error) {
        throw toAiError(error, model);
    }
}

/** Список моделей, доступних із цим ключем. API віддає новіші першими. */
export async function listAnthropicModels(settings: AiSettings): Promise<string[]> {
    const client = createClient(settings);
    try {
        const ids: string[] = [];
        for await (const model of client.models.list()) {
            ids.push(model.id);
        }
        return ids;
    } catch (error) {
        throw toAiError(error);
    }
}