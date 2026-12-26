import type { SupabaseClient } from '@supabase/supabase-js';

import { getSupabase } from '@/features/account/supabase';

import {
    type OutgoingChange,
    type PendingChange,
    type RemoteRecord,
    applyIncoming,
    eachPending,
    linkAccount,
    loadSyncState,
    markSent,
    saveIncoming,
    saveSyncedAt,
    turnSyncOff,
} from './sync-store';

// Обмін із сервером: спершу забираємо чужі зміни, потім віддаємо свої.
// Усі дії йдуть по черзі, тож вимкнення чи зміна акаунта не трапиться посеред обміну.

const PULL_LIMIT = 500;
// Обмеження сервера: не більше 500 змін за раз і 64 КБ на запис. Беремо із запасом.
const PUSH_LIMIT = 400;
const PUSH_BYTES = 1_000_000;
const RECORD_BYTES = 60_000;
const UID_BYTES = 1024;
// Без межі завислий запит зупинив би синхронізацію до перезапуску.
const REQUEST_TIMEOUT_MS = 30_000;
// Скільки разів поспіль повторити обмін, якщо під час нього з'явилися нові зміни.
const MAX_ROUNDS = 3;

export type SyncErrorCode = 'offline' | 'signed_out' | 'not_ready' | 'limit' | 'server' | 'local';

export type SyncStatus = {
    /** Чи ввімкнено синхронізацію для акаунта, в який зараз виконано вхід. */
    isOn: boolean;
    /** На пристрої дані, які раніше синхронізувалися з іншим акаунтом. */
    isOtherAccount: boolean;
    isRunning: boolean;
    syncedAt: number | null;
    error: SyncErrorCode | null;
};

class SyncError extends Error {
    constructor(readonly code: SyncErrorCode | 'bad_data') {
        super(code);
    }
}

// --- Стан для екранів ---

let status: SyncStatus | null = null;
const statusListeners = new Set<() => void>();
const dataListeners = new Set<() => void>();

function setStatus(change: Partial<SyncStatus>): void {
    status = {
        isOn: false,
        isOtherAccount: false,
        isRunning: false,
        syncedAt: null,
        error: null,
        ...status,
        ...change,
    };
    for (const listener of statusListeners) listener();
}

/** Стан синхронізації; null, доки його не прочитано з бази. */
export function getSyncStatus(): SyncStatus | null {
    return status;
}

export function subscribeToSyncStatus(listener: () => void): () => void {
    statusListeners.add(listener);
    return () => {
        statusListeners.delete(listener);
    };
}

/** Викликає listener, коли з іншого пристрою прийшли нові дані. */
export function subscribeToRemoteChanges(listener: () => void): () => void {
    dataListeners.add(listener);
    return () => {
        dataListeners.delete(listener);
    };
}

// --- Запити ---

type Session = { userId: string; token: string };

async function currentSession(client: SupabaseClient): Promise<Session | null> {
    const { data, error } = await client.auth.getSession();
    if (data.session) return { userId: data.session.user.id, token: data.session.access_token };
    // Сесія є, але без інтернету її не вдалося оновити.
    if (error?.name === 'AuthRetryableFetchError') throw new SyncError('offline');
    return null;
}

/**
 * Ключ доступу саме того акаунта, з яким синхронізується пристрій. Беремо його перед кожним запитом:
 * якщо людина тим часом увійшла в інший акаунт, дані не потраплять до нього.
 */
async function bearerOf(client: SupabaseClient, account: string): Promise<string> {
    const session = await currentSession(client);
    if (session?.userId !== account) throw new SyncError('signed_out');
    return `Bearer ${session.token}`;
}

function toSyncError(httpStatus: number, code: string | undefined): SyncError {
    if (!httpStatus) return new SyncError('offline');
    if (httpStatus === 401) return new SyncError('signed_out');
    // На сервері немає таблиці чи функції: не виконано файл із папки supabase/migrations.
    if (code === 'PGRST202' || code === 'PGRST205' || code === '42P01' || code === '42883') return new SyncError('not_ready');
    if (code === '54000') return new SyncError('limit');
    // Акаунт видалили на іншому пристрої, а пропуск тут ще не прострочився.
    if (code === '23503') return new SyncError('signed_out');
    if (/^2[23]/.test(code ?? '')) return new SyncError('bad_data');
    return new SyncError('server');
}

/** Дає запиту обмежений час. */
async function withTimeout<T>(request: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        return await request(controller.signal);
    } finally {
        clearTimeout(timeout);
    }
}

/** Забирає зміни, новіші за останню отриману, і складає їх у «вхідні». */
async function pull(client: SupabaseClient, account: string): Promise<void> {
    let { cursor } = await loadSyncState();
    while (true) {
        const bearer = await bearerOf(client, account);
        const { data, error, status: httpStatus } = await withTimeout((signal) =>
            client
                .from('sync_records')
                .select('entity, uid, version, changed_at, deleted, format, encrypted, payload')
                .gt('version', cursor)
                .order('version')
                .limit(PULL_LIMIT)
                .abortSignal(signal)
                .setHeader('Authorization', bearer),
        );
        if (error) throw toSyncError(httpStatus, error.code);
        const records = data as RemoteRecord[];
        if (records.length === 0) return;
        cursor = records[records.length - 1].version;
        await saveIncoming(records, cursor);
        if (records.length < PULL_LIMIT) return;
    }
}

