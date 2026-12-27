// Runs the real app code from `src` in Node. Only what lives outside the app is replaced:
// the database file (SQLite in memory), the storages of the device, the phone calendar, the network, the AI,
// the server and the platform name.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const vm = require('node:vm');
const ts = require('typescript');

const { createPhone } = require('./phone');

const SRC = path.resolve(__dirname, '../../src');
const compiled = new Map();

// Never a real project: without a server given to createApp every request fails.
process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://fill.test';
process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';

function compile(file) {
    if (!compiled.has(file)) {
        const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
            fileName: file,
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2022,
                jsx: ts.JsxEmit.ReactJSX,
                esModuleInterop: true,
            },
        });
        compiled.set(file, vm.compileFunction(outputText, ['exports', 'require', 'module', 'fetch'], { filename: file }));
    }
    return compiled.get(file);
}

/** Finds the file of an app import; undefined means that it is an npm package. */
function findFile(request, fromDir) {
    let base;
    if (request.startsWith('@/')) base = path.join(SRC, request.slice(2));
    else if (request.startsWith('.')) base = path.resolve(fromDir, request);
    else return undefined;
    const file = [base, `${base}.ts`, `${base}.tsx`].find((name) => fs.statSync(name, { throwIfNoEntry: false })?.isFile());
    if (!file) throw new Error(`Cannot find "${request}" from ${fromDir}`);
    return file;
}

/** The part of expo-sqlite that the app uses, on top of SQLite built into Node. */
function createDatabase() {
    const raw = new DatabaseSync(':memory:');
    let isInTransaction = false;
    const api = {
        execAsync: async (sql) => raw.exec(sql),
        getFirstAsync: async (sql, ...params) => raw.prepare(sql).get(...params.flat()) ?? null,
        getAllAsync: async (sql, ...params) => raw.prepare(sql).all(...params.flat()),
        runAsync: async (sql, ...params) => {
            const { lastInsertRowid, changes } = raw.prepare(sql).run(...params.flat());
            return { lastInsertRowId: Number(lastInsertRowid), changes: Number(changes) };
        },
        withTransactionAsync: async (task) => {
            if (isInTransaction) throw new Error('A transaction inside another transaction');
            isInTransaction = true;
            raw.exec('BEGIN');
            try {
                await task();
                raw.exec('COMMIT');
            } catch (error) {
                raw.exec('ROLLBACK');
                throw error;
            } finally {
                isInTransaction = false;
            }
        },
    };
    return { raw, api };
}

/** The network: only the exchange rates of the National Bank answer, any other address is a mistake. */
function createNetwork() {
    const network = {
        isOnline: true,
        /** Hryvnias for one unit of the currency. */
        rates: { USD: 40, EUR: 50, PLN: 10, GBP: 55 },
        /** Other rates for some days: { '2026-12-01': { USD: 41 } }. */
        ratesByDay: {},
        /** Every address that the app asked for. */
        requests: [],
    };
    const fetch = async (address) => {
        const url = new URL(address);
        network.requests.push(url.href);
        if (!network.isOnline) throw new TypeError('Network request failed');
        if (url.host !== 'bank.gov.ua') throw new Error(`Unexpected request to ${url.host}`);
        const day = url.searchParams.get('date').replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3');
        const rates = { ...network.rates, ...network.ratesByDay[day] };
        return { ok: true, json: async () => Object.entries(rates).map(([cc, rate]) => ({ cc, rate })) };
    };
    return { network, fetch };
}

/** The AI: remembers everything that was sent to it and answers with `ai.reply`. */
function createAi() {
    const ai = { requests: [], reply: { text: 'OK', toolCalls: [] } };
    const sendChat = async (settings, request) => {
        ai.requests.push(request);
        return ai.reply;
    };
    return { ai, api: { sendChat } };
}

/** The real Supabase client, but its requests go to the server from the test. */
function createSupabase(server) {
    const supabase = require('@supabase/supabase-js');
    const fetch = async (input, init) => {
        if (!server) throw new Error('This test has no server: give one to createApp');
        return server.fetch(input, init);
    };
    return {
        ...supabase,
        createClient: (url, key, options) => supabase.createClient(url, key, { ...options, global: { fetch } }),
    };
}

/** The protected storage of the phone. Like the real one, it does not take long values. */
function createSecureStore() {
    const values = new Map();
    const api = {
        WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'this device only',
        getItemAsync: async (key) => values.get(key) ?? null,
        setItemAsync: async (key, value) => {
            if (!/^[\w.-]+$/.test(key)) throw new Error(`Bad key: ${key}`);
            if (Buffer.byteLength(value) > 2048) throw new Error(`The value of ${key} is too long`);
            values.set(key, value);
        },
        deleteItemAsync: async (key) => void values.delete(key),
    };
    return { values, api };
}

/**
 * A fresh app: an empty database, empty storage and its own copy of every module.
 * `database` is SQL of an existing database, `server` comes from createServer(); two apps with one server
 * are two devices.
 * `load('features/…')` gives the exports of a file from `src`.
 */
function createApp({ os = 'ios', database = '', server } = {}) {
    const { raw, api: sqlite } = createDatabase();
    raw.exec(database);
    const { values: secureStorage, api: secureStore } = createSecureStore();
    const { phone, api: calendar } = createPhone();
    const { network, fetch } = createNetwork();
    const { ai, api: aiClient } = createAi();
    const platform = { OS: os };
    const storage = new Map();
    const asyncStorage = {
        getItem: async (key) => storage.get(key) ?? null,
        setItem: async (key, value) => void storage.set(key, value),
        removeItem: async (key) => void storage.delete(key),
    };
    const replacements = {
        '@react-native-async-storage/async-storage': { __esModule: true, default: asyncStorage },
        '@fill/ai': aiClient,
        'expo-calendar/legacy': calendar,
        // Notifications are not checked yet: a test that needs them will fail here.
        'expo-notifications': {},
        'expo-sqlite': { openDatabaseAsync: async () => sqlite },
        'expo-secure-store': secureStore,
        'react-native': { Platform: platform, AppState: { addEventListener: () => ({ remove() {} }) } },
    };

    let supabase;
    const modules = new Map();
    const requireFrom = (dir) => (request) => {
        const file = findFile(request, dir);
        if (file) return loadFile(file);
        if (request in replacements) return replacements[request];
        if (request === '@supabase/supabase-js') return (supabase ??= createSupabase(server));
        if (/^(@?expo|@?react-native)/.test(request)) {
            throw new Error(`"${request}" does not work in Node. Add its replacement to tests/helpers/app.js`);
        }
        return require(request);
    };
    const loadFile = (file) => {
        const known = modules.get(file);
        if (known) return known.exports;
        const module = { exports: {} };
        modules.set(file, module);
        compile(file)(module.exports, requireFrom(path.dirname(file)), module, fetch);
        return module.exports;
    };

    return {
        load: (name) => loadFile(findFile(`@/${name}`, SRC)),
        /** Direct access to the database, to check what is really stored. */
        rows: (sql, ...params) => raw.prepare(sql).all(...params).map((row) => ({ ...row })),
        /** Changes the database directly, bypassing the app. */
        sql: (text) => raw.exec(text),
        platform,
        phone,
        network,
        ai,
        storage,
        secureStorage,
        asyncStorage,
    };
}

module.exports = { createApp };
