import AsyncStorage from '@react-native-async-storage/async-storage';

import { type AiSettings, checkModel, classifyCheckError } from '@fill/ai';

/** Результати пробних запитів до моделей: які відповіли, а які ні. */
const STORAGE_KEY = 'fill.model-checks.v1';

// Робочу модель перевіряємо знову через 3 дні, непрацюючу — через 30.
const WORKING_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const BROKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Скільки пробних запитів іде одночасно: не впираємося в ліміти провайдера.
const PARALLEL_CHECKS = 4;

export type ModelCheck = {
    ok: boolean;
    /** Коли перевіряли (мс). */
    at: number;
};

export type ModelChecks = Record<string, ModelCheck>;

export type ModelStatus = 'working' | 'broken' | 'unknown';

type Stored = Record<string, ModelChecks>;

/** Короткий відбиток ключа: доступні моделі залежать від акаунта, а сам ключ не зберігаємо. */
function fingerprint(text: string): string {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
    return hash.toString(36);
}

function sourceKey(settings: AiSettings): string {
    return `${settings.providerId}|${settings.baseUrl.trim()}|${fingerprint(settings.apiKey.trim())}`;
}

function isCheck(value: unknown): value is ModelCheck {
    if (typeof value !== 'object' || value === null) return false;
    const record = value as Record<string, unknown>;
    return typeof record.ok === 'boolean' && typeof record.at === 'number';
}

async function loadAll(): Promise<Stored> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const data: unknown = JSON.parse(raw);
        if (typeof data !== 'object' || data === null) return {};
        const result: Stored = {};
        for (const [source, checks] of Object.entries(data as Record<string, unknown>)) {
            if (typeof checks !== 'object' || checks === null) continue;
            const valid: ModelChecks = {};
            for (const [model, check] of Object.entries(checks as Record<string, unknown>)) {
                if (isCheck(check)) valid[model] = check;
            }
            result[source] = valid;
        }
        return result;
    } catch {
        return {};
    }
}

export async function loadModelChecks(settings: AiSettings): Promise<ModelChecks> {
    return (await loadAll())[sourceKey(settings)] ?? {};
}

export async function saveModelChecks(settings: AiSettings, checks: ModelChecks): Promise<void> {
    if (Object.keys(checks).length === 0) return;
    const all = await loadAll();
    const key = sourceKey(settings);
    all[key] = { ...all[key], ...checks };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(all));
}

/** Що відомо про модель; застарілий результат вважається невідомим. */
export function modelStatus(check: ModelCheck | undefined, now = Date.now()): ModelStatus {
    if (!check) return 'unknown';
    const ttl = check.ok ? WORKING_TTL_MS : BROKEN_TTL_MS;
    if (now - check.at > ttl) return 'unknown';
    return check.ok ? 'working' : 'broken';
}

type VerifyOptions = {
    /** Викликається після кожної перевіреної моделі. */
    onResult: (model: string, check: ModelCheck | null) => void;
    /** Якщо повертає true, нові перевірки не починаються. */
    isCancelled: () => boolean;
};

/**
 * Надсилає кожній моделі пробний запит і повертає результати.
 * Модель, яку не вдалося перевірити через мережу чи ліміт, лишається невідомою (null).
 * Помилку ключа кидає одразу: перевіряти інші моделі тоді марно.
 */
export async function verifyModels(
    settings: AiSettings,
    models: string[],
    { onResult, isCancelled }: VerifyOptions,
): Promise<ModelChecks> {
    const results: ModelChecks = {};
    const queue = [...models];
    let fatal: unknown = null;

    const worker = async () => {
        while (queue.length > 0 && fatal === null && !isCancelled()) {
            const model = queue.shift();
            if (!model) return;
            let check: ModelCheck | null;
            try {
                await checkModel({ ...settings, model });
                check = { ok: true, at: Date.now() };
            } catch (error) {
                const kind = classifyCheckError(error);
                if (kind === 'fatal') {
                    fatal = error;
                    return;
                }
                check = kind === 'broken' ? { ok: false, at: Date.now() } : null;
            }
            if (check) results[model] = check;
            if (!isCancelled()) onResult(model, check);
        }
    };

    await Promise.all(Array.from({ length: PARALLEL_CHECKS }, worker));
    await saveModelChecks(settings, results);
    if (fatal !== null) throw fatal;
    return results;
}