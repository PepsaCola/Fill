import type { SymbolViewProps } from 'expo-symbols';

type SymbolName = SymbolViewProps['name'];

/** Кольори значків: свій відтінок для світлої й темної теми. */
export const BADGE_COLORS = {
    violet: { light: '#6D4AFF', dark: '#8B70FF' },
    blue: { light: '#2F7CF6', dark: '#5B9BFF' },
    teal: { light: '#0E9494', dark: '#35C2C2' },
    green: { light: '#1FA774', dark: '#3CCB95' },
    amber: { light: '#C77F00', dark: '#F2B13D' },
    orange: { light: '#F2603F', dark: '#FF7A5C' },
    pink: { light: '#D6409F', dark: '#F06BBE' },
    slate: { light: '#6E6A85', dark: '#A19DB8' },
} as const;

export type BadgeColor = keyof typeof BADGE_COLORS;

type BadgeDef = {
    /** Як значок називається для людини і для ШІ. */
    label: string;
    symbol: SymbolName;
    color: BadgeColor;
};

// Значки цілей і категорій: SF Symbols на iPhone, Material Symbols на Android і в браузері.
// Ключі зберігаються в базі, тож їх не перейменовуємо.
const BADGES = {
    // Цілі
    flag: { label: 'прапорець', symbol: { ios: 'flag.fill', android: 'flag', web: 'flag' }, color: 'violet' },
    book: { label: 'книга', symbol: { ios: 'book.fill', android: 'menu_book', web: 'menu_book' }, color: 'blue' },
    run: { label: 'біг', symbol: { ios: 'figure.run', android: 'directions_run', web: 'directions_run' }, color: 'orange' },
    dumbbell: { label: 'спорт', symbol: { ios: 'dumbbell.fill', android: 'fitness_center', web: 'fitness_center' }, color: 'orange' },
    meditate: { label: 'медитація', symbol: { ios: 'figure.mind.and.body', android: 'self_improvement', web: 'self_improvement' }, color: 'teal' },
    laptop: { label: 'ноутбук', symbol: { ios: 'laptopcomputer', android: 'laptop_mac', web: 'laptop_mac' }, color: 'violet' },
    music: { label: 'музика', symbol: { ios: 'music.note', android: 'music_note', web: 'music_note' }, color: 'pink' },
    language: { label: 'мова', symbol: { ios: 'character.bubble.fill', android: 'translate', web: 'translate' }, color: 'teal' },
    write: { label: 'письмо', symbol: { ios: 'pencil.line', android: 'edit_note', web: 'edit_note' }, color: 'amber' },
    palette: { label: 'малювання', symbol: { ios: 'paintpalette.fill', android: 'palette', web: 'palette' }, color: 'pink' },
    water: { label: 'вода', symbol: { ios: 'drop.fill', android: 'water_drop', web: 'water_drop' }, color: 'blue' },
    school: { label: 'навчання', symbol: { ios: 'graduationcap.fill', android: 'school', web: 'school' }, color: 'amber' },
    bike: { label: 'велосипед', symbol: { ios: 'bicycle', android: 'pedal_bike', web: 'pedal_bike' }, color: 'green' },
    sleep: { label: 'сон', symbol: { ios: 'bed.double.fill', android: 'bed', web: 'bed' }, color: 'violet' },
    heart: { label: 'здоров’я', symbol: { ios: 'heart.fill', android: 'favorite', web: 'favorite' }, color: 'pink' },
    // Витрати
    cart: { label: 'продукти', symbol: { ios: 'cart.fill', android: 'shopping_cart', web: 'shopping_cart' }, color: 'green' },
    food: { label: 'їжа', symbol: { ios: 'fork.knife', android: 'restaurant', web: 'restaurant' }, color: 'orange' },
    coffee: { label: 'кава', symbol: { ios: 'cup.and.saucer.fill', android: 'local_cafe', web: 'local_cafe' }, color: 'amber' },
    bus: { label: 'транспорт', symbol: { ios: 'bus.fill', android: 'directions_bus', web: 'directions_bus' }, color: 'blue' },
    car: { label: 'авто', symbol: { ios: 'car.fill', android: 'directions_car', web: 'directions_car' }, color: 'blue' },
    fuel: { label: 'пальне', symbol: { ios: 'fuelpump.fill', android: 'local_gas_station', web: 'local_gas_station' }, color: 'slate' },
    home: { label: 'житло', symbol: { ios: 'house.fill', android: 'home', web: 'home' }, color: 'teal' },
    bulb: { label: 'комуналка', symbol: { ios: 'lightbulb.fill', android: 'lightbulb', web: 'lightbulb' }, color: 'amber' },
    phone: { label: 'зв’язок', symbol: { ios: 'iphone', android: 'smartphone', web: 'smartphone' }, color: 'violet' },
    pill: { label: 'ліки', symbol: { ios: 'pills.fill', android: 'medication', web: 'medication' }, color: 'pink' },
    pet: { label: 'тварини', symbol: { ios: 'pawprint.fill', android: 'pets', web: 'pets' }, color: 'amber' },
    game: { label: 'ігри', symbol: { ios: 'gamecontroller.fill', android: 'sports_esports', web: 'sports_esports' }, color: 'violet' },
    plane: { label: 'подорожі', symbol: { ios: 'airplane', android: 'flight', web: 'flight' }, color: 'blue' },
    beauty: { label: 'краса', symbol: { ios: 'sparkles', android: 'spa', web: 'spa' }, color: 'pink' },
    clothes: { label: 'одяг', symbol: { ios: 'tshirt.fill', android: 'checkroom', web: 'checkroom' }, color: 'teal' },
    party: { label: 'розваги', symbol: { ios: 'party.popper.fill', android: 'celebration', web: 'celebration' }, color: 'orange' },
    gift: { label: 'подарунок', symbol: { ios: 'gift.fill', android: 'redeem', web: 'redeem' }, color: 'pink' },
    box: { label: 'інше', symbol: { ios: 'shippingbox.fill', android: 'inventory_2', web: 'inventory_2' }, color: 'slate' },
    // Доходи
    work: { label: 'робота', symbol: { ios: 'briefcase.fill', android: 'work', web: 'work' }, color: 'blue' },
    money: { label: 'гроші', symbol: { ios: 'banknote.fill', android: 'payments', web: 'payments' }, color: 'green' },
    growth: { label: 'інвестиції', symbol: { ios: 'chart.line.uptrend.xyaxis', android: 'trending_up', web: 'trending_up' }, color: 'green' },
    bank: { label: 'банк', symbol: { ios: 'building.columns.fill', android: 'account_balance', web: 'account_balance' }, color: 'teal' },
    handshake: { label: 'угода', symbol: { ios: 'person.2.fill', android: 'handshake', web: 'handshake' }, color: 'amber' },
    receipt: { label: 'рахунок', symbol: { ios: 'doc.text.fill', android: 'receipt_long', web: 'receipt_long' }, color: 'slate' },
} satisfies Record<string, BadgeDef>;

