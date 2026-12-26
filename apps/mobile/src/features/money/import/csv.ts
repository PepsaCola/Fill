export type Delimiter = ',' | ';' | '\t' | '|';

/**
 * Розбирає CSV-текст на рядки й клітинки.
 * Підтримує лапки, подвоєні лапки всередині ("" → "), переноси рядків у лапках,
 * кінці рядків LF і CRLF та службову мітку UTF-8 на початку файлу.
 * Порожні рядки пропускаються.
 * strictQuotes — лапки відкривають клітинку лише на її початку: так непарна лапка
 * в описі (ТОВ "Назва) не з'їдає решту файлу.
 */
export function parseCsv(
    text: string,
    delimiter: Delimiter = detectDelimiter(text),
    strictQuotes = false,
): string[][] {
    const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;

    const endRow = () => {
        row.push(cell);
        cell = '';
        if (row.some((value) => value.trim() !== '')) rows.push(row);
        row = [];
    };

    for (let i = 0; i < source.length; i += 1) {
        const char = source[i];
        if (quoted) {
            if (char === '"') {
                if (source[i + 1] === '"') {
                    cell += '"';
                    i += 1;
                } else {
                    quoted = false;
                }
            } else {
                cell += char;
            }
        } else if (char === '"' && (!strictQuotes || cell.trim() === '')) {
            quoted = true;
        } else if (char === delimiter) {
            row.push(cell);
            cell = '';
        } else if (char === '\n') {
            endRow();
        } else if (char !== '\r') {
            cell += char;
        }
    }
    endRow();
    return rows;
}

const DELIMITERS: Delimiter[] = [';', ',', '\t', '|'];
// Скільки перших рядків дивимося, щоб визначити розділювач.
const SAMPLE_LINES = 40;

/** Скільки разів символ трапляється в рядку поза лапками. */
function countOutsideQuotes(line: string, char: string): number {
    let count = 0;
    let quoted = false;
    for (const current of line) {
        if (current === '"') quoted = !quoted;
        else if (current === char && !quoted) count += 1;
    }
    return count;
}

/**
 * Розділювач за першими рядками файлу. Справжній розділювач трапляється в рядках таблиці
 * однакову кількість разів, а коми в сумах («120,50») чи описах — ні.
 */
export function detectDelimiter(text: string): Delimiter {
    const lines = text.split(/\r?\n/, SAMPLE_LINES).filter((line) => line.trim() !== '');
    let best: Delimiter = ',';
    let bestScore = 0;
    for (const delimiter of DELIMITERS) {
        // Скільки рядків мають саме таку кількість розділювачів.
        const linesByCount = new Map<number, number>();
        for (const line of lines) {
            const count = countOutsideQuotes(line, delimiter);
            if (count > 0) linesByCount.set(count, (linesByCount.get(count) ?? 0) + 1);
        }
        for (const [count, matched] of linesByCount) {
            if (count * matched > bestScore) {
                best = delimiter;
                bestScore = count * matched;
            }
        }
    }
    return best;
}