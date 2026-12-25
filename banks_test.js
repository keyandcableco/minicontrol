// node banks_test.js: the bank sheet's write. The banks may have changed since they were read (saved to
// from here, or on the minichord while it was unplugged), so only the staged changes may reach them.
// banks.js runs against a pretend page and minichord; nothing here reaches a real one.

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const read = f => fs.readFileSync(path.join(__dirname, f), "utf8");

let passed = 0, failed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log("FAIL " + what); } };

const BANKS = 12, VERSION = 133, SETTING = 85, OTHER = 259;
// the page's own words for names and for the connection
const index = read("index.js");
const part = (from, to) => { const a = index.indexOf(from), b = index.indexOf(to, a); if (a < 0 || b < 0) throw new Error("index.js has changed: " + from); return index.slice(a, b); };

function world() {
  const w = { live: null, bank: 0, writes: [], reads: 0, onRead: null, onSave: null, onSaved: null };
  w.banks = Array.from({ length: BANKS }, (_, b) => Array.from({ length: 512 }, (_, a) => a === 0 ? 0 : a === 1 ? b : a === 7 ? VERSION : a >= 290 && a < 302 ? 0 : (a * 7 + b * 131) % 16384));
  const kept = {};
  const context = vm.createContext({
    console: { log() {}, warn() {}, error: console.error }, performance, setTimeout: f => setTimeout(f, 0), clearTimeout,
    window: { addEventListener() {} }, confirm: () => true, showNotification() {}, markClean() {}, refreshStatus() {}, paintBankNames() {}, showFirmwareNote() {},
    document: { getElementById: id => /^(notification-bubble|connection-text)$/.test(id) ? { style: {} } : null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} },
    localStorage: { getItem: k => k in kept ? kept[k] : null, setItem(k, v) { kept[k] = v; }, removeItem(k) { delete kept[k]; } },
    loadParameters: async () => ({ global_parameter: [{ sysex_adress: SETTING, name: "one" }, { sysex_adress: OTHER, name: "other" }] }),
  });
  w.gone = () => { c.plugged = false; vm.runInContext("updateConnectionStatus(false, null)", context); };
  w.back = () => { c.plugged = true; vm.runInContext("updateConnectionStatus(true, null)", context); };
  const c = context.controller = {
    plugged: true, firmware_adress: 7, firmware_version: VERSION / 100, active_bank_number: 0,
    isConnected: () => c.plugged, leavesAlone: () => false, requestCurrentData() {},
    async readBank(b) {
      w.reads++;
      if (w.onRead) await w.onRead(b);
      if (!c.plugged) throw new Error("not connected");
      w.bank = c.active_bank_number = b;
      w.live = w.banks[b].slice();
      return w.live.slice();
    },
    sendParameter(a, v) { if (c.plugged) w.live[a] = v; },
    saveCurrentSettings(b) {
      if (w.onSave) w.onSave(b);
      if (!c.plugged) return;
      w.live[1] = b;
      w.banks[b] = w.live.slice();
      w.writes.push(b);
      if (w.onSaved) w.onSaved(b);
    },
  };
  vm.runInContext(`let minichord_device = true, isShowingNotification = true, unsavedEdits = false, snapshotBank = -1, currentBankNumber = 0, progressText = "";
    const BANK_NAMES_SEEN_KEY = "seen"; function bankNamesSeen() { return JSON.parse(localStorage.getItem("seen")) || []; }\n` +
    part("function noteBankName(", "// a bank's name as the page knows it") + part("const NAME_FIRST", "function refreshStatus") +
    part("function updateConnectionStatus(", "function showNotification(") + read("banks.js"), context);
  w.run = code => vm.runInContext(code, context);
  w.start = async () => { await w.run("loadBankParams()"); await w.run("readAllBanks()"); w.was = w.banks.map(b => b.slice()); w.reads = 0; };
  return w;
}

