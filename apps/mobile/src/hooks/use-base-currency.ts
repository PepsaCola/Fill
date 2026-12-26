import { useEffect, useSyncExternalStore } from 'react';

import { loadBaseCurrency } from '@/features/money/base-currency';
import {
    type Currency,
    DEFAULT_CURRENCY,
    applyBaseCurrency,
    knownBaseCurrency,
    subscribeToBaseCurrency,
} from '@/features/money/money-format';
import { subscribeToRemoteChanges } from '@/features/sync/sync';

/** Основна валюта; null — її ще не прочитано з бази. Екран оновиться сам, коли валюту змінять. */
export function useBaseCurrency(): Currency | null {
    const currency = useSyncExternalStore(subscribeToBaseCurrency, knownBaseCurrency, knownBaseCurrency);
    useEffect(() => {
        // Базу не відкрито: про це скаже сам екран, коли читатиме дані.
        loadBaseCurrency().catch(() => {
            if (knownBaseCurrency() === null) applyBaseCurrency(DEFAULT_CURRENCY);
        });
        // Валюту могли змінити на іншому пристрої.
        return subscribeToRemoteChanges(() => void loadBaseCurrency().catch(() => {}));
    }, []);
    return currency;
}
