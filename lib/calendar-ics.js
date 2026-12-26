// Reading .ics files from other calendars (RFC 5545). -> { events, skipped, simplified }: `events` are ready for
// cleanEvent() in server.js, which has the last word on what is valid. Our events keep local time without a
// zone, so times with a zone are converted to this computer's time here.
"use strict";

const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const DAY_MS = 86400000;
const pad = n => String(n).padStart(2, "0");
const icsUnescape = s => String(s || "").replace(/\\(n|[,;\\])/gi, (_, c) => c.toLowerCase() === "n" ? "\n" : c);
const toUtc = date => Date.parse(date + "T00:00:00Z");
const addDays = (date, n) => new Date(toUtc(date) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
const weekday = date => (new Date(toUtc(date)).getUTCDay() + 6) % 7; // Monday is 0

// What the clocks of `zone` show at `time`, minus UTC, in ms. Throws for a zone this computer does not know.
function zoneOffset(zone, time) {
  const parts = {};
  for (const { type, value } of new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(time))) parts[type] = Number(value);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - time;
}

// -> { date, time, allDay, shift }; shift: how many days the date moved when it was converted.
function parseDateTime(value, params = "") {
  const m = String(value).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || /VALUE=DATE(;|$)/i.test(params)) return { date, allDay: true, shift: 0 };
  const zone = (params.match(/TZID=("[^"]*"|[^;]*)/i) || [])[1]?.replace(/"/g, "");
  let at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (!m[7]) {
    const asWritten = { date, time: `${m[4]}:${m[5]}`, allDay: false, shift: 0 };
    if (!zone) return asWritten;
    // Twice, because the first guess can be on the other side of a clock change.
    try { const wall = at; at = wall - zoneOffset(zone, wall); at = wall - zoneOffset(zone, at); }
    catch { return asWritten; }
  }
  const d = new Date(at);
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { date: local, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, allDay: false, shift: daysBetween(date, local) };
}

