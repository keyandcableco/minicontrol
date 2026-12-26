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
  since: 0,             // when that wait began, and
  sinceTurn: 0,         // after how many settings sent
  loaded: 0,            // when the bank was loaded or saved, as near as the page knows
  taken: 0,             // when `values` came in, and
  settle: 0,            // how long after that a report still replaces them
  older: 0,             // how many reports asked for before the wait began may still come first, and
  olderTill: 0,         // until when
  answered: false,      // the command that began the wait has been answered already, to a walk through the banks
  prior: null,          // what the bank held as far as was known before the wait: { bank, values, doubt }
  edits: 0,             // changes made from the page, counted to tell whether there was one since
  editsTaken: 0,        // that count when the wait for `values` began
  editsAsked: 0,        // that count when a report was last asked for: a report may be older than a change made since
  asks: [],             // each report asked for and not yet come: [when, by which command, the bank it will be of or null]
  askTimer: null,
  unasked: null,        // whether one the page didn't ask for is among those in since the last was read, and
  together: 0,          // how many those are: the last stands for all of them, but for
  matched: 0,           // of those, how many the page asked for
  pages: [],            // the page 0 of each, as one passed over may be the one waited for
  page1Asked: 0,        // when page 1 was asked for, for the first of those, and
  page1Turn: 0,         // after how many settings sent
  page1Last: [0, 0],    // the same two for the last time it was asked for
  sent: [],             // the settings sent lately: [address, value, when, turn]
  turn: 0,              // how many have been sent
  writes: [],           // when the last saves and resets were sent
  swapped: 0,           // when the snapshot was last gone back to, which changes any setting
  shown: 0,             // when what the last report has was sent, and
  shownTurn: [0, 0],    // up to which of the settings sent, for page 0 and for page 1
  askedPage1: false,    // a report came without its page 1, and another has been asked for
  tapped: new Map(),    // held by an engaged double tap: address -> { value: what it put there, under: what a save keeps }
  undone: null,         // the changes there were before a load, a save or a reset, till the minichord has answered it
  carried: null,        // the changes there were as the minichord went, for when it is back
  changed: new Map(),   // what differs now: see changesNow
  painted: "",
};
// ms: a report of the same bank from just before a load can come in just ahead of the load's own, which then
// replaces it (mayBeOlder). A save and a reset write to flash first, so theirs come later.
const UNSAVED_SETTLE = { connected: 600, loaded: 150, saved: 500, reset: 500 };
const UNSAVED_SAVE_WAIT = 3000;  // ms: how long a report asked for is waited for, a load's or a save's own too
const UNSAVED_ASK_AFTER = 150;   // ms: another report is asked for once changes have stopped this long
const UNSAVED_TRIP = 100;        // ms: what a report takes to come, at most
const UNSAVED_TAKES = 0.5;       // ms: what the minichord needs for a setting, when many are sent at once
const UNSAVED_WRITES = 320;      // ms: and for a save or a reset, when it does nothing else (160 to 314 measured)
const UNSAVED_ASK_LASTS = 1000;  // ms: and a snapshot's
const UNSAVED_UNHEARD = 4000;    // ms: how long the cable can be out before the page hears of it, at most (2300 to 2600 measured)
const KEY_CHOSEN = 35;           // the key, which can be chosen on the minichord
const DOUBLE_TAPS = [[200, 201], [209, 210], [211, 212]];   // each pair's target and value
const STUTTER = 438;             // always loaded at 0, a save's own load included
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

// a setting as a save would keep it: that leaves an engaged double tap out
function unsavedLive(a) {
  const now = currentValues[a], tap = unsaved.tapped.get(+a);
  return now === undefined ? now : Math.round(tap && tap.value === now && tap.under !== undefined ? tap.under : now);
}

