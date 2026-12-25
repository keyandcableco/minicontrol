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
  waiting: "connected", // what the next report follows: "connected", "loaded", "saved" or "reset"; null when it is none of them
  bank: null,           // the bank that one will be of, where the page knows
  since: 0,             // when that wait began
  loaded: 0,            // when the bank was loaded or saved, as near as the page knows
  taken: 0,             // when `values` came in, and
  settle: 0,            // how long after that a report still replaces them
  edits: 0,             // changes made from the page, counted to tell whether there was one since
  editsTaken: 0,        // that count when the wait for `values` began
  editsAsked: 0,        // that count when a report was last asked for: a report may be older than a change made since
  asks: [],             // when each report asked for and not yet come was asked for
  askTimer: null,
  unasked: null,        // whether one the page didn't ask for is among those in since the last was read, and
  together: 0,          // how many those are: the last stands for all of them
  page1Asked: 0,        // when a report's page 1 was asked for, and
  sent: [],             // the settings sent lately: [address, value, when]
  askedPage1: false,    // a report came without its page 1, and another has been asked for
  tapped: new Map(),    // held by an engaged double tap: address -> the value it put there
  carried: null,        // the changes there were as the minichord went, for when it is back
  changed: new Map(),   // what differs now: see changesNow
  painted: "",
};
// ms: a report of the same bank from just before a load can come in just ahead of the load's own, which then
// replaces it. A save and a reset write to flash first, so theirs come later.
const UNSAVED_SETTLE = { connected: 600, loaded: 150, saved: 500, reset: 500 };
const UNSAVED_SAVE_WAIT = 3000;  // ms: how long a load's or a save's own report is waited for
const UNSAVED_ASK_AFTER = 150;   // ms: another report is asked for once changes have stopped this long
const UNSAVED_TRIP = 100;        // ms: what a report takes to come, at most
const UNSAVED_ASK_LASTS = 1000;  // ms: how long one asked for is expected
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
  // between a load and its report there is nothing to compare with: a change made then is taken as one. So is
  // one the last report was too early for, till the next shows it.
  if (unsaved.values) unsavedEdits = unsaved.changed.size > 0 || (unsaved.askTimer !== null && unsaved.edits !== unsaved.editsAsked);
  if (!unsavedEdits) handEdits = false;
  paintUnsaved();
}

// a change made from the page (markEdited)
function unsavedChange() {
  unsaved.edits++;
  if (!unsaved.values) unsavedEdits = true;
  if (unsaved.askTimer !== null) askSoon();
  refreshUnsaved();
}

// The page sent something (the controller tells): a command, some of which the minichord answers with a report,
// or a setting
function unsavedSent(address, value) {
  if (address) {
    const now = Date.now();
    if (unsaved.sent.length && now - unsaved.sent[0][2] > 2 * UNSAVED_SAVE_WAIT) unsaved.sent = unsaved.sent.filter(([, , at]) => now - at < UNSAVED_SAVE_WAIT);
    unsaved.sent.push([address, value, now]);
    return;
  }
  const command = value & 127;
  if (command === 7) { unsaved.page1Asked = Date.now(); reportIn(); }   // a report's page 0 has just come
  if (command > 6 || command === 5) return;
  unsaved.asks.push(Date.now());
  unsaved.editsAsked = unsaved.edits;
}
// A report has come: one the page asked for, or the minichord's own doing. Two close together are read as one.
function reportIn() {
  const now = Date.now();
  unsaved.asks = unsaved.asks.filter(at => now - at < UNSAVED_ASK_LASTS);
  unsaved.unasked = unsaved.asks.shift() === undefined || !!unsaved.unasked;
  unsaved.together++;
}
function askSoon() {
  clearTimeout(unsaved.askTimer);
  unsaved.askTimer = setTimeout(() => { unsaved.askTimer = null; controller.requestCurrentData(); }, UNSAVED_ASK_AFTER);
}
function askNoMore() {
  clearTimeout(unsaved.askTimer);
  unsaved.askTimer = null;
}

// The page has just loaded, saved or reset a bank: its report will be what the bank holds. After a save
// the live settings already are, so there is something to compare with meanwhile. "lost": it tried to load one,
// and the minichord didn't answer.
function unsavedClean(how, bank = null) {
  if (how === "lost" || !controller.isConnected()) return unsavedLost();
  askNoMore();
  unsaved.waiting = how;
  unsaved.bank = bank;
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
  unsaved.bank = null;
  unsaved.editsTaken = unsaved.edits;
  unsaved.asks = [];
  unsaved.unasked = null;
  unsaved.together = 0;
  askNoMore();
  unsaved.tapped.clear();
  unsaved.changed = new Map();
  paintUnsaved();
}

// Settings from 256 on come in a page of their own, which can be lost or held back (a kit upload holds the ask
// for it): the report then comes without them.
function lacksPage1(data) {
  return data.parameters.length <= controller.page_size && Math.round(data.firmwareVersion * 100) >= controller.page1_version;
}

