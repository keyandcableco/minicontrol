// "MIDI only": hides the settings that change only the minichord's own sound, for playing other
// instruments with it. What a setting does over MIDI is its "midi" in parameters.json:
//
//   sent        it changes the MIDI sent, at least in some setup
//   by target   it points a control at another setting, so it matters as much as that one does
//   received    it changes what MIDI coming in does
//   playing     it changes how the minichord plays, feels or looks, not the MIDI itself
//   none        only the minichord's own sound: what this hides
//
// A setting with no "midi" is a new one, or one that isn't clear, and is shown. Hiding is only for the
// eye: nothing is sent, and presets, saving and the describer go on as before. Search still finds a
// hidden setting, and choosing it shows it until its sheet is closed (midiPeek).
//
// The rows, and whatever holds nothing but such rows (a heading, a picture, a fold, a pedal under the
// drawing), carry the class sound-only once; index.css hides them while #parameters or the drawing is
// under body.midi-only, but for the ones that carry midi-peek.

const MIDI_ONLY_KEY = 'minicontrol_midi_only';
const midiOnlyOn = () => document.body.classList.contains('midi-only');
const soundOnly = sysex => findParameterBySysex(sysex)?.midi === 'none';
const settingRow = sysex => {
  const element = document.getElementById(`param-${sysex}`);
  return element && (element.closest('div[style*="display: flex"]') || element);
};
// hidden now: sound only, with the filter on, and not one the search has just shown
const midiHides = sysex => midiOnlyOn() && soundOnly(sysex) && !settingRow(sysex)?.classList.contains('midi-peek');

// the settings with a control inside an element, by address (a switch in a row of them has none of its own)
function settingsIn(element) {
  return [element, ...element.querySelectorAll('[id^="param-"]')]
    .map(e => /^param-(\d+)$/.exec(e.id)?.[1]).filter(Boolean).map(Number);
}
const allSoundOnly = settings => settings.length > 0 && settings.every(soundOnly);

// Mark what goes: each row, then each fold, picture and sheet with nothing else in it, and a heading
// with nothing else under it. What sits between the rows without being one (your own drum kit under
// drum kit, the voice to loop under vocoder) goes with the row above it.
function markSoundOnly() {
  const root = document.getElementById('parameters');
  root.querySelectorAll('[id^="param-"]').forEach(element => {
    const sysex = parseInt(/^param-(\d+)$/.exec(element.id)?.[1]);
    if (sysex && soundOnly(sysex)) settingRow(sysex).classList.add('sound-only');
  });
  root.querySelectorAll('[popover], details, .picture, .pedal-row').forEach(box => {
    box.classList.toggle('sound-only', allSoundOnly(settingsIn(box)));
  });
  const holders = new Set([...root.querySelectorAll('.sound-only')].map(e => e.parentElement));
  holders.forEach(holder => {
    let heading = null, under = [], last = null;
    const close = () => heading?.classList.toggle('sound-only', allSoundOnly(under));
    [...holder.children].forEach(child => {
      if (child.tagName === 'H3') {
        close();
        [heading, under, last] = [child, [], null];
        return;
      }
      const settings = settingsIn(child);
      if (settings.length) {
        under.push(...settings);
        last = child;
      } else if (last && !child.matches('.sheet-quick, .voice-legend, summary')) {
        child.classList.toggle('sound-only', last.classList.contains('sound-only'));
      }
    });
    close();
  });
  // the buttons under the drawing whose sheets would have nothing left
  document.querySelectorAll('.map-pedal[data-sheet]').forEach(pedal => {
    pedal.classList.toggle('sound-only', !!document.getElementById(`${pedal.dataset.sheet}-sheet`)?.classList.contains('sound-only'));
  });
}

const countHidden = root => settingsIn(root).filter(midiHides).length;
const hiddenText = n => `${n} sound-only setting${n === 1 ? '' : 's'} hidden`;

// how many are hidden, on top of each sheet and beside the button
function renderMidiOnly() {
  const on = midiOnlyOn();
  document.querySelectorAll('#parameters > [popover]').forEach(sheet => {
    let note = sheet.querySelector('.midi-note');
    const n = on ? countHidden(sheet) : 0;
    if (!note) {
      if (!n) return;
      note = document.createElement('p');
      note.className = 'cs-note midi-note';
      note.innerHTML = '<span></span> · <button type="button" class="midi-link always-on" data-midi-show>show them</button>';
      sheet.querySelector('.sheet-quick').before(note);
    }
    note.hidden = !n;
    note.querySelector('span').textContent = hiddenText(n);
  });
  const line = document.getElementById('midi-only-note');
  line.hidden = !on;
  document.getElementById('midi-only-count').textContent = on ? hiddenText(countHidden(document.getElementById('parameters'))) : '';
}