// what differs now: for each change its addresses, with the value each had
function changesNow() {
  const changes = new Map();
  if (!unsaved.values) return changes;
  for (const a of countedParams().keys()) {
    const now = unsavedLive(a), was = unsaved.values[a];
    if (now === undefined || now === was || controller.leavesAlone(a)) continue;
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
  if (!unsaved.changed.size) unsaved.carried = null;   // all put back: what is changed next is only a change
}

// The page sent something (the controller tells): a command, some of which the minichord answers with a report,
// or a setting
function unsavedSent(address, value) {
  if (address) {
    const now = Date.now();
    if (unsaved.sent.length && now - unsaved.sent[0][2] > 2 * UNSAVED_SAVE_WAIT) unsaved.sent = unsaved.sent.filter(([, , at]) => now - at < UNSAVED_UNHEARD);
    unsaved.sent.push([address, value, now, ++unsaved.turn]);
    return;
  }
  const command = value & 127;
  if (command === 7) unsaved.page1Last = [Date.now(), unsaved.turn];
  if (command === 7 && controller.pendingDump) {   // a report's page 0 has just come
    if (!unsaved.together) { unsaved.page1Asked = Date.now(); unsaved.page1Turn = unsaved.turn; }
    reportIn(controller.pendingDump.bankNumber);
    unsaved.pages.push(controller.pendingDump);
  }
  if (command > 6 || command === 5) return;
  if (command === 6) unsaved.swapped = Date.now();
  if (command < 4 && command > 0) unsaved.writes = [...unsaved.writes.slice(-4), Date.now()];
  unsaved.asks.push([Date.now(), command, command === 1 ? 0 : command > 1 && command < 5 ? value >> 7 : null]);
  unsaved.editsAsked = unsaved.edits;
}
// A report has come: one the page asked for, or the minichord's own doing. Two close together are read as one.
// They come in the order asked for; one of another bank than the next will be of is the minichord's own.
function reportIn(bank) {
  asksStillOut();
  const next = unsaved.asks[0], asked = !!next && (next[2] === null || next[2] === bank);
  if (asked) { unsaved.asks.shift(); unsaved.matched++; }
  unsaved.unasked = !asked || !!unsaved.unasked;
  unsaved.together++;
}
function forgetReports() {
  unsaved.unasked = null;
  unsaved.together = unsaved.matched = 0;
  unsaved.pages = [];
}
// a minichord started again holds no snapshot, and then doesn't answer for one (6), so that isn't waited for as long
function asksStillOut() {
  const now = Date.now();
  unsaved.asks = unsaved.asks.filter(([at, command]) => now - at < (command === 6 ? UNSAVED_ASK_LASTS : UNSAVED_SAVE_WAIT));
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
// and the minichord didn't answer. "walked": at the end of a walk through the banks, whose reports went to whoever read
// them (banks.js). With page 1 each was matched as it came (unsavedSent); firmware without it has no such sign.
function unsavedClean(how, bank = null, walked = false) {
  if (how === "lost" || !controller.isConnected()) return unsavedLost();
  if (walked && !controller.has_page1) unsaved.asks = [];
  askNoMore();
  unsaved.undone = changesToCarry();
  // the command's own is the last asked for, unless a walk through the banks has just had it
  asksStillOut();
  const older = unsaved.asks.slice(0, -1);
  // those of a walk through the banks went to whoever read them (banks.js), not here
  if (!controller.pendingDump) forgetReports();
  unsaved.answered = !unsaved.asks.length && !controller.pendingDump;
  unsaved.older = older.length + unsaved.matched;
  unsaved.olderTill = controller.pendingDump || older.some(([, command]) => command !== 6) ? Date.now() + UNSAVED_SAVE_WAIT
    : older.length ? older.at(-1)[0] + UNSAVED_ASK_LASTS : 0;
  if (unsaved.values) unsaved.prior = unsaved.known ? { bank: currentBankNumber, values: unsaved.values, doubt: unsaved.doubt } : null;
  else if (unsaved.waiting !== "loaded") unsaved.prior = null;
  unsaved.waiting = how;
  unsaved.bank = bank;
  unsaved.since = Date.now();
  unsaved.sinceTurn = unsaved.turn;
  unsaved.editsTaken = unsaved.edits;
  // unless the page itself waits to hear what is live: after a load, a reset or a snapshot gone back to
  const liveKnown = unsaved.values && !(unsaved.swapped > 0 && unsaved.swapped >= unsaved.shown);
  unsaved.values = how === "saved" && liveKnown ? copyOfLive() : null;
  // what was sent as the last report was on its way isn't in it, but is saved
  if (unsaved.values) for (const [a, value, , turn] of unsaved.sent) if (turn > unsaved.shownTurn[a < controller.page_size ? 0 : 1] && a in unsaved.values) unsaved.values[a] = value;
  if (unsaved.values && STUTTER in unsaved.values) unsaved.values[STUTTER] = 0;
  unsaved.known = !!unsaved.values;
  unsaved.doubt = new Set();
  unsaved.carried = null;
  unsaved.tapped.clear();
  unsavedEdits = handEdits = false;
  refreshUnsaved();
}

function copyOfLive() {
  const values = {};
  for (const a in currentValues) values[a] = unsavedLive(a);
  return values;
}

// What was unsaved and may still be: what differs now, and what did before a save the minichord hasn't answered.
// The cable can be out for seconds before the page hears of it, so a setting sent lately may never have got there,
// and is among them whatever it was sent. Each with the value before it, and the live one, or null for those.
function changesToCarry() {
  const entries = new Map(), counted = countedParams(), now = Date.now();
  const lately = new Set(unsaved.sent.filter(([a, , at]) => counted.has(a) && now - at < UNSAVED_UNHEARD).map(([a]) => a));
  const differ = [...unsaved.changed.values()].flatMap(change => change.addresses);
  for (const [a, was] of [...unsaved.undone?.entries || [], ...differ, ...[...lately].map(a => [a, unsaved.values?.[a]])])
    if (was !== undefined && !entries.has(a)) entries.set(a, [a, was, lately.has(a) ? null : currentValues[a]]);
  return entries.size ? { bank: unsaved.undone?.bank ?? currentBankNumber, entries: [...entries.values()] } : null;
}
// Those that are still there, now it is back: any value but the one before will do for one that may not have got there
function stillCarried({ bank, entries }) {
  const there = entries.filter(([a, was, live]) => currentValues[a] === undefined || (live === null ? currentValues[a] !== was : currentValues[a] === live));
  return there.length ? { bank, entries: there } : null;
}

// The minichord has gone. On its own it may save what is live, or drop it, so nothing is known once it is
// back; but what was unsaved, and is still there then, is still worth a warning.
function unsavedLost() {
  if (unsaved.values || unsaved.undone) unsaved.carried = changesToCarry();
  unsaved.undone = null;
  unsaved.values = unsaved.prior = null;
  unsaved.known = false;
  unsaved.older = unsaved.swapped = 0;
  unsaved.waiting = "connected";
  unsaved.since = unsaved.loaded = Date.now();   // what was sent before says nothing of what is there once it is back
  unsaved.bank = null;
  unsaved.editsTaken = unsaved.edits;
  unsaved.asks = [];
  forgetReports();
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

function olderToCome() { return unsaved.older >= 0 && Date.now() < unsaved.olderTill; }
// Whether the first report after the page's own load, save or reset may be from just before it: a key chosen or
// a double tap on the minichord at that moment (one asked for earlier is olderToCome's). If so the next one replaces
// it; if not, whatever is reported next is a change, however soon.
function mayBeOlder(how, newBank, before) {
  if (newBank || unsaved.answered) return false;
  const counted = [...countedParams().keys()].filter(a => !controller.leavesAlone(a));
  const { prior } = unsaved, held = doubleTapNow();
  // a save's own shows what was live, but for a double tap, which it leaves out
  if (how === "saved") return tapJustIn(held, before);
  const knew = prior?.bank === unsaved.bank;
  if (knew && counted.every(a => prior.values[a] === undefined || prior.doubt.has(a) || currentValues[a] === prior.values[a] || sentSince(a, currentValues[a], unsaved.since))) return false;
  if (knew && how === "loaded") return true;
  // Those change only the key or the double tap's settings. A reset, or a load after connecting, that changes no more
  // than that looks the same: a key chosen right after it isn't counted.
  // What was sent just before the command may not be in it yet; what was sent since says nothing.
  const sentFrom = (from, till) => new Set(unsaved.sent.filter(([, , at]) => at >= from && at < till).map(([a]) => a));
  const lately = sentFrom(unsaved.since - behindAt(unsaved.since), unsaved.since), after = sentFrom(unsaved.since, Infinity);
  const moved = counted.filter(a => currentValues[a] !== before[a] && !after.has(a));
  return (knew || moved.length > 0) && moved.every(a => a === KEY_CHOSEN || held.has(a) || lately.has(a));
}

// Of reports so close together that only the last was read whole, the others' page 0 is at hand: the page's own load,
// save or reset may be one, as a key chosen while the minichord writes a save is reported right behind it.
// The settings as they were with one of them, page 1 being the last's:
function withPage0(page) {
  const values = { ...currentValues };
  for (const a in values) if (a < controller.page_size) values[a] = page.parameters[a];
  applyOverrideDefaults(values);
  return values;
}
// which is the page's own; -1 when it is the last, or can't be told
function ownAmong(pages, older, before) {
  const { waiting } = unsaved, last = currentValues;
  if (!["loaded", "saved", "reset"].includes(waiting) || unsaved.bank === null) return -1;
  for (let i = Math.max(0, older); i < pages.length - 1; i++) {
    if (pages[i].bankNumber !== unsaved.bank) continue;
    const from = i ? withPage0(pages[i - 1]) : before, bank = i ? pages[i - 1].bankNumber : currentBankNumber;   // each against the one before it
    const values = currentValues = withPage0(pages[i]), held = doubleTapNow();
    // a save's has what was live as it was clicked, but for what was done on the minichord just before
    const own = waiting === "saved" ? unsaved.values && [...countedParams().keys()].every(a => a >= controller.page_size || values[a] === unsaved.values[a] || a === KEY_CHOSEN || held.has(a)) && !tapJustIn(held, from)
      : !mayBeOlder(waiting, pages[i].bankNumber !== bank, from);
    currentValues = last;
    if (own) return i;
  }
  return -1;
}

// A report has come in, and currentValues holds it. `before` is what the page had, `newBank` whether the
// minichord was on another bank then.
function unsavedReport(data, newBank, before) {
  const bank = data.bankNumber, now = Date.now(), short = lacksPage1(data);
  if (unsaved.unasked === null) reportIn(data.bankNumber);
  const { unasked, together, matched, pages, older } = unsaved;
  // the minichord takes what it is sent in order, so page 1 has what was sent before it was asked for; page 0 left a
  // little earlier. What was sent before a bank was chosen on the minichord went with the bank it left, and nothing from
  // before the page's own load, save or reset counts once that is answered.
  const own = unsaved.waiting && unsaved.waiting !== "connected";
  unsaved.shown = (short ? now : unsaved.page1Asked || now) - (newBank && !own ? 0 : UNSAVED_TRIP);
  const upTo = [unsaved.sent.findLast(([, , at]) => at < unsaved.shown)?.[3] ?? 0, short ? unsaved.turn : unsaved.page1Turn];
  unsaved.shownTurn = own ? upTo.map(turn => Math.max(turn, unsaved.sinceTurn)) : upTo;
  forgetReports();
  unsaved.older -= matched;   // below 0 once the one waited for can be in
  let exact = false;
  if (pages.length === together) {
    const latest = currentValues, last = pages.length - 1, bankAt = i => i < 0 ? currentBankNumber : pages[i].bankNumber;
    const read = (i, newBank) => {
      currentValues = withPage0(pages[i]);
      readReport({ bank: bankAt(i), newBank, before, together, unasked: false, short, exact: true });
      before = currentValues;
      currentValues = latest;
    };
    const entered = i => bankAt(i - 1) >= 0 && bankAt(i) !== bankAt(i - 1), at = ownAmong(pages, older, before);
    // gone to another bank before it saved: what it saved isn't what was live here
    if (unsaved.waiting === "saved" && pages.slice(0, at < 0 ? last : at).some(page => page.bankNumber !== currentBankNumber)) unsaved.values = null;
    if (at >= 0) {
      unsaved.older = -1;
      read(at, bankAt(at) !== currentBankNumber);
    }
    // the first report of a bank gone to is of its loading, whatever comes after; but not of a save or a reset still to come
    let into = pages.findLastIndex((page, i) => i > at && page.bankNumber === bank && entered(i));
    if (["saved", "reset"].includes(unsaved.waiting) && into < older) into = -1;
    if (into >= 0 && into < last) read(into, true);
    exact = into === last;
    if (at >= 0 || into >= 0) newBank = exact;
  }
  readReport({ bank, newBank, before, together, unasked, short, exact });
  if (!unsaved.waiting && !olderToCome()) unsaved.undone = null;
  // it may be from before the last change made here, and then doesn't show it: another will
  if (unsaved.edits !== unsaved.editsAsked || (short && !unsaved.askedPage1)) askSoon();
  unsaved.askedPage1 = short;
  refreshUnsaved();
}
// `exact`: its page 0 is known to be what the minichord sent as it loaded the bank, or saved to it
function readReport({ bank, newBank, before, together, unasked, short, exact }) {
  const now = Date.now();
  let { waiting } = unsaved, still = null, neverCame = false;
  if (waiting && unsaved.bank !== null && bank !== unsaved.bank && !newBank) {
    // the bank being left, from just before the load; or, long after, the load never came to be
    if (now - unsaved.since < UNSAVED_SAVE_WAIT) return;
    waiting = "connected";
    neverCame = true;
  }
  // a bank chosen on the minichord meanwhile: the page's own load may be still to come
  if (waiting && unsaved.bank !== null && bank !== unsaved.bank && newBank) { still = unsaved.older >= 0 ? waiting : null; waiting = null; }
  const late = waiting === "saved" && now - unsaved.since > UNSAVED_SAVE_WAIT;   // a save's report that never came
  const settling = !waiting && now - unsaved.taken < unsaved.settle && (unsaved.known || unsaved.edits === unsaved.editsTaken);
  if ((waiting && !late) || newBank || settling || !unsaved.values) {
    if (!settling || newBank) {
      // its own buttons load a bank too, and report it
      const how = waiting && !late ? waiting : "loaded";
      unsaved.known = how !== "connected";
      unsaved.doubt = new Set(how === "loaded" || how === "reset" ? controller.locks : []);
      // from its own buttons, no report of the bank before can be taken for the new one's
      unsaved.settle = !waiting || exact ? 0 : how === "connected" ? UNSAVED_SETTLE[how]
        : olderToCome() ? unsaved.olderTill - now               // known to be on its way
        : mayBeOlder(how, newBank, before) ? UNSAVED_SETTLE[how] : 0;   // or only perhaps
      unsaved.taken = now;
    } else if (unsaved.known && unsaved.older < 0) unsaved.settle = 0;   // that was the one waited for
    const copy = waiting === "saved" && unsaved.values || {};
    unsaved.values = copyOfLive();
    // Page 1 is asked for once page 0 has come, so a change there made since the load is already in it; and so
    // is any change, when a later report has taken the place of the load's own, or an older one came first
    if (!settling || newBank) unsaved.loaded = waiting ? unsaved.since : (unsaved.page1Asked || now) - behindAt(unsaved.page1Asked || now);   // a bank chosen on the minichord is reported at once
    // the snapshot's report may be the one read: then none is known, but what a save took
    const swapped = unsaved.swapped > 0 && (together > 1 || settling) && unsaved.swapped >= unsaved.loaded;
    const mixed = !exact && (together > 1 || settling || neverCame || late);
    for (const a in unsaved.values) if ((a >= controller.page_size || mixed) && (swapped || sentSince(+a, unsaved.values[a]))) unsaved.values[a] = copy[a];
    if (short) for (const a in copy) if (!(a in unsaved.values)) unsaved.values[a] = copy[a];
    unsaved.tapped.clear();
    if (unsaved.known || unsaved.carried?.bank !== bank) unsaved.carried = null;
    if (unsaved.carried) unsaved.carried = stillCarried(unsaved.carried);
    for (const [a, was] of unsaved.carried?.entries || []) unsaved.values[a] = was;
  } else {
    if (short) for (const a in before) if (a >= controller.page_size && currentValues[a] === undefined) currentValues[a] = before[a];
    if (unasked) followDoubleTap(before);
    for (const [a, { value }] of unsaved.tapped) if (currentValues[a] !== value) unsaved.tapped.delete(a);
    for (const a in currentValues) knownNow(a, before[a], currentValues[a]);
  }
  unsaved.waiting = still;
}

// How long before `at` a setting can have been sent and still wait its turn then, behind a whole preset or a save
function behindAt(at) {
  const writing = UNSAVED_WRITES * unsaved.writes.filter(when => when < at && when > at - 1500).length;
  return UNSAVED_TRIP + writing + UNSAVED_TAKES * unsaved.sent.filter(([, , when]) => when < at && when > at - 500 - writing).length;
}

// a setting the report to compare with came without, here now and not changed from here meanwhile
function knownNow(a, before, value) {
  if (unsaved.values && unsaved.values[a] === undefined && before === undefined && !sentSince(+a, value)) unsaved.values[a] = value;
}
// Page 1 can be asked for twice, for two reports at once, and only the first answer is waited for. Whether the other,
// coming by itself, is from before this setting was changed here:
function sentSincePage1(address) {
  const [at, asked] = unsaved.page1Last;
  return Date.now() - at < UNSAVED_TRIP + behindAt(at) && unsaved.sent.some(([a, , , turn]) => a === address && turn > asked);
}
// whether a value the minichord reports is one sent to it since the bank was loaded
function sentSince(address, value, since = unsaved.loaded) {
  return unsaved.sent.some(([a, v, at]) => a === address && v === value && at >= since);
}

// A double tap swaps its settings' values till the next one, and the minichord reports it by itself, as it does
// a change of key. When all of them are at the double tap's values, and one has just gone there, it is that.
function followDoubleTap(before) {
  const held = doubleTapNow();
  // engaged already on connecting, and let go now: this is the setting itself
  for (const [a, value] of held) if (!unsaved.known && before[a] === value && currentValues[a] !== value && unsaved.values[a] === value) unsaved.values[a] = currentValues[a];
  if (!tapJustIn(held, before)) return;
  // the bank loaded again on the minichord, which holds the double tap's own value there
  const counted = [...countedParams().keys()];
  if (unsaved.known && counted.every(a => unsavedLive(a) === unsaved.values[a]) && counted.some(a => !held.has(a) && before[a] !== currentValues[a])) return;
  const under = a => unsaved.tapped.get(a)?.value === before[a] ? unsaved.tapped.get(a).under : before[a];
  unsaved.tapped = new Map([...held].map(([a, value]) => [a, { value, under: under(a) }]));
}
// the settings a double tap would hold as things are, with the value each would have
function doubleTapNow() {
  const held = new Map();
  for (const [control, valueAt] of DOUBLE_TAPS) {
    const a = currentValues[control], p = countedParams().get(a);
    if (!p || held.has(a)) continue;
    const scale = getFloatMultiplier(p);
    held.set(a, Math.max(Math.round(p.min_value * scale), Math.min(Math.round(p.max_value * scale), currentValues[valueAt])));
  }
  return held;
}
function tapJustIn(held, before) {
  const there = [...held].filter(([a, value]) => currentValues[a] === value);
  return there.length === held.size && there.some(([a]) => before[a] !== currentValues[a]);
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
  if (p.ui_type === "discrete_slider") return String(value);   // its slider shows the number, whatever its list calls it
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
