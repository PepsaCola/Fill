import type { AiSettings } from '../settings';
import { AiError, type ChatReply, type ChatRequest, type ToolCall, isRecord } from '../types';

type ErrorBody = { error?: { message?: string } };

type RawToolCall = {
    function?: { name?: string; arguments?: string | Record<string, unknown> };
};

type CompletionResponse = ErrorBody & {
    choices?: { message?: { content?: string | null; tool_calls?: RawToolCall[] | null } }[];
};

type ModelsResponse = ErrorBody & {
    data?: {
        id?: string;
        created?: number;
        /** OpenRouter: які параметри запиту підтримує модель, наприклад «tools». */
        supported_parameters?: string[];
        /** OpenRouter: що модель уміє видавати, наприклад «text» чи «image». */
        architecture?: { output_modalities?: string[] };
    }[];
};

/** Модель зі списку провайдера. Невідомі властивості лишаються undefined. */
export type ModelInfo = {
    id: string;
    /** Коли модель вийшла (секунди), якщо провайдер це повідомляє. */
    created?: number;
    supportsTools?: boolean;
    textOutput?: boolean;
};

// Помилки, якими сервери відповідають, коли модель не вміє викликати інструменти.
// Наприклад: «does not support tools» (Ollama), «No endpoints found that support tool use»
// (OpenRouter), «Function calling is not enabled for models/…» (Gemini).
const TOOLS_UNSUPPORTED =
    /((tool|function)[^.]*(not support|unsupported|not enabled))|((not support|unsupported|no endpoints)[^.]*(tool|function))/i;

// Помилки, якими сервери відповідають на застарілу або вимкнену модель.
// Наприклад, Gemini: «This model models/… is no longer available to new users».
const MODEL_RETIRED = /(no longer available|deprecated|discontinued|has been (shut down|retired)|model_not_found|does not exist)/i;
// Модель, яку сервер радить замість старої: «…use models/gemini-3.5-flash-lite…».
const SUGGESTED_MODEL = /\buse (?:the )?(?:models\/)?([a-z0-9][\w.\-\/]*[a-z0-9])/i;

/** Зрозуміле повідомлення про недоступну модель або null, якщо помилка інша. */
export function describeRetiredModel(model: string, details: string): string | null {
    if (!MODEL_RETIRED.test(details)) return null;
    const suggested = SUGGESTED_MODEL.exec(details)?.[1];
    const advice =
        suggested && suggested !== model
            ? `Провайдер радить «${suggested}»: вибери її в ⚙︎ → Модель.`
            : 'Вибери іншу в ⚙︎ → Модель.';
    return `Модель «${model}» більше недоступна. ${advice}`;
}

function endpoint(settings: AiSettings, path: string): string {
    return `${settings.baseUrl.trim().replace(/\/+$/, '')}${path}`;
}

function authHeaders(settings: AiSettings): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const apiKey = settings.apiKey.trim();
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    return headers;
}

/** Виконує запит і повертає JSON. Помилки HTTP перетворює на зрозумілі AiError. */
async function requestJson<T extends ErrorBody>(url: string, init: RequestInit): Promise<T> {
    let response: Response;
    try {
        response = await fetch(url, init);
    } catch {
        throw new AiError('network', `Не вдалося з’єднатися з ${url}`);
    }

    const raw: unknown = await response.json().catch(() => ({}));
    // Деякі провайдери (наприклад, Gemini) повертають помилку як масив з одним об'єктом.
    const data = (Array.isArray(raw) ? raw[0] ?? {} : raw) as T;

    if (!response.ok) {
        const details = data.error?.message ?? `HTTP ${response.status}`;
        if (response.status === 401 || response.status === 403) {
            throw new AiError('auth', `Ключ API не підходить: ${details}`);
        }
        if (response.status === 429) {
            throw new AiError('rate-limit', `Забагато запитів: ${details}`);
        }
        throw new AiError('other', `Помилка API: ${details}`);
    }
    return data;
}

/** Аргументи інструмента приходять JSON-рядком (а в деяких серверів — одразу об'єктом). */
function parseArguments(raw: string | Record<string, unknown> | undefined): Record<string, unknown> {
    if (isRecord(raw)) return raw;
    if (typeof raw !== 'string' || !raw.trim()) return {};
    try {
        const parsed: unknown = JSON.parse(raw);
        return isRecord(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

/** Будь-який сервер з OpenAI-сумісним API: OpenAI, Gemini, OpenRouter, Ollama тощо. */
export async function sendOpenAiCompatible(
    settings: AiSettings,
    request: ChatRequest,
): Promise<ChatReply> {
    try {
        return await complete(settings, request);
    } catch (error) {
        const retired =
            error instanceof AiError && error.kind === 'other'
                ? describeRetiredModel(settings.model.trim(), error.message)
                : null;
        if (retired) throw new AiError('other', retired);
        // Модель не вміє інструменти: відповідаємо без них. Розмова працює,
        // а дії (задачі, цілі, гроші) Fill із цією моделлю виконати не зможе.
        const hasTools = (request.tools ?? []).length > 0;
        if (hasTools && error instanceof AiError && error.kind === 'other' && TOOLS_UNSUPPORTED.test(error.message)) {
            return complete(settings, { ...request, tools: [] });
        }
        throw error;
    }
}

async function complete(settings: AiSettings, request: ChatRequest): Promise<ChatReply> {
    const tools = request.tools ?? [];
    const data = await requestJson<CompletionResponse>(endpoint(settings, '/chat/completions'), {
        method: 'POST',
        headers: authHeaders(settings),
        body: JSON.stringify({
            model: settings.model.trim(),
            messages: [{ role: 'system', content: request.system }, ...request.messages],
            ...(tools.length > 0
                ? {
                    tools: tools.map((tool) => ({
                        type: 'function',
                        function: {
                            name: tool.name,
                            description: tool.description,
                            parameters: tool.parameters,
                        },
                    })),
                }
                : {}),
        }),
    });

    const message = data.choices?.[0]?.message;
    const toolCalls: ToolCall[] = (message?.tool_calls ?? [])
        .filter((call) => typeof call.function?.name === 'string')
        .map((call) => ({
            name: call.function?.name ?? '',
            input: parseArguments(call.function?.arguments),
        }));

    return { text: message?.content?.trim() ?? '', toolCalls };
}

export async function listOpenAiCompatibleModels(settings: AiSettings): Promise<ModelInfo[]> {
    const data = await requestJson<ModelsResponse>(endpoint(settings, '/models'), {
        method: 'GET',
        headers: authHeaders(settings),
    });
    const models: ModelInfo[] = [];
    for (const m of data.data ?? []) {
        if (typeof m.id !== 'string' || !m.id) continue;
        const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : undefined;
        const outputs = Array.isArray(m.architecture?.output_modalities) ? m.architecture.output_modalities : undefined;
        models.push({
            id: m.id,
            created: typeof m.created === 'number' ? m.created : undefined,
            supportsTools: params ? params.includes('tools') : undefined,
            textOutput: outputs ? outputs.includes('text') : undefined,
        });
    }
    return models;
}