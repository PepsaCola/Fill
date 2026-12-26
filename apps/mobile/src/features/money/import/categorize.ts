import type { BadgeKey } from '@/features/badges/badges';
import type { EntryKind } from '@/features/money/money-format';
import type { MoneyCategory } from '@/features/money/money-repo';

import { type MoneyRule, normalizeDescription } from './import-repo';
import type { ImportedRow } from './monobank';

// MCC переказів: з картки на картку, MoneySend, поповнення.
const TRANSFER_MCC = new Set([4829, 6536, 6537, 6538, 6540]);

// MCC витрат → значок категорії. Категорію шукаємо за значком, а не за назвою,
// тож це працює й тоді, коли користувач перейменував початкові категорії.
const MCC_BADGES: [BadgeKey, number[]][] = [
    ['cart', [5297, 5298, 5300, 5311, 5331, 5399, 5411, 5422, 5441, 5451, 5462, 5499]],
    ['food', [5811, 5812, 5813, 5814]],
    ['bus', [4011, 4111, 4112, 4121, 4131, 4789, 7523]],
    ['home', [4900, 6513]],
    ['phone', [4812, 4814, 4816, 4899]],
    ['pill', [5122, 5912, 8011, 8021, 8031, 8042, 8043, 8049, 8050, 8062, 8071, 8099]],
    ['clothes', [5611, 5621, 5631, 5641, 5651, 5655, 5661, 5681, 5691, 5697, 5698, 5699]],
    ['party', [5815, 5816, 5817, 5818, 7832, 7841, 7922, 7929, 7932, 7933, 7941, 7991, 7994, 7996, 7998, 7999]],
    ['gift', [5947, 5992]],
];
const BADGE_BY_MCC = new Map<number, BadgeKey>(
    MCC_BADGES.flatMap(([badge, codes]) => codes.map((code): [number, BadgeKey] => [code, badge])),
);

// Назва категорії від банку → значок категорії. Перевіряємо по черзі: «поповнення мобільного» — це зв'язок.
const BANK_CATEGORY_BADGES: [BadgeKey, RegExp][] = [
    ['phone', /мобільн|зв.яз|інтернет|телеком|связь|telecom|mobile|internet/],
    ['cart', /продукт|супермаркет|grocer|supermarket/],
    ['food', /кафе|ресторан|фаст.?фуд|їжа|\bfood|restaurant|cafe/],
    ['bus', /транспорт|таксі|такси|автомоб|^авто|азс|паливо|пальне|transport|taxi|fuel/],
    ['home', /комунал|коммунал|житло|оренд|\brent|utilit|housing/],
    ['pill', /здоров|аптек|ліки|медиц|health|pharmac|medic/],
    ['clothes', /одяг|взуття|одежд|обувь|cloth|shoes/],
    ['party', /розваг|развлеч|кіно|ігри|дозвілля|entertain|\bgames?\b|leisure/],
    ['gift', /подарун|подарк|квіти|цветы|\bgift|flower/],
];
const BANK_TRANSFER = /переказ|перевод|transfer|przelew/;

export function isTransfer(row: Pick<ImportedRow, 'mcc' | 'bankCategory'>): boolean {
    if (row.mcc !== null) return TRANSFER_MCC.has(row.mcc);
    return row.bankCategory !== null && BANK_TRANSFER.test(row.bankCategory.toLowerCase());
}

/** Категорія за підписом банку: спершу твоя з такою самою назвою, потім за змістом. */
function categoryFromBank(bankCategory: string, kind: EntryKind, categories: MoneyCategory[]): MoneyCategory | undefined {
    const name = bankCategory.trim().toLowerCase();
    const sameTitle = categories.find((category) => category.title.trim().toLowerCase() === name);
    if (sameTitle || kind === 'income') return sameTitle;
    const badge = BANK_CATEGORY_BADGES.find(([, pattern]) => pattern.test(name))?.[0];
    return badge ? categories.find((category) => category.emoji === badge) : undefined;
}

/** Що потрібно, щоб вгадати категорію: правила й активні категорії обох видів. */
export type CategorizeContext = {
    rules: MoneyRule[];
    categories: Record<EntryKind, MoneyCategory[]>;
    /** Категорії «Перекази»; null, якщо їх ще немає. */
    transfers: Record<EntryKind, number | null>;
};

/** Як вгадано категорію: за твоїм правилом, за типом магазину (MCC чи категорія банку) чи це запасна «Інше». */
export type GuessSource = 'rule' | 'transfer' | 'mcc' | 'fallback';

export type Guess = { categoryId: number | null; source: GuessSource };

/** Категорія «Інше»; якщо її прибрали — зі значком коробки або остання в списку. */
export function fallbackCategory(categories: MoneyCategory[]): MoneyCategory | null {
    return (
        categories.find((category) => category.code === 'other') ??
        categories.find((category) => category.emoji === 'box') ??
        categories[categories.length - 1] ??
        null
    );
}

/**
 * Вгадує категорію операції з виписки. Порядок: правило з твоїх виправлень,
 * переказ, код продавця (MCC), категорія банку, «Інше».
 */
export function guessCategory(
    row: Pick<ImportedRow, 'kind' | 'description' | 'mcc' | 'bankCategory'>,
    context: CategorizeContext,
): Guess {
    const categories = context.categories[row.kind];
    const active = new Set(categories.map((category) => category.id));

    const pattern = normalizeDescription(row.description);
    const rule = pattern
        ? context.rules.find((item) => item.kind === row.kind && item.pattern === pattern && active.has(item.categoryId))
        : undefined;
    if (rule) return { categoryId: rule.categoryId, source: 'rule' };

    const transferId = context.transfers[row.kind];
    if (isTransfer(row) && transferId !== null) return { categoryId: transferId, source: 'transfer' };

    if (row.kind === 'expense' && row.mcc !== null) {
        const badge = BADGE_BY_MCC.get(row.mcc);
        const byBadge = badge ? categories.find((category) => category.emoji === badge) : undefined;
        if (byBadge) return { categoryId: byBadge.id, source: 'mcc' };
    }

    const byBank = row.bankCategory ? categoryFromBank(row.bankCategory, row.kind, categories) : undefined;
    if (byBank) return { categoryId: byBank.id, source: 'mcc' };

    return { categoryId: fallbackCategory(categories)?.id ?? null, source: 'fallback' };
}