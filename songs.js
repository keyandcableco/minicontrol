//-->>SONGS: A CHORD CHART PLAYED BY THE MINICHORD (chord memory, firmware 133)
// A song's chords, from an iReal Pro link or playlist (pasted, or its HTML export opened or dropped), laid
// out as one chorus with each chord on its beat, mapped onto the minichord's buttons and chord types, and
// sent into chord memory by Pekka Hakala's progression upload (F0 7D 70). The minichord then plays it by
// itself, in its own time, the accompaniment and the harp following it as if it had been recorded. This
// page sets the style, the tempo, the bar and the key first, counts the choruses, ends the last one with
// the minichord's own ending, and follows the bar playing by the minichord's MIDI clock out (266).
//
// The minichord repository's firmware/generator/progression.md is the contract for the messages, and this
// file follows it to the byte: songs_test.js checks the WRITE against its example and against
// minichord-bench's progression_send.py, which was tried on the hardware. iReal Pro documents its
// irealbook:// links and the chart's symbols (https://www.irealpro.com/ireal-pro-custom-chord-chart-protocol);
// irealb://, what the app shares, scrambles the chords, and unscramble() undoes that as ireal-reader does.
//
// The top half is plain functions with nothing of the page in them (reading a link, the chart's bars, one
// chorus, the buttons, the messages), which node runs in songs_test.js. The bottom half is the song sheet,
// which generate.py lays out (SONG_SHEET_HTML) and songs_browser_test.js runs in headless Chrome against a
// fake minichord.
//
// unscramble() and obfusc50() are ireal-reader's (https://github.com/pianosnake/ireal-reader), after Stephen
// Irons' accompaniser, under the MIT licence:
//   Copyright (c) Florin Alexandrescu
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
//   associated documentation files (the "Software"), to deal in the Software without restriction,
//   including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
//   and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
//   subject to the following conditions: The above copyright notice and this permission notice shall be
//   included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
//   WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
//   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
//   COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
//   CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
//   OTHER DEALINGS IN THE SOFTWARE.

