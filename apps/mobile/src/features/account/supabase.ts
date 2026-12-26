import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { secureSessionStorage } from './session-storage';

// Адреса проєкту й публічний ключ — з файлу apps/mobile/.env. Обидва значення потрапляють у застосунок,
// і це нормально: дані захищають правила доступу в базі. Секретному ключу (sb_secret_…) тут не місце.
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

const SESSION_KEY = 'fill.session';

let client: SupabaseClient | null = null;

/** Чи задано адресу й публічний ключ Supabase. Без них Fill працює як раніше, лише без входу. */
export function isAccountConfigured(): boolean {
    return /^https?:\/\/\S+$/.test(URL) && KEY.startsWith('sb_publishable_');
}

/** Спільний клієнт Supabase. Створюється під час першого звернення; null, якщо вхід не налаштовано. */
export function getSupabase(): SupabaseClient | null {
    if (!isAccountConfigured()) return null;
    if (client) return client;

    const created = createClient(URL, KEY, {
        auth: {
            storageKey: SESSION_KEY,
            // У браузері захищеного сховища немає, тож там сесія в localStorage.
            ...(Platform.OS === 'web' ? {} : { storage: secureSessionStorage }),
            persistSession: true,
            autoRefreshToken: true,
            // Вхід підтверджуємо кодом, а не посиланням із листа.
            detectSessionInUrl: false,
        },
    });
    if (Platform.OS !== 'web') {
        // У фоні таймери зупиняються: оновлюємо сесію лише тоді, коли Fill на екрані.
        AppState.addEventListener('change', (state) => {
            if (state === 'active') void created.auth.startAutoRefresh();
            else void created.auth.stopAutoRefresh();
        });
    }
    client = created;
    return created;
}