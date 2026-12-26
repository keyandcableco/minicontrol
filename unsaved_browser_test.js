// node unsaved_browser_test.js: the count of unsaved changes (unsaved.js) on the generated page, in headless
// Chrome. A pretend minichord inside the page answers over a stubbed Web MIDI, put in place before any page
// script runs, so nothing can reach a real one. It loads, saves, resets, reports, locks, changes key and
// double taps as the firmware does (main.cpp: load_config, save_config, control_command), and it knows what
// its banks really hold, which is what the page's count is checked against.
//
// It needs playwright-core and Chrome, found as kits_browser_test.js finds them (PLAYWRIGHT_CORE, CHROME).
//     node unsaved_browser_test.js                    everything
//     node unsaved_browser_test.js steps|sizes        one part, so they can run side by side
//     node unsaved_browser_test.js walks [40] [1] [133]  so many random walks, from this seed, on this firmware
//                                                     (some 15 actions a second: about 1 in 100 still ends wrong, most
//                                                     of them with a minichord ten times slower than the real one)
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
    connected: false, plugged: true, queue: [], delay: 3, pace: 10, saves: 0, loads: 0, sent: [],
    flash: 0, writing: false,   // how long a save or a reset takes to write (160 to 314 ms on the real one): nothing else is done meanwhile
    base: null, known: false,   // the live settings after the last load, and whether there has been one since the page connected
  };
  const input = { name: "minichord Port 1", type: "input", state: "connected", onmidimessage: null }, output = { name: "minichord Port 1", type: "output", state: "connected" };
  const access = { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]), onstatechange: null };
  const reply = bytes => { const on = d.plugged && d.plug; setTimeout(() => { if (d.plugged && d.plug === on && input.onmidimessage) input.onmidimessage({ data: Uint8Array.from(bytes) }); }, d.delay); };
  d.plug = 1;
  const page = n => { const out = n ? [0xF0, 0x7D, 0x6D, n] : [0xF0]; for (let i = 0; i < 256; i++) { const v = Math.max(0, Math.min(16383, d.live[256 * n + i])); out.push(v % 128, v >> 7); } return [...out, 0xF7]; };
  // its report goes as the writing ends, and whatever is done by hand meanwhile comes after
  const push = () => { const out = page(0); if (!d.writing) { if (d.connected) reply(out); } else setTimeout(() => { d.writing = false; if (d.connected) reply(out); }, d.flash); };
  const byHand = done => (...how) => { if (d.writing) setTimeout(() => byHand(done)(...how), 1); else done(...how); };
  const lockReport = () => { const all = [244, 384, ...d.locks.keys()]; reply([0xF0, 0x7D, 0x6C, all.length, ...all.flatMap(a => [a % 128, a >> 7]), 0xF7]); };
  const load = b => { d.bank = b; d.live = d.banks[b].slice(); for (const [a, v] of d.locks) d.live[a] = v; d.live[1] = b; d.tap = null; d.loads++; d.base = d.live.slice(); d.known = d.connected; push(); if (SIZE > 256) d.live[438] = d.base[438] = 0; };
  const save = b => { const v = d.live.slice(); if (d.tap) for (const t of d.tap) if (v[t.a] === t.applied) v[t.a] = t.saved; v[0] = 0; v[1] = b; d.banks[b] = v; d.saves++; load(b); };
  const set = (a, v) => { if (a === 385) { const at = v & 1023; if (v >= 1024) d.locks.delete(at); else d.locks.set(at, d.live[at]); return; }
    d.live[a] = v; if (d.locks.has(a)) d.locks.set(a, v); };
  const command = (c, p) => {
    if (c === 0) reply(page(0)); else if (c === 7) { if (SIZE > 256) { if (d.losePage1 > 0) d.losePage1--; else if (d.latePage1) setTimeout(() => reply(page(p)), d.latePage1); else reply(page(p)); } } else if (c === 1) { d.banks = d.banks.map((_, b) => factory(b)); load(0); }
    else if (c === 2) { d.writing = d.flash > 0; save(p); } else if (c === 3) { d.writing = d.flash > 0; d.banks[p] = factory(p); load(p); } else if (c === 4) { d.pushed = null; load(p); }
    else if (c === 5) { if (!d.pushed || p === 1) d.pushed = d.live.slice(); } else if (c === 6) { if (d.pushed) { { const own = [243, 244, 384].map(a => d.live[a]); d.live = d.pushed.slice(); if (SIZE > 256) [243, 244, 384].forEach((a, k) => { d.live[a] = own[k]; }); } d.live[1] = d.bank; d.pushed = null; reply(page(0)); } }
    else if (c === 9) { if (SIZE > 256) lockReport(); } else if (c === 10) { d.locks.clear(); lockReport(); }
  };
  // in order, as the firmware's loop takes them. The real one takes a bank's 500 settings in under 0.2 s (its
  // bulk edit of 2026-12-25): with setTimeout's 4 ms, 10 at a time. pace 1 is a minichord far behind.
  let busy = false;
  const next = () => { if (d.writing) { setTimeout(next, 1); return; } if (!d.queue.length) { busy = false; return; } busy = true; for (let k = d.queue.length > 20 ? d.pace : 1; k-- && d.queue.length && !d.writing;) take(d.queue.shift()); setTimeout(next, 1); };
  const take = m => {
    d.took?.(m);
    if (d.plugged) { if (m.length === 6 && m[0] === 0xF0) { d.connected = true; const a = m[1] + 128 * m[2], v = m[3] + 128 * m[4]; if (a) { if (a < SIZE) set(a, v); d.sent.push([a, v]); } else { command(m[3], m[4]); d.sent.push([0, m[3], m[4]]); } } }
  };
  output.send = m => { if (!d.plugged) return; d.queue.push(Array.from(m)); if (!busy) next(); };
  d.idle = () => !busy && !d.writing && !d.queue.length && unsaved.askTimer === null;
  // by hand on the instrument
  d.button = byHand(up => { if (!d.connected && d.touched) { save(d.bank); } d.touched = false; load((d.bank + (up ? 1 : 11)) % 12); });
  d.key = byHand(k => { d.live[35] = k; if (d.locks.has(35)) d.locks.set(35, k); d.touched = true; push(); });
  d.gestureRevert = () => load(d.bank);
  d.knob = (a, v) => { d.live[a] = v; d.touched = true; };
  d.doubleTap = byHand(() => {
    if (d.tap) { for (const t of [...d.tap].reverse()) if (d.live[t.a] === t.applied) d.live[t.a] = t.saved; d.tap = null; }
    else { const held = []; for (const [c, at] of [[200, 201], [209, 210], [211, 212]]) { const a = d.live[c], p = list.find(q => q.sysex_adress === a); if (!a || !p || held.some(h => h.a === a)) continue;
        const applied = Math.max(raw(p, p.min_value), Math.min(raw(p, p.max_value), d.live[at])); held.push({ a, saved: d.live[a], applied }); d.live[a] = applied; } if (held.length) d.tap = held; }
    push(); });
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
    await page.waitForFunction(() => currentBankNumber >= 0 && unsaved.values, null, { timeout: 15000 });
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
  const revert = (page, a) => page.evaluate(a => { document.querySelector(`.saved-mark[data-change="${a}"] button`)?.click(); }, a);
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

    // the same in page 1, which is asked for after page 0 and so has the change in it
    for (const [id, what, mark] of [["load-bank-btn", "a load", /^changed$/], ["save-to-bank-btn", "a save", /^saved: /]]) {
      const was = await device(page, "d.live[259]");
      await page.evaluate(([id, v]) => { document.getElementById(id).click(); const e = document.getElementById("param-259"); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [id, was + 2]);
      await calm(page);
      check(await said(page) === "1 unsaved" && mark.test((await marks(page))[0]), `a page 1 change straight after ${what} is counted: ` + await marks(page));
      await slide(page, 259, was);
      await press(page, "load-bank-btn");
      await calm(page);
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
    await revert(page, 25);
    await slide(page, 26, 9);
    check(await said(page) === "1 change since connecting", "and once that is reverted, another is only a change: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 25, 35);
    await settle(page);
    await page.waitForTimeout(4100);   // UNSAVED_UNHEARD: long enough that it surely got there
    await device(page, "d.unplug()");
    await device(page, "(d.knob(4, 900), d.button(true), d.button(false))");   // on battery: saved by itself
    await device(page, "d.live[25] = d.banks[d.bank][25] = 12");
    await device(page, "d.replug()");
    await page.waitForTimeout(400);
    await calm(page);
    check(await said(page) === "saved state unknown", "back with something else live, nothing is claimed: " + await said(page));

    // what the last change by hand is worth: a snapshot gives it back
    const asks = async (id, answer = true) => { await page.evaluate(a => { __asked = []; __answer = a; }, answer); await press(page, id); await page.waitForTimeout(200); await settle(page); const n = await page.evaluate(() => { __answer = true; return __asked.length; }); return n; };
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 24, 17);
    await press(page, "snapshot-btn");
    check(await asks("randomise_btn") === 1, "randomise asks before it replaces a change by hand");
    check(await asks("randomise_btn") === 0, "but not before it replaces a random one");
    await press(page, "revert-btn");
    await calm(page);
    check(await asks("randomise_btn", false) === 1, "back to the snapshot, it asks again");

    // a change made while a report the page didn't ask for is on its way
    await device(page, "d.delay = 12");
    for (const wait of [0, 4, 9, 15]) {
      await press(page, "load-bank-btn");
      await calm(page);
      const was = await device(page, "d.live[25]");
      await page.evaluate(async ([wait, v]) => { device.key((device.live[35] + 1) % 12); await new Promise(r => setTimeout(r, wait)); const e = document.getElementById("param-25"); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [wait, was + 3]);
      await settle(page);
      check(await said(page) === "2 unsaved" && await page.evaluate(() => currentValues[25]) === was + 3, `a change ${wait} ms after a key chosen on the minichord isn't lost: ` + await said(page));
    }
    await device(page, "d.delay = 3");

    // a setting that comes to a double tap's value another way is a change
    await press(page, "load-bank-btn");
    await calm(page);
    await pick(page, 200, 24);
    await slide(page, 201, 40);
    await slide(page, 24, 50);
    await press(page, "save-to-bank-btn");
    await calm(page);
    await slide(page, 24, 40);
    await press(page, "snapshot-btn");
    await slide(page, 24, 55);
    await press(page, "revert-btn");
    await settle(page);
    check(await device(page, "d.live[24]") === 40 && await said(page) === "1 unsaved", "a double tap's value come back from a snapshot is a change: " + await said(page));

    // a double tap over a change of its own setting: a save keeps what is under it
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 24, 70);
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await device(page, "d.live[24]") === 40 && await said(page) === "1 unsaved" && await page.evaluate(() => unsavedEdits), "a double tap over a change doesn't hide it: " + await said(page));
    await revert(page, 24);
    await settle(page);
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await said(page) === "" && await device(page, "d.live[24] === d.banks[d.bank][24]"), "which reverts, and stays so when the double tap ends: " + await said(page));
    await slide(page, 24, 70);
    await device(page, "d.doubleTap()");
    await settle(page);
    await press(page, "save-to-bank-btn");
    check(await said(page) === "" && await page.evaluate(() => unsaved.values[24]) === 70, "saved while it is on, what is under it is saved");
    await settle(page);
    check(await said(page) === "" && await device(page, "d.banks[d.bank][24]") === 70, "as the minichord does: " + await said(page));

    // the bank loaded again on the minichord, which holds the double tap's value itself
    await slide(page, 24, 40);
    await press(page, "save-to-bank-btn");
    await calm(page);
    await slide(page, 24, 70);
    await slide(page, 25, 71);
    await device(page, "d.gestureRevert()");
    await settle(page);
    check(await said(page) === "" && !await page.evaluate(() => unsavedEdits), "a bank loaded again on the minichord isn't taken for a double tap: " + await said(page));

    // the bank it is on loaded just after connecting, and a key straight after
    await device(page, "d.unplug()");
    await device(page, "d.replug()");
    await page.waitForTimeout(400);
    await calm(page);
    await press(page, "load-bank-btn");
    await settle(page);
    await device(page, "d.key((d.live[35] + 1) % 12)");
    await settle(page);
    check(await said(page) === "1 unsaved", "connected, loaded and a key at once: the key counts: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);

    // done on the minichord while it writes a save or a reset, and reported right behind it
    await device(page, "d.flash = 250");
    await slide(page, 26, 12);
    for (const [id, what] of [["save-to-bank-btn", "a save"], ["reset-bank-btn", "a reset"]]) for (const wait of [20, 120, 235, 260]) {
      await press(page, id);
      await page.waitForTimeout(wait);
      await device(page, "d.key((d.live[35] + 1) % 12)");
      await settle(page);
      check(await said(page) === "1 unsaved" && await page.evaluate(() => unsaved.values[35] === device.banks[device.bank][35]), `a key chosen ${wait} ms into ${what} is a change: ` + await said(page));
      await press(page, "load-bank-btn");
      await calm(page);
      if (what === "a reset") { await slide(page, 26, 12); await slide(page, 27, 13); }
    }
    await press(page, "load-bank-btn");
    await calm(page);
    await pick(page, 200, 24);
    await slide(page, 201, 45);
    await slide(page, 24, 50);
    await page.evaluate(() => { const e = document.getElementById("param-26"); e.value = 33; e.dispatchEvent(new Event("input", { bubbles: true })); document.getElementById("load-bank-btn").click(); });   // dropped by the load, so not in the save
    await calm(page);
    await pick(page, 200, 24);
    await slide(page, 201, 45);
    await slide(page, 24, 50);
    await press(page, "save-to-bank-btn");
    await page.waitForTimeout(100);
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await device(page, "d.live[24]") === 45 && await said(page) === "" && await page.evaluate(() => unsaved.values[24]) === 50, "a double tap during a save isn't: " + await said(page) + await page.evaluate(() => JSON.stringify([device.live[24], device.tap, unsaved.values[24], [...unsaved.tapped], unsaved.waiting])));
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await said(page) === "", "nor let go: " + await said(page));
    await press(page, "save-to-bank-btn");
    await page.waitForTimeout(100);
    await device(page, "d.button(true)");
    await settle(page);
    await pick(page, 200, 24);
    await slide(page, 201, 45);
    await press(page, "save-to-bank-btn");
    await settle(page);
    await press(page, "save-to-bank-btn");
    await page.waitForTimeout(100);
    await device(page, "d.button(true), d.button(false)");
    await settle(page);
    await device(page, "d.doubleTap()");
    await settle(page);
    check(await device(page, "!!d.tap") && await said(page) === "" && await page.evaluate(() => unsaved.known && !unsaved.waiting), "a bank button during a save, then a double tap: nothing is a change: " + await said(page));
    await device(page, "d.doubleTap()");
    await settle(page);
    await device(page, "d.flash = 0");

    // the cable out as a save is clicked: the page hears of it seconds later
    await slide(page, 25, 61);
    await settle(page);
    await device(page, "d.plugged = false");
    await press(page, "save-to-bank-btn");
    await slide(page, 26, 62);
    await page.waitForTimeout(300);
    await device(page, "(d.unplug(), d.replug())");
    await page.waitForTimeout(400);
    await calm(page);
    check(await said(page) === "1 change, maybe not saved" && await page.evaluate(() => unsavedEdits && unsaved.changed.has(25)), "a save that never arrived: its change is still worth a warning: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);

    // the same setting moved on after that save, and one dragged on, or back to what the bank holds, with the cable out
    const comesBack = async before => { await before(); await page.waitForTimeout(300); await device(page, "(d.unplug(), d.replug())"); await page.waitForTimeout(400); await calm(page); const text = await said(page); await press(page, "load-bank-btn"); await calm(page); return text; };
    const bankHas = await device(page, "[25, 259].map(a => d.banks[d.bank][a])");
    for (const [k, a] of [25, 259].entries()) {
      const moved = async (...then) => { await slide(page, a, bankHas[k] + 3); await settle(page); await device(page, "d.plugged = false"); for (const next of then) await next(); };
      const text = [await comesBack(() => moved(() => press(page, "save-to-bank-btn"), () => slide(page, a, bankHas[k] + 5))),
        await comesBack(() => moved(() => slide(page, a, bankHas[k] + 5))),
        await comesBack(() => moved(() => slide(page, a, bankHas[k]))),
        await comesBack(() => moved(() => slide(page, a, bankHas[k]), () => press(page, "save-to-bank-btn")))];
      check(text.every(t => t === "1 change, maybe not saved"), `${a} changed, then moved on with the cable out: still worth a warning: ` + text.join(" | "));
      // but not one that was put back before, or never got there
      const none = [await comesBack(async () => { await slide(page, a, bankHas[k] + 3); await settle(page); await revert(page, a); await settle(page); }),
        await comesBack(async () => { await device(page, "d.plugged = false"); await slide(page, a, bankHas[k] + 3); }),
        await comesBack(async () => { await slide(page, a, bankHas[k] + 3); await settle(page); await press(page, "save-to-bank-btn"); await settle(page); bankHas[k] += 3; })];
      check(none.every(t => t === "saved state unknown"), `${a} reverted, never arrived or saved before the cable went: no warning: ` + none.join(" | "));
    }
    // and once back, a change is only a change
    await device(page, "(d.unplug(), d.replug())");
    await page.waitForTimeout(400);
    await calm(page);
    await slide(page, 25, bankHas[0] + 2);
    check(await said(page) === "1 change since connecting", "nothing was unsaved as it went, so a change after it is back is only that: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);

    // changed right after two reports came together: the second one's page 1 is from before that
    await device(page, "d.delay = 12");
    for (const wait of [30, 38, 46]) {
      await page.evaluate(async ([wait, v]) => { let asked = 0; device.took = m => { if (!m[1] && !m[2] && m[3] === 7) device.delay = ++asked === 2 ? 45 : 12; }; document.getElementById("load-bank-btn").click(); device.key((device.live[35] + 1) % 12); await new Promise(r => setTimeout(r, wait));
        const e = document.getElementById("param-259"); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [wait, bankHas[1] + 4]);
      await settle(page);
      check(await page.evaluate(() => currentValues[259] === device.live[259] && unsaved.changed.has(259)), `a change on page 1, ${wait} ms after two reports at once, isn't lost: ` + await said(page));
      await device(page, "(d.took = null, d.delay = 12)");
      await press(page, "load-bank-btn");
      await calm(page);
    }
    await device(page, "d.delay = 3");

    // a slider that shows a number, though its values have names
    for (const a of [23, 40, 120, 189]) {
      const shown = await page.evaluate(a => { const e = document.getElementById("param-" + a); return [e.type, e.value]; }, a);
      await slide(page, a, shown[1] === "2" ? 1 : 2);
      const mark = await page.evaluate(a => document.querySelector(`.saved-mark[data-change="${a}"]`).textContent, a);
      check(mark === `saved: ${shown[1]} ↺ revert`, `${a}'s mark says what its slider showed: ${shown} | ${mark}`);
    }
    await press(page, "load-bank-btn");
    await calm(page);

    // a snapshot the minichord no longer holds: it doesn't answer
    await press(page, "snapshot-btn");
    await device(page, "d.pushed = null");
    await press(page, "revert-btn");
    await page.waitForTimeout(700);
    await press(page, "save-to-bank-btn");
    await page.waitForTimeout(800);
    await device(page, "d.key((d.live[35] + 1) % 12)");
    await settle(page);
    check(await said(page) === "1 unsaved", "after a snapshot that never came back, a key chosen 0.8 s after a save counts: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);

    // what is done on the minichord soon after the page's own load, save or reset
    await slide(page, 24, 50);
    await press(page, "save-to-bank-btn");
    await calm(page);
    for (const [id, what] of [["load-bank-btn", "a load"], ["save-to-bank-btn", "a save"], ["reset-bank-btn", "a reset"]]) for (const wait of [40, 120, 300]) {
      await press(page, id);
      await settle(page);
      await page.waitForTimeout(wait);
      await device(page, "d.key((d.live[35] + 1) % 12)");
      await settle(page);
      check(await said(page) === "1 unsaved" && await page.evaluate(() => unsaved.values[35] === device.banks[device.bank][35]), `a key chosen ${wait} ms after ${what} is a change: ` + await said(page));
    }
    await press(page, "load-bank-btn");
    await calm(page);
    await pick(page, 200, 24);
    await slide(page, 201, 45);
    await slide(page, 24, 50);
    for (const wait of [40, 120, 300]) {
      await press(page, "save-to-bank-btn");
      await settle(page);
      await page.waitForTimeout(wait);
      await device(page, "d.doubleTap()");
      await settle(page);
      const on = await said(page);
      await device(page, "d.doubleTap()");
      await settle(page);
      check(on === "" && await said(page) === "" && await page.evaluate(() => unsaved.values[24]) === 50, `a double tap ${wait} ms after a save isn't one, on or off: ${on}|` + await said(page));
    }
    // and just before it, its report crossing the click
    await device(page, "d.delay = 12");
    for (const [id, what] of [["load-bank-btn", "a load"], ["save-to-bank-btn", "a save"], ["reset-bank-btn", "a reset"]]) for (const hand of ["d.key((d.live[35] + 1) % 12)", "d.doubleTap()"]) {
      await calm(page);
      await page.evaluate(async ([hand, id]) => { new Function("d", hand)(device); await new Promise(r => setTimeout(r, 6)); document.getElementById(id).click(); }, [hand, id]);
      await calm(page);
      check(await said(page) === "" && await page.evaluate(() => [...countedParams().keys()].every(a => unsaved.values[a] === device.base[a])), `${hand} just before ${what}: what the bank holds is right: ` + await said(page));
    }
    await device(page, "d.delay = 3");

    // set twice as a report is on its way, which has the first value, and saved at once
    await press(page, "load-bank-btn");
    await calm(page);
    await page.evaluate(async () => {
      const set = v => { const e = document.getElementById("param-259"); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, sent = controller.onSent;
      controller.onSent = (a, v) => { if (!a && (v & 127) === 7) { controller.onSent = sent; setTimeout(() => set(13), 1); } sent(a, v); };
      controller.requestCurrentData();
      set(59);
      await new Promise(r => setTimeout(r, 60));
      window.__held = currentValues[259];
      document.getElementById("save-to-bank-btn").click();
      window.__saved = unsaved.values[259];
    });
    await calm(page);
    check(await page.evaluate(() => __saved) === 13 && await device(page, "d.banks[d.bank][259]") === 13 && await said(page) === "", "saved as a report crossed the change, the value sent last is the saved one: " + await page.evaluate(() => [__held, __saved]));

    // a lock hides what the bank holds, after a reset as after a load
    await press(page, "load-bank-btn");
    await calm(page);
    for (const id of ["load-bank-btn", "reset-bank-btn"]) {
      await slide(page, 25, 20);
      await page.evaluate(() => controller.setLock(25, true));
      await page.waitForTimeout(150);
      await press(page, id);
      await calm(page);
      await page.evaluate(() => controller.setLock(25, false));
      await page.waitForTimeout(150);
      await slide(page, 25, 30);
      const mark = await page.evaluate(() => document.querySelector('.saved-mark[data-change="25"]')?.textContent);
      check(/^was: /.test(mark), "locked through " + id + ", what the bank holds isn't claimed: " + mark);
    }

    // a preset sent as a bank button's report comes in
    await press(page, "load-bank-btn");
    await calm(page);
    for (const busy of [0, 150]) {
      await page.evaluate(busy => { device.button(true); for (const end = Date.now() + busy; Date.now() < end;); document.getElementById("randomise_btn").click(); }, busy);
      await page.waitForTimeout(400);
      await settle(page);
      const missed = await page.evaluate(() => { const is = [...unsaved.changed.values()].flatMap(c => c.addresses.map(([a]) => a)); return [...countedParams().keys()].filter(a => !controller.leavesAlone(a) && device.live[a] !== device.base[a] && !is.includes(a)); });
      check(!missed.length && await page.evaluate(() => unsavedEdits), `randomised with a bank button's report on its way (${busy}), none is missed: ` + missed);
    }

    // and the other way round: a bank button while the preset is still being taken in
    for (const wait of [20, 80, 130]) {
      await press(page, "load-bank-btn");
      await calm(page);
      await page.evaluate(async wait => { document.getElementById("randomise_btn").click(); await new Promise(r => setTimeout(r, wait)); device.button(true); }, wait);
      await page.waitForTimeout(400);
      await settle(page);
      const [missed, after] = await page.evaluate(() => { const is = [...unsaved.changed.values()].flatMap(c => c.addresses.map(([a]) => a)), differ = [...countedParams().keys()].filter(a => !controller.leavesAlone(a) && device.live[a] !== device.base[a]); return [differ.filter(a => !is.includes(a)), differ.length]; });
      check(!missed.length, `a bank button ${wait} ms into a preset being sent: of ${after} settings that came after it none is missed: ` + missed);
    }

    // back to the snapshot before a reset's report is read
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 24, 71);
    await press(page, "snapshot-btn");
    await page.evaluate(() => { document.getElementById("reset-bank-btn").click(); document.getElementById("revert-btn").click(); });
    await calm(page);
    check(await device(page, "d.live[24] === 71 && d.base[24] !== 71") && await page.evaluate(() => unsavedEdits && unsaved.changed.has(24) && unsaved.values[24] !== 71), "back to the snapshot on top of a reset, the change isn't missed: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);

    // saved before a reset's report is read: the page doesn't know yet what that saved
    await slide(page, 24, 72);
    const claimed = await page.evaluate(() => { document.getElementById("reset-bank-btn").click(); document.getElementById("save-to-bank-btn").click(); return [unsaved.known, unsavedText()]; });
    check(!claimed[0] && !claimed[1], "saved on top of a reset, nothing is claimed at first: " + claimed);
    await slide(page, 259, 21);
    await calm(page);
    check(await page.evaluate(() => unsaved.values[24] === device.base[24] && device.base[24] !== 72 && unsaved.changed.has(259)), "and what the bank holds is right after: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);

    // a load that never happens
    await press(page, "load-bank-btn");
    await calm(page);
    await target(page, await page.evaluate(() => (currentBankNumber + 1) % 12));
    await page.evaluate(() => { const send = controller.device.send; controller.device.send = () => {}; document.getElementById("load-bank-btn").click(); controller.device.send = send; });
    await slide(page, 24, 55);
    await page.waitForTimeout(3100);
    await device(page, "d.key(4)");
    await settle(page);
    check(await page.evaluate(() => unsavedEdits), "a load that never came: what was changed meanwhile is still worth a warning: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);

    // straight after a bank is loaded
    await press(page, "load-bank-btn");
    await calm(page);
    await target(page, 1);
    await page.evaluate(() => { controller.requestCurrentData(); controller.requestCurrentData(); document.getElementById("load-bank-btn").click(); });
    await settle(page);
    await page.waitForTimeout(160);
    await device(page, "d.key(5)");
    await settle(page);
    check(await said(page) === "1 unsaved", "a key chosen just after a load counts: " + await said(page));
    await device(page, "d.button(true)");
    await page.waitForTimeout(60);
    await device(page, "d.key(7)");
    await settle(page);
    check(await said(page) === "1 unsaved", "and just after a bank button: " + await said(page));

    // page 1 of a report lost, late, or held back
    await press(page, "load-bank-btn");
    await calm(page);
    await slide(page, 259, 33);
    await device(page, "d.losePage1 = 1, d.key(3)");
    await page.waitForTimeout(560);
    check(await page.evaluate(() => unsaved.changed.has(259) && unsavedEdits), "a report without its page 1 doesn't lose a change there");
    await settle(page);
    check(await said(page) === "2 unsaved", "nor once it has come: " + await said(page));
    await device(page, "d.latePage1 = 700, d.button(true)");
    await page.waitForTimeout(560);
    const held = await said(page);
    await page.waitForTimeout(400);
    await device(page, "d.latePage1 = 0");
    await page.waitForTimeout(1200);
    await settle(page);
    check(held === "" && await said(page) === "", "a bank whose page 1 came late has nothing unsaved: " + held + await said(page));
    await slide(page, 259, 34);
    check(await said(page) === "1 unsaved" && /^saved: /.test((await marks(page))[0]), "and what it holds there is known: " + await marks(page));
    await page.evaluate(() => controller.pauseForKit("a kit is being sent"));
    await device(page, "d.button(true)");
    await page.waitForTimeout(700);
    await page.evaluate(() => controller.resumeAfterKit());
    await page.waitForTimeout(700);
    await settle(page);
    check(await said(page) === "" && await page.evaluate(() => unsaved.values[259] !== undefined), "nor one loaded during a kit upload: " + await said(page));

    // gone in the middle of a backup
    await page.evaluate(() => { window.__backup = backupAllBanks().catch(e => e.message); });
    await page.waitForTimeout(120);
    await device(page, "d.unplug()");
    await page.evaluate(() => __backup);
    await device(page, "d.knob(35, 7)");
    await device(page, "d.replug()");
    await page.waitForTimeout(400);
    await calm(page);
    check(await said(page) === "saved state unknown", "unplugged during a backup, nothing is known once it is back: " + await said(page));

    // a row of switches
    await press(page, "load-bank-btn");
    await calm(page);
    await page.evaluate(() => { revealSetting(236); const b = document.querySelector("#param-236 .degree-box"); b.checked = !b.checked; b.dispatchEvent(new Event("input", { bubbles: true })); });
    await revert(page, 236);
    check(await page.evaluate(() => !!document.activeElement.closest("#param-236")), "a row of switches has the focus after its revert");
    check(await page.evaluate(() => [...document.querySelectorAll("summary")].every(s => !/  $/.test(s.textContent))), "and the headings are as they were");
    await page.evaluate(() => document.querySelectorAll("[popover]").forEach(p => p.hidePopover()));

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
    // the reports of a walk through the banks aren't waited for once it is over
    const walked = async () => { await page.evaluate(() => backupAllBanks()); await page.waitForTimeout(800); await settle(page); };
    await walked();
    await device(page, "d.button(true)");
    await calm(page);
    check(await said(page) === "", "firmware 30: a bank button soon after a backup is no change: " + await said(page));
    await walked();
    await device(page, "d.key((d.live[35] + 1) % 12)");
    await settle(page);
    check(await said(page) === "1 unsaved", "firmware 30: a key soon after a backup is one: " + await said(page));
    await press(page, "load-bank-btn");
    await calm(page);
    await walked();
    await press(page, "randomise_btn");
    await page.waitForTimeout(300);
    await settle(page);
    check(await page.evaluate(() => unsaved.changed.size > 50 && [...unsaved.changed.values()].every(c => c.sure)), "firmware 30: randomised soon after a backup, each change has its saved value: " + await said(page));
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
      // the note, the count and the marks can be read in every theme, each on what is drawn behind it: 3 to 1, as
      // the dark theme's own bubble is 3.3 and the stage theme, dim on purpose, is 4
      const faint = await page.evaluate(async () => {
        const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const rgba = colour => { c.clearRect(0, 0, 1, 1); c.fillStyle = colour; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
        const light = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const behind = e => { for (; e; e = e.parentElement) { const s = getComputedStyle(e), g = /gradient/.test(s.backgroundImage) && s.backgroundImage.match(/rgba?\([^)]*\)/);
          for (const colour of [g && g[0], s.backgroundColor]) if (colour && rgba(colour)[3] > 200) return rgba(colour); } return [255, 255, 255]; };
        const contrast = e => { const [a, b] = [light(rgba(getComputedStyle(e).color)), light(behind(e))]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
        const out = [], note = document.getElementById("unsaved-note");
        for (const theme of themeList()) {
          setTheme(theme, false);
          note.showPopover();
          for (let k = 0; k < 100 && [...document.querySelectorAll('link[rel="stylesheet"]')].some(l => !l.sheet); k++) await new Promise(r => setTimeout(r, 20));
          await new Promise(r => setTimeout(r, 350));   // its colours may change slowly once it is in
          for (const at of ["#unsaved-note p", ".unsaved-places button", "#unsaved-count", ".tool-buttons .saved-mark", ".tool-buttons .saved-mark button", "#effects-sheet .saved-mark", "#effects-sheet .saved-mark button"]) {
            const e = document.querySelector(at), n = e ? contrast(e) : 0;
            if (n < 3) out.push(`${theme} ${at} ${n.toFixed(1)}`);
          }
          note.hidePopover();
        }
        return out;
      });
      check(!faint.length, "readable in every theme: " + faint.join(" | "));
      await page.context().close();
    }

  }

  if (PART === "all" || PART === "walks") {
    // ---- random walks: the page and a hand on the minichord by turns or at once, and the count is right once all is quiet ----
    const walks = parseInt(process.argv[3] ?? 40);
    let seed = parseInt(process.argv[4] ?? 1);
    const PAGES = 4, firmware = parseInt(process.argv[5] ?? 133);
    let ended = 0;
    await Promise.all(Array.from({ length: PAGES }, async (_, k) => {
      const page = await open(firmware);
      for (let w = k; w < walks; w += PAGES) {
        const result = await page.evaluate(async start => {
          let s = start * 7919 + 13;
          const n = m => (s = (s * 1103515245 + 12345) & 0x7fffffff, Math.floor(s / 65536) % m);
          const pause = ms => new Promise(r => setTimeout(r, ms)), log = [];
          const quiet = async () => { for (let q = 0; q < 4;) { await pause(12); q = device.idle() && !controller.pendingDump ? q + 1 : 0; } };
          const click = id => document.getElementById(id).click();
          const SLIDERS = [24, 25, 26, 36, 37, 38, 42, 44, 259, 270, 288, 302].filter(a => (a < 256 || controller.has_page1) && document.getElementById('param-' + a)?.type === 'range'), bank = b => { document.getElementById("bank_number_selection").value = b; };
          const behind = start % 4 === 0;
          device.delay = 1 + n(12); device.pace = behind ? 1 : 10; device.flash = n(2) ? 160 + n(155) : 0;
          bank(n(12)); click("load-bank-btn"); await quiet(); await pause(650);
          let bankMoved = 0, wrote = 0, clicked = 0, button = 0, handed = 0, mixed = behind;
          for (let i = 0; i < 25; i++) {
            const r = n(22), a = SLIDERS[n(SLIDERS.length)];
            // a hand on the minichord may cross a change made here, but no one has the other on the page's own load within a tenth of a second
            const hand = r >= 14 && r <= 16;
            if (hand) await pause(Math.max(0, bankMoved + 100 - Date.now()));
            // the minichord answering one thing as a double tap changes another can't be told from a change
            if (r === 16) await quiet();
            const moves = r >= 9 && r <= 11 || r === 13 || r === 21;
            if (moves && Date.now() - handed < 100) await pause(100);
            if (moves || r === 20) await pause(Math.max(0, clicked + 100 - Date.now()));   // nor clicks two of these faster
            if (moves || r === 20) clicked = Date.now();
            if (r === 13 && device.writing) mixed = true;
            if (moves) bankMoved = Date.now();
            if (r === 10 || r === 11) wrote = Date.now();
            if (r === 10) bankMoved = 0;   // a save takes a while, and a hand may well come into it
            if (r === 11) bankMoved += 1000;   // a key just after a reset can't always be told from one just before it
            if (hand) { await pause(Math.max(0, handed + 100 - Date.now())); handed = Date.now(); }
            if (r < 7) { const e = document.getElementById("param-" + a); e.value = +e.min + n(e.max - e.min + 1); e.dispatchEvent(new Event("input", { bubbles: true })); log.push(`set ${a} ${e.value}`); }
            else if (r < 9) { const m = [...document.querySelectorAll(".saved-mark button")]; if (m.length) m[n(m.length)].click(); log.push("revert"); }
            else if (r === 9) { bank(n(12)); log.push("load"); click("load-bank-btn"); }
            else if (r === 10) { bank(n(3) ? currentBankNumber : n(12)); log.push("save"); click("save-to-bank-btn"); }
            else if (r === 11) { bank(n(12)); log.push("reset"); click("reset-bank-btn"); }
            else if (r === 12) { log.push("snapshot"); click("snapshot-btn"); }
            else if (r === 13) { log.push("back to snapshot"); click("revert-btn"); }
            else if (r === 14) { log.push("key"); device.key(n(12)); }
            else if (r === 15) { log.push("bank button"); if (device.queue.length || unsaved.sent.at(-1)?.[2] > Date.now() - (unsaved.writes.at(-1) > Date.now() - 1500 ? 900 : 150)) mixed = true; button = Date.now(); device.button(n(2)); }
            else if (r === 16) { log.push("double tap"); device.doubleTap(); }
            else if (r === 17) { await quiet(); if (device.tap) continue; const e = document.getElementById("param-200"); e.value = [24, 25, 26][n(3)]; e.dispatchEvent(new Event("change", { bubbles: true })); log.push("double tap on " + e.value); }
            else if (r === 18) { controller.setLock(a, n(2)); log.push("lock " + a); await pause(110); }
            else if (r === 20) { while (device.queue.length > 100) await pause(20);   // two seconds behind is ten times what the real one is
              log.push("randomise"); if (Date.now() - Math.max(bankMoved, button) < 300 || Date.now() - wrote < 1500) mixed = true; handed = Date.now() + (behind ? 2000 : 250); click("randomise_btn"); await pause(60); }
            else if (r === 21) { log.push("backup"); const done = backupAllBanks(); if (n(2)) await done.catch(async () => { log.push("timed out"); await quiet(); click("load-bank-btn"); }); else { await pause(n(150)); await device.unplug(); await done.catch(() => {}); log.push("unplugged"); await device.replug(); await pause(400); await quiet(); bank(n(12)); click("load-bank-btn"); } bankMoved = Date.now(); }
            else { await quiet(); log.push("quiet"); }
            if (r === 16) await quiet();
            if (n(3) === 0) await pause(n(40));
          }
          await quiet(); await pause(130); await quiet();
          // a double tap that is on is no change, but one under it is
          const under = new Map((device.tap || []).filter(t => device.live[t.a] === t.applied).map(t => [t.a, t.saved]));
          const should = [...countedParams().keys()].filter(a => !device.locks.has(a) && a !== 244 && a !== 384 && (under.has(a) ? under.get(a) : device.live[a]) !== device.base[a]);
          const is = [...unsaved.changed.values()].flatMap(c => c.addresses.map(([a]) => a));
          const wrong = [...countedParams().keys()].filter(a => currentValues[a] !== device.live[a]);
          const from = [...unsaved.changed.values()].flatMap(c => c.addresses).filter(([a, was]) => was !== device.base[a] && was !== undefined).map(([a]) => a);   // changed too soon after a load to know
          // far behind, or a bank button and a setting crossing, or either during a save, a report can hold what was sent since it, and what the bank holds can't be told: then
          // a setting may be called changed though it isn't, but none may be missed or given a wrong value
          const spare = is.filter(a => !should.includes(a));
          const ok = should.every(a => is.includes(a)) && (!spare.length || mixed && spare.every(a => unsaved.values[a] === undefined)) && !wrong.length && !from.length && unsavedEdits === is.length > 0 && unsaved.known;
          const less = (x, y) => x.filter(a => !y.includes(a));
          return ok ? "" : `not counted ${less(should, is)} | counted though the same ${less(is, should)} | shown wrong ${wrong} | from the wrong value ${from} | known ${unsaved.known} | ${log.join(", ")}`;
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
      await page.evaluate(() => { const b = document.getElementById("preset-name"); b.value = "Longest name there can be"; b.dispatchEvent(new Event("change")); unsaved.known = false; unsaved.carried = { entries: [] }; refreshStatus(); refreshUnsaved(); });
      await settle(page);
      await page.screenshot({ path: path.join(SHOTS, `${name}-long.png`), clip: { x: 0, y: 0, width: viewport.width, height: 400 } });
      await page.evaluate(() => { unsaved.known = true; unsaved.carried = null; refreshUnsaved(); });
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
