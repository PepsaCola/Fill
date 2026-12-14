// Конфігурація Metro (збирача Expo).
// Стандартні налаштування Expo + виправлення для Claude SDK + підтримка SQLite у браузері.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// ESM-збірка @anthropic-ai/sdk містить циклічні імпорти, які Metro
// обробляє з помилкою «Cannot access ... before initialization».
// Для цього пакета змушуємо Metro брати CommonJS-збірку, де циклів без проблем.
const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
    const resolve = defaultResolveRequest ?? context.resolveRequest;
    if (moduleName === '@anthropic-ai/sdk' || moduleName.startsWith('@anthropic-ai/sdk/')) {
        return resolve({ ...context, isESMImport: false }, moduleName, platform);
    }
    return resolve(context, moduleName, platform);
};

// expo-sqlite у браузері працює через WebAssembly: Metro має віддавати .wasm-файли.
if (!config.resolver.assetExts.includes('wasm')) {
    config.resolver.assetExts.push('wasm');
}

// Для SQLite у браузері потрібен SharedArrayBuffer, а він доступний лише з цими заголовками.
// Це стосується лише сервера розробки; для хостингу веб-версії їх треба буде задати окремо.
const enhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, metroServer) => {
    const enhanced = enhanceMiddleware ? enhanceMiddleware(middleware, metroServer) : middleware;
    return (req, res, next) => {
        res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        return enhanced(req, res, next);
    };
};

module.exports = config;