function byteLength(value: unknown): number {
    return new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length;
}

// Зміни, які сервер не прийняв. До наступного запуску чи нової правки їх не повторюємо.
const refused = new Set<string>();
const refusedKey = ({ change, revision }: PendingChange) => `${change.entity}:${change.uid}:${revision}`;

/** Надсилає пакет. Повертає false, якщо між нашими змінами були чужі й треба забрати їх. */
async function send(client: SupabaseClient, account: string, batch: PendingChange[]): Promise<boolean> {
    const bearer = await bearerOf(client, account);
    const changes: OutgoingChange[] = batch.map(({ change }) => change);
    const { data, error, status: httpStatus } = await withTimeout((signal) =>
        client.rpc('sync_push', { changes }).abortSignal(signal).setHeader('Authorization', bearer),
    );
    if (error) {
        const failure = toSyncError(httpStatus, error.code);
        if (failure.code !== 'bad_data') throw failure;
        // Один зіпсований запис не має зупиняти решту: ділимо пакет, доки не знайдемо його.
        if (batch.length === 1) {
            refused.add(refusedKey(batch[0]));
            return true;
        }
        const middle = Math.ceil(batch.length / 2);
        const first = await send(client, account, batch.slice(0, middle));
        return (await send(client, account, batch.slice(middle))) && first;
    }
    const version = Number(data);
    const { cursor } = await loadSyncState();
    const isContiguous = version - batch.length === cursor;
    await markSent(batch, isContiguous ? version : null);
    return isContiguous;
}

/** Надсилає невідправлені зміни пакетами. Повертає false, якщо після цього треба ще раз забрати чужі. */
async function push(client: SupabaseClient, account: string): Promise<boolean> {
    let isComplete = true;
    let batch: PendingChange[] = [];
    let bytes = 0;
    const flush = async () => {
        if (batch.length === 0) return;
        const sending = batch;
        batch = [];
        bytes = 0;
        if (!(await send(client, account, sending))) isComplete = false;
    };
    await eachPending(async (pending) => {
        const size = byteLength(pending.change);
        if (size > RECORD_BYTES || byteLength(pending.change.uid) > UID_BYTES) return;
        if (refused.has(refusedKey(pending))) return;
        if (batch.length >= PUSH_LIMIT || bytes + size > PUSH_BYTES) await flush();
        batch.push(pending);
        bytes += size;
    });
    await flush();
    return isComplete;
}

// --- Керування ---

let queue: Promise<unknown> = Promise.resolve();
let waiting: Promise<void> | null = null;

function enqueue<T>(action: () => Promise<T>): Promise<T> {
    const run = queue.then(action);
    queue = run.catch(() => {});
    return run;
}

/** Перечитує, чи ввімкнено синхронізацію для теперішнього акаунта. Повертає його id, якщо так. */
async function refreshStatus(client: SupabaseClient): Promise<string | null> {
    const state = await loadSyncState();
    // Поки синхронізацію не вмикали, сервер не чіпаємо.
    if (!state.account) {
        setStatus({ isOn: false, isOtherAccount: false, syncedAt: null });
        return null;
    }
    const session = await currentSession(client);
    const isSame = session?.userId === state.account;
    const isOn = isSame && state.enabled;
    setStatus({
        isOn,
        isOtherAccount: session !== null && !isSame,
        syncedAt: isSame ? state.syncedAt : null,
        ...(isOn ? {} : { error: null }),
    });
    return isOn ? state.account : null;
}

async function runSync(): Promise<void> {
    const client = getSupabase();
    if (!client) return;
    try {
        const account = await refreshStatus(client);
        if (!account) return;
        setStatus({ isRunning: true });
        for (let round = 0; round < MAX_ROUNDS; round += 1) {
            await pull(client, account);
            const changed = await applyIncoming();
            if (changed > 0) for (const listener of dataListeners) listener();
            if (await push(client, account)) break;
        }
        const now = Date.now();
        await saveSyncedAt(now);
        setStatus({ syncedAt: now, error: null });
    } catch (error) {
        const code = error instanceof SyncError ? error.code : 'local';
        setStatus({ error: code === 'bad_data' ? 'server' : code });
    } finally {
        if (status?.isRunning) setStatus({ isRunning: false });
    }
}

/** Синхронізує, якщо це ввімкнено. Помилки показує стан, а не виняток. Викликати можна будь-коли. */
export function syncNow(): Promise<void> {
    // Обмін, що вже чекає в черзі, забере й наші зміни.
    if (!waiting) {
        waiting = enqueue(() => {
            waiting = null;
            return runSync();
        });
    }
    return waiting;
}

/** Вмикає синхронізацію для акаунта, в який виконано вхід, і одразу обмінюється даними. */
export async function enableSync(): Promise<void> {
    const client = getSupabase();
    if (!client) return;
    try {
        await enqueue(async () => {
            const session = await currentSession(client);
            if (!session) throw new SyncError('signed_out');
            await linkAccount(session.userId);
            refused.clear();
        });
    } catch (error) {
        const code = error instanceof SyncError && error.code !== 'bad_data' ? error.code : 'local';
        setStatus({ error: code });
        return;
    }
    await syncNow();
}

/** Вимикає обмін на цьому пристрої. Дані лишаються і тут, і в акаунті. */
export async function disableSync(): Promise<void> {
    await enqueue(turnSyncOff);
    setStatus({ isOn: false, error: null });
}