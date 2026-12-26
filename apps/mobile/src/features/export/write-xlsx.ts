import { strToU8, zipSync } from 'fflate';

// Найпростіший .xlsx: zip-архів з XML. Саме таблиця, а не CSV: дати, суми й кирилицю однаково
// розуміють Excel, Google Таблиці, Numbers і перегляд файлів на iPhone, хоч яка мова в системі.

/** Дата без часу або з часом, за місцевим часом. */
type DateCell = { date: Date; withTime: boolean };
/** Сума в копійках. */
type MoneyCell = { minor: number };
export type Cell = string | number | DateCell | MoneyCell | null;

export type Sheet = {
    /** До 31 символу, без []:*?/\ */
    name: string;
    columns: { title: string; width: number }[];
    rows: Cell[][];
};

// Номери стилів у cellXfs нижче.
const STYLE = { header: 1, day: 2, time: 3, money: 4 } as const;

// Більше в одну клітинку Excel не вміщає.
const MAX_TEXT = 32_767;
const DAY_MS = 86_400_000;
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const FORMAT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const STYLES = `${XML}<styleSheet xmlns="${MAIN}">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
</styleSheet>`;

function escapeXml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function cleanText(text: string): string {
    const short = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
    return escapeXml(
        short
            // Ці символи в XML заборонені: через один такий Excel не відкрив би весь файл.
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
            // Половинка емодзі без пари теж.
            .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
            // Excel читає _x000D_ як код символу, тож такий текст позначаємо окремо.
            .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_'),
    );
}

/** Дата числом, як її рахує Excel: дні від 30 грудня 1899 року. */
function dateNumber({ date, withTime }: DateCell): number {
    const time = withTime ? [date.getHours(), date.getMinutes(), date.getSeconds()] : [0, 0, 0];
    const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), time[0], time[1], time[2]);
    return (utc - Date.UTC(1899, 11, 30)) / DAY_MS;
}

/** 0 → A, 25 → Z, 26 → AA. */
function columnName(index: number): string {
    const last = String.fromCharCode(65 + (index % 26));
    return index < 26 ? last : columnName(Math.floor(index / 26) - 1) + last;
}

/** Збирає файл .xlsx з аркушів. */
export function writeXlsx(sheets: Sheet[]): Uint8Array {
    // Однакові тексти зберігаються один раз, а клітинки посилаються на них за номером.
    const texts = new Map<string, number>();
    let textCount = 0;

    const textCell = (at: string, text: string, style: number): string => {
        let index = texts.get(text);
        if (index === undefined) {
            index = texts.size;
            texts.set(text, index);
        }
        textCount += 1;
        return `<c r="${at}" s="${style}" t="s"><v>${index}</v></c>`;
    };

    const cellXml = (cell: Cell, at: string): string => {
        if (cell === null || cell === '') return '';
        if (typeof cell === 'string') return textCell(at, cell, 0);
        if (typeof cell === 'number') return Number.isFinite(cell) ? `<c r="${at}"><v>${cell}</v></c>` : '';
        if ('minor' in cell) return `<c r="${at}" s="${STYLE.money}"><v>${cell.minor / 100}</v></c>`;
        const value = dateNumber(cell);
        if (!Number.isFinite(value)) return '';
        return `<c r="${at}" s="${cell.withTime ? STYLE.time : STYLE.day}"><v>${value}</v></c>`;
    };

    const sheetXml = ({ columns, rows }: Sheet): string => {
        const widths = columns
            .map(({ width }, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`)
            .join('');
        const header = columns.map(({ title }, i) => textCell(`${columnName(i)}1`, title, STYLE.header)).join('');
        const body = rows
            .map((row, r) => {
                const cells = row.map((cell, i) => cellXml(cell, `${columnName(i)}${r + 2}`)).join('');
                return `<row r="${r + 2}">${cells}</row>`;
            })
            .join('');
        // Заголовок лишається на місці, коли таблицю гортають.
        const view =
            '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
        return `${XML}<worksheet xmlns="${MAIN}">${view}<cols>${widths}</cols><sheetData><row r="1">${header}</row>${body}</sheetData></worksheet>`;
    };

    const files: Record<string, string> = {};
    sheets.forEach((sheet, i) => {
        files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sheet);
    });
    const numbers = sheets.map((_, i) => i + 1);
    files['[Content_Types].xml'] =
        `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${FORMAT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${FORMAT}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${FORMAT}.sharedStrings+xml"/>${numbers.map((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${FORMAT}.worksheet+xml"/>`).join('')}</Types>`;
    files['_rels/.rels'] =
        `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    files['xl/workbook.xml'] =
        `${XML}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${sheets.map(({ name }, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
    files['xl/_rels/workbook.xml.rels'] =
        `${XML}<Relationships xmlns="${PACKAGE}/relationships">${numbers.map((n) => `<Relationship Id="rId${n}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${n}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="${OFFICE}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
    files['xl/styles.xml'] = STYLES;
    files['xl/sharedStrings.xml'] =
        `${XML}<sst xmlns="${MAIN}" count="${textCount}" uniqueCount="${texts.size}">${[...texts.keys()].map((text) => `<si><t xml:space="preserve">${cleanText(text)}</t></si>`).join('')}</sst>`;

    return zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])));
}