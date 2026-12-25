// What has changed since the bank was loaded or saved: the count beside the bank, a mark and a revert
// on each changed setting, and unsavedEdits (index.js), which every warning about losing changes reads.
//
// The minichord can't be asked what a bank holds without loading it. But a load, a save and a reset each
// end with a report of the live settings, which then are what the bank holds, so that report is kept to
// compare with. On connecting there is none: the first report is kept all the same, to count changes
// from, and the page says the saved state isn't known.
//
// The knobs' second functions aren't counted: the minichord keeps where they were turned (4 to 6), but
// doesn't report it as they move. Neither are locked settings, which it keeps as soon as they change.

const unsaved = {
  values: null,         // the settings to compare with, by address; null while there are none
  known: false,         // whether they are what the bank holds, or only how things were on connecting
  doubt: new Set(),     // locked as the bank loaded, so what the bank itself holds there didn't show
  waiting: "connected", // what the next report follows: "connected", "loaded" or "saved"; null when it is none of them
  since: 0,             // when that wait began
  taken: 0,             // when `values` came in
  edits: 0,             // changes made from the page, counted to tell whether there was one since
  editsTaken: 0,        // that count when `values` came in, or when the wait began
  asked: null,          // that count when another report was asked for, to see a change the last one missed
  tapped: new Map(),    // held by an engaged double tap: address -> the value it put there
  carried: null,        // the changes there were as the minichord went, for when it is back
  changed: new Map(),   // what differs now: see changesNow
  painted: "",
};
const UNSAVED_SETTLE = 600;      // ms: a report asked for just before a load can come in just ahead of the load's own
const UNSAVED_SAVE_WAIT = 3000;  // ms: how long a save's own report is waited for
const DOUBLE_TAPS = [[200, 201], [209, 210], [211, 212]];   // each pair's target and value
const RHYTHM_STEPS = 16;

// The settings that count: not the actions, the knobs' positions and the volumes the knobs set, which are
// hidden or have no control of their own
let countedSettings = null;
function countedParams() {
  if (countedSettings || !parameters) return countedSettings || new Map();
  countedSettings = new Map();
  for (const group of Object.keys(parameters)) {
    if (group === "sysex_name_map") continue;
    for (const p of parameters[group]) {
      const a = p.sysex_adress;
      if (a > 7 && (group !== "hidden" || isNameAddress(a))) countedSettings.set(a, p);
    }
  }
  return countedSettings;
}

// the preset's name is one change, however many letters, and so is the rhythm pattern
function changeKey(a) {
  if (isNameAddress(a)) return "name";
  if (a >= BASE_ADDRESS_RHYTHM && a < BASE_ADDRESS_RHYTHM + RHYTHM_STEPS) return "pattern";
  return a;
}

// what differs now: for each change its addresses, with the value each had
function changesNow() {
  const changes = new Map();
  if (!unsaved.values) return changes;
  for (const a of countedParams().keys()) {
    const now = currentValues[a], was = unsaved.values[a];
    if (now === undefined || Math.round(now) === was || controller.leavesAlone(a)) continue;
    if (unsaved.tapped.get(a) === now) continue;   // a save leaves an engaged double tap out
    const key = changeKey(a);
    if (!changes.has(key)) changes.set(key, { sure: unsaved.known, addresses: [] });
    const change = changes.get(key);
    change.addresses.push([a, was]);
    if (was === undefined || unsaved.doubt.has(a)) change.sure = false;
  }
  return changes;
}

// Work it out again: after any change here, and any report from the minichord
function refreshUnsaved() {
  unsaved.changed = changesNow();
  // between a load and its report there is nothing to compare with: a change made then is taken as one
  if (unsaved.values) unsavedEdits = unsaved.changed.size > 0;
  if (!unsavedEdits) handEdits = false;
  paintUnsaved();
}

// a change made from the page (markEdited)
function unsavedChange() {
  unsaved.edits++;
  if (!unsaved.values) unsavedEdits = true;
  refreshUnsaved();
}

// The page has just loaded, saved or reset a bank: its report will be what the bank holds. After a save
// the live settings already are, so there is something to compare with meanwhile.
function unsavedClean(how) {
  unsaved.waiting = how;
  unsaved.since = Date.now();
  unsaved.editsTaken = unsaved.edits;
  unsaved.values = how === "saved" ? copyOfLive() : null;
  unsaved.known = how === "saved";
  unsaved.doubt = new Set();
  unsaved.carried = null;
  unsaved.tapped.clear();
  unsavedEdits = handEdits = false;
  refreshUnsaved();
}

