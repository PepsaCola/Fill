// Runs all tests: `npm test`, or only some files: `npm test -- repeat`.
//
// Every test runs in several time zones at once, because mistakes with dates often show up in only one of them.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ZONES = ['Europe/Kyiv', 'America/New_York', 'Australia/Sydney'];

const filter = process.argv[2] ?? '';
const files = fs
    .readdirSync(__dirname, { recursive: true })
    .filter((name) => name.endsWith('.test.js') && name.includes(filter))
    .map((name) => path.join(__dirname, name));

function runIn(zone) {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, ['--test', '--test-reporter=spec', ...files], {
            env: { ...process.env, TZ: zone },
        });
        const output = [];
        child.stdout.on('data', (chunk) => output.push(chunk));
        child.stderr.on('data', (chunk) => output.push(chunk));
        child.on('close', (code) => resolve({ zone, code, text: Buffer.concat(output).toString('utf8') }));
    });
}

async function main() {
    if (files.length === 0) {
        console.log(`No test files match "${filter}".`);
        process.exitCode = 1;
        return;
    }
    const results = await Promise.all(ZONES.map(runIn));
    for (const { zone, code, text } of results) {
        const passed = Number(/^\S+ pass (\d+)/m.exec(text)?.[1] ?? 0);
        // A run without a single passed test means that the tests did not start.
        const isOk = code === 0 && passed > 0;
        if (!isOk) {
            process.exitCode = 1;
            console.log(text);
        }
        console.log(`${isOk ? '✔' : '✖'} ${zone}: ${passed} passed${isOk ? '' : ', see the errors above'}`);
    }
}

void main();
