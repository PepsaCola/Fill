// Events of the Fill calendar in the database: what is left after changing or deleting a part of a series.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { at, dayOf } = require('../helpers/dates');

let app;
let events;

beforeEach(() => {
    app = createApp();
    events = app.load('features/calendar/events-repo.ts');
});

const draft = (start, extra) => ({
    title: 'Yoga',
    startMs: at(start),
    endMs: at(start) + 60 * 60 * 1000,
    allDay: false,
    remindMinutes: null,
    repeat: null,
    ...extra,
});
const weekly = { every: 'weekly', until: null };

const list = (from, to) => events.listEventsBetween(at(from), at(to));
const january = async () => (await list('2027-01-01', '2027-02-01')).map(({ title, startMs }) => `${dayOf(startMs)} ${title}`);
const eventOn = async (day) => (await list(day, `${day} 23:59`))[0];

describe('one event', () => {
    test('is stored and read back as it was', async () => {
        const original = draft('2027-01-05 09:00', { location: 'Home', notes: 'Mat', remindMinutes: 15 });
        const id = await events.addEvent(original);
        assert.deepEqual(await list('2027-01-05', '2027-01-06'), [{ ...original, id, step: 0 }]);
    });

    test('an all-day event is stored as days, so it does not move in another time zone', async () => {
        await events.addEvent(draft('2027-01-05', { endMs: at('2027-01-06'), allDay: true }));
        assert.deepEqual(app.rows('SELECT start_at, end_at, start_day, end_day FROM events'), [
            { start_at: null, end_at: null, start_day: '2027-01-05', end_day: '2027-01-06' },
        ]);
        assert.equal((await list('2027-01-06', '2027-01-07')).length, 1, 'the last day belongs to the event');
        assert.equal((await list('2027-01-07', '2027-01-08')).length, 0);
    });

    test('changing an event that is already deleted reports it', async () => {
        await events.addEvent(draft('2027-01-05 09:00'));
        const event = await eventOn('2027-01-05');
        assert.equal(await events.deleteEvent(event, 'this'), true);
        assert.equal(await events.updateEvent(event, event, 'this'), false);
        assert.equal(await events.deleteEvent(event, 'this'), false);
    });
});

describe('a series', () => {
    beforeEach(async () => {
        await events.addEvent(draft('2027-01-05 09:00', { repeat: weekly }));
    });

    test('changing only this event leaves the others', async () => {
        const event = await eventOn('2027-01-12');
        await events.updateEvent(event, { ...event, title: 'Gym' }, 'this');
        assert.deepEqual(await january(), ['2027-01-05 Yoga', '2027-01-12 Gym', '2027-01-19 Yoga', '2027-01-26 Yoga']);
    });

    test('changing this and the next ones leaves the past', async () => {
        const event = await eventOn('2027-01-19');
        const change = { ...event, title: 'Gym', startMs: at('2027-01-20 18:00'), endMs: at('2027-01-20 19:00') };
        await events.updateEvent(event, change, 'future');
        assert.deepEqual(await january(), ['2027-01-05 Yoga', '2027-01-12 Yoga', '2027-01-20 Gym', '2027-01-27 Gym']);
    });

    test('a removed week stays removed after the series moves to another day', async () => {
        await events.deleteEvent(await eventOn('2027-01-19'), 'this');
        const event = await eventOn('2027-01-12');
        const change = { ...event, startMs: at('2027-01-13 09:00'), endMs: at('2027-01-13 10:00') };
        await events.updateEvent(event, change, 'future');
        assert.deepEqual(await january(), ['2027-01-05 Yoga', '2027-01-13 Yoga', '2027-01-27 Yoga']);
    });

    test('turning the repeat off keeps the past and this one', async () => {
        const event = await eventOn('2027-01-12');
        await events.updateEvent(event, { ...event, repeat: null }, 'future');
        assert.deepEqual(await january(), ['2027-01-05 Yoga', '2027-01-12 Yoga']);
    });

    test('deleting only this event', async () => {
        await events.deleteEvent(await eventOn('2027-01-12'), 'this');
        assert.deepEqual(await january(), ['2027-01-05 Yoga', '2027-01-19 Yoga', '2027-01-26 Yoga']);
    });

    test('deleting this and the next ones', async () => {
        await events.deleteEvent(await eventOn('2027-01-19'), 'future');
        assert.deepEqual(await january(), ['2027-01-05 Yoga', '2027-01-12 Yoga']);
    });

    test('deleting from the first one removes everything', async () => {
        await events.deleteEvent(await eventOn('2027-01-05'), 'future');
        assert.deepEqual(app.rows('SELECT id FROM events'), []);
    });

    test('nothing is left in the database after the last event is deleted', async () => {
        await events.deleteEvent(await eventOn('2027-01-12'), 'future');
        await events.deleteEvent(await eventOn('2027-01-05'), 'this');
        assert.deepEqual(app.rows('SELECT id FROM events'), []);
    });
});

describe('reminders', () => {
    test('a series gives only its nearest events, an event without a reminder gives none', async () => {
        await events.addEvent(draft('2027-01-05 09:00', { repeat: { every: 'daily', until: null }, remindMinutes: 15 }));
        await events.addEvent(draft('2027-01-06 12:00', { title: 'Silent' }));
        // 08:50 on the 5th: the reminder for this day was at 08:45 and is already in the past.
        const next = await events.listEventsToRemind(at('2027-01-05 08:50'), 3);
        assert.deepEqual(
            next.map((event) => events.eventReminderAt(event)),
            [at('2027-01-06 08:45'), at('2027-01-07 08:45'), at('2027-01-08 08:45')],
        );
    });
});
