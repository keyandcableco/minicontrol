// node songs_test.js: a song's chords into chord memory (songs.js), with no page.
//
// The WRITE is checked to the byte against the contract's example (the minichord repository's
// firmware/generator/progression.md) and against minichord-bench's progression_send.py, which was tried on
// the hardware: its bytes are written out below, and where that script is on this computer (or
// PROGRESSION_SEND names it) it is run again for them. Then the replies, the links (iReal Pro's
// irealbook:// and its scrambled irealb://, pasted or in an HTML export), the chart's bars and the order
// they're played in (repeats, endings, D.C., D.S., coda, fine, the repeat signs), each chord's beat, the
// buttons in every key with the sharp button either way, the chord types, the choruses' ending and the
// feel. The charts are made up here: no one's tune is in this file.

const fs = require("fs");
const os = require("os");
const path = require("path");
const {execFileSync} = require("child_process");
const songs = require(path.join(__dirname, "songs.js"));

let failures = 0, passes = 0;
function check(ok, what) {
  if (ok) passes++;
  else { failures++; console.log("FAIL " + what); }
}
const hex = bytes => bytes.map(b => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- the messages ---------------------------------------------------------------------------------------
// progression_send.py's bytes, from `write --play Dm G7 C` and `write C Am F/A:4 G7:4 D@5 A#@4`
const SENT = [
  {tokens: ["Dm", "G7", "C"], play: true, entries: [[10, 0, 0, 8], [8, 0, 0, 8], [3, 0, 0, 8]],
    bytes: "F0 7D 70 01 01 01 03 3E 77 07 2E 0D 0A 00 00 08 08 00 00 08 03 00 00 08 F7"},
  {tokens: ["C", "Am", "F/A:4", "G7:4", "D@5", "A#@4"], play: false,
    entries: [[3, 0, 0, 8], [13, 0, 0, 8], [0, 0, 10, 4], [8, 0, 0, 4], [9, 5, 0, 8], [12, 4, 1, 8]],
    bytes: "F0 7D 70 01 01 00 06 68 4B 69 00 0E 03 00 00 08 0D 00 00 08 00 00 0A 04 08 00 00 04 09 05 00 08 0C 04 01 08 F7"},
];
function testMessages() {
  for (const v of SENT) check(hex(songs.writeMessage(v.entries, v.play)) === v.bytes, `WRITE of ${v.tokens.join(" ")} as progression_send.py sends it`);
  // the contract's example: Dm, G7, C, 8 eighths each, play now
  const example = songs.writeMessage([[10, 0, 0, 8], [8, 0, 0, 8], [3, 0, 0, 8]], true);
  check(same(example.slice(0, 7), [0xF0, 0x7D, 0x70, 0x01, 0x01, 0x01, 0x03]) && same(example.slice(12), [0x0A, 0, 0, 8, 8, 0, 0, 8, 3, 0, 0, 8, 0xF7])
    && example.length === 13 + 4 * 3, "the contract's example: header, entries and length 13 + 4 x count");
  check(songs.crc32([..."123456789"].map(c => c.charCodeAt(0))) === 0xCBF43926, "CRC-32 is zlib's (123456789 is CBF43926)");
  check(same(songs.n5(0xCBF43926), [0x26, 0x72, 0x50, 0x5F, 0x0C]), "n5: five groups of 7 bits, least significant first");
  check(hex(songs.infoMessage()) === "F0 7D 70 05 00 00 F7" && hex(songs.readMessage()) === "F0 7D 70 02 00 00 F7", "INFO and READ as the contract has them");
  // the script itself, run again where it is
  const script = process.env.PROGRESSION_SEND || path.join(os.homedir(), "minichord-bench/progression_send.py");
  if (fs.existsSync(script)) {
    const py = `import sys, zlib\nsys.path.insert(0, ${JSON.stringify(path.dirname(script))})\nimport progression_send as p\n` +
      `for toks, play in ${JSON.stringify(SENT.map(v => [v.tokens, v.play])).replace(/true/g, "True").replace(/false/g, "False")}:\n` +
      `    body = [b for t in toks for b in p.entry(t)]\n` +
      `    msg = [0xF0,0x7D,0x70,0x01,0x01, 1 if play else 0, len(toks)] + p.n5(zlib.crc32(bytes(body)) & 0xFFFFFFFF) + body + [0xF7]\n` +
      `    print(" ".join(f"{b:02X}" for b in msg))\n`;
    try {
      const out = execFileSync("/usr/bin/python3", ["-c", py], {encoding: "utf8"}).trim().split("\n");
      SENT.forEach((v, k) => check(out[k] === v.bytes, `progression_send.py, run now, still sends ${v.tokens.join(" ")} so`));
    } catch (e) {
      console.log("SKIP running progression_send.py: " + e.message.split("\n")[0]);
    }
  } else console.log("SKIP running progression_send.py: not at " + script);
}

function testReplies() {
  const status = songs.parseReply([0xF0, 0x7D, 0x70, 0x41, 7, 3, 0xF7]);
  check(status && status.kind === "status" && status.op === 1 && status.status === 7 && status.count === 3, "a WRITE's status reply");
  const info = songs.parseReply([0xF0, 0x7D, 0x70, 0x45, 1, 64, 3, 2, 8, 0xF7]);
  check(info && info.kind === "info" && info.proto === 1 && info.room === 64 && info.state === 3 && info.count === 2 && info.bar === 8, "INFO's answer");
  check(songs.parseReply([0xF0, 0x7D, 0x70, 0x45, 3, 0, 0xF7]).kind === "status", "an INFO refused is a status, by its length");
  const body = [10, 5, 0, 8, 8, 3, 0, 8];
  const read = songs.parseReply([0xF0, 0x7D, 0x70, 0x42, 1, 0, 2, ...songs.n5(songs.crc32(body)), ...body, 0xF7]);
  check(read && read.kind === "read" && read.count === 2 && read.crcOk && same(read.entries[1], [8, 3, 0, 8]), "READ's answer, its CRC checked");
  const bad = songs.parseReply([0xF0, 0x7D, 0x70, 0x42, 1, 0, 2, 0, 0, 0, 0, 0, ...body, 0xF7]);
  check(bad && !bad.crcOk, "READ's answer with a wrong CRC is caught");
  check(songs.parseReply([0xF0, 0x7D, 0x70, 0x42, 1, 0, 0, 0, 0, 0, 0, 0, 0xF7]).count === 0, "READ's answer when chord memory is empty");
  check(songs.parseReply([0xF0, 0x7D, 0x70, 0x01, 1, 0, 0xF7]) === null, "a request's shape is no reply");
  check(songs.parseReply([0xF0, 0x7D, 0x6B, 0x45, 1, 0, 0xF7]) === null, "a kit reply is none of ours");
}

// ---- links ----------------------------------------------------------------------------------------------
// ireal-reader's own unscramble cases (spec/unscramble-spec.js, MIT)
const UNSCRAMBLE = [
  ["[T44A BLZC DLZE FLZG, ALZA BLZC DLZE FLZG ALZA B | ", "[T44A BLZC DLZE FLZG, ALZA BLZC DLZE FLZG ALZA B | "],
  ["| B A BLZCZLF EZLD CZLB ZALA ,GZLF EZLD G ALZA44T[C ", "[T44A BLZC DLZE FLZG, ALZA BLZC DLZE FLZG ALZA B |C "],
  ["ZLB A BLZCZLF EZLD CZLB ZALA ,GZLF EZLD G ALZA44T[C- DLZE FLZG A,LZA BLZC DLZE FLZG ALZA BLZC- D |E ",
    "[T44A BLZC DLZE FLZG, ALZA BLZC DLZE FLZG ALZA BLZC- DLZE FLZG A,LZA BLZC DLZE FLZG ALZA BLZC- D |E "],
  ["ZLB A BLZCZLF EZLD CZLB ZALA ,GZLF EZLD G ALZA44T[ EZLDZE FLB AZLA GZLF EZDL CZLB AZL,A GZLZC- LD -CF ",
    "[T44A BLZC DLZE FLZG, ALZA BLZC DLZE FLZG ALZA BLZC- DLZE FLZG A,LZA BLZC DLZE FLZG ALZA BLZC- DLZE F "],
];
// an irealb:// song as the app writes one: Title=Composer==Style=Key==1r34LbKcu7<scrambled>=Comp=BPM=Repeats
const irealbSong = (title, composer, style, key, chart, comp = "", bpm = 0, repeats = 0) =>
  [title, composer, "", style, key, "", songs.MUSIC_PREFIX + songs.scramble(chart), comp, bpm, repeats].join("=");
const irealbLink = (list, name) => "irealb://" + encodeURIComponent(list.join("===") + (name ? "===" + name : ""));

const BLUES = "{*AT44F7 |Bb7 |F7 |F7 |Bb7 |Bb7 |F7 |D7 |G-7 |C7 |F7 D7 |G-7 C7 }";
// a made-up AABA in iReal's shorthand: XyQ three empty cells, LZ a bar line, Kcl a bar line and a repeated bar
const SHORTHAND = "{*AT44C^7XyQ|A-7XyQ|D-7XyQ|G7XyQ|E-7 A7 LZD-7 G7 |N1C^7XyQKcl  }|N2C6XyQ|C6XyQ][*BE-7XyQ|A7XyQ|D-7XyQ|G7XyQ][*AC^7XyQ|A-7XyQ|D-7 G7 LZC6XyQZ";

function testLinks() {
  for (const [scrambled, plain] of UNSCRAMBLE) check(songs.unscramble(scrambled) === plain, `ireal-reader's unscramble case of ${scrambled.length} characters`);
  let roundTrips = true;
  for (let n = 0; n < 260; n++) {
    const s = Array.from({length: n}, (_, i) => "ABCDEFG|-7^ "[(i * 7 + n) % 12]).join("");
    if (songs.unscramble(songs.scramble(s)) !== s) roundTrips = false;
  }
  check(roundTrips, "scramble and unscramble undo each other at every length to 260");
  check(songs.expand("C^7XyQKcl LZD-7") === "C^7   | x  |D-7", "irealb's shorthand expanded: XyQ, Kcl, LZ");

  // irealbook://, plain, with spaces and the symbols unencoded, as the protocol page's own example
  const plain = "irealbook://Song Title=LastName FirstName=Style=Ab=n=T44*A{C^7 |A-7 |D-9 |G7#5 }";
  let r = songs.readSongs("Here is one: " + plain + "\nand that's it");
  check(r.songs.length === 1 && r.songs[0].title === "Song Title" && r.songs[0].key === "Ab" && r.songs[0].chart === "T44*A{C^7 |A-7 |D-9 |G7#5 }",
    "a plain irealbook:// link in pasted text, to the end of its line");
  r = songs.readSongs("irealbook://" + encodeURIComponent("One=Me=Waltz=C=n=[T34C |G7 Z=Two=Me=Ballad=F=n=[T44F |C7 Z=My List"));
  check(r.songs.length === 2 && r.songs[1].title === "Two" && r.songs[1].style === "Ballad" && r.name === "My List", "an irealbook:// playlist: six fields a song, its name after");
  // irealb://, encoded, a playlist with its name last, in an HTML export
  const link = irealbLink([irealbSong("Test Blues", "Tester", "Medium Swing", "F", BLUES, "Jazz-Medium Swing", 132, 4),
    irealbSong("Shorthand Tune", "Nobody Atall", "Ballad", "C", SHORTHAND)], "Made Up");
  r = songs.readSongs(`<html><body><a href="${link}">Made Up</a></body></html>`);
  check(r.name === "Made Up" && r.songs.length === 2, "an HTML export's irealb:// playlist: its songs and its name");
  const blues = r.songs[0];
  check(blues.title === "Test Blues" && blues.composer === "Tester" && blues.style === "Medium Swing" && blues.key === "F"
    && blues.compStyle === "Jazz-Medium Swing" && blues.bpm === 132 && blues.repeats === 4 && blues.chart === BLUES, "an irealb:// song's fields and its chords unscrambled");
  check(r.songs[1].chart.startsWith("{*AT44C^7   |A-7   |") && r.songs[1].chart.includes("|N1C^7   | x  }"), "the shorthand expanded after unscrambling");
  r = songs.readSongs(`see [my tune](${irealbLink([irealbSong("Paren Tune", "X", "Swing", "G", "[T44G |C |D7 |G Z")])}) here`);
  check(r.songs.length === 1 && r.songs[0].title === "Paren Tune" && r.songs[0].chart === "[T44G |C |D7 |G Z", "an encoded link pasted in markdown: the brackets round it left off");
  r = songs.readSongs(link.replace(/%/, "%zz"));
  check(r.songs.length >= 1, "a stray % doesn't stop the link being read");
  check(songs.readSongs("no chart here, just words").songs.length === 0, "no link: no songs");
}

// ---- the chart and the order it is played in -----------------------------------------------------------
const chartOf = text => songs.parseChart(text);
const orderOf = text => songs.playOrder(chartOf(text));
const labelsOf = (text, key = "C") => {
  const plan = songs.planSong({chart: text, key}, {feel: "swing", bpm: 120, step: 1});
  return plan.chorus.bars.map((b, i) => plan.map.changes.filter(c => c.bar === i).map(c => c.label).join(" ") || "%").join(" | ");
};

function testChart() {
  check(same(orderOf(BLUES), [...Array(12).keys(), ...Array(12).keys()]), "a repeat with no count plays twice");
  check(same(orderOf("{T44C |F |G7 |C <3x>}"), [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3]), "<3x> plays it three times");
  // first and second endings
  const aaba = "{*AT44C^7 A-7 |D-7 G7 |E-7 A7 |D-7 G7 |C^7 A-7 |D-7 G7 |N1E-7 A7 |D-7 G7 }|N2D-7 G7 |C6 ][*BE-7 |A7 |D-7 |G7 ][*AC^7 A-7 |D-7 G7 |D-7 G7 |C6 Z";
  check(same(orderOf(aaba), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]), "first and second endings");
  check(same(orderOf("{T44C |N1F }|N2G7 }|N3D7 Z"), [0, 1, 0, 2, 0, 3]), "three endings: three times round, each its own");
  check(same(orderOf("[T44C |N1F }|N2G7 Z"), [0, 1, 0, 2]), "a repeat with no start goes back to the top");
  // the jumps
  check(same(orderOf("[*AT44C |F |G7 |C <Fine>][*BF |C |G7 |G7 <D.C. al Fine>Z"), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3]), "D.C. al Fine");
  const ds = "[T44C |SF |G7 Q|C ][F |G7 <D.S. al Coda>Z Q[C |F |C Z";
  check(same(orderOf(ds), [0, 1, 2, 3, 4, 5, 1, 2, 6, 7, 8]), "D.S. al Coda: back to the segno, then the coda at the sign");
  check(same(orderOf("{T44C |G7 }[F |G7 <D.C. al Coda>Q]Y[QC6 |C6 Z"), [0, 1, 0, 1, 2, 3, 0, 1, 2, 3, 4, 5]),
    "D.C. al Coda: the repeat once on the way back, a sign at the end of the jump's own bar");
  check(same(orderOf("[T44C |G7 Q|F |G7 <D.C. al Coda>Z[C6 |C6 Z"), [0, 1, 2, 3, 0, 1, 4, 5]), "D.C. al Coda with the coda unmarked: the bars after the jump");
  check(same(orderOf("{T44C |N1G7 }|N2F <D.C. al 2nd End.>Z"), [0, 1, 0, 2, 0, 2]), "D.C. al 2nd ending");
  check(same(orderOf("[*AT44C |F |G7 |C <Fine>][*BF |C |G7 <D.C. al Fine>| x Z"), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3]),
    "a D.C. written in its section's second-to-last bar is taken at the section's end");
  check(same(orderOf("{*AT44C |F |G7 |C <Fine>}[*BF |C |G7 |G7 <D.C. al Fine>Z"), [0, 1, 2, 3, 0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3]),
    "a Fine inside a repeat: twice round first, once on the way back");
  check(same(orderOf("[T44C |D <Fine>|E |F <D.C. al Fine>Z"), [0, 1, 2, 3, 0, 1]), "a Fine on a bar with new chords after it, no section marks: it ends there");
  const codaOnly = orderOf("[T44C |F |G7 Q|C ][QC |F |C Z");
  check(same(codaOnly, [0, 1, 2, 3]) && codaOnly.codaLeftOut === 4, "a coda with no D.C. or D.S. (iReal's last-chorus ending) is left out of the loop");
  // layout and repeat signs
  check(chartOf("{T44C |F }            Y|N2G Z").length === 3, "spaces after a closing bar line are layout, not a bar");
  check(labelsOf("[T44C | x |F |G7 | r| |C Z") === "C | C | F | G7 | F | G7 | C", "x repeats the bar before, r the two before");
  check(labelsOf("[T44C |W/E |F |G7 Z") === "C | C/E | F | G7", "W: the chord before with a new bass");
  check(labelsOf("[T44C | |F,G | Z") === "C | % | F G | %", "an empty bar holds the chord on");
  check(labelsOf("[T44C(A7) |Bb7(A7b9) |F Z") === "C | B♭7 | F", "alternate chords in brackets aren't played");
  const t = chartOf("[T44C |T34F G |T44C Z");
  check(same(t.map(b => b.time), [[4, 4], [3, 4], [4, 4]]), "a time signature before a bar line counts from the next bar");
  check(chartOf("[*AT44C |A- |SD- |G7 QZ")[2].segno && chartOf("[*AT44C |A- |SD- |G7 QZ")[3].codaEnd, "S and Q as the protocol page's example places them");
}

