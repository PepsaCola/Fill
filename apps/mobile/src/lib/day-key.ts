/**
 * Дні в застосунку зберігаються ключами YYYY-MM-DD за місцевим часом.
 * Тут — розбір такого ключа й підписи для екрана.
 */

/** Ключ дня → Date опівночі за місцевим часом. */
export function parseDayKey(key: string): Date {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day);
}

/** Номер дня тижня з понеділка: 0 — пн, 6 — нд. */
export function weekdayIndex(key: string): number {
    return (parseDayKey(key).getDay() + 6) % 7;
}

/** «понеділок, 8 грудня». */
export function formatDayLong(key: string): string {
    return parseDayKey(key).toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** «пн, 8 грудня». */
export function formatDayWeekday(key: string): string {
    return parseDayKey(key).toLocaleDateString('uk-UA', { weekday: 'short', day: 'numeric', month: 'long' });
}

/** «8 грудня». */
export function formatDayMonth(key: string): string {
    return parseDayKey(key).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
}

/** «8 груд.» — для тісних підписів. */
export function formatDayShort(key: string): string {
    return parseDayKey(key).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' });
}