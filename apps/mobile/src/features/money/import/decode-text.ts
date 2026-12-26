import { strFromU8 } from 'fflate';

// Windows-1251, байти 0x80–0xBF; від 0xC0 літери йдуть підряд: А–Я, а–я.
const CP1251_HIGH =
    'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u0098™љ›њќћџ\u00a0ЎўЈ¤Ґ¦§Ё©Є«¬\u00ad®Ї°±Ііґµ¶·ё№є»јЅѕї';

// Рядок збираємо частинами: String.fromCharCode не приймає сотні тисяч аргументів одразу.
const CHUNK = 8192;

function fromCodes(length: number, codeAt: (index: number) => number): string {
    const parts: string[] = [];
    for (let start = 0; start < length; start += CHUNK) {
        const codes: number[] = [];
        for (let i = start; i < Math.min(length, start + CHUNK); i += 1) codes.push(codeAt(i));
        parts.push(String.fromCharCode(...codes));
    }
    return parts.join('');
}

function decodeCp1251(bytes: Uint8Array): string {
    return fromCodes(bytes.length, (i) => {
        const byte = bytes[i];
        if (byte < 0x80) return byte;
        return byte < 0xc0 ? CP1251_HIGH.charCodeAt(byte - 0x80) : 0x0410 + byte - 0xc0;
    });
}

function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
    const [low, high] = littleEndian ? [0, 1] : [1, 0];
    return fromCodes(Math.floor(bytes.length / 2), (i) => bytes[i * 2 + low] | (bytes[i * 2 + high] << 8));
}

/** Скільки байтів UTF-8 іде після першого; -1, якщо символ не може так починатися. */
function extraBytes(first: number): number {
    if (first < 0x80) return 0;
    if (first >= 0xc2 && first < 0xe0) return 1;
    if (first >= 0xe0 && first < 0xf0) return 2;
    return first >= 0xf0 && first < 0xf5 ? 3 : -1;
}

/** Чи правильний це UTF-8. Текст у Windows-1251 з кирилицею цю перевірку не проходить. */
function isUtf8(bytes: Uint8Array): boolean {
    let i = 0;
    while (i < bytes.length) {
        const byte = bytes[i];
        const extra = extraBytes(byte);
        if (extra < 0 || i + extra >= bytes.length) return false;
        for (let k = 1; k <= extra; k += 1) {
            if ((bytes[i + k] & 0xc0) !== 0x80) return false;
        }
        i += extra + 1;
    }
    return true;
}

/**
 * Байти текстового файлу → рядок. Кодування визначаємо самі: UTF-8, UTF-16 (так зберігає Excel)
 * або Windows-1251 (так досі віддають деякі банки). Службову мітку на початку прибираємо.
 */
export function decodeText(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return decodeUtf16(bytes.subarray(2), true);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return decodeUtf16(bytes.subarray(2), false);
    const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
    return isUtf8(body) ? strFromU8(body) : decodeCp1251(body);
}