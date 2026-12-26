import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { getSupabase, isAccountConfigured } from './supabase';

// Без інтернету Supabase пробує оновити сесію до пів хвилини. Стільки крутити індикатор не варто.
const SLOW_CHECK_MS = 4000;

export type AccountState =
    | { status: 'loading' }
    /** У застосунку не задано адресу Supabase. */
    | { status: 'off' }
    /** Сесія є, але без інтернету її не вдалося оновити. */
    | { status: 'offline' }
    | { status: 'signed-out' }
    | { status: 'signed-in'; email: string };

/** Стан акаунта: оновлюється сам після входу, виходу чи зміни сесії. */
export function useAccount(): AccountState {
    const [state, setState] = useState<AccountState>(() => ({
        status: isAccountConfigured() ? 'loading' : 'off',
    }));

    useEffect(() => {
        const client = getSupabase();
        if (!client) return;
        let active = true;
        const slowCheck = setTimeout(() => {
            setState((current) => (current.status === 'loading' ? { status: 'offline' } : current));
        }, SLOW_CHECK_MS);
        const { data } = client.auth.onAuthStateChange((event, session) => {
            if (!active) return;
            if (session) {
                setState({ status: 'signed-in', email: session.user.email ?? '' });
                return;
            }
            if (event !== 'INITIAL_SESSION') {
                setState({ status: 'signed-out' });
                return;
            }
            // Сесії немає або її не вдалося оновити без інтернету: це різні речі.
            // Усередині обробника Supabase викликати не можна, тому чекаємо, доки він завершиться.
            setTimeout(() => {
                client.auth
                    .getSession()
                    .then((result) => {
                        if (!active) return;
                        if (result.data.session) {
                            setState({ status: 'signed-in', email: result.data.session.user.email ?? '' });
                        } else {
                            setState({ status: isAuthRetryableFetchError(result.error) ? 'offline' : 'signed-out' });
                        }
                    })
                    .catch(() => {
                        if (active) setState({ status: 'signed-out' });
                    });
            }, 0);
        });
        return () => {
            active = false;
            clearTimeout(slowCheck);
            data.subscription.unsubscribe();
        };
    }, []);

    return state;
}