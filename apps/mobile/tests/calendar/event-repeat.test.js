// On which days a repeating event happens.
const assert = require('node:assert/strict');
const { describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { at, dayOf } = require('../helpers/dates');

const repeat = createApp().load('features/calendar/event-repeat.ts');

const HOUR = 60 * 60 * 1000;

function seriesOf(start, every, { until = null, hours = 1, skipped = [] } = {}) {
    const startMs = at(start);
    return { startMs, endMs: startMs + hours * HOUR, allDay: false, repeat: { every, until }, skipped };
}

/** Starts of the occurrences from one moment to another. */
function startsOf(series, fromMs, toMs) {
    const starts = [];
    for (const { startMs } of repeat.occurrences(series, fromMs)) {
        if (startMs >= toMs) break;
        starts.push(startMs);
    }
    return starts;
}

const daysOf = (series, from, to) => startsOf(series, at(from), at(to)).map(dayOf);

describe('days of a repeating event', () => {
    test('weekly', () => {
        assert.deepEqual(daysOf(seriesOf('2027-01-05 09:00', 'weekly'), '2027-01-01', '2027-02-01'), [
            '2027-01-05',
            '2027-01-12',
            '2027-01-19',
            '2027-01-26',
        ]);
    });

    test('on weekdays skips the weekend', () => {
        assert.deepEqual(daysOf(seriesOf('2027-01-07 09:00', 'weekdays'), '2027-01-01', '2027-01-13'), [
            '2027-01-07',
            '2027-01-08',
            '2027-01-11',
            '2027-01-12',
        ]);
    });

    test('monthly on the 31st happens only in months that have it', () => {
        assert.deepEqual(daysOf(seriesOf('2027-01-31 09:00', 'monthly'), '2027-01-01', '2027-06-01'), [
            '2027-01-31',
            '2027-03-31',
            '2027-05-31',
        ]);
    });

    test('yearly on February 29 happens only in leap years', () => {
        assert.deepEqual(daysOf(seriesOf('2024-02-29 09:00', 'yearly'), '2024-01-01', '2033-01-01'), [
            '2024-02-29',
            '2028-02-29',
            '2032-02-29',
        ]);
    });

    test('the last day is included', () => {
        const series = seriesOf('2027-01-05 23:30', 'daily', { until: '2027-01-07' });
        assert.deepEqual(daysOf(series, '2027-01-01', '2027-02-01'), ['2027-01-05', '2027-01-06', '2027-01-07']);
    });

    test('removed occurrences do not come back', () => {
        const series = seriesOf('2027-01-05 09:00', 'daily', { until: '2027-01-08', skipped: [0, 2] });
        assert.deepEqual(daysOf(series, '2027-01-01', '2027-02-01'), ['2027-01-06', '2027-01-08']);
    });

    test('an occurrence that began earlier and still goes on is found', () => {
        const series = seriesOf('2027-01-05 20:00', 'weekly', { hours: 10 });
        assert.deepEqual(daysOf(series, '2027-01-13', '2027-01-14'), ['2027-01-12']);
    });

    test('the clock time stays the same all year round', () => {
        const starts = startsOf(seriesOf('2027-01-05 09:30', 'daily'), at('2027-01-01'), at('2028-01-01'));
        assert.equal(starts.length, 361);
        assert.ok(starts.every((ms) => new Date(ms).getHours() === 9 && new Date(ms).getMinutes() === 30));
    });
});

describe('the same days as a plain day-by-day check', () => {
    // A slow but obvious description of every rule. Occurrences must match it for hundreds of different series.
    const daysBetween = (a, b) => Math.round((new Date(b).setHours(0, 0, 0, 0) - new Date(a).setHours(0, 0, 0, 0)) / (24 * HOUR));
    const RULES = {
        daily: () => true,
        weekdays: (day) => day.getDay() !== 0 && day.getDay() !== 6,
        weekly: (day, first) => daysBetween(first, day) % 7 === 0,
        biweekly: (day, first) => daysBetween(first, day) % 14 === 0,
        monthly: (day, first) => day.getDate() === first.getDate(),
        yearly: (day, first) => day.getDate() === first.getDate() && day.getMonth() === first.getMonth(),
    };

    // The same "random" numbers on every run, so a failure can be repeated.
    let seed = 7;
    const random = (max) => {
        seed = (seed * 16807) % 2147483647;
        return seed % max;
    };

    for (const [every, matches] of Object.entries(RULES)) {
        test(every, () => {
            for (let i = 0; i < 60; i += 1) {
                const first = new Date(2024, random(12), 1 + random(31), [0, 1, 2, 3, 9, 23][random(6)], 30 * random(2));
                // «По буднях» always starts on a weekday: alignToRepeat takes care of it.
                while (every === 'weekdays' && !matches(first)) first.setDate(first.getDate() + 1);
                const until = random(2) === 0 ? null : dayOf(new Date(2025 + random(3), random(12), 1 + random(28)).getTime());
                const from = new Date(2024 + random(5), random(12), 1 + random(28)).getTime();
                const to = from + (20 + random(400)) * 24 * HOUR;

                const expected = [];
                for (const day = new Date(first); day.getTime() < to; ) {
                    const isInside = day.getTime() >= from && (until === null || dayOf(day.getTime()) <= until);
                    if (isInside && matches(day, first)) expected.push(day.getTime());
                    // The time is set again every day: it could shift on the day when clocks change.
                    day.setDate(day.getDate() + 1);
                    day.setHours(first.getHours(), first.getMinutes());
                }

                const startMs = first.getTime();
                const series = { startMs, endMs: startMs, allDay: false, repeat: { every, until }, skipped: [] };
                assert.deepEqual(startsOf(series, from, to), expected, `from ${first}, until ${until}`);
            }
        });
    }
});

test('an event on weekdays that starts on a weekend moves to Monday and keeps its length', () => {
    const moved = repeat.alignToRepeat(seriesOf('2027-01-09 10:00', 'weekdays', { hours: 2 }));
    assert.deepEqual([moved.startMs, moved.endMs], [at('2027-01-11 10:00'), at('2027-01-11 12:00')]);
});
