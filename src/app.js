import { REQUEST_CONTACT, SCHEDULE_API_URL, SITE_URL } from "./config.js?v=5";
import {
  DEFAULT_AWAY,
  DEFAULT_ROTATIONS,
  PARTICIPANTS,
  SKIP_PERSON_REASONS,
  SKIP_REASONS,
  addDays,
  buildIcs,
  buildSwap,
  dedupeChanges,
  describeScheduleChange,
  getActiveAway,
  getNextAssignment,
  getRotationFor,
  getSaturdaysInMonth,
  getScheduleEntry,
  getUpcomingAssignments,
  isAway,
  isFourthSaturday,
  isSwitched,
  isValidRotationOrder,
  mergeAway,
  mergeRotations,
  nextSaturdayKey,
  parseDate,
  swapConflict,
} from "./schedule.js?v=5";

const $ = (selector) => document.querySelector(selector);
const elements = {
  subtitle: $("#subtitle"),
  meSelect: $("#me-select"),
  calendarGrid: $("#calendar-grid"),
  monthHeading: $("#month-heading"),
  monthChanges: $("#month-changes"),
  nextEyebrow: $("#next-eyebrow"),
  nextPerson: $("#next-person"),
  nextDate: $("#next-date"),
  nextMeta: $("#next-meta"),
  jumpNext: $("#jump-next"),
  status: $("#status"),
  editorBadge: $("#editor-badge"),
  groupHelp: $("#group-help"),
  changesToggle: $("#changes-toggle"),
  lastUpdated: $("#last-updated"),
  openUnlock: $("#open-unlock"),
  unlockDialog: $("#unlock-dialog"),
  unlockForm: $("#unlock-form"),
  unlockCode: $("#unlock-code"),
  unlockError: $("#unlock-error"),
  unlockSave: $("#unlock-save"),
  lockDevice: $("#lock-device"),
  editorHelp: $("#editor-help"),
  downloadIcs: $("#download-ics"),
  upcomingList: $("#upcoming-list"),
  legend: $("#legend"),
  legendHeading: $("#legend-heading"),
  rotationUpcoming: $("#rotation-upcoming"),
  openRotation: $("#open-rotation"),
  changesList: $("#changes-list"),
  dialog: $("#edit-dialog"),
  editForm: $("#edit-form"),
  editDate: $("#edit-date"),
  editDateHeading: $("#edit-date-heading"),
  editPerson: $("#edit-person"),
  editReason: $("#edit-reason"),
  editSwitchDate: $("#edit-switch-date"),
  editNote: $("#edit-note"),
  editError: $("#edit-error"),
  saveEdit: $("#save-edit"),
  switchField: $("#switch-field"),
  personField: $("#person-field"),
  reasonField: $("#reason-field"),
  resetDate: $("#reset-date"),
  requestDialog: $("#request-dialog"),
  reqMe: $("#req-me"),
  reqMyDate: $("#req-my-date"),
  reqTheirDate: $("#req-their-date"),
  reqAgreed: $("#req-agreed"),
  reqMessage: $("#req-message"),
  reqSms: $("#req-sms"),
  reqEmail: $("#req-email"),
  reqCopy: $("#req-copy"),
  reqError: $("#req-error"),
  rotationDialog: $("#rotation-dialog"),
  rotationForm: $("#rotation-form"),
  rotStart: $("#rot-start"),
  rotOrder: $("#rot-order"),
  rotPreview: $("#rot-preview"),
  rotWarning: $("#rot-warning"),
  rotError: $("#rot-error"),
  rotSave: $("#rot-save"),
  reqTitle: $("#req-title"),
  reqTradeFields: $("#req-trade-fields"),
  reqAwayFields: $("#req-away-fields"),
  reqAwayStart: $("#req-away-start"),
  reqAwayEnd: $("#req-away-end"),
  awayList: $("#away-list"),
  openAwayEditor: $("#open-away-editor"),
  awayDialog: $("#away-dialog"),
  awayForm: $("#away-form"),
  awayPerson: $("#away-person"),
  awayStart: $("#away-start"),
  awayEnd: $("#away-end"),
  awayNote: $("#away-note"),
  awayPreview: $("#away-preview"),
  awayWarning: $("#away-warning"),
  awayError: $("#away-error"),
  awaySave: $("#away-save"),
  skipPersonField: $("#skip-person-field"),
  editSkipPerson: $("#edit-skip-person"),
  skipPersonHint: $("#skip-person-hint"),
  editPreview: $("#edit-preview"),
  reqEventFields: $("#req-event-fields"),
  reqEventDate: $("#req-event-date"),
  reqEventReason: $("#req-event-reason"),
  reqEventImpact: $("#req-event-impact"),
};

const utc = { timeZone: "UTC" };
const monthFormatter = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", ...utc });
const longDateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "long", month: "long", day: "numeric", year: "numeric", ...utc,
});
const mediumDateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short", month: "short", day: "numeric", ...utc,
});
const shortMonthFormatter = new Intl.DateTimeFormat("en-US", { month: "short", ...utc });
const listFormatter = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" });

const ME_KEY = "fsg-me";
let visibleMonth = new Date();
visibleMonth = new Date(Date.UTC(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1));
let overrides = [];
let rotations = DEFAULT_ROTATIONS;
let away = mergeAway(DEFAULT_AWAY);
let capabilities = [];
let recentChanges = [];
let editorToken = "";
// "editor" (full access), "group" (events + away time only), or "" (read-only).
let role = "";
const GROUP_REASONS = ["co_visit", "assembly", "convention"];
const GROUP_TOKEN_KEY = "fsg-group-token";
let me = localStorage.getItem(ME_KEY) || "";
if (!PARTICIPANTS.includes(me)) me = "";

const entryFor = (dateKey, list = overrides, awayList = away) => getScheduleEntry(dateKey, list, rotations, awayList);
const longLabel = (dateKey) => longDateFormatter.format(parseDate(dateKey));
const logLabel = (dateKey) => longLabel(dateKey).replace(/^Saturday, /, "");
const mediumLabel = (dateKey) => mediumDateFormatter.format(parseDate(dateKey));
const isBuiltInAway = (item) => item.id.startsWith("default-");
const slug = (person) => person.toLowerCase().replaceAll(" ", "-");

function todayKey() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function daysUntil(dateKey) {
  return Math.round((parseDate(dateKey) - parseDate(todayKey())) / 86400000);
}

function countdownLabel(dateKey) {
  const days = daysUntil(dateKey);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 14) return `In ${days} days`;
  return `In ${Math.round(days / 7)} weeks`;
}

function isBackendConfigured() {
  return Boolean(SCHEDULE_API_URL);
}

