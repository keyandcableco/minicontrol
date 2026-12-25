// node unsaved_browser_test.js: the count of unsaved changes (unsaved.js) on the generated page, in headless
// Chrome. A pretend minichord inside the page answers over a stubbed Web MIDI, put in place before any page
// script runs, so nothing can reach a real one. It loads, saves, resets, reports, locks, changes key and
// double taps as the firmware does (main.cpp: load_config, save_config, control_command), and it knows what
// its banks really hold, which is what the page's count is checked against.
//
// It needs playwright-core and Chrome, found as kits_browser_test.js finds them (PLAYWRIGHT_CORE, CHROME).
//     node unsaved_browser_test.js                    everything
//     node unsaved_browser_test.js steps|sizes        one part, so they can run side by side
//     node unsaved_browser_test.js walks [40] [1]     so many random walks, from this seed
//     node unsaved_browser_test.js shots FOLDER       screenshots

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

function playwright() {
  for (const t of [process.env.PLAYWRIGHT_CORE, "playwright-core", path.join(os.homedir(), "minichord-lab/tests/node_modules/playwright-core")].filter(Boolean)) {
    try { return require(t); } catch (e) { /* the next */ }
  }
  console.log("SKIP: no playwright-core (set PLAYWRIGHT_CORE to its folder)");
  process.exit(0);
}
const { chromium } = playwright();
const ROOT = process.env.UNSAVED_ROOT || __dirname;
const PART = process.argv[2] || "all", SHOTS = PART === "shots" && process.argv[3];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
let passed = 0, failed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log("FAIL " + what); } };

