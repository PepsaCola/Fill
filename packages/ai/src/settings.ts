export type ProviderKind = 'anthropic' | 'openai-compatible';

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'openrouter' | 'ollama' | 'custom';

export type ProviderPreset = {
    id: ProviderId;
    label: string;
    kind: ProviderKind;
    /** Базова адреса API. Для Anthropic порожня: SDK знає її сам. */
    baseUrl: string;
    needsApiKey: boolean;
    suggestedModels: string[];
    apiKeyUrl?: string;
    note?: string;
};

export const PROVIDERS: ProviderPreset[] = [
    {
        id: 'anthropic',
        label: 'Claude',
        kind: 'anthropic',
        baseUrl: '',
        needsApiKey: true,
        suggestedModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
        apiKeyUrl: 'https://platform.claude.com',
    },
    {
        id: 'openai',
        label: 'OpenAI',
        kind: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        needsApiKey: true,
        suggestedModels: [],
        apiKeyUrl: 'https://platform.openai.com/api-keys',
        note: 'Впиши назву моделі з кабінету OpenAI.',
    },
    {
        id: 'gemini',
        label: 'Gemini',
        kind: 'openai-compatible',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        needsApiKey: true,
        suggestedModels: [],
        apiKeyUrl: 'https://aistudio.google.com/apikey',
        note: 'Впиши назву моделі з Google AI Studio.',
    },
    {
        id: 'openrouter',
        label: 'OpenRouter',
        kind: 'openai-compatible',
        baseUrl: 'https://openrouter.ai/api/v1',
        needsApiKey: true,
        suggestedModels: [],
        apiKeyUrl: 'https://openrouter.ai/keys',
        note: 'Один ключ для сотень моделей. Назва моделі має вигляд «постачальник/модель».',
    },
    {
        id: 'ollama',
        label: 'Ollama (локально)',
        kind: 'openai-compatible',
        baseUrl: 'http://localhost:11434/v1',
        needsApiKey: false,
        suggestedModels: [],
        note: 'Модель працює на твоєму ПК. Для телефона заміни localhost на IP комп’ютера.',
    },
    {
        id: 'custom',
        label: 'Інший',
        kind: 'openai-compatible',
        baseUrl: '',
        needsApiKey: false,
        suggestedModels: [],
        note: 'Будь-який сервер з OpenAI-сумісним API.',
    },
];

export type AiSettings = {
    providerId: ProviderId;
    baseUrl: string;
    model: string;
    apiKey: string;
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
    providerId: 'anthropic',
    baseUrl: '',
    model: 'claude-opus-5-5',
    apiKey: '',
};

export function getProvider(id: ProviderId): ProviderPreset {
    return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
}

/** Налаштування за замовчуванням для вибраного провайдера. */
export function settingsForProvider(id: ProviderId): AiSettings {
    const provider = getProvider(id);
    return {
        providerId: provider.id,
        baseUrl: provider.baseUrl,
        model: provider.suggestedModels[0] ?? '',
        apiKey: '',
    };
}

export function isAiConfigured(settings: AiSettings): boolean {
    const provider = getProvider(settings.providerId);
    if (!settings.model.trim()) return false;
    if (provider.kind === 'openai-compatible' && !settings.baseUrl.trim()) return false;
    if (provider.needsApiKey && !settings.apiKey.trim()) return false;
    return true;
}

function isProviderId(value: unknown): value is ProviderId {
    return typeof value === 'string' && PROVIDERS.some((p) => p.id === value);
}

/** Безпечно читає збережені налаштування. Якщо дані пошкоджені, повертає значення за замовчуванням. */
export function parseAiSettings(raw: string): AiSettings {
    try {
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return DEFAULT_AI_SETTINGS;
        const record = data as Record<string, unknown>;
        if (!isProviderId(record.providerId)) return DEFAULT_AI_SETTINGS;
        return {
            providerId: record.providerId,
            baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl : '',
            model: typeof record.model === 'string' ? record.model : '',
            apiKey: typeof record.apiKey === 'string' ? record.apiKey : '',
        };
    } catch {
        return DEFAULT_AI_SETTINGS;
    }
}