// ---- each chord's beat ----------------------------------------------------------------------------------
function beats(text) {
  const plan = songs.planSong({chart: text, key: "C"}, {feel: "swing", bpm: 120, step: 1});
  return plan.map.changes.map(c => c.at);
}
function testTiming() {
  check(same(beats("[T44C G |"), [0, 4]), "4/4, chords in cells 1 and 3: half a bar each");
  check(same(beats("[T44C,G|"), [0, 4]), "4/4, two chords packed in two cells: half each");
  check(same(beats("[T44Bh7, Bb7(A7b9) |D-/F sEh,A7,|"), [0, 4, 8, 12, 14]), "the protocol page's packed bars: commas, sizes and alternates");
  check(same(beats("[T44C D E F |"), [0, 2, 4, 6]), "4/4, a chord a beat");
  check(same(beats("[T44C,D,E,F,G,A,B,C,|"), [0, 1, 2, 3, 4, 5, 6, 7]), "eight cells in 4/4: a chord an eighth");
  check(same(beats("[T34C^7 G7 |C^7 |"), [0, 4, 6]), "3/4 in iReal's four cells: two beats and one");
  check(same(beats("[T34C,G7,D-|E |"), [0, 2, 4, 6]), "3/4 in three cells: a beat each");
  check(same(beats("[T68C G7 |C |"), [0, 2, 4]), "6/8 as two beats: half a bar each");
  check(same(beats("[T58C D |E |"), [0, 3, 5]), "5/8: three eighths and two");
  check(same(beats("[T12C F G C |"), [0, 2, 4, 6]), "12/8 as four beats");
  const shape = songs.barShape;
  check(shape([4, 4]).meter === 4 && shape([3, 4]).meter === 3 && shape([6, 8]).meter === 2 && shape([12, 8]).meter === 4
    && shape([5, 8]).meter === 14 && shape([7, 8]).meter === 15 && shape([2, 2]).meter === 4 && shape([9, 8]).meter === 3,
  "time signature 393 for each of iReal's");
  const ch = songs.chorusOf({chart: "[T34C |F |T44G7 |C Z"});
  check(ch.meter === 3 && ch.changes && ch.total === 6 + 6 + 8 + 8, "a tune whose time signature changes: the first bar's meter, each bar its own length");
}

