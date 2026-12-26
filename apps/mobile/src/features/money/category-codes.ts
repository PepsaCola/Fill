// Категорії, які створює сам Fill. У базі лежить код, а назву показуємо з цього файлу,
// тож іншою мовою ті самі дані матимуть інші назви. Перейменовану категорію показуємо так, як її назвала людина.

const NAMES = {
    groceries: 'Продукти',
    cafe: 'Кафе',
    transport: 'Транспорт',
    housing: 'Житло',
    communication: "Зв'язок",
    health: "Здоров'я",
    clothes: 'Одяг',
    entertainment: 'Розваги',
    gifts: 'Подарунки',
    other: 'Інше',
    salary: 'Зарплата',
    side_job: 'Підробіток',
    subscriptions: 'Підписки',
    transfers: 'Перекази',
} as const;

/** Коди зберігаються в базі, тож їх не перейменовуємо. */
export type CategoryCode = keyof typeof NAMES;

export function isCategoryCode(value: unknown): value is CategoryCode {
    return typeof value === 'string' && Object.hasOwn(NAMES, value);
}

/** Назва вбудованої категорії мовою застосунку. */
export function builtInName(code: CategoryCode): string {
    return NAMES[code];
}

/** Назва для показу: своя, якщо людина її задала, інакше вбудована. */
export function categoryName(row: { code: unknown; title: string }): string {
    if (row.title) return row.title;
    return isCategoryCode(row.code) ? builtInName(row.code) : 'Без назви';
}

/** Що записати в базу як назву: порожньо, якщо вона така сама, як вбудована. */
export function storedTitle(code: CategoryCode | null, title: string): string {
    return code !== null && title === builtInName(code) ? '' : title;
}

/**
 * Початкові категорії: у базі їхні id — номери в цьому списку, з 1. Назви тут — ті, що Fill до версії бази 18
 * записував у саму базу. За ними впізнаємо старі дані, тому не змінюй і не перекладай їх.
 */
export const DEFAULT_CATEGORIES: readonly (readonly [kind: string, oldTitle: string, badge: string, code: CategoryCode])[] = [
    ['expense', 'Продукти', 'cart', 'groceries'],
    ['expense', 'Кафе', 'food', 'cafe'],
    ['expense', 'Транспорт', 'bus', 'transport'],
    ['expense', 'Житло', 'home', 'housing'],
    ['expense', "Зв'язок", 'phone', 'communication'],
    ['expense', "Здоров'я", 'pill', 'health'],
    ['expense', 'Одяг', 'clothes', 'clothes'],
    ['expense', 'Розваги', 'party', 'entertainment'],
    ['expense', 'Подарунки', 'gift', 'gifts'],
    ['expense', 'Інше', 'box', 'other'],
    ['income', 'Зарплата', 'work', 'salary'],
    ['income', 'Підробіток', 'laptop', 'side_job'],
    ['income', 'Подарунки', 'gift', 'gifts'],
    ['income', 'Інше', 'box', 'other'],
];

/** Категорії, які Fill додавав згодом. Назви теж старі: не змінюй їх. */
export const LATER_CATEGORIES: readonly (readonly [kind: string, oldTitle: string, code: CategoryCode])[] = [
    ['expense', 'Підписки', 'subscriptions'],
    ['expense', 'Перекази', 'transfers'],
    ['income', 'Перекази', 'transfers'],
];

/**
 * Запис категорії від старої версії Fill, яка не знала кодів: додає код і прибирає вбудовану назву.
 * uid — спільний номер запису: у початкових категорій це default:1 … default:14.
 */
export function upgradeCategory<T extends Record<string, string | number | null>>(uid: string, payload: T): T {
    if ('code' in payload) return payload;
    const known = uid.startsWith('default:') ? DEFAULT_CATEGORIES[Number(uid.slice('default:'.length)) - 1] : undefined;
    if (known) {
        const [, oldTitle, , code] = known;
        return { ...payload, code, ...(payload.title === oldTitle ? { title: '' } : {}) };
    }
    const later = LATER_CATEGORIES.find(([kind, oldTitle]) => kind === payload.kind && oldTitle === payload.title);
    return later ? { ...payload, code: later[2], title: '' } : payload;
}