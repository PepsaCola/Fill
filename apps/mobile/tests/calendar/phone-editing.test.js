// Changing events of the iPhone calendar. A mistake here spoils the calendar that the person already has.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { at, dayOf } = require('../helpers/dates');

let app;
let store;
let phoneEvents;

const iso = (text) => new Date(at(text)).toISOString();

/** An event as the iPhone keeps it. */
const event = (extra) => ({
    id: 'doctor',
    calendarId: 'home',
    title: 'Doctor',
    startDate: iso('2027-01-05 09:00'),
    endDate: iso('2027-01-05 10:00'),
    allDay: false,
    location: 'Main street',
    notes: 'Door code 1',
    alarms: [{ relativeOffset: -30, method: 'alert' }],
    availability: 'busy',
    timeZone: 'Europe/Kyiv',
    ...extra,
});

beforeEach(async () => {
    app = createApp();
    app.phone.isGranted = true;
    app.phone.calendars = [
        { id: 'home', title: 'Home', allowsModifications: true, allowedAvailabilities: ['busy', 'free'] },
        { id: 'work', title: 'Work', allowsModifications: true, allowedAvailabilities: [] },
        { id: 'holidays', title: 'Holidays', allowsModifications: false },
    ];
    app.phone.events = [event()];
    store = app.load('features/calendar/event-store.ts');
    phoneEvents = app.load('features/calendar/phone-events.ts');
});

const list = () => phoneEvents.listPhoneEvents(at('2027-01-01'), at('2027-02-01'));
const days = async () => (await list()).map(({ startMs, title }) => `${dayOf(startMs).slice(5)} ${title}`);
const ownDays = async () =>
    (await app.load('features/calendar/events-repo.ts').listEventsBetween(at('2027-01-01'), at('2027-02-01'))).map(
        ({ startMs, title }) => `${dayOf(startMs).slice(5)} ${title}`,
    );

/** The event of that day, ready to be changed. */
async function open(day = '2027-01-05') {
    const found = (await list()).find(({ startMs }) => dayOf(startMs) === day);
    assert.ok(found.phone, 'the event can be changed');
    return { phone: found.phone };
}

async function change(source, changes, { calendar = source.phone.calendarId, scope = 'this' } = {}) {
    await store.changeEvent(source, { ...source.phone.draft, ...changes }, calendar, scope);
}

describe('a single event', () => {
    test('saving without changes leaves it exactly as it was', async () => {
        const before = structuredClone(app.phone.events);
        await change(await open(), {});
        assert.deepEqual(JSON.parse(JSON.stringify(app.phone.events)), JSON.parse(JSON.stringify(before)));
    });

    test('a new time and name; reminders of all kinds stay', async () => {
        const alarms = [
            { relativeOffset: -30 },
            { absoluteDate: iso('2027-01-04 12:00') },
            { structuredLocation: { title: 'Home', proximity: 'leave', radius: 50, coord: { latitude: 50.4, longitude: 30.5 } } },
        ];
        app.phone.events = [event({ alarms })];
        await change(await open(), { title: 'Dentist', startMs: at('2027-01-06 12:00'), endMs: at('2027-01-06 13:00') });
        const [saved] = app.phone.events;
        assert.deepEqual(
            [saved.title, saved.startDate, saved.endDate, saved.location, saved.notes, saved.availability],
            ['Dentist', iso('2027-01-06 12:00'), iso('2027-01-06 13:00'), 'Main street', 'Door code 1', 'busy'],
        );
        assert.deepEqual(saved.alarms.slice(0, 2), alarms.slice(0, 2));
        // The phone gives the place under one name and takes it under another.
        assert.deepEqual(saved.alarms[2].structuredLocation.coords, { latitude: 50.4, longitude: 30.5 });
    });

    test('an all-day event keeps its last day', async () => {
        app.phone.events = [event({ allDay: true, startDate: iso('2027-01-05'), endDate: iso('2027-01-08') })];
        const source = await open();
        assert.equal(dayOf(source.phone.draft.endMs), '2027-01-07');
        await change(source, { title: 'Trip' });
        assert.equal(dayOf((await open()).phone.draft.endMs), '2027-01-07');
    });

    test('events of other people, holidays and subscriptions cannot be opened', async () => {
        app.phone.events = [
            event(),
            event({ id: 'holiday', calendarId: 'holidays' }),
            event({ id: 'invitation', organizer: { isCurrentUser: false } }),
            event({ id: 'mine', organizer: { isCurrentUser: true } }),
        ];
        assert.deepEqual((await list()).map(({ id, phone }) => [id, phone !== undefined]), [
            ['doctor', true],
            ['holiday', false],
            ['invitation', false],
            ['mine', true],
        ]);
    });

    test('if it has disappeared from the phone, the user is told', async () => {
        const source = await open();
        app.phone.events = [];
        await assert.rejects(change(source, { title: 'New' }));
        await assert.rejects(store.removeEvent(source, 'this'));
    });
});

