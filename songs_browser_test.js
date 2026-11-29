// node songs_browser_test.js: the song sheet on the generated page, in headless Chrome. A chart pasted, a
// playlist chosen from, an HTML export opened and one dropped; then songs played against a fake minichord
// inside the page that follows the progression contract (the minichord repository's
// firmware/generator/progression.md) and keeps rhythm mode's clock as the firmware does (main.cpp: acc_begin,
// midi_clock_window, chord_memory_bar_line, chord_memory_play, the ending of rhythm fill 315): MIDI clock out
// a tick a 24th of a beat, its Start on the first beat of a bar, its Stop as rhythm mode goes off. Checked:
// the settings sent, the WRITE to the byte, chord memory starting on the bar line after the count-in, the
// bar lit as it plays, the ending in the last chorus's right bar, stop, MIDI clock out put back, a chart too
// long, and firmware without the upload. Web MIDI is stubbed out before any page script runs, so nothing can
// reach a real minichord. The fake's clock runs faster than time (a tick every few milliseconds), as the page
// counts ticks, not time.
//
// It needs playwright-core and Chrome, as kits_browser_test.js does: ~/minichord-lab/tests has
// playwright-core (cd ~/minichord-lab/tests && npm install), or PLAYWRIGHT_CORE names one; CHROME names the
// browser (default /usr/bin/google-chrome). The screenshots (song-phone.png, song-desktop.png) and the
// export file go into a fresh folder under the system's temp folder, or SONG_TEST_OUT.
//
//     node songs_browser_test.js

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const songs = require(path.join(__dirname, "songs.js"));

function playwright() {
  const tries = [process.env.PLAYWRIGHT_CORE, "playwright-core",
    path.join(os.homedir(), "minichord-lab/tests/node_modules/playwright-core")].filter(Boolean);
  for (const t of tries) {
    try { return require(t); } catch (e) { /* the next */ }
  }
  console.log("SKIP: no playwright-core (set PLAYWRIGHT_CORE to its folder, or npm install it in ~/minichord-lab/tests)");
  process.exit(0);
}
const {chromium} = playwright();
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";

const ROOT = __dirname;
const OUT = process.env.SONG_TEST_OUT || fs.mkdtempSync(path.join(os.tmpdir(), "minicontrol-song-"));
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
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- the charts: made up here ----------------------------------------------------------------------
const song = (title, style, key, chart, bpm = 0, repeats = 0) =>
  [title, "Nobody Atall", "", style, key, "", songs.MUSIC_PREFIX + songs.scramble(chart), "", bpm, repeats].join("=");
const link = (list, name) => "irealb://" + encodeURIComponent(list.join("===") + (name ? "===" + name : ""));
const SHORT = "[T44C^7 |A-7 |D-7 G7 |C6 Z";   // starts at home: the ending in its last bar
const BLUES = "{*AT44F7 |Bb7 |F7 |F7 |Bb7 |Bb7 |F7 |D7 |G-7 |C7 |F7 D7 |G-7 C7 }";
const BOSSA = "[*AT44D-7 |G7 |C^7 |A7b9 |D-7 |G7 |E-7 A7 |D-7 G7 Z";
const PLAYLIST = link([song("Short One", "Medium Swing", "C", SHORT, 300, 2), song("Test Blues", "Medium Swing", "F", BLUES, 132, 4),
  song("Made-Up Bossa", "Bossa Nova", "C", BOSSA)], "Made Up");
const LONG = "[T44" + Array.from({length: 65}, (_, i) => ["C", "F", "G7", "A-"][i % 4] + " |").join("") + "Z";

