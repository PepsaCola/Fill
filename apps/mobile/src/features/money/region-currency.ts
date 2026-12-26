import type { Currency } from './money-format';

// Здогад, якою валютою користується людина: за часовим поясом і регіоном пристрою.
// Нічого не питаємо й нікуди не надсилаємо. Це лише підказка: валюту людина підтверджує сама.

const EURO_ZONES = [
    'Amsterdam', 'Athens', 'Berlin', 'Bratislava', 'Brussels', 'Dublin', 'Helsinki', 'Lisbon', 'Ljubljana', 'Luxembourg',
    'Madrid', 'Malta', 'Paris', 'Riga', 'Rome', 'Sofia', 'Tallinn', 'Vienna', 'Vilnius', 'Zagreb',
];

const ZONES: Record<string, Currency> = {
    'Europe/Kyiv': 'UAH',
    // Старі назви: їх досі повертають деякі системи.
    'Europe/Kiev': 'UAH',
    'Europe/Uzhgorod': 'UAH',
    'Europe/Zaporozhye': 'UAH',
    'Europe/Warsaw': 'PLN',
    'Europe/London': 'GBP',
    'Asia/Nicosia': 'EUR',
    ...Object.fromEntries(EURO_ZONES.map((city) => [`Europe/${city}`, 'EUR' as const])),
};

const EURO_REGIONS = 'AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ');

const REGIONS: Record<string, Currency> = {
    UA: 'UAH',
    PL: 'PLN',
    GB: 'GBP',
    US: 'USD',
    ...Object.fromEntries(EURO_REGIONS.map((region) => [region, 'EUR' as const])),
};

/**
 * Валюта для часового поясу й мови («uk-UA»), або null, якщо здогадатися не вийшло.
 * Пояс важливіший: англійська система з регіоном США часто стоїть і в тих, хто живе деінде.
 */
export function currencyFor(timeZone: string | undefined, locale: string | undefined): Currency | null {
    const region = locale?.match(/[-_]([A-Z]{2})(?=$|[-_])/)?.[1];
    return ZONES[timeZone ?? ''] ?? REGIONS[region ?? ''] ?? null;
}

/** Здогад для цього пристрою. */
export function guessCurrency(): Currency | null {
    try {
        const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
        return currencyFor(timeZone, locale);
    } catch {
        return null;
    }
}