function setStatus(message = "", warning = false) {
  elements.status.textContent = message;
  elements.status.classList.toggle("warning", warning);
}

function escapeHtml(value) {
  const span = document.createElement("span");
  span.textContent = value ?? "";
  return span.innerHTML;
}

function fillSelect(select, options, selected) {
  select.replaceChildren(
    ...options.map(({ value, label }) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      option.selected = value === selected;
      return option;
    }),
  );
}

function getAccess() {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const editFromUrl = fragment.get("edit");
  const groupFromUrl = fragment.get("group");
  if (editFromUrl) sessionStorage.setItem("fsg-editor-token", editFromUrl);
  // The group link is remembered on the device so brothers can bookmark the plain page.
  if (groupFromUrl) localStorage.setItem(GROUP_TOKEN_KEY, groupFromUrl);
  if (editFromUrl || groupFromUrl) history.replaceState(null, "", `${location.pathname}${location.search}`);

  const editor = editFromUrl || sessionStorage.getItem("fsg-editor-token");
  if (editor) return { token: editor, role: "editor" };
  const group = localStorage.getItem(GROUP_TOKEN_KEY);
  if (group) return { token: group, role: "group" };
  return { token: "", role: "" };
}

function isGroupEvent(override) {
  return Boolean(override) && override.kind === "skip" && GROUP_REASONS.includes(override.reason);
}

// ---------- Data loading ----------

function loadScheduleJsonp(query = "action=list") {
  return new Promise((resolve, reject) => {
    const callbackName = `__fsgScheduleCallback${Date.now()}`;
    const script = document.createElement("script");
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Shared schedule timed out"));
    }, 10000);

    function cleanup() {
      window.clearTimeout(timeout);
      delete window[callbackName];
      script.remove();
    }

    window[callbackName] = (result) => {
      cleanup();
      resolve(result);
    };
    script.onerror = () => {
      cleanup();
      reject(new Error("Shared schedule could not be loaded"));
    };
    script.src = `${SCHEDULE_API_URL}?${query}&callback=${callbackName}`;
    document.head.append(script);
  });
}

async function loadOverrides() {
  if (!isBackendConfigured()) {
    setStatus("Showing the base rotation. Shared updates are not configured yet.", true);
    return;
  }

  const result = await loadScheduleJsonp();
  if (!result.ok || !Array.isArray(result.overrides)) {
    throw new Error(result.error || "Shared schedule response is invalid");
  }
  overrides = result.overrides.map((item) => ({
    date: item.date,
    kind: item.kind,
    person: item.person,
    reason: item.reason,
    note: item.note ?? "",
    updatedAt: item.updatedAt,
    skipPerson: item.skipPerson === true || String(item.skipPerson).toUpperCase() === "TRUE",
  }));
  rotations = mergeRotations(DEFAULT_ROTATIONS, Array.isArray(result.rotations) ? result.rotations : []);
  away = mergeAway(DEFAULT_AWAY, Array.isArray(result.away) ? result.away : []);
  capabilities = Array.isArray(result.capabilities) ? result.capabilities : [];
  recentChanges = Array.isArray(result.changes) ? result.changes : [];
  lastLoadedAt = Date.now();
  setStatus(
    overrides.length
      ? `Shared schedule loaded with ${overrides.length} update${overrides.length === 1 ? "" : "s"}.`
      : "Shared schedule is up to date.",
  );
}

// ---------- Rendering ----------

function entryMarkup(entry) {
  if (entry.kind !== "assignment") {
    const note = entry.note && entry.reason !== "other" ? `<span class="note">${escapeHtml(entry.note)}</span>` : "";
    const skipped = entry.skippedPerson
      ? `<span class="entry-meta"><span class="skipped-tag" title="Turn skipped for this event">⤼ ${escapeHtml(entry.skippedPerson)} skipped</span></span>`
      : "";
    return `<span class="assignment is-skip">No conducting · ${escapeHtml(entry.label)}</span>${skipped}${note}`;
  }
  const switched = isSwitched(entry)
    ? `<span class="swap-badge" title="Switched date">⇄ was ${escapeHtml(entry.calculatedPerson)}</span>`
    : "";
  const mine = me && entry.person === me ? '<span class="you-tag">You</span>' : "";
  const awayBadge = awayBadgeMarkup(entry);
  const showNote = entry.note && !entry.note.startsWith("Switch:");
  const note = showNote ? `<span class="note">${escapeHtml(entry.note)}</span>` : "";
  return `<span class="assignment person-${slug(entry.person)}">${escapeHtml(entry.person)}</span>
    <span class="entry-meta">${mine}${switched}${awayBadge}${note}</span>`;
}

function awayBadgeMarkup(entry) {
  if (!entry.awaySkipped?.length) return "";
  const names = listFormatter.format(entry.awaySkipped);
  return `<span class="away-badge" title="${escapeHtml(names)} away — turn skipped">🏖 ${escapeHtml(names)} away</span>`;
}

function renderHeader() {
  elements.subtitle.textContent = `A shared rotation for ${listFormatter.format(PARTICIPANTS)}.`;
}

function renderLegend() {
  elements.legend.replaceChildren(
    ...[...PARTICIPANTS.map((p) => [slug(p), p]), ["skip", "No conducting"]].map(([key, label]) => {
      const item = document.createElement("li");
      item.innerHTML = `<span class="dot dot-${key}"></span>${escapeHtml(label)}`;
      return item;
    }),
  );
  const current = getRotationFor(nextSaturdayKey(todayKey()), rotations);
  const nextUp = getNextAssignment(todayKey(), overrides, rotations, away).calculatedPerson;
  const shift = Math.max(0, current.order.indexOf(nextUp));
  elements.legendHeading.textContent = [...current.order.slice(shift), ...current.order.slice(0, shift)].join(" → ");
  const future = rotations.find((rotation) => rotation.start > nextSaturdayKey(todayKey()));
  elements.rotationUpcoming.hidden = !future;
  if (future) {
    elements.rotationUpcoming.textContent = `Changes on ${mediumLabel(nextSaturdayKey(future.start))} to ${future.order.join(" → ")}.`;
  }
}

