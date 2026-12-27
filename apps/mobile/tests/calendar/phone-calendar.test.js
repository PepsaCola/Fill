// Who sees the phone calendar: the tab, the AI, or nobody. Mistakes here would send private events to the AI.
const assert = require('node:assert/strict');
const { beforeEach, describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { at } = require('../helpers/dates');

const NOW = new Date(at('2027-01-05 08:00'));

let app;
let access;
let phoneEvents;
let hiddenCalendars;
let context;

beforeEach(() => {
    app = createApp();
    access = app.load('features/settings/access-storage.ts');
    phoneEvents = app.load('features/calendar/phone-events.ts');
    hiddenCalendars = app.load('features/calendar/hidden-calendars.ts');
    context = app.load('features/calendar/calendar-context.ts');

    app.phone.isGranted = true;
    app.phone.calendars = [
        { id: 'home', title: 'Home', allowsModifications: true },
        { id: 'sleep', title: 'Sleep', allowsModifications: true },
        { id: 'holidays', title: 'Holidays', allowsModifications: false },
    ];
    app.phone.events = app.phone.calendars.map(({ id, title }) => ({
        id: `event-${id}`,
        calendarId: id,
        title: `${title} event`,
        startDate: new Date(at('2027-01-05 09:00')).toISOString(),
        endDate: new Date(at('2027-01-05 10:00')).toISOString(),
        allDay: false,
    }));
});

/** Titles of the events that go to the AI; null means that it gets nothing about the calendar. */
async function sentToAi() {
    const snapshot = await context.getCalendarSnapshot(NOW);
    if (snapshot === null) return null;
    const titles = [...snapshot.events.values()].map(({ title }) => title);
    assert.equal(snapshot.text.split('\n').filter(Boolean).length, titles.length, 'the text has the same events');
    return titles;
}

const shownOnTab = async () =>
    (await phoneEvents.listPhoneEvents(at('2027-01-01'), at('2027-02-01'))).map(({ title }) => title);

describe('what goes to the AI', () => {
    test('nothing until the user allows it, even if the system permission is given', async () => {
        assert.equal(await sentToAi(), null);
        assert.deepEqual(app.phone.requests, [], 'events are not even read');
    });

    test('showing the calendar on the tab does not open it to the AI', async () => {
        assert.equal(await phoneEvents.showPhoneEvents(), 'on');
        assert.equal(await sentToAi(), null);
    });

    test('only the coming week when the user allowed it', async () => {
        await access.updateAccess({ calendar: true });
        assert.deepEqual(await sentToAi(), ['Home event', 'Sleep event', 'Holidays event']);
        assert.deepEqual(
            app.phone.requests.map(({ startMs, endMs }) => [startMs, endMs]),
            [[at('2027-01-05'), at('2027-01-13')]],
        );
    });

    test('nothing after the system permission is taken back', async () => {
        await access.updateAccess({ calendar: true });
        app.phone.isGranted = false;
        assert.equal(await sentToAi(), null);
    });

    test('Fill events and phone events are allowed separately', async () => {
        const fillEvents = app.load('features/calendar/events-repo.ts');
        const [startMs, endMs] = [at('2027-01-06 09:00'), at('2027-01-06 10:00')];
        await fillEvents.addEvent({ title: 'Own', startMs, endMs, allDay: false, remindMinutes: null, repeat: null });

        await access.updateAccess({ fillCalendar: true });
        assert.deepEqual(await sentToAi(), ['Own']);
        await access.updateAccess({ fillCalendar: false, calendar: true });
        assert.deepEqual(await sentToAi(), ['Home event', 'Sleep event', 'Holidays event']);
    });

    test('damaged settings mean that nothing is allowed', async () => {
        await app.asyncStorage.setItem('fill.access.v1', '{"calendar":');
        assert.equal(await sentToAi(), null);
    });
});

describe('hidden calendars', () => {
    beforeEach(async () => {
        await access.updateAccess({ calendar: true, calendarOnScreen: true });
    });

    test('are gone from the tab and from the AI, and come back', async () => {
        // Two quick taps at once: both must be saved.
        await Promise.all([
            hiddenCalendars.setCalendarHidden('sleep', true),
            hiddenCalendars.setCalendarHidden('holidays', true),
        ]);
        assert.deepEqual(await shownOnTab(), ['Home event']);
        assert.deepEqual(await sentToAi(), ['Home event']);

        await hiddenCalendars.setCalendarHidden('sleep', false);
        assert.deepEqual(await shownOnTab(), ['Home event', 'Sleep event']);
    });

    test('all hidden means no events, not all of them', async () => {
        for (const { id } of app.phone.calendars) await hiddenCalendars.setCalendarHidden(id, true);
        assert.deepEqual(await shownOnTab(), []);
        assert.deepEqual(await sentToAi(), []);
        assert.deepEqual(app.phone.requests, [], 'an empty list of calendars would return everything');
    });

    test('new events can be added only to visible calendars that allow it', async () => {
        const store = app.load('features/calendar/phone-event-store.ts');
        await hiddenCalendars.setCalendarHidden('sleep', true);
        assert.deepEqual((await store.listWritableCalendars()).map(({ id }) => id), ['home']);
    });

    test('if the list cannot be read, the AI gets nothing', async () => {
        const { getItem } = app.asyncStorage;
        app.asyncStorage.getItem = async (key) => {
            if (key === 'fill.calendar.hidden.v1') throw new Error('storage is broken');
            return getItem(key);
        };
        assert.equal(await sentToAi(), null);
    });
});

describe('the phone calendar on the tab', () => {
    test('is off until it is turned on, and turning it off does not touch the chat', async () => {
        assert.equal(await phoneEvents.getPhoneCalendarState(), 'off');
        await access.updateAccess({ calendar: true, calendarOnScreen: true });
        assert.equal(await phoneEvents.getPhoneCalendarState(), 'on');
        await phoneEvents.hidePhoneEvents();
        const { calendar, calendarOnScreen } = await access.loadAccess();
        assert.deepEqual({ calendar, calendarOnScreen }, { calendar: true, calendarOnScreen: false });
    });

    test('stays off if the user refuses', async () => {
        app.phone.isGranted = false;
        app.phone.answer = false;
        assert.equal(await phoneEvents.showPhoneEvents(), 'off');
        app.phone.canAskAgain = false;
        assert.equal(await phoneEvents.showPhoneEvents(), 'blocked');
        assert.equal((await access.loadAccess()).calendarOnScreen, false);
    });

    test('does not exist in the browser', async () => {
        app.platform.OS = 'web';
        assert.equal(await phoneEvents.getPhoneCalendarState(), 'unsupported');
        assert.equal(await phoneEvents.showPhoneEvents(), 'unsupported');
    });

    test('an all-day event on Android stays on its day', async () => {
        app.platform.OS = 'android';
        // Android keeps all-day events in UTC.
        app.phone.events = [
            {
                id: 'day',
                calendarId: 'home',
                title: 'Birthday',
                startDate: '2027-01-07T00:00:00.000Z',
                endDate: '2027-01-08T00:00:00.000Z',
                allDay: true,
            },
        ];
        const [event] = await phoneEvents.listPhoneEvents(at('2027-01-01'), at('2027-02-01'));
        assert.deepEqual([event.startMs, event.endMs], [at('2027-01-07'), at('2027-01-08')]);
    });
});
