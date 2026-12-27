// The server of Fill in memory: accounts of Supabase Auth and the functions from supabase/migrations.
// The app talks to it through the real Supabase client. Rules of access inside the real database are checked
// separately: see supabase/tests.
const crypto = require('node:crypto');

const MAX_CHANGES = 500;
const PASSWORD_AGE_SECONDS = 600;
/** The code in every letter. */
const CODE = '123456';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const nowSeconds = () => Math.floor(Date.now() / 1000);

function answer(status, body) {
    return new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
    });
}

const refuse = (status, code, message = code) => answer(status, { code, message, details: null, hint: null });

function createServer() {
    const accounts = new Map();
    const sessions = new Map();

    const server = {
        isOnline: true,
        /** The server does what it was asked, but the connection breaks before the answer. */
        losesAnswer: false,
        /** Every request: { method, path, body, email }. */
        requests: [],
        /** Called before a request is handled; may change something or give its own answer. */
        intercept: async () => undefined,
        accounts,
        sessions,
        code: CODE,
        /** What is stored for the account. */
        records: (email) => [...(accounts.get(email)?.records.values() ?? [])],
        /** Puts a record straight to the account, as if a newer version of the app had sent it. */
        put(email, record) {
            const { records, ...account } = accounts.get(email);
            const version = account.version + 1;
            accounts.get(email).version = version;
            records.set(`${record.entity}:${record.uid}`, { deleted: false, encrypted: false, format: 1, ...record, version });
        },
        fetch,
    };

    const userOf = ({ id, email }) => ({
        id,
        email,
        aud: 'authenticated',
        role: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        identities: [],
        created_at: '2027-01-01T00:00:00Z',
    });

    function openSession(account, method, sessionId = crypto.randomUUID()) {
        const amr = sessions.get(sessionId)?.amr ?? [{ method, timestamp: nowSeconds() }];
        const refreshToken = crypto.randomUUID();
        sessions.set(sessionId, { account, refreshToken, amr });
        const exp = nowSeconds() + 3600;
        const claims = { sub: account.id, email: account.email, session_id: sessionId, amr, exp, role: 'authenticated' };
        return answer(200, {
            access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.${encode('signature')}`,
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: exp,
            refresh_token: refreshToken,
            user: userOf(account),
        });
    }

    const AUTH = {
        'POST /signup'({ email, password }) {
            const known = accounts.get(email);
            // A stranger must not learn that this address is already used.
            if (known?.isConfirmed) return answer(200, { ...userOf(known), id: crypto.randomUUID() });
            const account = { id: crypto.randomUUID(), email, password, isConfirmed: false, version: 0, records: new Map() };
            accounts.set(email, account);
            return answer(200, userOf(account));
        },
        'POST /resend': () => answer(200, {}),
        'POST /recover': () => answer(200, {}),
        'POST /verify'({ email, token }) {
            const account = accounts.get(email);
            if (!account || token !== CODE) return refuse(403, 'otp_expired');
            account.isConfirmed = true;
            return openSession(account, 'otp');
        },
        'POST /token'(body, { url }) {
            if (url.searchParams.get('grant_type') === 'refresh_token') {
                const found = [...sessions].find(([, session]) => session.refreshToken === body.refresh_token);
                return found ? openSession(found[1].account, null, found[0]) : refuse(400, 'refresh_token_not_found');
            }
            const account = accounts.get(body.email);
            if (!account || account.password !== body.password) return refuse(400, 'invalid_credentials');
            return account.isConfirmed ? openSession(account, 'password') : refuse(400, 'email_not_confirmed');
        },
        'GET /user': (_, { account }) => (account ? answer(200, userOf(account)) : refuse(403, 'session_not_found')),
        'PUT /user'({ password }, { account }) {
            if (!account) return refuse(403, 'session_not_found');
            if (password === account.password) return refuse(422, 'same_password');
            account.password = password;
            return answer(200, userOf(account));
        },
        'POST /logout'(_, { url, account, claims }) {
            const scope = url.searchParams.get('scope');
            for (const [id, session] of sessions) {
                const isThis = id === claims?.session_id;
                if (session.account === account && (scope === 'local' ? isThis : !isThis)) sessions.delete(id);
            }
            return answer(204);
        },
    };

    /** The same rules as in private.sync_push. */
    function push(account, changes) {
        if (!Array.isArray(changes) || changes.length > MAX_CHANGES) return refuse(400, '22023', 'bad_changes');
        const newest = new Map();
        changes.forEach((change, index) => {
            const key = `${change.entity}:${change.uid}`;
            const known = newest.get(key);
            if (!known || change.changed_at > known.changed_at) newest.set(key, { ...change, position: index + 1 });
        });
        for (const { deleted = false, payload } of newest.values()) {
            if (!deleted && payload == null) return refuse(400, '23514', 'check constraint');
        }
        for (const [key, { position, entity, uid, deleted = false, format, encrypted = false, payload, changed_at }] of newest) {
            // The clock of a device may be ahead.
            const changedAt = Math.min(changed_at, Date.now());
            if (changedAt <= (account.records.get(key)?.changed_at ?? -1)) continue;
            const version = account.version + position;
            account.records.set(key, { entity, uid, version, changed_at: changedAt, deleted, format, encrypted, payload: deleted ? null : payload });
        }
        account.version += changes.length;
        return answer(200, account.version);
    }

    function pull(account, { searchParams }) {
        const after = Number(/^gt\.(\d+)$/.exec(searchParams.get('version'))[1]);
        const records = [...account.records.values()]
            .filter(({ version }) => version > after)
            .sort((a, b) => a.version - b.version)
            .slice(0, Number(searchParams.get('limit')));
        return answer(200, records);
    }

    function deleteAccount(account, { amr }) {
        const signedInAt = Math.max(0, ...amr.filter(({ method }) => method === 'password').map(({ timestamp }) => timestamp));
        if (signedInAt < nowSeconds() - PASSWORD_AGE_SECONDS) return refuse(403, '42501', 'password_required');
        accounts.delete(account.email);
        for (const [id, session] of sessions) if (session.account === account) sessions.delete(id);
        return answer(204);
    }

    /** Data requests are checked by the token alone: it works until it expires, even if the account is gone. */
    function handleData(path, { url, body, account, claims }) {
        if (!claims) return refuse(401, '42501', 'permission denied');
        if (claims.exp <= nowSeconds()) return refuse(401, 'PGRST301', 'JWT expired');
        if (path === '/sync_records') return account ? pull(account, url) : answer(200, []);
        if (!account) return refuse(409, '23503', 'foreign key constraint');
        if (path === '/rpc/sync_push') return push(account, body.changes);
        if (path === '/rpc/delete_account') return deleteAccount(account, claims);
        return refuse(404, 'PGRST202', 'no such function');
    }

    async function fetch(input, init) {
        const request = new Request(input, init);
        const url = new URL(request.url);
        const [, area, path] = /^\/(auth|rest)\/v1(\/.*)$/.exec(url.pathname);
        const text = await request.text();
        const body = text ? JSON.parse(text) : undefined;
        const token = request.headers.get('authorization')?.slice('Bearer '.length).split('.')[1];
        const claims = token ? JSON.parse(Buffer.from(token, 'base64url')) : undefined;
        const account = [...accounts.values()].find(({ id }) => id === claims?.sub);
        const details = { method: request.method, path, url, body, claims, account, email: claims?.email };

        if (!server.isOnline) throw new TypeError('Network request failed');
        server.requests.push(details);
        const own = await server.intercept(details);
        if (own) return own;
        const handler = AUTH[`${request.method} ${path}`];
        if (area === 'auth' && !handler) return refuse(404, 'not_found');
        const signedIn = sessions.has(claims?.session_id) ? account : undefined;
        const response = area === 'auth' ? handler(body, { ...details, account: signedIn }) : handleData(path, details);
        if (server.losesAnswer) throw new TypeError('Network request failed');
        return response;
    }

    return server;
}

module.exports = { createServer, refuse };
