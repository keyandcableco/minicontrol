// node minichordcontroller_test.js: the MIDI connection kept through an unplug, and which page 1 goes
// with which bank. The controller runs against a pretend browser and minichord: as in Chrome, each MIDI
// access hears every message in a queue of its own, one emptied after another when the page is behind,
// and an unplugged port leaves the access's lists but comes back as the same object, its handler still
// on. Nothing here reaches a real minichord.

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const read = f => fs.readFileSync(path.join(__dirname, f), "utf8");
const pause = ms => new Promise(r => setTimeout(r, ms));

let passed = 0, failed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log("FAIL " + what); } };

const BANKS = 12, VERSION = 133;
const stored = (bank, a) => a === 1 ? bank : a === 7 ? VERSION : (a * 7 + bank * 131) % 16384;
const page0 = bank => {
  const out = [0xF0];
  for (let a = 0; a < 256; a++) out.push(stored(bank, a) & 127, stored(bank, a) >> 7);
  return Uint8Array.from([...out, 0xF7]);
};
const page1 = bank => {
  const out = [0xF0, 0x7D, 0x6D, 1];
  for (let a = 256; a < 512; a++) out.push(stored(bank, a) & 127, stored(bank, a) >> 7);
  return Uint8Array.from([...out, 0xF7]);
};

// A browser, a page and a minichord. `lag` is how much later each further access's messages reach the page.
function world({ lag = 12 } = {}) {
  const w = { asked: 0, heard: 0, bank: 0, losePage1: 0, accesses: [], plugged: ["in1", "in2", "out1", "out2"] };
  const send = msg => {
    const [, a, b, command, p] = msg;
    if (a || b || msg.length !== 6) return;
    if (command === 4) w.bank = p;
    if (command === 0 || command === 4) w.reply(page0(w.bank));
    if (command === 7 && p === 1) { if (w.losePage1 > 0) w.losePage1--; else w.reply(page1(w.bank)); }
  };
  w.reply = data => {
    const timeStamp = performance.now();
    w.accesses.forEach((access, i) => setTimeout(() => {
      const port = access.ports.in1;
      if (port.state === "connected" && port.onmidimessage) port.onmidimessage({ data, timeStamp });
    }, 1 + i * lag));
  };
  const requestMIDIAccess = async () => {
    w.asked++;
    const ports = {};
    for (const [id, name] of [["in1", "minichord Port 1"], ["in2", "minichord Port 2"], ["out1", "minichord Port 1"], ["out2", "minichord Port 2"]]) {
      ports[id] = { id, name, onmidimessage: null, get state() { return w.plugged.includes(id) ? "connected" : "disconnected"; } };
      if (id.startsWith("out")) ports[id].send = send;
    }
    const list = kind => new Map(Object.entries(ports).filter(([id, p]) => id.startsWith(kind) && p.state === "connected"));
    const access = { ports, onstatechange: null, get inputs() { return list("in"); }, get outputs() { return list("out"); } };
    w.accesses.push(access);
    return access;
  };
  const tell = id => w.accesses.slice().forEach(a => { if (a.onstatechange) a.onstatechange({ port: a.ports[id], target: a }); });
  w.unplug = (order = ["in1", "in2", "out1", "out2"]) => order.forEach(id => { w.plugged = w.plugged.filter(x => x !== id); tell(id); });
  w.plug = (order = ["in1", "in2", "out1", "out2"]) => order.forEach(id => { w.plugged.push(id); tell(id); });
  const quiet = { log() {}, warn() {}, error: console.error };
  const context = vm.createContext({ navigator: { requestMIDIAccess }, console: quiet, setTimeout, clearTimeout, performance,
    window: { addEventListener() {} }, document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } });
  vm.runInContext(read("minichordcontroller.js") + "\nglobalThis.controller = new MiniChordController();", context);
  w.controller = context.controller;
  w.context = context;
  const processed = w.controller.processCurrentData.bind(w.controller);
  w.controller.processCurrentData = m => { w.heard++; return processed(m); };
  return w;
}

