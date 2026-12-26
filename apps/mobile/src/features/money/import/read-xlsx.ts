import { strFromU8, unzipSync } from 'fflate';

// Файл .xlsx — це zip-архів з XML: аркуші, спільні рядки, стилі. Беремо з нього лише значення клітинок.

// Найбільший розмір одного файлу після розпакування: захист від пошкоджених чи навмисно роздутих архівів.
const MAX_PART_SIZE = 40 * 1024 * 1024;
const PARTS = /^xl\/(workbook|sharedStrings|styles|worksheets\/[^/]+)\.xml$/i;

// Вбудовані формати дати й часу Excel.
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

const DAY_MS = 86_400_000;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
    return text
        .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex?: string, dec?: string, name?: string) => {
            if (name) return ENTITIES[name.toLowerCase()];
            const code = hex ? Number.parseInt(hex, 16) : Number(dec);
            return code <= 0x10ffff ? String.fromCodePoint(code) : '';
        })
        // Так Excel записує службові символи, наприклад _x000D_ — перенесення рядка.
        .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function attribute(attributes: string, name: string): string | null {
    const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
    return match ? (match[1] ?? match[2] ?? '') : null;
}

/** Усі елементи з такою назвою (з префіксом простору імен чи без): атрибути й вміст. */
function elements(xml: string, name: string): { attributes: string; content: string }[] {
    const pattern = new RegExp(`<(\\w+:)?${name}(\\s(?:"[^"]*"|'[^']*'|[^>"'])*?)?(?:/>|>([\\s\\S]*?)</\\1${name}>)`, 'g');
    return [...xml.matchAll(pattern)].map((match) => ({ attributes: match[2] ?? '', content: match[3] ?? '' }));
}

/** Текст елемента: усі шматки <t> разом, без фонетичних підказок <rPh>. */
function textOf(xml: string): string {
    const clean = xml.includes('rPh') ? xml.replace(/<(\w+:)?rPh[\s\S]*?<\/\1rPh>/g, '') : xml;
    return elements(clean, 't')
        .map((item) => decodeXml(item.content))
        .join('');
}

function isDateFormat(code: string): boolean {
    // Текст у лапках, [кольори] та екрановані символи — не частина формату дати.
    return /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\.|[_*]./g, '').replace(/general/i, ''));
}

/** Номери стилів клітинок, які показують дату чи час. */
function dateStyles(xml: string): Set<number> {
    const custom = new Map(
        elements(xml, 'numFmt').map(({ attributes }): [number, string] => [
            Number(attribute(attributes, 'numFmtId')),
            decodeXml(attribute(attributes, 'formatCode') ?? ''),
        ]),
    );
    const result = new Set<number>();
    elements(elements(xml, 'cellXfs')[0]?.content ?? '', 'xf').forEach(({ attributes }, index) => {
        const id = Number(attribute(attributes, 'numFmtId') ?? 0);
        const code = custom.get(id);
        if (code === undefined ? DATE_FORMATS.has(id) : isDateFormat(code)) result.add(index);
    });
    return result;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Дата Excel (кількість днів) → «01.12.2026 10:15:00», «01.12.2026» або «10:15:00», якщо дня немає. */
function formatSerial(serial: number, date1904: boolean): string {
    // Відлік від 30.12.1899: так враховано неіснуюче 29 лютого 1900 року, яке Excel вважає справжнім.
    const start = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const date = new Date(start + Math.round((serial * DAY_MS) / 1000) * 1000);
    if (Number.isNaN(date.getTime())) return '';
    const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
    if (serial < 1) return time;
    const day = `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}`;
    return time === '00:00:00' ? day : `${day} ${time}`;
}

/** «2026-12-01T10:15:00» → «01.12.2026 10:15:00». */
function formatIso(text: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/.exec(text);
    if (!match) return text;
    const [, year, month, day, time] = match;
    return `${day}.${month}.${year}${time && time !== '00:00:00' ? ` ${time}` : ''}`;
}

/** «AB12» → 27: номер колонки з нуля; null, якщо адреси немає. */
function columnIndex(address: string | null): number | null {
    const letters = /^[A-Z]{1,3}/.exec(address ?? '')?.[0];
    if (!letters) return null;
    return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

type Book = { strings: string[]; dates: Set<number>; date1904: boolean };

function cellText(attributes: string, content: string, book: Book): string {
    const type = attribute(attributes, 't') ?? 'n';
    if (type === 'inlineStr') return textOf(content);
    const value = decodeXml(elements(content, 'v')[0]?.content ?? '');
    if (value === '' || type === 'e') return '';
    if (type === 's') return book.strings[Number(value)] ?? '';
    if (type === 'd') return formatIso(value);
    if (type !== 'n') return value;
    const number = Number(value);
    if (!Number.isFinite(number)) return value;
    if (number >= 0 && book.dates.has(Number(attribute(attributes, 's') ?? 0))) return formatSerial(number, book.date1904);
    // Excel зберігає -120.55 як -120.55000000000001: зайвий хвіст відкидаємо.
    return String(Number(number.toFixed(6)));
}

function readSheet(xml: string, book: Book): string[][] {
    const rows: string[][] = [];
    for (const { content } of elements(xml, 'row')) {
        const row: string[] = [];
        for (const cell of elements(content, 'c')) {
            // Порожні клітинки у файлі пропущено, тож місце беремо з адреси.
            const index = columnIndex(attribute(cell.attributes, 'r')) ?? row.length;
            while (row.length < index) row.push('');
            row[index] = cellText(cell.attributes, cell.content, book);
        }
        if (row.some((value) => value.trim() !== '')) rows.push(row);
    }
    return rows;
}

/**
 * Читає .xlsx і повертає аркуш, у якому найбільше рядків: решта — зазвичай титул чи довідка.
 * Дати стають текстом «ДД.ММ.РРРР ГГ:ХХ:СС», числа — текстом із крапкою. null — у файлі немає аркушів.
 */
export function readXlsx(bytes: Uint8Array): string[][] | null {
    const files = unzipSync(bytes, {
        filter: (file) => {
            if (!PARTS.test(file.name)) return false;
            if (file.originalSize > MAX_PART_SIZE) throw new Error('Файл завеликий для виписки.');
            return true;
        },
    });
    const parts = Object.entries(files).map(([name, data]) => ({ name: name.toLowerCase(), data }));
    const part = (name: string) => {
        const found = parts.find((item) => item.name === name);
        return found ? strFromU8(found.data) : '';
    };

    const date1904 = attribute(elements(part('xl/workbook.xml'), 'workbookPr')[0]?.attributes ?? '', 'date1904');
    const book: Book = {
        strings: elements(part('xl/sharedstrings.xml'), 'si').map((item) => textOf(item.content)),
        dates: dateStyles(part('xl/styles.xml')),
        date1904: date1904 === '1' || date1904 === 'true',
    };
    const sheets = parts
        .filter((item) => item.name.startsWith('xl/worksheets/'))
        .map((item) => readSheet(strFromU8(item.data), book));
    if (sheets.length === 0) return null;
    return sheets.reduce((best, sheet) => (sheet.length > best.length ? sheet : best));
}