// ---- the pretend minichord, inside the page ----
function installFake(version) {
  const SIZE = version >= 100 ? 512 : 256;
  const params = JSON.parse(window.__parameters), list = Object.entries(params).filter(([g]) => g !== "sysex_name_map").flatMap(([, v]) => v);
  const scale = p => parseFloat(p.float_multiplier) || (p.data_type === "float" ? 100 : 1);
  const raw = (p, v) => Math.round(v * (p.data_type === "float" ? scale(p) : 1));
  const factory = b => { const v = Array(SIZE).fill(0); for (const p of list) if (p.sysex_adress < SIZE) v[p.sysex_adress] = raw(p, p.default_value);
    v[1] = b; v[7] = version; v[20] = (b * 30) % 360; v[2] = v[3] = 50; v[4] = v[5] = v[6] = 300 + b; for (let s = 0; s < 16; s++) v[220 + s] = (s * 7 + b) % 128; for (let a = 290; a < 302 && a < SIZE; a++) v[a] = 0; return v; };
  const d = window.device = {
    banks: Array.from({ length: 12 }, (_, b) => factory(b)), bank: 0, live: null, locks: new Map(), pushed: null, tap: null,
    connected: false, plugged: true, queue: [], delay: 3, saves: 0, loads: 0, sent: [],
    base: null, known: false,   // the live settings after the last load, and whether there has been one since the page connected
  };
  const input = { name: "minichord Port 1", type: "input", state: "connected", onmidimessage: null }, output = { name: "minichord Port 1", type: "output", state: "connected" };
  const access = { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]), onstatechange: null };
  const reply = bytes => { const on = d.plugged && d.plug; setTimeout(() => { if (d.plugged && d.plug === on && input.onmidimessage) input.onmidimessage({ data: Uint8Array.from(bytes) }); }, d.delay); };
  d.plug = 1;
  const page = n => { const out = n ? [0xF0, 0x7D, 0x6D, n] : [0xF0]; for (let i = 0; i < 256; i++) { const v = Math.max(0, Math.min(16383, d.live[256 * n + i])); out.push(v % 128, v >> 7); } reply([...out, 0xF7]); };
  const push = () => { if (d.connected) page(0); };
  const lockReport = () => { const all = [244, 384, ...d.locks.keys()]; reply([0xF0, 0x7D, 0x6C, all.length, ...all.flatMap(a => [a % 128, a >> 7]), 0xF7]); };
  const load = b => { d.bank = b; d.live = d.banks[b].slice(); for (const [a, v] of d.locks) d.live[a] = v; d.live[1] = b; d.tap = null; d.loads++; d.base = d.live.slice(); d.known = d.connected; push(); };
  const save = b => { const v = d.live.slice(); if (d.tap) for (const t of d.tap) if (v[t.a] === t.applied) v[t.a] = t.saved; v[0] = 0; v[1] = b; d.banks[b] = v; d.saves++; load(b); };
  const set = (a, v) => { if (a === 385) { const at = v & 1023; if (v >= 1024) d.locks.delete(at); else d.locks.set(at, d.live[at]); return; }
    d.live[a] = v; if (d.locks.has(a)) d.locks.set(a, v); };
  const command = (c, p) => {
    if (c === 0) page(0); else if (c === 7) { if (SIZE > 256) page(p); } else if (c === 1) { d.banks = d.banks.map((_, b) => factory(b)); load(0); }
    else if (c === 2) save(p); else if (c === 3) { d.banks[p] = factory(p); load(p); } else if (c === 4) { d.pushed = null; load(p); }
    else if (c === 5) { if (!d.pushed || p === 1) d.pushed = d.live.slice(); } else if (c === 6) { if (d.pushed) { d.live = d.pushed.slice(); d.live[1] = d.bank; d.pushed = null; page(0); } }
    else if (c === 9) { if (SIZE > 256) lockReport(); } else if (c === 10) { d.locks.clear(); lockReport(); }
  };
  // one at a time, in order, as the firmware's loop takes them
  let busy = false;
  const next = () => { const m = d.queue.shift(); if (!m) { busy = false; return; } busy = true;
    if (d.plugged) { if (m.length === 6 && m[0] === 0xF0) { d.connected = true; const a = m[1] + 128 * m[2], v = m[3] + 128 * m[4]; if (a) { if (a < SIZE) set(a, v); d.sent.push([a, v]); } else { command(m[3], m[4]); d.sent.push([0, m[3], m[4]]); } } }
    setTimeout(next, d.queue.length > 20 ? 0 : 1); };
  output.send = m => { if (!d.plugged) return; d.queue.push(Array.from(m)); if (!busy) next(); };
  d.idle = () => !busy && !d.queue.length;
  // by hand on the instrument
  d.button = up => { if (!d.connected && d.touched) { save(d.bank); } d.touched = false; load((d.bank + (up ? 1 : 11)) % 12); };
  d.key = k => { d.live[35] = k; if (d.locks.has(35)) d.locks.set(35, k); d.touched = true; push(); };
  d.gestureRevert = () => load(d.bank);
  d.knob = (a, v) => { d.live[a] = v; d.touched = true; };
  d.doubleTap = () => {
    if (d.tap) { for (const t of [...d.tap].reverse()) if (d.live[t.a] === t.applied) d.live[t.a] = t.saved; d.tap = null; }
    else { const held = []; for (const [c, at] of [[200, 201], [209, 210], [211, 212]]) { const a = d.live[c], p = list.find(q => q.sysex_adress === a); if (!a || !p || held.some(h => h.a === a)) continue;
        const applied = Math.max(raw(p, p.min_value), Math.min(raw(p, p.max_value), d.live[at])); held.push({ a, saved: d.live[a], applied }); d.live[a] = applied; } if (held.length) d.tap = held; }
    push(); };
  d.unplug = async () => { d.plugged = false; d.connected = false; d.queue = []; access.inputs.delete("i"); access.outputs.delete("o"); d.plug++;
    for (const port of [input, output]) { port.state = "disconnected"; access.onstatechange?.({ port, target: access }); } };
  d.replug = async () => { d.plugged = true; access.inputs.set("i", input); access.outputs.set("o", output); for (const port of [input, output]) { port.state = "connected"; access.onstatechange?.({ port, target: access }); } };
  d.live = d.banks[0].slice(); d.base = d.live.slice();
  navigator.requestMIDIAccess = async () => access;
  window.__asked = []; window.__answer = true; window.confirm = t => { window.__asked.push(t); return window.__answer; };
}