// ---- the fake minichord, run inside the page ---------------------------------------------------------
function installFake() {
  const f = window.fake = {
    version: 133, live: {}, sent: [], writes: [], infos: 0, rhythm: false, started: false, tick: -1, timer: null,
    state: 0, entries: [], start: null, endAt: null, ended: null, endingAt: null, plays: [], log: [],
    writeDelay: 1,   // ms before a WRITE's reply comes back
  };
  const crc32 = bytes => {
    let crc = 0xFFFFFFFF;
    for (const b of bytes) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1)); }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  };
  const deliver = (bytes, ms = 1) => setTimeout(() => controller.processCurrentData({data: Uint8Array.from(bytes)}), ms);
  // time signature 393's bar in eighths (0, the style's own: 4/4 for these)
  const barEighths = () => { const m = f.live[393] || 0; return m >= 1 && m <= 12 ? 2 * m : {13: 5, 14: 5, 15: 7, 16: 7, 17: 9, 18: 11, 19: 8}[m] || 8; };
  const bar = () => barEighths() * 12;
  const clockOn = () => (f.live[266] || 0) & 1;
  const clock = b => { if (clockOn()) deliver([b]); };
  // chord_memory_bar_line: the next bar line, or one just passed within a quarter of a beat
  const barLine = () => { const t = Math.max(0, f.tick), last = Math.floor(t / bar()) * bar(); return t - last <= 6 ? last : last + bar(); };
  const rhythmOn = () => {
    if (f.rhythm) return;
    f.rhythm = true; f.started = false; f.tick = -1;
    f.log.push(["rhythm on"]);
    f.timer = setInterval(step, 3);
  };
  const rhythmOff = () => {
    if (!f.rhythm) return;
    f.rhythm = false;
    clearInterval(f.timer);
    if (f.started) clock(0xFC);
    f.started = false;
    if (f.state === 2) f.state = 3;
    f.log.push(["rhythm off", f.tick]);
  };
  function step() {
    f.tick++;
    const t = f.tick;
    if (!f.started && clockOn() && t % bar() === 0) { f.started = true; clock(0xFA); }
    clock(0xF8);
    if (f.endAt != null && t >= f.endAt) { f.endAt = null; f.ended = t; rhythmOff(); }
  }
  const play = () => {
    if (f.state !== 3) return;
    if (!f.rhythm) { rhythmOn(); f.start = 0; }
    else f.start = barLine();
    f.state = 2;
  };
  controller.device = {send(bytes) {
    const m = Array.from(bytes);
    if (m.length === 6 && m[0] === 0xF0 && m[5] === 0xF7) {
      const address = m[1] + 128 * m[2], value = m[3] + 128 * m[4];
      if (address === 0) {
        f.log.push(["command", m[3], m[4]]);
        if (m[3] === 8) { if (m[4] === 1) rhythmOn(); else if (m[4] === 0) rhythmOff(); }
        return;
      }
      f.live[address] = value;
      f.sent.push({address, value, tick: f.tick});
      if (address === 266 && f.started) { clock(0xFC); f.started = false; }   // acc_clock_out_changed: a Stop, a Start again on a bar
      if (address === 287 && value === 2) { f.plays.push(f.tick); play(); }
      if (address === 287 && value === 3 && f.state === 2) f.state = 3;
      if (address === 315 && value === 3 && f.rhythm) {   // the ending: a fill to the next bar line (the one after, with less than a beat left), then off
        f.endingAt = f.tick;
        let next = (Math.floor(Math.max(0, f.tick) / bar()) + 1) * bar();
        if (next - f.tick < 24) next += bar();
        f.endAt = next;
      }
      return;
    }
    if (m[1] !== 0x7D || m[2] !== 0x70) return;
    if (f.version < 133) return;   // older firmware: not a message it knows
    const op = m[3];
    if (op === 0x05) { f.infos++; deliver([0xF0, 0x7D, 0x70, 0x45, 1, 64, f.state, f.entries.length, barEighths(), 0xF7]); return; }
    if (op === 0x01) {
      const count = m[6], body = m.slice(12, m.length - 1);
      const crc = m.slice(7, 12).reduce((v, g, i) => v + g * 2 ** (7 * i), 0);
      let status = 0;
      if (m[4] !== 1) status = 4;
      else if (m.length !== 13 + 4 * count || !count) status = 3;
      else if (crc !== crc32(body)) status = 7;
      f.writes.push({bytes: m, play: !!(m[5] & 1), tick: f.tick, status});
      if (!status) {
        f.entries = [];
        for (let k = 0; k < body.length; k += 4) f.entries.push(body.slice(k, k + 4));
        const playing = f.state === 2;
        f.state = 3;
        if (playing || (m[5] & 1)) { if (!f.rhythm) { rhythmOn(); f.start = 0; } else f.start = barLine(); f.state = 2; }
      }
      deliver([0xF0, 0x7D, 0x70, 0x41, status, f.entries.length, 0xF7], f.writeDelay);
    }
  }};
  controller.firmware_version = 1.33;
  controller.has_page1 = true;
}