function copyOfLive() {
  const values = {};
  for (const [a, v] of Object.entries(currentValues)) values[a] = Math.round(v);
  return values;
}

// The minichord has gone. On its own it may save what is live, or drop it, so nothing is known once it is
// back; but what was unsaved, and is still there then, is still worth a warning.
function unsavedLost() {
  if (unsaved.values) {
    const entries = [...unsaved.changed.values()].flatMap(change => change.addresses)
      .filter(([, was]) => was !== undefined).map(([a, was]) => [a, was, currentValues[a]]);
    unsaved.carried = entries.length ? { bank: currentBankNumber, entries } : null;
  }
  unsaved.values = null;
  unsaved.known = false;
  unsaved.waiting = "connected";
  unsaved.asked = null;
  unsaved.tapped.clear();
  unsaved.changed = new Map();
  paintUnsaved();
}

// A report has come in, and currentValues holds it. `before` is what the page had, `newBank` whether the
// minichord was on another bank then.
function unsavedReport(bank, newBank, before) {
  const { waiting } = unsaved;
  const now = Date.now();
  const late = waiting === "saved" && now - unsaved.since > UNSAVED_SAVE_WAIT;   // a save's report that never came
  const settling = !waiting && unsaved.asked === null && now - unsaved.taken < UNSAVED_SETTLE && unsaved.edits === unsaved.editsTaken;
  if ((waiting && !late) || newBank || settling || !unsaved.values) {
    if (waiting || newBank) {
      // its own buttons load a bank too, and report it
      const how = waiting && !late ? waiting : "loaded";
      unsaved.known = how !== "connected";
      unsaved.doubt = new Set(how === "loaded" ? controller.locks : []);
    }
    takeReport(bank);
    // a change made since the page asked was sent too late to be in it: another report shows it
    if (waiting && unsaved.edits !== unsaved.editsTaken) askAgain();
    unsaved.taken = now;
    unsaved.editsTaken = unsaved.edits;
  } else {
    followDoubleTap(before);
    if (unsaved.asked !== null && unsaved.asked !== unsaved.edits) askAgain();
    else unsaved.asked = null;
    // page 1 missing from the report kept, and here now
    for (const a of countedParams().keys()) {
      if (unsaved.values[a] === undefined && before[a] === undefined && currentValues[a] !== undefined) unsaved.values[a] = currentValues[a];
    }
  }
  unsaved.waiting = null;
  refreshUnsaved();
}

function takeReport(bank) {
  unsaved.values = copyOfLive();
  unsaved.tapped.clear();
  if (unsaved.known) unsaved.carried = null;
  else if (unsaved.carried && unsaved.carried.bank === bank) {
    for (const [a, was, live] of unsaved.carried.entries) if (currentValues[a] === live) unsaved.values[a] = was;
  }
}

function askAgain() {
  unsaved.asked = unsaved.edits;
  controller.requestCurrentData();
}

// A double tap swaps a setting's value till the next one, and the minichord reports it as any other change.
// A setting that has just gone to a double tap's own value is held by it.
function followDoubleTap(before) {
  for (const [a, value] of unsaved.tapped) if (currentValues[a] !== value) unsaved.tapped.delete(a);
  for (const [control, valueAt] of DOUBLE_TAPS) {
    const a = currentValues[control], p = countedParams().get(a);
    if (!p || before[a] === currentValues[a]) continue;
    const scale = getFloatMultiplier(p);
    const value = Math.max(Math.round(p.min_value * scale), Math.min(Math.round(p.max_value * scale), currentValues[valueAt]));
    if (currentValues[a] === value) unsaved.tapped.set(a, value);
    // engaged already on connecting, and let go now: this is the setting itself
    else if (!unsaved.known && before[a] === value && unsaved.values[a] === value) unsaved.values[a] = currentValues[a];
  }
}

// ---- what the page shows ----

// beside the bank: "" when nothing differs from what the bank holds. That isn't said to be saved, as a
// knob's second function may have been turned.
function unsavedText() {
  const n = unsaved.changed.size;
  if (!unsaved.values) return unsavedEdits ? "unsaved changes" : "";
  if (unsaved.known) return n ? `${n} unsaved` : "";
  if (!n) return "saved state unknown";
  const changes = n === 1 ? "1 change" : `${n} changes`;
  return unsaved.carried ? `${changes}, maybe not saved` : `${changes} since connecting`;
}

