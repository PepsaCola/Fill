import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

import { DeleteAccountSection } from '@/components/settings/delete-account-section';
import { SettingsSection, TextLink, settingsText } from '@/components/settings/settings-section';
import { SyncSection } from '@/components/settings/sync-section';
import { Button3D } from '@/components/ui/button-3d';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import {
    type AccountResult,
    MIN_PASSWORD_LENGTH,
    checkEmail,
    checkNewPassword,
    cleanCode,
    confirmEmail,
    confirmRecovery,
    resendConfirmation,
    sendRecoveryCode,
    setNewPassword,
    signIn,
    signOut,
    signUp,
} from '@/features/account/account';
import { useAccount } from '@/features/account/use-account';
import { confirmAction } from '@/features/chat/confirm';
import { useTheme } from '@/hooks/use-theme';
import { successHaptic } from '@/lib/haptics';

const SCREEN_OPTIONS = {
    headerShown: true,
    title: 'Акаунт',
    headerTransparent: false,
    headerBackTitle: 'Назад',
} as const;

// Стільки сервер чекає, перш ніж надіслати наступний лист на ту саму адресу.
const RESEND_SECONDS = 60;
const MIN_CODE_LENGTH = 6;

/** signIn — вхід, signUp — реєстрація, confirm — код реєстрації, forgot — запит коду, reset — код і новий пароль. */
type Mode = 'signIn' | 'signUp' | 'confirm' | 'forgot' | 'reset';

const TITLES: Record<Mode, { title: string; description: string }> = {
    signIn: { title: 'Вхід', description: 'Увійди поштою й паролем.' },
    signUp: { title: 'Новий акаунт', description: 'Знадобиться лише пошта. На неї прийде код підтвердження.' },
    confirm: { title: 'Підтверди пошту', description: 'Введи код із листа.' },
    forgot: { title: 'Новий пароль', description: 'Надішлемо на пошту код, щоб змінити пароль.' },
    reset: { title: 'Новий пароль', description: 'Введи код із листа й новий пароль.' },
};

