// What the «Календар» tab shows on every day of a month.
const assert = require('node:assert/strict');
const { describe, test } = require('node:test');

const { createApp } = require('../helpers/app');
const { at } = require('../helpers/dates');

const JANUARY = { year: 2027, month: 0 };

const app = createApp();
const agenda = app.load('features/calendar/month-agenda.ts');
const tasksRepo = app.load('features/tasks/tasks-repo.ts');

const event = (title, start, end, extra) => ({
    id: title,
    title,
    startMs: at(start),
    endMs: at(end),
    allDay: false,
    ...extra,
});

function describeItem(item) {
    if (item.type === 'event') return `${item.event.title} ${item.time}`;
    if (item.type === 'repeat') return `~${item.task.title} ${item.time}`;
    return `${item.task.completedAt === null ? '' : '✓'}${item.task.title}`;
}

/** { '2027-01-05': ['Doctor 09:00–10:00', 'Buy milk', '✓Done'] }, where ~ marks a future repeat. */
function view(days) {
    return Object.fromEntries([...days].sort().map(([day, { items }]) => [day, items.map(describeItem)]));
}

const showEvents = (...events) => view(agenda.buildMonthAgenda(JANUARY, [], events));

describe('events in the month', () => {
    test('an event within one day', () => {
        assert.deepEqual(showEvents(event('A', '2027-01-05 10:00', '2027-01-05 11:30')), {
            '2027-01-05': ['A 10:00–11:30'],
        });
    });

    test('an event over midnight is on both days', () => {
        assert.deepEqual(showEvents(event('A', '2027-01-05 22:00', '2027-01-06 01:30')), {
            '2027-01-05': ['A з 22:00'],
            '2027-01-06': ['A до 01:30'],
        });
    });

    test('an event that ends exactly at midnight does not touch the next day', () => {
        assert.deepEqual(showEvents(event('A', '2027-01-05 22:00', '2027-01-06')), {
            '2027-01-05': ['A 22:00–00:00'],
        });
    });

    test('the middle day of a long event is a whole day', () => {
        assert.deepEqual(showEvents(event('A', '2027-01-05 22:00', '2027-01-07 09:00')), {
            '2027-01-05': ['A з 22:00'],
            '2027-01-06': ['A весь день'],
            '2027-01-07': ['A до 09:00'],
        });
    });

    test('an all-day event, with the end as iPhone gives it', () => {
        const [startMs, endMs] = [at('2027-01-05'), at('2027-01-06') - 1000];
        assert.deepEqual(showEvents({ id: 'A', title: 'A', startMs, endMs, allDay: true }), {
            '2027-01-05': ['A весь день'],
        });
    });

    test('an event without duration', () => {
        assert.deepEqual(showEvents(event('A', '2027-01-05 09:00', '2027-01-05 09:00')), {
            '2027-01-05': ['A 09:00'],
        });
    });

    test('only the days of this month are filled', () => {
        assert.deepEqual(
            showEvents(
                event('Before', '2026-12-30 12:00', '2027-01-02 08:00'),
                event('After', '2027-01-31 20:00', '2027-02-03 08:00'),
            ),
            {
                '2027-01-01': ['Before весь день'],
                '2027-01-02': ['Before до 08:00'],
                '2027-01-31': ['After з 20:00'],
            },
        );
    });

    test('calendars of a day: each one once, Fill first', () => {
        const sleep = { calendar: 'Сон', color: '#5AC8FA' };
        const days = agenda.buildMonthAgenda(JANUARY, [], [
            event('1', '2027-01-05 09:00', '2027-01-05 10:00', sleep),
            event('2', '2027-01-05 11:00', '2027-01-05 12:00', { calendar: 'Дім', color: '#FF9500' }),
            event('3', '2027-01-05 13:00', '2027-01-05 14:00', sleep),
            event('4', '2027-01-05 15:00', '2027-01-05 16:00', { calendar: 'Fill', own: {} }),
        ]);
        const names = agenda.eventCalendars(days.get('2027-01-05').items).map(({ name, color }) => [name, color]);
        assert.deepEqual(names, [
            ['Fill', undefined],
            ['Дім', '#FF9500'],
            ['Сон', '#5AC8FA'],
        ]);
    });
});

describe('tasks in the month', () => {
    const showMonth = async (month, events = []) => {
        const { first, last } = agenda.monthDays(month);
        return agenda.buildMonthAgenda(month, await tasksRepo.listTasksBetween(first, last), events);
    };

    test('a day lists all-day events, then everything by time, then tasks without time, then done ones', async () => {
        const done = await tasksRepo.addTask({ title: 'Done', dueDate: '2027-01-05' });
        await tasksRepo.completeTask(done.id, new Date(at('2027-01-05 07:00')));
        await tasksRepo.addTask({ title: 'No time', dueDate: '2027-01-05' });
        await tasksRepo.addTask({ title: 'At nine', remindAt: at('2027-01-05 09:00') });

        const day = (
            await showMonth(JANUARY, [
                event('Meeting', '2027-01-05 08:30', '2027-01-05 09:30'),
                event('Holiday', '2027-01-05', '2027-01-06', { allDay: true }),
            ])
        ).get('2027-01-05');

        assert.deepEqual(day.items.map(describeItem), [
            'Holiday весь день',
            'Meeting 08:30–09:30',
            'At nine',
            'No time',
            '✓Done',
        ]);
        assert.deepEqual([day.events, day.openTasks, day.doneTasks], [2, 2, 1]);
        assert.equal(new Set(day.items.map(({ key }) => key)).size, day.items.length, 'keys are unique');
    });

    test('a repeating task is shown on its future days until it is moved on', async () => {
        const task = await tasksRepo.addTask({ title: 'Daily', remindAt: at('2027-02-26 08:00'), repeat: 'daily' });

        const february = view(await showMonth({ year: 2027, month: 1 }));
        assert.deepEqual(february, {
            '2027-02-26': ['Daily'],
            '2027-02-27': ['~Daily 08:00'],
            '2027-02-28': ['~Daily 08:00'],
        });

        // Clocks change in March or April, but the task keeps its time.
        for (const month of [2, 3]) {
            const days = view(await showMonth({ year: 2027, month }));
            assert.equal(Object.keys(days).length, new Date(2027, month + 1, 0).getDate());
            assert.ok(Object.values(days).every((items) => items.includes('~Daily 08:00')));
        }

        await tasksRepo.completeTask(task.id, new Date(at('2027-02-26 09:00')));
        assert.deepEqual(view(await showMonth({ year: 2027, month: 1 })), {
            '2027-02-27': ['Daily'],
            '2027-02-28': ['~Daily 08:00'],
        });
    });
});

test('turning pages over the new year', () => {
    assert.deepEqual(agenda.shiftMonth(JANUARY, -1), { year: 2026, month: 11 });
    assert.deepEqual(agenda.shiftMonth({ year: 2026, month: 11 }, 1), JANUARY);
});
