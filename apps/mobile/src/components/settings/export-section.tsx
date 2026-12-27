import { useState } from 'react';
import { Text } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { type ExportFormat, buildExport } from '@/features/export/export-data';
import { saveFile } from '@/features/export/save-file';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic } from '@/lib/haptics';

import { ToggleRow, settingsText } from './settings-section';

/** Збереження власних даних у файл: таблиця для перегляду або JSON для інших програм. */
export function ExportSection() {
    const theme = useTheme();
    const [includePrivate, setIncludePrivate] = useState(false);
    const [busy, setBusy] = useState<ExportFormat | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const hint = [settingsText.hint, { color: theme.textSecondary }];

    const run = async (format: ExportFormat) => {
        if (busy) return;
        setBusy(format);
        setError(null);
        setNotice(null);
        try {
            const file = await buildExport(format, includePrivate);
            if (!(await saveFile(file))) return;
            successHaptic();
            setNotice(`Готово: ${file.name}`);
        } catch {
            setError('Не вдалося зберегти файл. Спробуй ще раз.');
        } finally {
            setBusy(null);
        }
    };

    return (
        <>
            <Text style={hint}>
                Задачі, цілі, фінанси, підписки, накопичення й досягнення. API-ключа й пароля у файлі немає.
            </Text>
            <ToggleRow
                title="Додати чати й пам’ять"
                hint="Твої розмови з Fill і те, що він про тебе запам’ятав."
                value={includePrivate}
                disabled={busy !== null}
                onChange={setIncludePrivate}
            />
            <Text style={hint}>
                Файл не зашифровано: хто його відкриє, той побачить усе. Зберігай його там, куди маєш доступ лише ти.
            </Text>
            <Button3D
                title="Зберегти таблицю Excel"
                loading={busy === 'xlsx'}
                disabled={busy !== null}
                onPress={() => void run('xlsx')}
            />
            <Button3D
                title="Зберегти JSON для інших програм"
                variant="secondary"
                loading={busy === 'json'}
                disabled={busy !== null}
                onPress={() => void run('json')}
            />
            {error ? (
                <Text accessibilityRole="alert" style={[settingsText.error, { color: theme.danger }]}>
                    {error}
                </Text>
            ) : undefined}
            {notice ? <Text style={[settingsText.error, { color: theme.success }]}>{notice}</Text> : undefined}
        </>
    );
}