// the banks a walk over all twelve reads wrong, as a backup reads them
async function walk(w) {
  const wrong = [];
  for (let b = 0; b < BANKS; b++) {
    const values = await w.controller.readBank(b, 3000, true);
    if (values.length !== 512) { wrong.push(`${b + 1} has ${values.length} settings`); continue; }
    for (let from = 0; from < 512; from += 256) {
      const whose = [...Array(BANKS).keys()].find(k => values.slice(from + 8, from + 256).every((v, i) => v === stored(k, from + 8 + i)));
      if (whose !== b) wrong.push(`${b + 1} has page ${from / 256} of ${whose + 1}`);
    }
  }
  return wrong.join(", ");
}

async function reconnects(times, order) {
  const w = world(), what = `${times} reconnects, ${order[0]} first`;
  await w.controller.initialize();
  for (let i = 0; i < times; i++) {
    w.unplug(order);
    check(!w.controller.isConnected(), what + ": gone");
    check(w.accesses.every(a => !a.ports.in1.onmidimessage && !a.ports.in2.onmidimessage), what + ": no port listened to while it's away");
    w.plug(order);
    await pause(400);
    check(w.controller.isConnected(), what + ": back");
  }
  check(w.asked === 1, `${what}: MIDI access asked for once (${w.asked})`);
  await pause(100);
  w.heard = 0;
  w.reply(page1(0));
  await pause(80);
  check(w.heard === 1, `${what}: a message heard once (${w.heard} times)`);
  const wrong = await walk(w);
  check(!wrong, `${what}: every bank its own (${wrong})`);
}

async function halfThere() {
  const w = world();
  w.plugged = ["in1"];
  check(await w.controller.initialize() === false && !w.controller.isConnected(), "an input with no output: not connected");
  check(!w.accesses[0].ports.in1.onmidimessage, "and not listened to");
  w.plug(["in2", "out1", "out2"]);
  await pause(400);
  check(w.controller.isConnected() && w.asked === 1, "the rest of its ports there: connected, on the same access");
  const refused = world();
  const ask = refused.context.navigator.requestMIDIAccess;
  refused.context.console.error = () => {};
  refused.context.navigator.requestMIDIAccess = () => Promise.reject(new Error("no"));
  check(await refused.controller.initialize() === false, "MIDI refused: said");
  refused.context.navigator.requestMIDIAccess = ask;
  check(await refused.controller.initialize() === true, "allowed after: connected");
}

// Pages handed straight to the controller, whatever brought them in this order
async function latePages() {
  const w = world(), c = w.controller, got = [], alone = [];
  c.device = { send() {} };
  c.onDataReceived = d => got.push(d);
  c.onPage = v => alone.push(v);
  await pause(100);        // so the stamps below, up to 70 ms back, aren't from before the clock began
  const now = performance.now();
  const give = (data, timeStamp) => c.processCurrentData({ data, timeStamp });
  give(page0(2), now - 50);
  give(page1(1), now - 60);
  check(got.length === 0 && alone.length === 0, "a page 1 from before the dump: not joined to it, nor taken as news");
  give(page0(1), now - 70);
  give(page1(2), now - 40);
  check(got.length === 1 && got[0].bankNumber === 2 && got[0].rawParameters[300] === stored(2, 300), "a page 0 from before it: ignored, and the bank gets its own page 1");
  give(page0(3), now - 30);
  give(page1(3), now - 30);
  check(got.length === 2 && got[1].rawParameters[300] === stored(3, 300), "both pages stamped alike: joined");
  give(page0(4), now + 1e9);
  give(page1(4), performance.now() + 1);
  give(page0(5), performance.now() + 1);
  give(page1(5), performance.now() + 2);
  check(got.length === 4 && got[3].bankNumber === 5, "a stamp far ahead of the clock: what comes after is still heard");
  give(page0(6));
  give(page1(6));
  check(got.length === 5 && got[4].rawParameters[300] === stored(6, 300), "no stamps: taken as they come");
}