describe('a repeating event', () => {
    const WEEKLY = { every: 'weekly', until: null };
    beforeEach(() => {
        app.phone.events = [event({ title: 'Yoga', recurrenceRule: { frequency: 'weekly', interval: 1 } })];
    });

    test('changing only one time', async () => {
        await change(await open('2027-01-12'), { title: 'Moved', startMs: at('2027-01-13 09:00'), endMs: at('2027-01-13 10:00') });
        assert.deepEqual(await days(), ['01-05 Yoga', '01-13 Moved', '01-19 Yoga', '01-26 Yoga']);
    });

    test('changing this and all later ones', async () => {
        const source = await open('2027-01-19');
        await change(
            source,
            { title: 'Evening', startMs: at('2027-01-20 18:00'), endMs: at('2027-01-20 19:00') },
            { scope: 'future' },
        );
        assert.deepEqual(await days(), ['01-05 Yoga', '01-12 Yoga', '01-20 Evening', '01-27 Evening']);
    });

    test('deleting only one time, then all later ones', async () => {
        await store.removeEvent(await open('2027-01-12'), 'this');
        assert.deepEqual(await days(), ['01-05 Yoga', '01-19 Yoga', '01-26 Yoga']);
        await store.removeEvent(await open('2027-01-19'), 'future');
        assert.deepEqual(await days(), ['01-05 Yoga']);
    });

    test('turning repeating on and off', async () => {
        app.phone.events = [event()];
        await change(await open(), { repeat: { every: 'weekdays', until: '2027-01-11' } }, { scope: 'future' });
        const doctor = (day) => `${day} Doctor`;
        assert.deepEqual(await days(), ['01-05', '01-06', '01-07', '01-08', '01-11'].map(doctor));
        await change(await open('2027-01-07'), { repeat: null }, { scope: 'future' });
        assert.deepEqual(await days(), ['01-05', '01-06', '01-07'].map(doctor));
    });

    test('a rule that Fill does not have is not replaced with a simpler one', async () => {
        // The first Tuesday of every month.
        const rule = { frequency: 'monthly', interval: 1, daysOfTheWeek: [{ dayOfTheWeek: 3, weekNumber: 1 }] };
        app.phone.events = [event({ recurrenceRule: rule })];
        const source = await open();
        assert.equal(source.phone.draft.repeat, 'custom');
        await change(source, { title: 'New name' }, { scope: 'future' });
        assert.deepEqual(app.phone.events[0].recurrenceRule, rule);
        await assert.rejects(change(await open(), {}, { calendar: null, scope: 'future' }), /складного повтору/);
        assert.equal(app.phone.events.length, 1);

        app.phone.events = [event({ recurrenceRule: { frequency: 'daily', interval: 1, occurrence: 5 } })];
        assert.equal((await open()).phone.draft.repeat, 'custom', 'five times and no more');
    });

    test('the whole series moves to Fill and back', async () => {
        await change(await open(), {}, { calendar: null, scope: 'future' });
        assert.deepEqual(app.phone.events, []);
        assert.deepEqual(await ownDays(), ['01-05 Yoga', '01-12 Yoga', '01-19 Yoga', '01-26 Yoga']);

        const repo = app.load('features/calendar/events-repo.ts');
        const find = async (day) => (await repo.listEventsBetween(at(day), at(`${day} 23:59`)))[0];
        await store.removeEvent({ event: await find('2027-01-19') }, 'this');
        const own = await find('2027-01-05');
        assert.deepEqual(own.repeat, WEEKLY);
        await store.changeEvent({ event: own }, own, 'work', 'future');
        assert.deepEqual(await ownDays(), []);
        assert.deepEqual(await days(), ['01-05 Yoga', '01-12 Yoga', '01-26 Yoga'], 'the removed time stays removed');
    });
});