export type BadgeKey = keyof typeof BADGES;

export const DEFAULT_GOAL_BADGE: BadgeKey = 'flag';
export const DEFAULT_CATEGORY_BADGE: BadgeKey = 'box';

/** Значки на вибір у формі цілі та категорій. */
export const GOAL_BADGES: BadgeKey[] = [
    'book', 'run', 'dumbbell', 'meditate', 'laptop', 'music', 'language', 'write',
    'palette', 'water', 'school', 'bike', 'sleep', 'heart', 'flag',
];
export const EXPENSE_BADGES: BadgeKey[] = [
    'cart', 'food', 'coffee', 'bus', 'car', 'fuel', 'home', 'bulb', 'phone', 'pill',
    'pet', 'game', 'plane', 'beauty', 'clothes', 'party', 'gift', 'book', 'heart', 'box',
];
export const INCOME_BADGES: BadgeKey[] = ['work', 'laptop', 'money', 'growth', 'bank', 'handshake', 'gift', 'receipt', 'box'];

// Емодзі, які були значками раніше: щоб старі записи показувались відповідною іконкою.
const FROM_EMOJI: Record<string, BadgeKey> = {
    '🎯': 'flag', '📚': 'book', '📖': 'book', '🏃': 'run', '💪': 'dumbbell', '🏋': 'dumbbell', '🧘': 'meditate',
    '💻': 'laptop', '🎸': 'music', '🎵': 'music', '🎶': 'music', '🎹': 'music', '🇬🇧': 'language', '🇺🇸': 'language',
    '✍': 'write', '📝': 'write', '🎨': 'palette', '💧': 'water', '🎓': 'school', '🚴': 'bike', '😴': 'sleep',
    '🛏': 'sleep', '❤': 'heart', '🛒': 'cart', '🍽': 'food', '🍔': 'food', '🍕': 'food', '☕': 'coffee',
    '🚌': 'bus', '🚇': 'bus', '🚗': 'car', '🚕': 'car', '⛽': 'fuel', '🏠': 'home', '💡': 'bulb', '📱': 'phone',
    '💊': 'pill', '🐾': 'pet', '🐶': 'pet', '🐱': 'pet', '🎮': 'game', '✈': 'plane', '💄': 'beauty', '👕': 'clothes',
    '🎉': 'party', '🎁': 'gift', '📦': 'box', '💼': 'work', '💰': 'money', '💵': 'money', '💸': 'money',
    '📈': 'growth', '🏦': 'bank', '🤝': 'handshake', '🧾': 'receipt',
};

export function isBadgeKey(value: unknown): value is BadgeKey {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BADGES, value);
}

/**
 * Значок зі збереженого значення: ключ значка або старий емодзі.
 * Невідоме значення стає запасним значком.
 */
export function toBadge(value: string | null | undefined, fallback: BadgeKey = DEFAULT_CATEGORY_BADGE): BadgeKey {
    if (!value) return fallback;
    if (isBadgeKey(value)) return value;
    // Емодзі буває з невидимим знаком варіанту (U+FE0F): без нього шукаємо в таблиці.
    return FROM_EMOJI[value.replace(/\uFE0F/g, '')] ?? fallback;
}

export function badgeSymbol(key: BadgeKey): SymbolName {
    return BADGES[key].symbol;
}

export function badgeColor(key: BadgeKey, scheme: 'light' | 'dark'): string {
    return BADGE_COLORS[BADGES[key].color][scheme];
}

export function badgeLabel(key: BadgeKey): string {
    return BADGES[key].label;
}