function readComponents(text) {
  const found = [];
  let current = null, inAlarm = false;
  for (const line of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    const m = line.match(/^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^";:]*)(?:,(?:"[^"]*"|[^";:]*))*)*):(.*)$/);
    if (!m) continue;
    const key = m[1].toUpperCase(), params = m[2].slice(1), value = m[3];
    if (key === "BEGIN" && value === "VEVENT") { current = { exdates: [] }; continue; }
    if (key === "BEGIN" && value === "VALARM") { inAlarm = true; continue; }
    if (key === "END" && value === "VALARM") { inAlarm = false; continue; }
    if (!current) continue;
    if (inAlarm) {
      const t = key === "TRIGGER" && value.match(/^-P(?:(\d+)W)?(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/);
      if (t) current.reminder = (+(t[1] || 0)) * 10080 + (+(t[2] || 0)) * 1440 + (+(t[3] || 0)) * 60 + (+(t[4] || 0));
      continue;
    }
    if (key === "SUMMARY") current.title = icsUnescape(value);
    else if (key === "DESCRIPTION") current.notes = icsUnescape(value);
    else if (key === "LOCATION") current.location = icsUnescape(value);
    else if (key === "UID") current.uid = value;
    else if (key === "STATUS") current.cancelled = /^CANCELLED$/i.test(value);
    else if (key === "DTSTART") current.start = parseDateTime(value, params);
    else if (key === "DTEND") current.end = parseDateTime(value, params);
    else if (key === "RECURRENCE-ID") current.replaces = parseDateTime(value, params)?.date;
    else if (key === "EXDATE") current.exdates.push(...value.split(",").map(v => parseDateTime(v, params)?.date).filter(Boolean));
    else if (key === "RRULE") current.rule = Object.fromEntries(value.toUpperCase().split(";").map(part => part.split("=")));
    else if (key === "END" && value === "VEVENT") { found.push(current); current = null; }
  }
  return found;
}

// One of our events per weekday of a weekly rule ("every Tuesday and Thursday" becomes two).
function weeklyDates(start, days, interval, count) {
  const monday = addDays(start, -weekday(start));
  const firsts = days.map(day => addDays(monday, day)).map(date => date < start ? addDays(date, 7 * interval) : date).sort();
  if (!count) return { firsts, until: null };
  const occurrences = firsts.flatMap(first => Array.from({ length: Math.min(count, 5000) }, (_, i) => addDays(first, 7 * interval * i))).sort();
  return { firsts, until: occurrences[Math.min(count, 5000) - 1] };
}

function parseIcs(text, { knownUids = new Set() } = {}) {
  const result = { events: [], skipped: 0, simplified: 0 };
  const components = readComponents(text);
  const changed = components.filter(c => c.replaces);
  const seen = new Set(knownUids);

  for (const c of components.filter(c => !c.replaces)) {
    if (!c.start || c.cancelled || (c.uid && seen.has(c.uid))) { result.skipped++; continue; }
    if (c.uid) seen.add(c.uid);
    const input = { uid: c.uid, title: c.title || "(No title)", notes: c.notes || "", location: c.location || "", date: c.start.date, allDay: c.start.allDay, repeat: "none" };
    if (c.reminder !== undefined) input.reminder = c.reminder;
    let length = 0; // days the event goes on after its first
    if (!c.start.allDay) {
      input.start = c.start.time;
      if (c.end && !c.end.allDay) { input.end = c.end.time; length = daysBetween(c.start.date, c.end.date); }
    } else if (c.end && c.end.allDay) length = daysBetween(c.start.date, c.end.date) - 1;

    let dates = [input.date];
    let repeat = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" }[c.rule?.FREQ];
    if (repeat) {
      const interval = Math.max(1, Number(c.rule.INTERVAL) || 1), count = Number(c.rule.COUNT) || 0;
      const byDay = (c.rule.BYDAY || "").split(",").filter(Boolean);
      const days = [...new Set(byDay.map(day => DAYS.indexOf(day)).filter(day => day >= 0).map(day => (day + c.start.shift + 7) % 7))];
      let until = c.rule.UNTIL ? parseDateTime(c.rule.UNTIL)?.date : null;
      if (repeat === "daily" && interval === 1 && days.length) repeat = "weekly"; // "every working day"
      if (repeat === "weekly" && days.length) {
        const plan = weeklyDates(input.date, days, interval, count);
        dates = plan.firsts;
        until ||= plan.until;
      } else {
        // "The second Tuesday of the month" and the like do not exist here: they repeat on the date of the first one.
        if (byDay.length || c.rule.BYSETPOS || /,/.test(c.rule.BYMONTHDAY || "") || /,/.test(c.rule.BYMONTH || "")) result.simplified++;
        if (!until && count) {
          const last = new Date(toUtc(input.date)), steps = (count - 1) * interval;
          if (repeat === "daily") last.setUTCDate(last.getUTCDate() + steps);
          else if (repeat === "weekly") last.setUTCDate(last.getUTCDate() + steps * 7);
          else if (repeat === "monthly") last.setUTCMonth(last.getUTCMonth() + steps);
          else last.setUTCFullYear(last.getUTCFullYear() + steps);
          if (!Number.isNaN(last.getTime())) until = last.toISOString().slice(0, 10);
        }
      }
      Object.assign(input, { repeat, interval, exdates: [...c.exdates, ...changed.filter(other => other.uid === c.uid).map(other => other.replaces)] });
      if (until) input.until = until;
    }
    for (const [index, date] of dates.entries()) {
      if (input.until && date > input.until) continue;
      result.events.push({ ...input, ...(index && c.uid ? { uid: `${c.uid}#${index}` } : {}), date, ...(length > 0 ? { endDate: addDays(date, length) } : {}) });
    }
  }

  // One occurrence that was moved or edited: the series skips that day (above) and this one stands on its own.
  for (const c of changed) {
    if (c.cancelled) continue;
    if (!c.start || (c.uid && knownUids.has(c.uid))) { result.skipped++; continue; }
    const sameDay = !c.end || c.end.date === c.start.date;
    result.events.push({
      uid: c.uid ? `${c.uid}#${c.replaces}` : undefined, title: c.title || "(No title)", notes: c.notes || "", location: c.location || "",
      date: c.start.date, allDay: c.start.allDay, repeat: "none", ...(c.reminder !== undefined ? { reminder: c.reminder } : {}),
      ...(c.start.allDay ? {} : { start: c.start.time, end: c.end && !c.end.allDay ? c.end.time : "" }),
      ...(sameDay ? {} : { endDate: c.start.allDay ? addDays(c.end.date, -1) : c.end.date })
    });
  }
  return result;
}

module.exports = { parseIcs, parseDateTime, addDays };
