// node midi_only_test.js: what each setting does over MIDI ("midi" in parameters.json, read by midi_only.js).
// Every setting has a word midi_only.js knows, but for the few that aren't clear, and a sync from the
// firmware (python3 sync_firmware_parameters.py) keeps the words and brings a new setting in without one.
const fs = require("fs"), os = require("os"), path = require("path");
const { spawnSync } = require("child_process");

const WORDS = ["sent", "by target", "received", "playing", "none"];
// from the firmware's code it can't be said yet whether these change what is sent: the harp's amplitude,
// string model and voice, some of whose values seem to leave a harp note on over MIDI
const UNCLEAR = [41, 217, 264];

// every setting the page may hide, read from the firmware's code (133): each a claim that it changes no note,
// velocity, controller, clock or note's end. Add one here only once that is so.
const NONE = "24-29, 42, 46, 49-97, 99-105, 118-119, 121-134, 137-140, 143-186, 192-198, 214, 218-219, 239-240, 257-262, 265, 270-273, 286, 327-332, 337-338, 372-375, 378-381, 386-389, 398-401, 434-435, 438-441, 445"
  .split(", ").flatMap(r => { const [a, b = a] = r.split("-").map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });

let passed = 0, failed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log("FAIL " + what); } };
const settings = file => Object.entries(JSON.parse(fs.readFileSync(file, "utf8"))).filter(([k]) => k !== "sysex_name_map").flatMap(([, v]) => v);
const words = list => Object.fromEntries(list.map(p => [p.sysex_adress, p.midi]));

const page = path.join(__dirname, "parameters.json"), all = settings(page), midi = words(all);
check(all.filter(p => p.midi !== undefined).every(p => WORDS.includes(p.midi)), "only words midi_only.js explains");
const without = all.filter(p => p.midi === undefined).map(p => p.sysex_adress);
check(String(without) === String(UNCLEAR), "every setting has one but the unclear: " + without + " (a new setting? say what it does over MIDI)");
const code = fs.readFileSync(path.join(__dirname, "midi_only.js"), "utf8");
check(WORDS.every(w => new RegExp(`^//   ${w}  `, "m").test(code)), "and midi_only.js explains each");
const none = all.filter(p => p.midi === "none").map(p => p.sysex_adress).sort((a, b) => a - b);
check(String(none) === String(NONE), "those the page hides are those known to be sound only: " + [...none.filter(a => !NONE.includes(a)), ...NONE.filter(a => !none.includes(a))]);

// a sync: the firmware's file is this one without what is the page's own, with one setting changed and one new
const at = fs.mkdtempSync(path.join(os.tmpdir(), "minicontrol-midi-"));
fs.copyFileSync(page, path.join(at, "parameters.json"));
const firmware = JSON.parse(fs.readFileSync(page, "utf8"));
delete firmware.sysex_name_map;
for (const list of Object.values(firmware)) for (const p of list) delete p.midi;
const reverb = firmware.global_parameter.find(p => p.sysex_adress === 24);
reverb.tooltip = "reworded in the firmware";
firmware.global_parameter.push({ ...reverb, name: "a new one", sysex_adress: 509 });
fs.writeFileSync(path.join(at, "firmware.json"), JSON.stringify(firmware));
const run = spawnSync("python3", [path.join(__dirname, "sync_firmware_parameters.py"), "firmware.json"], { cwd: at, encoding: "utf8" });
if (run.error) console.log("SKIP: the sync, as there is no python3");
else {
  const synced = settings(path.join(at, "parameters.json")), now = words(synced);
  check(run.status === 0, "the sync runs: " + run.stderr);
  check(synced.find(p => p.sysex_adress === 24).tooltip === "reworded in the firmware", "and takes the firmware's wording");
  check(all.every(p => now[p.sysex_adress] === p.midi), "a sync keeps every word");
  check(synced.some(p => p.sysex_adress === 509) && now[509] === undefined, "and a new setting comes without one");
}
fs.rmSync(at, { recursive: true });
console.log(`midi_only_test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