(function (root) {
"use strict";

// ---- reading iReal Pro's links ---------------------------------------------------------------------
const MUSIC_PREFIX = "1r34LbKcu7";   // where an irealb:// song's scrambled chords begin

// The chords come in pieces of 50 characters, each with its first five and last five swapped, and
// characters 10 to 23 with 26 to 39; a piece with fewer than two characters after it is left as it is
function obfusc50(s) {
  const c = s.split("");
  for (let i = 0; i < 5; i++) { c[49 - i] = s[i]; c[i] = s[49 - i]; }
  for (let i = 10; i < 24; i++) { c[49 - i] = s[i]; c[i] = s[49 - i]; }
  return c.join("");
}
function unscramble(s) {
  let r = "";
  while (s.length > 50) {
    const p = s.substring(0, 50);
    s = s.substring(50);
    r += s.length < 2 ? p : obfusc50(p);
  }
  return r + s;
}
// the swaps undo themselves, so the same pieces scramble a chart (the tests make links with it)
const scramble = unscramble;

// irealb's shorthand back to the chart's own symbols: a bar line and a repeated bar, a bar line, three
// empty cells
const expand = s => s.replace(/Kcl/g, "| x").replace(/LZ/g, " |").replace(/XyQ/g, "   ");

// percent-decoding that survives a stray %: what decodeURIComponent refuses is read a byte at a time
function decode(text) {
  try { return decodeURIComponent(text); } catch (e) {
    return text.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
}

// Every iReal Pro link in a text, as {scheme, body} with the body decoded. An export's HTML has them in its
// links' href; pasted, an encoded link runs to the first space and a plain irealbook:// one (which may
// hold spaces) to the end of its line, or to the next link on it.
function findLinks(text) {
  text = String(text ?? "");
  const found = [];
  const href = /href\s*=\s*(["'])\s*(irealb(?:ook)?):\/\/([^"']*)\1/gi;
  for (let m; (m = href.exec(text));) found.push({scheme: m[2].toLowerCase(), body: decode(m[3].trim().replace(/&amp;/g, "&"))});
  if (found.length) return found;
  for (const line of text.split(/\r?\n/)) {
    const starts = [];
    const re = /irealb(?:ook)?:\/\//gi;
    for (let m; (m = re.exec(line));) starts.push(m.index);
    starts.forEach((at, k) => {
      const link = line.slice(at, k + 1 < starts.length ? starts[k + 1] : line.length);
      const scheme = /^irealbook/i.test(link) ? "irealbook" : "irealb";
      let body = link.slice(link.indexOf("://") + 3);
      if (/%[0-9A-Fa-f]{2}/.test(body)) {
        body = body.split(/\s/)[0].replace(/["'<>\]]+$/, "");
        // a bracket closing round it in markdown, not an alternate chord's
        while (body.endsWith(")") && (body.match(/\)/g) || []).length > (body.match(/\(/g) || []).length) body = body.slice(0, -1);
      } else {
        body = body.replace(/["'<>]+\s*$/, "").trim();
      }
      if (body) found.push({scheme, body: decode(body)});
    });
  }
  return found;
}

// One irealb:// song: Title=Composer==Style=Key==1r34LbKcu7<the chords, scrambled>=Comp style=BPM=Repeats,
// as the app writes it (the empty fields held other things once; the second can hold a transpose)
function readIrealbSong(text) {
  const parts = text.split("=");
  const at = parts.findIndex(p => p.startsWith(MUSIC_PREFIX));
  if (at < 0) return null;
  let style, key;
  if (at >= 5) { style = parts[3]; key = parts[4]; }
  else { const rest = parts.slice(2, at).filter(Boolean); style = rest[0]; key = rest[1]; }
  const after = parts.slice(at + 1);
  return {
    title: (parts[0] || "").trim(), composer: (parts[1] || "").trim(), style: (style || "").trim(), key: (key || "").trim(),
    chart: expand(unscramble(parts[at].slice(MUSIC_PREFIX.length))),
    compStyle: (after[0] || "").trim(), bpm: parseInt(after[1]) || 0, repeats: parseInt(after[2]) || 0,
  };
}

// The songs in a text: {name (a playlist's), songs: [{title, composer, style, key, chart, compStyle, bpm,
// repeats}]}. irealb:// joins its songs with "===", the playlist's name last; irealbook:// joins its six
// fields a song (Title=Composer=Style=Key=n=Chords) and its songs with "=".
function readSongs(text) {
  const out = {name: "", songs: []};
  for (const {scheme, body} of findLinks(text)) {
    if (scheme === "irealb") {
      const parts = body.split("===");
      if (parts.length > 1 && !parts[parts.length - 1].includes(MUSIC_PREFIX)) {
        const name = parts.pop().trim();
        if (!out.name) out.name = name;
      }
      for (const p of parts) {
        const song = readIrealbSong(p);
        if (song) out.songs.push(song);
      }
    } else {
      const f = body.split("=");
      let i = 0;
      for (; i + 6 <= f.length; i += 6) {
        out.songs.push({title: f[i].trim(), composer: f[i + 1].trim(), style: f[i + 2].trim(), key: f[i + 3].trim(),
          chart: f[i + 5], compStyle: "", bpm: 0, repeats: 0});
      }
      const rest = f.slice(i).join("=").trim();
      if (rest && !out.name) out.name = rest;
    }
  }
  return out;
}

// ---- notes, keys and chord symbols --------------------------------------------------------------------
const LETTERS = "CDEFGAB";
const NATURAL = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11};
const mod12 = n => ((n % 12) + 12) % 12;
const pcOf = note => mod12(NATURAL[note.letter] + note.acc);
const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLAT_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const ACC_SIGN = {"-2": "♭♭", "-1": "♭", 0: "", 1: "♯", 2: "♯♯"};
const noteName = note => note.letter + ACC_SIGN[note.acc];

// A key as iReal writes it (C, Db ... B, and A- for A minor): {letter, acc, minor, pc}, or C major
function readKey(text) {
  const m = /^([A-G])([#b]?)(-?)/.exec(String(text || "").trim());
  if (!m) return {letter: "C", acc: 0, minor: false, pc: 0};
  const acc = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
  return {letter: m[1], acc, minor: m[3] === "-", pc: mod12(NATURAL[m[1]] + acc)};
}
// the twelve keys a tune can be moved to, spelled as iReal spells them
const MAJOR_KEYS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const MINOR_KEYS = ["C-", "C#-", "D-", "Eb-", "E-", "F-", "F#-", "G-", "G#-", "A-", "Bb-", "B-"];
const keyOn = (minor, pc) => readKey((minor ? MINOR_KEYS : MAJOR_KEYS)[mod12(pc)]);
const keyName = key => noteName(key) + (key.minor ? "m" : "");

// A note moved from one key to another, spelled in the new one: its letter moves as the key's letter does
// (a note that would need more than a double sharp or flat is named as the new key's signature names it)
function moveNote(note, from, to) {
  if (from.pc === to.pc && from.letter === to.letter) return note;
  const letter = LETTERS[(LETTERS.indexOf(note.letter) + LETTERS.indexOf(to.letter) - LETTERS.indexOf(from.letter) + 14) % 7];
  const pc = mod12(pcOf(note) + to.pc - from.pc);
  const acc = mod12(pc - NATURAL[letter] + 6) - 6;
  if (Math.abs(acc) > 2) return readNote((signatureOf(to) in KEY_FLATS ? FLAT_NAMES : SHARP_NAMES)[pc]);
  return {letter, acc};
}
function readNote(text) {
  const m = /^([A-G])([#b♯♭]?)/.exec(text);
  return {letter: m[1], acc: /[#♯]/.test(m[2]) ? 1 : /[b♭]/.test(m[2]) ? -1 : 0};
}

// The minichord's chord types (chord_catalogue's numbering, setting 202's list): the eighteen that twelve-
// tone tuning has, as a suffix for the chord's name
const TYPE_SUFFIX = ["", "", "m", "7", "maj7", "m7", "°", "+", "6", "m6", "°7", "ø7", "sus4", "sus2", "7sus4", "maj9", "m9", "add9", "6/9"];
// iReal Pro's qualities, its protocol page's list, each with the type that plays it and whether that is
// the chord itself (true) or the nearest the minichord has
const QUALITY = {
  "": [1, true], "-": [2, true], "7": [3, true], "^": [4, true], "^7": [4, true], "-7": [5, true], "o": [6, true],
  "+": [7, true], "6": [8, true], "-6": [9, true], "o7": [10, true], "h": [11, true], "h7": [11, true],
  "-7b5": [11, true], "sus": [12, true], "7sus": [14, true], "^9": [15, true], "-9": [16, true],
  "add9": [17, true], "69": [18, true],
  "5": [1], "2": [13], "^13": [15], "^7#11": [4], "^9#11": [15], "^7#5": [4], "-69": [9], "-^7": [2], "-^9": [2],
  "-11": [16], "h9": [11], "-b6": [2], "-#5": [2], "9": [3], "7b9": [3], "7#9": [3], "7#11": [3], "7b5": [3],
  "7#5": [3], "9#11": [3], "9b5": [3], "9#5": [3], "7b13": [3], "7#9#5": [3], "7#9b5": [3], "7#9#11": [3],
  "7b9#11": [3], "7b9b5": [3], "7b9#5": [3], "7b9#9": [3], "7b9b13": [3], "7alt": [3], "13": [3], "13#11": [3],
  "13b9": [3], "13#9": [3], "7b9sus": [14], "7susadd3": [14], "9sus": [14], "13sus": [14], "7b13sus": [14],
  "11": [14], "min13": [16], "min^11": [2], "min^13": [2], "maj13#11": [15], "maj7b5": [4], "maj7#9": [4],
  "min7b6": [5], "min9b6": [16], "maj(add4)": [1], "min(add4)": [2], "7(add13)": [3],
};
const KNOWN = Object.keys(QUALITY).filter(Boolean).sort((a, b) => b.length - a.length);

// a quality the list hasn't got (charts made by hand have some): the nearest type by what it says
function guessType(q) {
  const minor = /^(-|min)/.test(q), major7 = /\^|maj/.test(q);
  const natural = /(^|[^b#\d])(9|11|13)/.test(q);   // a 9, 11 or 13 with no sharp or flat: m9, maj9
  if (/^h/.test(q)) return 11;
  if (/^o/.test(q)) return /7/.test(q) ? 10 : 6;
  if (/sus/.test(q)) return /7|9|11|13/.test(q) ? 14 : 12;
  if (minor) return major7 ? 2 : /b5/.test(q) ? 11 : natural ? 16 : /7/.test(q) ? 5 : /6/.test(q) ? 9 : 2;
  if (major7) return natural ? 15 : 4;
  if (/^\+/.test(q)) return 7;
  if (/^6/.test(q)) return /9/.test(q) ? 18 : 8;
  if (/^11/.test(q)) return 14;
  if (/^(7|9|13)/.test(q)) return 3;
  return 1;
}
function typeOf(quality) {
  const known = QUALITY[quality];
  return known ? {type: known[0], exact: known[1] === true} : {type: guessType(quality), exact: false};
}

// A quality as a player reads it: maj for iReal's triangle, m for its minus, ø, °, and real sharps and flats
function prettyQuality(q) {
  let out = q;
  const minorMajor = /^(-|min)\^/.exec(out);
  if (minorMajor) out = "m(maj" + out.slice(minorMajor[0].length) + ")";
  out = out.replace(/^\^$/, "maj7").replace(/\^/g, "maj").replace(/^-/, "m").replace(/^min/, "m")
    .replace(/^h/, "ø").replace(/^o/, "°").replace(/^69/, "6/9").replace(/-69/, "m6/9")
    .replace(/b(?=\d)/g, "♭").replace(/#(?=\d)/g, "♯");
  return out;
}
const chordName = (root, quality, bass) => noteName(root) + prettyQuality(quality) + (bass ? "/" + noteName(bass) : "");

// A chord symbol at s[i]: a root (A to G with a sharp or flat, or W: the chord before, with a new bass), a
// quality, a bass after /, then perhaps an alternate chord in brackets, iReal's small chord above, which
// isn't played. {chord: {root (null for W), quality, bass}, end}, or null when s[i] starts no chord.
function chordAt(s, i) {
  const letter = s[i];
  if (!letter || !/[A-GW]/.test(letter)) return null;
  let j = i + 1, acc = 0;
  if (letter !== "W" && (s[j] === "#" || s[j] === "b")) { acc = s[j] === "#" ? 1 : -1; j++; }
  const known = KNOWN.find(q => s.startsWith(q, j)) || "";
  const run = (/^(?:[0-9+\-^hob#]|sus|alt|add|maj|min)+/.exec(s.slice(j)) || [""])[0];
  const quality = run.length > known.length ? run : known;
  j += quality.length;
  let bass = null;
  const b = /^\/([A-G])([#b]?)/.exec(s.slice(j));
  if (b) { bass = {letter: b[1], acc: b[2] === "#" ? 1 : b[2] === "b" ? -1 : 0}; j += b[0].length; }
  if (s[j] === "(") {
    const close = s.indexOf(")", j);
    if (close > j) j = close + 1;
  }
  return {chord: {root: letter === "W" ? null : {letter, acc}, quality, bass}, end: j};
}

// ---- the chart: its bars ----------------------------------------------------------------------------
// A time signature as iReal writes it, T and two digits (T12 is 12/8)
const readTime = digits => digits === "12" ? [12, 8] : [parseInt(digits[0]), parseInt(digits[1])];

// The chart as its bars, each {cells, time, and its marks: section, ending (1-3), repeatStart, repeatEnd,
// times (a repeat's count, <8x>), final (Z), closes (], } or Z: a section ends there), segno (S), codaStart
// and codaEnd (Q before or after its cells), jump ({from: "start" or "segno", to: "coda", "fine" or an
// ending's number}, from <D.C. al Coda> and the rest), fine}. A cell is a chord, "n" (no chord), "x" or "r" (a repeat sign), or null: nothing new (a
// space, or p, iReal's slash for the chord before again). Chords and spaces are a cell each, as iReal lays
// them out, four to a bar; everything else is a mark, or isn't played (the sizes s and l, the fermata f,
// spacers Y, U, the comma that packs chords with no empty cell between). A bar opens at |, [ or { and
// closes at the next bar line; what comes after ], } or Z before the next one opens is layout, not a bar.
function parseChart(text) {
  const s = String(text || "");
  const bars = [];
  let bar = null, pending = {}, time = [4, 4];
  const close = () => {
    if (!bar) return;
    if (bar.cells.length) bars.push(bar);
    else {
      const {cells, time: t, ...marks} = bar;
      pending = {...marks, ...pending};
    }
    bar = null;
  };
  const open = repeatStart => {
    close();
    bar = {cells: [], time, ...pending};
    if (repeatStart) bar.repeatStart = true;
    pending = {};
  };
  // a mark for the bar's start: the bar open now, if nothing is in it yet, or else the next one
  const startMark = (key, value) => { if (bar && !bar.cells.length) bar[key] = value; else pending[key] = value; };
  // a mark for the bar's end: the bar open now if it has cells, or else the last one
  const endBar = () => (bar && bar.cells.length) ? bar : bars[bars.length - 1] || bar;
  const cell = c => {
    if (!bar) {
      if (c === null) return;   // layout between bars
      open(false);
    }
    bar.cells.push(c);
  };
  const staff = raw => {
    const t = raw.replace(/^\*\d\d/, "").trim();
    const into = bar || bars[bars.length - 1];
    const jump = /^(D\.C\.|D\.S\.)\s*al\s*(Coda|Fine|1st End\.?|2nd End\.?|3rd End\.?)$/i.exec(t);
    if (jump) {
      const to = jump[2].toLowerCase();
      const j = {from: /^D\.S/i.test(jump[1]) ? "segno" : "start", to: to === "coda" || to === "fine" ? to : parseInt(to)};
      if (into) into.jump = j; else pending.jump = j;
    } else if (/^fine$/i.test(t)) {
      if (into) into.fine = true;
    } else {
      const x = /^(\d+)\s*x$/i.exec(t);
      if (x) { if (into) into.times = parseInt(x[1]); else pending.times = parseInt(x[1]); }
    }
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "<") {
      const end = s.indexOf(">", i);
      staff(s.slice(i + 1, end < 0 ? s.length : end));
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    if (c === "T" && /^\d\d$/.test(s.slice(i + 1, i + 3))) {
      time = readTime(s.slice(i + 1, i + 3));
      if (bar && !bar.cells.length) bar.time = time;
      i += 3;
      continue;
    }
    if (c === "*" && /[A-Za-z]/.test(s[i + 1] || "")) { startMark("section", s[i + 1]); i += 2; continue; }
    if (c === "N" && /[0-9]/.test(s[i + 1] || "")) { const n = parseInt(s[i + 1]); if (n) startMark("ending", n); i += 2; continue; }
    if (c === "S") { startMark("segno", true); i++; continue; }
    if (c === "Q") {
      if (bar && bar.cells.length) bar.codaEnd = true; else startMark("codaStart", true);
      i++;
      continue;
    }
    if (c === "|" || c === "[") { open(false); i++; continue; }
    if (c === "{") { open(true); i++; continue; }
    if (c === "]" || c === "}" || c === "Z") {
      const b = endBar();
      if (b) {
        b.closes = true;   // a section's end
        if (c !== "]") b[c === "}" ? "repeatEnd" : "final"] = true;
      }
      close();
      i++;
      continue;
    }
    if (c === "x" || c === "r" || c === "n") { cell(c); i++; continue; }
    if (c === " " || c === "p") { cell(null); i++; continue; }
    if (c === "(") {   // an alternate chord on its own: a cell with nothing new to play
      const end = s.indexOf(")", i);
      cell(null);
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    const chord = chordAt(s, i);
    if (chord) { cell(chord.chord); i = chord.end; continue; }
    i++;
  }
  // a bar left open at the end holding only spaces is the chart's layout, not a bar
  if (bar && !bar.cells.some(c => c !== null)) bar.cells = [];
  close();
  // the repeat signs: x plays the bar before again, r the two before (again: no new chord in it)
  bars.forEach((b, k) => {
    if (hasChord(b)) return;
    b.again = true;
    if (b.cells.includes("x") && k > 0) b.cells = bars[k - 1].cells.slice();
    else if (b.cells.includes("r") && k > 1) {
      b.cells = bars[k - 2].cells.slice();
      const next = bars[k + 1];
      if (next && !hasChord(next)) { next.cells = bars[k - 1].cells.slice(); next.again = true; }
    }
  });
  return bars;
}
const hasChord = bar => bar.cells.some(c => c && typeof c === "object");

// The order the bars are played in, one chorus: repeats (twice, or as <3x> says, or as many as the
// endings), first, second and third endings, D.C. and D.S. al Coda, al Fine and al an ending, the coda
// after the sign to it (the first Q) on the way back, and the end at Z. On the way back after a D.C. or
// D.S., a repeat is played once, by its last ending. A D.C., D.S. or Fine is taken at the end of its bar,
// or of the bars after it in its section that bring no new chord (charts put the words on a chord, with a
// repeat sign after it to the section's end). With no D.C. or D.S., a coda is iReal's ending for the last
// chorus: chord memory loops one chorus, so it is left out (codaLeftOut, its bar).
function playOrder(bars) {
  const n = bars.length, order = [];
  order.codaLeftOut = -1;
  if (!n) return order;
  const sectionEnd = k => {
    let j = k;
    while (j < n - 1 && !bars[j].closes && !bars[j].repeatEnd && !bars[j + 1].section && !bars[j + 1].segno
      && !bars[j + 1].codaStart && !bars[j + 1].repeatStart && (bars[j + 1].again || !hasChord(bars[j + 1]))) j++;
    return j;
  };
  // each repeat's count: <3x> inside its braces, or as many as its endings, or two
  const timesFrom = s => {
    let most = 0, said = 0, closed = false;
    for (let k = s; k < n && (k === s || !bars[k].repeatStart); k++) {
      if (bars[k].ending) most = Math.max(most, bars[k].ending);
      if (!closed && bars[k].times) said = bars[k].times;
      if (bars[k].repeatEnd) closed = true;
    }
    return said || Math.max(2, most);
  };
  const textBar = bars.findIndex(b => b.jump);
  const jumpBar = textBar >= 0 ? sectionEnd(textBar) : -1;
  const jump = textBar >= 0 ? bars[textBar].jump : null;
  const fineText = bars.findIndex(b => b.fine);
  const fineBar = fineText >= 0 ? sectionEnd(fineText) : -1;
  const marks = [];
  bars.forEach((b, k) => {
    if (b.codaStart) marks.push({bar: k, end: false});
    if (b.codaEnd) marks.push({bar: k, end: true});
  });
  const toCoda = jumpBar >= 0 ? marks.find(m => m.bar <= jumpBar) || null : null;
  const codaMark = jumpBar >= 0 ? marks.find(m => m.bar > jumpBar) : null;
  const codaAt = codaMark ? codaMark.bar + (codaMark.end ? 1 : 0) : jumpBar >= 0 && jumpBar + 1 < n ? jumpBar + 1 : -1;
  if (jumpBar < 0 && marks.length >= 2) order.codaLeftOut = marks[1].bar + (marks[1].end ? 1 : 0);
  const segno = Math.max(0, bars.findIndex(b => b.segno));

  let i = 0, jumped = false, mode = null, back = false, guard = 0;
  let rep = {start: 0, pass: 1, times: timesFrom(0)};
  const toTheCoda = () => { i = codaAt; mode = null; };
  while (i >= 0 && i < n && guard++ < 10000) {
    const b = bars[i];
    if (i === order.codaLeftOut) break;
    if (jumped && mode === "coda" && toCoda && toCoda.bar === i && !toCoda.end) { toTheCoda(); continue; }
    if (b.repeatStart && !back) {
      const times = timesFrom(i);
      rep = {start: i, times, pass: !jumped ? 1 : typeof mode === "number" ? mode : times};
    }
    back = false;
    if (b.ending && b.ending !== rep.pass) {
      // not this time round's ending: on to the one that is, or past the repeat
      let j = i + 1;
      while (j < n && bars[j].ending !== rep.pass && !bars[j].repeatStart) j++;
      if (j < n && bars[j].ending === rep.pass) { i = j; continue; }
      j = i;
      while (j < n && !bars[j].repeatEnd) j++;
      i = j + 1;
      continue;
    }
    order.push(i);
    // the bar's end: a repeat first (a D.C. at a repeat's end goes once it's been round), then the jumps
    if (b.repeatEnd && rep.pass < rep.times && !jumped) { rep.pass++; i = rep.start; back = true; continue; }
    if (jumped && mode === "fine" && i === fineBar) break;
    if (jumped && typeof mode === "number" && b.ending === mode && b.final) break;
    if (jumped && mode === "coda" && toCoda && toCoda.bar === i && toCoda.end) { toTheCoda(); continue; }
    if (i === jumpBar && !jumped) {
      jumped = true;
      mode = jump.to;
      i = jump.from === "segno" ? segno : 0;
      continue;
    }
    if (jumped && mode === "coda" && i === jumpBar) { toTheCoda(); continue; }   // no sign to the coda passed
    if (b.final && !(!jumped && jumpBar > i)) break;
    i++;
  }
  return order;
}

// ---- one chorus, each chord on its beat --------------------------------------------------------------
// A bar of a time signature in chord memory's eighths (half the minichord's beat), how many beats a bar of
// iReal's four cells has, how many eighths a cell is then, and time signature 393's value for it. The
// minichord plays a compound metre as its beats with a triplet groove (6/8 as two, 12/8 as four), so their
// bars are two eighths a beat, the beat a dotted quarter.
function barShape(time) {
  const [num, den] = time || [4, 4];
  if (den === 4 && num >= 1 && num <= 12) return {eighths: 2 * num, beats: num, unit: 2, meter: num};
  if (den === 2 && num >= 1 && num <= 6) return {eighths: 4 * num, beats: 2 * num, unit: 2, meter: 2 * num};
  if (den === 8 && num % 3 === 0 && num <= 12) return {eighths: 2 * num / 3, beats: num / 3, unit: 2, meter: num / 3};
  if (den === 8 && [5, 7, 11].includes(num)) return {eighths: num, beats: num, unit: 1, meter: {5: 14, 7: 15, 11: 18}[num]};
  return {eighths: 8, beats: 4, unit: 2, meter: 4};
}

// Where in a bar each chord (or N.C.) starts, in eighths. A bar with as many cells as beats (or more, with
// the chords all in the first ones, as a 3/4 bar of iReal's four cells has) has a cell a beat. Fewer cells
// than beats spread over the bar on the nearest beats (two chords packed in two cells take half each);
// more, with chords past the beats, spread evenly in eighths. Two on one eighth: the later stands.
function barChords(bar, shape) {
  const n = bar.cells.length;
  const at = [];
  bar.cells.forEach((c, k) => { if (c && c !== "x" && c !== "r") at.push(k); });
  if (bar.exact) {   // a bar written out: its cells divide it evenly
    const out = [];
    for (const k of at) {
      const pos = Math.round(k * shape.eighths / n);
      if (out.length && pos <= out[out.length - 1].at) out[out.length - 1].cell = bar.cells[k];
      else if (pos < shape.eighths) out.push({at: pos, cell: bar.cells[k]});
    }
    return out;
  }
  const byBeat = n === shape.beats || (n > shape.beats && at.every(k => k < shape.beats));
  const out = [];
  for (const k of at) {
    const pos = byBeat ? k * shape.unit
      : n < shape.beats ? Math.round(k * shape.beats / n) * shape.unit
      : Math.round(k * shape.eighths / n);
    if (out.length && pos <= out[out.length - 1].at) out[out.length - 1].cell = bar.cells[k];
    else if (pos < shape.eighths) out.push({at: pos, cell: bar.cells[k]});
  }
  return out;
}

// A song as one chorus: {bars: [{chart (its bar in the chart), start and eighths (in chord memory's
// eighths), chords: [{at, cell}], section, ending}], total, meter (393's value, from its first bar), changes
// (whether its time signature changes), codaBars (a last chorus's coda left out, its bars)}. A song typed
// or written out (readWrittenSong) brings its bars already in the order they're played.
function chorusOf(song) {
  const bars = song.bars || parseChart(song.chart);
  const order = song.bars ? Object.assign(bars.map((_, k) => k), {codaLeftOut: -1}) : playOrder(bars);
  const out = [];
  let start = 0;
  for (const k of order) {
    const b = bars[k];
    const shape = barShape(b.time);
    out.push({chart: k, start, eighths: shape.eighths, chords: barChords(b, shape), section: b.section || "", ending: b.ending || 0});
    start += shape.eighths;
  }
  const first = barShape(out.length ? bars[out[0].chart].time : [4, 4]);
  return {bars: out, total: start, meter: first.meter, barEighths: first.eighths,
    changes: out.some(b => b.eighths !== first.eighths), codaBars: order.codaLeftOut >= 0 ? bars.length - order.codaLeftOut : 0};
}

// ---- the minichord's buttons ------------------------------------------------------------------------
// The columns in the panel's order, left to right; the firmware's lines run the other way (6 - column)
const COLUMNS = "FCGDAEB";
// chord key signature (setting 35): its sharps or flats, as the firmware's key_signatures and get_root_button
const KEY_SHARPS = {0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 12: 6, 13: 7, 14: 7, 15: 7, 16: 7, 17: 7, 18: 7};
const KEY_FLATS = {6: 1, 7: 2, 8: 3, 9: 4, 10: 5, 11: 6, 19: 7, 20: 7};
// the key signature that spells a key (a minor key its relative major's), by the major key's pitch class
const SIGNATURE_OF = [0, 10, 2, 8, 4, 6, 11, 1, 9, 3, 7, 5];
const signatureOf = key => SIGNATURE_OF[key.minor ? mod12(key.pc + 3) : key.pc];

// each column's pitch class in a key signature
function columnPcs(sig) {
  const acc = {F: 0, C: 0, G: 0, D: 0, A: 0, E: 0, B: 0};
  if (sig in KEY_SHARPS) {
    [...COLUMNS].slice(0, KEY_SHARPS[sig]).forEach(l => { acc[l] = 1; });
    if (sig >= 14) [...COLUMNS].slice(0, sig - 13).forEach(l => { acc[l] = 2; });
  } else if (sig in KEY_FLATS) {
    [...COLUMNS].reverse().slice(0, KEY_FLATS[sig]).forEach(l => { acc[l] = -1; });
    if (sig === 19) acc.B = -2;
  }
  return [...COLUMNS].map(l => mod12(NATURAL[l] + acc[l]));
}

// Where the minichord plays a root, and a bass under it: {column, sharp, bass (a column, or null)}. step is
// what the sharp button does (setting 31: up a semitone, or down when it is a flat). Every pitch is a
// column with the sharp off or on; a slash bass shares its chord's sharp (calculate_note_chord), so when
// no column with that same sharp plays it the bass is left out (bassDropped).
function place(rootPc, bassPc, pcs, step) {
  const ways = [];
  pcs.forEach((p, c) => { if (p === rootPc) ways.push({column: c, sharp: false}); });
  pcs.forEach((p, c) => { if (mod12(p + step) === rootPc) ways.push({column: c, sharp: true}); });
  if (bassPc == null) return {...ways[0], bass: null};
  for (const w of ways) {
    const b = pcs.findIndex(p => mod12(p + (w.sharp ? step : 0)) === bassPc);
    if (b >= 0) return {...w, bass: b};
  }
  return {...ways[0], bass: null, bassDropped: true};
}

const MAX_ENTRIES = 64;      // chord memory's size
const MAX_EIGHTHS = 127;     // an entry's longest

// A chorus on the minichord, in a key: {entries ([button, type, modifiers, eighths], WRITE's), changes
// (each chord as the chart has it and as the minichord plays it, with its bar), total, ok, why}. A chord
// the minichord plays the same as the one before it is the same entry, and a no-chord holds the one before
// (the minichord has no rest for the harmony). key: the key it is played in, from: the chart's key, sig:
// the key signature set for it, step: the sharp button's.
function mapChorus(chorus, {from, key, sig, step}) {
  const pcs = columnPcs(sig);
  const changes = [];
  const moments = [];   // {at, column, sharp, bass, type}
  let last = null;      // the chord before, for W and for no-chord
  chorus.bars.forEach((bar, b) => {
    for (const c of bar.chords) {
      const at = bar.start + c.at;
      if (c.cell === "n") {
        changes.push({at, bar: b, label: "N.C.", nc: true});
        continue;
      }
      const chord = c.cell;
      const rootNote = chord.root ? moveNote(chord.root, from, key) : last && last.root;
      if (!rootNote) continue;   // W with no chord before it
      const quality = chord.root ? chord.quality : last.quality;
      const bass = chord.bass ? moveNote(chord.bass, from, key) : null;
      last = {root: rootNote, quality};
      const {type, exact} = typeOf(quality);
      const p = place(pcOf(rootNote), bass ? pcOf(bass) : null, pcs, step);
      // the same root and bass (every pitch has its button), with the minichord's chord type
      const plays = noteName(rootNote) + TYPE_SUFFIX[type] + (p.bass != null ? "/" + noteName(bass) : "");
      changes.push({at, bar: b, label: chordName(rootNote, quality, bass), plays, approx: !exact, bassDropped: !!p.bassDropped,
        root: rootNote, quality, bass});
      const m = {at, column: p.column, sharp: p.sharp, bass: p.bass, type};
      const prev = moments[moments.length - 1];
      if (prev && prev.column === m.column && prev.sharp === m.sharp && prev.bass === m.bass && prev.type === m.type) continue;
      moments.push(m);
    }
  });
  if (!moments.length) return {entries: [], changes, total: chorus.total, ok: false, why: "This chart has no chords to play."};
  moments[0].at = 0;   // whatever comes before the first chord (a no-chord, an empty bar) is the first chord's
  const entries = [];
  moments.forEach((m, k) => {
    let left = (k + 1 < moments.length ? moments[k + 1].at : chorus.total) - m.at;
    const mods = (m.sharp ? 1 : 0) | (m.bass != null ? (m.bass + 1) << 1 : 0);
    while (left > 0) {
      const take = Math.min(left, MAX_EIGHTHS);
      entries.push([m.column * 3, m.type, mods, take]);
      left -= take;
    }
  });
  const ok = entries.length <= MAX_ENTRIES;
  return {entries, changes, total: chorus.total, ok,
    why: ok ? "" : `This chorus has ${entries.length} chord changes, and chord memory holds ${MAX_ENTRIES}.`};
}

// The bar the ending goes in on the last chorus: the minichord's ending (rhythm fill 315 = 3) fills to the
// next bar line, then strikes the chord there and lets it ring. It should strike the tune's home chord:
// the next chorus's first, when the tune starts on it, or else its last bar's, when that starts on it;
// failing both, the next chorus's first. The bar's index in the chorus.
function endingBar(chorus, changes, keyPc) {
  const bars = chorus.bars, last = bars.length - 1;
  const firstIn = b => changes.find(c => c.bar === b && !c.nc);
  const home = c => c && pcOf(c.root) === keyPc;
  if (last >= 1 && !home(changes.find(c => !c.nc)) && home(firstIn(last)) && firstIn(last).at === bars[last].start) return last - 1;
  return last;
}

// ---- chords written out: typed bars, ChordPro, chord lines ---------------------------------------------
// A song typed or pasted as chords rather than as an iReal link, read into bars the rest of this file takes
// as a chart's (parseChart's shape, the chords in iReal's spelling): {title, composer, style "", key, bpm,
// repeats 0, feel, bars, onePass, source ("chordpro", "bars" or "lines"), notes}. Three ways in, told
// apart by what is there:
//   ChordPro (https://www.chordpro.org): lyrics with [chords] in them, and {directives}. Its title, artist,
//     key, time, tempo, capo and transpose are read; verse, chorus and bridge sections, and {chorus} (the
//     chorus again); a {start_of_grid} as bars and beats. Lyrics have no timing, so a chord in them is a
//     bar. Tabs, ABC, Lilypond and other embedded blocks are skipped, and [*annotations].
//   bars typed with | between them: | C | Am | F G |. A bar's chords share it, the first ones the longer
//     where they don't divide it (C G Am in 4/4: two beats, one, one); . or / holds a beat (| C . . G7 |);
//     % is the bar before again, %% the two before; |: :| repeats, x3 after it three times, |1 and |2 its
//     endings; N.C. holds the chord before; 3/4 (any time signature) and 120 bpm can stand among them.
//   chord lines, as chord sheets put them over the lyrics: each chord a bar, x2 after a line its bars
//     twice; lyrics aren't chords, and a line like "Verse 1:" or [Chorus] starts a part.
// A blank line or a part's name starts a part. onePass is each different part once, in order (the same
// chords again are the same part), for a song longer than chord memory holds.

// the qualities people write after a root, in iReal's spelling. Brackets are dropped first (m(maj7),
// 7(b9), (add9)); ♯ and ♭ are # and b, Δ is iReal's ^, ø its h, ° its o.
const WRITTEN = {
  "": "", "maj": "", "M": "", "major": "", "m": "-", "min": "-", "mi": "-", "-": "-", "minor": "-",
  "7": "7", "dom7": "7", "9": "9", "11": "11", "13": "13", "6": "6", "maj6": "6", "M6": "6", "69": "69", "6add9": "69",
  "maj7": "^7", "M7": "^7", "Maj7": "^7", "ma7": "^7", "j7": "^7", "^": "^7", "^7": "^7", "major7": "^7",
  "maj9": "^9", "M9": "^9", "Maj9": "^9", "^9": "^9", "maj13": "^13", "M13": "^13", "^13": "^13",
  "maj7#11": "^7#11", "^7#11": "^7#11", "maj9#11": "^9#11", "maj7#5": "^7#5", "maj7b5": "maj7b5",
  "m7": "-7", "min7": "-7", "mi7": "-7", "-7": "-7", "m9": "-9", "min9": "-9", "-9": "-9", "m11": "-11", "min11": "-11",
  "-11": "-11", "m13": "min13", "min13": "min13", "m6": "-6", "min6": "-6", "-6": "-6", "m69": "-69", "-69": "-69",
  "mmaj7": "-^7", "mM7": "-^7", "mMaj7": "-^7", "minmaj7": "-^7", "-maj7": "-^7", "-^7": "-^7", "m^7": "-^7", "mmaj9": "-^9",
  "-^9": "-^9", "m7b5": "h7", "min7b5": "h7", "m7-5": "h7", "-7b5": "h7", "h7": "h7", "m9b5": "h9", "h9": "h9",
  "dim": "o", "dim7": "o7", "o7": "o7",
  "aug": "+", "+": "+", "#5": "+", "+5": "+", "aug7": "7#5", "+7": "7#5", "7+": "7#5", "7#5": "7#5", "7+5": "7#5", "7aug": "7#5",
  "7b9": "7b9", "7#9": "7#9", "7#11": "7#11", "7b5": "7b5", "7-5": "7b5", "7b13": "7b13", "7alt": "7alt", "alt": "7alt",
  "9#11": "9#11", "9b5": "9b5", "13#11": "13#11", "13b9": "13b9", "13#9": "13#9", "7b9b13": "7b9b13", "7#9#5": "7#9#5",
  "7#9b5": "7#9b5", "7b9#5": "7b9#5", "7b9#11": "7b9#11",
  "sus": "sus", "sus4": "sus", "4": "sus", "sus2": "sus2", "2": "2", "add9": "add9", "add2": "add9", "5": "5",
  "7sus": "7sus", "7sus4": "7sus", "9sus": "9sus", "9sus4": "9sus", "13sus": "13sus", "13sus4": "13sus", "7b9sus": "7b9sus",
};
// A written quality in iReal's spelling, or null when it isn't one (the rest of "Bad", "Chorus", "Ah",
// "Go"): an h or o alone is a chord only as ø or °, and one off the list (m7b9, maj7#9) needs a number in it
function writtenQuality(raw) {
  const q = raw.replace(/[()]/g, "").replace(/♯/g, "#").replace(/♭/g, "b").replace(/Δ/g, "^").replace(/ø/g, "h").replace(/°/g, "o");
  if (q in WRITTEN) return WRITTEN[q];
  if (q === "h" || q === "o") return /[ø°]/.test(raw) ? (q === "h" ? "h7" : "o") : null;
  if (!/\d/.test(q) || !/^(?:maj|min|dim|aug|sus|add|alt|m|M|[0-9#b+\-^ho])*$/.test(q)) return null;
  // iReal's spelling of its start, typeOf's guess for the rest
  return q.replace(/^(?:min|mi(?!n)|m(?!aj))/, "-").replace(/^M(?=\d)/, "^").replace(/maj/g, "^").replace(/dim/, "o").replace(/aug/, "+");
}
const readAccidental = a => /[#♯]/.test(a) ? 1 : /[b♭]/.test(a) ? -1 : 0;
// A chord as people write it (C, Am7, F#m7b5, Bb/D, Dsus4, C6/9, Ebdim7, E7(#9), Bø7, CΔ7) as a chart's
// {root, quality, bass}; "n" for N.C.; null when the word isn't a chord
function readWritten(word) {
  const t = String(word).trim().replace(/6\/9/g, "69");
  if (/^n\.?c\.?$/i.test(t)) return "n";
  const m = /^([A-G])([#b♯♭]?)(.*)$/.exec(t);
  if (!m) return null;
  let rest = m[3], bass = null;
  const slash = /\/([A-G])([#b♯♭]?)$/.exec(rest);
  if (slash) {
    bass = {letter: slash[1], acc: readAccidental(slash[2])};
    rest = rest.slice(0, slash.index);
  }
  const quality = writtenQuality(rest);
  return quality == null ? null : {root: {letter: m[1], acc: readAccidental(m[2])}, quality, bass};
}
const isChord = c => !!c && typeof c === "object";
// a key as written beside a song (G, Em, F#m, Bb, C minor) in iReal's spelling (A-), or "" (a mode's name,
// A mixolydian, is its letter's major)
function writtenKey(text) {
  const m = /^\s*([A-Ga-g])([#b♯♭]?)\s*(m(?![a-z])|min(?![a-z])|[Mm]inor|-)?/.exec(String(text || ""));
  if (!m) return "";
  return m[1].toUpperCase() + (readAccidental(m[2]) === 1 ? "#" : readAccidental(m[2]) === -1 ? "b" : "") + (m[3] ? "-" : "");
}
const keyText = key => key.letter + (key.acc === 1 ? "#" : key.acc === -1 ? "b" : "") + (key.minor ? "-" : "");
// a time signature as written (3/4, 6/8)
function writtenTime(text) {
  const m = /^\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(String(text || ""));
  return m && [2, 4, 8].includes(parseInt(m[2])) && parseInt(m[1]) >= 1 ? [parseInt(m[1]), parseInt(m[2])] : null;
}
// A line that starts with a part's name, and what follows it on the line: "Verse 1:", "[Chorus]", "(Bridge)",
// "Intro: C G Am F", "Chorus | C | G |", or a chart's section letter in brackets, "[A] | C | Dm |". {name,
// rest}, or null. Whether it is a part's name or a lyric that starts like one ("Break my heart") is the
// caller's to say, by what the rest is.
const PART_WORDS = /^(intro|verse|chorus|pre-?chorus|bridge|outro|solo|instrumental|interlude|refrain|coda|tag|ending|break|riff|hook)\b/i;
function partOf(line) {
  const t = line.trim();
  const named = name => /^[A-H]\d?$/.test(name) ? name : name.toLowerCase();
  let m = /^[[(]\s*([^\])]{1,24}?)\s*[\])]\s*:?\s*(.*)$/.exec(t);
  if (m && (PART_WORDS.test(m[1]) || /^[A-H]\d?$/.test(m[1]))) return {name: named(m[1]), rest: m[2]};
  m = /^(.{1,24}?)\s*:\s*(.*)$/.exec(t);
  if (m && PART_WORDS.test(m[1])) return {name: named(m[1]), rest: m[2]};
  if (PART_WORDS.test(t)) {
    const name = /^\S+(?:\s+\d+)?/.exec(t)[0];
    return {name: named(name), rest: t.slice(name.length)};
  }
  return null;
}
// a part's name alone on a line (a ChordPro comment, {c: Chorus}), or ""
function partName(line) {
  const part = partOf(line);
  return part && !part.rest.trim() ? part.name : "";
}

// Parts being filled with bars, every bar so far in order (for %), the time signature as it stands, and a
// repeat being read
function partsOf() {
  const parts = [], played = [];
  let part = null;
  const p = {
    time: [4, 4], parts, played, rep: {start: 0, volta: -1},
    start(label) { part = {label: label || "", bars: []}; parts.push(part); p.rep = {start: 0, volta: -1}; },
    end() { part = null; },
    get bars() { if (!part) p.start(""); return part.bars; },
    // a bar: its cells divide it evenly (exact), as written or as placeCells laid them out
    add(cells, time) {
      const bars = p.bars, bar = {cells, time: time || p.time, exact: true};
      if (!bars.length && part.label) bar.section = part.label;
      bars.push(bar);
      played.push(bar);
      return bar;
    },
    // copies of bars already there (a repeat, %, a chorus again), each its own bar
    again(list) { for (const b of list) p.add(b.cells.slice(), b.time); },
  };
  return p;
}

// A bar's cells from what was written in it, dividing it evenly. With . or / in it, a cell is a beat as
// written, and chords sharing one (C~G, an array here) split it; with chords alone, they share the bar's
// beats, the first ones the longer (C G Am in 4/4: two, one, one), or its eighths when there are more chords
// than beats.
function placeCells(words, time) {
  const holds = w => w === "." || w === "/";
  if (words.some(holds)) {
    const split = Math.max(1, ...words.map(w => Array.isArray(w) ? w.length : 1));
    return words.flatMap(w => {
      const cell = Array(split).fill(null);
      if (Array.isArray(w)) w.forEach((c, k) => { cell[Math.floor(k * split / w.length)] = c; });
      else if (!holds(w)) cell[0] = w;
      return cell;
    });
  }
  words = words.flat();
  const shape = barShape(time), n = words.length;
  const slots = n <= shape.beats ? shape.beats : n <= 2 * shape.beats ? 2 * shape.beats : n;
  const cells = Array(slots).fill(null);
  if (n <= shape.beats) {
    const base = Math.floor(slots / n), extra = slots % n;
    let at = 0;
    words.forEach((w, k) => { cells[at] = w; at += base + (k < extra ? 1 : 0); });
  } else words.forEach((w, k) => { cells[Math.round(k * slots / n)] = w; });
  return cells;
}

// A count of times written after a repeat or a line: x3, ×3, 3x, (x3)
const timesWord = w => { const m = /^\(?(?:[x×]\s*(\d+)|(\d+)\s*[x×])\)?$/i.exec(w); return m ? parseInt(m[1] || m[2]) : 0; };

// The bar line symbols of a line of bars, and the words between them: | || |. |: :| :|: |1 :|2
function barTokens(line) {
  const out = [];
  let word = "";
  const flush = () => { if (word) out.push(word); word = ""; };
  for (let i = 0; i < line.length;) {
    const c = line[i];
    if (c === "|" || (c === ":" && line[i + 1] === "|")) {
      flush();
      let j = c === ":" ? i + 2 : i + 1;
      if (line[j] === "|" || line[j] === ".") j++;
      if (line[j] === ":") j++;
      const ending = /^\d+(?![\d/])\.?>?/.exec(line.slice(j));   // |1, :|2, but not |3/4's 3
      if (ending) j += ending[0].length;
      out.push({bar: line.slice(i, j)});
      i = j;
    } else if (/\s/.test(c)) { flush(); i++; } else { word += c; i++; }
  }
  flush();
  return out;
}

// A line of bars into the part: chords, . and /, % and %%, N.C., repeats and their endings, a time
// signature. margins: ChordPro's grid, where what stands before the first bar line or after the last is a
// note in the margin; typed, it is a bar. Returns how many bars it added.
function readBars(line, p, margins) {
  const tokens = barTokens(line);
  const lines = tokens.map((t, k) => t.bar ? k : -1).filter(k => k >= 0);
  if (!lines.length) return 0;
  const from = margins ? lines[0] : 0, to = margins ? lines[lines.length - 1] + 1 : tokens.length;
  const before = p.bars.length;
  let words = [], swallow = false;
  const holds = x => x === "." || x === "/";
  const close = () => {
    let w = words;
    words = [];
    if (!w.length) return;
    // % or %% alone, or with only held beats after it (a grid's "% . . ."): the bar, or two, before again
    if ((w[0] === "%" || w[0] === "%%") && w.slice(1).every(holds)) {
      const two = w[0] === "%%";
      if (p.played.length >= (two ? 2 : 1)) p.again(p.played.slice(two ? -2 : -1));
      swallow = two;
      return;
    }
    w = w.filter(x => x !== "%" && x !== "%%");   // a % shares a bar with nothing
    if (!w.length) return;
    if (swallow && w.every(holds)) { swallow = false; return; }   // %%'s second bar
    swallow = false;
    p.add(placeCells(w, p.time));
  };
  for (let k = from; k < to; k++) {
    const t = tokens[k];
    if (t.bar) {
      close();
      const end = /^:/.test(t.bar), start = /:$/.test(t.bar), ending = parseInt((/\d+/.exec(t.bar) || [0])[0]);
      if (end) {
        const next = tokens[k + 1], times = next && !next.bar ? timesWord(next) : 0;
        if (times) k++;
        const bars = p.bars, upto = p.rep.volta >= 0 ? p.rep.volta : bars.length;
        const body = bars.slice(p.rep.start, upto);
        for (let n = 1; n < Math.max(2, times); n++) p.again(body);
        p.rep = {start: bars.length, volta: -1};
      }
      if (start) p.rep = {start: p.bars.length, volta: -1};
      if (ending === 1) p.rep.volta = p.bars.length;
      continue;
    }
    const time = writtenTime(t);
    if (time) { close(); p.time = time; continue; }
    if (timesWord(t) && k === to - 1 && !margins) {   // x2 at the end of a typed line: its bars again
      close();
      const added = p.bars.slice(before);
      for (let n = 1; n < timesWord(t); n++) p.again(added);
      continue;
    }
    if (t === "." || t === "/" || t === "%" || t === "%%") { words.push(t); continue; }
    if (t.includes("~")) {   // chords sharing a cell
      const together = t.split("~").map(readWritten).filter(Boolean);
      if (together.length) words.push(together.length === 1 ? together[0] : together);
      continue;
    }
    const ch = readWritten(t);
    if (ch) words.push(ch);
  }
  close();
  return p.bars.length - before;
}

// A song's details found in plain text: Title:, Artist: or By: (with the colon, so "By the river" stays a
// lyric), Key: G, Capo: 2 (or "2nd fret", or none), Tempo: 120, Time: 3/4; false for a line that isn't one
function plainMeta(line, meta) {
  const m = /^\s*(title|artist|by|key|capo|tempo|bpm|time)\b\s*([:=])?\s*(.+?)\s*$/i.exec(line);
  if (!m) return false;
  const what = m[1].toLowerCase(), value = m[3];
  if (["title", "artist", "by"].includes(what) && !m[2]) return false;
  if (what === "title") meta.title = meta.title || value;
  else if (what === "artist" || what === "by") meta.composer = meta.composer || value;
  else if (what === "key") { if (!writtenKey(value)) return false; meta.key = meta.key || writtenKey(value); }
  else if (what === "capo") {
    const n = /^(\d+)/.exec(value);
    if (n) meta.capo = parseInt(n[1]);
    else if (/^(no|none)\b/i.test(value)) meta.capo = 0;
    else return false;
  } else if (what === "tempo" || what === "bpm") { const n = parseInt(value); if (!(n > 0)) return false; meta.tempo = meta.tempo || n; }
  else { const t = writtenTime(value); if (!t) return false; meta.time = t; }
  return true;
}

// ChordPro: directives, sections, grids, and chords in the lyrics (a bar each)
function readChordPro(text) {
  const p = partsOf(), meta = {}, notes = [];
  let skip = null, grid = false, section = false, chorus = null, lyricChords = 0;
  // a section's name: its label="...", or the words after the directive (after a grid's shape, 4x4)
  const label = (value, fallback) => {
    const a = /label\s*=\s*(["'])(.*?)\1/i.exec(value);
    if (a) return a[2].trim().toLowerCase() || fallback;
    const rest = value.replace(/\w+\s*=\s*(["']).*?\1/g, "").replace(/^\d+(?:\+\d+)?(?:x\d+)?(?:\+\d+)?\s*/, "").trim();
    return rest.toLowerCase() || fallback;
  };
  const directive = (name, value) => {
    name = {t: "title", st: "subtitle", c: "comment", ci: "comment", cb: "comment", comment_italic: "comment",
      comment_box: "comment", highlight: "comment", soc: "start_of_chorus", eoc: "end_of_chorus", sov: "start_of_verse",
      eov: "end_of_verse", sob: "start_of_bridge", eob: "end_of_bridge", sot: "start_of_tab", eot: "end_of_tab",
      sog: "start_of_grid", eog: "end_of_grid"}[name] || name;
    if (name === "meta") { const m = /^(\S+)\s+(.*)$/.exec(value); if (m) directive(m[1].toLowerCase(), m[2]); return; }
    if (name === "title") meta.title = meta.title || value;
    else if (name === "artist" || name === "composer") meta.artist = meta.artist || value;
    else if (name === "subtitle") meta.subtitle = meta.subtitle || value;
    else if (name === "key") meta.key = meta.key || writtenKey(value);
    else if (name === "time") { const t = writtenTime(value); if (t) { p.time = t; meta.time = meta.time || t; } }
    else if (name === "tempo") meta.tempo = meta.tempo || parseInt(value) || 0;
    else if (name === "capo") meta.capo = parseInt(value) || 0;
    else if (name === "transpose") meta.transpose = meta.transpose ?? (parseInt(value) || 0);
    else if (name === "comment") { const part = partName(value); if (part) p.start(part); }
    else if (name === "chorus") {
      if (!chorus || !chorus.length) return;
      p.start(label(value, "chorus"));
      p.again(chorus);
      p.end();
    } else if (/^start_of_/.test(name)) {
      const what = name.slice(9);
      if (["tab", "abc", "ly", "svg", "textblock"].includes(what)) {   // not chords: skipped to its end
        skip = new RegExp(`^\\{\\s*(?:end_of_${what}${what === "tab" ? "|eot" : ""})\\s*\\}$`, "i");
        return;
      }
      if (what === "grid") grid = true;
      section = true;
      p.start(label(value, what === "grid" ? "" : what));
    } else if (/^end_of_/.test(name)) {
      if (name === "end_of_grid") grid = false;
      if (name === "end_of_chorus" && p.parts.length) chorus = p.parts[p.parts.length - 1].bars;
      section = false;
      p.end();
    }
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (skip) { if (skip.test(line)) skip = null; continue; }
    if (line.startsWith("#")) continue;
    const d = /^\{\s*([A-Za-z_]+)\s*(?::\s*(.*?)|\s+(.*?))?\s*\}$/.exec(line);
    if (d) { directive(d[1].toLowerCase(), (d[2] ?? d[3] ?? "").trim()); continue; }
    if (!line) { if (!section && p.parts.length) p.end(); continue; }   // a blank line ends a part, not a section
    if (grid) { readBars(line, p, true); continue; }
    for (const m of line.matchAll(/\[([^\]]*)\]/g)) {
      const c = m[1].trim();
      if (!c || c.startsWith("*")) continue;
      const chord = readWritten(c);
      if (chord) { p.add([chord]); lyricChords++; }
    }
  }
  if (lyricChords) notes.push("ChordPro gives the chords in the lyrics no timing, so each one is a bar here: a {start_of_grid} in the file, or bars typed with |, set beats.");
  meta.composer = meta.artist || meta.subtitle || "";   // the artist, before a subtitle
  return writtenSong(p.parts, meta, "chordpro", notes);
}

// a line of chords and nothing else (bar the marks a chord line can have: %, x2, a time signature)
const chordish = w => readWritten(w) || w === "%" || writtenTime(w) || timesWord(w);
const chordLine = text => { const words = text.trim().split(/\s+/); return words.every(chordish) && words.some(w => readWritten(w)); };

// Chords not in ChordPro: lines of bars typed with |, or chord lines over lyrics (a chord a bar)
function readChordLines(text) {
  const p = partsOf(), meta = {}, notes = [];
  let source = "", sawChord = false;
  for (const raw of text.split("\n")) {
    let line = raw.replace(/\t/g, " ").trimEnd();
    if (!line.trim()) { if (p.parts.length) p.end(); continue; }
    if (/^\s*no capo\s*$/i.test(line)) continue;
    const time = writtenTime(line);
    if (time) { p.time = time; continue; }
    const tempo = /(\d{2,3})\s*bpm\b/i.exec(line);
    if (tempo && line.replace(tempo[0], "").trim() === "") { meta.tempo = meta.tempo || parseInt(tempo[1]); continue; }
    if (plainMeta(line, meta)) { if (meta.time) p.time = meta.time; continue; }
    // a part's name: alone (x2 after it is the player's), or before its chords; before lyrics it's a lyric
    const part = partOf(line);
    if (part) {
      const rest = part.rest.trim();
      if (!rest || timesWord(rest)) { p.start(part.name); continue; }
      if (rest.includes("|") || chordLine(rest)) { p.start(part.name); line = rest; }
    }
    if (line.includes("|")) {
      const bare = tempo ? line.replace(tempo[0], " ") : line;
      if (tempo) meta.tempo = meta.tempo || parseInt(tempo[1]);
      if (readBars(bare, p, false)) { source = source || "bars"; sawChord = true; }
      continue;
    }
    if (chordLine(line)) {
      const words = line.trim().split(/\s+/), before = p.bars.length;
      for (const w of words) {
        const t = writtenTime(w);
        if (t) { p.time = t; continue; }
        if (timesWord(w)) { const added = p.bars.slice(before); for (let n = 1; n < timesWord(w); n++) p.again(added); continue; }
        if (w === "%") { if (p.played.length) p.again(p.played.slice(-1)); continue; }
        p.add([readWritten(w)]);
      }
      source = source || "lines";
      sawChord = true;
      continue;
    }
    if (!sawChord && !meta.title && line.trim().length <= 60 && !/[[\]{}]/.test(line)) meta.title = line.trim();   // the first words above the chords
  }
  if (source === "lines") notes.push("A chord sheet gives its chords no timing, so each one is a bar here: type bars with | to set beats.");
  return writtenSong(p.parts, meta, source || "bars", notes);
}

// The song from its parts: the key (as written, or the first chord's), the chords as they sound with a
// capo or transpose, the feel its time signature suggests, and each different part once for onePass
function writtenSong(parts, meta, source, notes) {
  const kept = parts.filter(part => part.bars.length);
  const bars = kept.flatMap(part => part.bars);
  const first = bars.flatMap(bar => bar.cells).find(isChord);
  if (!first) return null;
  let key = readKey(meta.key || keyText({...first.root, minor: /^(-|min)/.test(first.quality)}));
  const shift = (meta.capo || 0) + (meta.transpose || 0);
  if (mod12(shift)) {
    const to = keyOn(key.minor, key.pc + shift);
    const move = note => moveNote(note, key, to);
    for (const bar of bars) bar.cells = bar.cells.map(c => isChord(c) ? {...c, root: move(c.root), bass: c.bass && move(c.bass)} : c);
    notes.push(meta.capo ? `Capo ${meta.capo}: the chords as they sound, ${meta.capo} semitone${meta.capo === 1 ? "" : "s"} up, in ${keyName(to)}.`
      : `Transposed ${shift} semitone${Math.abs(shift) === 1 ? "" : "s"}, as the file says.`);
    key = to;
  }
  const seen = new Set(), once = [];
  for (const part of kept) {
    const chords = JSON.stringify(part.bars.map(bar => bar.cells.map(c => isChord(c) ? chordName(c.root, c.quality, c.bass) : c)));
    if (!seen.has(chords)) { seen.add(chords); once.push(part); }
  }
  const time = bars[0].time;
  const feel = time[0] === 3 && time[1] === 4 ? "waltz" : time[1] === 8 && time[0] % 3 === 0 ? "six eight" : "pop";
  return {title: meta.title || "", composer: meta.composer || "", style: "", compStyle: "", key: keyText(key), bpm: meta.tempo || 0,
    repeats: 0, feel, bars, onePass: once.length < kept.length ? once.flatMap(part => part.bars) : null, source, notes};
}

// What kind of text this is: ChordPro (a {directive}, or a [chord] in a line of lyrics), or chords written
// out (where [A] before bars is a chart's section letter, not a chord). Ultimate Guitar's [ch] and [tab]
// marks come off first.
function readWrittenSong(text) {
  const t = String(text || "").replace(/\r/g, "").replace(/\[\/?(?:ch|tab)\]/g, "");
  const lyricChord = line => {
    if (!(line.match(/\[[^\]\n]{1,16}\]/g) || []).some(b => isChord(readWritten(b.slice(1, -1))))) return false;
    return line.replace(/\[[^\]\n]*\]/g, " ").split(/\s+/).some(w => /[a-z]/i.test(w) && !chordish(w));
  };
  const chordPro = /^\s*\{\s*[A-Za-z_]+/m.test(t) || t.split("\n").some(lyricChord);
  return chordPro ? readChordPro(t) : readChordLines(t);
}

// ---- the feel: the minichord's style for an iReal style ------------------------------------------------
// Each: rhythm style (274), drum groove (335), shuffle (190, in hundredths: 133 is a triplet swing) and a
// tempo for a chart that gives none. A song written out has no style: pop, a waltz in 3/4, or 6/8 (a
// compound metre: its beats with a triplet groove, as time signature 393 has it).
const FEELS = [
  {id: "swing", name: "swing", style: 4, groove: 9, shuffle: 133, bpm: 140},
  {id: "ballad", name: "ballad", style: 11, groove: 4, shuffle: 120, bpm: 70},
  {id: "jazz waltz", name: "jazz waltz", style: 2, groove: 10, shuffle: 133, bpm: 150},
  {id: "waltz", name: "waltz", style: 2, groove: 10, shuffle: 100, bpm: 120},
  {id: "bossa nova", name: "bossa nova", style: 8, groove: 27, shuffle: 100, bpm: 140},
  {id: "samba", name: "samba", style: 8, groove: 28, shuffle: 100, bpm: 200},
  {id: "latin", name: "latin", style: 8, groove: 31, shuffle: 100, bpm: 180},
  {id: "afro", name: "afro 12/8", style: 13, groove: 36, shuffle: 100, bpm: 110},
  {id: "funk", name: "funk", style: 7, groove: 5, shuffle: 100, bpm: 100},
  {id: "rock", name: "rock", style: 7, groove: 1, shuffle: 100, bpm: 120},
  {id: "pop", name: "pop, even eighths", style: 7, groove: 2, shuffle: 100, bpm: 110},
  {id: "soul", name: "soul", style: 7, groove: 7, shuffle: 100, bpm: 100},
  {id: "shuffle", name: "shuffle", style: 5, groove: 8, shuffle: 133, bpm: 110},
  {id: "gospel", name: "gospel", style: 11, groove: 8, shuffle: 133, bpm: 80},
  {id: "reggae", name: "reggae", style: 12, groove: 32, shuffle: 100, bpm: 80},
  {id: "country", name: "country", style: 3, groove: 13, shuffle: 100, bpm: 130},
  {id: "second line", name: "second line", style: 5, groove: 12, shuffle: 120, bpm: 110},
  {id: "folk", name: "folk", style: 6, groove: 14, shuffle: 100, bpm: 100},
  {id: "habanera", name: "tango, habanera", style: 14, groove: 16, shuffle: 100, bpm: 100},
  {id: "march", name: "march", style: 3, groove: 11, shuffle: 100, bpm: 110},
  {id: "six eight", name: "6/8", style: 9, groove: 15, shuffle: 133, bpm: 60},
];
// an iReal style (its name and its comp style) to a feel, by its words; iReal's own default is swing
const FEEL_WORDS = [
  [/bossa/, "bossa nova"], [/samba/, "samba"], [/afro|12\/8/, "afro"],
  [/latin|salsa|mambo|cha ?cha|rumba|bolero|son\b|calypso|merengue|cumbia|songo|guaguanc/, "latin"],
  [/jazz waltz|waltz.*swing|swing.*waltz/, "jazz waltz"], [/waltz|3\/4/, "waltz"], [/ballad/, "ballad"],
  [/funk/, "funk"], [/reggae|ska\b/, "reggae"], [/second line|nola|new orleans/, "second line"],
  [/gospel/, "gospel"], [/soul|r&b|rnb|motown/, "soul"], [/shuffle/, "shuffle"], [/country|bluegrass|train/, "country"],
  [/folk/, "folk"], [/tango|habanera/, "habanera"], [/march/, "march"], [/rock/, "rock"],
  [/pop|even 8|even eighth|straight/, "pop"], [/blues/, "shuffle"],
];
function feelOf(song) {
  const words = `${song.style} ${song.compStyle}`.toLowerCase();
  if (/swing|bop/.test(words) && !/waltz/.test(words)) return "swing";
  for (const [re, id] of FEEL_WORDS) if (re.test(words)) return id;
  return "swing";
}
const feelById = id => FEELS.find(f => f.id === id) || FEELS[0];
// the chart's own tempo, or one its style's words suggest, or the feel's
function tempoOf(song, feel) {
  if (song.bpm >= 30) return Math.min(300, song.bpm);
  const words = `${song.style} ${song.compStyle}`.toLowerCase();
  if (/up ?tempo|fast|bebop/.test(words)) return 220;
  if (/medium up|medium-up/.test(words)) return 180;
  if (/slow/.test(words)) return 90;
  return feelById(feel).bpm;
}

// The live settings a song is played with: rhythm style, groove, drums, shuffle, tempo, time signature,
// chord key signature and count-in, by address
function songSettings({feel, bpm, meter, sig, drums, countIn}) {
  const f = feelById(feel);
  return {274: f.style, 335: f.groove, 334: drums ? 1 : 0, 190: f.shuffle, 187: Math.max(30, Math.min(300, Math.round(bpm))),
    393: meter, 35: sig, 341: countIn ? 1 : 0};
}

// ---- the messages (the contract's) -------------------------------------------------------------------
const NAMESPACE = 0x70, PROTO = 1;
const OP = {WRITE: 1, READ: 2, INFO: 5};
const REPLY = 0x40;
const STATUSES = {0: "ok", 1: "busy: chord memory is recording", 2: "too many chords", 3: "a bad message",
  4: "an unsupported protocol", 7: "a CRC that doesn't match"};
const STATES = ["empty", "recording", "playing", "stopped"];

// zlib's CRC-32, as kits.js and the firmware's crc32_update
function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
// a number as five groups of 7 bits, least significant first
const n5 = v => [0, 1, 2, 3, 4].map(g => (v >>> (7 * g)) & 0x7F);

// WRITE: F0 7D 70 01 proto flags count crc:n5 entries F7; play (flag bit 0) plays it from the next bar line
function writeMessage(entries, play) {
  const body = entries.flat();
  return [0xF0, 0x7D, NAMESPACE, OP.WRITE, PROTO, play ? 1 : 0, entries.length, ...n5(crc32(body)), ...body, 0xF7];
}
const readMessage = () => [0xF0, 0x7D, NAMESPACE, OP.READ, 0, 0, 0xF7];
const infoMessage = () => [0xF0, 0x7D, NAMESPACE, OP.INFO, 0, 0, 0xF7];

// A reply: {kind: "status", op, status, count}, {kind: "info", proto, room, state, count, bar} or {kind:
// "read", count, entries, crcOk}; null for anything that isn't one. A refused READ or INFO is a status,
// told apart by its length.
function parseReply(msg) {
  const m = Array.from(msg || []);
  if (m.length < 7 || m[0] !== 0xF0 || m[1] !== 0x7D || m[2] !== NAMESPACE || m[m.length - 1] !== 0xF7 || m[3] < REPLY) return null;
  const op = m[3] - REPLY;
  if (op === OP.INFO && m.length === 10) return {kind: "info", proto: m[4], room: m[5], state: m[6], count: m[7], bar: m[8]};
  if (op === OP.READ && m.length >= 13 && m.length === 13 + 4 * m[6]) {
    const body = m.slice(12, 12 + 4 * m[6]);
    const crc = m.slice(7, 12).reduce((v, g, i) => v + g * 2 ** (7 * i), 0);
    const entries = [];
    for (let k = 0; k < body.length; k += 4) entries.push(body.slice(k, k + 4));
    return {kind: "read", count: m[6], entries, crcOk: crc === crc32(body)};
  }
  if (m.length === 7) return {kind: "status", op, status: m[4], count: m[5]};
  return null;
}

// ---- a song, ready to send -------------------------------------------------------------------------
// Everything the sheet shows and sends for a song played with these choices: {chorus, map, from, key, sig,
// shortened, settings, endBar}. choices: {key (a pitch class, the key to play it in), feel, bpm, drums,
// countIn, step}. A song written out that is too long for chord memory is played with each different part
// once (shortened), when that fits.
function planSong(song, choices) {
  const from = readKey(song.key);
  const key = choices.key == null || choices.key === from.pc ? from : keyOn(from.minor, choices.key);
  const sig = signatureOf(key);
  const how = {from, key, sig, step: choices.step || 1};
  let chorus = chorusOf(song), map = mapChorus(chorus, how), shortened = false;
  if (!map.ok && song.onePass) {
    const once = chorusOf({...song, bars: song.onePass}), onceMap = mapChorus(once, how);
    if (onceMap.ok) { chorus = once; map = onceMap; shortened = true; }
  }
  if (map.ok && !chorus.bars.length) { map.ok = false; map.why = "This chart has no bars to play."; }
  return {chorus, map, from, key, sig, shortened,
    settings: songSettings({feel: choices.feel, bpm: choices.bpm, meter: chorus.meter, sig, drums: choices.drums, countIn: choices.countIn}),
    endBar: chorus.bars.length ? endingBar(chorus, map.changes, key.pc) : 0};
}

const api = {
  MUSIC_PREFIX, MAX_ENTRIES, MAX_EIGHTHS, COLUMNS, FEELS, QUALITY, TYPE_SUFFIX, OP, STATUSES, STATES, MAJOR_KEYS, MINOR_KEYS,
  unscramble, scramble, expand, findLinks, readSongs, readKey, keyOn, keyName, moveNote, typeOf, prettyQuality, chordName,
  chordAt, parseChart, playOrder, barShape, barChords, chorusOf, columnPcs, signatureOf, place, mapChorus, endingBar,
  feelOf, feelById, tempoOf, songSettings, crc32, n5, writeMessage, readMessage, infoMessage, parseReply, planSong,
  readWritten, writtenQuality, writtenKey, writtenTime, partName, placeCells, barTokens, readBars, readChordPro, readChordLines,
  readWrittenSong,
};
if (typeof module !== "undefined" && module.exports) module.exports = api;
root.userSongs = api;

if (typeof document === "undefined") return;

//-->>the page: the song sheet
const SONG_VERSION = 133;   // the first firmware with the progression upload
const TICKS = 12;           // MIDI clock ticks in one of chord memory's eighths (24 a beat)
const $ = id => document.getElementById(id);
const live = address => parseInt(typeof currentValues !== "undefined" ? currentValues[address] ?? 0 : 0) || 0;
const firmware = () => Math.round((controller.firmware_version || 0) * 100);
const esc = text => String(text).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));

const state = {
  songs: [],        // the songs read in
  name: "",         // a playlist's name
  chosen: -1,       // the song shown, by its place in songs
  choices: null,    // {key, feel, bpm, choruses, countIn, drums}
  plan: null,       // planSong's, for the song and choices as they are
  info: null,       // the minichord's last INFO reply
  noAnswer: false,  // it didn't answer INFO
  nowBar: -1,       // the bar lit
  seen: null,       // the minichord's firmware as the open sheet last saw it (-1 none)
};
const play = {
  active: false, started: false, busy: false, stopping: false, waiter: null, asking: null,
  tick: -1, origin: 0, playAt: null, countIn: 0, lengthTicks: 0, choruses: 0, endAt: 0, endSent: false,
  clockBefore: null, // MIDI clock out (266) as it was before the song turned it on
  bars: [],          // each bar's start in eighths, for the bar playing
  timers: [],
};

function say(text, type) {
  const status = $("song-status");
  if (status) status.textContent = text || "";
  if (type === "error" && typeof showNotification === "function") showNotification(text, type);
}

// A setting changed live, as a preset's load does: sent, kept in the page's copy and shown on its control
function setLive(address, value) {
  const param = typeof findParameterBySysex === "function" ? findParameterBySysex(address) : null;
  if (!param || !controller.canWrite(address)) return;
  value = Math.round(value);
  if (typeof tempValues !== "undefined") tempValues[address] = value;
  currentValues[address] = value;
  controller.sendParameter(address, value);
  if (typeof applyUIValue === "function") applyUIValue(param, value);
  if (typeof refreshUnsaved === "function") refreshUnsaved();
}

// ---- reading what the player gives -------------------------------------------------------------------
// An iReal Pro link or playlist; or else chords written out (ChordPro, typed bars, chord lines), read again
// as they're typed: the same song typed on keeps its feel, tempo and the rest, and its key moved as it was
function readText(text, from) {
  const got = readSongs(text);
  if (!got.songs.length) {
    const song = readWrittenSong(text);
    if (!song) {
      if (String(text || "").trim()) say(`No chords in ${from}: paste an iReal Pro link or a ChordPro song, or type chords between bar lines, | C | Am | F G |.`);
      return;
    }
    const before = state.songs.length === 1 && state.songs[0].bars && state.chosen === 0 ? state.songs[0] : null;
    state.songs = [song];
    state.name = "";
    $("song-pick").hidden = true;
    say("");
    if (before && state.choices && before.title === song.title && before.source === song.source) {
      const c = state.choices;
      c.key = mod12(readKey(song.key).pc + c.key - readKey(before.key).pc);
      // a time signature or tempo typed changes the feel or tempo, unless the player chose another
      const oldFeel = before.feel || feelOf(before), newFeel = song.feel || feelOf(song);
      if (newFeel !== oldFeel && c.feel === oldFeel) c.feel = newFeel;
      if (song.bpm !== before.bpm && (song.bpm || c.bpm === tempoOf(before, oldFeel))) c.bpm = tempoOf(song, c.feel);
      showSong(song);
      replan();
    } else choose(0);
    return;
  }
  state.songs = got.songs;
  state.name = got.name;
  $("song-paste").value = "";   // read: the link itself is no use to look at
  $("song-find").value = "";
  fillList();
  $("song-pick").hidden = got.songs.length < 2;
  $("song-list-name").textContent = `${got.songs.length} songs${got.name ? ` in ${got.name}` : ""}`;
  say("");
  choose(0);
}

async function readFile(file) {
  if (!file) return;
  try {
    readText(await file.text(), file.name);
  } catch (e) {
    say(`Couldn't read ${file.name}: ${e.message}`, "error");
  }
}

function fillList() {
  const list = $("song-list"), find = $("song-find").value.trim().toLowerCase();
  list.replaceChildren();
  state.songs.forEach((s, k) => {
    if (find && !`${s.title} ${s.composer}`.toLowerCase().includes(find)) return;
    const o = document.createElement("option");
    o.value = k;
    o.textContent = s.composer ? `${s.title} (${s.composer})` : s.title;
    if (k === state.chosen) o.selected = true;
    list.appendChild(o);
  });
  list.size = Math.max(2, Math.min(8, list.options.length));
}

// a song shown, with its own key, feel, tempo and choruses as the choices
function choose(k) {
  const song = state.songs[k];
  if (!song) return;
  state.chosen = k;
  const feel = song.feel || feelOf(song);
  state.choices = {key: readKey(song.key).pc, feel, bpm: tempoOf(song, feel), choruses: song.repeats > 0 ? Math.min(99, song.repeats) : 3,
    countIn: true, drums: true};
  showSong(song);
  replan();
}

// the card's head: the song's name, who wrote it, where it came from and its key, and the choices
function showSong(song) {
  $("song-card").hidden = false;
  $("song-name").textContent = song.title || (song.bars ? "your chords" : "untitled");
  const kind = {chordpro: "ChordPro", bars: "typed bars", lines: "chord lines"}[song.source];
  $("song-about").textContent = [song.composer, kind || song.style, song.key && `in ${keyName(readKey(song.key))}`].filter(Boolean).join(", ");
  fillChoices(song);
}

function fillChoices(song) {
  const from = readKey(song.key), c = state.choices;
  $("song-key").innerHTML = (from.minor ? MINOR_KEYS : MAJOR_KEYS).map((name, pc) => {
    const key = readKey(name);
    return `<option value="${pc}"${pc === c.key ? " selected" : ""}>${esc(keyName(key))}${pc === from.pc ? " (as written)" : ""}</option>`;
  }).join("");
  $("song-feel").innerHTML = FEELS.map(f => `<option value="${f.id}"${f.id === c.feel ? " selected" : ""}>${esc(f.name)}</option>`).join("");
  $("song-tempo").value = c.bpm;
  $("song-choruses").value = c.choruses;
  $("song-countin").checked = c.countIn;
  $("song-drums").checked = c.drums;
}

// the plan again, after the song or a choice changed (or the sharp button's direction, setting 31)
function replan() {
  const song = state.songs[state.chosen];
  if (!song) return;
  state.plan = planSong(song, {...state.choices, step: live(31) === 1 ? -1 : 1});
  drawChart();
  paintNotes();
  paintButtons();
}

// ---- the chart ---------------------------------------------------------------------------------------
function drawChart() {
  const chart = $("song-chart"), plan = state.plan;
  chart.replaceChildren();
  play.bars = plan.chorus.bars.map(b => b.start);
  plan.chorus.bars.forEach((bar, b) => {
    const cell = document.createElement("div");
    cell.className = "song-bar";
    cell.dataset.bar = b;
    const mark = bar.section || (bar.ending ? `${bar.ending}.` : "");
    let html = mark ? `<span class="song-mark">${esc(mark)}</span>` : "";
    const changes = plan.map.changes.filter(c => c.bar === b);
    if (!changes.length) html += `<span class="song-chord song-same" aria-label="the chord goes on">%</span>`;
    changes.forEach((c, k) => {
      const end = k + 1 < changes.length ? changes[k + 1].at : bar.start + bar.eighths;
      const grow = Math.max(1, end - c.at);
      if (c.nc) {
        html += `<span class="song-chord song-nc" style="flex-grow:${grow}" title="no chord: the minichord holds the chord before">N.C.</span>`;
        return;
      }
      const odd = c.approx || c.bassDropped;
      const why = c.bassDropped ? `the minichord plays ${c.plays}: its bass can't share the chord's sharp` : c.approx ? `the minichord plays ${c.plays}` : "";
      const root = noteName(c.root);
      const rest = c.label.slice(root.length);
      html += `<span class="song-chord${odd ? " approx" : ""}" style="flex-grow:${grow}"${why ? ` title="${esc(why)}"` : ""}>${esc(root)}<span class="q">${esc(rest)}</span></span>`;
    });
    cell.innerHTML = html;
    chart.appendChild(cell);
  });
  state.nowBar = -1;
}

// what the sheet says about the chart under it: its size, and what the minichord plays differently
function paintNotes() {
  const plan = state.plan, map = plan.map, out = [];
  const bars = plan.chorus.bars.length;
  out.push(`${bars} bar${bars === 1 ? "" : "s"} a chorus, ${map.entries.length} of chord memory's ${MAX_ENTRIES} chords.`);
  if (plan.shortened) out.push("As written it has more chords than chord memory holds, so each different part is played once.");
  if (!map.ok) out.push(map.why + " Songs that long can't be played yet.");
  for (const note of state.songs[state.chosen]?.notes || []) out.push(note);
  const listOf = pick => {
    const seen = new Map();
    for (const c of map.changes) {
      const what = pick(c);
      if (!what) continue;
      if (!seen.has(what)) seen.set(what, []);
      const bars = seen.get(what);
      if (!bars.includes(c.bar + 1)) bars.push(c.bar + 1);
    }
    return [...seen].map(([what, bars]) => `${what} (bar${bars.length > 1 ? "s" : ""} ${bars.slice(0, 4).join(", ")}${bars.length > 4 ? "…" : ""})`);
  };
  const simpler = listOf(c => c.approx && !c.bassDropped ? `${c.label} as ${c.plays}` : "");
  const bass = listOf(c => c.bassDropped ? `${c.label} as ${c.plays}` : "");
  const nc = map.changes.some(c => c.nc);
  if (simpler.length) out.push(`Played simpler: ${simpler.join("; ")}.`);
  if (bass.length) out.push(`Without its bass, which can't share the chord's sharp in this key: ${bass.join("; ")}.`);
  if (nc) out.push("N.C. holds the chord before: the minichord has no rest for the chords.");
  if (plan.chorus.changes) out.push("The time signature changes in this tune: the rhythm keeps the first one's bar, and the chords keep their beats.");
  if (plan.chorus.codaBars) out.push(`The coda (the chart's last ${plan.chorus.codaBars} bar${plan.chorus.codaBars === 1 ? "" : "s"}) is left out: iReal Pro plays it on the last chorus, and chord memory loops one chorus.`);
  if (live(30) % 12) out.push(`The minichord's transpose (setting 30) is on, so it sounds ${live(30)} semitone${live(30) === 1 ? "" : "s"} higher, in ${keyName(keyOn(plan.key.minor, plan.key.pc + live(30)))}.`);
  if (live(237) >= 10 && live(237) <= 12) out.push("Songs play in twelve-tone tuning: temperament is set to a division of the octave here, so set it back first.");
  $("song-notes").textContent = out.join(" ");
}

// play needs a song that fits, a minichord with firmware that takes one, and twelve-tone tuning
function whyNot() {
  if (!state.plan) return "Choose a song first.";
  if (!state.plan.map.ok) return state.plan.map.why;
  if (live(237) >= 10 && live(237) <= 12) return "Songs play in twelve-tone tuning: set temperament back first.";
  if (!controller.isConnected()) return "Connect the minichord to play it there.";
  if (firmware() < SONG_VERSION) return `Songs need firmware ${SONG_VERSION} or later on the minichord (it has ${firmware()}): settings, update the firmware.`;
  if (state.noAnswer) return `The minichord didn't answer for chord memory: songs need firmware ${SONG_VERSION} or later.`;
  return "";
}

function paintButtons() {
  const playBtn = $("song-play"), stopBtn = $("song-stop");
  if (!playBtn) return;
  const why = whyNot();
  playBtn.disabled = !!why || play.busy;
  playBtn.title = why || "set the style, tempo, bar and key, send the chords into chord memory and play them";
  stopBtn.disabled = !play.active;
  const where = $("song-where");
  if (!play.active && where) where.textContent = why && state.plan ? why : "";
}

function paintNow(b) {
  if (b === state.nowBar) return;
  const chart = $("song-chart");
  chart.querySelector(".song-bar.now")?.classList.remove("now");
  state.nowBar = b;
  if (b < 0) return;
  const cell = chart.querySelector(`.song-bar[data-bar="${b}"]`);
  if (!cell) return;
  cell.classList.add("now");
  // kept in sight in the sheet, without moving the page
  const body = cell.closest(".song-body");
  if (body) {
    const r = cell.getBoundingClientRect(), v = body.getBoundingClientRect();
    if (r.top < v.top || r.bottom > v.bottom) body.scrollTop += r.top - v.top - v.height / 3;
  }
}

// ---- the minichord's replies -------------------------------------------------------------------------
// a progression reply, or null when the minichord went away (minichordcontroller.js)
function onProgression(msg) {
  if (msg === null) {
    state.info = null;
    state.noAnswer = false;
    if (play.waiter) play.waiter.done(null);
    endSong("The minichord went away.");
    paintButtons();
    return;
  }
  const r = parseReply(msg);
  if (!r) return;
  if (r.kind === "info") { state.info = r; state.noAnswer = false; }
  if (play.waiter && play.waiter.match(r)) play.waiter.done(r);
}

// one reply waited for at a time; a waiter ended (answered, timed out, or the minichord gone) lets go of
// play.waiter only if it is still the one there
function waitFor(match, ms) {
  return new Promise(resolve => {
    const waiter = {match, done: r => {
      clearTimeout(waiter.timer);
      if (play.waiter === waiter) play.waiter = null;
      resolve(r);
    }};
    waiter.timer = setTimeout(() => waiter.done(null), ms);
    play.waiter = waiter;
  });
}
// a message and its reply: the reply, null after `ms` with none, false when it couldn't be sent (no
// minichord, or a kit upload holding everything back)
function ask(message, match, ms) {
  if (!controller.isConnected() || controller.kitPaused) return Promise.resolve(false);
  const reply = waitFor(match, ms);
  if (!controller.sendProgression(message)) play.waiter?.done(false);
  return reply;
}
const infoReply = () => ask(infoMessage(), r => r.kind === "info", 1000);   // the contract's second
const writeReply = message => ask(message, r => r.kind === "status" && r.op === OP.WRITE, 1500);
// why a reply didn't come, when it didn't
function noReply(r, what) {
  if (!controller.isConnected()) return "The minichord went away.";
  if (r === false) return `Couldn't send ${what} to the minichord${controller.kitPaused ? `: ${controller.kitPaused}` : ""}.`;
  return "";
}

// INFO asked when the sheet opens, or a minichord comes while it's open: no answer is firmware with no
// progression upload
async function askInfo() {
  if (play.asking || play.waiter || play.active || play.busy) return;
  if (!controller.isConnected() || firmware() < SONG_VERSION) return;
  play.asking = infoReply();
  const r = await play.asking;
  play.asking = null;
  if (r) state.noAnswer = false;
  else if (r === null && controller.isConnected()) state.noAnswer = true;
  paintButtons();
}

// ---- playing ------------------------------------------------------------------------------------------
function later(ms, fn) { play.timers.push(setTimeout(fn, ms)); }
function clearTimers() { play.timers.forEach(clearTimeout); play.timers = []; }

// Play: rhythm mode off, for a start from the top; the style, tempo, bar and key set live (unsaved, as a
// preset loaded is); MIDI clock out on port 1, to follow the bar; INFO, which reads the bar back as now
// set; the chords, sent stopped. With no count-in or intro the WRITE itself plays them (from the bar line
// rhythm mode starts on). With them, rhythm mode goes on and play (287 = 2) is sent halfway through the
// last bar before the song, so chord memory starts on the bar line after it: sent from rhythm mode off it
// would start with the count-in, the song's first bar going by under the sticks.
async function playSong() {
  const why = whyNot();
  if (why) { say(why, "error"); return; }
  if (typeof deviceReady === "function" && !deviceReady()) return;
  if (play.busy) return;
  play.busy = true;
  paintButtons();
  try {
    if (play.asking) await play.asking;   // the sheet's own INFO, still out
    const plan = state.plan, c = state.choices;
    clearTimers();
    play.active = false;   // what the rhythm going off now says belongs to the last song
    controller.sendSysEx([0, 0, 8, 0]);
    for (const [address, value] of Object.entries(plan.settings)) setLive(parseInt(address), value);
    if (play.clockBefore == null) play.clockBefore = live(266);
    setLive(266, play.clockBefore | 1);
    if (typeof markEdited === "function") markEdited();
    const info = await infoReply();
    if (!info) {
      const why = noReply(info, "a song");
      if (!why) state.noAnswer = true;
      say(why || `The minichord didn't answer for chord memory: songs need firmware ${SONG_VERSION} or later.`, "error");
      restoreClock();
      return;
    }
    if (info.state === 1) { say("Chord memory is recording: stop it on the minichord first.", "error"); restoreClock(); return; }
    const bar = info.bar || plan.chorus.barEighths;
    const before = (plan.settings[341] ? 1 : 0) + (live(317) === 1 ? 1 : 0);   // the count-in's bar and the intro's
    // ready before the WRITE goes: one that plays turns rhythm mode on, and its clock's Start can come
    // back ahead of the WRITE's reply
    Object.assign(play, {active: true, started: false, stopping: false, tick: -1, endSent: false,
      origin: before * bar * TICKS, countIn: plan.settings[341] ? bar * TICKS : 0,
      playAt: before ? before * bar * TICKS - bar * TICKS / 2 : null,
      lengthTicks: Math.ceil(plan.chorus.total / bar) * bar * TICKS,
      choruses: Math.max(0, parseInt(c.choruses) || 0),
      endAt: plan.chorus.bars[plan.endBar].start * TICKS});
    paintButtons();   // stop, from here on
    const r = await writeReply(writeMessage(plan.map.entries, before === 0));
    // stopped, or the minichord gone, while the chords were on their way: stop and endSong have said so
    if (!play.active || play.stopping) return;
    if (!r || r.status !== 0) {
      play.active = false;
      if (!before && controller.isConnected()) controller.sendSysEx([0, 0, 8, 0]);
      restoreClock();
      say(!r ? noReply(r, "the chords") || "The minichord didn't answer the chords sent."
        : `The minichord refused the chords: ${STATUSES[r.status] || "status " + r.status}.`, "error");
      return;
    }
    if (before) controller.sendSysEx([0, 0, 8, 1]);   // rhythm mode on: the count-in first
    paintButtons();
    say(`Playing ${state.songs[state.chosen].title || "the song"} in ${keyName(plan.key)}${play.choruses ? `, ${play.choruses} chorus${play.choruses === 1 ? "" : "es"}` : ""}.`);
    // no clock back within a second and a half: the chords start now, under the count-in, and no bar is lit
    later(1500, () => {
      if (!play.active || play.started) return;
      if (play.playAt != null) { play.playAt = null; controller.sendParameter(287, 2); }
      say("No MIDI clock came back from the minichord, so the bar playing isn't shown and the song starts with the count-in.");
    });
  } finally {
    play.busy = false;
    paintButtons();
  }
}

function stopSong() {
  if (!play.active) return;
  play.stopping = true;
  if (controller.isConnected()) controller.sendSysEx([0, 0, 8, 0]);
  later(800, () => endSong("Stopped."));
}

function restoreClock() {
  if (play.clockBefore == null) return;
  if (controller.isConnected()) setLive(266, play.clockBefore);
  play.clockBefore = null;
}

function endSong(text) {
  if (!play.active) { restoreClock(); return; }
  play.active = false;
  play.started = false;
  clearTimers();
  restoreClock();
  paintNow(-1);
  const where = $("song-where");
  if (where) where.textContent = "";
  say(text);
  paintButtons();
}

// MIDI clock out, from minichordcontroller.js: Start as rhythm mode comes on (on the first beat of a bar),
// 24 ticks a beat, Stop as it goes off
function onClock(status) {
  if (!play.active) return;
  if (status === 0xFA) {
    if (play.started) {   // the rhythm started its bar again (a press, with rhythm follows hands at 2): chord memory from its top
      play.origin = 0;
      play.playAt = null;
    }
    play.started = true;
    play.tick = -1;
  } else if (status === 0xF8) {
    if (!play.started) return;
    play.tick++;
    onTick();
  } else if (status === 0xFC && play.started) {
    endSong(play.stopping ? "Stopped." : play.endSent ? "The end." : "Rhythm mode went off, so the song stopped.");
  }
}

function onTick() {
  const t = play.tick;
  if (play.playAt != null && t >= play.playAt) { play.playAt = null; controller.sendParameter(287, 2); }
  const where = $("song-where");
  const songTick = t - play.origin;
  if (songTick < 0) {
    paintNow(-1);
    if (where) where.textContent = t < play.countIn ? "count-in" : "intro";
    return;
  }
  const chorus = Math.floor(songTick / play.lengthTicks);
  const pos = (songTick - chorus * play.lengthTicks) / TICKS;
  let b = 0;
  while (b + 1 < play.bars.length && play.bars[b + 1] <= pos) b++;
  if (play.choruses && !play.endSent && chorus >= play.choruses - 1 && pos * TICKS >= play.endAt) {
    play.endSent = true;
    controller.sendParameter(315, 3);   // the ending: a fill to the bar line, then the chord there left ringing
  }
  if (play.choruses && chorus >= play.choruses + 1 && !play.stopping) stopSong();   // the ending never came
  if (play.choruses && chorus >= play.choruses) { paintNow(-1); if (where) where.textContent = "the end"; return; }
  paintNow(b);
  if (where) where.textContent = `${play.choruses ? `chorus ${chorus + 1} of ${play.choruses}` : `chorus ${chorus + 1}`}, bar ${b + 1}`;
}

// ---- setting it up ------------------------------------------------------------------------------------
function setupSongs() {
  const sheet = $("song-sheet");
  if (!sheet) return;
  let pasting = 0;
  $("song-paste").addEventListener("input", e => {
    clearTimeout(pasting);
    pasting = setTimeout(() => readText(e.target.value, "what was pasted"), 200);
  });
  $("song-file").addEventListener("change", e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    readFile(file);
  });
  const body = sheet.querySelector(".song-body");
  body.addEventListener("dragover", e => { e.preventDefault(); body.classList.add("song-drop-over"); });
  body.addEventListener("dragleave", e => { if (!body.contains(e.relatedTarget)) body.classList.remove("song-drop-over"); });
  body.addEventListener("drop", e => {
    e.preventDefault();
    body.classList.remove("song-drop-over");
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) readFile(file);
    else readText(e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain"), "what was dropped");
  });
  $("song-find").addEventListener("input", fillList);
  $("song-list").addEventListener("change", e => choose(parseInt(e.target.value)));
  const choice = (id, read) => $(id).addEventListener("change", e => {
    if (!state.choices) return;
    read(e.target);
    if (id === "song-tempo" && play.active) setLive(187, state.choices.bpm);   // the tempo changes as it plays
    replan();
  });
  choice("song-key", el => { state.choices.key = parseInt(el.value); });
  choice("song-feel", el => { state.choices.feel = el.value; });
  choice("song-tempo", el => {
    const bpm = Math.max(30, Math.min(300, parseInt(el.value) || state.choices.bpm));
    el.value = bpm;
    state.choices.bpm = bpm;
  });
  choice("song-choruses", el => {
    let n = Math.max(0, Math.min(99, parseInt(el.value) || 0));
    if (play.active && play.endSent) n = play.choruses;   // the ending is under way
    else if (play.active && n) {
      // while it plays: no fewer than the chorus it's on, or the next if this one's ending bar has gone by
      const t = Math.max(0, play.tick - play.origin);
      const chorus = Math.floor(t / play.lengthTicks), pos = t - chorus * play.lengthTicks;
      n = Math.max(n, pos < play.endAt ? chorus + 1 : chorus + 2);
    }
    el.value = n;
    state.choices.choruses = n;
    if (play.active) play.choruses = n;
  });
  choice("song-countin", el => { state.choices.countIn = el.checked; });
  choice("song-drums", el => { state.choices.drums = el.checked; });
  $("song-play").addEventListener("click", playSong);
  $("song-stop").addEventListener("click", stopSong);
  // open: the plan again (the sharp button's direction or the transpose may have changed) and INFO; and
  // while it's open, a minichord plugged in or away, or another firmware, is noticed within a second
  let watching = 0;
  const seen = () => controller.isConnected() ? firmware() : -1;
  sheet.addEventListener("toggle", e => {
    clearInterval(watching);
    if (e.newState !== "open") return;
    if (state.chosen >= 0) replan();
    state.seen = seen();
    paintButtons();
    askInfo();
    watching = setInterval(() => {
      if (seen() === state.seen) return;
      state.seen = seen();
      state.noAnswer = false;
      if (state.chosen >= 0) replan(); else paintButtons();
      askInfo();
    }, 1000);
  });
  controller.onProgression = onProgression;
  controller.onClock = onClock;
  window.addEventListener("pagehide", () => { if (play.active) restoreClock(); });
  paintButtons();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setupSongs);
else setupSongs();

})(typeof window !== "undefined" ? window : globalThis);
