// node touch_browser_test.js: the page on a touch screen, in headless Chrome as an Android phone and, where
// playwright has its WebKit, as an iPhone; then as a desktop with a mouse. Checked: a tap on a setting's
// name shows its description (the title a mouse finds as a tooltip) in a line under its row, a second tap
// or a tap on the line puts it away, one at a time; the tap doesn't focus a dropdown or flip a switch,
// and a label holding its own checkbox still flips it; a scroll that starts on a name scrolls and shows
// nothing; the hover styles are for a pointer that hovers; the padlocks are a finger's size; pinch zoom
// is allowed; the page doesn't scroll sideways on a phone; iOS's 16px rule for fields parses and takes
// the fields it should. With a mouse a click on a name focuses its control and shows no tip.
//
// It needs playwright-core and Chrome, as kits_browser_test.js does: ~/minichord-lab/tests has
// playwright-core (cd ~/minichord-lab/tests && npm install), or PLAYWRIGHT_CORE names one; CHROME names the
// browser (default /usr/bin/google-chrome). The iPhone runs only if that playwright-core's WebKit is
// installed (npx playwright install webkit). Screenshots (touch-<browser>-tip.png) go into a fresh folder
// under the system's temp folder, or TOUCH_TEST_OUT.
//
//     node touch_browser_test.js

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

function playwright() {
  const tries = [process.env.PLAYWRIGHT_CORE, "playwright-core",
    path.join(os.homedir(), "minichord-lab/tests/node_modules/playwright-core")].filter(Boolean);
  for (const t of tries) {
    try { return require(t); } catch (e) { /* the next */ }
  }
  console.log("SKIP: no playwright-core (set PLAYWRIGHT_CORE to its folder, or npm install it in ~/minichord-lab/tests)");
  process.exit(0);
}
const pw = playwright();
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";

const ROOT = __dirname;
const OUT = process.env.TOUCH_TEST_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "minicontrol-touch-"));
fs.mkdirSync(OUT, {recursive: true});
const TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".webmanifest": "application/manifest+json"};
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, {"content-type": TYPES[path.extname(p)] || "application/octet-stream"});
  fs.createReadStream(p).pipe(res);
});

let failures = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) failures++; };

// every setting on the page at once, the padlocks shown (they wait for a minichord that has locks)
async function showEverything(page) {
  await page.evaluate(() => {
    const every = document.getElementById("show-every-setting");
    if (every && every.getAttribute("aria-pressed") !== "true") every.click();
    document.querySelectorAll("#parameters details").forEach(d => d.open = true);
    document.querySelectorAll(".lock-btn").forEach(b => b.hidden = false);
    document.querySelectorAll("[popover]").forEach(p => { try { p.hidePopover(); } catch (e) { /* not open */ } });
  });
}
// the first name in #parameters, shown, whose control is of this kind
const nameFor = (page, kind) => page.evaluate(kind => {
  const label = [...document.querySelectorAll('#parameters label[for^="param-"][title]')].find(l => {
    const c = document.getElementById(l.htmlFor);
    return c && l.offsetParent && (c.tagName === "SELECT" ? "select" : c.type) === kind;
  });
  return label?.htmlFor;
}, kind);
const tips = page => page.locator(".title-tip").count();