(async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true });
  const open = async (version = 133, before = "", viewport = { width: 1280, height: 900 }) => {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" }), page = await context.newPage();
    page.errors = [];
    page.on("pageerror", e => page.errors.push(e.message));
    await page.addInitScript(t => { window.__parameters = t; }, fs.readFileSync(path.join(ROOT, "parameters.json"), "utf8"));
    await page.addInitScript(`(${installFake})(${version}); { const d = window.device; ${before} }`);
    await page.goto(url);
    await page.waitForFunction(() => currentBankNumber >= 0 && unsaved.values, null, { timeout: 10000 });
    await settle(page);
    return page;
  };
  // nothing more on its way, and every notification read
  const settle = page => page.evaluate(async () => {
    const pause = ms => new Promise(r => setTimeout(r, ms));
    for (let quiet = 0; quiet < 4;) { await pause(15); quiet = device.idle() && !controller.pendingDump ? quiet + 1 : 0; }
    clearTimeout(notificationTimeout); notificationQueue = []; isShowingNotification = false; refreshStatus();
  });
  const calm = async page => { await settle(page); await page.waitForTimeout(650); };   // past UNSAVED_SETTLE
  const said = page => page.evaluate(() => { const b = document.getElementById("unsaved-count"); return b.hidden ? "" : b.textContent; });
  const marks = page => page.evaluate(() => [...document.querySelectorAll(".saved-mark")].map(m => m.textContent));
  const counts = page => page.evaluate(() => [...document.querySelectorAll(".saved-count")].map(m => m.textContent));
  const slide = (page, a, v) => page.evaluate(([a, v]) => { const e = document.getElementById("param-" + a); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [a, v]);
  const pick = (page, a, v) => page.evaluate(([a, v]) => { const e = document.getElementById("param-" + a); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, [a, v]);
  const press = (page, id) => page.evaluate(id => document.getElementById(id).click(), id);
  const target = (page, b) => page.evaluate(b => { const s = document.getElementById("bank_number_selection"); s.value = b; s.dispatchEvent(new Event("change", { bubbles: true })); }, b);
  const revert = (page, a) => page.evaluate(a => { document.querySelector(`.saved-mark[data-change="${a}"] button`).click(); }, a);
  const device = (page, code) => page.evaluate(code => new Function("d", "return " + code)(window.device), code);

  if (PART === "all" || PART === "steps") {
    // connecting: nothing is known, and it says so
    let page = await open();
    check(await said(page) === "saved state unknown", "just connected, the saved state is unknown: " + await said(page));
    check(!await page.evaluate(() => unsavedEdits), "just connected, no warning is due");
    await slide(page, 24, 11);
    await pick(page, 122, 3);
    await settle(page);
    check(await said(page) === "2 changes since connecting", "changes since connecting are counted: " + await said(page));
    check((await marks(page)).every(m => /^was: /.test(m)) && (await marks(page)).length === 2, "and marked with what was there: " + await marks(page));
    check((await counts(page)).every(c => /changed$/.test(c)), "and by section: " + await counts(page));
    check(await page.evaluate(() => unsavedEdits), "and are worth a warning");

    // a load
    await target(page, 3);
    await press(page, "load-bank-btn");
    check((await page.evaluate(() => __asked)).length === 1, "loading a bank then asks first");
    await calm(page);
    check(await said(page) === "" && await page.evaluate(() => unsaved.known && currentBankNumber === 3), "loaded: nothing to say: " + await said(page));
    check(!(await marks(page)).length && !(await counts(page)).length, "and no marks left");
    const factory = await device(page, "d.banks[3].slice()");
    await slide(page, 24, 11);
    check(await said(page) === "1 unsaved", "a change is counted at once: " + await said(page));
    await slide(page, 24, 12);
    check(await said(page) === "1 unsaved", "and once: " + await said(page));
    check((await marks(page)).join() === `saved: ${await page.evaluate(v => valueText(24, v), factory[24])} ↺ revert`, "the mark has the saved value as the control shows it: " + await marks(page));
    check((await counts(page)).every(c => c === "1 unsaved") && (await counts(page)).length >= 1, "its sections say 1: " + await counts(page));
    await slide(page, 24, factory[24]);
    check(await said(page) === "" && !await page.evaluate(() => unsavedEdits), "put back by hand, it isn't a change");

    // reverting one
    await slide(page, 24, 12);
    await pick(page, 122, 3);
    await settle(page);
    await page.evaluate(() => revealSetting(24));   // a control in a closed sheet can't take the focus
    const loads = await device(page, "d.sent.splice(0), d.loads");
    await revert(page, 24);
    await settle(page);
    check(await said(page) === "1 unsaved" && await device(page, "d.live[24]") === factory[24], "a revert puts one back on the minichord");
    check(await device(page, "d.loads") === loads && JSON.stringify(await device(page, "d.sent")) === JSON.stringify([[24, factory[24]]]), "and sends only that: " + JSON.stringify(await device(page, "d.sent")));
    check(await page.evaluate(() => +document.getElementById("param-24").value) === factory[24] && await page.evaluate(() => document.activeElement.id) === "param-24", "its control follows, and has the focus");
    check((await marks(page)).length === 1, "the other keeps its mark");
    await revert(page, 122);

    // a drag: the mark comes at once, and stays till the slider is let go though it passes the saved value
    await page.evaluate(() => { document.querySelectorAll("[popover]").forEach(p => p.hidePopover()); revealSetting(26); });
    await page.waitForTimeout(100);
    const box = await page.evaluate(() => { const e = document.getElementById("param-26"), b = e.getBoundingClientRect(); return { x: b.left, y: b.top + b.height / 2, w: b.width, at: (e.value - e.min) / (e.max - e.min) }; });
    const at = f => [box.x + 8 + f * (box.w - 16), box.y], there = () => page.evaluate(() => !!document.querySelector('.saved-mark[data-change="26"]'));
    await page.mouse.move(...at(box.at));
    await page.mouse.down();
    const away = box.at > 0.5 ? 0.2 : 0.8;
    await page.mouse.move(...at(away), { steps: 6 });
    const during = await there();
    await page.evaluate(() => { const e = document.getElementById("param-26"); e.value = unsaved.values[26]; e.dispatchEvent(new Event("input", { bubbles: true })); });
    check(during && await there() && await said(page) === "", "dragged past its saved value, the mark stays: " + during + await said(page));
    await page.mouse.up();
    const now = await page.evaluate(() => unsaved.changed.has(26));
    check(await there() === now, "and is right once it is let go");
    if (now) await revert(page, 26);
    await settle(page);

    // what the drawing's controls do is set in a sheet of its own, and marked there
    await page.evaluate(() => document.querySelectorAll("[popover]").forEach(p => p.hidePopover()));
    await pick(page, 14, 24);
    await page.evaluate(() => openControlSheet("mod"));
    await pick(page, 15, 0).catch(() => {});
    const inSheet = () => page.evaluate(() => [...document.querySelectorAll("#controls-sheet .saved-mark")].map(m => m.textContent));
    const modded = await page.evaluate(() => [...unsaved.changed.keys()]);
    check((await inSheet()).length >= 1, "the mod knob's sheet marks its changed target: " + await inSheet() + " | " + modded);
    await page.evaluate(() => document.querySelector("#controls-sheet .saved-mark button").click());
    await settle(page);
    check(!(await inSheet()).length && await said(page) === "" && await page.evaluate(() => !!document.activeElement.closest("#controls-sheet")), "and reverts it there, the focus kept: " + await inSheet() + await said(page));
    await page.evaluate(() => document.querySelectorAll("[popover]").forEach(p => p.hidePopover()));

    // the name and the pattern count once each, and revert whole
    await page.evaluate(() => { const b = document.getElementById("preset-name"); b.value = "Warm pad with strings"; b.dispatchEvent(new Event("change")); });
    check(await said(page) === "1 unsaved", "a name is one change: " + await said(page));
    await page.evaluate(() => { for (const id of ["0-0", "3-2", "9-5"]) { const b = document.getElementById("rhythm-checkbox-" + id); b.checked = !b.checked; b.dispatchEvent(new Event("input", { bubbles: true })); } });
    check(await said(page) === "2 unsaved", "and the pattern one: " + await said(page));
    await page.evaluate(() => { for (let m; (m = document.querySelector(".saved-mark button"));) m.click(); });
    await settle(page);
    check(await said(page) === "" && JSON.stringify(await device(page, "d.live.slice(2)")) === JSON.stringify(factory.slice(2)), "both revert, and the minichord is as it was");

    // saving
    await slide(page, 24, 13);
    await press(page, "save-to-bank-btn");
    check(await said(page) === "" && !await page.evaluate(() => unsavedEdits), "saved: nothing unsaved, before the report too");
    await calm(page);
    check(await said(page) === "" && await device(page, "d.banks[3][24]") === 13, "and after it");
    await slide(page, 24, 14);
    await target(page, 5);
    await press(page, "save-to-bank-btn");
    await calm(page);
    check(await said(page) === "" && await page.evaluate(() => currentBankNumber) === 5, "saved to another bank, and moved to it");
    await slide(page, 24, 13);
    check((await marks(page))[0] === "saved: " + await page.evaluate(() => valueText(24, 14)) + " ↺ revert", "it is that bank's value from then on: " + await marks(page));
    await target(page, 5);
    await press(page, "reset-bank-btn");
    await calm(page);
    check(await said(page) === "", "a reset leaves nothing unsaved");

    // a change made while the report of a load or a save is on its way
    for (const [id, what] of [["load-bank-btn", "a load"], ["save-to-bank-btn", "a save"]]) {
      const was = await device(page, "d.live[24]");
      await page.evaluate(([id, v]) => { document.getElementById(id).click(); const e = document.getElementById("param-24"); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [id, was + 2]);
      await calm(page);
      check(await said(page) === "1 unsaved" && await page.evaluate(() => currentValues[24]) === was + 2 && await device(page, "d.live[24]") === was + 2, `a change straight after ${what} is counted and shown: ` + await said(page));
      await revert(page, 24);
      await settle(page);
      check(await device(page, "d.live[24]") === was, `and reverts to what ${what} left`);
    }

    // on the instrument: a key, a bank, a double tap, its own revert
    await calm(page);
    await device(page, "d.key(4)");
    await settle(page);
    check(await said(page) === "1 unsaved" && /^saved: C /.test((await marks(page))[0]), "a key chosen on the minichord counts: " + await marks(page));
    await revert(page, 35);
    await settle(page);
    check(await device(page, "d.live[35]") === 0 && await said(page) === "", "and reverts");
    await device(page, "d.key(4)");
    await settle(page);
    await device(page, "d.button(true)");
    await calm(page);
    check(await said(page) === "" && await page.evaluate(() => unsaved.known), "a bank chosen on the minichord is known: " + await said(page));
    await pick(page, 200, 24);
    await page.evaluate(() => { const e = document.getElementById("param-201"); e.value = 40; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await target(page, 6);
    await press(page, "save-to-bank-btn");
    await calm(page);
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await device(page, "d.live[24]") === 40 && await said(page) === "", "an engaged double tap isn't a change: " + await said(page));
    await slide(page, 24, 41);
    check(await said(page) === "1 unsaved", "but changing what it holds is");
    await slide(page, 24, 40);
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await said(page) === "", "nor letting it go");
    await slide(page, 24, 20);
    await settle(page);
    await device(page, "d.gestureRevert()");
    await settle(page);
    check(await said(page) === "", "the minichord's own revert leaves nothing unsaved");

    // locks
    await slide(page, 24, 20);
    await settle(page);
    await page.evaluate(() => controller.setLock(24, true));
    await page.waitForTimeout(150);
    await settle(page);
    check(await said(page) === "", "a locked setting isn't counted: " + await said(page));
    await target(page, 7);
    await press(page, "load-bank-btn");
    await calm(page);
    await page.evaluate(() => controller.setLock(24, false));
    await page.waitForTimeout(150);
    await settle(page);
    check(await said(page) === "", "unlocked, unchanged: not a change");
    await slide(page, 24, 22);
    check(/^was: /.test((await marks(page))[0]), "changed, it isn't said to be what the bank holds: " + await marks(page));
    await revert(page, 24);

    // the snapshot
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 25, 31);
    await press(page, "snapshot-btn");
    await settle(page);
    await slide(page, 26, 7);
    await press(page, "revert-btn");
    await settle(page);
    check(await said(page) === "1 unsaved" && await page.evaluate(() => handEdits), "back to the snapshot, what it held is still unsaved: " + await said(page));
    await press(page, "snapshot-btn");
    await press(page, "save-to-bank-btn");
    await calm(page);
    await slide(page, 25, 32);
    await press(page, "revert-btn");
    await settle(page);
    check(await said(page) === "" && !await page.evaluate(() => handEdits), "back to one that has been saved since, nothing is: " + await said(page));

    // the note, and leaving
    await slide(page, 25, 33);
    await press(page, "unsaved-count");
    const note = await page.evaluate(() => document.getElementById("unsaved-note").textContent);
    check(/One setting differs from what bank 8 holds/.test(note) && /Not counted: the knobs/.test(note) && /locked/.test(note), "the count explains itself: " + note);
    const leave = () => page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    check(await leave(), "leaving asks first");
    await page.evaluate(() => document.querySelector(".unsaved-places button").click());
    await page.waitForTimeout(100);
    check(await page.evaluate(() => document.getElementById("param-25").checkVisibility() && !document.getElementById("unsaved-note").matches(":popover-open")), "and opens the sheet a change is in");
    await revert(page, 25);
    check(!await leave(), "but not with nothing unsaved");

    // away and back
    await slide(page, 25, 34);
    await settle(page);
    await device(page, "d.unplug()");
    check(await said(page) === "" && !(await marks(page)).length, "gone: no count");
    await device(page, "d.replug()");
    await page.waitForTimeout(400);
    await calm(page);
    check(await said(page) === "1 change, maybe not saved" && await page.evaluate(() => unsavedEdits), "back: what was unsaved is still worth a warning: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 25, 35);
    await settle(page);
    await device(page, "d.unplug()");
    await device(page, "(d.knob(4, 900), d.button(true), d.button(false))");   // on battery: saved by itself
    await device(page, "d.live[25] = d.banks[d.bank][25] = 12");
    await device(page, "d.replug()");
    await page.waitForTimeout(400);
    await calm(page);
    check(await said(page) === "saved state unknown", "back with something else live, nothing is claimed: " + await said(page));

    // a whole preset at once, and the banks walked
    await press(page, "load-bank-btn");
    await calm(page);
    await press(page, "randomise_btn");
    await page.waitForTimeout(300);
    await settle(page);
    const n = await page.evaluate(() => unsaved.changed.size);
    check(n > 50 && await said(page) === `${n} unsaved`, "randomised, the count is of what differs: " + await said(page));
    await page.evaluate(() => backupAllBanks());
    await calm(page);
    check(await said(page) === "" && await page.evaluate(() => unsaved.known), "a backup ends with the bank loaded: " + await said(page));
    check(!page.errors.length, "no errors on the page: " + page.errors);
    await page.context().close();

    // connected with a double tap engaged, then let go
    page = await open(133, "d.live[200] = d.banks[0][200] = 24; d.live[201] = d.banks[0][201] = 40; d.doubleTap();");
    await calm(page);
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await said(page) === "saved state unknown", "a double tap engaged on connecting, then let go, isn't a change: " + await said(page));
    await page.context().close();

    // firmware without page 1, locks or names
    page = await open(30);
    check(await said(page) === "saved state unknown", "firmware 30: unknown on connecting");
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 24, 11);
    check(await said(page) === "1 unsaved" && !page.errors.length, "firmware 30: a change is counted: " + await said(page) + page.errors);
    await page.context().close();

  }

  if (PART === "all" || PART === "sizes") {
    // every setting changed at once: each has its mark, and no control changes size or side
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      const page = await open(133, "", viewport);
      await press(page, "load-bank-btn");
      await calm(page);
      const bad = await page.evaluate(async () => {
        const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const sheets = [...document.querySelectorAll("#parameters [popover]")], out = { sizes: [], unmarked: [], lost: [], wide: [] };
        document.querySelectorAll("#parameters details").forEach(d => { d.open = true; });
        const measure = async () => { const all = new Map(); for (const s of sheets) { s.showPopover(); await frame();
          for (const e of s.querySelectorAll('[id^="param-"]')) { const b = e.getBoundingClientRect(); all.set(e.id, [Math.round(b.left), Math.round(b.width), Math.round(b.height)].join()); }
          if (s.scrollWidth > s.clientWidth + 1) out.wide.push(s.id + (unsaved.changed.size ? " marked" : "")); s.hidePopover(); } return all; };
        const was = await measure();
        for (const [a, p] of countedParams()) { const range = p.ui_type === "select" ? null : 1; if (unsaved.values[a] !== undefined) unsaved.values[a] = range ? unsaved.values[a] + 1 : (unsaved.values[a] ? 0 : 1); }
        refreshUnsaved();
        const now = await measure();
        for (const [id, at] of was) if (now.get(id) !== at) out.sizes.push(`${id} ${at} > ${now.get(id)}`);
        for (const key of unsaved.changed.keys()) { if (!document.querySelector(`.saved-mark[data-change="${key}"]`)) out.unmarked.push(key);
          if (typeof key === "number" && document.getElementById("param-" + key)?.closest(".every-only") && !CONTROL_OF[key]) out.lost.push(key); }
        out.wide = out.wide.filter(w => / marked$/.test(w) && !out.wide.includes(w.replace(" marked", "")));
        out.measured = [was.size, [...was.values()].filter(at => !/,0,0$/.test(at)).length];
        return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length > 8 ? [...v.slice(0, 8), `and ${v.length - 8} more`] : v]));
      });
      check(bad.measured[1] > 300, "the controls were there to measure: " + bad.measured);
      check(!bad.sizes.length, `${viewport.width} wide: a mark changes no control's size: ` + bad.sizes.join(" | "));
      check(!bad.unmarked.length, `every changed setting has a mark: ` + bad.unmarked);
      check(!bad.lost.length, `and can be opened from the note: ` + bad.lost);
      check(!bad.wide.length, `${viewport.width} wide: no sheet scrolls sideways for the marks: ` + bad.wide);
      await page.context().close();
    }

  }

  if (PART === "all" || PART === "walks") {
    // ---- random walks: whatever is done, in whatever order and however fast, the count is right once all is quiet ----
    const walks = parseInt(process.argv[3] ?? 40);
    let seed = parseInt(process.argv[4] ?? 1);
    const PAGES = 4;
    let ended = 0;
    await Promise.all(Array.from({ length: PAGES }, async (_, k) => {
      const page = await open();
      for (let w = k; w < walks; w += PAGES) {
        const result = await page.evaluate(async start => {
          let s = start * 7919 + 13;
          const n = m => (s = (s * 1103515245 + 12345) & 0x7fffffff, Math.floor(s / 65536) % m);
          const pause = ms => new Promise(r => setTimeout(r, ms)), log = [];
          const quiet = async () => { for (let q = 0; q < 4;) { await pause(12); q = device.idle() && !controller.pendingDump ? q + 1 : 0; } };
          const click = id => document.getElementById(id).click();
          const SLIDERS = [24, 25, 26, 36, 37, 38, 42, 44], bank = b => { document.getElementById("bank_number_selection").value = b; };
          device.delay = 1 + n(12);
          bank(n(12)); click("load-bank-btn"); await quiet(); await pause(650);
          for (let i = 0; i < 25; i++) {
            const r = n(20), a = SLIDERS[n(SLIDERS.length)];
            // by hand on the instrument there is no doing two things at once with the page's loading and saving
            const hand = r >= 14 && r <= 17;
            if (hand) { await quiet(); await pause(650); }
            if (r < 7) { const e = document.getElementById("param-" + a); e.value = +e.min + n(e.max - e.min + 1); e.dispatchEvent(new Event("input", { bubbles: true })); log.push(`set ${a} ${e.value}`); }
            else if (r < 9) { const m = [...document.querySelectorAll(".saved-mark button")]; if (m.length) m[n(m.length)].click(); log.push("revert"); }
            else if (r === 9) { bank(n(12)); log.push("load"); click("load-bank-btn"); }
            else if (r === 10) { bank(n(3) ? currentBankNumber : n(12)); log.push("save"); click("save-to-bank-btn"); }
            else if (r === 11) { bank(n(12)); log.push("reset"); click("reset-bank-btn"); }
            else if (r === 12) { log.push("snapshot"); click("snapshot-btn"); }
            else if (r === 13) { log.push("back to snapshot"); click("revert-btn"); }
            else if (r === 14) { log.push("key"); device.key(n(12)); }
            else if (r === 15) { log.push("bank button"); device.button(n(2)); }
            else if (r === 16) { log.push("double tap"); device.doubleTap(); }
            else if (r === 17) { const e = document.getElementById("param-200"); e.value = [24, 25, 26][n(3)]; e.dispatchEvent(new Event("change", { bubbles: true })); log.push("double tap on " + e.value); }
            else if (r === 18) { controller.setLock(a, n(2)); log.push("lock " + a); await pause(110); }
            else { await quiet(); log.push("quiet"); }
            if (hand) await quiet();
            if (n(3) === 0) await pause(n(40));
          }
          await quiet(); await pause(130); await quiet();
          const held = new Map((device.tap || []).filter(t => device.live[t.a] === t.applied).map(t => [t.a, t.applied]));
          const should = [...countedParams().keys()].filter(a => !device.locks.has(a) && a !== 244 && a !== 384 && !held.has(a) && device.live[a] !== device.base[a]);
          const is = [...unsaved.changed.values()].flatMap(c => c.addresses.map(([a]) => a));
          const wrong = [...countedParams().keys()].filter(a => currentValues[a] !== device.live[a]);
          const from = [...unsaved.changed.values()].flatMap(c => c.addresses).filter(([a, was]) => was !== device.base[a]).map(([a]) => a);
          const ok = JSON.stringify([...should].sort()) === JSON.stringify([...is].sort()) && !wrong.length && !from.length && unsavedEdits === should.length > 0 && unsaved.known;
          return ok ? "" : `should be ${should} | is ${is} | shown wrong ${wrong} | from the wrong value ${from} | known ${unsaved.known} | ${log.join(", ")}`;
        }, seed + w);
        check(!result, `random walk ${seed + w}: ${result}`);
        ended++;
      }
      check(!page.errors.length, "no errors in the random walks: " + page.errors);
      await page.context().close();
    }));
    console.log(`${ended} random walks`);
  }

  if (SHOTS) {
    for (const [name, viewport] of [["wide", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
      const page = await open(133, "", viewport);
      await page.screenshot({ path: path.join(SHOTS, `${name}-connected.png`) });
      await target(page, 2);
      await press(page, "load-bank-btn");
      await calm(page);
      await slide(page, 24, 40); await pick(page, 122, 3); await pick(page, 35, 5);
      await page.evaluate(() => { const b = document.getElementById("preset-name"); b.value = "Warm pad"; b.dispatchEvent(new Event("change")); const c = document.getElementById("rhythm-checkbox-0-0"); c.checked = !c.checked; c.dispatchEvent(new Event("input", { bubbles: true })); });
      await settle(page);
      await page.screenshot({ path: path.join(SHOTS, `${name}-header.png`) });
      await press(page, "unsaved-count");
      await page.screenshot({ path: path.join(SHOTS, `${name}-note.png`) });
      await page.evaluate(() => document.getElementById("unsaved-note").hidePopover());
      for (const a of [122, 24, 35]) {
        await page.evaluate(a => revealSetting(a), a);
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(SHOTS, `${name}-setting-${a}.png`) });
        await page.evaluate(() => document.querySelectorAll("[popover]").forEach(p => { if (p.matches(":popover-open")) p.hidePopover(); }));
      }
      if (name === "wide") {
        for (const theme of await page.evaluate(() => themeList())) {
          await page.evaluate(t => { setTheme(t, false); window.scrollTo(0, 0); revealSetting(24); }, theme);
          await page.waitForTimeout(700);
          await page.screenshot({ path: path.join(SHOTS, `theme-${theme}-sheet.png`), clip: { x: 280, y: 60, width: 720, height: 420 } });
          await page.evaluate(() => { document.getElementById("effects-sheet").hidePopover(); document.getElementById("unsaved-note").showPopover(); });
          await page.waitForTimeout(150);
          await page.screenshot({ path: path.join(SHOTS, `theme-${theme}-top.png`), clip: { x: 0, y: 0, width: 960, height: 560 } });
          await page.evaluate(() => document.getElementById("unsaved-note").hidePopover());
        }
      }
      await page.context().close();
    }
  }
  console.log(`${passed} passed, ${failed} failed`);
  await browser.close();
  server.close();
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