async function halfBank() {
  const w = world();
  await w.controller.initialize();
  await pause(50);
  w.losePage1 = 4;       // the load's and the three asks' after it: page 0 goes on alone
  const values = await w.controller.readBank(3, 3000, true);
  check(values.length === 512 && values[300] === stored(3, 300), `page 1 lost for a while: asked for again (${values.length} settings)`);
  w.losePage1 = Infinity;
  const never = await w.controller.readBank(4, 1200, true).then(v => v.length + " settings", e => e.message);
  check(never === "timed out reading bank 5", "page 1 never coming: the read fails rather than give half a bank (" + never + ")");
}

function doubts() {
  const { context: x } = world();
  // the stored defaults, as index.js works them out for the settings whose default isn't scaled
  Object.values(JSON.parse(read("parameters.json"))).flat().forEach(p => {
    if (p && p.sysex_adress >= 256 && p.data_type !== "float") x.controller.page1_defaults[p.sysex_adress] = Math.round(p.default_value);
  });
  const defaults = x.controller.page1_defaults;
  vm.runInContext(read("banks.js") + "\nglobalThis.backupDoubt = backupDoubt;", x);
  const values = (b, p1 = b) => Array.from({ length: 512 }, (_, a) => stored(a < 256 ? b : p1, a));
  const file = list => ({ banks: list.map((v, bank) => ({ bank, values: v })) });
  const doubt = list => x.backupDoubt(file(list));
  const twelve = [...Array(BANKS).keys()];
  check(doubt(twelve.map(b => values(b))) === null, "twelve different banks: nothing to say");
  check(/^Bank 3 .* as bank 2\./.test(doubt(twelve.map(b => values(b, b === 2 ? 1 : b)))), "bank 3 with bank 2's second page: said");
  check(/^Banks 3, 5 /.test(doubt(twelve.map(b => values(b, b === 2 || b === 4 ? b - 1 : b)))), "banks 3 and 5: both said");
  check(/^Bank 7 .*after it/.test(doubt(twelve.map(b => values(b, b >= 6 && b <= 9 ? b - 1 : b)))), "a run from bank 7: its first, and those after it");
  check(doubt([values(0), values(0), values(1)]) === null, "a bank saved twice, all alike: nothing to say");
  const plain = (b, changes = {}) => values(b).slice(0, 256).concat(Array.from({ length: 256 }, (_, i) => changes[256 + i] ?? defaults[256 + i] ?? 0));
  check(doubt(twelve.map(b => plain(b))) === null, "second pages at their defaults: nothing to say");
  // upside down (384), the instrument's, in every bank, and one bank changed (the looper's length, 288)
  check(doubt(twelve.map(b => plain(b, b === 5 ? { 384: 1, 288: 7 } : { 384: 1 }))) === null, "and with the instrument's own settings off theirs: nothing to say");
  const older = Object.fromEntries(Object.keys(defaults).filter(a => a >= 430).map(a => [a, 0]));
  check(Object.keys(older).some(a => defaults[a]) && doubt(twelve.map(b => plain(b, b === 5 ? { ...older, 288: 7 } : older))) === null,
    "and with settings newer than the file at 0: nothing to say");
  const named = b => plain(b, { 384: 1, 290: 65 + b });      // the preset's name, from 290
  check(/^Bank 4 /.test(doubt(twelve.map(b => b === 3 ? named(2).map((v, a) => a < 256 ? stored(3, a) : v) : named(b)))), "a name alone gives a swapped page away");
  check(doubt([values(0).slice(0, 256), values(1).slice(0, 256)]) === null, "a backup from before page 1: nothing to say");
}

(async () => {
  doubts();
  await Promise.all([reconnects(0, ["in1", "in2", "out1", "out2"]), reconnects(1, ["in1", "in2", "out1", "out2"]),
    reconnects(2, ["in1", "in2", "out1", "out2"]), reconnects(1, ["out1", "out2", "in1", "in2"]), halfThere(), latePages(), halfBank()]);
  console.log(failed ? `minichordcontroller_test: ${failed} failed, ${passed} passed` : `minichordcontroller_test: all ${passed} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