// every address where the banks differ from what they should hold, as "bank:address"
const differ = (banks, should) => banks.flatMap((b, i) => b.map((v, a) => v === should[i][a] ? "" : (i + 1) + ":" + a)).filter(Boolean);
const list = x => x.length > 6 ? x.slice(0, 6).join(" ") + " and " + (x.length - 6) + " more" : x.join(" ");
const matches = (w, should, what) => { const d = differ(w.banks, should); check(!d.length, what + ": " + list(d)); };
const fails = async p => { try { await p; return ""; } catch (e) { return e.message; } };

(async () => {
  let w = world(), should;

  // nothing changed since: as before
  await w.start();
  w.run(`stageSetting(${SETTING}, 7)`);
  check(await w.run("writeBankChanges()") === 12, "a bulk edit writes every bank it changes");
  should = w.was.map(b => { b = b.slice(); b[SETTING] = 7; return b; });
  matches(w, should, "a bulk edit changes its setting and nothing else");
  check(w.run("bulkStaged.length === 0 && !bankState.slots.some(s => s.dirty) && !bankState.stale"), "nothing is staged once written");
  check(w.run("bankState.original").every((b, i) => !differ([b], [should[i]]).length), "the copy holds what was written");

  // a bank changed on the minichord while it was unplugged
  w = world(); await w.start();
  w.gone();
  check(w.run("bankState.stale"), "an unplug marks the copy as maybe out of date");
  w.banks[2][4] = 999;
  w.back();
  check(w.run("bankState.stale"), "plugging back in doesn't clear that");
  w.run(`stageSetting(${SETTING}, 7)`);
  await w.run("writeBankChanges()");
  should = w.was.map(b => { b = b.slice(); b[SETTING] = 7; return b; }); should[2][4] = 999;
  matches(w, should, "a change made while unplugged is kept");
  check(!w.run("bankState.stale"), "the copy is right again after a write");

  // the same with the changes staged before the unplug, and with no unplug seen at all (another page's save)
  for (const unplugged of [true, false]) {
    w = world(); await w.start();
    w.run(`stageSetting(${SETTING}, 7)`);
    if (unplugged) w.gone();
    w.banks[2][4] = 999; w.banks[5][SETTING] = 55;
    if (unplugged) w.back();
    await w.run("writeBankChanges()");
    should = w.was.map(b => { b = b.slice(); b[SETTING] = 7; return b; }); should[2][4] = 999;
    matches(w, should, "staged first, " + (unplugged ? "unplugged" : "no unplug") + ": the change is kept, and the staged setting wins its own address");
  }

  // a bank that already had the staged value when read, and doesn't now
  w = world(); w.banks[3][SETTING] = 7; await w.start();
  w.run(`stageSetting(${SETTING}, 7)`);
  w.banks[3][SETTING] = 9;
  await w.run("writeBankChanges()");
  check(w.banks.every(b => b[SETTING] === 7), "a setting staged for every bank reaches one that had it when read and lost it since");

  // banks moved: each takes its bank as it is now
  w = world(); await w.start();
  w.run("moveBankSlot(0, 4)");
  w.banks[0][4] = 111; w.banks[3][4] = 444; w.banks[9][4] = 1010;
  await w.run("writeBankChanges()");
  should = [1, 2, 3, 4, 0, 5, 6, 7, 8, 9, 10, 11].map((from, i) => { const b = w.was[from].slice(); b[1] = i; return b; });
  should[4][4] = 111; should[2][4] = 444; should[9][4] = 1010;
  matches(w, should, "moved banks keep the changes made to them since");
  check(w.writes.join() === "0,1,2,3,4", "only the moved banks are written: " + w.writes);

  // a name staged, and one given on the minichord meanwhile
  w = world(); await w.start();
  w.run(`renameSlot(bankState.slots[1], "Glass Harp"); renameSlot(bankState.slots[2], "Tin")`);
  w.run("globalThis.name = (b, n) => setPresetName(b, n)")
  w.run("name")(w.banks[1], "Something Else Entirely"); w.run("name")(w.banks[6], "Bells");
  await w.run("writeBankChanges()");
  const names = w.banks.map(b => w.run("presetName")(b));
  check(names[1] === "Glass Harp" && names[2] === "Tin" && names[6] === "Bells", "names: the staged one whole, the others as they are: " + names);

  // the minichord goes away partway through
  w = world(); await w.start();
  w.run(`stageSetting(${SETTING}, 7)`);
  w.onRead = b => { if (b === 5) w.gone(); };
  check(await fails(w.run("writeBankChanges()")) !== "", "unplugged while reading: said");
  check(!w.writes.length, "unplugged while reading: nothing written");
  w.onRead = null; w.back(); w.banks[2][4] = 999;
  await w.run("writeBankChanges()");
  should = w.was.map(b => { b = b.slice(); b[SETTING] = 7; return b; }); should[2][4] = 999;
  matches(w, should, "and the next write is right");

  // unplugged and back within one bank's read, so no read fails
  w = world(); await w.start();
  w.run(`stageSetting(${SETTING}, 7)`);
  w.onRead = b => { if (b === 5) { w.gone(); w.banks[2][4] = 999; w.back(); } };
  check(/unplugged/.test(await fails(w.run("writeBankChanges()"))) && !w.writes.length, "unplugged and back while reading: nothing written");

  // on the last bank's save: it isn't taken as written
  w = world(); await w.start();
  w.run(`stageSetting(${SETTING}, 7)`);
  w.onSave = b => { if (b === 11) w.gone(); };
  check(/unplugged/.test(await fails(w.run("writeBankChanges()"))), "unplugged at the last save: said");
  check(w.run("bankState.slots[11].dirty && bulkStaged.length === 1"), "and that bank is still to be written");
  w.onSave = null; w.back(); w.writes = [];
  check(await w.run("writeBankChanges()") === 1 && w.writes.join() === "11", "the next write does that bank alone: " + w.writes);

  // two banks swapped, stopped after the first is written over: the second is nowhere but in the copy
  for (const at of [0, 1]) {
    w = world(); await w.start();
    w.run("moveBankSlot(0, 1)");
    w.onSave = b => { if (b === at) w.gone(); };
    check(await fails(w.run("writeBankChanges()")) !== "", "a swap stopped at bank " + (at + 1) + ": said");
    w.onSave = null; w.back(); w.banks[7][4] = 777;
    await w.run("writeBankChanges()");
    should = [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((from, i) => { const b = w.was[from].slice(); b[1] = i; return b; });
    should[7][4] = 777;
    matches(w, should, "a swap stopped at bank " + (at + 1) + ", then finished: neither bank is lost");
  }

  // the same, but the minichord finished the save as the cable came out: the page can't know, so finds out
  const swapped = () => [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((from, i) => { const b = w.was[from].slice(); b[1] = i; return b; });
  const stopSwap = async at => {
    w = world(); await w.start();
    w.run("moveBankSlot(0, 1)");
    w.onSaved = b => { if (b === at) w.gone(); };
    check(await fails(w.run("writeBankChanges()")) !== "", "a swap stopped just after bank " + (at + 1) + "'s save: said");
    w.onSaved = null; w.back();
  };
  await stopSwap(0);
  check(w.run("bankState.slots[0].dirty && bankState.slots[1].dirty"), "neither is shown as written");
  check(w.run("onlyHere().join()") === "1", "bank 1 is named as maybe only in the sheet: " + w.run("onlyHere().join()"));
  w.banks[0][4] = 111;   // the bank just saved, changed on the minichord since
  await w.run("writeBankChanges()");
  should = swapped(); should[0][4] = 111;
  matches(w, should, "then finished: neither bank is lost, nor a change made meanwhile");
  check(w.run("!onlyHere().length && !bankState.sent.length"), "and nothing is only in the sheet any more");
  await stopSwap(0);
  w.run("unmoveBanks()");
  check(w.run("bankWorkPending()"), "put back instead: still something to write");
  await w.run("writeBankChanges()");
  matches(w, w.was, "put back instead: every bank as it was");

  // stopped before the save, and the last setting sent then given the same value on the minichord
  w = world(); await w.start();
  w.run("moveBankSlot(0, 1)");
  w.onSave = b => { if (b === 0) w.gone(); };
  await fails(w.run("writeBankChanges()"));
  w.onSave = null; w.back(); w.banks[0][511] = w.was[1][511];
  await w.run("writeBankChanges()");
  check(!differ([w.banks[0]], [swapped()[0]]).length && differ([w.banks[1]], [swapped()[1]]).length <= 1, "one value that matches by chance doesn't pass for a whole bank");

  // stopped, then read again: nothing is staged any more
  await stopSwap(0);
  await w.run("readAllBanks()");
  check(!w.run("bankWorkPending()"), "read again after a stopped write: nothing left to write");

  // saved half sent, by the minichord itself
  w = world(); await w.start();
  w.run("moveBankSlot(0, 1)");
  w.onSave = b => { w.gone(); w.banks[0] = w.was[1].slice(0, 200).concat(w.was[0].slice(200)); };
  await fails(w.run("writeBankChanges()"));
  w.onSave = null; w.back();
  await w.run("writeBankChanges()");
  matches(w, swapped(), "a bank saved half sent is taken for neither: both are right in the end");

  // some of a bank's settings got there, and the minichord saved them with a change of its own
  w = world(); await w.start();
  w.run(`stageSetting(${SETTING}, 7); stageSetting(${OTHER}, 9)`);
  w.onSave = b => { if (b === 0) { w.gone(); w.banks[0][SETTING] = 7; w.banks[0][4] = 999; } };
  await fails(w.run("writeBankChanges()"));
  w.onSave = null; w.back();
  await w.run("writeBankChanges()");
  should = w.was.map(b => { b = b.slice(); b[SETTING] = 7; b[OTHER] = 9; return b; }); should[0][4] = 999;
  matches(w, should, "a bank with some of the settings in gets the rest, and keeps its own change");

  // the last save lost, and the page told of the unplug only later
  for (const at of [1, 0]) {
    w = world(); await w.start();
    w.run("moveBankSlot(0, 1)");
    w.onSave = b => { if (b === at) w.run("controller").plugged = false; };
    check(await fails(w.run("writeBankChanges()")) !== "", "bank " + (at + 1) + "'s save lost and heard of late: not taken as written");
    check(w.run("onlyHere().includes(1)"), "and bank 1 is named as maybe only in the sheet");
    w.onSave = null; w.gone(); w.back();
    await w.run("writeBankChanges()");
    matches(w, swapped(), "then finished: neither bank is lost");
  }

  // stopped twice, then the row taken back
  w = world(); await w.start();
  w.run(`stageSetting(${SETTING}, 7)`);
  for (const at of [2, 5]) { w.onSaved = b => { if (b === at) w.gone(); }; await fails(w.run("writeBankChanges()")); w.onSaved = null; w.back(); }
  w.run("unstageSetting(0)");
  await w.run("writeBankChanges()");
  matches(w, w.was, "a row taken back after two stopped writes is taken back everywhere");

  // taken back after a write that stopped: to what the bank holds now, not what it held when read
  w = world(); await w.start();
  w.run(`stageSetting(${SETTING}, 7)`);
  w.banks[8][SETTING] = 88;
  w.onSave = b => { if (b === 2) w.gone(); };
  await fails(w.run("writeBankChanges()"));
  w.onSave = null; w.back();
  w.run("unstageSetting(0)");
  await w.run("writeBankChanges()");
  should = w.was.map(b => b.slice()); should[8][SETTING] = 88;
  matches(w, should, "a row taken back after a stopped write puts each bank back");

  // a first read the minichord goes away from
  w = world(); await w.run("loadBankParams()");
  w.onRead = b => { if (b === 5) { w.gone(); w.back(); } };
  await w.run("readAllBanks()");
  check(w.run("bankState.read && bankState.stale"), "a read the minichord went away during is marked as maybe out of date");

  console.log(failed ? failed + " failed, " + passed + " passed" : "banks_test: all " + passed + " passed");
  process.exit(failed ? 1 : 0);
})();
