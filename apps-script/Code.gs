const SHEET_NAME = "Schedule Overrides";
const HEADERS = ["Date", "Kind", "Person", "Reason", "Note", "UpdatedAt", "SkipPerson"];
const CHANGE_LOG_SHEET_NAME = "Change Log";
const CHANGE_LOG_HEADERS = [
  "ChangeId",
  "Timestamp",
  "ScheduleDate",
  "Description",
  "Explanation",
  "Action",
];
const ROTATION_SHEET_NAME = "Rotations";
const ROTATION_HEADERS = ["StartDate", "Order", "UpdatedAt"];
const AWAY_SHEET_NAME = "Away";
const AWAY_HEADERS = ["Id", "Person", "StartDate", "EndDate", "Note", "UpdatedAt"];
const CAPABILITIES = ["batch", "rotation", "away", "event_skip", "group"];
// The group link (GROUP_TOKEN) may only tag these events and manage away time.
const GROUP_EVENT_REASONS = new Set(["convention", "assembly", "co_visit"]);
const GROUP_ACTIONS = new Set(["save", "delete", "away_add", "away_delete"]);
const PARTICIPANTS = new Set(["James", "Les", "Harlan", "JP", "Isaac"]);
const REASONS = new Set([
  "kingdom_hall",
  "convention",
  "assembly",
  "co_visit",
  "other",
]);

function doGet(event) {
  const params = (event && event.parameter) || {};
  if (params.action === "role") {
    // Lets the site check a typed group code without exposing either token.
    let role = "";
    try {
      role = resolveRole(params.token);
    } catch (error) {
      role = "";
    }
    return jsonResponse({ ok: true, role }, params.callback);
  }
  try {
    const result = {
      ok: true,
      overrides: readOverrides(),
      changes: readChanges(),
      rotations: readRotations(),
      away: readAway(),
      capabilities: CAPABILITIES,
    };
    return jsonResponse(
      result,
      event && event.parameter && event.parameter.callback,
    );
  } catch (error) {
    return jsonResponse(
      { ok: false, error: error.message },
      event && event.parameter && event.parameter.callback,
    );
  }
}