// A report has come in, and currentValues holds it. `before` is what the page had, `newBank` whether the
// minichord was on another bank then.
function unsavedReport(data, newBank, before) {
  const bank = data.bankNumber, now = Date.now(), short = lacksPage1(data);
  if (unsaved.unasked === null) reportIn();
  const { unasked, together } = unsaved;
  unsaved.unasked = null;
  unsaved.together = 0;
  let { waiting } = unsaved, still = null;
  if (waiting && unsaved.bank !== null && bank !== unsaved.bank && !newBank) {
    // the bank being left, from just before the load; or, long after, the load never came to be
    if (now - unsaved.since < UNSAVED_SAVE_WAIT) return refreshUnsaved();
    waiting = "connected";
  }
  // a bank chosen on the minichord meanwhile: the page's own load is still to come
  if (waiting && unsaved.bank !== null && bank !== unsaved.bank && newBank) { still = waiting; waiting = null; }
  const late = waiting === "saved" && now - unsaved.since > UNSAVED_SAVE_WAIT;   // a save's report that never came
  const settling = !waiting && now - unsaved.taken < unsaved.settle && unsaved.edits === unsaved.editsTaken;
  if ((waiting && !late) || newBank || settling || !unsaved.values) {
    if (!settling || newBank) {
      // its own buttons load a bank too, and report it
      const how = waiting && !late ? waiting : "loaded";
      unsaved.known = how !== "connected";
      unsaved.doubt = new Set(how === "loaded" ? controller.locks : []);
      // from its own buttons, no report of the bank before can be taken for the new one's
      unsaved.settle = waiting ? UNSAVED_SETTLE[how] : 0;
      unsaved.taken = now;
    }
    const copy = waiting === "saved" ? unsaved.values : {};
    unsaved.values = copyOfLive();
    // Page 1 is asked for once page 0 has come, so a change there made since the load is already in it; and so
    // is any change, when a later report has taken the place of the load's own
    if (!settling) unsaved.loaded = waiting ? unsaved.since : unsaved.page1Asked - UNSAVED_TRIP;
    for (const a in unsaved.values) if ((a >= controller.page_size || together > 1) && sentSince(+a, unsaved.values[a])) unsaved.values[a] = copy[a];
    if (short) for (const a in copy) if (!(a in unsaved.values)) unsaved.values[a] = copy[a];
    unsaved.tapped.clear();
    if (unsaved.known || unsaved.carried?.bank !== bank) unsaved.carried = null;
    for (const [a, was, live] of unsaved.carried?.entries || []) if (currentValues[a] === live) unsaved.values[a] = was;
  } else {
    if (short) for (const a in before) if (a >= controller.page_size && currentValues[a] === undefined) currentValues[a] = before[a];
    if (unasked) followDoubleTap(before);
    for (const [a, value] of unsaved.tapped) if (currentValues[a] !== value) unsaved.tapped.delete(a);
    for (const a in currentValues) knownNow(a, before[a], currentValues[a]);
  }
  unsaved.waiting = still;
  // it may be from before the last change made here, and then doesn't show it: another will
  if (unsaved.edits !== unsaved.editsAsked || (short && !unsaved.askedPage1)) askSoon();
  unsaved.askedPage1 = short;
  refreshUnsaved();
}

// a setting the report to compare with came without, here now and not changed from here meanwhile
function knownNow(a, before, value) {
  if (unsaved.values && unsaved.values[a] === undefined && before === undefined && !sentSince(+a, value)) unsaved.values[a] = value;
}
// whether a value the minichord reports is one sent to it since the bank was loaded
function sentSince(address, value) {
  return unsaved.sent.some(([a, v, at]) => a === address && v === value && at >= unsaved.loaded);
}

// A double tap swaps its settings' values till the next one, and the minichord reports it by itself, as it does
// a change of key. When all of them are at the double tap's values, and one has just gone there, it is that.
function followDoubleTap(before) {
  const held = new Map();
  let gone = false;
  for (const [control, valueAt] of DOUBLE_TAPS) {
    const a = currentValues[control], p = countedParams().get(a);
    if (!p || held.has(a)) continue;
    const scale = getFloatMultiplier(p);
    const value = Math.max(Math.round(p.min_value * scale), Math.min(Math.round(p.max_value * scale), currentValues[valueAt]));
    held.set(a, value);
    if (before[a] !== currentValues[a] && currentValues[a] === value) gone = true;
    // engaged already on connecting, and let go now: this is the setting itself
    if (!unsaved.known && before[a] === value && currentValues[a] !== value && unsaved.values[a] === value) unsaved.values[a] = currentValues[a];
  }
  if (gone && [...held].every(([a, value]) => currentValues[a] === value)) unsaved.tapped = held;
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
// a row of switches takes the focus on its first
function focusOn(control) {
  (control?.matches("input, select, button") ? control : control?.querySelector("input"))?.focus({ preventScroll: true });
}
function showChange(key) {
  document.getElementById("unsaved-note").hidePopover();
  if (typeof key === "number") {
    revealSetting(key);
    return focusOn(sheetControlOf(key) || changeControl(key));
  }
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
      focusOn(inSheet ? sheetControlOf(key) : changeControl(key));
    });
    mark.append(" ", revert);
  }
  after.after(mark);
}

// a setting's control in the sheet of one of the drawing's controls, which is drawn anew each time
function sheetControlOf(key) {
  if (!document.getElementById("controls-sheet")?.matches(":popover-open")) return null;
  return document.getElementById("controls-sheet-body").querySelector(`[data-set="${key}"], [data-pick="${key}"]`);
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
    details.querySelector(":scope > summary")?.append(count);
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
  if (key === "name") showPresetName();
  updateUI(currentBankNumber);
  unsavedChange();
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
