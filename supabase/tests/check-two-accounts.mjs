// Перевірка доступу на справжньому сервері: один акаунт пробує дістатися до даних іншого.
// Працює лише з двома тестовими акаунтами fill-test-a@… і fill-test-b@…, а в кінці видаляє їх.
// Запуск із кореня проєкту: node supabase/tests/check-two-accounts.mjs

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const ENV_FILE = new URL('../../apps/mobile/.env', import.meta.url);
// Пошти задано тут навмисно: справжній акаунт перевірка зачепити не може.
const DOMAIN = process.argv[2] ?? 'example.com';
const EMAILS = { a: `fill-test-a@${DOMAIN}`, b: `fill-test-b@${DOMAIN}` };
const TIMEOUT_MS = 20_000;

/** Помилка, після якої перевіряти далі немає сенсу. */
class Stop extends Error {}

function readEnv() {
    let text;
    try {
        text = readFileSync(ENV_FILE, 'utf8');
    } catch {
        throw new Stop('Немає файлу apps/mobile/.env.');
    }
    const value = (name) =>
        new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`, 'm').exec(text)?.[1].replace(/^(["'])(.*)\1$/, '$2');
    const url = value('EXPO_PUBLIC_SUPABASE_URL')?.replace(/\/+$/, '');
    const key = value('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    if (!url || !key) throw new Stop('У файлі apps/mobile/.env немає адреси або ключа Supabase.');
    return { url, key };
}

/** Питає пароль, не показуючи його на екрані. */
function askPassword(question) {
    if (process.env.FILL_TEST_PASSWORD) return Promise.resolve(process.env.FILL_TEST_PASSWORD);
    const { stdin, stdout } = process;
    if (!stdin.isTTY) throw new Stop('Запусти перевірку у звичайному терміналі: треба ввести пароль.');
    return new Promise((resolve) => {
        let password = '';
        stdout.write(question);
        stdin.setEncoding('utf8');
        stdin.setRawMode(true);
        stdin.resume();
        const onData = (chunk) => {
            for (const char of chunk) {
                if (char === '\u0003') {
                    stdin.setRawMode(false);
                    stdout.write('\n');
                    process.exit(1);
                }
                if (char === '\r' || char === '\n') {
                    stdin.off('data', onData);
                    stdin.setRawMode(false);
                    stdin.pause();
                    // Інакше програма чекала б на клавіатуру й не завершилася б сама.
                    stdin.unref();
                    stdout.write('\n');
                    resolve(password);
                    return;
                }
                if (char === '\u007f' || char === '\b') password = password.slice(0, -1);
                else password += char;
            }
        };
        stdin.on('data', onData);
    });
}

/** Адреса й ключ сервера; читаємо на початку main. */
let env;

/** Запит до сервера. Без token — як людина, що не ввійшла. */
async function request(method, path, { token, body, headers } = {}) {
    let response;
    try {
        response = await fetch(env.url + path, {
            method,
            headers: {
                apikey: env.key,
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...headers,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    } catch {
        throw new Stop('Немає зв’язку із сервером. Перевір інтернет і запусти ще раз.');
    }
    const text = await response.text();
    let json = null;
    try {
        json = JSON.parse(text);
    } catch {
        // Не JSON: вистачить тексту.
    }
    // Сервер входу кладе в code номер відповіді, а назву помилки — в error_code.
    return { status: response.status, text, json, code: json?.error_code ?? json?.code ?? '' };
}

const TABLE = '/rest/v1/sync_records';
const push = (token, changes) => request('POST', '/rest/v1/rpc/sync_push', { token, body: { changes } });
const deleteAccount = (token) => request('POST', '/rest/v1/rpc/delete_account', { token, body: {} });
const passwordSignIn = (email, password) =>
    request('POST', '/auth/v1/token?grant_type=password', { body: { email, password } });

async function signIn(email, password) {
    const answer = await passwordSignIn(email, password);
    if (answer.status !== 200) {
        throw new Stop(
            answer.code === 'invalid_credentials'
                ? `Не вдалося ввійти як ${email}: такого акаунта немає або пароль інший.\nСтвори обидва тестові акаунти: Supabase → Authentication → Users → Add user → Create new user, з позначкою Auto Confirm User.`
                : `Не вдалося ввійти як ${email}: ${answer.status} ${answer.code}.`,
        );
    }
    return { id: answer.json.user.id, token: answer.json.access_token, refresh: answer.json.refresh_token };
}

const change = (uid, title, changedAt, extra = {}) => ({
    entity: 'tasks',
    uid,
    changed_at: changedAt,
    format: 1,
    payload: { title },
    ...extra,
});

async function readAll(token) {
    const answer = await request('GET', `${TABLE}?select=*&order=version`, { token });
    return Array.isArray(answer.json) ? answer.json : [];
}

/** Перепустка А, у якій власника підмінено на Б. */
function forgeTokens(token, victimId) {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const [header, payload, signature] = token.split('.');
    const claims = { ...JSON.parse(Buffer.from(payload, 'base64url').toString()), sub: victimId };
    return [
        ['з чужим підписом', `${header}.${encode(claims)}.${signature}`],
        ['зовсім без підпису', `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`],
    ];
}

let failures = 0;
function report(ok, title, details = '') {
    if (!ok) failures += 1;
    console.log(`${ok ? '✅' : '❌'} ${title}${ok || !details ? '' : ` — ${details}`}`);
}

async function main() {
    env = readEnv();
    console.log(`Сервер: ${env.url}\nТестові акаунти: ${EMAILS.a}, ${EMAILS.b}\n`);
    const password = await askPassword('Пароль тестових акаунтів (на екрані не видно): ');
    const a = await signIn(EMAILS.a, password);
    const b = await signIn(EMAILS.b, password);
    if (a.id === b.id) throw new Stop('Обидві пошти ведуть до одного акаунта.');

    // В обох є запис з однаковим номером: якби сервер плутав власників, це було б видно саме тут.
    const secret = `таємниця-${randomUUID()}`;
    const before = Date.now() - 60_000;
    for (const [user, title] of [[b, secret], [a, 'запис А']]) {
        const saved = await push(user.token, [change('shared', title, before), change(`own-${user.id}`, title, before)]);
        if (saved.code === 'PGRST202') throw new Stop('На сервері немає sync_push: виконай supabase/migrations/0001_sync.sql.');
        if (saved.status !== 200) throw new Stop(`Не вдалося зберегти запис: ${saved.status} ${saved.code}.`);
    }
    const original = JSON.stringify(await readAll(b.token));
    // Інакше порівняння «записи ті самі» нічого б не доводило.
    if (!original.includes(secret)) throw new Stop('Акаунт Б не бачить власного запису: перевірка неможлива.');

    /** Спроба, яку сервер має відхилити, не показавши нічого чужого. */
    const mustRefuse = async (title, attempt) => {
        const { status, code, text } = await attempt;
        const leaked = text.includes(secret);
        const refused = [401, 403, 405, 406].includes(status);
        report(refused && !leaked, title, leaked ? 'сервер показав чужі дані' : `відповідь ${status} ${code}`);
    };
    /** Запит, на який сервер може відповісти, але без чужих даних. */
    const mustHide = async (title, attempt) => {
        const { status, code, text } = await attempt;
        const hidden = !text.includes(secret) && !text.includes(b.id);
        report(hidden && status < 500, title, hidden ? `відповідь ${status} ${code}` : 'сервер показав чужі дані');
    };

    console.log('\nЧитання');
    const own = await readAll(a.token);
    report(
        own.length >= 2 && own.every((row) => row.user_id === a.id),
        'А бачить свої записи й лише свої',
        `записів ${own.length}, з них чужих ${own.filter((row) => row.user_id !== a.id).length}`,
    );
    await mustHide('А не бачить записів Б, навіть якщо просить саме їх', request('GET', `${TABLE}?user_id=eq.${b.id}`, { token: a.token }));
    await mustHide('А не дістане їх через GraphQL', request('POST', '/graphql/v1', {
        token: a.token,
        body: { query: '{ sync_recordsCollection { edges { node { user_id payload } } } }' },
    }));
    await mustRefuse('Без входу записів не видно', request('GET', `${TABLE}?select=*`));
    for (const [kind, token] of forgeTokens(a.token, b.id)) {
        await mustRefuse(`Підроблена перепустка (${kind}) не діє`, request('GET', `${TABLE}?select=*`, { token }));
    }
    for (const [schema, table] of [['private', 'sync_accounts'], ['auth', 'users']]) {
        await mustRefuse(`Закрита схема ${schema} недоступна`, request('GET', `/rest/v1/${table}?select=*`, {
            token: a.token,
            headers: { 'Accept-Profile': schema },
        }));
    }
    await mustRefuse('Списку акаунтів звичайний користувач не отримає', request('GET', '/auth/v1/admin/users', { token: a.token }));

    console.log('\nЗміни');
    const filter = `${TABLE}?user_id=eq.${b.id}`;
    const answer = { Prefer: 'return=representation' };
    await mustRefuse('А не змінить записів Б напряму', request('PATCH', filter, { token: a.token, headers: answer, body: { payload: { title: 'зламано' } } }));
    await mustRefuse('А не видалить записів Б напряму', request('DELETE', filter, { token: a.token, headers: answer }));
    await mustRefuse('А не додасть запису від імені Б', request('POST', TABLE, {
        token: a.token,
        body: { user_id: b.id, entity: 'tasks', uid: 'x', version: 99, changed_at: 1, deleted: false, format: 1, payload: {} },
    }));
    // Сервер прийме цю зміну, але має записати її тому, хто ввійшов, а не вказаному в ній власнику.
    const disguised = await push(a.token, [change('shared', 'зміна від А', Date.now(), { user_id: b.id })]);
    const mine = (await readAll(a.token)).find((row) => row.uid === 'shared');
    report(
        disguised.status === 200 && mine?.payload?.title === 'зміна від А',
        'Зміна з чужим власником усередині лишається в акаунті А',
        `відповідь ${disguised.status} ${disguised.code}`,
    );
    await mustRefuse('Без входу нічого не записати', push(undefined, [change('anon', 'x', Date.now())]));
    await mustRefuse('Без входу акаунт не видалити', deleteAccount(undefined));
    report(JSON.stringify(await readAll(b.token)) === original, 'Після всіх спроб записи Б ті самі', 'вони змінилися або зникли');

    console.log('\nВидалення акаунта');
    const removed = await deleteAccount(a.token);
    if (removed.code === 'PGRST202') {
        throw new Stop('На сервері немає delete_account: виконай supabase/migrations/0002_delete_account.sql і запусти перевірку ще раз.');
    }
    report(removed.status < 300, 'А видаляє свій акаунт', `відповідь ${removed.status} ${removed.code}`);
    if (removed.status < 300) {
        report((await readAll(a.token)).length === 0, 'Записів А на сервері більше немає');
        const late = await push(a.token, [change('late', 'x', Date.now())]);
        report(late.status >= 400, 'Стара перепустка А вже нічого не запише', `відповідь ${late.status}`);
        const refreshed = await request('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: a.refresh } });
        report([400, 401, 403].includes(refreshed.status), 'Подовжити старий вхід А не можна', `відповідь ${refreshed.status}`);
        const again = await passwordSignIn(EMAILS.a, password);
        report(again.code === 'invalid_credentials', 'Увійти у видалений акаунт не можна', `відповідь ${again.status} ${again.code}`);
    }
    report(JSON.stringify(await readAll(b.token)) === original, 'Акаунт Б і його записи не зачеплено', 'вони змінилися або зникли');

    const cleaned = await deleteAccount(b.token);
    report(cleaned.status < 300, 'Другий тестовий акаунт теж прибрано', `відповідь ${cleaned.status} ${cleaned.code}`);

    console.log(failures === 0 ? '\nУсе гаразд: чужі дані недоступні.' : `\nНе пройдено перевірок: ${failures}. Покажи цей список Claude.`);
    if (removed.status >= 300 || cleaned.status >= 300) {
        console.log('Тестові акаунти, що лишилися, видали вручну: Supabase → Authentication → Users.');
    }
}

try {
    await main();
} catch (error) {
    if (!(error instanceof Stop)) throw error;
    console.log(`\n${error.message}`);
    failures += 1;
}
process.exitCode = failures === 0 ? 0 : 1;