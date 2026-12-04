import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_AWAY,
  DEFAULT_ROTATIONS,
  buildIcs,
  buildSwap,
  dedupeChanges,
  describeScheduleChange,
  getUpcomingAssignments,
  isSwitched,
  mergeAway,
  mergeRotations,
  swapConflict,
  getNextAssignment,
  getScheduleEntry,
  getSaturdaysInMonth,
  isFourthSaturday,
  parseDate,
} from "../src/schedule.js";

test("anchors October 2026 with JP and skips the fourth Saturday", () => {
  assert.equal(getScheduleEntry("2026-10-03").person, "JP");
  assert.equal(getScheduleEntry("2026-10-10").person, "Isaac");
  assert.equal(getScheduleEntry("2026-10-17").person, "James");
  assert.deepEqual(getScheduleEntry("2026-10-24"), {
    date: "2026-10-24",
    kind: "skip",
    reason: "kingdom_hall",
    label: "Kingdom Hall",
    note: "",
    source: "rule",
  });
  assert.equal(getScheduleEntry("2026-10-31").person, "Les");
  assert.equal(getScheduleEntry("2026-11-07").person, "Harlan");
});

test("keeps the original rotation through December", () => {
  assert.equal(getScheduleEntry("2026-12-05").person, "James");
  assert.equal(getScheduleEntry("2026-12-12").person, "Les");
  assert.equal(getScheduleEntry("2026-12-19").person, "Harlan");
  assert.equal(getScheduleEntry("2026-12-26").kind, "skip");
  assert.equal(getScheduleEntry("2027-01-02").person, "JP");
  assert.equal(getScheduleEntry("2027-01-09").person, "Isaac");
});

test("recognizes fourth Saturdays in four- and five-Saturday months", () => {
  assert.equal(isFourthSaturday(parseDate("2026-10-24")), true);
  assert.equal(isFourthSaturday(parseDate("2026-11-28")), true);
  assert.equal(isFourthSaturday(parseDate("2026-10-31")), false);
});

test("manual event skips pause the rotation", () => {
  const overrides = [
    {
      date: "2026-10-10",
      kind: "skip",
      reason: "assembly",
      note: "Circuit assembly",
    },
  ];

  assert.equal(getScheduleEntry("2026-10-10", overrides).label, "Assembly");
  assert.equal(getScheduleEntry("2026-10-17", overrides).person, "Isaac");
  assert.equal(getScheduleEntry("2026-10-31", overrides).person, "James");
});

test("manual event skips pause the rotation in December", () => {
  const overrides = [
    {
      date: "2026-12-12",
      kind: "skip",
      reason: "assembly",
      note: "Circuit assembly",
    },
  ];

  assert.equal(getScheduleEntry("2026-12-19", overrides).person, "Les");
});

test("assignment overrides do not alter later rotation positions", () => {
  const overrides = [
    {
      date: "2026-10-10",
      kind: "assignment",
      person: "Les",
      note: "Swap",
    },
  ];

  assert.equal(getScheduleEntry("2026-10-10", overrides).person, "Les");
  assert.equal(getScheduleEntry("2026-10-17", overrides).person, "James");
});

test("an assignment on a fourth Saturday consumes a rotation turn", () => {
  const overrides = [
    {
      date: "2026-10-24",
      kind: "assignment",
      person: "James",
      note: "Kingdom Hall schedule changed",
    },
  ];

  const fourthSaturday = getScheduleEntry("2026-10-24", overrides);
  assert.equal(fourthSaturday.kind, "assignment");
  assert.equal(fourthSaturday.person, "James");
  assert.equal(fourthSaturday.calculatedPerson, "Les");
  assert.equal(getScheduleEntry("2026-10-31", overrides).person, "Harlan");
});

test("a fourth Saturday can use another no-conducting reason", () => {
  const overrides = [
    {
      date: "2026-10-24",
      kind: "skip",
      reason: "assembly",
      note: "Circuit assembly",
    },
  ];

  const fourthSaturday = getScheduleEntry("2026-10-24", overrides);
  assert.equal(fourthSaturday.kind, "skip");
  assert.equal(fourthSaturday.label, "Assembly");
  assert.equal(getScheduleEntry("2026-10-31", overrides).person, "Les");
});

test("removing a manual skip restores the default downstream rotation", () => {
  const overrides = [
    { date: "2026-10-10", kind: "skip", reason: "co_visit", note: "" },
  ];

  assert.equal(getScheduleEntry("2026-10-17", overrides).person, "Isaac");
  assert.equal(getScheduleEntry("2026-10-17", []).person, "James");
});

test("finds the next conducting assignment around skipped dates", () => {
  assert.equal(getNextAssignment("2026-10-24").date, "2026-10-31");
  assert.equal(getNextAssignment("2026-10-24").person, "Les");
});