// ---- the buttons ------------------------------------------------------------------------------------------
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
function testButtons() {
  const tonic = [0, 7, 2, 9, 4, 11, 5, 10, 3, 8, 1, 6];   // key signature 0-11: C G D A E B F Bb Eb Ab Db Gb
  let scales = true;
  for (let sig = 0; sig < 12; sig++) {
    const pcs = songs.columnPcs(sig);
    const want = MAJOR.map(i => (tonic[sig] + i) % 12).sort((a, b) => a - b);
    if (!same([...pcs].sort((a, b) => a - b), want)) scales = false;
  }
  check(scales, "each key signature's columns play its major scale");
  check(same(songs.columnPcs(6), [5, 0, 7, 2, 9, 4, 10]) && same(songs.columnPcs(1), [6, 0, 7, 2, 9, 4, 11]), "F's columns have B flat, G's F sharp");
  check(same(songs.columnPcs(14), [7, 1, 8, 3, 10, 5, 0]) && songs.columnPcs(19)[6] === 9, "G sharp's F double sharp, F flat's B double flat");
  let roots = true, basses = true, dropped = 0;
  for (const step of [1, -1]) for (let sig = 0; sig < 12; sig++) {
    const pcs = songs.columnPcs(sig);
    for (let root = 0; root < 12; root++) {
      const p = songs.place(root, null, pcs, step);
      if ((pcs[p.column] + (p.sharp ? step : 0) + 12) % 12 !== root) roots = false;
      for (let bass = 0; bass < 12; bass++) {
        const q = songs.place(root, bass, pcs, step);
        if ((pcs[q.column] + (q.sharp ? step : 0) + 12) % 12 !== root) roots = false;
        if (q.bass != null && (pcs[q.bass] + (q.sharp ? step : 0) + 12) % 12 !== bass) basses = false;
        if (q.bass == null) dropped++;
      }
    }
  }
  check(roots, "every root in every key, the sharp button up or down, plays itself");
  check(basses, "every slash bass kept plays itself, sharing its chord's sharp");
  console.log(`     slash basses left out, of 3456 (root and bass in 12 keys, the sharp either way): ${dropped}`);
  const inC = songs.place(2, 6, songs.columnPcs(0), 1), inG = songs.place(2, 6, songs.columnPcs(1), 1);
  check(inC.bass === null && inC.bassDropped && inG.bass === 0 && !inG.sharp, "D/F♯: no bass in C (F♯ needs the sharp D hasn't), its bass in G");
  check(songs.signatureOf(songs.readKey("Eb")) === 8 && songs.signatureOf(songs.readKey("G-")) === 7 && songs.signatureOf(songs.readKey("F#-")) === 3,
    "a key's signature: E♭'s, and a minor key's relative major's");

  // the chords as the minichord gets them
  const plan = songs.planSong({chart: BLUES, key: "F"}, {feel: "swing", bpm: 120, step: 1});
  check(plan.sig === 6 && plan.map.ok, "the blues in F: F's key signature");
  check(same(plan.map.entries.slice(0, 8), [[0, 3, 0, 8], [18, 3, 0, 8], [0, 3, 0, 16], [18, 3, 0, 16], [0, 3, 0, 8], [9, 3, 0, 8], [6, 5, 0, 8], [3, 3, 0, 8]]),
    "the blues: F7 and B♭7 on the F and B columns (B is flat in F), the same chord a bar and the next one entry");
  check(plan.map.entries.length === 24 && plan.map.total === 192, "both times round in the chorus, 24 bars of 8 eighths");
  const up = songs.planSong({chart: BLUES, key: "F"}, {key: 7, feel: "swing", bpm: 120, step: 1});
  check(up.sig === 1 && up.map.changes.slice(0, 2).map(c => c.label).join(" ") === "G7 C7" && up.map.changes[8].label === "Am7"
    && same(up.map.entries[0], [6, 3, 0, 8]), "moved to G: G7 C7 ... Am7, in G's key signature");
  const down = songs.planSong({chart: "[T44Eb7 |Ab^7 |Db7 |Gb Z", key: "C"}, {feel: "swing", bpm: 120, step: 1});
  check(same(down.map.entries.map(e => [e[0], e[2]]), [[9, 1], [6, 1], [3, 1], [0, 1]]) && down.sig === 0,
    "flat chords in C, the sharp button up: D♯7, G♯maj7, C♯7, F♯ (the same pitches)");
  const flat = songs.planSong({chart: "[T44Eb7 |Ab^7 |Db7 |Gb Z", key: "C"}, {feel: "swing", bpm: 120, step: -1});
  check(same(flat.map.entries.map(e => [e[0], e[2]]), [[15, 1], [12, 1], [9, 1], [6, 1]]), "the same with the sharp button a flat: E♭, A♭, D♭, G♭");
  const slash = songs.planSong({chart: "[T44C/E |F/A |G7/B |C Z", key: "C"}, {feel: "swing", bpm: 120, step: 1});
  check(same(slash.map.entries.map(e => e[2]), [(5 + 1) << 1, (4 + 1) << 1, (6 + 1) << 1, 0]), "slash chords' basses: E, A and B columns in bits 1-3");
  const dPlan = songs.planSong({chart: "[T44C |D/F# |G7 |C Z", key: "C"}, {feel: "swing", bpm: 120, step: 1});
  check(dPlan.map.changes[1].bassDropped && dPlan.map.changes[1].plays === "D" && dPlan.map.entries[1][2] === 0, "D/F♯ in C is played as D and marked so");
  const subs = songs.planSong({chart: "[T44C7b9 |F^7#11 |Bh7 |E7alt |A-^7 |D9sus |G13 |Co7 Z", key: "C"}, {feel: "swing", bpm: 120, step: 1});
  check(same(subs.map.entries.map(e => e[1]), [3, 4, 11, 3, 2, 14, 3, 10]) && same(subs.map.changes.map(c => !!c.approx), [true, true, false, true, true, true, true, false]),
    "extended chords to the nearest type, marked: 7♭9 as 7, maj7♯11 as maj7, ø7 itself, alt as 7, m(maj7) as m, 9sus as 7sus4, 13 as 7, °7 itself");
  check(subs.map.changes[0].label === "C7♭9" && subs.map.changes[0].plays === "C7" && subs.map.changes[4].label === "Am(maj7)", "a chord's name as the chart has it, and as the minichord plays it");
  const nc = songs.planSong({chart: "[T44C |n |F |G7 Z", key: "C"}, {feel: "swing", bpm: 120, step: 1});
  check(same(nc.map.entries, [[3, 1, 0, 16], [0, 1, 0, 8], [6, 3, 0, 8]]) && nc.map.changes[1].nc, "N.C. holds the chord before");
  const long = songs.planSong({chart: "[T44C | x | x | x | x | x | x | x | x | x | x | x | x | x | x | x |G7 Z", key: "C"}, {feel: "swing", bpm: 120, step: 1});
  check(same(long.map.entries, [[3, 1, 0, 127], [3, 1, 0, 1], [6, 3, 0, 8]]), "a chord past 127 eighths goes on in a second entry");
  const many = "[T44" + Array.from({length: 65}, (_, i) => ["C", "F", "G7", "A-"][i % 4] + " |").join("") + "Z";
  const tooLong = songs.planSong({chart: many, key: "C"}, {feel: "swing", bpm: 120, step: 1});
  check(!tooLong.map.ok && /65 chord changes/.test(tooLong.map.why), "65 changes are too many for chord memory: refused, saying why");
  let typed = true;
  for (const q of Object.keys(songs.QUALITY)) { const t = songs.typeOf(q).type; if (!(t >= 1 && t <= 18)) typed = false; }
  check(typed, "every iReal quality has one of the eighteen types");
  check(songs.typeOf("7#5#9").type === 3 && songs.typeOf("-7b9").type === 5 && songs.typeOf("^7b5").type === 4, "a quality off the list: the nearest type by its words");
  check(songs.prettyQuality("^7") === "maj7" && songs.prettyQuality("^") === "maj7" && songs.prettyQuality("-7b5") === "m7♭5"
    && songs.prettyQuality("h7") === "ø7" && songs.prettyQuality("69") === "6/9" && songs.prettyQuality("-^7") === "m(maj7)", "qualities as a player reads them");
}