async function phone(name, type, device, launch) {
  const browser = await type.launch(launch);
  const context = await browser.newContext({...device});
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForTimeout(800);
  await showEverything(page);
  check(await page.evaluate(() => matchMedia("(hover: none)").matches), `${name}: a phone, with no hover`);

  // a slider's name: its description under the row, and away again
  const slider = await nameFor(page, "range");
  const sliderName = page.locator(`label[for="${slider}"]`);
  await sliderName.scrollIntoViewIfNeeded();
  await sliderName.tap({force: true});
  const tip = await page.evaluate(id => {
    const t = document.querySelector(".title-tip"), label = document.querySelector(`label[for="${id}"]`);
    return t && {right: t.textContent === label.title, under: t.previousElementSibling === label.parentElement};
  }, slider);
  check(tip?.right && tip?.under, `${name}: a tap on a slider's name shows its description under the row`);
  await page.screenshot({path: path.join(OUT, `touch-${name}-tip.png`)});
  await sliderName.tap({force: true});
  check(await tips(page) === 0, `${name}: a second tap puts it away`);

  // a dropdown's name (iOS sends no click for this tap): explained, the dropdown not focused
  const dropdown = await nameFor(page, "select");
  const dropdownName = page.locator(`label[for="${dropdown}"]`);
  await dropdownName.scrollIntoViewIfNeeded();
  await dropdownName.tap({force: true});
  check(await tips(page) === 1 && await page.evaluate(id => document.activeElement?.id !== id, dropdown),
    `${name}: a tap on a dropdown's name explains it without focusing the dropdown`);

  // a switch's name: explained, one tip at a time, the switch as it was
  const toggle = await nameFor(page, "checkbox");
  const was = await page.evaluate(id => document.getElementById(id).checked, toggle);
  const toggleName = page.locator(`label[for="${toggle}"]`);
  await toggleName.scrollIntoViewIfNeeded();
  await toggleName.tap({force: true});
  check(await tips(page) === 1 && await page.evaluate(([id, was]) => document.getElementById(id).checked === was, [toggle, was]),
    `${name}: a tap on a switch's name explains it, one tip at a time, and leaves the switch alone`);

  // the tip itself, tapped, goes
  await page.locator(".title-tip").tap();
  check(await tips(page) === 0, `${name}: a tap on the tip puts it away`);

  // a label that holds its own checkbox (a scale degree) still flips it
  const degree = page.locator("label.degree").first();
  await degree.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelectorAll(".degree-box").forEach(b => { b.classList.remove("inactive"); b.classList.add("active"); }));
  const degreeWas = await degree.locator("input").isChecked();
  await degree.tap();
  check(await degree.locator("input").isChecked() !== degreeWas && await tips(page) === 0,
    `${name}: a label holding its own checkbox still flips it, and shows no tip`);

  // a scroll that starts on a name: Chrome's own touch gesture (CDP), so Chrome only
  if (name === "chromium") {
    await sliderName.scrollIntoViewIfNeeded();
    const box = await sliderName.boundingBox();
    const before = await page.evaluate(() => scrollY);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.synthesizeScrollGesture", {x: Math.round(box.x + 10), y: Math.round(box.y + box.height / 2),
      yDistance: -300, gestureSourceType: "touch", speed: 800});
    await page.waitForTimeout(300);
    const scrolled = await page.evaluate(before => scrollY - before, before);
    check(scrolled > 100 && await tips(page) === 0, `${name}: a scroll that starts on a name scrolls (${scrolled}px) and shows no tip`);
  }

  // a slider in a knob's sheet ("how far it reaches", with the chord knob's alternate pointed at something):
  // the finger on it gives it the focus, so the redraws a move sets off leave the sheet alone and the
  // slider under the finger stays the same one through a drag (iOS doesn't focus a slider it drags)
  await page.evaluate(() => {
    document.querySelectorAll('[id^="param-"]').forEach(e => { e.disabled = false; e.classList.remove("inactive"); });
    const to = [...document.getElementById("param-10").options].find(o => o.value !== "0");
    setParam(10, parseInt(to.value));
  });
  await page.waitForTimeout(100);
  await page.locator('#map-list [data-control="chord"]').tap();
  const reach = page.locator("#controls-sheet input[type=range]").first();
  await reach.tap({force: true});
  const drag = await reach.evaluate(async s => {
    const focused = document.activeElement === s, ring = s.matches(":focus-visible");
    let v = parseInt(s.value);
    for (let i = 0; i < 4; i++) {
      s.value = v += 3;
      s.dispatchEvent(new Event("input", {bubbles: true}));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    return {focused, ring, kept: s.isConnected};
  });
  check(drag.focused && drag.kept, `${name}: a slider in a knob's sheet has the focus under a finger, and stays itself through a drag`);
  check(!drag.ring, `${name}: ... without a focus ring`);
  await page.evaluate(() => document.getElementById("controls-sheet").hidePopover());

  const lockHeight = await page.evaluate(() => document.querySelector(".lock-btn:not(.fixed)").getBoundingClientRect().height);
  check(lockHeight >= 32, `${name}: a padlock ${lockHeight}px tall, a finger's size`);
  const viewport = await page.evaluate(() => document.querySelector("meta[name=viewport]").content);
  check(!/user-scalable|maximum-scale/.test(viewport), `${name}: pinch zoom allowed (${viewport})`);
  const sideways = await page.evaluate(() => { scrollTo(500, scrollY); const x = scrollX; scrollTo(0, scrollY); return x; });
  check(sideways === 0, `${name}: the page doesn't scroll sideways, every setting shown (${sideways}px)`);

  // iOS's 16px for fields, which no browser here applies (only iOS knows -webkit-touch-callout): it parses,
  // and takes the number boxes and dropdowns, not the sliders or checkboxes
  const ios = await page.evaluate(() => {
    const sheet = [...document.styleSheets].find(s => s.href?.endsWith("index.css"));
    const rule = [...sheet.cssRules].find(r => r.conditionText?.includes("touch-callout"))?.cssRules[0]?.cssRules[0];
    if (!rule) return null;
    const all = sel => [...document.querySelectorAll(sel)];
    return {fields: all("input[type=number], select").every(e => e.matches(rule.selectorText)),
      others: all("input[type=range], input[type=checkbox]").some(e => e.matches(rule.selectorText)),
      size: rule.style.fontSize};
  });
  check(ios && ios.fields && !ios.others && /16px/.test(ios.size), `${name}: iOS's 16px rule parses and takes the fields, not the sliders or checkboxes`);

  check(errors.length === 0, `${name}: no errors on the page ${errors.slice(0, 2).join(" | ")}`);
  await browser.close();
}

