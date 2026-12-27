import { useState } from 'react';
import { Text, TextInput } from 'react-native';

import { Button3D } from '@/components/ui/button-3d';
import { deleteAccount } from '@/features/account/account';
import { disableSync } from '@/features/sync/sync';
import { useTheme } from '@/hooks/use-theme';
import { warningHaptic } from '@/lib/haptics';

import { SettingsSection, TextLink, settingsText } from './settings-section';

type Props = {
    email: string;
    onDeleted: () => void;
};

/** Видалення акаунта на екрані акаунта. Пароль питаємо ще раз, бо скасувати це не можна. */
export function DeleteAccountSection({ email, onDeleted }: Props) {
    const theme = useTheme();
    const [isOpen, setIsOpen] = useState(false);
    const [password, setPassword] = useState('');
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const hint = [settingsText.hint, { color: theme.textSecondary }];

    const close = () => {
        setIsOpen(false);
        setPassword('');
        setError(null);
    };

    const submit = async () => {
        if (isBusy) return;
        if (!password) {
            setError('Введи пароль.');
            return;
        }
        setIsBusy(true);
        setError(null);
        try {
            const result = await deleteAccount(email, password);
            if (!result.ok) {
                setError(result.message);
                return;
            }
            warningHaptic();
            onDeleted();
            // Акаунта вже немає, тож обмінюватися нема з чим.
            await disableSync().catch(() => {});
        } finally {
            setIsBusy(false);
        }
    };

    return (
        <SettingsSection
            icon="trash"
            title="Видалити акаунт"
            description="Назавжди прибирає акаунт і всі його дані із сервера.">
            {isOpen ? (
                <>
                    <Text style={hint}>
                        Із сервера зникнуть {email} і все, що синхронізувалося: задачі, цілі, фінанси, підписки,
                        накопичення й досягнення. Скасувати це не можна.
                    </Text>
                    <Text style={hint}>
                        На твоїх пристроях дані лишаться, але більше не синхронізуватимуться. Щоб стерти й їх, видали Fill
                        із пристрою, а в браузері очисти дані сайту.
                    </Text>
                    <Text style={[settingsText.label, { color: theme.text }]}>Пароль</Text>
                    <TextInput
                        style={[
                            settingsText.input,
                            { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
                        ]}
                        accessibilityLabel="Пароль для видалення акаунта"
                        value={password}
                        onChangeText={setPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        secureTextEntry
                        autoComplete="current-password"
                        textContentType="password"
                    />
                    {error ? (
                        <Text accessibilityRole="alert" style={[settingsText.error, { color: theme.danger }]}>
                            {error}
                        </Text>
                    ) : undefined}
                    <Button3D title="Видалити назавжди" variant="danger" loading={isBusy} onPress={() => void submit()} />
                    {isBusy ? undefined : <TextLink label="Скасувати" onPress={close} />}
                </>
            ) : (
                <Button3D title="Видалити акаунт…" variant="secondary" onPress={() => setIsOpen(true)} />
            )}
        </SettingsSection>
    );
}
