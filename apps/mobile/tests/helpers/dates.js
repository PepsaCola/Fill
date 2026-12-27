const { mock } = require('node:test');

/** Local time in milliseconds: at('2027-01-05 09:30'), or midnight for at('2027-01-05'). */
function at(text) {
    const [day, time = '00:00'] = text.split(' ');
    const ms = new Date(`${day}T${time}`).getTime();
    if (Number.isNaN(ms)) throw new Error(`Wrong date: ${text}`);
    return ms;
}

/** Local day of a moment: '2027-01-05'. */
function dayOf(ms) {
    const date = new Date(ms);
    const two = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Makes the app believe that it is this moment now: setNow('2027-01-15 12:00'). */
function setNow(text) {
    mock.timers.reset();
    mock.timers.enable({ apis: ['Date'], now: at(text) });
}

module.exports = { at, dayOf, setNow };
