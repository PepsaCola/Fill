// Signing up, signing in and deleting the account. The password must never stay on the device.
const assert = require('node:assert/strict');
const { afterEach, beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { PASSWORD, createDevice } = require('../helpers/devices');
const { createServer, refuse } = require('../helpers/server');

const EMAIL = 'me@example.com';

let server;
let app;
let account;

beforeEach(() => {
    server = createServer();
    app = createApp({ server });
    account = app.load('features/account/account.ts');
});

const codeOf = (result) => (result.ok ? 'ok' : result.code);
const sessionOf = async (device) =>
    (await device.load('features/account/supabase.ts').getSupabase().auth.getSession()).data.session;

async function signUp() {
    await account.signUp(EMAIL, PASSWORD);
    return account.confirmEmail(EMAIL, server.code);
}

describe('signing up and in', () => {
    test('the account works only after the code from the letter', async () => {
        assert.equal(codeOf(await account.signUp(` ${EMAIL} `, PASSWORD)), 'ok');
        assert.equal(codeOf(await account.signIn(EMAIL, PASSWORD)), 'email_not_confirmed');
        assert.equal(codeOf(await account.confirmEmail(EMAIL, '000000')), 'otp_expired');
        assert.equal(codeOf(await account.confirmEmail(EMAIL, server.code)), 'ok');
        assert.equal((await sessionOf(app)).user.email, EMAIL);
    });

    test('a stranger cannot find out whether an address is registered', async () => {
        await signUp();
        const unknown = 'nobody@example.com';
        assert.deepEqual(await account.signIn(EMAIL, 'wrong password'), await account.signIn(unknown, 'wrong password'));
        assert.deepEqual(await account.sendRecoveryCode(EMAIL), await account.sendRecoveryCode(unknown));
        assert.deepEqual(await account.signUp(EMAIL, PASSWORD), { ok: true });
    });

    test('a forgotten password', async () => {
        await signUp();
        await account.signOut('here');
        assert.equal(codeOf(await account.confirmRecovery(EMAIL, server.code)), 'ok');
        assert.equal(codeOf(await account.setNewPassword(PASSWORD)), 'same_password');
        assert.equal(codeOf(await account.setNewPassword('another password 2')), 'ok');
        assert.equal(codeOf(await account.signIn(EMAIL, PASSWORD)), 'invalid_credentials');
        assert.equal(codeOf(await account.signIn(EMAIL, 'another password 2')), 'ok');
    });

    test('signing out on other devices leaves only this one', async () => {
        await signUp();
        const laptop = await createDevice(server, EMAIL);
        await account.signIn(EMAIL, PASSWORD);
        await account.signOut('others');
        assert.equal(server.sessions.size, 1);
        assert.ok(await sessionOf(app));
        const { error } = await laptop.load('features/account/supabase.ts').getSupabase().auth.refreshSession();
        assert.equal(error.code, 'refresh_token_not_found');
    });

    test('mistakes in the form are found before anything is sent', () => {
        const emails = ['a@b.co', ' a@b.co ', 'a@b', 'a b@c.d', ''];
        assert.deepEqual(emails.map((email) => account.checkEmail(email) === null), [true, true, false, false, false]);
        // The server takes up to 72 bytes, and a Ukrainian letter is two.
        const passwords = ['short', '1234567890', 'я'.repeat(36), 'я'.repeat(37)];
        assert.deepEqual(passwords.map((password) => account.checkNewPassword(password) === null), [false, true, true, false]);
        assert.equal(account.cleanCode(' 123 456 '), '123456');
    });
});

test('problems are explained in different ways', async () => {
    const result = async (answer) => {
        server.intercept = () => answer;
        return codeOf(await account.signIn(EMAIL, PASSWORD));
    };
    assert.equal(await result(refuse(500, 'unexpected_failure', 'Error sending confirmation email')), 'email_not_sent');
    assert.equal(await result(refuse(504, 'x')), 'server_error');
    assert.equal(await result(refuse(429, 'something_new')), 'over_request_rate_limit');
    server.isOnline = false;
    assert.equal(codeOf(await account.signIn(EMAIL, PASSWORD)), 'offline');
});

describe('what stays on the device', () => {
    test('the session is only in the protected storage, and the password is nowhere', async () => {
        await signUp();
        const { access_token: token } = await sessionOf(app);
        const isIn = (storage, text) => [...storage.values()].join('').includes(text);
        assert.ok(isIn(app.secureStorage, token.slice(0, 100)));
        assert.equal(app.storage.size, 0);
        assert.equal(isIn(app.secureStorage, PASSWORD), false);

        await account.signOut('here');
        assert.equal(app.secureStorage.size, 0);
    });

    test('a long session survives writing in parts, even if the app is closed halfway', async () => {
        const { secureSessionStorage: storage } = app.load('features/account/session-storage.ts');
        const long = 'їє'.repeat(3000);
        await storage.setItem('key', long);
        assert.equal(await storage.getItem('key'), long);

        await storage.setItem('key', 'short');
        assert.equal(app.secureStorage.size, 2, 'parts of the previous session are removed');

        const set = app.secureStorage.set.bind(app.secureStorage);
        let left = 3;
        app.secureStorage.set = (...item) => {
            left -= 1;
            if (left < 0) throw new Error('The app was closed');
            return set(...item);
        };
        await assert.rejects(storage.setItem('key', long));
        app.secureStorage.set = set;
        assert.equal(await storage.getItem('key'), 'short');

        await Promise.all([storage.setItem('key', long), storage.setItem('key', 'last')]);
        assert.equal(await storage.getItem('key'), 'last');
    });
});

describe('deleting the account', () => {
    let device;
    beforeEach(async () => {
        device = await createDevice(server, EMAIL);
        device.sql("INSERT INTO tasks (title, created_at) VALUES ('Mine', 1)");
        await device.exchange();
    });
    const remove = (password = PASSWORD) => device.account.deleteAccount(EMAIL, password);

    test('removes it from the server, but not the data from the device', async () => {
        const stranger = await createDevice(server, 'other@example.com');
        await stranger.exchange();
        assert.equal(codeOf(await remove()), 'ok');
        assert.deepEqual([...server.accounts.keys()], ['other@example.com']);
        assert.equal(await sessionOf(device), null);
        assert.equal(device.secureStorage.size, 0);
        assert.equal(device.rows('SELECT id FROM tasks').length, 1);
    });

    test('needs the right password', async () => {
        assert.deepEqual(await remove('wrong password'), {
            ok: false,
            code: 'invalid_credentials',
            message: 'Неправильний пароль.',
        });
        assert.ok(server.accounts.has(EMAIL));
        assert.ok(await sessionOf(device));
    });

    test('when the answer is lost, does not say that everything is fine', async () => {
        server.intercept = ({ path }) => void (server.losesAnswer = path === '/rpc/delete_account');
        const result = await remove();
        assert.equal(codeOf(result), 'offline');
        assert.match(result.message, /невідомо, чи видалено акаунт/);
        server.losesAnswer = false;
        assert.equal(codeOf(await remove()), 'invalid_credentials', 'the second try shows that the account is gone');
    });

    test('another device stops and keeps its data', async () => {
        const laptop = await createDevice(server, EMAIL);
        await laptop.exchange();
        await remove();
        laptop.sql("INSERT INTO tasks (title, created_at) VALUES ('Later', 1)");
        await laptop.sync.syncNow();
        assert.equal(laptop.sync.getSyncStatus().error, 'signed_out');
        assert.equal(laptop.rows('SELECT id FROM tasks').length, 2);
    });
});

describe('settings of the project', () => {
    const saved = { ...process.env };
    afterEach(() => {
        process.env.EXPO_PUBLIC_SUPABASE_URL = saved.EXPO_PUBLIC_SUPABASE_URL;
        process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = saved.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    });

    test('the app works without an account server and never accepts a secret key', async () => {
        for (const key of ['', 'sb_secret_test', 'eyJhbGciOi']) {
            process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = key;
            const other = createApp();
            assert.equal(other.load('features/account/supabase.ts').isAccountConfigured(), false, key);
            assert.equal(codeOf(await other.load('features/account/account.ts').signIn(EMAIL, PASSWORD)), 'not_configured');
        }
    });
});