test("lists every Saturday in a month", () => {
  assert.deepEqual(getSaturdaysInMonth(2026, 9), [
    "2026-10-03",
    "2026-10-10",
    "2026-10-17",
    "2026-10-24",
    "2026-10-31",
  ]);
});

test("describes assignment switches and special-event changes", () => {
  assert.equal(
    describeScheduleChange(
      { kind: "assignment", person: "Les" },
      { kind: "assignment", person: "Harlan" },
      "October 31, 2026",
    ),
    "Les switched with Harlan on October 31, 2026.",
  );
  assert.equal(
    describeScheduleChange(
      { kind: "assignment", person: "Isaac" },
      { kind: "skip", label: "Assembly" },
      "October 10, 2026",
    ),
    "Isaac's conducting day changed to Assembly on October 10, 2026.",
  );
});

test("describes restoring a date to its default", () => {
  assert.equal(
    describeScheduleChange(
      { kind: "assignment", person: "Harlan" },
      { kind: "skip", label: "Kingdom Hall" },
      "October 24, 2026",
      true,
    ),
    "Restored October 24, 2026 to the default: No conducting — Kingdom Hall.",
  );
});

test("a sheet rotation takes over from its start date only", () => {
  const rotations = mergeRotations(DEFAULT_ROTATIONS, [
    { start: "2027-01-02", order: ["Isaac", "JP", "James", "Les", "Harlan"] },
    { start: "2027-02-06", order: ["Bob", "JP", "James", "Les", "Harlan"] },
  ]);

  assert.equal(rotations.length, 2);
  assert.equal(getScheduleEntry("2026-12-19", [], rotations).person, "Harlan");
  assert.equal(getScheduleEntry("2027-01-02", [], rotations).person, "Isaac");
  assert.equal(getScheduleEntry("2027-01-09", [], rotations).person, "JP");
});

test("a switch exchanges two dates without shifting the rotation", () => {
  const swap = buildSwap("2026-12-05", "2026-12-19");
  assert.equal(swap.description, "James switched with Harlan: 2026-12-05 ↔ 2026-12-19.");

  const switched = getScheduleEntry("2026-12-05", swap.items);
  assert.equal(switched.person, "Harlan");
  assert.equal(isSwitched(switched), true);
  assert.equal(getScheduleEntry("2026-12-19", swap.items).person, "James");
  assert.equal(getScheduleEntry("2027-01-02", swap.items).person, "JP");
  assert.throws(() => buildSwap("2026-12-05", "2026-12-26"), /conducting assignments/);
});

test("lists a person's upcoming turns across skipped Saturdays", () => {
  const turns = getUpcomingAssignments("2026-12-03", [], DEFAULT_ROTATIONS, {
    person: "James",
    limit: 2,
  });
  assert.deepEqual(turns.map((entry) => entry.date), ["2026-12-05", "2027-01-16"]);
});

test("an away person loses their turn and everyone after moves up", () => {
  const away = [{ person: "Harlan", start: "2026-12-05", end: "2026-12-31" }];
  const dec19 = getScheduleEntry("2026-12-19", [], DEFAULT_ROTATIONS, away);
  assert.equal(dec19.person, "JP");
  assert.deepEqual(dec19.awaySkipped, ["Harlan"]);
  assert.equal(getScheduleEntry("2026-12-05", [], DEFAULT_ROTATIONS, away).person, "James");
  assert.equal(getScheduleEntry("2027-01-02", [], DEFAULT_ROTATIONS, away).person, "Isaac");
  assert.equal(getScheduleEntry("2027-01-30", [], DEFAULT_ROTATIONS, away).person, "Harlan");
  assert.equal(getScheduleEntry("2027-01-30", [], DEFAULT_ROTATIONS, away).awaySkipped.length, 0);
});

test("away periods only affect their own dates and skip consecutive away people", () => {
  const away = [
    { person: "Les", start: "2026-12-12", end: "2026-12-12" },
    { person: "Harlan", start: "2026-12-12", end: "2026-12-12" },
  ];
  const dec12 = getScheduleEntry("2026-12-12", [], DEFAULT_ROTATIONS, away);
  assert.equal(dec12.person, "JP");
  assert.deepEqual(dec12.awaySkipped, ["Les", "Harlan"]);
  assert.equal(getScheduleEntry("2026-12-05", [], DEFAULT_ROTATIONS, away).person, "James");
  assert.equal(getScheduleEntry("2026-12-19", [], DEFAULT_ROTATIONS, away).person, "Isaac");
});

test("merges valid away periods and keeps the built-in Harlan entry", () => {
  const merged = mergeAway(DEFAULT_AWAY, [
    { id: "a1", person: "Les", start: "2027-03-01", end: "2027-03-14" },
    { id: "bad", person: "Bob", start: "2027-03-01", end: "2027-03-14" },
    { id: "backwards", person: "JP", start: "2027-03-14", end: "2027-03-01" },
  ]);
  assert.deepEqual(merged.map((item) => item.person), ["Harlan", "Les"]);
});

