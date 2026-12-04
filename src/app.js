import { REQUEST_CONTACT, SCHEDULE_API_URL, SITE_URL } from "./config.js?v=5";
import {
  DEFAULT_ROTATIONS,
  PARTICIPANTS,
  addDays,
  buildIcs,
  buildSwap,
  dedupeChanges,
  describeScheduleChange,
  getNextAssignment,
  getRotationFor,
  getSaturdaysInMonth,
  getScheduleEntry,
  getUpcomingAssignments,
  isSwitched,
  isValidRotationOrder,
  mergeRotations,
  nextSaturdayKey,
  parseDate,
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
let capabilities = [];
let recentChanges = [];
let editorToken = "";
let me = localStorage.getItem(ME_KEY) || "";
if (!PARTICIPANTS.includes(me)) me = "";

const entryFor = (dateKey, list = overrides) => getScheduleEntry(dateKey, list, rotations);
const longLabel = (dateKey) => longDateFormatter.format(parseDate(dateKey));
const logLabel = (dateKey) => longLabel(dateKey).replace(/^Saturday, /, "");
const mediumLabel = (dateKey) => mediumDateFormatter.format(parseDate(dateKey));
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

function getEditorToken() {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const tokenFromUrl = fragment.get("edit");
  if (tokenFromUrl) {
    sessionStorage.setItem("fsg-editor-token", tokenFromUrl);
    history.replaceState(null, "", `${location.pathname}${location.search}`);
  }
  return tokenFromUrl || sessionStorage.getItem("fsg-editor-token") || "";
}

// ---------- Data loading ----------

function loadScheduleJsonp() {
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
    script.src = `${SCHEDULE_API_URL}?action=list&callback=${callbackName}`;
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
  }));
  rotations = mergeRotations(DEFAULT_ROTATIONS, Array.isArray(result.rotations) ? result.rotations : []);
  capabilities = Array.isArray(result.capabilities) ? result.capabilities : [];
  recentChanges = Array.isArray(result.changes) ? result.changes : [];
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
    return `<span class="assignment is-skip">No conducting · ${escapeHtml(entry.label)}</span>${note}`;
  }
  const switched = isSwitched(entry)
    ? `<span class="swap-badge" title="Switched date">⇄ was ${escapeHtml(entry.calculatedPerson)}</span>`
    : "";
  const mine = me && entry.person === me ? '<span class="you-tag">You</span>' : "";
  const showNote = entry.note && !entry.note.startsWith("Switch:");
  const note = showNote ? `<span class="note">${escapeHtml(entry.note)}</span>` : "";
  return `<span class="assignment person-${slug(entry.person)}">${escapeHtml(entry.person)}</span>
    <span class="entry-meta">${mine}${switched}${note}</span>`;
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
  elements.legendHeading.textContent = current.order.join(" → ");
  const future = rotations.find((rotation) => rotation.start > nextSaturdayKey(todayKey()));
  elements.rotationUpcoming.hidden = !future;
  if (future) {
    elements.rotationUpcoming.textContent = `Changes on ${mediumLabel(nextSaturdayKey(future.start))} to ${future.order.join(" → ")}.`;
  }
}

function renderNext() {
  const today = todayKey();
  const groupNext = getNextAssignment(today, overrides, rotations);
  let target = groupNext;

  if (me) {
    const [mine] = getUpcomingAssignments(today, overrides, rotations, { person: me, limit: 1 });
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
  const nextKey = getNextAssignment(today, overrides, rotations).date;
  const canEdit = Boolean(editorToken);
  elements.monthHeading.textContent = monthFormatter.format(visibleMonth);
  elements.calendarGrid.replaceChildren();
  const monthOverrides = [];

  for (const dateKey of getSaturdaysInMonth(year, month)) {
    const entry = entryFor(dateKey);
    if (entry.source === "override") monthOverrides.push(entry);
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
        ? `No conducting — ${entry.label}`
        : isSwitched(entry)
          ? `${entry.person} (switched with ${entry.calculatedPerson})`
          : entry.person;
      return `<li><strong>${escapeHtml(mediumLabel(entry.date))}</strong> · ${escapeHtml(what)}</li>`;
    });
    elements.monthChanges.innerHTML = `<p class="eyebrow">Changes this month</p><ul>${items.join("")}</ul>`;
  }
}

function renderUpcoming() {
  const entries = getUpcomingAssignments(todayKey(), overrides, rotations, { limit: 8 });
  elements.upcomingList.replaceChildren(
    ...entries.map((entry) => {
      const item = document.createElement("li");
      item.className = "upcoming-item";
      item.classList.toggle("is-mine", Boolean(me) && entry.person === me);
      item.innerHTML = `
        <span class="upcoming-date">${escapeHtml(mediumLabel(entry.date))}</span>
        <span class="assignment person-${slug(entry.person)}">${escapeHtml(entry.person)}</span>
        <span class="upcoming-meta">${isSwitched(entry) ? '<span class="swap-badge">⇄ switched</span>' : ""}${escapeHtml(countdownLabel(entry.date))}</span>
      `;
      return item;
    }),
  );
}