// ---- the ending, the feel --------------------------------------------------------------------------------
function testEndingAndFeel() {
  const end = (chart, key) => { const p = songs.planSong({chart, key}, {feel: "swing", bpm: 120, step: 1}); return [p.endBar, p.chorus.bars.length]; };
  check(same(end(BLUES, "F"), [23, 24]), "a tune that starts at home: the ending in its last bar, striking the top's chord");
  check(same(end("[T44D-7 |G7 |E-7 A7 |D-7 G7 |C^7 |C^7 Z", "C"), [4, 6]), "one that starts away and ends at home: the ending a bar early, striking the last bar's chord");
  check(same(end("[T44D-7 |G7 |C^7 |A7 Z", "C"), [3, 4]), "neither: the ending in the last bar");
  const feel = style => songs.feelOf({style, compStyle: ""});
  check(feel("Medium Swing") === "swing" && feel("Up Tempo Swing") === "swing" && feel("Bossa Nova") === "bossa nova" && feel("Jazz Waltz") === "jazz waltz"
    && feel("Waltz") === "waltz" && feel("Ballad") === "ballad" && feel("Afro") === "afro" && feel("Latin") === "latin" && feel("Samba") === "samba"
    && feel("Rock Pop") === "rock" && feel("Even 8ths") === "pop" && feel("Funk") === "funk" && feel("Shuffle") === "shuffle" && feel("Reggae") === "reggae"
    && feel("Something Else") === "swing", "iReal's styles to the minichord's feels");
  check(songs.tempoOf({style: "Ballad", compStyle: "", bpm: 0}, "ballad") === 70 && songs.tempoOf({style: "Up Tempo Swing", compStyle: "", bpm: 0}, "swing") === 220
    && songs.tempoOf({style: "Ballad", compStyle: "", bpm: 66}, "ballad") === 66 && songs.tempoOf({style: "x", compStyle: "", bpm: 400}, "swing") === 300,
  "the chart's tempo, or its style's, kept to 30-300");
  const s = songs.songSettings({feel: "bossa nova", bpm: 140, meter: 4, sig: 2, drums: true, countIn: false});
  check(same(s, {35: 2, 187: 140, 190: 100, 274: 8, 334: 1, 335: 27, 341: 0, 393: 4}), "a song's settings: style, groove, drums, shuffle, tempo, meter, key signature, count-in");
}

