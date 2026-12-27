// node midi_only_browser_test.js: "MIDI only" (midi_only.js) on the generated page, in headless Chrome. The
// Web MIDI is stubbed before any page script runs, so nothing can reach a real minichord: a pretend one
// answers with every setting at its default and writes down what it is sent.
//
// It needs playwright-core and Chrome, found as kits_browser_test.js finds them (PLAYWRIGHT_CORE, CHROME).
//     node midi_only_browser_test.js
//     node midi_only_browser_test.js shots FOLDER     screenshots, in every theme and on a phone
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path");

function playwright() {
  for (const t of [process.env.PLAYWRIGHT_CORE, "playwright-core", path.join(os.homedir(), "minichord-lab/tests/node_modules/playwright-core")].filter(Boolean)) {
    try { return require(t); } catch (e) { /* the next */ }
  }
  console.log("SKIP: no playwright-core (set PLAYWRIGHT_CORE to its folder)");
  process.exit(0);
}
const { chromium } = playwright();
const ROOT = process.env.MIDI_ONLY_ROOT || __dirname, SHOTS = process.argv[2] === "shots" && process.argv[3];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
let passed = 0, failed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log("FAIL " + what); } };

const text = fs.readFileSync(path.join(ROOT, "parameters.json"), "utf8");
const all = Object.entries(JSON.parse(text)).filter(([g]) => g !== "sysex_name_map").flatMap(([, v]) => v);
const NONE = all.filter(p => p.midi === "none").map(p => p.sysex_adress);