function renderNext() {
  const today = todayKey();
  const groupNext = getNextAssignment(today, overrides, rotations, away);
  let target = groupNext;

  if (me) {
    const [mine] = getUpcomingAssignments(today, overrides, rotations, { away, person: me, limit: 1 });
    elements.nextEyebrow.textContent = "Your next turn";
    if (mine) {
      target = mine;
      elements.nextPerson.textContent = mediumLabel(mine.date);
      elements.nextDate.textContent = countdownLabel(mine.date);
    } else {
      elements.nextPerson.textContent = "Nothing scheduled";
      elements.nextDate.textContent = "No turns found in the next two years.";
    }
    elements.nextMeta.textContent =
      groupNext.person === me && target === groupNext
        ? ""
        : `Group's next: ${groupNext.person} · ${mediumLabel(groupNext.date)}`;
  } else {
    elements.nextEyebrow.textContent = "Up next";
    elements.nextPerson.textContent = groupNext.person;
    elements.nextDate.textContent = longLabel(groupNext.date);
    elements.nextMeta.textContent = countdownLabel(groupNext.date);
  }
  elements.jumpNext.dataset.date = target.date;
}

function renderCalendar() {
  const year = visibleMonth.getUTCFullYear();
  const month = visibleMonth.getUTCMonth();
  const today = todayKey();
  const nextKey = getNextAssignment(today, overrides, rotations, away).date;
  const canEdit = Boolean(editorToken);
  elements.monthHeading.textContent = monthFormatter.format(visibleMonth);
  elements.calendarGrid.replaceChildren();
  const monthOverrides = [];

  for (const dateKey of getSaturdaysInMonth(year, month)) {
    const entry = entryFor(dateKey);
    if (entry.source === "override" || entry.awaySkipped?.length) monthOverrides.push(entry);
    const date = parseDate(dateKey);
    const item = document.createElement("li");
    item.className = "saturday-item";
    item.dataset.date = dateKey;
    item.classList.toggle("is-past", dateKey < today);
    item.classList.toggle("today", dateKey === today);
    item.classList.toggle("is-next", dateKey === nextKey);
    item.classList.toggle("is-mine", Boolean(me) && entry.person === me);
    const tag = canEdit ? "button" : "div";
    item.innerHTML = `
      <time class="saturday-date" datetime="${dateKey}">
        <span>${shortMonthFormatter.format(date)}</span>
        <strong>${date.getUTCDate()}</strong>
      </time>
      <${tag} class="saturday-details${canEdit ? " is-editable" : ""}" ${canEdit ? 'type="button"' : ""}>
        ${entryMarkup(entry)}
      </${tag}>
    `;
    if (canEdit) {
      item.querySelector("button").addEventListener("click", () => openEditor(dateKey));
    }
    elements.calendarGrid.append(item);
  }

  elements.monthChanges.hidden = monthOverrides.length === 0;
  if (monthOverrides.length) {
    const items = monthOverrides.map((entry) => {
      const what = entry.kind === "skip"
        ? `No conducting — ${entry.label}${entry.skippedPerson ? ` (${entry.skippedPerson} skipped)` : ""}`
        : isSwitched(entry)
          ? `${entry.person} (switched with ${entry.calculatedPerson})`
          : entry.awaySkipped?.length
            ? `${entry.person} (${listFormatter.format(entry.awaySkipped)} away)`
            : entry.person;
      return `<li><strong>${escapeHtml(mediumLabel(entry.date))}</strong> · ${escapeHtml(what)}</li>`;
    });
    elements.monthChanges.innerHTML = `<p class="eyebrow">Changes this month</p><ul>${items.join("")}</ul>`;
  }
}

function renderUpcoming() {
  const entries = getUpcomingAssignments(todayKey(), overrides, rotations, { away, limit: 8 });
  elements.upcomingList.replaceChildren(
    ...entries.map((entry) => {
      const item = document.createElement("li");
      item.className = "upcoming-item";
      item.classList.toggle("is-mine", Boolean(me) && entry.person === me);
      item.innerHTML = `
        <span class="upcoming-date">${escapeHtml(mediumLabel(entry.date))}</span>
        <span class="assignment person-${slug(entry.person)}">${escapeHtml(entry.person)}</span>
        <span class="upcoming-meta">${isSwitched(entry) ? '<span class="swap-badge">⇄ switched</span>' : ""}${awayBadgeMarkup(entry)}${escapeHtml(countdownLabel(entry.date))}</span>
      `;
      return item;
    }),
  );
}

function awayRangeLabel(item) {
  return item.start === item.end ? mediumLabel(item.start) : `${mediumLabel(item.start)} – ${mediumLabel(item.end)}`;
}

function renderAway() {
  const active = getActiveAway(todayKey(), away);
  elements.awayList.replaceChildren();
  if (!active.length) {
    const empty = document.createElement("li");
    empty.className = "away-empty";
    empty.textContent = "Everyone is available.";
    elements.awayList.append(empty);
    return;
  }
  for (const item of active) {
    const row = document.createElement("li");
    row.className = "away-item";
    row.classList.toggle("is-mine", Boolean(me) && item.person === me);
    const now = item.start <= todayKey() ? '<span class="away-now">Away now</span>' : "";
    row.innerHTML = `
      <span class="assignment person-${slug(item.person)}">${escapeHtml(item.person)}</span>
      <span class="away-range"><strong>${escapeHtml(awayRangeLabel(item))}</strong>${now}
        ${item.note ? `<span class="note">${escapeHtml(item.note)}</span>` : ""}</span>
    `;
    if (editorToken && !isBuiltInAway(item)) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "button button-ghost away-remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${item.person}'s away time`);
      remove.addEventListener("click", () => removeAway(item, remove));
      row.append(remove);
    }
    elements.awayList.append(row);
  }
}

const CHANGES_PREVIEW = 6;
let showAllChanges = false;
let lastLoadedAt = 0;
const relativeFormatter = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });

