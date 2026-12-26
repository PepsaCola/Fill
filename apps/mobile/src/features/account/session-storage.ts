import * as SecureStore from 'expo-secure-store';

// Сесія входу на телефоні: зберігаємо її в Keychain (iPhone) чи Keystore (Android).
// Захищене сховище не любить значень, довших за 2048 байтів, а сесія буває довшою, тому ділимо її на частини.
// Нову сесію пишемо в іншу комірку (a чи b) і лише потім перемикаємо на неї вказівник:
// якщо застосунок закриють посеред запису, лишиться ціла попередня сесія.

// Символ у JSON — до 3 байтів, тож 600 символів завжди вміщаються.
const CHUNK_LENGTH = 600;

// Сесія не потрапляє в резервні копії телефона й читається, лише коли він розблокований.
const OPTIONS: SecureStore.SecureStoreOptions = {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

type Slot = 'a' | 'b';
type Pointer = { slot: Slot; count: number };

const chunkKey = (key: string, slot: Slot, index: number) => `${key}.${slot}.${index}`;

async function readPointer(key: string): Promise<Pointer | null> {
    const raw = await SecureStore.getItemAsync(key, OPTIONS);
    const match = raw ? /^([ab]):(\d+)$/.exec(raw) : null;
    if (!match) return null;
    return { slot: match[1] === 'a' ? 'a' : 'b', count: Number(match[2]) };
}

async function deleteChunks(key: string, { slot, count }: Pointer): Promise<void> {
    for (let i = 0; i < count; i += 1) {
        await SecureStore.deleteItemAsync(chunkKey(key, slot, i), OPTIONS);
    }
}

async function read(key: string): Promise<string | null> {
    const pointer = await readPointer(key);
    if (!pointer) return null;
    const chunks: string[] = [];
    for (let i = 0; i < pointer.count; i += 1) {
        const chunk = await SecureStore.getItemAsync(chunkKey(key, pointer.slot, i), OPTIONS);
        // Частини бракує: краще увійти ще раз, ніж працювати із зіпсованою сесією.
        if (chunk === null) return null;
        chunks.push(chunk);
    }
    return chunks.join('');
}

async function write(key: string, value: string): Promise<void> {
    const previous = await readPointer(key);
    const slot: Slot = previous?.slot === 'a' ? 'b' : 'a';
    const count = Math.ceil(value.length / CHUNK_LENGTH);
    for (let i = 0; i < count; i += 1) {
        const chunk = value.slice(i * CHUNK_LENGTH, (i + 1) * CHUNK_LENGTH);
        await SecureStore.setItemAsync(chunkKey(key, slot, i), chunk, OPTIONS);
    }
    await SecureStore.setItemAsync(key, `${slot}:${count}`, OPTIONS);
    if (previous) await deleteChunks(key, previous);
}

async function remove(key: string): Promise<void> {
    const pointer = await readPointer(key);
    await SecureStore.deleteItemAsync(key, OPTIONS);
    if (pointer) await deleteChunks(key, pointer);
}

// Дії виконуємо по черзі: одночасні запис і читання переплутали б частини.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = queue.then(action);
    queue = result.catch(() => {});
    return result;
}

/** Сховище сесії для Supabase на телефоні. */
export const secureSessionStorage = {
    getItem: (key: string) => enqueue(() => read(key)),
    setItem: (key: string, value: string) => enqueue(() => write(key, value)),
    removeItem: (key: string) => enqueue(() => remove(key)),
};