function installFake(list) {
  const live = Array(512).fill(0);
  for (const p of list) live[p.sysex_adress] = Math.round(p.default_value * (p.data_type === "float" ? parseFloat(p.float_multiplier) || 100 : 1));
  live[7] = 133;
  const d = window.device = { sent: [], live };
  const input = { name: "minichord Port 1", type: "input", state: "connected", onmidimessage: null };
  const page = n => { const out = n ? [0xF0, 0x7D, 0x6D, n] : [0xF0]; for (let i = 0; i < 256; i++) out.push(live[256 * n + i] % 128, live[256 * n + i] >> 7); return Uint8Array.from([...out, 0xF7]); };
  const output = { name: "minichord Port 1", type: "output", state: "connected", send: m => {
    if (m.length !== 6 || m[0] !== 0xF0) return;
    const a = m[1] + 128 * m[2], v = m[3] + 128 * m[4];
    if (a) { live[a] = v; d.sent.push([a, v]); }
    else if (m[3] === 0) setTimeout(() => input.onmidimessage?.({ data: page(0) }), 3);
    else if (m[3] === 7) setTimeout(() => input.onmidimessage?.({ data: page(m[4]) }), 3);
  } };
  const access = { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
}

(async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true });
  const ready = page => page.waitForFunction(() => currentBankNumber >= 0 && document.querySelector(".map-pedal.sound-only"), null, { timeout: 15000 });
  const open = async (viewport = { width: 1280, height: 900 }) => {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" }), page = await context.newPage();
    page.errors = [];
    page.on("pageerror", e => page.errors.push(e.message));
    await page.addInitScript(`(${installFake})(${JSON.stringify(all)})`);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await ready(page);
    return page;
  };
  // the settings whose control can be seen, by address, with what is folded unfolded
  const seen = (page, root = "#parameters") => page.evaluate(root => {
    const box = document.querySelector(root), folds = [...box.querySelectorAll("details:not([open])")];
    folds.forEach(d => { d.open = true; });
    const out = [...box.querySelectorAll('[id^="param-"]')].filter(e => /^param-\d+$/.test(e.id) &&
      (e.classList.contains("wave-select") ? e.nextElementSibling : e).checkVisibility()).map(e => +e.id.slice(6));
    folds.forEach(d => { d.open = false; });
    return out;
  }, root);
  const press = (page, id) => page.evaluate(id => document.getElementById(id).click(), id);
  const shut = page => page.evaluate(async () => { document.querySelectorAll(":popover-open").forEach(p => p.hidePopover()); await new Promise(r => setTimeout(r, 60)); });
  const note = (page, sheet) => page.evaluate(sheet => { const n = document.querySelector(`#${sheet}-sheet .midi-note`); return n && !n.hidden ? n.textContent : ""; }, sheet);
  const count = page => page.evaluate(() => { const n = document.getElementById("midi-only-note"); return n.hidden ? "" : document.getElementById("midi-only-count").textContent; });
  const find = async (page, query, sysex) => {
    await page.fill("#finder-input", query);
    return page.evaluate(sysex => { const hit = document.querySelector(`#finder-results [data-reveal="${sysex}"]`); return hit ? hit.textContent : [...document.querySelectorAll("#finder-results li")].map(l => l.textContent).join(" | "); }, sysex);
  };
  const choose = async (page, sysex) => { await page.click(`#finder-results [data-reveal="${sysex}"]`); await page.waitForTimeout(80); };
  const SHEETS = ["chord", "harp", "rhythm", "tuning", "drone", "effects", "vocoder", "phone", "light", "device"];

  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const [name, viewport] of [["wide", { width: 1280, height: 1000 }], ["phone", { width: 390, height: 844 }]]) {
      const page = await open(viewport);
      const themes = await page.evaluate(() => [...document.getElementById("theme-select").options].map(o => o.value));
      await press(page, "midi-only");
      await page.fill("#finder-input", "reverb level");
      for (const theme of name === "wide" ? themes : ["light", "arcade"]) {
        await page.evaluate(t => { const s = document.getElementById("theme-select"); s.value = t; s.dispatchEvent(new Event("change", { bubbles: true })); }, theme);
        await page.waitForTimeout(250);
        await page.evaluate(() => document.getElementById("settings-finder").scrollIntoView({ block: "center" }));
        await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}-button.png`) });
        await page.evaluate(() => { openSheet("harp"); document.querySelectorAll("#harp-sheet details.submenu").forEach((d, i) => { d.open = i < 3; }); });
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}-harp.png`) });
        await shut(page);
      }
      if (name === "wide") {
        await page.evaluate(() => { const s = document.getElementById("theme-select"); s.value = "light"; s.dispatchEvent(new Event("change", { bubbles: true })); });
        for (const sheet of ["chord", "effects", "rhythm", "drone"]) {
          await page.evaluate(s => { openSheet(s); document.querySelectorAll(`#${s}-sheet details.submenu`).forEach(d => { d.open = true; }); }, sheet);
          await page.waitForTimeout(150);
          await page.screenshot({ path: path.join(SHOTS, `light-${sheet}.png`) });
          await shut(page);
        }
        for (const [query, sysex] of [["reverb level", 85], ["sustain", 46], ["drone level", 373]]) {
          await page.fill("#finder-input", query);
          await page.screenshot({ path: path.join(SHOTS, `find-${sysex}.png`) });
          await choose(page, sysex);
          await page.screenshot({ path: path.join(SHOTS, `found-${sysex}.png`) });
          await shut(page);
        }
        await press(page, "show-every-setting");
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(SHOTS, "every.png"), fullPage: true });
      }
      await page.context().close();
    }
    await browser.close();
    server.close();
    return;
  }

  let page = await open();
  // every setting at once, off and on: what goes is the sound-only settings, and nothing else
  await press(page, "show-every-setting");
  const before = await seen(page);
  const control = NONE.filter(a => before.includes(a));
  check(before.length > 390 && control.length === 180, `with the filter off nearly every setting is seen: ${before.length}, sound only ${control.length}`);
  await page.evaluate(() => document.querySelectorAll("#parameters details.submenu").forEach(d => { d.open = true; }));
  const folds = () => page.evaluate(() => [...document.querySelectorAll("#parameters details")].map(d => +d.open).join(""));
  const foldsBefore = await folds();
  await page.evaluate(() => { device.sent = []; });
  await press(page, "midi-only");
  const after = await seen(page);
  check(!after.some(a => NONE.includes(a)), "on, no sound-only setting is seen: " + after.filter(a => NONE.includes(a)));
  const lost = before.filter(a => !NONE.includes(a) && !after.includes(a));
  check(!lost.length, "and every other one still is: " + lost);
  check(!after.some(a => !before.includes(a)), "nothing appears that wasn't there");
  check(await count(page) === `${control.length} sound-only settings hidden`, `the count beside the button: ${await count(page)}, seen to go ${control.length}`);
  check(await page.getAttribute("#midi-only", "aria-pressed") === "true", "the button is pressed");

  // the envelopes' rows, some of them still wanted, are there without unfolding the picture they were under;
  // and what goes with a hidden row isn't left behind
  const plain = await page.evaluate(() => {
    document.querySelectorAll("#parameters details.submenu").forEach(d => { d.open = true; });
    const out = [43, 44, 45, 47, 141].filter(a => !document.getElementById("param-" + a).checkVisibility());
    const left = ["user-kit", "talk-vocoder"].filter(id => document.getElementById(id).checkVisibility());
    return { out, left };
  });
  check(!plain.out.length, "the envelopes' MIDI settings are in plain rows: missing " + plain.out);
  check(!plain.left.length, "your own drum kit and the vocoder's voice go with their settings: " + plain.left);

  // nothing left standing empty: a heading with nothing under it, a fold or a sheet with nothing in it
  const empty = await page.evaluate(() => {
    const folds = [...document.querySelectorAll("#parameters details:not([open])")];
    folds.forEach(d => { d.open = true; });
    const visible = e => e.checkVisibility(), out = [];
    const controls = e => [e, ...e.querySelectorAll("input, select, button, .wave-strip")].some(c => c.matches("input, select, button, .wave-strip") && visible(c));
    document.querySelectorAll("#parameters h3").forEach(h => {
      if (!visible(h)) return;
      let any = false;
      for (let e = h.nextElementSibling; e && e.tagName !== "H3"; e = e.nextElementSibling) any ||= controls(e) || !!e.querySelector("svg")?.checkVisibility();   // the tuning circle is a drawing
      if (!any) out.push("h3 " + h.textContent);
    });
    document.querySelectorAll("#parameters details").forEach(d => { if (visible(d) && !controls(d)) out.push("fold " + d.querySelector("summary").textContent); });
    document.querySelectorAll("#parameters > [popover]").forEach(s => { if (visible(s) && ![...s.querySelectorAll("details.sheet-section")].some(controls)) out.push(s.id); });
    document.querySelectorAll("#parameters .voice-legend").forEach(l => { if (visible(l)) out.push("voice legend"); });
    document.querySelectorAll("#parameters .pic-svg, #parameters .pedal-face").forEach(l => { if (visible(l)) out.push("a picture"); });
    folds.forEach(d => { d.open = false; });
    return out;
  });
  check(!empty.length, "nothing stands empty: " + empty.join(", "));
  await press(page, "midi-only");
  check(String(await seen(page)) === String(before) && await folds() === foldsBefore, "off again, all is back, the folds as they were");
  check(await count(page) === "", "and the count has gone");
  check(!(await page.evaluate(() => device.sent)).length, "nothing was sent to the minichord");
  await press(page, "show-every-setting");

  // sheet by sheet
  await press(page, "midi-only");
  let sum = 0;
  for (const sheet of SHEETS) {
    await page.evaluate(s => openSheet(s), sheet);
    const said = await note(page, sheet), n = parseInt(said) || 0;
    sum += n;
    const inside = await page.evaluate(s => settingsIn(document.getElementById(`${s}-sheet`)), sheet);
    check(n === inside.filter(a => NONE.includes(a)).length, `${sheet}: ${said || "nothing hidden"}`);
    check((await seen(page, `#${sheet}-sheet`)).every(a => !NONE.includes(a)), `${sheet}: none is seen`);
    await shut(page);
  }
  check(`${sum} sound-only settings hidden` === await count(page), `the sheets add up to the count: ${sum}, ${await count(page)}`);
  const pedals = await page.evaluate(() => [...document.querySelectorAll(".map-pedal")].filter(p => p.checkVisibility()).map(p => p.dataset.sheet));
  check(String(pedals) === "tuning,effects,phone", "under the drawing, drone and vocoder have gone: " + pedals);
  check(await page.evaluate(() => document.querySelector('[data-status="effects"]').textContent) === "", "and the effects button doesn't tell the reverb");

  // the link in a sheet turns it off, and the focus stays in the sheet
  await page.evaluate(() => openSheet("chord"));
  await page.click("#chord-sheet [data-midi-show]");
  check(!await page.evaluate(() => midiOnlyOn()) && await page.evaluate(() => document.activeElement.closest("#chord-sheet") && document.getElementById("chord-sheet").matches(":popover-open")), "show them turns it off, in the open sheet");
  await shut(page);
  await press(page, "midi-only");

  // search: still found, marked, and shown alone until its sheet is closed
  const attack = all.find(p => p.sysex_adress === 85);
  check(/ · sound only, hidden$/.test(await find(page, attack.name, 85)), "search marks a hidden setting: " + await find(page, attack.name, 85));
  check(!/hidden/.test(await find(page, "transpose", 30)), "and only those");
  for (const [sysex, sheet] of [[85, "harp"], [46, "harp"], [52, "harp"], [49, "harp"], [388, "chord"], [122, "chord"], [337, "rhythm"], [373, "drone"], [260, "vocoder"], [24, "effects"]]) {
    await page.evaluate(s => openSheet(s), sheet);
    const plain = await seen(page, `#${sheet}-sheet`), before = parseInt(await note(page, sheet));
    await shut(page);
    await page.evaluate(a => revealSetting(a), sysex);
    await page.waitForTimeout(60);
    const now = await seen(page, `#${sheet}-sheet`), extra = now.filter(a => !plain.includes(a));
    check(String(extra) === String(sysex) && plain.every(a => now.includes(a)), `${sysex} is shown, and only it: ${extra}`);
    check(await page.evaluate(a => { const e = document.getElementById("param-" + a), s = e.classList.contains("wave-select") ? e.nextElementSibling : e; return s.checkVisibility() && s.getBoundingClientRect().height > 0 && s.getBoundingClientRect().width > (s.type === "checkbox" ? 0 : 90); }, sysex), `${sysex} is in view and full size without unfolding anything`);
    check((parseInt(await note(page, sheet)) || 0) === before - 1, `the ${sheet} sheet counts one fewer: ${await note(page, sheet)}`);
    await shut(page);
    check(!await page.evaluate(() => document.querySelector(".midi-peek")) && await page.evaluate(() => midiOnlyOn()), `closing the ${sheet} sheet hides it again`);
  }
  await find(page, "drone level", 373);
  await choose(page, 373);
  check(await page.evaluate(() => document.getElementById("drone-sheet").matches(":popover-open")), "a click in the search opens a sheet with nothing else in it");
  await shut(page);
  // a shown one can be changed as ever
  await page.evaluate(() => { device.sent = []; revealSetting(97); const e = document.getElementById("param-97"); e.value = 0; e.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(80);
  check(await page.evaluate(() => device.live[97]) === 0, "a setting shown this way is set as ever");
  await shut(page);

  // the way to silence the minichord itself
  const links = await page.evaluate(() => [...document.querySelectorAll("#midi-only-note [data-reveal]")].map(b => +b.dataset.reveal));
  check(String(links) === "97,197,338,373,286", "the line about silence links the five outputs: " + links);
  for (const a of links) {
    await page.click(`#midi-only-note [data-reveal="${a}"]`);
    await page.waitForTimeout(80);
    check(await page.evaluate(a => document.getElementById("param-" + a).checkVisibility(), a), `its link shows ${a}`);
    await shut(page);
  }

  // with every setting laid out, the next one found takes the last one's place
  await press(page, "show-every-setting");
  await page.evaluate(() => revealSetting(85));
  await page.evaluate(() => revealSetting(184));
  const everyNow = (await seen(page)).filter(a => NONE.includes(a));
  check(String(everyNow) === "184", "with every setting on, one hidden setting is shown at a time: " + everyNow);
  await press(page, "show-every-setting");
  check(!await page.evaluate(() => document.querySelector(".midi-peek")) && await count(page) === "180 sound-only settings hidden", "and hidden again as every setting goes: " + await count(page));

  // the sheets drawn apart: the joystick's bend and vibrato, and the harp's organ settings
  await page.evaluate(() => { setParam(243, 11); setParam(396, 1); setParam(264, 13); openControlSheet("stick"); });
  const stick = () => page.evaluate(() => ({ set: [...document.querySelectorAll("#controls-sheet-body [data-set]")].map(e => +e.dataset.set), heads: [...document.querySelectorAll("#controls-sheet-body h3")].filter(h => h.checkVisibility()).map(h => h.textContent) }));
  const on = await stick();
  check(!on.set.some(a => NONE.includes(a)) && String(on.heads) === "down", "the joystick's sheet leaves out its bend and vibrato: " + JSON.stringify(on));
  await press(page, "midi-only");
  const off = await stick();
  check([398, 399, 400, 401].every(a => off.set.includes(a)) && off.heads.includes("up"), "and has them back: " + JSON.stringify(off));
  await shut(page);
  const organ = () => page.evaluate(() => document.querySelectorAll('[data-quick="harp-organ"] [data-set]').length);
  const organOff = await organ();
  await press(page, "midi-only");
  check(organOff === 2 && await organ() === 0, `the organ under harp voice too: ${organOff}, ${await organ()}`);

  // with the count of unsaved changes (unsaved.js), once that is in the page: a hidden setting still counts,
  // its line goes with its row, and the count leads to both
  if (await page.evaluate(() => typeof paintMarks === "function")) {
    await page.evaluate(() => { if (!midiOnlyOn()) showMidiOnly(true); for (const m of [...unsaved.changed.keys()]) revertChange(m); });
    await page.waitForTimeout(800);
    await page.evaluate(() => { openSheet("harp"); document.querySelectorAll("#harp-sheet details").forEach(d => { d.open = true; }); setParam(85, 40); paintMarks(true); });
    const line = () => page.evaluate(() => { const m = document.querySelector('.saved-mark[data-change="85"]'); return m ? m.checkVisibility() : null; });
    check(await line() === false && await page.evaluate(() => unsaved.changed.has(85)), "a hidden setting's change counts, and its line is hidden with it: " + await line());
    await shut(page);
    await page.evaluate(() => showChange(85));
    await page.waitForTimeout(80);
    check(await line() === true && await page.evaluate(() => document.activeElement.id) === "param-85", "going to the change shows the setting and its line");
    await shut(page);
    check(await line() === false, "till the sheet is closed");
  }

  // in every theme, what is typed, found and said here can be read against the page behind it
  await page.fill("#finder-input", "reverb level");
  const faint = await page.evaluate(async () => {
    const select = document.getElementById("theme-select"), out = [], was = select.value;
    const rgb = c => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const behind = e => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || c[3] > 0.5) return c.slice(0, 3); } return [255, 255, 255]; };
    for (const theme of [...select.options].map(o => o.value)) {
      select.value = theme;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise(r => setTimeout(r, 60));
      for (const what of ["#finder-input", ".finder-name", "#midi-only-count", "#midi-only-note .midi-link"]) {
        const e = document.querySelector(what), a = lum(rgb(getComputedStyle(e).color).slice(0, 3)), b = lum(behind(e));
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 3) out.push(`${theme} ${what} ${ratio.toFixed(1)}`);
      }
    }
    select.value = was;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return out;
  });
  check(!faint.length, "readable in every theme: " + faint.join(", "));
  await page.fill("#finder-input", "");

  // remembered
  await page.reload();
  await ready(page);
  await page.waitForTimeout(100);
  check(await page.evaluate(() => midiOnlyOn()) && await count(page) === `${control.length} sound-only settings hidden`, "still on after a reload: " + await count(page));
  // a link to a hidden setting, the page opened by it
  for (const a of [85, 122]) {
    await page.evaluate(a => { history.replaceState(null, "", `#setting-${a}`); }, a);
    await page.reload();
    await ready(page);
    await page.waitForTimeout(150);
    check(await page.evaluate(a => { const e = document.getElementById("param-" + a), s = e.classList.contains("wave-select") ? e.nextElementSibling : e, b = s.getBoundingClientRect(); return s.checkVisibility() && b.top > 0 && b.bottom < innerHeight; }, a), `a link to setting ${a} shows it`);
    await shut(page);
    check(await count(page) === "180 sound-only settings hidden", "till its sheet is closed: " + await count(page));
  }
  await page.evaluate(() => history.replaceState(null, "", location.pathname));
  await press(page, "midi-only");
  await page.reload();
  await ready(page);
  await page.waitForTimeout(100);
  check(!await page.evaluate(() => midiOnlyOn()), "and off once it is turned off");
  check(!page.errors.length, "no errors: " + page.errors);
  await page.context().close();

  // on a phone nothing sticks out, on or off
  page = await open({ width: 360, height: 740 });
  const wide = () => page.evaluate(() => ({ finder: Math.max(...[...document.querySelectorAll("#settings-finder > *")].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect().right)), input: document.getElementById("finder-input").getBoundingClientRect().width }));
  const narrowOff = await wide();
  await press(page, "midi-only");
  const narrowOn = await wide();
  check(narrowOff.finder <= 360 && narrowOn.finder <= 360 && narrowOn.input > 250, "on a phone the search and its buttons fit: " + JSON.stringify([narrowOff, narrowOn]));
  check(!page.errors.length, "no errors on a phone: " + page.errors);

  console.log(`midi_only_browser_test: ${passed} passed, ${failed} failed`);
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log("FAIL " + e.stack); process.exit(1); });
