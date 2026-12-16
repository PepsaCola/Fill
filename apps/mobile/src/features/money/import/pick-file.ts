import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

/** Найбільший файл виписки, який читаємо: 5 МБ — це десятки тисяч операцій. */
const MAX_FILE_SIZE = 5 * 1024 * 1024;

export type PickedFile = { name: string; text: string };

/**
 * Відкриває системний вибір файлу і читає вибраний файл як текст.
 * null — користувач нічого не вибрав. Файл читається лише на пристрої.
 */
export async function pickStatementFile(): Promise<PickedFile | null> {
    const result = await DocumentPicker.getDocumentAsync({
        // Банки підписують CSV по-різному, тому дозволяємо будь-який файл, а формат перевіряємо самі.
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
    });
    if (result.canceled) return null;
    const asset = result.assets[0];
    if (!asset) return null;
    if (asset.size !== undefined && asset.size > MAX_FILE_SIZE) {
        throw new Error('Файл завеликий для виписки.');
    }
    // У вебі вибраний файл доступний напряму, на телефоні — як файл у кеші застосунку.
    const text = Platform.OS === 'web' && asset.file ? await asset.file.text() : await new File(asset.uri).text();
    return { name: asset.name, text };
}