function doPost(event) {
  try {
    const payload = JSON.parse(event.postData.contents);
    const role = resolveRole(payload.editorToken);
    validateChangeLogPayload(payload);
    if (role === "group") validateGroupChange(payload);

    let apply;
    if (payload.action === "delete") {
      validateDate(payload.date);
      apply = () => deleteOverride(payload.date);
    } else if (payload.action === "save") {
      validateDate(payload.date);
      const values = normalizeOverride(payload);
      apply = () => writeOverride(values);
    } else if (payload.action === "batch") {
      if (!Array.isArray(payload.items) || payload.items.length < 1 || payload.items.length > 4) {
        throw new Error("A batch must contain one to four dates");
      }
      // Validate every item before writing so a switch is all-or-nothing.
      const rows = payload.items.map((item) => {
        validateDate(item.date);
        return normalizeOverride(item);
      });
      payload.date = payload.items.map((item) => item.date).join(" & ");
      apply = () => rows.forEach(writeOverride);
    } else if (payload.action === "rotation") {
      validateDate(payload.date);
      const order = normalizeRotationOrder(payload.order);
      apply = () => writeRotation(payload.date, order);
    } else if (payload.action === "away_add") {
      const values = normalizeAway(payload.away);
      payload.date = values[2];
      apply = () => writeAway(values);
    } else if (payload.action === "away_delete") {
      const id = String(payload.id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Away entry ID is invalid");
      payload.date = String(payload.date || "");
      apply = () => deleteAway(id);
    } else {
      throw new Error("Unsupported action");
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      apply();
      appendChangeLog(role === "group" ? { ...payload, action: `${payload.action} (group link)` } : payload);
    } finally {
      lock.releaseLock();
    }

    return jsonResponse({ ok: true });
  } catch (error) {
    return jsonResponse({ ok: false, error: error.message });
  }
}

function readOverrides() {
  const sheet = getScheduleSheet();
  const rowCount = sheet.getLastRow();
  if (rowCount < 2) return [];

  return sheet
    .getRange(2, 1, rowCount - 1, HEADERS.length)
    .getDisplayValues()
    .filter((row) => row[0])
    .map(([date, kind, person, reason, note, updatedAt, skipPerson]) => ({
      date,
      kind,
      person: person || null,
      reason: reason || null,
      note,
      updatedAt,
      skipPerson: String(skipPerson).toUpperCase() === "TRUE",
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function readChanges() {
  const sheet = getChangeLogSheet();
  const rowCount = sheet.getLastRow();
  if (rowCount < 2) return [];
  const startRow = Math.max(2, rowCount - 19);
  return sheet
    .getRange(startRow, 1, rowCount - startRow + 1, CHANGE_LOG_HEADERS.length)
    .getDisplayValues()
    .filter((row) => row[0])
    .map(([id, timestamp, date, description, explanation, action]) => ({
      id,
      timestamp,
      date,
      description,
      explanation,
      action,
    }))
    .reverse();
}

function normalizeOverride(payload) {
  const kind = String(payload.kind || "");
  const note = String(payload.note || "").trim();
  if (!["assignment", "skip"].includes(kind)) {
    throw new Error("Change type is invalid");
  }
  if (note.length > 160) {
    throw new Error("Note must be 160 characters or fewer");
  }

  const person = kind === "assignment" ? String(payload.person || "") : "";
  const reason = kind === "skip" ? String(payload.reason || "") : "";
  if (kind === "assignment" && !PARTICIPANTS.has(person)) {
    throw new Error("Select a valid conductor");
  }
  if (kind === "skip" && !REASONS.has(reason)) {
    throw new Error("Select a valid no-conducting reason");
  }
  if (payload.skipPerson !== undefined && typeof payload.skipPerson !== "boolean") {
    throw new Error("Skip setting is invalid");
  }
  // Only event Saturdays can use up the turn of the person who was due.
  const skipPerson = kind === "skip" && payload.skipPerson === true ? "TRUE" : "";

  return [payload.date, kind, person, reason, note, new Date().toISOString(), skipPerson];
}

function writeOverride(values) {
  const sheet = getScheduleSheet();
  const row = findDateRow(sheet, values[0]);
  if (row) {
    sheet.getRange(row, 1, 1, HEADERS.length).setValues([values]);
  } else {
    sheet.appendRow(values);
  }
}

function normalizeRotationOrder(order) {
  if (
    !Array.isArray(order) ||
    order.length !== PARTICIPANTS.size ||
    new Set(order).size !== order.length ||
    !order.every((person) => PARTICIPANTS.has(person))
  ) {
    throw new Error("Rotation must list every conductor exactly once");
  }
  return order.map(String);
}

function readRotations() {
  const sheet = getRotationSheet();
  const rowCount = sheet.getLastRow();
  if (rowCount < 2) return [];
  return sheet
    .getRange(2, 1, rowCount - 1, ROTATION_HEADERS.length)
    .getDisplayValues()
    .filter((row) => row[0])
    .map(([start, order]) => ({
      start,
      order: order.split(",").map((name) => name.trim()).filter(Boolean),
    }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

function writeRotation(start, order) {
  const sheet = getRotationSheet();
  const values = [start, order.join(", "), new Date().toISOString()];
  const row = findDateRow(sheet, start);
  if (row) {
    sheet.getRange(row, 1, 1, ROTATION_HEADERS.length).setValues([values]);
  } else {
    sheet.appendRow(values);
  }
}

function validateDayFormat(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || Number.isNaN(new Date(`${date}T12:00:00Z`).getTime())) {
    throw new Error("Dates must use YYYY-MM-DD format");
  }
}

function normalizeAway(away) {
  if (!away) throw new Error("Away details are missing");
  const id = String(away.id || "");
  const person = String(away.person || "");
  const start = String(away.start || "");
  const end = String(away.end || "");
  const note = String(away.note || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Away entry ID is invalid");
  if (!PARTICIPANTS.has(person)) throw new Error("Select a valid conductor");
  validateDayFormat(start);
  validateDayFormat(end);
  if (start > end) throw new Error("The last day must be on or after the first day");
  if (note.length > 160) throw new Error("Note must be 160 characters or fewer");
  return [id, person, start, end, note, new Date().toISOString()];
}

function readAway() {
  const sheet = getAwaySheet();
  const rowCount = sheet.getLastRow();
  if (rowCount < 2) return [];
  return sheet
    .getRange(2, 1, rowCount - 1, AWAY_HEADERS.length)
    .getDisplayValues()
    .filter((row) => row[0])
    .map(([id, person, start, end, note]) => ({ id, person, start, end, note }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

function writeAway(values) {
  const sheet = getAwaySheet();
  const row = findDateRow(sheet, values[0]);
  if (row) {
    sheet.getRange(row, 1, 1, AWAY_HEADERS.length).setValues([values]);
  } else {
    sheet.appendRow(values);
  }
}

function deleteAway(id) {
  const sheet = getAwaySheet();
  const row = findDateRow(sheet, id);
  if (row) sheet.deleteRow(row);
}

function getAwaySheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(AWAY_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(AWAY_SHEET_NAME);
    sheet.getRange(1, 1, 1, AWAY_HEADERS.length).setValues([AWAY_HEADERS]);
    sheet.getRange("A:D").setNumberFormat("@");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function deleteOverride(date) {
  const sheet = getScheduleSheet();
  const row = findDateRow(sheet, date);
  if (row) sheet.deleteRow(row);
}

function appendChangeLog(payload) {
  getChangeLogSheet().appendRow([
    payload.changeId,
    new Date().toISOString(),
    payload.date,
    payload.description.trim(),
    payload.explanation.trim(),
    payload.action,
  ]);
}

function validateChangeLogPayload(payload) {
  const changeId = String(payload.changeId || "");
  const description = String(payload.description || "").trim();
  const explanation = String(payload.explanation || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(changeId)) {
    throw new Error("Change ID is invalid");
  }
  if (!description || description.length > 240 || explanation.length > 160) {
    throw new Error("Change description or explanation is invalid");
  }
}

function findDateRow(sheet, date) {
  const rowCount = sheet.getLastRow();
  if (rowCount < 2) return null;
  const dates = sheet.getRange(2, 1, rowCount - 1, 1).getDisplayValues();
  const index = dates.findIndex(([value]) => value === date);
  return index === -1 ? null : index + 2;
}

function getScheduleSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  } else if (sheet.getRange(1, HEADERS.length).getDisplayValue() !== HEADERS[HEADERS.length - 1]) {
    // Sheets created before the SkipPerson column get the new header added in place.
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  return sheet;
}

function getRotationSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(ROTATION_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(ROTATION_SHEET_NAME);
    sheet.getRange(1, 1, 1, ROTATION_HEADERS.length).setValues([ROTATION_HEADERS]);
    sheet.getRange("A:A").setNumberFormat("@");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getChangeLogSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(CHANGE_LOG_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(CHANGE_LOG_SHEET_NAME);
    sheet
      .getRange(1, 1, 1, CHANGE_LOG_HEADERS.length)
      .setValues([CHANGE_LOG_HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function resolveRole(suppliedToken) {
  const properties = PropertiesService.getScriptProperties();
  const editorToken = properties.getProperty("EDIT_TOKEN");
  const groupToken = properties.getProperty("GROUP_TOKEN");
  if (suppliedToken && editorToken && suppliedToken === editorToken) return "editor";
  if (suppliedToken && groupToken && suppliedToken === groupToken) return "group";
  throw new Error("Editor link is invalid or expired");
}

function isGroupEvent(override) {
  return Boolean(override) && override.kind === "skip" && GROUP_EVENT_REASONS.has(override.reason);
}

function readOverride(date) {
  const sheet = getScheduleSheet();
  const row = findDateRow(sheet, date);
  if (!row) return null;
  const [, kind, , reason] = sheet.getRange(row, 1, 1, HEADERS.length).getDisplayValues()[0];
  return { kind, reason };
}

function validateGroupChange(payload) {
  if (!GROUP_ACTIONS.has(payload.action)) {
    throw new Error("The group link can only mark events and away time. Ask the editor for other changes.");
  }
  if (payload.action !== "save" && payload.action !== "delete") return;
  validateDate(payload.date);
  const existing = readOverride(payload.date);
  // Never let the group link overwrite or remove an editor's switch or assignment.
  if (existing && !isGroupEvent(existing)) {
    throw new Error("This date was set by the editor. Ask the editor to change it.");
  }
  if (payload.action === "save" && !isGroupEvent(payload)) {
    throw new Error("The group link can only mark a convention, assembly or CO visit.");
  }
  if (payload.action === "delete" && !existing) {
    throw new Error("There's no event on this date to remove.");
  }
}

function validateDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    throw new Error("Date must use YYYY-MM-DD format");
  }
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.getUTCDay() !== 6) {
    throw new Error("Date must be a Saturday");
  }
}

function jsonResponse(body, callback) {
  if (callback) {
    if (!/^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
      return ContentService
        .createTextOutput("Invalid callback")
        .setMimeType(ContentService.MimeType.TEXT);
    }
    return ContentService
      .createTextOutput(`${callback}(${JSON.stringify(body)});`)
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}
