import { sendChat } from './chat';
import { listAnthropicModels } from './providers/anthropic';
import { type ModelInfo, listOpenAiCompatibleModels } from './providers/openai-compatible';
import { type AiSettings, type ProviderId, getProvider } from './settings';
import { AiError } from './types';

// Моделі, які не вміють вести текстовий чат: ембединги, зображення, відео, звук,
// керування комп'ютером тощо. Їх не показуємо в жодного провайдера.
const NON_CHAT_MODEL =
    /(embed|imagen|veo|tts|aqa|whisper|dall-e|moderation|transcribe|realtime|sora|lyria|image|audio|computer-use|robotics)/i;

// OpenAI: у чаті працюють лише GPT і o-моделі. Instruct-, пошукові, codex-, pro- і
// deep-research-моделі або не мають /chat/completions, або не вміють інструменти.
const OPENAI_CHAT_MODEL = /^(gpt-|o\d|chatgpt-)/i;
const OPENAI_UNSUPPORTED = /(instruct|search|codex|deep-research|-pro(-|$))/i;

// Gemini: лише моделі Gemini. Gemma не підтримує системні інструкції й інструменти,
// а live-моделі працюють тільки через окремий потоковий API.
const GEMINI_CHAT_MODEL = /^gemini-/i;
const GEMINI_UNSUPPORTED = /-live/i;

/** Чи досить даних, щоб запитати список моделей у провайдера. */
export function canListModels(settings: AiSettings): boolean {
    const provider = getProvider(settings.providerId);
    if (provider.kind === 'openai-compatible' && !settings.baseUrl.trim()) return false;
    if (provider.needsApiKey && !settings.apiKey.trim()) return false;
    return true;
}

/** Чи придатна модель для чату Fill у цього провайдера. */
function isChatModel(model: ModelInfo, providerId: ProviderId): boolean {
    const { id } = model;
    if (!id || NON_CHAT_MODEL.test(id)) return false;
    // Якщо провайдер прямо каже, що модель не вміє інструменти чи текст, вона не підходить.
    if (model.supportsTools === false || model.textOutput === false) return false;
    switch (providerId) {
        case 'openai':
            return OPENAI_CHAT_MODEL.test(id) && !OPENAI_UNSUPPORTED.test(id);
        case 'gemini':
            return GEMINI_CHAT_MODEL.test(id) && !GEMINI_UNSUPPORTED.test(id);
        default:
            return true;
    }
}

/** Новіші першими, якщо провайдер повідомляє дату; інакше порядок як у провайдера. */
function byNewest(a: ModelInfo, b: ModelInfo): number {
    if (a.created === undefined || b.created === undefined) return 0;
    return b.created - a.created;
}

/** Завантажує з провайдера список моделей, придатних для чату. */
export async function listModels(settings: AiSettings): Promise<string[]> {
    if (!canListModels(settings)) {
        throw new AiError('not-configured', 'Спершу введи ключ API, щоб побачити список моделей.');
    }

    const provider = getProvider(settings.providerId);
    const models: ModelInfo[] =
        provider.kind === 'anthropic'
            ? (await listAnthropicModels(settings)).map((id) => ({ id }))
            : await listOpenAiCompatibleModels(settings);

    const chatModels = models
        // Gemini віддає назви з префіксом «models/», а в запитах чату він не потрібен.
        .map((model) => ({ ...model, id: model.id.replace(/^models\//, '') }))
        .filter((model) => isChatModel(model, provider.id))
        .sort(byNewest)
        .map((model) => model.id);

    return [...new Set(chatModels)];
}

/**
 * Пробний запит до моделі: коротке «привіт» без інструментів.
 * Кидає AiError, якщо модель не відповіла; для перевірки перед вибором у списку.
 */
export async function checkModel(settings: AiSettings): Promise<void> {
    try {
        await sendChat(settings, {
            system: 'Це перевірка зв’язку. Відповідай одним словом.',
            messages: [{ role: 'user', content: 'Привіт' }],
        });
    } catch (error) {
        // Модель відповіла, хай і порожньо чи відмовою: отже, вона працює.
        if (error instanceof AiError && (error.kind === 'empty' || error.kind === 'refusal')) return;
        throw error;
    }
}

/**
 * Що означає помилка перевірки моделі:
 * - 'broken' — сама модель не працює (вимкнена, не знайдена, не підтримує чат);
 * - 'retry' — заважає мережа чи ліміт запитів, модель варто перевірити пізніше;
 * - 'fatal' — не підходить ключ чи налаштування, перевіряти інші моделі марно.
 */
export function classifyCheckError(error: unknown): 'broken' | 'retry' | 'fatal' {
    if (!(error instanceof AiError)) return 'retry';
    if (error.kind === 'other') return 'broken';
    if (error.kind === 'auth' || error.kind === 'not-configured') return 'fatal';
    return 'retry';
}