test("collapses repeated adjacent change-log entries", () => {
  const entry = { description: "Reason changed", date: "2026-09-26" };
  assert.equal(dedupeChanges([entry, { ...entry }, { ...entry, date: "2026-10-03" }]).length, 2);
});

test("builds all-day calendar events", () => {
  const ics = buildIcs([{ date: "2026-12-19", person: "James", note: "" }], {
    person: "James",
    generatedAt: new Date("2026-12-03T00:00:00Z"),
  });
  assert.match(ics, /DTSTART;VALUE=DATE:20261219\r\nDTEND;VALUE=DATE:20261220/);
  assert.match(ics, /SUMMARY:Conducting — FSG #1 & #2: James/);
});

// Live data: Harlan is away through December 2026, so James is due Jan 9 and Les Jan 16.
const live = mergeAway(DEFAULT_AWAY);

test("a CO visit on someone's Saturday skips them and the rotation continues", () => {
  const overrides = [{ date: "2027-01-09", kind: "skip", reason: "co_visit", skipPerson: true, note: "" }];
  const event = getScheduleEntry("2027-01-09", overrides, DEFAULT_ROTATIONS, live);
  assert.equal(event.kind, "skip");
  assert.equal(event.skippedPerson, "James");
  assert.equal(getScheduleEntry("2027-01-02", overrides, DEFAULT_ROTATIONS, live).person, "Isaac");
  assert.equal(getScheduleEntry("2027-01-16", overrides, DEFAULT_ROTATIONS, live).person, "Les");
  assert.equal(getScheduleEntry("2027-01-30", overrides, DEFAULT_ROTATIONS, live).person, "Harlan");
  assert.equal(getScheduleEntry("2027-02-06", overrides, DEFAULT_ROTATIONS, live).person, "JP");

  // Restoring the default brings the original order back.
  assert.equal(getScheduleEntry("2027-01-09", [], DEFAULT_ROTATIONS, live).person, "James");
  assert.equal(getScheduleEntry("2027-01-30", [], DEFAULT_ROTATIONS, live).person, "Harlan");
});

test("events without the skip flag still pause the rotation", () => {
  const overrides = [{ date: "2027-01-09", kind: "skip", reason: "co_visit", note: "" }];
  assert.equal(getScheduleEntry("2027-01-09", overrides, DEFAULT_ROTATIONS, live).skippedPerson, null);
  assert.equal(getScheduleEntry("2027-01-16", overrides, DEFAULT_ROTATIONS, live).person, "James");
  assert.equal(getScheduleEntry("2027-01-30", overrides, DEFAULT_ROTATIONS, live).person, "Les");
});

test("a skip-person event on a fourth Saturday skips nobody", () => {
  const overrides = [{ date: "2027-01-23", kind: "skip", reason: "assembly", skipPerson: true, note: "" }];
  assert.equal(getScheduleEntry("2027-01-23", overrides, DEFAULT_ROTATIONS, live).skippedPerson, null);
  assert.equal(getScheduleEntry("2027-01-30", overrides, DEFAULT_ROTATIONS, live).person, "Harlan");
});

test("a skip-person event skips the first available person when the due person is away", () => {
  const away = [...live, { person: "James", start: "2027-01-09", end: "2027-01-09" }];
  const overrides = [{ date: "2027-01-09", kind: "skip", reason: "convention", skipPerson: true, note: "" }];
  assert.equal(getScheduleEntry("2027-01-09", overrides, DEFAULT_ROTATIONS, away).skippedPerson, "Les");
  assert.equal(getScheduleEntry("2027-01-16", overrides, DEFAULT_ROTATIONS, away).person, "Harlan");
});

test("a switch is rejected when either person is away on the date they'd take", () => {
  const away = [...live, { person: "Les", start: "2027-01-09", end: "2027-01-09" }];
  // Jan 9 James, Jan 16 Les: Les would take Jan 9 while away.
  assert.throws(() => buildSwap("2027-01-09", "2027-01-16", [], DEFAULT_ROTATIONS, (d) => d, away), /Les is away on 2027-01-09/);
  assert.throws(() => buildSwap("2027-01-16", "2027-01-09", [], DEFAULT_ROTATIONS, (d) => d, away), /Les is away on 2027-01-09/);
  const jan9 = getScheduleEntry("2027-01-09", [], DEFAULT_ROTATIONS, away);
  const jan30 = getScheduleEntry("2027-01-30", [], DEFAULT_ROTATIONS, away);
  assert.equal(swapConflict(jan9, jan30, away), "");
});