function renderRecentChanges() {
  elements.changesList.replaceChildren();
  const changes = dedupeChanges(recentChanges);
  if (!changes.length) {
    const empty = document.createElement("li");
    empty.className = "changes-empty";
    empty.textContent = "No schedule changes have been recorded yet.";
    elements.changesList.append(empty);
    return;
  }

  for (const change of changes) {
    const item = document.createElement("li");
    item.className = "change-item";
    const timestamp = new Date(change.timestamp);
    const timeLabel = Number.isNaN(timestamp.getTime())
      ? change.timestamp
      : timestamp.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    item.innerHTML = `
      <p>${escapeHtml(change.description)}</p>
      ${change.explanation ? `<span>${escapeHtml(change.explanation)}</span>` : ""}
      <time datetime="${escapeHtml(change.timestamp)}">${escapeHtml(timeLabel)}</time>
    `;
    elements.changesList.append(item);
  }
}

function renderAll() {
  renderLegend();
  renderNext();
  renderCalendar();
  renderUpcoming();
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
  await fetch(SCHEDULE_API_URL, {
    method: "POST",
    mode: "no-cors",
    body: JSON.stringify({ ...body, editorToken }),
  });
  await new Promise((resolve) => window.setTimeout(resolve, 800));
}

function overrideMatches(saved, expected) {
  return (
    saved &&
    saved.kind === expected.kind &&
    (saved.person || null) === (expected.person || null) &&
    (saved.reason || null) === (expected.reason || null) &&
    saved.note === expected.note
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
  return getUpcomingAssignments(addDays(start, -1), overrides, rotations, { limit: 30 })
    .filter((other) => other.date !== dateKey && other.person !== entry.person)
    .map((other) => ({ value: other.date, label: `${mediumLabel(other.date)} — ${other.person}` }));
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
  elements.resetDate.hidden = !override;
  updateEditorFields();
  elements.dialog.showModal();
}

function updateEditorFields() {
  const kind = elements.editForm.elements.kind.value;
  elements.switchField.hidden = kind !== "switch";
  elements.personField.hidden = kind !== "assignment";
  elements.reasonField.hidden = kind !== "skip";
  elements.saveEdit.textContent = kind === "switch" ? "Switch both dates" : "Save change";
}

async function saveSwitch(dateKey, otherDate, note) {
  const swap = buildSwap(dateKey, otherDate, overrides, rotations, logLabel);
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
        };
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

function openRequest() {
  elements.reqError.textContent = "";
  fillSelect(elements.reqMe, PARTICIPANTS.map((p) => ({ value: p, label: p })), me || PARTICIPANTS[0]);
  refreshRequestDates();
  elements.requestDialog.showModal();
}

function refreshRequestDates() {
  const requester = elements.reqMe.value;
  const upcoming = getUpcomingAssignments(todayKey(), overrides, rotations, { limit: 30 });
  const mine = upcoming.filter((entry) => entry.person === requester).slice(0, 6);
  const theirs = upcoming.filter((entry) => entry.person !== requester).slice(0, 16);
  fillSelect(elements.reqMyDate, mine.map((e) => ({ value: e.date, label: mediumLabel(e.date) })));
  fillSelect(
    elements.reqTheirDate,
    theirs.map((e) => ({ value: e.date, label: `${mediumLabel(e.date)} — ${e.person}`, person: e.person })),
  );
  updateRequestMessage();
}

function updateRequestMessage() {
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
  elements.reqMessage.value = message;
  const encoded = encodeURIComponent(message);
  elements.reqSms.href = `sms:${REQUEST_CONTACT.sms}?&body=${encoded}`;
  elements.reqEmail.href =
    `mailto:${REQUEST_CONTACT.email}?subject=${encodeURIComponent(`Conducting switch: ${requester} ↔ ${other}`)}&body=${encoded}`;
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
  const entries = getUpcomingAssignments(todayKey(), overrides, rotations, {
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
  const preview = getUpcomingAssignments(elements.rotStart.value, overrides, previewRotations(), { limit: 5 });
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

// ---------- Init ----------

function changeMonth(offset) {
  visibleMonth = new Date(
    Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + offset, 1),
  );
  renderCalendar();
}

async function init() {
  editorToken = getEditorToken();
  const isEditor = Boolean(editorToken);
  elements.editorBadge.hidden = !isEditor;
  elements.editorHelp.hidden = !isEditor;
  elements.openRotation.hidden = !isEditor;
  document.body.classList.toggle("is-editor", isEditor);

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
  elements.editForm.addEventListener("change", updateEditorFields);
  elements.editForm.addEventListener("submit", handleSave);
  elements.resetDate.addEventListener("click", handleReset);
  $("#open-request").addEventListener("click", openRequest);
  elements.reqMe.addEventListener("change", refreshRequestDates);
  for (const input of [elements.reqMyDate, elements.reqTheirDate, elements.reqAgreed]) {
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
