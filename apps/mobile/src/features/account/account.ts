import { type AuthError, type SupabaseClient, isAuthError } from '@supabase/supabase-js';

import { getSupabase } from './supabase';

// Реєстрація, вхід, відновлення пароля й видалення акаунта. Пароль ніде не зберігаємо: він лише йде на сервер.

export const MIN_PASSWORD_LENGTH = 10;
// Сервер хешує не більше 72 байтів пароля.
const MAX_PASSWORD_BYTES = 72;

export type AccountResult = { ok: true } | { ok: false; code: string; message: string };

const OK: AccountResult = { ok: true };

function fail(code: string, message: string): AccountResult {
    return { ok: false, code, message };
}

const OFFLINE_MESSAGE = 'Немає зв’язку із сервером. Перевір інтернет і спробуй ще раз.';

const EMAIL_NOT_SENT_MESSAGE = 'Сервер не зміг надіслати лист із кодом. Спробуй трохи пізніше.';

const MESSAGES: Record<string, string> = {
    // Не уточнюємо, що саме не так: інакше чужий міг би дізнатися, чи є така пошта у Fill.
    invalid_credentials: 'Неправильна пошта або пароль.',
    email_not_confirmed: 'Пошту ще не підтверджено.',
    otp_expired: 'Код неправильний або вже не діє. Перевір цифри чи надішли новий.',
    same_password: 'Це твій теперішній пароль. Вигадай інший.',
    weak_password: 'Пароль заслабкий. Зроби його довшим або менш передбачуваним.',
    email_address_invalid: 'Ця адреса не підходить. Перевір, чи немає помилки.',
    validation_failed: 'Перевір пошту й пароль: щось заповнено неправильно.',
    signup_disabled: 'Реєстрацію зараз вимкнено.',
    user_banned: 'Цей акаунт заблоковано.',
    over_request_rate_limit: 'Забагато спроб. Зачекай кілька хвилин.',
    over_email_send_rate_limit: 'Листи надсилаються надто часто. Зачекай трохи й спробуй ще раз.',
    email_address_not_authorized: 'Сервер не може надіслати лист на цю адресу: не налаштовано пошту.',
};

function describe(error: AuthError): AccountResult {
    if (error.name === 'AuthRetryableFetchError') {
        // Так Supabase позначає і брак мережі (без статусу), і помилки самого сервера (500 і вище).
        if (!error.status) return fail('offline', OFFLINE_MESSAGE);
        if (/sending .*email/i.test(error.message)) return fail('email_not_sent', EMAIL_NOT_SENT_MESSAGE);
        return fail('server_error', `Помилка на сервері (${error.status}). Спробуй трохи пізніше.`);
    }
    const code = error.code ?? 'unknown';
    if (code in MESSAGES) return fail(code, MESSAGES[code]);
    if (error.status === 429) return fail('over_request_rate_limit', MESSAGES.over_request_rate_limit);
    return fail(code, 'Щось пішло не так. Спробуй ще раз.');
}

async function run(action: (client: SupabaseClient) => Promise<{ error: AuthError | null }>): Promise<AccountResult> {
    const client = getSupabase();
    if (!client) return fail('not_configured', 'Вхід ще не налаштовано.');
    try {
        const { error } = await action(client);
        return error ? describe(error) : OK;
    } catch (error) {
        return isAuthError(error) ? describe(error) : fail('unknown', 'Щось пішло не так. Спробуй ще раз.');
    }
}

/** Пояснює, що не так із поштою, або повертає null. */
export function checkEmail(email: string): string | null {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'Введи пошту, наприклад name@example.com.';
}

/** Пояснює, що не так із новим паролем, або повертає null. */
export function checkNewPassword(password: string): string | null {
    if (password.length < MIN_PASSWORD_LENGTH) return `Пароль має містити щонайменше ${MIN_PASSWORD_LENGTH} символів.`;
    if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return 'Пароль задовгий. Скороти його.';
    return null;
}

/** Код із листа без пробілів. */
export function cleanCode(text: string): string {
    return text.replace(/\D/g, '').slice(0, 10);
}

/** Створює акаунт. Увійти можна після підтвердження пошти кодом із листа. */
export function signUp(email: string, password: string): Promise<AccountResult> {
    return run((client) => client.auth.signUp({ email: email.trim(), password }));
}

export function confirmEmail(email: string, code: string): Promise<AccountResult> {
    return run((client) => client.auth.verifyOtp({ email: email.trim(), token: code, type: 'signup' }));
}

export function resendConfirmation(email: string): Promise<AccountResult> {
    return run((client) => client.auth.resend({ email: email.trim(), type: 'signup' }));
}

export function signIn(email: string, password: string): Promise<AccountResult> {
    return run((client) => client.auth.signInWithPassword({ email: email.trim(), password }));
}

/** Надсилає код для нового пароля. Чи є такий акаунт, сервер не повідомляє. */
export function sendRecoveryCode(email: string): Promise<AccountResult> {
    return run((client) => client.auth.resetPasswordForEmail(email.trim()));
}

/** Перевіряє код відновлення. Після цього людина вже ввійшла й може задати новий пароль. */
export function confirmRecovery(email: string, code: string): Promise<AccountResult> {
    return run((client) => client.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' }));
}

export function setNewPassword(password: string): Promise<AccountResult> {
    return run((client) => client.auth.updateUser({ password }));
}

/** Вихід на цьому пристрої або на всіх інших. Дані на пристрої лишаються. */
export function signOut(where: 'here' | 'others'): Promise<AccountResult> {
    return run((client) => client.auth.signOut({ scope: where === 'here' ? 'local' : 'others' }));
}

/**
 * Видаляє акаунт і всі його дані на сервері. Спершу входимо ще раз:
 * сервер видаляє акаунт, лише якщо пароль введено щойно. Дані на пристрої лишаються.
 */
export async function deleteAccount(email: string, password: string): Promise<AccountResult> {
    const signedIn = await signIn(email, password);
    if (!signedIn.ok) {
        return signedIn.code === 'invalid_credentials' ? fail(signedIn.code, 'Неправильний пароль.') : signedIn;
    }
    const client = getSupabase();
    if (!client) return fail('not_configured', 'Вхід ще не налаштовано.');
    const { error, status } = await client.rpc('delete_account');
    if (error) {
        // Відповідь могла загубитися вже після видалення.
        if (!status) {
            return fail(
                'offline',
                'Зв’язок обірвався, тож невідомо, чи видалено акаунт. Спробуй ще раз: якщо пароль уже не підходить, акаунта немає.',
            );
        }
        if (error.code === 'PGRST202') {
            return fail('not_ready', 'Сервер ще не вміє видаляти акаунти: виконай файл supabase/migrations/0002_delete_account.sql.');
        }
        return fail('server_error', 'Не вдалося видалити акаунт. Спробуй трохи пізніше.');
    }
    // Акаунта вже немає: лишилося прибрати сесію з цього пристрою.
    await signOut('here');
    return OK;
}