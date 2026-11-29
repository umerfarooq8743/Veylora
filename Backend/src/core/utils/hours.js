/**
 * Business-hours evaluation in the business's own timezone.
 * hours: [{ day: 0-6 (Sun-Sat), open: 'HH:MM', close: 'HH:MM', closed: boolean }]
 * A close time at or before the open time means the day runs past midnight
 * (open === close means open all day).
 */
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function localParts(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const weekday = SHORT_DAYS.indexOf(parts.find((part) => part.type === 'weekday').value);
  const minutes = Number(parts.find((part) => part.type === 'hour').value) * 60 + Number(parts.find((part) => part.type === 'minute').value);
  return { weekday, minutes };
}

/**
 * Returns { open, closesAt?, opensAt?, opensDay? } where opensDay is 'today',
 * 'tomorrow' or a weekday name. No hours configured means always open.
 */
function openStatus(hours = [], now = new Date(), timeZone = 'UTC') {
  if (!Array.isArray(hours) || hours.length === 0) return { open: true, alwaysOpen: true };
  const { weekday, minutes } = localParts(now, timeZone);
  const byDay = new Map(hours.map((entry) => [entry.day, entry]));

  // Still inside yesterday's overnight window?
  const yesterday = byDay.get((weekday + 6) % 7);
  if (yesterday && !yesterday.closed) {
    const opens = toMinutes(yesterday.open);
    const closes = toMinutes(yesterday.close);
    if (closes <= opens && minutes < closes) return { open: true, closesAt: yesterday.close };
  }

  const today = byDay.get(weekday);
  if (today && !today.closed) {
    const opens = toMinutes(today.open);
    const closes = toMinutes(today.close);
    const inWindow = closes > opens ? minutes >= opens && minutes < closes : minutes >= opens;
    if (inWindow) return { open: true, closesAt: today.close };
    if (minutes < opens) return { open: false, opensAt: today.open, opensDay: 'today' };
  }

  for (let offset = 1; offset <= 7; offset += 1) {
    const day = (weekday + offset) % 7;
    const entry = byDay.get(day);
    if (entry && !entry.closed) {
      return { open: false, opensAt: entry.open, opensDay: offset === 1 ? 'tomorrow' : LONG_DAYS[day] };
    }
  }
  return { open: false };
}

module.exports = { openStatus, toMinutes };