export default function AccountScreen() {
    const theme = useTheme();
    const account = useAccount();
    const [mode, setMode] = useState<Mode>('signIn');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [code, setCode] = useState('');
    const [isPasswordVisible, setIsPasswordVisible] = useState(false);
    // Код відновлення одноразовий: якщо новий пароль не підійшов, вдруге код не питаємо.
    const [isCodeAccepted, setIsCodeAccepted] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    useEffect(() => {
        if (cooldown === 0) return;
        const timeout = setTimeout(() => setCooldown(cooldown - 1), 1000);
        return () => clearTimeout(timeout);
    }, [cooldown]);

    const goTo = (next: Mode) => {
        setMode(next);
        setCode('');
        setIsCodeAccepted(false);
        setIsPasswordVisible(false);
        setError(null);
        setNotice(null);
        // Пароль лишаємо лише тоді, коли людина обирає між входом і реєстрацією.
        if (next !== 'signIn' && next !== 'signUp') setPassword('');
    };

    // Виконує дію, не даючи натиснути щось інше, поки вона триває.
    const attempt = async (action: () => Promise<AccountResult>): Promise<AccountResult> => {
        setIsBusy(true);
        setError(null);
        setNotice(null);
        try {
            const result = await action();
            if (!result.ok) setError(result.message);
            return result;
        } finally {
            setIsBusy(false);
        }
    };

    const submitSignIn = async () => {
        const result = await attempt(() => signIn(email, password));
        if (result.ok) {
            successHaptic();
            goTo('signIn');
            setPassword('');
            return;
        }
        if (result.code !== 'email_not_confirmed') return;
        // Пароль правильний, але код із листа ще не введено: надсилаємо новий.
        goTo('confirm');
        const sent = await attempt(() => resendConfirmation(email));
        if (sent.ok) setCooldown(RESEND_SECONDS);
    };

    const submitSignUp = async () => {
        const result = await attempt(() => signUp(email, password));
        if (!result.ok) return;
        goTo('confirm');
        setCooldown(RESEND_SECONDS);
    };

    const submitConfirm = async () => {
        const result = await attempt(() => confirmEmail(email, code));
        if (!result.ok) return;
        successHaptic();
        goTo('signIn');
        setNotice('Пошту підтверджено, вхід виконано.');
    };

    const submitForgot = async (address: string) => {
        const result = await attempt(() => sendRecoveryCode(address));
        if (!result.ok) return;
        setEmail(address);
        goTo('reset');
        setCooldown(RESEND_SECONDS);
    };

    const submitReset = async () => {
        if (!isCodeAccepted) {
            const checked = await attempt(() => confirmRecovery(email, code));
            if (!checked.ok) return;
            setIsCodeAccepted(true);
        }
        const saved = await attempt(() => setNewPassword(password));
        if (!saved.ok) return;
        // Якщо пароль міняли через чужий доступ, решта пристроїв не має лишатися в акаунті.
        const others = await attempt(() => signOut('others'));
        successHaptic();
        goTo('signIn');
        setPassword('');
        setNotice(
            others.ok
                ? 'Пароль змінено. На інших пристроях треба буде ввійти знову.'
                : 'Пароль змінено, але вийти на інших пристроях не вдалося. Спробуй кнопкою нижче.',
        );
    };

    const submit = () => {
        const needsEmail = mode === 'signIn' || mode === 'signUp' || mode === 'forgot';
        const needsCode = mode === 'confirm' || (mode === 'reset' && !isCodeAccepted);
        const problem =
            (needsEmail ? checkEmail(email) : null) ??
            (needsCode && code.length < MIN_CODE_LENGTH ? 'Введи всі цифри коду з листа.' : null) ??
            (mode === 'signIn' && !password ? 'Введи пароль.' : null) ??
            (mode === 'signUp' || mode === 'reset' ? checkNewPassword(password) : null);
        if (problem) {
            setError(problem);
            return;
        }
        if (isBusy) return;
        if (mode === 'signIn') void submitSignIn();
        else if (mode === 'signUp') void submitSignUp();
        else if (mode === 'confirm') void submitConfirm();
        else if (mode === 'forgot') void submitForgot(email);
        else void submitReset();
    };

    const resend = async () => {
        const result = await attempt(() => (mode === 'confirm' ? resendConfirmation(email) : sendRecoveryCode(email)));
        if (!result.ok) return;
        setCooldown(RESEND_SECONDS);
        setNotice('Новий код надіслано.');
    };

    const askSignOut = async () => {
        const confirmed = await confirmAction({
            title: 'Вийти з акаунта?',
            message: 'Твої дані лишаться на цьому пристрої, але синхронізація зупиниться.',
            confirmText: 'Вийти',
        });
        if (!confirmed) return;
        await attempt(() => signOut('here'));
    };

    const signOutOthers = async () => {
        const result = await attempt(() => signOut('others'));
        if (result.ok) setNotice('На інших пристроях треба буде ввійти знову.');
    };

    const inputStyle = [
        settingsText.input,
        { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
    ];
    const label = [settingsText.label, { color: theme.text }];
    const hint = [settingsText.hint, { color: theme.textSecondary }];

    const messages = (
        <>
            {error ? (
                <Text accessibilityRole="alert" style={[settingsText.error, { color: theme.danger }]}>
                    {error}
                </Text>
            ) : undefined}
            {notice ? <Text style={[settingsText.error, { color: theme.success }]}>{notice}</Text> : undefined}
        </>
    );

    const renderProfile = (address: string) => (
        <>
            <SyncSection />
            <SettingsSection icon="shield" title="Вхід виконано" description={address}>
                {messages}
                <Button3D
                    title="Змінити пароль"
                    variant="secondary"
                    disabled={isBusy}
                    onPress={() => void submitForgot(address)}
                />
                <Button3D
                    title="Вийти на інших пристроях"
                    variant="secondary"
                    disabled={isBusy}
                    onPress={() => void signOutOthers()}
                />
                <Button3D title="Вийти" variant="danger" loading={isBusy} onPress={() => void askSignOut()} />
            </SettingsSection>
            <DeleteAccountSection
                email={address}
                onDeleted={() => {
                    goTo('signIn');
                    setNotice('Акаунт і всі його дані на сервері видалено. На цьому пристрої дані лишилися.');
                }}
            />
        </>
    );

    const renderForm = () => {
        const isCodeStep = mode === 'confirm' || mode === 'reset';
        const isNewPassword = mode === 'signUp' || mode === 'reset';
        const hasPassword = mode === 'signIn' || isNewPassword;
        const submitTitle = {
            signIn: 'Увійти',
            signUp: 'Створити акаунт',
            confirm: 'Підтвердити',
            forgot: 'Надіслати код',
            reset: 'Зберегти пароль',
        }[mode];
        return (
            <SettingsSection icon="lock" title={TITLES[mode].title} description={TITLES[mode].description}>
                {isCodeStep ? (
                    <Text style={hint}>
                        {isCodeAccepted
                            ? 'Код прийнято. Лишилося задати новий пароль.'
                            : mode === 'confirm'
                                ? `Код надіслано на ${email.trim()}. Якщо листа немає, перевір «Спам». На пошту, у якої вже є акаунт, код не приходить: тоді просто ввійди.`
                                : `Якщо акаунт ${email.trim()} існує, на нього прийде код. Перевір і «Спам».`}
                    </Text>
                ) : (
                    <>
                        <Text style={label}>Пошта</Text>
                        <TextInput
                            style={inputStyle}
                            accessibilityLabel="Пошта"
                            value={email}
                            onChangeText={setEmail}
                            placeholder="name@example.com"
                            placeholderTextColor={theme.textSecondary}
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete="email"
                            textContentType="username"
                            keyboardType="email-address"
                            onSubmitEditing={mode === 'forgot' ? submit : undefined}
                        />
                    </>
                )}

                {isCodeStep && !isCodeAccepted ? (
                    <>
                        <Text style={label}>Код із листа</Text>
                        <TextInput
                            style={inputStyle}
                            accessibilityLabel="Код із листа"
                            value={code}
                            onChangeText={(text) => setCode(cleanCode(text))}
                            placeholder="123456"
                            placeholderTextColor={theme.textSecondary}
                            autoComplete="one-time-code"
                            textContentType="oneTimeCode"
                            keyboardType="number-pad"
                            onSubmitEditing={mode === 'confirm' ? submit : undefined}
                        />
                    </>
                ) : undefined}

                {hasPassword ? (
                    <>
                        <Text style={label}>{mode === 'reset' ? 'Новий пароль' : 'Пароль'}</Text>
                        <TextInput
                            // Інший ключ: менеджер паролів має розрізняти наявний пароль і новий.
                            key={isNewPassword ? 'new' : 'current'}
                            style={inputStyle}
                            accessibilityLabel={mode === 'reset' ? 'Новий пароль' : 'Пароль'}
                            value={password}
                            onChangeText={setPassword}
                            autoCapitalize="none"
                            autoCorrect={false}
                            secureTextEntry={!isPasswordVisible}
                            autoComplete={isNewPassword ? 'new-password' : 'current-password'}
                            textContentType={isNewPassword ? 'newPassword' : 'password'}
                            passwordRules={isNewPassword ? `minlength: ${MIN_PASSWORD_LENGTH};` : undefined}
                            onSubmitEditing={submit}
                        />
                        {isNewPassword ? (
                            <Text style={hint}>
                                Щонайменше {MIN_PASSWORD_LENGTH} символів. Довга фраза надійніша за короткий набір знаків.
                            </Text>
                        ) : undefined}
                        <TextLink
                            label={isPasswordVisible ? 'Сховати пароль' : 'Показати пароль'}
                            onPress={() => setIsPasswordVisible(!isPasswordVisible)}
                        />
                    </>
                ) : undefined}

                {messages}
                <View style={styles.submit}>
                    <Button3D title={submitTitle} loading={isBusy} onPress={submit} />
                </View>

                {isBusy ? undefined : (
                    <View style={styles.links}>
                        {isCodeStep && !isCodeAccepted ? (
                            cooldown > 0 ? (
                                <Text style={hint}>Надіслати код ще раз можна через {cooldown} с</Text>
                            ) : (
                                <TextLink label="Надіслати код ще раз" onPress={() => void resend()} />
                            )
                        ) : undefined}
                        {mode === 'signIn' ? (
                            <>
                                <TextLink label="Створити акаунт" onPress={() => goTo('signUp')} />
                                <TextLink label="Не пам’ятаю пароль" onPress={() => goTo('forgot')} />
                            </>
                        ) : (
                            <TextLink
                                label={account.status === 'signed-in' ? 'Скасувати' : 'Повернутися до входу'}
                                onPress={() => goTo('signIn')}
                            />
                        )}
                    </View>
                )}
            </SettingsSection>
        );
    };

    const renderContent = () => {
        if (account.status === 'loading') return <ActivityIndicator color={theme.accent} />;
        if (account.status === 'off') {
            return <Text style={hint}>Вхід ще не налаштовано: у файлі apps/mobile/.env немає ключів Supabase.</Text>;
        }
        // Сесія є, лише не вдалося її перевірити: форма входу тут тільки заплутала б.
        if (account.status === 'offline') {
            return <Text style={hint}>Немає зв’язку із сервером, тому перевірити вхід поки не вдалося.</Text>;
        }
        // Під час зміни пароля людина вже ввійшла, але форму ще треба завершити.
        if (account.status === 'signed-in' && mode !== 'reset') return renderProfile(account.email);
        return renderForm();
    };

    return (
        <KeyboardAvoidingView
            style={[styles.screen, { backgroundColor: theme.background }]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
            <Stack.Screen options={SCREEN_OPTIONS} />
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled">
                <View style={styles.content}>{renderContent()}</View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    scrollContent: {
        padding: Spacing.three,
        paddingBottom: Spacing.five,
    },
    content: {
        width: '100%',
        maxWidth: MaxContentWidth,
        alignSelf: 'center',
        gap: Spacing.four,
    },
    submit: {
        marginTop: Spacing.two,
    },
    links: {
        gap: Spacing.three,
        marginTop: Spacing.two,
    },
});