// The pictures (an envelope, a filter, an effect's pedal) draw several settings at once, sound only or
// not: with the filter on their rows stand in their place, unfolded, and the fold is put back after
function plainPictures(on) {
  document.querySelectorAll('#parameters .picture > .exact-values').forEach(rows => {
    if (on) {
      rows.dataset.wasOpen ??= String(rows.open);
      rows.open = true;
    } else if (rows.dataset.wasOpen) {
      rows.open = rows.dataset.wasOpen === 'true';
      delete rows.dataset.wasOpen;
    }
  });
}

function clearPeeks(root = document) {
  root.querySelectorAll('.midi-peek').forEach(e => e.classList.remove('midi-peek'));
}

// the sheets drawn from the settings (controls.js) leave a hidden one out as they are drawn
function redrawForMidi() {
  renderMidiOnly();
  renderQuick();
  renderSheet();
  renderPedals();
}

function showMidiOnly(on) {
  clearPeeks();
  document.body.classList.toggle('midi-only', on);
  document.getElementById('midi-only')?.setAttribute('aria-pressed', String(on));
  plainPictures(on);
  redrawForMidi();
  try { localStorage.setItem(MIDI_ONLY_KEY, on ? '1' : ''); } catch (e) {}
}

// Show one hidden setting, with what holds it and the heading over it, until its sheet is closed;
// with every setting laid out there is no sheet to close, and the next one takes its place
function midiPeek(sysex) {
  if (!midiHides(sysex)) return;
  const row = settingRow(sysex);
  if (!row) return;
  if (everyOn()) clearPeeks();
  const root = document.getElementById('parameters');
  for (let e = row; e && e !== root; e = e.parentElement) {
    e.classList.add('midi-peek');
    let heading = e.previousElementSibling;
    while (heading && heading.tagName !== 'H3') heading = heading.previousElementSibling;
    heading?.classList.add('midi-peek');
  }
  // what goes with the row, such as your own kit under drum kit
  for (let e = row.nextElementSibling; e && e.tagName !== 'H3' && !settingsIn(e).length; e = e.nextElementSibling) e.classList.add('midi-peek');
  redrawForMidi();
}

function setupMidiOnly() {
  const button = document.getElementById('midi-only');
  if (!button) return;
  markSoundOnly();
  button.addEventListener('click', () => showMidiOnly(!midiOnlyOn()));
  // one shown among every setting has no sheet to close: it goes as they do
  document.getElementById('show-every-setting').addEventListener('click', () => { clearPeeks(); redrawForMidi(); });
  document.addEventListener('click', e => {
    const show = e.target.closest('[data-midi-show]');
    if (show) {
      const sheet = show.closest('[popover]');
      showMidiOnly(false);
      // the link has gone with its line, and the focus with it
      (sheet?.matches(':popover-open') ? sheet.querySelector('.settings-close') : button).focus({ preventScroll: true });
    }
    const link = e.target.closest('#midi-only-note [data-reveal]');
    if (link) revealSetting(parseInt(link.dataset.reveal));
  });
  document.addEventListener('toggle', e => {
    if (e.newState !== 'closed' || !e.target.matches?.('#parameters > [popover]') || e.target.matches(':popover-open')) return;
    if (!e.target.querySelector('.midi-peek') && !e.target.classList.contains('midi-peek')) return;
    clearPeeks(e.target);
    e.target.classList.remove('midi-peek');
    redrawForMidi();
  }, true);
  let saved = false;
  try { saved = localStorage.getItem(MIDI_ONLY_KEY) === '1'; } catch (e) {}
  if (!saved) return;
  showMidiOnly(true);
  // the page has opened a link to one setting (controls.js) before this was on, so it is shown again
  const linked = location.hash.match(/^#setting-(\d+)$/);
  if (linked && soundOnly(parseInt(linked[1]))) revealSetting(parseInt(linked[1]));
}

// once the pictures have taken their rows (envelope.js, filters.js, pedals.js); a page where one of them
// didn't isn't held up for long
(function waitForPictures(tries) {
  const ready = parameters && typeof renderSheet === 'function' &&
    ['.env-box', '.filter-box', '.pedal'].every(picture => document.querySelector(`#parameters ${picture}`));
  if (ready || (parameters && tries > 30)) setupMidiOnly();
  else setTimeout(waitForPictures, 100, parameters ? tries + 1 : 0);
})(0);
