import { type Delimiter, detectDelimiter, parseCsv } from './csv';
import { decodeText } from './decode-text';
import { readXlsx } from './read-xlsx';

export type TableResult =
/** Рядки таблиці разом із тим, що стоїть над нею. Усі клітинки — текст. */
    { ok: true; rows: string[][] } | { ok: false; error: string };

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
    return signature.every((byte, index) => bytes[index] === byte);
}

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLD_EXCEL = [0xd0, 0xcf, 0x11, 0xe0];
const PDF = [0x25, 0x50, 0x44, 0x46];

const RESAVE = 'Відкрий його в Excel або Google Таблицях, збережи як .xlsx і вибери ще раз.';

/** Excel інколи пише перший рядок «sep=;»: це підказка про розділювач, а не дані. */
function splitSeparatorHint(text: string): { body: string; delimiter: Delimiter } {
    const hint = /^sep=([,;\t|])\r?\n/i.exec(text);
    if (!hint) return { body: text, delimiter: detectDelimiter(text) };
    return { body: text.slice(hint[0].length), delimiter: hint[1] as Delimiter };
}

/**
 * Читає файл виписки як таблицю: CSV у будь-якому поширеному кодуванні або .xlsx.
 * Формат визначаємо за вмістом, а не за назвою: банки інколи підписують файли неправильно.
 */
export function readTable(bytes: Uint8Array): TableResult {
    if (startsWith(bytes, PDF)) {
        return { ok: false, error: 'PDF поки не підтримується. Завантаж виписку в Excel або CSV.' };
    }
    if (startsWith(bytes, OLD_EXCEL)) {
        return { ok: false, error: `Це старий формат Excel (.xls). ${RESAVE}` };
    }
    try {
        if (startsWith(bytes, ZIP)) {
            const rows = readXlsx(bytes);
            if (rows === null) return { ok: false, error: 'Це архів, а не таблиця Excel. Вибери файл .xlsx або CSV.' };
            return rows.length > 0 ? { ok: true, rows } : { ok: false, error: 'У цьому файлі немає даних.' };
        }
        const text = decodeText(bytes);
        // Під назвою .xls банки інколи віддають вебсторінку або XML.
        if (/^\s*<(?:!doctype|html|\?xml|table)/i.test(text)) {
            return { ok: false, error: `Цей файл лише схожий на Excel. ${RESAVE}` };
        }
        const { body, delimiter } = splitSeparatorHint(text);
        const rows = parseCsv(body, delimiter, true);
        return rows.length > 0 ? { ok: true, rows } : { ok: false, error: 'У цьому файлі немає даних.' };
    } catch {
        return { ok: false, error: 'Не вдалося прочитати файл: можливо, його пошкоджено.' };
    }
}