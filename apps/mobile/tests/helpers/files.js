// Files that a bank could give. All names and amounts are made up: the repository is public.
const { strToU8, zipSync } = require('fflate');

/** Bytes of a text file. */
const utf8 = (text) => new Uint8Array(Buffer.from(text, 'utf8'));

/** The old Windows encoding that some banks still use. */
function windows1251(text) {
    const decoder = new TextDecoder('windows-1251');
    const codes = new Map(Array.from({ length: 256 }, (_, code) => [decoder.decode(new Uint8Array([code])), code]));
    return new Uint8Array([...text].map((char) => codes.get(char)));
}

function utf16(text, { isBigEndian = false } = {}) {
    const bytes = Buffer.from(`\ufeff${text}`, 'utf16le');
    return new Uint8Array(isBigEndian ? bytes.swap16() : bytes);
}

/** A date cell for xlsx(): Excel keeps dates as the number of days since December 30, 1899. */
function excelDate(year, month, day, hour = 0, minute = 0) {
    const ms = Date.UTC(year, month - 1, day, hour, minute) - Date.UTC(1899, 11, 30);
    return { serial: ms / (24 * 60 * 60 * 1000) };
}

const escapeXml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function cellXml(value, address) {
    if (value === '') return '';
    if (typeof value === 'number') return `<c r="${address}"><v>${value}</v></c>`;
    if (typeof value === 'object') return `<c r="${address}" s="1"><v>${value.serial}</v></c>`;
    return `<c r="${address}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
}

/** An Excel file with one or more sheets; a cell is a text, a number or excelDate(). */
function xlsx(...sheets) {
    const files = {
        'xl/workbook.xml': '<workbook/>',
        // Style 0 is an ordinary cell, style 1 is a date with time.
        'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="22"/></cellXfs></styleSheet>',
    };
    sheets.forEach((rows, index) => {
        const xml = rows
            .map((row, y) => `<row>${row.map((cell, x) => cellXml(cell, `${String.fromCharCode(65 + x)}${y + 1}`)).join('')}</row>`)
            .join('');
        files[`xl/worksheets/sheet${index + 1}.xml`] = `<worksheet><sheetData>${xml}</sheetData></worksheet>`;
    });
    return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
}

module.exports = { excelDate, utf16, utf8, windows1251, xlsx };