// ---- chords written out: typed bars, chord lines, ChordPro ---------------------------------------------
function written(text, choices = {}) {
  const song = songs.readWrittenSong(text);
  if (!song) return null;
  const plan = songs.planSong(song, {feel: song.feel, bpm: 100, step: 1, ...choices});
  const bars = plan.chorus.bars.map((b, i) => (b.section ? `[${b.section}] ` : "")
    + (plan.map.changes.filter(c => c.bar === i).map(c => c.label + (c.at > b.start ? "@" + (c.at - b.start) : "")).join(" ") || "%"));
  return {song, plan, bars: bars.join(" | ")};
}
function testWritten() {
  const name = w => { const r = songs.readWritten(w); return r === null ? null : r === "n" ? "N.C." : songs.chordName(r.root, r.quality, r.bass); };
  check(["Cmaj7", "Am7", "F#m7b5", "Bb/D", "C6/9", "Ebdim7", "E7(#9)", "Bø7", "CΔ7", "Cm(maj7)", "Csus2", "G13", "Abm9", "Dsus4", "Caug", "C+", "N.C."].map(name).join(" ")
    === "Cmaj7 Am7 F♯ø7 B♭/D C6/9 E♭°7 E7♯9 Bø7 Cmaj7 Cm(maj7) Csus2 G13 A♭m9 Dsus C+ C+ N.C.", "chords as people write them, read into iReal's spelling");
  check(["Bad", "Chorus", "Hello", "words", "12", "x"].every(w => songs.readWritten(w) === null), "words that aren't chords aren't read as chords");
  check(songs.typeOf(songs.readWritten("Cm7b9").quality).type === 5 && songs.typeOf(songs.readWritten("Fmaj7#9").quality).type === 4,
    "a chord off the list gets the nearest type: m7♭9 as m7, maj7♯9 as maj7");

  // typed bars
  let w = written("| C | Am | F G | C G Am |");
  check(w.bars === "C | Am | F G@4 | C G@4 Am@6", "typed bars: a bar's chords share it, the first the longer (two beats, one, one)");
  check(same(w.plan.map.entries, [[3, 1, 0, 8], [12, 2, 0, 8], [0, 1, 0, 4], [6, 1, 0, 4], [3, 1, 0, 4], [6, 1, 0, 2], [12, 2, 0, 2]]) && w.song.key === "C",
    "typed bars as the WRITE's entries, in C (the first chord's key)");
  check(written("| C . . G7 | C |").bars === "C G7@6 | C", "a dot holds a beat");
  check(written("|: C | F :| x3 | G7 |").bars === "C | F | C | F | C | F | G7", "|: :| x3: three times");
  check(written("|: C |1 F :|2 G |").bars === "C | F | C | G", "first and second endings");
  check(written("| C | % | F | G7 | %% | |").bars === "C | C | F | G7 | F | G7", "% the bar before, %% the two before");
  check(written("| C | F | x2").bars === "C | F | C | F", "x2 at the end of a line: its bars again");
  w = written("3/4 | C | G7 | C |\n90 bpm");
  check(w.bars === "C | G7 | C" && w.plan.chorus.meter === 3 && w.song.feel === "waltz" && w.song.bpm === 90, "3/4 and 90 bpm among the bars: a waltz at 90");
  check(written("| C | N.C. | F |").plan.map.changes[1].nc, "N.C. typed");
  check(written("| C D E F G A B C |").bars === "C D@1 E@2 F@3 G@4 A@5 B@6 C@7", "more chords than beats: an eighth each");
  check(written("| Am |\n| Am/G |").plan.map.entries[1][2] === (2 + 1) << 1 && written("| Am |").song.key === "A-", "a slash typed; a first minor chord makes a minor key");

  // chord lines over lyrics
  w = written("My Song\nVerse 1:\nC       G\nSome words go here\nAm      F\nmore words\n\nChorus:\nF  G  C  (x2)\n");
  check(w.song.title === "My Song" && w.song.source === "lines" && w.bars === "[verse 1] C | G | Am | F | [chorus] F | G | C | F | G | C",
    "chord lines: the title above them, a chord a bar, the lyrics passed over, parts by name, (x2)");
  check(/no timing/.test(w.song.notes.join(" ")), "and the sheet says a chord sheet has no beats");
  w = written("[Verse 1]\n[ch]Am[/ch]   [ch]F[/ch]\nWords here\n[Chorus]\n[ch]C[/ch]  [ch]G[/ch]\nKey: Am\nCapo: 3\n");
  check(w.bars === "[verse 1] Cm | A♭ | [chorus] E♭ | B♭" && w.song.key === "C-", "Ultimate Guitar's marks taken off; Key: and Capo: lines (capo 3: the chords as they sound)");

  // ChordPro
  const cp = "{title: Made Up}\n{artist: Nobody Atall}\n{key: G}\n{capo: 2}\n{time: 3/4}\n{tempo: 90}\n# a comment\n{start_of_verse: Verse 1}\n[G]Some [C]words [D7]here\n\n[G]more [D7]words [G]now\n{end_of_verse}\n"
    + "{soc}\n[C]Sing [G]out\n{eoc}\n{chorus}\n{start_of_tab}\ne|--0--3--|\n{end_of_tab}\n[*Coda][G]end [N.C.]\n";
  w = written(cp);
  check(w.song.title === "Made Up" && w.song.composer === "Nobody Atall" && w.song.key === "A" && w.song.bpm === 90 && w.song.feel === "waltz"
    && w.plan.chorus.meter === 3, "ChordPro's title, artist, key and capo (G with capo 2 sounds in A), time and tempo");
  check(w.bars === "[verse 1] A | D | E7 | A | E7 | A | [chorus] D | A | [chorus] D | A | A | N.C.",
    "ChordPro: a chord a bar, a section kept whole over its blank line, {chorus} the chorus again, the tab and [*Coda] passed over");
  w = written("{t: Grid}\n{start_of_grid: 1+4x4+1 Intro}\nA || Am . . . | C . . G7 | D . . . | F . . . |\n | Am . . . | E . . . | Am . . . | Am . . . || x2\n{end_of_grid}\n");
  check(w.bars === "[intro] Am | C G7@6 | D | F | Am | E | Am | Am" && w.song.key === "A-" && !w.song.notes.length,
    "a ChordPro grid: its beats, its label, the margins left out");
  check(written("{title: x}\n{meta: key D}\n{meta: tempo 140}\n[D]one [G]two").song.key === "D" && written("{title: x}\n{meta: tempo 140}\n[D]one").song.bpm === 140,
    "{meta: key D} and {meta: tempo 140}");
  check(songs.readWrittenSong("hello there\nhow are you") === null && songs.readWrittenSong("") === null, "words with no chords: no song");
  // too long as written: each different part once
  const verse = "{sov}\n[C]a [Am]b [F]c [G]d [Em]e [Am]f [Dm]g [G]h\n{eov}\n", chorus = "{soc}\n[F]a [G]b [C]c [Am]d [F]e [G]f [C]g [C7]h\n{eoc}\n";
  w = written("{title: Long}\n" + verse + chorus + verse + chorus + verse + chorus + verse + chorus + "{sob}\n[Dm]x [E7]y [Am]z\n{eob}\n");
  check(w.plan.shortened && w.plan.map.ok && w.bars.startsWith("[verse] C | Am") && w.plan.chorus.bars.length === 19,
    "a song too long for chord memory as written: verse, chorus and bridge once each");
  check(!written("{title: Short}\n" + verse + chorus).plan.shortened, "one that fits is played as written");
  check(songs.readSongs("irealbook://T=C=Pop=C=n=[T44C |G Z").songs.length === 1 && songs.readWrittenSong("irealbook://T=C=Pop=C=n=[T44C |G Z") !== undefined,
    "an iReal link is still read as one (the sheet tries links first)");

  // what the review found: part names before chords, section letters, capo wording, lyrics that look like tags or chords
  check(written("Chorus: | C | G |").bars === "[chorus] C | G" && written("Verse | C | Am |").bars === "[verse] C | Am",
    "a part's name before bars on its line: the part named, its bars read");
  check(written("Intro: C G Am F\nVerse 1:\nC G").bars === "[intro] C | G | Am | F | [verse 1] C | G", "a part's name before a chord line on its line");
  w = written("[A] | C | Dm | G |\n[B] | F | Bb |");
  check(w.song.source === "bars" && w.bars === "[A] C | Dm | G | [B] F | B♭", "[A] and [B] before bars are a chart's section letters, not ChordPro chords");
  check(written("Capo: 2nd fret\nC G").bars === "D | A" && written("Capo: none\nC G").bars === "C | G" && written("No capo\nC G").song.title === "",
    "Capo: 2nd fret is a capo of 2; Capo: none and No capo are none");
  check(written("By the river we sat\n| C | G |").song.composer === "" && written("Bye bye love\n| C | G |").song.composer === ""
    && written("Artist: Somebody\n| C |").song.composer === "Somebody", "By and Artist count with a colon only, so lyrics starting By stay lyrics");
  check(["Ah", "Bob", "Ebb", "Go", "Do"].every(x => songs.readWritten(x) === null) && name("C°") === "C°" && name("Bø") === "Bø7",
    "Ah, Bob, Ebb, Go and Do aren't chords; C° and Bø are");
  check(written("Break my heart\nC G\nTag along now\nAm F").bars === "C | G | Am | F", "a lyric that starts like a part's name (Break, Tag) is a lyric");
  check(written("3/4\n| C | G |").plan.chorus.meter === 3 && written("3/4\n| C | G |").song.title === "" && written("|3/4 C | G |").plan.chorus.meter === 3,
    "3/4 alone on a line, or straight after a bar line, is the time signature");
  w = written("{sog}\n| C~G . . . | % . . . | Am . . . |\n{eog}");
  check(w.bars === "C G@1 | C G@1 | Am", "a grid's C~G shares a beat, and % . . . is the bar before again");
  check(written("{title: T}\n{subtitle: Live}\n{artist: Band}\n[C]x").song.composer === "Band", "ChordPro's artist before its subtitle");
  check(songs.writtenKey("A mixolydian") === "A" && songs.writtenKey("a minor") === "A-" && songs.writtenKey("Bbm") === "Bb-" && songs.writtenKey("F# Minor") === "F#-",
    "a key's mode word isn't a minor");
  check(written("| C | G |\n\n% | F |").bars === "C | G | G | F", "a % starting a new part is the bar before it");
}

// ---- real exports, where there are some on this computer (never in the repository) ----------------------
function testFixtures() {
  const file = process.env.SONG_FIXTURES;
  if (!file || !fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  const links = text.match(/irealb:\/\/[^"'\s]+/g) || [];
  let read = 0, played = 0, bars = 0, tooMany = 0, crashed = 0;
  for (const link of links) {
    let r;
    try { r = songs.readSongs(link); } catch (e) { crashed++; continue; }
    for (const song of r.songs) {
      read++;
      try {
        const plan = songs.planSong(song, {feel: songs.feelOf(song), bpm: 120, step: 1});
        if (plan.chorus.bars.length) played++;
        bars += plan.chorus.bars.length;
        if (!plan.map.ok) tooMany++;
      } catch (e) { crashed++; console.log("     " + song.title + ": " + e.message); }
    }
  }
  console.log(`     ${file}: ${read} songs read, ${played} with bars (${bars} bars), ${tooMany} over 64 chords, ${crashed} failed`);
  check(crashed === 0 && read > 0 && played === read, "every song in the real exports reads and lays out");
}

testMessages();
testReplies();
testLinks();
testChart();
testTiming();
testButtons();
testEndingAndFeel();
testWritten();
testFixtures();
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
