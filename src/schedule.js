export const PARTICIPANTS = ["James", "Les", "Harlan", "JP", "Isaac"];

// Each rotation starts on its date: order[0] takes the first conducting Saturday on or after it.
export const DEFAULT_ROTATIONS = [
  { start: "2026-10-03", order: ["JP", "Isaac", "James", "Les", "Harlan"] },
];

// Away periods built into the site (editors add more through the Away sheet).
export const DEFAULT_AWAY = [
  {
    id: "default-harlan-2026-12",
    person: "Harlan",
    start: "2026-12-05",
    end: "2026-12-31",
    note: "Away until the new year",
  },
];

export const SKIP_REASONS = {
  kingdom_hall: "Kingdom Hall",
  convention: "Convention",
  assembly: "Assembly",
  co_visit: "CO Visit",
  other: "Other",
};

// Event reasons that use up the turn of whoever was due (instead of pausing the rotation).
export const SKIP_PERSON_REASONS = new Set(["convention", "assembly", "co_visit"]);

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatDateKey(date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function addDays(dateString, days) {
  return formatDateKey(new Date(parseDate(dateString).getTime() + days * DAY_MS));
}

export function isSaturday(date) {
  return date.getUTCDay() === 6;
}

export function isFourthSaturday(date) {
  return isSaturday(date) && Math.floor((date.getUTCDate() - 1) / 7) + 1 === 4;
}

export function assertSaturday(dateString) {
  const date = parseDate(dateString);
  if (!isSaturday(date)) {
    throw new TypeError(`${dateString} is not a Saturday`);
  }
  return date;
}

export function nextSaturdayKey(fromDateString) {
  const cursor = parseDate(fromDateString);
  while (!isSaturday(cursor)) cursor.setUTCDate(cursor.getUTCDate() + 1);
  return formatDateKey(cursor);
}

export function isValidRotationOrder(order) {
  return (
    Array.isArray(order) &&
    order.length === PARTICIPANTS.length &&
    new Set(order).size === order.length &&
    order.every((person) => PARTICIPANTS.includes(person))
  );
}

export function mergeRotations(base = DEFAULT_ROTATIONS, extra = []) {
  const byStart = new Map(base.map((rotation) => [rotation.start, rotation]));
  for (const rotation of extra) {
    if (rotation?.start && isValidRotationOrder(rotation.order)) {
      byStart.set(rotation.start, { start: rotation.start, order: [...rotation.order] });
    }
  }
  return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export function isValidAway(item) {
  return Boolean(
    item &&
      PARTICIPANTS.includes(item.person) &&
      /^\d{4}-\d{2}-\d{2}$/.test(item.start ?? "") &&
      /^\d{4}-\d{2}-\d{2}$/.test(item.end ?? "") &&
      item.start <= item.end,
  );
}

export function mergeAway(base = DEFAULT_AWAY, extra = []) {
  const byId = new Map();
  for (const item of [...base, ...extra]) {
    if (!isValidAway(item)) continue;
    const id = item.id || `${item.person}-${item.start}-${item.end}`;
    byId.set(id, { id, person: item.person, start: item.start, end: item.end, note: item.note ?? "" });
  }
  return [...byId.values()].sort((a, b) => a.start.localeCompare(b.start) || a.person.localeCompare(b.person));
}

export function isAway(person, dateString, away = []) {
  return away.some((item) => item.person === person && item.start <= dateString && dateString <= item.end);
}

export function getActiveAway(fromDateString, away = []) {
  return away.filter((item) => item.end >= fromDateString);
}

export function getRotationFor(dateString, rotations = DEFAULT_ROTATIONS) {
  let active = rotations[0];
  for (const rotation of rotations) {
    if (rotation.start <= dateString) active = rotation;
  }
  return active;
}

function normalizeOverrides(overrides = []) {
  return new Map(overrides.map((override) => [override.date, override]));
}

function isManualSkip(override) {
  return override?.kind === "skip";
}

function isSkipPersonEvent(date, override) {
  return isManualSkip(override) && override.skipPerson === true && !isFourthSaturday(date);
}

function isConductingSaturday(date, override) {
  if (isManualSkip(override)) return false;
  return !isFourthSaturday(date) || override?.kind === "assignment";
}

// An away person loses their turn: the pointer moves on to the next available person.
function pickAvailable(pointer, order, dateKey, away) {
  for (let step = 0; step < order.length; step += 1) {
    if (!isAway(order[(pointer + step) % order.length], dateKey, away)) return pointer + step;
  }
  return pointer;
}

function rotationPointer(anchor, date, overrideMap, order, away) {
  let pointer = 0;
  for (let cursor = new Date(anchor); cursor < date; cursor = new Date(cursor.getTime() + 7 * DAY_MS)) {
    const key = formatDateKey(cursor);
    const override = overrideMap.get(key);
    if (isConductingSaturday(cursor, override) || isSkipPersonEvent(cursor, override)) {
      pointer = pickAvailable(pointer, order, key, away) + 1;
    }
  }
  return pointer;
}

function countConductingSaturdays(startDate, endDate, overrideMap) {
  let count = 0;
  for (
    let cursor = new Date(startDate);
    cursor < endDate;
    cursor = new Date(cursor.getTime() + 7 * DAY_MS)
  ) {
    if (isConductingSaturday(cursor, overrideMap.get(formatDateKey(cursor)))) {
      count += 1;
    }
  }
  return count;
}

export function getScheduleEntry(dateString, overrides = [], rotations = DEFAULT_ROTATIONS, away = []) {
  const date = assertSaturday(dateString);
  const overrideMap = normalizeOverrides(overrides);
  const override = overrideMap.get(dateString);

  const rotation = getRotationFor(dateString, rotations);
  const anchor = parseDate(nextSaturdayKey(rotation.start));
  const size = rotation.order.length;
  const at = (index) => rotation.order[((index % size) + size) % size];
  let calculatedPerson;
  let awaySkipped = [];
  if (date >= anchor) {
    const pointer = rotationPointer(anchor, date, overrideMap, rotation.order, away);
    const chosen = pickAvailable(pointer, rotation.order, dateString, away);
    calculatedPerson = at(chosen);
    for (let index = pointer; index < chosen; index += 1) awaySkipped.push(at(index));
  } else {
    calculatedPerson = at(-countConductingSaturdays(date, anchor, overrideMap));
  }

  if (isManualSkip(override)) {
    const reason = override.reason ?? "other";
    const skippedPerson = isSkipPersonEvent(date, override) && date >= anchor ? calculatedPerson : null;
    return {
      date: dateString,
      kind: "skip",
      reason,
      label: reason === "other" && override.note ? override.note : SKIP_REASONS[reason],
      note: override.note ?? "",
      skipPerson: override.skipPerson === true,
      skippedPerson,
      source: "override",
      updatedAt: override.updatedAt,
    };
  }

  if (override?.kind !== "assignment" && isFourthSaturday(date)) {
    return {
      date: dateString,
      kind: "skip",
      reason: "kingdom_hall",
      label: SKIP_REASONS.kingdom_hall,
      note: "",
      source: "rule",
    };
  }

  return {
    date: dateString,
    kind: "assignment",
    person: override?.kind === "assignment" ? override.person : calculatedPerson,
    calculatedPerson,
    awaySkipped,
    note: override?.note ?? "",
    source: override?.kind === "assignment" ? "override" : "rule",
    updatedAt: override?.updatedAt,
  };
}

export function isSwitched(entry) {
  return entry.kind === "assignment" && entry.source === "override" && entry.person !== entry.calculatedPerson;
}

export function getSaturdaysInMonth(year, monthIndex) {
  const dates = [];
  const cursor = new Date(Date.UTC(year, monthIndex, 1));
  while (cursor.getUTCMonth() === monthIndex) {
    if (isSaturday(cursor)) dates.push(formatDateKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function getUpcomingAssignments(
  fromDateString,
  overrides = [],
  rotations = DEFAULT_ROTATIONS,
  { person = null, limit = 6, maxWeeks = 104, away = [] } = {},
) {
  const results = [];
  let dateKey = nextSaturdayKey(fromDateString);
  for (let week = 0; week < maxWeeks && results.length < limit; week += 1) {
    const entry = getScheduleEntry(dateKey, overrides, rotations, away);
    if (entry.kind === "assignment" && (!person || entry.person === person)) {
      results.push(entry);
    }
    dateKey = addDays(dateKey, 7);
  }
  return results;
}

export function getNextAssignment(fromDateString, overrides = [], rotations = DEFAULT_ROTATIONS, away = []) {
  const [next] = getUpcomingAssignments(fromDateString, overrides, rotations, {
    away,
    limit: 1,
    maxWeeks: 60,
  });
  if (!next) throw new Error("Unable to find an upcoming conducting assignment");
  return next;
}

export function buildSchedule(startDateString, endDateString, overrides = [], rotations = DEFAULT_ROTATIONS, away = []) {
  const entries = [];
  for (
    let dateKey = nextSaturdayKey(startDateString);
    dateKey <= endDateString;
    dateKey = addDays(dateKey, 7)
  ) {
    entries.push(getScheduleEntry(dateKey, overrides, rotations, away));
  }
  return entries;
}

// A switch moves each person onto the other's date, so neither may be away on the date they'd take.
export function swapConflict(a, b, away = []) {
  if (isAway(b.person, a.date, away)) return `${b.person} is away on ${a.date}`;
  if (isAway(a.person, b.date, away)) return `${a.person} is away on ${b.date}`;
  return "";
}

export function buildSwap(dateA, dateB, overrides = [], rotations = DEFAULT_ROTATIONS, formatLabel = (d) => d, away = []) {
  const a = getScheduleEntry(dateA, overrides, rotations, away);
  const b = getScheduleEntry(dateB, overrides, rotations, away);
  if (a.kind !== "assignment" || b.kind !== "assignment") {
    throw new Error("Both dates must be conducting assignments");
  }
  if (a.person === b.person) {
    throw new Error("Both dates already belong to the same person");
  }
  if (isAway(b.person, dateA, away)) throw new Error(`${b.person} is away on ${formatLabel(dateA)}`);
  if (isAway(a.person, dateB, away)) throw new Error(`${a.person} is away on ${formatLabel(dateB)}`);
  const note = `Switch: ${a.person} ↔ ${b.person}`;
  return {
    items: [
      { date: dateA, kind: "assignment", person: b.person, reason: null, note },
      { date: dateB, kind: "assignment", person: a.person, reason: null, note },
    ],
    description: `${a.person} switched with ${b.person}: ${formatLabel(dateA)} ↔ ${formatLabel(dateB)}.`,
  };
}

export function dedupeChanges(changes = []) {
  return changes.filter(
    (change, index) =>
      index === 0 ||
      change.description !== changes[index - 1].description ||
      change.date !== changes[index - 1].date,
  );
}

function icsEscape(value) {
  return String(value).replace(/[\\;,]/g, (match) => `\\${match}`).replace(/\n/g, "\\n");
}

export function buildIcs(entries, { person, generatedAt = new Date(), title = "Conducting — FSG #1 & #2" } = {}) {
  const stamp = generatedAt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FSG Conducting Schedule//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape(`${title}${person ? ` (${person})` : ""}`)}`,
  ];
  for (const entry of entries) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${entry.date}-${entry.person.toLowerCase()}@fsg-conducting-schedule`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${entry.date.replaceAll("-", "")}`,
      `DTEND;VALUE=DATE:${addDays(entry.date, 1).replaceAll("-", "")}`,
      `SUMMARY:${icsEscape(`${title}: ${entry.person}`)}`,
      ...(entry.note ? [`DESCRIPTION:${icsEscape(entry.note)}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export function describeScheduleChange(before, after, dateLabel, isReset = false) {
  if (isReset) {
    const restored =
      after.kind === "assignment" ? after.person : `No conducting — ${after.label}`;
    return `Restored ${dateLabel} to the default: ${restored}.`;
  }

  if (before.kind === "assignment" && after.kind === "assignment") {
    if (before.person === after.person) {
      return `Updated ${before.person}'s schedule details for ${dateLabel}.`;
    }
    return `${before.person} switched with ${after.person} on ${dateLabel}.`;
  }

  if (before.kind === "assignment" && after.kind === "skip") {
    if (after.skippedPerson) {
      return `${after.label} on ${dateLabel}: ${after.skippedPerson}'s turn is skipped and the rotation moves up.`;
    }
    return `${before.person}'s conducting day changed to ${after.label} on ${dateLabel}.`;
  }

  if (before.kind === "skip" && after.kind === "assignment") {
    return `${before.label} changed to ${after.person} conducting on ${dateLabel}.`;
  }

  if (before.label === after.label) {
    return `Updated the ${before.label} details for ${dateLabel}.`;
  }
  return `No-conducting reason changed from ${before.label} to ${after.label} on ${dateLabel}.`;
}