function unsavedExplained() {
  const n = unsaved.changed.size, bank = `bank ${currentBankNumber + 1}`, parts = [];
  if (!unsaved.known) {
    parts.push(`The minichord can't say whether ${bank} holds what you hear now. Loading a bank or saving to one settles it.`);
    if (n) parts.push(n === 1 ? "One setting has changed that may not be saved." : `${n} settings have changed that may not be saved.`);
  } else if (n) {
    parts.push((n === 1 ? "One setting differs" : `${n} settings differ`) + ` from what ${bank} holds. Save to keep ${n === 1 ? "it" : "them"}.`);
  }
  if (n) parts.push("Each has a revert button under it:");
  parts.push("Not counted: the knobs' second functions (a knob turned with ♯ held), which the minichord doesn't report as they move." +
    (controller.has_locks ? " Nor are locked settings, which it keeps as soon as they change." : ""));
  return parts;
}

// a value as its control shows it
function savedText(a, value) {
  const p = countedParams().get(a);
  if (p.follows_target != null) {
    const target = findParameterBySysex(unsaved.values[p.follows_target]);
    if (target && target.follows_target == null) return valueText(target.sysex_adress, value);
  }
  if (p.ui_type === "cents") return `${((value - 1000) / 10).toFixed(1)} cents`;
  if (p.ui_type === "degrees" || p.ui_type === "steps") {
    const on = [...document.querySelectorAll(`#param-${a} .degree-box`)].filter(box => value & (1 << parseInt(box.dataset.bit)))
      .map(box => box.closest(".degree")?.textContent.trim()).filter(Boolean);
    return on.length ? on.join(" ") : "none";
  }
  return valueText(a, value);
}

function changeText(key, change) {
  if (key === "pattern") return change.sure ? "the pattern differs from the saved one" : "the pattern has changed";
  if (key === "name") {
    const name = presetName(Object.assign({}, currentValues, Object.fromEntries(change.addresses)));
    return `${change.sure ? "saved" : "was"}: ${name || "no name"}`;
  }
  const [[a, was]] = change.addresses;
  return was === undefined ? "changed" : `${change.sure ? "saved" : "was"}: ${savedText(a, was)}`;
}

// ---- where a setting is on the page ----

