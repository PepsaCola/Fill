/**
 * Розбирає CSV-текст на рядки й клітинки.
 * Підтримує лапки, подвоєні лапки всередині ("" → "), переноси рядків у лапках,
 * кінці рядків LF і CRLF та службову мітку UTF-8 на початку файлу.
 * Порожні рядки пропускаються.
 */
export function parseCsv(text: string, delimiter: ',' | ';' = detectDelimiter(text)): string[][] {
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
        } else if (char === '"') {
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

/** Розділювач за першим рядком: крапка з комою (європейські банки) або кома. */
export function detectDelimiter(text: string): ',' | ';' {
    const firstLine = text.split('\n', 1)[0] ?? '';
    const count = (char: string) => firstLine.split(char).length - 1;
    return count(';') > count(',') ? ';' : ',';
}