export type ChatTurn = {
    role: 'user' | 'assistant';
    content: string;
};

/** JSON Schema параметрів інструмента. */
export type ToolParameters = {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
};

/** Дія, яку модель може попросити виконати застосунок. */
export type ToolDefinition = {
    name: string;
    /** Пояснення для моделі: що робить інструмент і коли його викликати. */
    description: string;
    parameters: ToolParameters;
};

/** Запит моделі виконати інструмент. Виконує (чи ні) уже сам застосунок. */
export type ToolCall = {
    name: string;
    input: Record<string, unknown>;
};

export type ChatRequest = {
    /** Інструкції для моделі: хто такий Fill і як відповідати. */
    system: string;
    /** Історія розмови. Перше повідомлення має бути від користувача. */
    messages: ChatTurn[];
    /** Інструменти, які модель може викликати. */
    tools?: ToolDefinition[];
};

export type ChatReply = {
    /** Текст відповіді. Може бути порожнім, якщо модель лише викликала інструмент. */
    text: string;
    toolCalls: ToolCall[];
};

export type AiErrorKind =
    | 'not-configured'
    | 'auth'
    | 'rate-limit'
    | 'network'
    | 'refusal'
    | 'empty'
    | 'other';

export class AiError extends Error {
    readonly kind: AiErrorKind;

    constructor(kind: AiErrorKind, message: string) {
        super(message);
        this.name = 'AiError';
        this.kind = kind;
    }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}