function changeControl(key) {
  return document.getElementById(key === "name" ? "preset-name" : key === "pattern" ? "rhythm-checkbox-0-0" : `param-${key}`);
}
function changeTitle(key) {
  return key === "name" ? "the name" : key === "pattern" ? "the rhythm pattern" : countedParams().get(key).name;
}
// The sheet a changed setting is in, by its title. What the drawing's controls do is set in a sheet of its
// own, the setting's row being hidden unless every setting is shown (controls.js).
function changePlace(key) {
  if (key === "name") return "name";
  const control = changeControl(key);
  if (!everyOn() && control?.closest(".every-only") && CONTROL_OF[key]) return controlName(CONTROL_OF[key]);
  return control?.closest("[popover]")?.querySelector("h2")?.textContent || "controls";
}
function showChange(key) {
  document.getElementById("unsaved-note").hidePopover();
  if (typeof key === "number") return revealSetting(key);
  const control = changeControl(key);
  for (let d = control.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
  if (key === "pattern" && !everyOn()) openSheet(control.closest("[popover]").id.replace(/-sheet$/, ""));
  control.focus();
  control.scrollIntoView({ block: "center" });
}

// ---- the marks ----

// what a changed setting's line says, with its revert
function savedMark(key, change, after) {
  const mark = document.createElement("div");
  mark.className = "saved-mark";
  mark.dataset.change = key;
  const words = document.createElement("span");
  words.textContent = changeText(key, change);
  mark.append(words);
  if (change.addresses.every(([, was]) => was !== undefined)) {
    const revert = document.createElement("button");
    revert.type = "button";
    revert.className = "always-on";
    revert.textContent = "↺ revert";
    revert.setAttribute("aria-label", `revert ${changeTitle(key)}, ${words.textContent}`);
    revert.addEventListener("click", () => {
      const inSheet = !!mark.closest("#controls-sheet");
      if (!revertChange(key)) return;
      if (inSheet) renderSheet();
      // the button that had the focus is gone
      (inSheet ? sheetControlOf(key) : changeControl(key))?.focus({ preventScroll: true });
    });
    mark.append(" ", revert);
  }
  after.after(mark);
}

// a setting's control in the sheet of one of the drawing's controls, which is drawn anew each time
function sheetControlOf(key) {
  return document.querySelector(`#controls-sheet-body [data-set="${key}"], #controls-sheet-body [data-pick="${key}"]`);
}

// `again` when what they hang on has been drawn anew. A line under its row, so no control changes size (the
// name's beside its box, as the toolbar would move); and
// one that is there stays till a drag ends, so the rows below don't jump as a slider passes its saved value.
let unsavedPointer = false;
function paintMarks(again) {
  const painted = JSON.stringify([unsaved.known, [...unsaved.changed]]);
  if (painted === unsaved.painted && !again) return;
  if (unsavedPointer && !again && [...document.querySelectorAll(".saved-mark")].some(m => ![...unsaved.changed.keys()].some(key => String(key) === m.dataset.change))) return;
  unsaved.painted = painted;
  document.querySelectorAll(".saved-mark, .saved-count").forEach(mark => mark.remove());
  const sections = new Map();
  for (const [key, change] of unsaved.changed) {
    const inSheet = sheetControlOf(key);
    if (inSheet) savedMark(key, change, inSheet.closest(".cs-slider, .cs-switch") || inSheet);
    const control = changeControl(key);
    if (!control) continue;
    savedMark(key, change, key === "name" ? control.closest(".button_div") : key === "pattern" ? control.closest(".rhythm-grid").previousElementSibling || control.closest(".rhythm-grid")
      : control.closest('div[style*="display: flex"]') || control);
    for (let d = control.closest("details"); d; d = d.parentElement.closest("details")) sections.set(d, (sections.get(d) || 0) + 1);
  }
  for (const [details, n] of sections) {
    const count = document.createElement("span");
    count.className = "saved-count";
    count.textContent = unsaved.known ? `${n} unsaved` : `${n} changed`;
    details.querySelector(":scope > summary")?.append(" ", count);
  }
}
document.addEventListener("pointerdown", () => { unsavedPointer = true; }, true);
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { unsavedPointer = false; paintMarks(); }, true);

function paintUnsaved() {
  const button = document.getElementById("unsaved-count");
  if (!button) return;
  const text = unsavedText();
  button.hidden = !text || !controller.isConnected() || isShowingNotification || !!progressText;
  button.textContent = text;
  paintMarks();
}

// Put one setting back: only it is sent, as loading the bank would cut what is sounding
function revertChange(key) {
  const change = unsaved.changed.get(key);
  if (!change || !deviceReady()) return false;
  for (const [a, was] of change.addresses) {
    if (was === undefined || !controller.canWrite(a)) continue;
    currentValues[a] = tempValues[a] = was;
    controller.sendParameter(a, was);
  }
  unsaved.edits++;
  if (key === "name") showPresetName();
  updateUI(currentBankNumber);
  refreshUnsaved();
  refreshStatus();
  return true;
}

document.getElementById("unsaved-note")?.addEventListener("beforetoggle", e => {
  if (e.newState !== "open") return;
  const paragraphs = unsavedExplained().map(text => {
    const p = document.createElement("p");
    p.textContent = text;
    return p;
  });
  // where they are, a count a sheet, each opening it at the first
  const places = new Map();
  for (const key of unsaved.changed.keys()) places.set(changePlace(key), [...(places.get(changePlace(key)) || []), key]);
  if (places.size) {
    const where = document.createElement("p");
    where.className = "unsaved-places";
    for (const [place, keys] of places) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "always-on";
      button.textContent = `${place} · ${keys.length}`;
      button.addEventListener("click", () => showChange(keys[0]));
      where.append(button);
    }
    paragraphs.splice(-1, 0, where);
  }
  e.currentTarget.replaceChildren(...paragraphs);
});

// Closing the page doesn't lose the changes, which stay live till the bank changes, but this is where they
// are easily saved
window.addEventListener("beforeunload", e => {
  if (unsavedEdits && controller.isConnected() && !window.firmwareUpdating) { e.preventDefault(); e.returnValue = ""; }
});
