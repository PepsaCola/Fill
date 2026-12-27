// The calendar of the phone: what it has and what the user answers to the permission request.
// It behaves like the iPhone: a repeating event is one record, every time it happens is found by its start,
// and a field that was not given when an event is changed is erased.
const DAY_MS = 24 * 60 * 60 * 1000;
/** Events that repeat without an end are followed up to this day. */
const HORIZON = new Date(2031, 0, 1).getTime();

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const daysBetween = (a, b) => Math.round((midnight(b) - midnight(a)) / DAY_MS);

function monday(date) {
    const day = midnight(date);
    day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    return day;
}

function happensOn(rule, start, day) {
    const { frequency, interval = 1, daysOfTheWeek = [] } = rule;
    if (frequency === 'daily') return daysBetween(start, day) % interval === 0;
    if (frequency === 'weekly') {
        const weekdays = daysOfTheWeek.length ? daysOfTheWeek.map(({ dayOfTheWeek }) => dayOfTheWeek - 1) : [start.getDay()];
        return (daysBetween(monday(start), monday(day)) / 7) % interval === 0 && weekdays.includes(day.getDay());
    }
    const isSameMonth = frequency === 'monthly' || day.getMonth() === start.getMonth();
    return isSameMonth && day.getDate() === start.getDate();
}

/** Starts of every time the event happens, in ms. */
function startsOf({ startDate, recurrenceRule: rule, skipped = [] }) {
    const start = new Date(startDate);
    if (!rule) return [start.getTime()];
    const end = Math.min(HORIZON, rule.endDate ? new Date(rule.endDate).getTime() : HORIZON);
    const starts = [];
    for (const day = midnight(start); day.getTime() <= end; day.setDate(day.getDate() + 1)) {
        const time = new Date(day).setHours(start.getHours(), start.getMinutes(), 0, 0);
        if (time > end) break;
        if (happensOn(rule, start, day)) starts.push(time);
    }
    return starts.filter((time) => !skipped.includes(time));
}

function createPhone() {
    const phone = {
        isGranted: false,
        canAskAgain: true,
        /** What the user will answer when asked. */
        answer: true,
        calendars: [],
        /** Events as the phone stores them: a repeating one is a single record with recurrenceRule. */
        events: [],
        /** Every request for events: which calendars and which period. */
        requests: [],
        /** Makes deleting fail. */
        cannotDelete: false,
    };
    const permission = () => ({ granted: phone.isGranted, canAskAgain: phone.canAskAgain });
    let created = 0;

    const shown = ({ skipped, ...event }, start) => {
        const length = new Date(event.endDate) - new Date(event.startDate);
        return copy({ ...event, startDate: new Date(start).toISOString(), endDate: new Date(start + length).toISOString() });
    };

    /** The record and the start of the time that is asked for. */
    function find(id, { instanceStartDate } = {}) {
        if (instanceStartDate !== undefined && typeof instanceStartDate !== 'string') {
            throw new Error('The library does not convert this date itself: it must be a string');
        }
        for (const event of phone.events.filter((item) => item.id === id)) {
            const starts = startsOf(event);
            const start = instanceStartDate === undefined ? starts[0] : new Date(instanceStartDate).getTime();
            if (starts.includes(start)) return { event, start, isFirst: start === starts[0] };
        }
        return null;
    }

    function need(id, options) {
        const found = find(id, options);
        if (!found) throw new Error('Event not found');
        return found;
    }

    /** All fields that an event has after saving: what was not given becomes empty. */
    function fieldsOf(details) {
        for (const { relativeOffset } of details.alarms ?? []) {
            if (relativeOffset !== undefined && !Number.isInteger(relativeOffset)) throw new Error('Minutes must be whole');
        }
        const { title = '', location = '', notes = '', alarms = [], availability = 'notSupported', allDay = false } = details;
        const { startDate, timeZone, url } = details;
        const endDate = new Date(details.endDate);
        // The phone stretches an all-day event to the last moment of its last day.
        if (allDay) endDate.setHours(23, 59, 59, 0);
        return copy({ title, location, notes, alarms, availability, allDay, startDate, endDate, timeZone, url });
    }

    const remove = (event) => phone.events.splice(phone.events.indexOf(event), 1);
    /** The series ends before this moment. */
    const cut = (event, start) => {
        event.recurrenceRule = { ...event.recurrenceRule, endDate: new Date(start - 1000).toISOString() };
    };
    const skip = (event, start) => {
        event.skipped = [...(event.skipped ?? []), start];
    };

    const api = {
        EntityTypes: { EVENT: 'event' },
        Availability: { BUSY: 'busy' },
        Frequency: { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' },
        getCalendarPermissionsAsync: async () => permission(),
        requestCalendarPermissionsAsync: async () => {
            if (phone.canAskAgain) phone.isGranted = phone.answer;
            return permission();
        },
        getCalendarsAsync: async () => phone.calendars,
        getEventsAsync: async (ids, start, end) => {
            phone.requests.push({ ids, startMs: start.getTime(), endMs: end.getTime() });
            return (
                phone.events
                    // Like on iPhone: an empty list of calendars means all of them.
                    .filter((event) => ids.length === 0 || ids.includes(event.calendarId))
                    .flatMap((event) => startsOf(event).map((time) => shown(event, time)))
                    .filter((event) => new Date(event.startDate) < end && new Date(event.endDate) >= start)
                    .sort((a, b) => a.startDate.localeCompare(b.startDate))
            );
        },
        getEventAsync: async (id, options) => {
            const { event, start } = need(id, options);
            return shown(event, start);
        },
        createEventAsync: async (calendarId, details) => {
            if (!phone.calendars.find(({ id }) => id === calendarId)?.allowsModifications) throw new Error('No such calendar');
            created += 1;
            const id = `created-${created}`;
            phone.events.push({ id, calendarId, ...fieldsOf(details), recurrenceRule: copy(details.recurrenceRule) });
            return id;
        },
        updateEventAsync: async (id, details, options = {}) => {
            const { event, start, isFirst } = need(id, options);
            const { timeZone = event.timeZone, ...fields } = fieldsOf(details);
            const rule = copy(details.recurrenceRule) ?? event.recurrenceRule;
            const changed = { ...event, ...fields, timeZone };
            if (details.recurrenceRule && !options.futureEvents) throw new Error('The rule belongs to the whole series');
            if (!event.recurrenceRule || (options.futureEvents && isFirst)) {
                Object.assign(event, changed, { recurrenceRule: rule });
            } else if (options.futureEvents) {
                created += 1;
                phone.events.push({ ...changed, id: `created-${created}`, recurrenceRule: rule });
                cut(event, start);
            } else {
                // This time leaves the series but keeps its number.
                phone.events.push({ ...changed, recurrenceRule: undefined, skipped: undefined, isDetached: true });
                skip(event, start);
            }
            return id;
        },
        deleteEventAsync: async (id, options = {}) => {
            if (phone.cannotDelete) throw new Error('Cannot delete');
            const found = find(id, options);
            // The system says nothing if there is no such event.
            if (!found) return;
            const { event, start, isFirst } = found;
            if (!event.recurrenceRule || (options.futureEvents && isFirst)) remove(event);
            else if (options.futureEvents) cut(event, start);
            else skip(event, start);
        },
    };
    return { phone, api };
}

module.exports = { createPhone };
