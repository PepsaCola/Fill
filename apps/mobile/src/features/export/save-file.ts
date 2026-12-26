import { Directory, File, Paths } from 'expo-file-system';
import { Platform, Share } from 'react-native';

import type { ExportFile } from './export-data';

/** Віддає файл як звичайне завантаження браузера. */
function download({ name, mimeType, bytes }: ExportFile): void {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    // Браузер починає читати файл не одразу, тож адресу звільняємо згодом.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Меню «Поділитися» на iPhone: «Зберегти у Файли», AirDrop, пошта тощо. */
async function share({ name, bytes }: ExportFile): Promise<boolean> {
    const file = new File(Paths.cache, name);
    try {
        file.create({ overwrite: true });
        await file.write(bytes);
        const { action } = await Share.share({ url: file.uri });
        return action === Share.sharedAction;
    } finally {
        // Копія з усіма даними не має лишатися в кеші.
        if (file.exists) file.delete();
    }
}

/** На Android людина обирає папку, а Fill створює в ній файл. */
async function saveToFolder({ name, mimeType, bytes }: ExportFile): Promise<boolean> {
    let folder: Directory;
    try {
        folder = await Directory.pickDirectoryAsync();
    } catch (error) {
        if ((error as { code?: unknown }).code === 'ERR_PICKER_CANCELLED') return false;
        throw error;
    }
    await folder.createFile(name, mimeType).write(bytes);
    return true;
}

/** Віддає файл людині так, як заведено на її пристрої. false — вона передумала. */
export async function saveFile(file: ExportFile): Promise<boolean> {
    if (Platform.OS === 'web') {
        download(file);
        return true;
    }
    return Platform.OS === 'ios' ? share(file) : saveToFolder(file);
}