describe('moving to another calendar', () => {
    test('to Fill: with the place, the note and the reminder', async () => {
        await change(await open(), {}, { calendar: null });
        assert.deepEqual(app.phone.events, []);
        assert.deepEqual(app.rows('SELECT title, start_at, location, notes, remind_minutes FROM events'), [
            { title: 'Doctor', start_at: at('2027-01-05 09:00'), location: 'Main street', notes: 'Door code 1', remind_minutes: 30 },
        ]);
    });

    test('to another calendar of the phone', async () => {
        await change(await open(), {}, { calendar: 'work' });
        assert.equal(app.phone.events.length, 1);
        const [{ calendarId, alarms, availability }] = app.phone.events;
        assert.deepEqual([calendarId, alarms], ['work', event().alarms]);
        // This calendar does not support it.
        assert.equal(availability, 'notSupported');
    });

    test('if the old one cannot be deleted, there is no second copy', async () => {
        app.phone.cannotDelete = true;
        await assert.rejects(change(await open(), {}, { calendar: null }));
        assert.deepEqual([app.phone.events.length, await ownDays()], [1, []]);
    });

    test('an event with guests is not moved: they would get a cancellation', async () => {
        app.phone.events = [event({ organizer: { isCurrentUser: true } })];
        await assert.rejects(change(await open(), {}, { calendar: null }), /є запрошені/);
        assert.equal(app.phone.events.length, 1);
    });
});

describe('cards in the chat', () => {
    const propose = async (day) => {
        const { getCalendarSnapshot } = app.load('features/calendar/calendar-context.ts');
        const { events } = await getCalendarSnapshot(new Date(at('2027-01-05 08:00')));
        return [...events.values()].find(({ startMs }) => dayOf(startMs) === day);
    };
    const apply = (proposal) => app.load('features/calendar/calendar-actions.ts').applyEventProposal(proposal);

    test('change and delete only the time that was named, and only with access', async () => {
        const access = app.load('features/settings/access-storage.ts');
        const proposals = app.load('features/calendar/event-proposal.ts');
        app.phone.events = [event({ title: 'Walk', recurrenceRule: { frequency: 'daily', interval: 1, endDate: iso('2027-01-08 23:00') } })];
        await access.updateAccess({ calendar: true });
        const move = proposals.parseEventUpdate({ start: '2027-01-06T15:00' }, await propose('2027-01-06'));
        const remove = proposals.eventDeleteProposal(await propose('2027-01-07'));

        await access.updateAccess({ calendar: false });
        await assert.rejects(apply(remove), /Немає доступу/);
        await access.updateAccess({ calendar: true });
        await apply(move);
        await apply(remove);
        assert.deepEqual(await days(), ['01-05 Walk', '01-06 Walk', '01-08 Walk']);
        const moved = (await open('2027-01-06')).phone;
        assert.equal(moved.draft.startMs, at('2027-01-06 15:00'));
        assert.equal(moved.draft.remindMinutes, 30);
    });
});
