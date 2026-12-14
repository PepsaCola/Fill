import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { type AiSettings, DEFAULT_AI_SETTINGS, parseAiSettings } from '@fill/ai';

const STORAGE_KEY = 'fill.ai-settings';

type WebStorage = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
};

// expo-secure-store не працює у вебі, тому там поки що localStorage.
// Для ПК-версії пізніше перейдемо на захищене сховище Electron.
function getWebStorage(): WebStorage | undefined {
    return (globalThis as { localStorage?: WebStorage }).localStorage;
}

async function readRaw(): Promise<string | null> {
    if (Platform.OS === 'web') {
        return getWebStorage()?.getItem(STORAGE_KEY) ?? null;
    }
    return SecureStore.getItemAsync(STORAGE_KEY);
}

async function writeRaw(value: string): Promise<void> {
    if (Platform.OS === 'web') {
        getWebStorage()?.setItem(STORAGE_KEY, value);
        return;
    }
    await SecureStore.setItemAsync(STORAGE_KEY, value);
}

export async function loadAiSettings(): Promise<AiSettings> {
    const raw = await readRaw();
    return raw ? parseAiSettings(raw) : DEFAULT_AI_SETTINGS;
}

export async function saveAiSettings(settings: AiSettings): Promise<void> {
    await writeRaw(JSON.stringify(settings));
}