import { useEffect, useState, useSyncExternalStore } from 'react';
import { Text } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { confirmAction } from '@/features/chat/confirm';
import {
    type SyncErrorCode,
    disableSync,
    enableSync,
    getSyncStatus,
    subscribeToSyncStatus,
    syncNow,
} from '@/features/sync/sync';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic } from '@/lib/haptics';

import { SettingsSection, ToggleRow, settingsText } from './settings-section';

const ERRORS: Record<SyncErrorCode, string> = {
    offline: 'Немає зв’язку із сервером. Зміни збережено на пристрої, Fill надішле їх пізніше.',
    signed_out: 'Сервер не впізнав вхід. Вийди з акаунта й увійди знову.',
    not_ready: 'На сервері ще немає таблиць для синхронізації: виконай файл supabase/migrations/0001_sync.sql.',
    limit: 'В акаунті забагато записів, тому нові не синхронізуються.',
    server: 'Помилка на сервері. Fill спробує ще раз за хвилину.',
    local: 'Не вдалося опрацювати дані на цьому пристрої. Перезапусти Fill і спробуй ще раз.',
};

function describeTime(time: number): string {
    const date = new Date(time);
    const clock = date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
    if (date.toDateString() === new Date().toDateString()) return `сьогодні о ${clock}`;
    return `${date.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' })} о ${clock}`;
}

/** Синхронізація на екрані акаунта: перемикач, час останнього обміну й помилка, якщо є. */
export function SyncSection() {
    const theme = useTheme();
    const status = useSyncExternalStore(subscribeToSyncStatus, getSyncStatus, getSyncStatus);
    const [isSwitching, setIsSwitching] = useState(false);
    const hint = [settingsText.hint, { color: theme.textSecondary }];
    const isOn = status?.isOn ?? false;
    const isRunning = status?.isRunning ?? false;

    useEffect(() => {
        void syncNow();
    }, []);

    const change = async (next: boolean) => {
        if (next && status?.isOtherAccount) {
            const confirmed = await confirmAction({
                title: 'Додати дані до цього акаунта?',
                message:
                    'Дані на цьому пристрої раніше синхронізувалися з іншим акаунтом. Якщо продовжити, вони додадуться до акаунта, в який виконано вхід.',
                confirmText: 'Додати',
            });
            if (!confirmed) return;
        }
        setIsSwitching(true);
        try {
            await (next ? enableSync() : disableSync());
            if (next && getSyncStatus()?.error === null) successHaptic();
        } finally {
            setIsSwitching(false);
        }
    };

    return (
        <SettingsSection
            icon="repeat"
            title="Синхронізація"
            description="Задачі, цілі, фінанси, підписки, накопичення й досягнення — однакові на всіх твоїх пристроях.">
            <ToggleRow
                title="Синхронізувати цей пристрій"
                hint={isOn ? undefined : 'Дані пристрою об’єднаються з тими, що вже є в акаунті.'}
                value={isOn}
                disabled={status === null || isSwitching}
                onChange={(next) => void change(next)}
            />
            <Text style={hint}>
                Чати, пам’ять Fill, ключ ШІ, налаштування й файли виписок лишаються тільки на пристрої. Решта
                зберігається на сервері Fill і доступна лише з твого акаунта, але наскрізного шифрування ще немає.
            </Text>
            {status?.error ? (
                <Text accessibilityRole="alert" style={[settingsText.error, { color: theme.danger }]}>
                    {ERRORS[status.error]}
                </Text>
            ) : undefined}
            {isOn ? (
                <>
                    <Text style={hint}>
                        {isRunning
                            ? 'Синхронізую…'
                            : status?.syncedAt
                                ? `Останній обмін: ${describeTime(status.syncedAt)}.`
                                : 'Обміну ще не було.'}
                    </Text>
                    <Button3D
                        title="Синхронізувати зараз"
                        variant="secondary"
                        loading={isRunning}
                        onPress={() => void syncNow()}
                    />
                </>
            ) : undefined}
        </SettingsSection>
    );
}