function relativeTime(date) {
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const steps = [
    ["year", 31536000], ["month", 2592000], ["week", 604800],
    ["day", 86400], ["hour", 3600], ["minute", 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return relativeFormatter.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

function renderLastUpdated() {
  elements.lastUpdated.textContent = lastLoadedAt
    ? `Checked for updates ${relativeTime(new Date(lastLoadedAt))}.`
    : "";
}

function renderRecentChanges() {
  elements.changesList.replaceChildren();
  const changes = dedupeChanges(recentChanges);
  elements.changesToggle.hidden = changes.length <= CHANGES_PREVIEW;
  elements.changesToggle.textContent = showAllChanges ? "Show fewer" : `Show all ${changes.length}`;
  renderLastUpdated();
  if (!changes.length) {
    const empty = document.createElement("li");
    empty.className = "changes-empty";
    empty.textContent = "No schedule changes have been recorded yet.";
    elements.changesList.append(empty);
    return;
  }

  for (const change of showAllChanges ? changes : changes.slice(0, CHANGES_PREVIEW)) {
    const item = document.createElement("li");
    item.className = "change-item";
    const timestamp = new Date(change.timestamp);
    const valid = !Number.isNaN(timestamp.getTime());
    const fullLabel = valid
      ? timestamp.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
      : change.timestamp;
    const via = String(change.action || "").includes("group link")
      ? '<span class="change-via">via group code</span>'
      : "";
    item.innerHTML = `
      <p>${escapeHtml(change.description)}</p>
      ${change.explanation ? `<span>${escapeHtml(change.explanation)}</span>` : ""}
      <time datetime="${escapeHtml(change.timestamp)}" title="${escapeHtml(fullLabel)}">${escapeHtml(valid ? relativeTime(timestamp) : fullLabel)}</time>${via}
    `;
    elements.changesList.append(item);
  }
}

function renderAll() {
  renderLegend();
  renderNext();
  renderCalendar();
  renderUpcoming();
  renderAway();
  renderRecentChanges();
  elements.downloadIcs.hidden = !me;
}

function jumpToDate(dateKey) {
  const date = parseDate(dateKey);
  visibleMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  renderCalendar();
  const row = elements.calendarGrid.querySelector(`[data-date="${dateKey}"]`);
  if (!row) return;
  row.scrollIntoView({ behavior: "smooth", block: "center" });
  row.classList.remove("flash");
  void row.offsetWidth;
  row.classList.add("flash");
}

// ---------- Saving ----------

async function postToBackend(body) {
  if (!isBackendConfigured()) throw new Error("Shared editing is not configured yet.");
  const payload = { ...body, editorToken };
  if (role === "group") {
    if (!me) throw new Error("Choose your name in “I am” at the top first, so the change log shows who made it.");
    payload.description = `${body.description} (marked by ${me})`;
  }
  await fetch(SCHEDULE_API_URL, {
    method: "POST",
    mode: "no-cors",
    body: JSON.stringify(payload),
  });
  await new Promise((resolve) => window.setTimeout(resolve, 800));
}

function overrideMatches(saved, expected) {
  return (
    saved &&
    saved.kind === expected.kind &&
    (saved.person || null) === (expected.person || null) &&
    (saved.reason || null) === (expected.reason || null) &&
    saved.note === expected.note &&
    (saved.skipPerson === true) === (expected.skipPerson === true)
  );
}

async function confirmSaved(items, changeIds) {
  await loadOverrides();
  for (const item of items) {
    if (!overrideMatches(overrides.find((o) => o.date === item.date), item)) {
      throw new Error("The shared schedule did not confirm this change.");
    }
  }
  if (!changeIds.every((id) => recentChanges.some((change) => change.id === id))) {
    throw new Error("The change log did not confirm this update.");
  }
}

async function withBusy(button, task) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    await task();
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function switchOptions(dateKey) {
  const entry = entryFor(dateKey);
  const start = dateKey < todayKey() ? dateKey : todayKey();
  return getUpcomingAssignments(addDays(start, -1), overrides, rotations, { away, limit: 30 })
    .filter((other) => other.date !== dateKey && other.person !== entry.person && !swapConflict(entry, other, away))
    .map((other) => ({ value: other.date, label: `${mediumLabel(other.date)} — ${other.person}` }));
}

// Lists conducting Saturdays whose person changes between two versions of the schedule.
function scheduleDiff(fromDateKey, nextOverrides, nextAway = away, limit = 8) {
  const changes = [];
  let dateKey = nextSaturdayKey(fromDateKey);
  for (let week = 0; week < 40 && changes.length < limit; week += 1) {
    const before = entryFor(dateKey);
    const after = entryFor(dateKey, nextOverrides, nextAway);
    const beforeLabel = before.kind === "assignment" ? before.person : `No conducting (${before.label})`;
    const afterLabel = after.kind === "assignment" ? after.person : `No conducting (${after.label})`;
    if (beforeLabel !== afterLabel) changes.push({ date: dateKey, from: beforeLabel, to: afterLabel });
    dateKey = addDays(dateKey, 7);
  }
  return changes;
}

function diffMarkup(changes, emptyText) {
  if (!changes.length) return `<p class="form-hint">${escapeHtml(emptyText)}</p>`;
  return `
    <p class="field-label">These dates will change</p>
    <ul>${changes
      .map((c) => `<li><strong>${escapeHtml(mediumLabel(c.date))}</strong> · ${escapeHtml(c.from)} → ${escapeHtml(c.to)}</li>`)
      .join("")}</ul>`;
}

function draftEditOverride() {
  const kind = elements.editForm.elements.kind.value;
  const date = elements.editDate.value;
  if (kind === "switch") return null;
  return {
    date,
    kind,
    person: kind === "assignment" ? elements.editPerson.value : null,
    reason: kind === "skip" ? elements.editReason.value : null,
    note: elements.editNote.value.trim(),
    skipPerson: kind === "skip" && capabilities.includes("event_skip") && elements.editSkipPerson.checked,
  };
}

function renderEditPreview() {
  const draft = draftEditOverride();
  const dateKey = elements.editDate.value;
  if (!draft) {
    elements.editPreview.innerHTML = "";
    return;
  }
  const next = [...overrides.filter((o) => o.date !== dateKey), draft];
  const after = entryFor(dateKey, next);
  if (draft.kind === "skip") {
    elements.skipPersonHint.textContent = !capabilities.includes("event_skip")
      ? "Update the Apps Script to the latest version to skip the person who was due. Until then, this date pauses the rotation."
      : isFourthSaturday(parseDate(dateKey))
        ? "Nobody is due on a fourth Saturday, so nobody is skipped."
        : after.skippedPerson
          ? `${after.skippedPerson} was due and will be skipped. Everyone after moves up one Saturday.`
          : "The rotation pauses: whoever was due conducts the next Saturday instead.";
  }
  elements.editPreview.innerHTML = diffMarkup(scheduleDiff(dateKey, next), "No other dates change.");
}

function openEditor(dateKey) {
  const entry = entryFor(dateKey);
  const override = overrides.find((item) => item.date === dateKey);
  elements.editDate.value = dateKey;
  elements.editDateHeading.textContent = longLabel(dateKey);
  elements.editError.textContent = "";
  elements.editNote.value = override?.note?.startsWith("Switch:") ? "" : override?.note ?? "";

  const options = entry.kind === "assignment" ? switchOptions(dateKey) : [];
  fillSelect(elements.editSwitchDate, options, options[0]?.value);
  elements.editForm.querySelector('input[value="switch"]').disabled = options.length === 0;

  const kind = override?.kind ?? (entry.kind === "skip" ? "skip" : "assignment");
  elements.editForm.elements.kind.value = kind;
  elements.editPerson.value =
    override?.person ?? (entry.kind === "assignment" ? entry.person : PARTICIPANTS[0]);
  elements.editReason.value =
    override?.reason ?? (entry.kind === "skip" ? entry.reason : "convention");
  const canSkip = capabilities.includes("event_skip");
  elements.editSkipPerson.disabled = !canSkip;
  elements.editSkipPerson.checked =
    canSkip && (override?.kind === "skip" ? override.skipPerson === true : SKIP_PERSON_REASONS.has(elements.editReason.value));
  for (const option of elements.editPerson.options) {
    const away_ = isAway(option.value, dateKey, away);
    option.disabled = away_;
    option.textContent = away_ ? `${option.value} (away)` : option.value;
  }
  elements.resetDate.hidden = !override;
  elements.saveEdit.disabled = false;
  applyRoleToEditor(dateKey, override);
  updateEditorFields();
  elements.dialog.showModal();
}

// The group link only offers convention / assembly / CO visit, and can't touch editor changes.
function applyRoleToEditor(dateKey, override) {
  const isGroup = role === "group";
  for (const input of elements.editForm.querySelectorAll('input[name="kind"]')) {
    input.closest("label").hidden = isGroup && input.value !== "skip";
  }
  for (const option of elements.editReason.options) {
    const allowed = !isGroup || GROUP_REASONS.includes(option.value);
    option.hidden = !allowed;
    option.disabled = !allowed;
  }
  if (!isGroup) return;
  elements.editForm.elements.kind.value = "skip";
  if (!GROUP_REASONS.includes(elements.editReason.value)) {
    elements.editReason.value = "co_visit";
    elements.editSkipPerson.checked = capabilities.includes("event_skip");
  }
  elements.resetDate.hidden = !isGroupEvent(override);
  if (override && !isGroupEvent(override)) {
    elements.saveEdit.disabled = true;
    elements.editError.textContent = "This date was set by the editor. Ask James to change it.";
  }
}

function updateEditorFields() {
  const kind = elements.editForm.elements.kind.value;
  elements.switchField.hidden = kind !== "switch";
  elements.personField.hidden = kind !== "assignment";
  elements.reasonField.hidden = kind !== "skip";
  elements.skipPersonField.hidden = kind !== "skip";
  elements.saveEdit.textContent = kind === "switch" ? "Switch both dates" : "Save change";
  renderEditPreview();
}

async function saveSwitch(dateKey, otherDate, note) {
  const swap = buildSwap(dateKey, otherDate, overrides, rotations, logLabel, away);
  if (capabilities.includes("batch")) {
    const changeId = crypto.randomUUID();
    await postToBackend({
      action: "batch",
      items: swap.items,
      changeId,
      description: swap.description,
      explanation: note,
    });
    await confirmSaved(swap.items, [changeId]);
    return;
  }
  // Older Apps Script deployments only accept single-date saves.
  const changeIds = [];
  for (const [index, item] of swap.items.entries()) {
    const changeId = crypto.randomUUID();
    changeIds.push(changeId);
    await postToBackend({
      ...item,
      action: "save",
      changeId,
      description: `${swap.description} (part ${index + 1} of 2)`,
      explanation: note,
    });
  }
  await confirmSaved(swap.items, changeIds);
}

async function handleSave(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") return elements.dialog.close();
  elements.editError.textContent = "";
  const formData = new FormData(elements.editForm);
  const dateKey = formData.get("date");
  const kind = formData.get("kind");
  const note = String(formData.get("note") || "").trim();

  await withBusy(elements.saveEdit, async () => {
    try {
      if (kind === "switch") {
        await saveSwitch(dateKey, formData.get("switchDate"), note);
      } else {
        const payload = {
          date: dateKey,
          kind,
          person: kind === "assignment" ? formData.get("person") : null,
          reason: kind === "skip" ? formData.get("reason") : null,
          note,
          skipPerson: kind === "skip" && capabilities.includes("event_skip") && elements.editSkipPerson.checked,
        };
        if (kind === "assignment" && isAway(payload.person, dateKey, away)) {
          throw new Error(`${payload.person} is away on ${logLabel(dateKey)}.`);
        }
        const before = entryFor(dateKey);
        const after = entryFor(dateKey, [...overrides.filter((o) => o.date !== dateKey), payload]);
        const changeId = crypto.randomUUID();
        await postToBackend({
          ...payload,
          action: "save",
          changeId,
          description: describeScheduleChange(before, after, logLabel(dateKey)),
          explanation: note,
        });
        await confirmSaved([payload], [changeId]);
      }
      renderAll();
      elements.dialog.close();
    } catch (error) {
      elements.editError.textContent = error.message;
    }
  });
}

async function handleReset() {
  elements.editError.textContent = "";
  const date = elements.editDate.value;
  const before = entryFor(date);
  const after = entryFor(date, overrides.filter((item) => item.date !== date));
  const changeId = crypto.randomUUID();
  try {
    await postToBackend({
      action: "delete",
      date,
      changeId,
      description: describeScheduleChange(before, after, logLabel(date), true),
      explanation: "",
    });
    await loadOverrides();
    if (overrides.some((item) => item.date === date)) {
      throw new Error("The shared schedule did not confirm the reset.");
    }
    if (!recentChanges.some((change) => change.id === changeId)) {
      throw new Error("The change log did not confirm the reset.");
    }
    renderAll();
    elements.dialog.close();
  } catch (error) {
    elements.editError.textContent = error.message;
  }
}

// ---------- Request a switch ----------

function requestMode() {
  return elements.requestDialog.querySelector('input[name="reqmode"]:checked').value;
}

function openRequest(mode = "trade") {
  elements.reqError.textContent = "";
  elements.requestDialog.querySelector(`input[name="reqmode"][value="${mode}"]`).checked = true;
  fillSelect(elements.reqMe, PARTICIPANTS.map((p) => ({ value: p, label: p })), me || PARTICIPANTS[0]);
  const today = todayKey();
  for (const input of [elements.reqAwayStart, elements.reqAwayEnd]) input.min = today;
  if (!elements.reqAwayStart.value || elements.reqAwayStart.value < today) elements.reqAwayStart.value = today;
  if (!elements.reqAwayEnd.value || elements.reqAwayEnd.value < elements.reqAwayStart.value) {
    elements.reqAwayEnd.value = addDays(elements.reqAwayStart.value, 7);
  }
  refreshEventDates();
  refreshRequestDates();
  elements.requestDialog.showModal();
}

const REQUEST_TITLES = {
  trade: "Trade a Saturday",
  away: "Let the group know you'll be away",
  event: "Report a convention, assembly or CO visit",
};

function updateRequestMode() {
  const mode = requestMode();
  elements.reqTradeFields.hidden = mode !== "trade";
  elements.reqAwayFields.hidden = mode !== "away";
  elements.reqEventFields.hidden = mode !== "event";
  elements.reqTitle.textContent = REQUEST_TITLES[mode];
}

function setRequestLinks(message, subject) {
  elements.reqMessage.value = message;
  const encoded = encodeURIComponent(message);
  elements.reqSms.href = `sms:${REQUEST_CONTACT.sms}?&body=${encoded}`;
  elements.reqEmail.href = `mailto:${REQUEST_CONTACT.email}?subject=${encodeURIComponent(subject)}&body=${encoded}`;
}

function updateAwayRequestMessage() {
  const requester = elements.reqMe.value;
  const start = elements.reqAwayStart.value;
  const end = elements.reqAwayEnd.value;
  if (!start || !end || start > end) {
    elements.reqError.textContent = "Pick a first and last day, with the last day on or after the first.";
    elements.reqMessage.value = "";
    return;
  }
  elements.reqError.textContent = "";
  const turns = getUpcomingAssignments(addDays(start, -1), overrides, rotations, {
    away: away.filter((item) => item.person !== requester),
    person: requester,
    limit: 10,
    maxWeeks: 60,
  }).filter((entry) => entry.date <= end);
  const range = start === end ? longLabel(start) : `${longLabel(start)} through ${longLabel(end)}`;
  const impact = turns.length
    ? `That covers my turn on ${listFormatter.format(turns.map((entry) => longLabel(entry.date)))}.`
    : "I don't have a turn in that window, but please note it in case the schedule changes.";
  setRequestLinks(
    `Hi! I'll be away ${start === end ? "on" : "from"} ${range}. Could you mark me away on the conducting schedule? ${impact}` +
      `\n\n— ${requester}\n${SITE_URL}`,
    `Away from conducting: ${requester}`,
  );
}

function refreshRequestDates() {
  const requester = elements.reqMe.value;
  const upcoming = getUpcomingAssignments(todayKey(), overrides, rotations, { away, limit: 30 });
  const mine = upcoming.filter((entry) => entry.person === requester).slice(0, 6);
  fillSelect(elements.reqMyDate, mine.map((e) => ({ value: e.date, label: mediumLabel(e.date) })));
  refreshTheirDates(upcoming);
}

// Only offer trades where neither brother is away on the Saturday he'd take.
function refreshTheirDates(upcoming = getUpcomingAssignments(todayKey(), overrides, rotations, { away, limit: 30 })) {
  const requester = elements.reqMe.value;
  const myDate = elements.reqMyDate.value;
  const mine = myDate ? { date: myDate, person: requester } : null;
  const theirs = upcoming
    .filter((entry) => entry.person !== requester && (!mine || !swapConflict(mine, entry, away)))
    .slice(0, 16);
  fillSelect(
    elements.reqTheirDate,
    theirs.map((e) => ({ value: e.date, label: `${mediumLabel(e.date)} — ${e.person}` })),
  );
  updateRequestMessage();
}

function refreshEventDates() {
  const first = nextSaturdayKey(todayKey());
  const dates = Array.from({ length: 26 }, (_, i) => addDays(first, i * 7)).filter((d) => entryFor(d).kind === "assignment");
  const current = elements.reqEventDate.value;
  fillSelect(
    elements.reqEventDate,
    dates.map((d) => ({ value: d, label: `${mediumLabel(d)} — ${entryFor(d).person}` })),
    dates.includes(current) ? current : dates[0],
  );
}

function updateEventRequestMessage() {
  const requester = elements.reqMe.value;
  const dateKey = elements.reqEventDate.value;
  const reason = elements.reqEventReason.value;
  if (!dateKey) {
    elements.reqError.textContent = "No upcoming Saturdays are available.";
    elements.reqMessage.value = "";
    return;
  }
  elements.reqError.textContent = "";
  const label = reason === "other" ? "Special event" : SKIP_REASONS[reason];
  const phrase = reason === "other" ? "a special event" : `the ${label}`;
  const draft = { date: dateKey, kind: "skip", reason, note: "", skipPerson: SKIP_PERSON_REASONS.has(reason) };
  const next = [...overrides.filter((o) => o.date !== dateKey), draft];
  const event = entryFor(dateKey, next);
  const following = getUpcomingAssignments(addDays(dateKey, 1), next, rotations, { away, limit: 1 })[0];
  const impact = event.skippedPerson
    ? `${event.skippedPerson} was due and would be skipped, so ${following?.person ?? "the next brother"} would conduct ${following ? longLabel(following.date) : "the following Saturday"}.`
    : `${entryFor(dateKey).person} was due and would conduct the next Saturday instead.`;
  elements.reqEventImpact.textContent = impact;
  setRequestLinks(
    `Hi! ${longLabel(dateKey)} is ${phrase}, so there's no conducting that day. Could you mark it on the conducting schedule? ${impact}` +
      `\n\n— ${requester}\n${SITE_URL}`,
    `${label} on ${mediumLabel(dateKey)}: no conducting`,
  );
}

function updateRequestMessage() {
  updateRequestMode();
  if (requestMode() === "away") return updateAwayRequestMessage();
  if (requestMode() === "event") return updateEventRequestMessage();
  const requester = elements.reqMe.value;
  const myDate = elements.reqMyDate.value;
  const theirDate = elements.reqTheirDate.value;
  const ready = Boolean(myDate && theirDate);
  elements.reqError.textContent = ready ? "" : "No upcoming dates are available to trade.";
  if (!ready) {
    elements.reqMessage.value = "";
    return;
  }
  const other = entryFor(theirDate).person;
  const agreed = elements.reqAgreed.checked ? ` ${other} and I have already agreed.` : "";
  const message =
    `Hi! Could you switch my FSG conducting date? I'm scheduled for ${longLabel(myDate)} ` +
    `and would like to trade with ${other} on ${longLabel(theirDate)}.${agreed}` +
    `\n\n— ${requester}\n${SITE_URL}`;
  setRequestLinks(message, `Conducting switch: ${requester} ↔ ${other}`);
}

async function copyRequest() {
  try {
    await navigator.clipboard.writeText(elements.reqMessage.value);
    elements.reqCopy.textContent = "Copied ✓";
  } catch {
    elements.reqMessage.select();
    elements.reqCopy.textContent = "Press ⌘/Ctrl + C";
  }
  window.setTimeout(() => (elements.reqCopy.textContent = "Copy message"), 2000);
}

// ---------- Calendar download ----------

function downloadIcs() {
  if (!me) return;
  const entries = getUpcomingAssignments(todayKey(), overrides, rotations, { away,
    person: me,
    limit: 60,
    maxWeeks: 53,
  });
  const blob = new Blob([buildIcs(entries, { person: me })], { type: "text/calendar" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `fsg-conducting-${slug(me)}.ics`;
  link.click();
  URL.revokeObjectURL(link.href);
  setStatus(`Downloaded ${entries.length} date${entries.length === 1 ? "" : "s"} for ${me}. Download again after any switch.`);
}

// ---------- Rotation editor ----------

let draftOrder = [];

function openRotationEditor() {
  elements.rotError.textContent = "";
  const supported = capabilities.includes("rotation");
  elements.rotWarning.hidden = supported;
  elements.rotSave.disabled = !supported;
  const first = nextSaturdayKey(addDays(todayKey(), 1));
  const starts = Array.from({ length: 20 }, (_, i) => addDays(first, i * 7));
  fillSelect(elements.rotStart, starts.map((d) => ({ value: d, label: mediumLabel(d) })), first);
  draftOrder = [...getRotationFor(first, rotations).order];
  renderRotationDraft();
  elements.rotationDialog.showModal();
}

function moveDraft(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= draftOrder.length) return;
  [draftOrder[index], draftOrder[target]] = [draftOrder[target], draftOrder[index]];
  renderRotationDraft();
}

function previewRotations() {
  return mergeRotations(rotations, [{ start: elements.rotStart.value, order: draftOrder }]);
}

function renderRotationDraft() {
  elements.rotOrder.replaceChildren(
    ...draftOrder.map((person, index) => {
      const item = document.createElement("li");
      item.innerHTML = `
        <span class="dot dot-${slug(person)}"></span><span class="rot-name">${escapeHtml(person)}</span>
        <button type="button" class="icon-button small" aria-label="Move ${escapeHtml(person)} up" ${index === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="icon-button small" aria-label="Move ${escapeHtml(person)} down" ${index === draftOrder.length - 1 ? "disabled" : ""}>↓</button>
      `;
      const [up, down] = item.querySelectorAll("button");
      up.addEventListener("click", () => moveDraft(index, -1));
      down.addEventListener("click", () => moveDraft(index, 1));
      return item;
    }),
  );
  const preview = getUpcomingAssignments(elements.rotStart.value, overrides, previewRotations(), { away, limit: 5 });
  elements.rotPreview.textContent =
    "Preview: " + preview.map((e) => `${mediumLabel(e.date)} ${e.person}`).join(" · ");
}

async function saveRotation(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") return elements.rotationDialog.close();
  elements.rotError.textContent = "";
  if (!isValidRotationOrder(draftOrder)) {
    elements.rotError.textContent = "Every conductor must appear exactly once.";
    return;
  }
  const start = elements.rotStart.value;
  const changeId = crypto.randomUUID();
  await withBusy(elements.rotSave, async () => {
    try {
      await postToBackend({
        action: "rotation",
        date: start,
        order: draftOrder,
        changeId,
        description: `Rotation changed starting ${logLabel(start)}: ${draftOrder.join(" → ")}.`,
        explanation: "",
      });
      await loadOverrides();
      const saved = rotations.find((r) => r.start === start);
      if (!saved || saved.order.join() !== draftOrder.join()) {
        throw new Error("The shared schedule did not confirm the new rotation.");
      }
      renderAll();
      elements.rotationDialog.close();
    } catch (error) {
      elements.rotError.textContent = error.message;
    }
  });
}

// ---------- Vacation mode (editor) ----------

function openAwayEditor() {
  elements.awayError.textContent = "";
  const supported = capabilities.includes("away");
  elements.awayWarning.hidden = supported;
  elements.awaySave.disabled = !supported;
  fillSelect(elements.awayPerson, PARTICIPANTS.map((p) => ({ value: p, label: p })), me || PARTICIPANTS[0]);
  const today = todayKey();
  elements.awayStart.min = today;
  elements.awayEnd.min = today;
  elements.awayStart.value = today;
  elements.awayEnd.value = addDays(today, 13);
  elements.awayNote.value = "";
  renderAwayPreview();
  elements.awayDialog.showModal();
}

function draftAway() {
  return {
    id: crypto.randomUUID(),
    person: elements.awayPerson.value,
    start: elements.awayStart.value,
    end: elements.awayEnd.value,
    note: elements.awayNote.value.trim(),
  };
}

function awayImpact(nextAway) {
  const from = nextSaturdayKey(elements.awayStart.value || todayKey());
  const changes = [];
  let dateKey = from;
  for (let week = 0; week < 40 && changes.length < 8; week += 1) {
    const before = entryFor(dateKey);
    const after = entryFor(dateKey, overrides, nextAway);
    if (before.kind === "assignment" && after.kind === "assignment" && before.person !== after.person) {
      changes.push({ date: dateKey, from: before.person, to: after.person });
    }
    dateKey = addDays(dateKey, 7);
  }
  return changes;
}

function renderAwayPreview() {
  const draft = draftAway();
  elements.awayEnd.min = draft.start || todayKey();
  if (!draft.start || !draft.end || draft.start > draft.end) {
    elements.awayPreview.textContent = "Pick a first and last day.";
    return;
  }
  const changes = awayImpact(mergeAway(away, [draft]));
  if (!changes.length) {
    elements.awayPreview.innerHTML = `<p class="form-hint">${escapeHtml(draft.person)} has no turn in that window, so no dates change.</p>`;
    return;
  }
  elements.awayPreview.innerHTML = `
    <p class="field-label">These dates will change</p>
    <p class="form-hint">Everyone after ${escapeHtml(draft.person)} moves up one, so later dates shift too.</p>
    <ul>${changes
      .map((c) => `<li><strong>${escapeHtml(mediumLabel(c.date))}</strong> · ${escapeHtml(c.from)} → ${escapeHtml(c.to)}</li>`)
      .join("")}</ul>`;
}

function describeAway(item) {
  const range = item.start === item.end ? logLabel(item.start) : `${logLabel(item.start)} – ${logLabel(item.end)}`;
  return `${item.person} marked away: ${range}.`;
}

async function saveAway(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") return elements.awayDialog.close();
  elements.awayError.textContent = "";
  const item = draftAway();
  if (!item.start || !item.end || item.start > item.end) {
    elements.awayError.textContent = "The last day must be on or after the first day.";
    return;
  }
  const changeId = crypto.randomUUID();
  await withBusy(elements.awaySave, async () => {
    try {
      await postToBackend({
        action: "away_add",
        away: item,
        changeId,
        description: describeAway(item),
        explanation: item.note,
      });
      await loadOverrides();
      if (!away.some((saved) => saved.id === item.id)) {
        throw new Error("The shared schedule did not confirm the away time.");
      }
      renderAll();
      elements.awayDialog.close();
    } catch (error) {
      elements.awayError.textContent = error.message;
    }
  });
}

async function removeAway(item, button) {
  if (!window.confirm(`Remove ${item.person}'s away time (${awayRangeLabel(item)})? Their turns return to the normal rotation.`)) return;
  const changeId = crypto.randomUUID();
  await withBusy(button, async () => {
    try {
      await postToBackend({
        action: "away_delete",
        id: item.id,
        date: item.start,
        changeId,
        description: `${item.person}'s away time removed: ${item.start === item.end ? logLabel(item.start) : `${logLabel(item.start)} – ${logLabel(item.end)}`}.`,
        explanation: "",
      });
      await loadOverrides();
      if (away.some((saved) => saved.id === item.id)) {
        throw new Error("The shared schedule did not confirm the removal.");
      }
      renderAll();
    } catch (error) {
      setStatus(error.message, true);
    }
  });
}

// ---------- Init ----------

function changeMonth(offset) {
  visibleMonth = new Date(
    Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + offset, 1),
  );
  renderCalendar();
}

function applyRole() {
  const isEditor = role === "editor";
  elements.editorBadge.hidden = !role;
  elements.editorBadge.textContent = isEditor ? "Editor mode" : "Group access";
  elements.editorHelp.hidden = !isEditor;
  elements.groupHelp.hidden = role !== "group";
  elements.openRotation.hidden = !isEditor;
  elements.openAwayEditor.hidden = !role;
  elements.openUnlock.hidden = Boolean(role);
  document.body.classList.toggle("is-editor", Boolean(role));
}

// ---------- Group code (unlock marking on the normal link) ----------

function openUnlock() {
  elements.unlockError.textContent = "";
  elements.unlockCode.value = "";
  elements.unlockDialog.showModal();
}

async function submitUnlock(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") return elements.unlockDialog.close();
  const code = elements.unlockCode.value.trim();
  elements.unlockError.textContent = "";
  if (!code) {
    elements.unlockError.textContent = "Enter the group code.";
    return;
  }
  await withBusy(elements.unlockSave, async () => {
    try {
      const result = await loadScheduleJsonp(`action=role&token=${encodeURIComponent(code)}`);
      if (result.role === "group") {
        localStorage.setItem(GROUP_TOKEN_KEY, code);
      } else if (result.role === "editor") {
        sessionStorage.setItem("fsg-editor-token", code);
      } else {
        throw new Error("That code didn't work. Check it with James.");
      }
      ({ token: editorToken, role } = getAccess());
      applyRole();
      renderAll();
      elements.unlockDialog.close();
      setStatus(role === "editor" ? "Editor mode is on." : "You can now mark events and away time. Tap a Saturday to start.");
    } catch (error) {
      elements.unlockError.textContent = error.message;
    }
  });
}

function lockDevice() {
  localStorage.removeItem(GROUP_TOKEN_KEY);
  sessionStorage.removeItem("fsg-editor-token");
  editorToken = "";
  role = "";
  applyRole();
  renderAll();
  setStatus("Marking is turned off on this device.");
}

async function init() {
  ({ token: editorToken, role } = getAccess());
  applyRole();
  elements.openUnlock.addEventListener("click", openUnlock);
  elements.unlockForm.addEventListener("submit", submitUnlock);
  elements.lockDevice.addEventListener("click", lockDevice);
  elements.changesToggle.addEventListener("click", () => {
    showAllChanges = !showAllChanges;
    renderRecentChanges();
  });
  // Pick up edits made by others when someone returns to an open tab.
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible" || Date.now() - lastLoadedAt < 60000) return;
    if (document.querySelector("dialog[open]")) return;
    try {
      await loadOverrides();
      renderAll();
    } catch {
      renderLastUpdated();
    }
  });

  renderHeader();
  fillSelect(elements.editPerson, PARTICIPANTS.map((p) => ({ value: p, label: p })));
  for (const participant of PARTICIPANTS) {
    elements.meSelect.append(new Option(participant, participant));
  }
  elements.meSelect.value = me;

  elements.meSelect.addEventListener("change", () => {
    me = elements.meSelect.value;
    if (me) localStorage.setItem(ME_KEY, me);
    else localStorage.removeItem(ME_KEY);
    renderAll();
  });
  $("#previous-month").addEventListener("click", () => changeMonth(-1));
  $("#next-month").addEventListener("click", () => changeMonth(1));
  $("#today").addEventListener("click", () => {
    const today = new Date();
    visibleMonth = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1));
    renderCalendar();
  });
  elements.jumpNext.addEventListener("click", () => jumpToDate(elements.jumpNext.dataset.date));
  elements.editForm.addEventListener("change", (event) => {
    if (event.target === elements.editReason && capabilities.includes("event_skip")) {
      elements.editSkipPerson.checked = SKIP_PERSON_REASONS.has(elements.editReason.value);
    }
    updateEditorFields();
  });
  elements.editNote.addEventListener("input", renderEditPreview);
  elements.editForm.addEventListener("submit", handleSave);
  elements.resetDate.addEventListener("click", handleReset);
  $("#open-request").addEventListener("click", () => openRequest("trade"));
  $("#open-away-request").addEventListener("click", () => openRequest("away"));
  for (const input of elements.requestDialog.querySelectorAll('input[name="reqmode"]')) {
    input.addEventListener("change", refreshRequestDates);
  }
  for (const input of [elements.reqAwayStart, elements.reqAwayEnd]) {
    input.addEventListener("change", updateRequestMessage);
  }
  elements.openAwayEditor.addEventListener("click", openAwayEditor);
  elements.awayForm.addEventListener("input", renderAwayPreview);
  elements.awayForm.addEventListener("change", renderAwayPreview);
  elements.awayForm.addEventListener("submit", saveAway);
  elements.reqMe.addEventListener("change", refreshRequestDates);
  elements.reqMyDate.addEventListener("change", () => refreshTheirDates());
  for (const input of [elements.reqTheirDate, elements.reqAgreed, elements.reqEventDate, elements.reqEventReason]) {
    input.addEventListener("change", updateRequestMessage);
  }
  elements.reqCopy.addEventListener("click", copyRequest);
  elements.downloadIcs.addEventListener("click", downloadIcs);
  elements.openRotation.addEventListener("click", openRotationEditor);
  elements.rotStart.addEventListener("change", renderRotationDraft);
  elements.rotationForm.addEventListener("submit", saveRotation);

  renderAll();
  try {
    await loadOverrides();
  } catch (error) {
    setStatus(
      `Shared updates are temporarily unavailable. Showing the base rotation. ${error.message}`,
      true,
    );
  }
  renderAll();
}

init();