async function desktop() {
  const browser = await pw.chromium.launch({executablePath: fs.existsSync(CHROME) ? CHROME : undefined, headless: true});
  const page = await browser.newPage({viewport: {width: 1280, height: 900}});
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForTimeout(800);
  await showEverything(page);
  check(await page.evaluate(() => matchMedia("(hover: hover)").matches), "desktop: a mouse, which hovers");
  const slider = await nameFor(page, "range");
  const sliderName = page.locator(`label[for="${slider}"]`);
  await sliderName.scrollIntoViewIfNeeded();
  await sliderName.click();
  check(await tips(page) === 0 && await page.evaluate(id => document.activeElement?.id === id, slider),
    "desktop: a click on a name focuses its slider, as it always did, and shows no tip");
  const font = await page.evaluate(() => getComputedStyle(document.querySelector("#parameters input[type=number]")).fontSize);
  check(parseFloat(font) < 16, `desktop: the number boxes keep their own size (${font})`);
  await browser.close();
}

server.listen(0, async () => {
  try {
    await phone("chromium", pw.chromium, pw.devices["Pixel 7"], {executablePath: fs.existsSync(CHROME) ? CHROME : undefined, headless: true});
    let webkit = true;
    try { await (await pw.webkit.launch()).close(); } catch (e) { webkit = false; }
    if (webkit) await phone("webkit", pw.webkit, pw.devices["iPhone 13"], {});
    else console.log("SKIP the iPhone: no WebKit for this playwright-core (npx playwright install webkit)");
    await desktop();
  } catch (e) {
    console.error(e);
    failures++;
  }
  server.close();
  console.log(`screenshots in ${OUT}`);
  console.log(failures ? `${failures} failed` : "all passed");
  process.exit(failures ? 1 : 0);
});
