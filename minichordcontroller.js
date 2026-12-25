class MiniChordController {
  constructor() {
    this.device = false;
    // Two pages of 256 settings, from firmware 31. Page 0 is every setting from before the array
    // grew and comes in the dump every editor has always read; page 1 (256-511) comes when asked
    // for (control command 7), with a header. 382, 383, 510 and 511 can't be written: their low
    // byte is a universal SysEx id, so nothing lives there.
    this.parameter_size = 512;
    this.page_size = 256;
    this.page1_version = 31;
    this.reserved_adresses = [382, 383, 510, 511];
    // Settings of the instrument, not of a preset (USB audio, upside down): a preset or bank sent
    // whole leaves them as they are, or loading one would turn a left-handed player's minichord back over
    this.instrument_adresses = [244, 384];
    // The locks (firmware 76): settings the minichord keeps as its own, whatever preset is loaded,
    // reported on control command 9 (7D 6C, a count, then two bytes an address). A whole preset or
    // bank sent from here leaves them alone, as it leaves 244 and 384
    this.locks = new Set();
    this.has_locks = false;     // whether the minichord answered for its locks
    this.locks_version = 76;
    this.onLocks = null;
    // Your own drum kit (firmware 113, kits.js): kit messages are F0 7D 6B <op> ... F7. Every reply
    // goes to onKit as it came, F0 to F7 (null when the minichord goes away, undefined after a dump
    // from firmware with no kit slot); INFO is asked after each dump, as the locks are. While a kit
    // is being sent, here or by another app, kitPaused says why and every other message waits in
    // kitHeld (onPausedSend told), as the minichord drops what isn't the kit's meanwhile; it goes, in
    // the order it was sent, once the upload is over (resumeAfterKit), as minictl holds a set or a
    // command till then.
    this.kit_version = 113;
    this.onKit = null;
    this.onKitAsked = null;
    this.kitPaused = false;
    this.kitHeld = [];
    this.kit_held_most = 4096;  // past this many (a knob turned for a whole upload), the oldest go
    this.onPausedSend = null;
    // A song into chord memory (firmware 133, songs.js): progression messages are F0 7D 70 <op> ... F7,
    // each reply to onProgression as it came (null when the minichord goes away). The MIDI clock out
    // (266) and its Start and Stop go to onClock, a byte each, for the bar a song is at.
    this.onProgression = null;
    this.onClock = null;
    this.has_page1 = false;     // whether the minichord answered for page 1
    this.page1_defaults = {};   // address -> stored default, from parameters.json (index.js)
    this.pendingDump = null;    // page 0, held while page 1 is asked for
    this.pendingTimer = null;
    this.newestDump = 0;        // when the newest page 0 reached the computer (isLate)
    this.pendingSave = false;
    this.base_adress_rythm = 220;
    this.active_bank_number = -1;
    this.firmware_adress = 7;
    this.float_multiplier = 100.0;
    this.MIDI_request_option = { sysex: true };
    this.onConnectionChange = null;
    this.onDataReceived = null;
    this.onPage = null;          // page 1 sent unasked, as an array by address (processPage)
    this.isInitializing = false; // New flag
    // The one MIDI access, kept for as long as the page is open, and the ports listened to on it.
    // Each access asked for hears every message for itself, and Chrome gives an unplugged port back
    // with its handler still on, so asking again on each reconnect had the page hear everything twice.
    this.midiAccess = null;
    this.listening = [];

  }

   async initialize() {
    if (this.isInitializing) return false; // Prevent concurrent initialization
    this.isInitializing = true;
    try {
      if (!this.midiAccess) this.midiAccess = await navigator.requestMIDIAccess(this.MIDI_request_option);
      return await this.handleMIDIAccess(this.midiAccess);
    } catch (err) {
      console.error("MIDI init failed:", err);
      if (this.onConnectionChange) {
        this.onConnectionChange(false, "MIDI init failed: " + err.message);
      }
      return false;
    } finally {
      this.isInitializing = false;
    }
  }

  async handleMIDIAccess(midiAccess) {
    let foundOutput = false;
    let foundInput = false;
    // listened for whether or not the minichord is here yet, so plugging it in later connects
    midiAccess.onstatechange = (e) => this.handleStateChange(e);
    this.stopListening();

    for (const output of midiAccess.outputs.values()) {
      if (output.name.toLowerCase().includes("minichord")) {
        this.device = output;
        try {
          this.device.send([0xF0, 0, 0, 0, 0, 0xF7]);
          this.sendSysEx([0, 0, 0, 0]);
          foundOutput = true;
        } catch (sendError) {
          console.error("Error sending initial SysEx:", sendError);
          this.device = false;
          if (this.onConnectionChange) {
            this.onConnectionChange(false, "Error sending initial SysEx: " + sendError.message);
          }
          return false;
        }
        break;
      }
    }
    for (const input of midiAccess.inputs.values()) {
      if (!input.name.toLowerCase().includes("minichord")) continue;
      if (!foundInput) {
        this.listenTo(input, (msg) => this.processCurrentData(msg));
        foundInput = true;
      } else {
        // its other port, where the harp's notes go by default: heard for the tuning circle only
        this.listenTo(input, (msg) => { if (msg.data && this.onMidi) this.onMidi(msg.data); });
      }
    }
    if (!foundOutput || !foundInput) {
      this.device = false;
      this.stopListening();
      if (this.onConnectionChange) {
        this.onConnectionChange(false, "minichord not found.");
      }
      return false;
    }
    if (this.onConnectionChange) {
      this.onConnectionChange(true, "minichord connected");
    }
    return true;
  }

  listenTo(input, handler) {
    input.onmidimessage = handler;
    this.listening.push(input);
  }

  // Kept as a list because an unplugged port is already gone from the access's own
  stopListening() {
    for (const input of this.listening) input.onmidimessage = null;
    this.listening = [];
    this.newestDump = 0;
  }

  handleStateChange(event) {
    const name = event.port.name.toLowerCase();
    if (event.port.state === "disconnected" && name.includes("minichord")) {
      this.device = false;
      this.pendingSave = false; // Reset pendingSave
      this.has_page1 = false;
      this.has_locks = false;
      this.locks = new Set();
      if (this.onLocks) this.onLocks(this.locks);
      this.kitPaused = false;
      this.kitHeld = [];
      if (this.onKit) this.onKit(null);
      if (this.onProgression) this.onProgression(null);
      this.dropPendingDump();
      this.stopListening();
      if (this.onConnectionChange) {
        this.onConnectionChange(false, "minichord disconnected");
      }
    }
    if (event.port.state === "connected" && !this.device && name.includes("minichord")) {
      // a moment's wait, so both of its ports have appeared and it isn't reported missing first
      setTimeout(() => { if (!this.device) this.initialize(); }, 300);
    }
  }


  processCurrentData(midiMessage) {
  if (!midiMessage.data) {
    console.warn("[processCurrentData] No data received");
    return;
  }
  // the notes it plays, its bends and its MTS tunings go to whoever listens (the tuning circle),
  // not into the settings dump below
  const status = midiMessage.data[0];
  // the clock and its Start and Stop (MIDI clock out, 266): a byte each, never a dump
  if (status >= 0xF8) {
    if (this.onClock) this.onClock(status);
    return;
  }
  if (status < 0xF0 || (status === 0xF0 && midiMessage.data[1] === 0x7F && midiMessage.data[3] === 0x08)) {
    if (this.onMidi) this.onMidi(midiMessage.data);
    return;
  }
  const data = midiMessage.data.slice(1);
  if (data.length >= 3 && data[0] === 0x7D && data[1] === 0x6C) {
    this.processLocks(data);
    return;
  }
  // a kit reply (7D 6B), before any length is taken for a dump: kits.js reads it
  if (data.length >= 3 && data[0] === 0x7D && data[1] === 0x6B) {
    if (this.onKit) this.onKit(midiMessage.data);
    return;
  }
  // a progression reply (7D 70): songs.js reads it
  if (data.length >= 3 && data[0] === 0x7D && data[1] === 0x70) {
    if (this.onProgression) this.onProgression(midiMessage.data);
    return;
  }
  if (data.length === 3 + this.page_size * 2 + 1 && data[0] === 0x7D && data[1] === 0x6D) {
    if (this.isLate(midiMessage)) return;
    this.processPage(data);
    return;
  }
  const expectedLength = this.page_size * 2 + 1;
  if (data.length !== expectedLength) {
    console.warn(`[processCurrentData] Invalid data length, got ${data.length}, expected ${expectedLength}`);
    return;
  }
  if (this.isLate(midiMessage)) return;
  // never past the clock, so one odd stamp can't make everything after it look late
  this.newestDump = Math.min(midiMessage.timeStamp || 0, performance.now());
  const processedData = {
    parameters: [],
    rhythmData: [],
    bankNumber: data[2 * 1],
    firmwareVersion: 0
  };
  console.log(`[processCurrentData] Received data for bank ${processedData.bankNumber}, timestamp=${Date.now()}`);
  for (let i = 2; i < this.page_size; i++) {
    if (2 * i + 1 >= data.length) {
      console.warn(`[processCurrentData] Data index out of bounds at i=${i}`);
      return;
    }
    const sysex_value = data[2 * i] + 128 * data[2 * i + 1];
    if (i === this.firmware_adress) {
      processedData.firmwareVersion = sysex_value / 100.0;
      console.log(`[PROCESS DATA] Firmware version: ${processedData.firmwareVersion}`);
    } else if (i >= this.base_adress_rythm && i < this.base_adress_rythm + 16) {
      const j = i - this.base_adress_rythm;
      const rhythmBits = [];
      for (let k = 0; k < 7; k++) {
        rhythmBits[k] = !!(sysex_value & (1 << k));
      }
      processedData.rhythmData[j] = rhythmBits;
      processedData.parameters[i] = sysex_value;
    } else {
      processedData.parameters[i] = sysex_value;
    }
    if (i === 32 || i === 20 || (i >= 187 && i <= 191) || i === 99 || i === 30) {
      console.log(`[PROCESS DATA] Sysex=${i}, value=${sysex_value}, bank=${processedData.bankNumber}`);
    }
  }
  // every address exactly as the dump carried it, for reading a bank to write it back
  processedData.rawParameters = [];
  for (let i = 0; i < this.page_size; i++) {
    processedData.rawParameters[i] = data[2 * i] + 128 * data[2 * i + 1];
  }
  // Firmware with page 1 sends it only when asked, so ask, and hold page 0 till it comes: the
  // page and a bank read then see the whole preset at once. A newer dump in the meantime takes
  // the held one's place, since page 1 is always the live settings. Should the answer be lost,
  // page 0 goes on alone.
  this.dropPendingDump();
  if (Math.round(processedData.firmwareVersion * 100) >= this.page1_version) {
    this.pendingDump = processedData;
    this.pendingTimer = setTimeout(() => {
      const held = this.pendingDump;
      this.pendingDump = null;
      if (held) {
        console.warn("[processCurrentData] page 1 didn't come: page 0 alone");
        held.page0Only = true;
        this.deliverDump(held);
      }
    }, 500);
    this.requestPage(1);
  } else {
    this.has_page1 = false;
    this.deliverDump(processedData);
  }
}

// Page 1 doesn't say which bank it is from, and page 0 has to come before the page 1 that completes
// it. Chrome stamps a message as it reaches the computer, before any wait for this page, so one
// stamped before the newest page 0 is a late copy, maybe of another bank: joined to the dump held,
// it would give that bank the other's second page. A message with no stamp is taken as it comes.
isLate(midiMessage) {
  if (!(midiMessage.timeStamp > 0) || midiMessage.timeStamp >= this.newestDump) return false;
  console.warn("[processCurrentData] a page from before the newest dump, ignored");
  return true;
}

// A page past 0: 7D 6D <page>, then two bytes a setting. Page 1 completes the dump held for it.
// With none held, the minichord sent it by itself, having changed a setting of its own accord (a
// plate chosen live puts harp touch scale back to 100), and onPage hands it to the page to follow.
processPage(data) {
  const page = data[2];
  if (page !== 1) return;
  this.has_page1 = true;
  const values = [];
  for (let i = 0; i < this.page_size; i++) values[this.page_size + i] = data[3 + 2 * i] + 128 * data[3 + 2 * i + 1];
  const held = this.pendingDump;
  if (!held) {
    if (this.onPage) this.onPage(values);
    return;
  }
  this.dropPendingDump();
  values.forEach((value, i) => {
    held.parameters[i] = value;
    held.rawParameters[i] = value;
  });
  this.deliverDump(held);
}

// The locked addresses: 7D 6C <count>, then two bytes an address, the instrument's fixed two first.
processLocks(data) {
  const n = data[2];
  const locks = new Set();
  for (let i = 0; i < n && 4 + 2 * i < data.length; i++) locks.add(data[3 + 2 * i] + 128 * data[4 + 2 * i]);
  this.locks = locks;
  this.has_locks = true;
  if (this.onLocks) this.onLocks(locks);
}

requestLocks() {
  if (!this.device) return false;
  this.sendSysEx([0, 0, 9, 0]);
  return true;
}

// lock (385): an address locks it at its present value, 1024 + the address unlocks it. A setting
// written doesn't report back, so the report is asked for after
setLock(address, on) {
  if (!this.device || !this.has_locks) return false;
  this.sendParameter(385, on ? address : 1024 + address);
  setTimeout(() => this.requestLocks(), 100);
  return true;
}

// control command 10: 0 unlocks everything, 1 locks the default settings again; it reports back
resetLocks(defaults) {
  if (!this.device) return false;
  this.sendSysEx([0, 0, 10, defaults ? 1 : 0]);
  return true;
}

// what a whole preset or bank sent from here leaves alone: the instrument's two, and its locks
leavesAlone(address) {
  return this.instrument_adresses.includes(address) || this.locks.has(address);
}

dropPendingDump() {
  clearTimeout(this.pendingTimer);
  this.pendingTimer = null;
  this.pendingDump = null;
}

requestPage(page) {
  if (!this.device) return false;
  this.sendSysEx([0, 0, 7, page]);
  return true;
}

deliverDump(processedData) {
  this.active_bank_number = processedData.bankNumber;
  this.firmware_version = processedData.firmwareVersion;
  if (Math.round(this.firmware_version * 100) >= this.locks_version && !this.has_locks) this.requestLocks();
  this.requestKitInfo();
  if (this.pendingSave && typeof currentValues !== 'undefined') {
    for (let i = 2; i < processedData.parameters.length; i++) {
      if (processedData.parameters[i] !== undefined && currentValues[i] !== undefined) {
        if (processedData.parameters[i] !== currentValues[i]) {
          console.warn(`[processCurrentData] Mismatch for Sysex=${i}, device=${processedData.parameters[i]}, currentValues=${currentValues[i]}`);
        }
      }
    }
  }
  if (this.onDataReceived) {
    this.onDataReceived(processedData);
  }
}

  // `always` sends it while a kit upload holds everything else back (kits.js stopping the rhythm)
  sendSysEx(bytes, always) {
    if (!this.device) return;
    // between F0 and F7 every byte is data, below 0x80
    const isInvalid = bytes.some(b => !Number.isInteger(b) || b < 0 || b > 0x7F);
    if (isInvalid) {
      console.error("Invalid SysEx message:", bytes);
      return;
    }
    if (this.kitPaused && !always) {
      this.kitHeld.push(bytes.slice());
      if (this.kitHeld.length > this.kit_held_most) console.warn("[sendSysEx] dropped, held back too long:", this.kitHeld.shift());
      if (this.onPausedSend) this.onPausedSend();
      return;
    }
    this.device.send([0xF0, ...bytes, 0xF7]);
  }

  // A kit upload begins (here, or another app's heard): every other message waits till it's over
  pauseForKit(why) {
    this.kitPaused = why;
  }

  // The upload over: what was held back goes now, in the order it was sent
  resumeAfterKit() {
    this.kitPaused = false;
    const held = this.kitHeld;
    this.kitHeld = [];
    if (held.length) console.log(`[sendSysEx] ${held.length} held back during the kit upload, sent now`);
    for (const bytes of held) this.sendSysEx(bytes);
  }

  // A kit message, whole (F0 7D 6B ... F7), sent whatever else is held back. Every data byte is checked
  // to be below 0x80 first, as a byte past it would end the message early or start another.
  sendKitMessage(message) {
    if (!this.device) return false;
    const n = message.length;
    if (n < 7 || message[0] !== 0xF0 || message[1] !== 0x7D || message[2] !== 0x6B || message[n - 1] !== 0xF7) {
      console.error("Not a kit message:", message);
      return false;
    }
    for (let i = 1; i < n - 1; i++) {
      if (message[i] > 0x7F) {
        console.error(`Kit message byte ${i} is ${message[i]}, not data`);
        return false;
      }
    }
    try {
      this.device.send(message);
      return true;
    } catch (error) {
      console.error("sendKitMessage failed:", error);
      return false;
    }
  }

  // A progression message, whole (F0 7D 70 ... F7), checked as a kit message is. Not during a kit upload,
  // when the minichord drops what isn't the kit's.
  sendProgression(message) {
    if (!this.device || this.kitPaused) return false;
    const n = message.length;
    if (n < 7 || message[0] !== 0xF0 || message[1] !== 0x7D || message[2] !== 0x70 || message[n - 1] !== 0xF7) {
      console.error("Not a progression message:", message);
      return false;
    }
    for (let i = 1; i < n - 1; i++) {
      if (!Number.isInteger(message[i]) || message[i] < 0 || message[i] > 0x7F) {
        console.error(`Progression message byte ${i} is ${message[i]}, not data`);
        return false;
      }
    }
    try {
      this.device.send(message);
      return true;
    } catch (error) {
      console.error("sendProgression failed:", error);
      return false;
    }
  }

  // INFO (F0 7D 6B 05 01 00 F7), asked after each dump from firmware with a kit slot; kits.js gives it
  // a second to come
  requestKitInfo() {
    if (!this.device || this.kitPaused) return false;
    if (Math.round((this.firmware_version || 0) * 100) < this.kit_version) {
      if (this.onKit) this.onKit(undefined);
      return false;
    }
    if (!this.sendKitMessage([0xF0, 0x7D, 0x6B, 0x05, 0x01, 0x00, 0xF7])) return false;
    if (this.onKitAsked) this.onKitAsked();
    return true;
  }

  // whether a setting can be written to this minichord: not a reserved address, and page 1
  // only to firmware that has it (older firmware drops it, but needn't be sent it)
  canWrite(address) {
    if (this.reserved_adresses.includes(address) || address >= this.parameter_size) return false;
    return address < this.page_size || this.has_page1;
  }

  sendParameter(address, value) {
    if (!this.device) {
      console.warn(`sendParameter: no device connected, address=${address}, value=${value}`);
      return false;
    }
    if (!this.canWrite(address)) return false;
    const finalValue = Math.round(value);
    const loVal = finalValue % 128;
    const hiVal = Math.floor(finalValue / 128);
    const loAddr = address % 128;
    const hiAddr = Math.floor(address / 128);
    try {
      this.sendSysEx([loAddr, hiAddr, loVal, hiVal]);
      console.log(`[SEND PARAMETER] Sysex=${address}, value=${finalValue}`);
      return true;
    } catch (error) {
      console.error(`sendParameter: failed, address=${address}, value=${finalValue}, error=`, error);
      return false;
    }
  }

  saveCurrentSettings(bankNumber) {
    if (!this.device) {
      console.warn(`[SAVE] No device connected for bank ${bankNumber}`);
      return false;
    }
    try {
      this.pendingSave = true;
      this.sendSysEx([0, 0, 2, bankNumber]);
      console.log(`[SAVE] Sent sysex=[0, 0, 2, ${bankNumber}] for bank ${bankNumber}`);
      setTimeout(() => {
        this.pendingSave = false;
        console.log(`[SAVE] Cleared pendingSave for bank ${bankNumber}`);
      }, 500);
      return true;
    } catch (error) {
      console.error(`[SAVE] Failed to send save command for bank ${bankNumber}:`, error);
      this.pendingSave = false;
      return false;
    }
  }

  // Ask the minichord to report its live parameters (control command 0).
  requestCurrentData() {
    if (!this.device) return false;
    this.sendSysEx([0, 0, 0, 0]);
    return true;
  }

  // Ask the minichord to load a bank (control command 4); it reports the bank once loaded.
  loadBank(bankNumber) {
    if (!this.device) return false;
    this.sendSysEx([0, 0, 4, bankNumber]);
    return true;
  }

  // Load a bank and resolve with its stored parameters. Chains onto the existing
  // callback for one dump rather than replacing it; `quiet` keeps that callback
  // from running, so a walk over twelve banks doesn't redraw the page twelve times.
  readBank(bankNumber, timeoutMs, quiet) {
    if (!this.device) return Promise.reject(new Error("not connected"));
    return new Promise((resolve, reject) => {
      const previous = this.onDataReceived;
      let settled = false;
      let nudges = [];
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        nudges.forEach(clearTimeout);
        this.onDataReceived = previous;
        reject(new Error("timed out reading bank " + (bankNumber + 1)));
      }, timeoutMs || 3000);
      this.onDataReceived = data => {
        if (previous && !quiet) previous(data);
        if (settled) return;
        // A dump says which bank it describes, and it has to be checked. Loading a
        // bank reports on its own, so a dump from the previous step of a walk can
        // still be in flight; taking it would read the bank before the one asked
        // for, and writing that back copies one preset over another.
        if (data.bankNumber !== bankNumber) return;
        // Page 1 lost on the way: half a bank, which a backup would keep and a restore fill in
        // with defaults. Ask again, till the time is up.
        if (data.page0Only) { this.requestCurrentData(); return; }
        settled = true;
        clearTimeout(timer);
        nudges.forEach(clearTimeout);
        this.onDataReceived = previous;
        resolve(data.rawParameters);
      };
      // Loading reports back, but ask again in case the report is missed. An early
      // ask can be answered by a dump of the previous bank, ignored above, so it repeats.
      this.loadBank(bankNumber);
      nudges = [80, 400, 900].map(ms => setTimeout(() => {
        if (!settled) this.requestCurrentData();
      }, ms));
    });
  }

  // Send a whole preset, values from address 0: page 0 alone (256, as every preset code before the
  // array grew) or both pages (512). With page 0 alone, page 1 goes to its defaults rather than
  // staying as the last preset had it. `send` lets the caller pick what is sent and keep track.
  applyPreset(values, send) {
    send = send || ((address, value) => this.sendParameter(address, value));
    const count = Math.min(values.length, this.parameter_size);
    for (let i = 2; i < count; i++) {
      if (i !== this.firmware_adress && this.canWrite(i) && !this.leavesAlone(i)) send(i, values[i]);
    }
    if (count <= this.page_size && this.has_page1) {
      for (const [address, value] of Object.entries(this.page1_defaults)) {
        if (!this.leavesAlone(parseInt(address))) send(parseInt(address), value);
      }
    }
    this.sendParameter(0, 0);   // the minichord reports back, and the page follows
  }

  // Put a bank back to its factory settings (control command 3). The minichord moves to it.
  resetBank(bankNumber) {
    if (!this.device || bankNumber < 0) return;
    this.sendSysEx([0, 0, 3, bankNumber]);
  }

  resetMemory() {
    this.sendSysEx([0, 0, 1, 0]);
  }

  isConnected() {
    return !!this.device;
  }
}