(async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch({executablePath: fs.existsSync(CHROME) ? CHROME : undefined, headless: true});
  const context = await browser.newContext({viewport: {width: 1200, height: 900}});
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "requestMIDIAccess", {value: () => Promise.reject(new Error("no MIDI in the test")), configurable: true});
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error" && !/MIDI init failed|no MIDI in the test|Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  page.on("response", r => { if (r.status() >= 400 && !/\/manual\//.test(r.url())) errors.push(r.status() + " " + r.url()); });
  page.on("dialog", d => d.accept());
  await page.goto(url, {waitUntil: "load"});
  await page.waitForTimeout(800);

  // ---- the sheet, with no minichord ----
  check(await page.$eval("#song-btn", b => !!b.closest('[aria-labelledby="tool-chord-memory"]')), "a song button in the chord memory row");
  await page.click("#song-btn");
  check(await page.$eval("#song-sheet", s => s.matches(":popover-open")), "it opens the song sheet");
  await page.fill("#song-paste", "irealbook://Plain One=Me=Waltz=G=n=[T34G |C |D7 |G Z");
  await page.waitForSelector("#song-card:not([hidden])");
  check(await page.$eval("#song-name", e => e.textContent) === "Plain One" && await page.$$eval(".song-bar", b => b.length) === 4,
    "a plain irealbook:// link pasted: its title and four bars");
  check(await page.$eval("#song-feel", s => s.value) === "waltz" && await page.$eval("#song-key", s => s.selectedOptions[0].textContent) === "G (as written)",
    "its feel from its style, its own key chosen");
  check(await page.$eval("#song-play", b => b.disabled && /Connect the minichord/.test(b.title)), "play waits for a minichord");

  await page.fill("#song-paste", PLAYLIST);
  await page.waitForFunction(() => document.getElementById("song-list").options.length === 3);
  check(!await page.$eval("#song-pick", e => e.hidden) && /3 songs in Made Up/.test(await page.$eval("#song-list-name", e => e.textContent)) && await page.$eval("#song-paste", e => e.value) === "",
    "a playlist pasted: its three songs to choose from, and its name");
  await page.fill("#song-find", "blues");
  check(await page.$$eval("#song-list option", o => o.map(x => x.textContent).join()) === "Test Blues (Nobody Atall)", "find narrows the list");
  await page.selectOption("#song-list", "1");
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Test Blues");
  check(await page.$$eval(".song-bar", b => b.length) === 24 && await page.$eval("#song-tempo", e => e.value) === "132"
    && await page.$eval("#song-choruses", e => e.value) === "4" && await page.$eval("#song-feel", s => s.value) === "swing",
  "the blues: both times round drawn (24 bars), the chart's tempo and choruses, swing");
  check(await page.$eval('.song-bar[data-bar="0"]', b => b.textContent) === "AF7" && await page.$eval('.song-bar[data-bar="1"] .song-chord', c => c.textContent) === "B♭7",
    "bars drawn with the section and the chords' names");
  await page.selectOption("#song-key", "7");
  check(await page.$eval('.song-bar[data-bar="1"] .song-chord', c => c.textContent) === "C7", "moved to G, the chart follows");
  await page.selectOption("#song-key", "5");

  // an HTML export, opened and dropped
  const exportFile = path.join(OUT, "Made Up.html");
  fs.writeFileSync(exportFile, `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Made Up</title></head><body><h3><a href="${link([song("Exported Tune", "Bossa Nova", "D-", BOSSA, 150)])}">Exported Tune</a></h3><br>Made with iReal Pro</body></html>`);
  await page.setInputFiles("#song-file", exportFile);
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Exported Tune");
  check(await page.$eval("#song-feel", s => s.value) === "bossa nova" && await page.$eval("#song-key", s => s.selectedOptions[0].textContent) === "Dm (as written)",
    "an HTML export opened: its song, bossa nova, in D minor");
  const dt = await page.evaluateHandle(text => { const d = new DataTransfer(); d.setData("text/plain", text); return d; }, PLAYLIST);
  await page.dispatchEvent(".song-body", "drop", {dataTransfer: dt});
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Short One");
  check(true, "a link dropped on the sheet is read");

  // chords typed: the chart follows as they're typed, the box keeps them, and the choices stay
  await page.fill("#song-paste", "| C | Am | F G |");
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "your chords");
  const typedBars = () => page.$$eval(".song-bar", bs => bs.map(b => b.textContent).join(" | "));
  check(await typedBars() === "C | Am | FG" && await page.$eval("#song-paste", e => e.value) === "| C | Am | F G |"
    && /typed bars, in C/.test(await page.$eval("#song-about", e => e.textContent)) && await page.$eval("#song-feel", s => s.value) === "pop",
  "chords typed: drawn as bars, left in the box, pop in C");
  await page.fill("#song-tempo", "80");
  await page.dispatchEvent("#song-tempo", "change");
  await page.selectOption("#song-key", "2");
  await page.fill("#song-paste", "| C | Am | F G | C |");
  await page.waitForFunction(() => document.querySelectorAll(".song-bar").length === 4);
  check(await page.$eval("#song-tempo", e => e.value) === "80" && await page.$eval("#song-key", s => s.selectedOptions[0].textContent) === "D"
    && await typedBars() === "D | Bm | GA | D", "typed on: the tempo and the key chosen stay (C moved to D)");
  await page.fill("#song-paste", "| C | Am | F G | C |\n3/4\n| C |\n120 bpm");
  await page.waitForFunction(() => document.getElementById("song-tempo").value === "120");
  check(await page.$eval("#song-key", s => s.selectedOptions[0].textContent) === "D", "a tempo typed sets the tempo; the key chosen stays");
  const cho = path.join(OUT, "made-up.cho");
  fs.writeFileSync(cho, "{title: Made-Up Waltz}\n{artist: Nobody Atall}\n{key: G}\n{capo: 2}\n{time: 3/4}\n{start_of_verse}\n[G]one [C]two [D7]three\n{end_of_verse}\n{start_of_chorus}\n[C]four [G]five\n{end_of_chorus}\n{chorus}\n");
  await page.setInputFiles("#song-file", cho);
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Made-Up Waltz");
  check(await page.$eval("#song-feel", s => s.value) === "waltz" && await typedBars() === "verseA | D | E7 | chorusD | A | chorusD | A"
    && /Capo 2/.test(await page.$eval("#song-notes", e => e.textContent)) && /ChordPro, in A/.test(await page.$eval("#song-about", e => e.textContent)),
  "a ChordPro file opened: a waltz, in A with its capo, a chord a bar, its chorus twice, the sheet saying so");
  await page.fill("#song-paste", PLAYLIST);   // the short tune again, for what follows
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Short One");

  // ---- with the fake minichord, plugged in while the sheet is open ----
  await page.evaluate(installFake);
  await page.waitForFunction(() => !document.getElementById("song-play").disabled, null, {timeout: 3000});
  check(await page.evaluate(() => fake.infos) >= 1, "a minichord coming while the sheet is open is noticed: INFO asked, and play comes on");

  // a song with the count-in: 4 bars at 300, two choruses
  const expect = songs.planSong({chart: SHORT, key: "C"}, {feel: "swing", bpm: 300, step: 1});
  await page.click("#song-play");
  await page.waitForFunction(() => fake.writes.length === 1, null, {timeout: 3000});
  let sawCountIn = false;
  const lit = [];
  for (let k = 0; k < 400; k++) {
    const s = await page.evaluate(() => ({tick: fake.tick, bar: document.querySelector(".song-bar.now")?.dataset.bar ?? null,
      where: document.getElementById("song-where").textContent, ended: fake.ended}));
    if (s.where === "count-in") sawCountIn = true;
    if (s.bar !== null) lit.push(s);
    if (s.ended !== null) break;
    await page.waitForTimeout(15);
  }
  // the page hears the clock's Stop a moment after rhythm mode goes off, and puts MIDI clock out back then
  await page.waitForFunction(() => /The end/.test(document.getElementById("song-status").textContent), null, {timeout: 2000}).catch(() => {});
  const f = await page.evaluate(() => ({sent: fake.sent, writes: fake.writes, start: fake.start, plays: fake.plays, endingAt: fake.endingAt,
    ended: fake.ended, log: fake.log, live: fake.live}));
  const value = a => { const s = f.sent.filter(x => x.address === a); return s.length ? s[s.length - 1].value : undefined; };
  const firstOf = a => f.sent.find(x => x.address === a)?.value;
  check(same([274, 335, 334, 190, 187, 393, 35, 341].map(firstOf), [4, 9, 1, 133, 300, 4, 0, 1]),
    "the settings sent: walking bass, jazz swing drums on, a triplet shuffle, 300 bpm, 4/4, C's key signature, the count-in");
  check(same(f.log[0], ["command", 8, 0]), "rhythm mode off first, so the song starts from the top");
  check(firstOf(266) === 1 && value(266) === 0, "MIDI clock out on port 1 while it plays, and back off after");
  check(f.writes[0].status === 0 && !f.writes[0].play && same(f.writes[0].bytes, songs.writeMessage(expect.map.entries, false)),
    "the WRITE to the byte, sent stopped (the count-in comes first)");
  check(same(expect.map.entries, [[3, 4, 0, 8], [12, 5, 0, 8], [9, 5, 0, 4], [6, 3, 0, 4], [3, 8, 0, 8]]), "its entries: Cmaj7, Am7, Dm7 and G7 half a bar each, C6");
  const barTicks = 96;
  check(f.plays.length === 1 && f.plays[0] >= barTicks / 2 && f.plays[0] < barTicks && f.start === barTicks,
    `play sent halfway through the count-in's bar (tick ${f.plays[0]}), so chord memory starts on the bar line after it (${f.start})`);
  check(sawCountIn, "the sheet says count-in while the sticks play");
  const chorus = 4 * barTicks;
  const wrong = lit.filter(s => {
    const want = t => t < barTicks ? null : String(Math.floor(((t - barTicks) % chorus) / barTicks));
    return s.bar !== want(s.tick) && s.bar !== want(s.tick - 3) && s.bar !== want(s.tick - 6);
  });
  check(lit.length > 10 && !wrong.length, `the bar lit follows the clock (${lit.length} looks, ${wrong.length} wrong${wrong.length ? ": " + JSON.stringify(wrong.slice(0, 3)) : ""})`);
  const lastBar = barTicks + chorus + 3 * barTicks;
  check(f.endingAt >= lastBar && f.endingAt < lastBar + 24, `the ending sent at the start of the second chorus's last bar (tick ${f.endingAt}, the bar from ${lastBar})`);
  check(f.ended === lastBar + barTicks, `rhythm mode off on the bar line after it, the first chord struck there (tick ${f.ended})`);
  await page.waitForFunction(() => /The end/.test(document.getElementById("song-status").textContent), null, {timeout: 2000}).catch(() => {});
  check(/The end/.test(await page.$eval("#song-status", e => e.textContent)) && await page.$eval("#song-stop", b => b.disabled)
    && await page.$$eval(".song-bar.now", b => b.length) === 0, "the sheet says the end, and stop and the lit bar go");
  check(await page.evaluate(() => currentValues[187] === 300 && currentValues[274] === 4 && currentValues[266] === 0), "the page's own copy of the settings follows");
  check(await page.$eval("#param-187", e => e.value) === "300", "and so does the tempo's own control");

  // stop, with no count-in and choruses till stopped
  await page.evaluate(() => { fake.sent = []; fake.writes = []; fake.log = []; fake.ended = null; fake.plays = []; });
  await page.uncheck("#song-countin");
  await page.fill("#song-choruses", "0");
  await page.dispatchEvent("#song-choruses", "change");
  await page.click("#song-play");
  await page.waitForFunction(() => fake.writes.length === 1 && fake.tick > 200, null, {timeout: 4000});
  const g = await page.evaluate(() => ({writes: fake.writes, start: fake.start, plays: fake.plays}));
  check(g.writes[0].play && g.start === 0 && !g.plays.length, "no count-in: the WRITE plays itself, from the bar rhythm mode starts on");
  check(!await page.$eval("#song-stop", b => b.disabled) && /chorus \d+, bar \d/.test(await page.$eval("#song-where", e => e.textContent)), "playing: stop on, the chorus and bar shown");
  await page.click("#song-stop");
  await page.waitForFunction(() => /Stopped/.test(document.getElementById("song-status").textContent), null, {timeout: 2000}).catch(() => {});
  const h = await page.evaluate(() => ({log: fake.log, rhythm: fake.rhythm, clock: fake.live[266]}));
  check(same(h.log[h.log.length - 2], ["command", 8, 0]) && !h.rhythm && h.clock === 0
    && /Stopped/.test(await page.$eval("#song-status", e => e.textContent)), "stop: rhythm mode off, MIDI clock out back off, the sheet says so");

  // the choruses lowered as it plays: the ending still comes, at the end of the next chorus it can
  await page.evaluate(() => { fake.sent = []; fake.writes = []; fake.log = []; fake.ended = null; fake.endingAt = null; });
  await page.click("#song-play");
  await page.waitForFunction(() => fake.tick > 384 + 40, null, {timeout: 4000});   // into the second chorus (no count-in: it starts at 0)
  await page.fill("#song-choruses", "1");
  await page.dispatchEvent("#song-choruses", "change");
  check(await page.$eval("#song-choruses", e => e.value) === "2", "one chorus asked for in the second: two, this one the last");
  await page.waitForFunction(() => fake.ended !== null, null, {timeout: 4000}).catch(() => {});
  const k = await page.evaluate(() => ({endingAt: fake.endingAt, ended: fake.ended}));
  check(k.endingAt >= 384 + 288 && k.endingAt < 384 + 288 + 24 && k.ended === 768, `the ending in the second chorus's last bar (tick ${k.endingAt}), off at its end (${k.ended})`);
  await page.waitForTimeout(200);

  // stop pressed while the chords are on their way: nothing starts after it
  await page.check("#song-countin");
  await page.evaluate(() => { fake.sent = []; fake.writes = []; fake.log = []; fake.writeDelay = 400; });
  await page.click("#song-play");
  await page.waitForFunction(() => fake.writes.length === 1, null, {timeout: 3000});
  await page.click("#song-stop");
  await page.waitForTimeout(1300);
  const w = await page.evaluate(() => ({log: fake.log, rhythm: fake.rhythm, clock: fake.live[266]}));
  check(!w.rhythm && !w.log.some(l => l[0] === "command" && l[1] === 8 && l[2] === 1) && w.clock === 0
    && /Stopped/.test(await page.$eval("#song-status", e => e.textContent)), "stop while the WRITE's reply is on its way: rhythm mode never comes on");
  await page.evaluate(() => { fake.writeDelay = 1; });

  // a typed song played: the same WRITE as the plan's
  const typed = songs.readWrittenSong("| C | Am | F G |");
  const typedPlan = songs.planSong(typed, {feel: typed.feel, bpm: 110, step: 1});
  await page.evaluate(() => { fake.sent = []; fake.writes = []; fake.log = []; fake.ended = null; });
  await page.fill("#song-paste", "| C | Am | F G |");
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "your chords");
  await page.click("#song-play");
  await page.waitForFunction(() => fake.writes.length === 1, null, {timeout: 3000});
  const tw = await page.evaluate(() => fake.writes[0]);
  check(tw.status === 0 && same(tw.bytes, songs.writeMessage(typedPlan.map.entries, false))
    && same(typedPlan.map.entries, [[3, 1, 0, 8], [12, 2, 0, 8], [0, 1, 0, 4], [6, 1, 0, 4]]), "typed chords played: the WRITE to the byte");
  await page.click("#song-stop");
  await page.waitForTimeout(900);

  // too long, and firmware without the upload
  await page.fill("#song-paste", "irealbook://" + encodeURIComponent(`Too Long=Me=Swing=C=n=${LONG}`));
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Too Long");
  check(await page.$eval("#song-play", b => b.disabled && /65 chord changes/.test(b.title))
    && /65 chord changes/.test(await page.$eval("#song-notes", e => e.textContent)), "a chart of 65 changes: play off, and the sheet says why");
  await page.fill("#song-paste", PLAYLIST);
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Short One");
  await page.evaluate(() => { controller.firmware_version = 1.32; const s = document.getElementById("song-sheet"); s.hidePopover(); s.showPopover(); });
  check(await page.$eval("#song-play", b => b.disabled && /firmware 133 or later/.test(b.title)), "firmware 132: play off, the firmware it needs said");
  await page.evaluate(() => { controller.firmware_version = 1.33; fake.version = 132; fake.writes = []; const s = document.getElementById("song-sheet"); s.hidePopover(); s.showPopover(); });
  await page.waitForTimeout(1300);
  check(await page.$eval("#song-play", b => b.disabled && /didn't answer/.test(b.title)), "firmware that doesn't answer INFO: play off, saying so");
  check(await page.evaluate(() => fake.writes.length) === 0, "and nothing was written to it");
  await page.evaluate(() => { fake.version = 133; const s = document.getElementById("song-sheet"); s.hidePopover(); s.showPopover(); });
  await page.waitForTimeout(300);

  // pictures
  await page.selectOption("#song-list", "1");
  await page.waitForFunction(() => document.getElementById("song-name").textContent === "Test Blues");
  await page.screenshot({path: path.join(OUT, "song-desktop.png")});
  await page.setViewportSize({width: 390, height: 844});
  await page.waitForTimeout(300);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scroll on a phone");
  await page.screenshot({path: path.join(OUT, "song-phone.png")});

  check(!errors.length, "no errors on the page" + (errors.length ? ": " + errors.join("; ") : ""));
  console.log(`     screenshots and the export in ${OUT}`);
  await browser.close();
  server.close();
  console.log(failures ? `${failures} failed` : "all passed");
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
