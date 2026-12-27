"""Bring parameters.json in line with a minichord firmware's parameters.json.

Usage: python3 sync_firmware_parameters.py path/to/firmware/generator/parameters.json

The firmware's file is the source of truth for what each SysEx address is: its name,
range, default, tooltip, firmware method and the version it arrived in. This page's
file adds how each one is shown: which section and group it sits in, the kind of
control, dropdown labels. So for every address the firmware defines:

  - an address this page already shows keeps its section, group and control, and takes
    everything else from the firmware;
  - a new address gets the placement and control from UI_OVERRIDES below, or, failing
    that, its firmware section and group with a control guessed from its range;
  - UI_OVERRIDES always wins, so decisions made here survive the next sync;
  - "midi", what a setting does over MIDI (midi_only.js has the words), is this page's own. A new
    address comes without one and is shown under "MIDI only" until it is given one by hand.

Addresses this page has and the firmware doesn't are dropped (and reported).
Afterwards run generate_sysex_name_map.py and generate.py.
"""
import json
import re
import sys

PAGE_FILE = 'parameters.json'

# taken from the firmware for every parameter
FIRMWARE_FIELDS = ['name', 'data_type', 'min_value', 'max_value', 'default_value', 'tooltip',
                   'method', 'iterate', 'curve', 'follows_target', 'controls', 'first_step', 'lock']

WAVEFORMS = ["Sine", "Sawtooth", "Square", "Triangle", "Bandlimited Pulse", "Pulse", "Reverse Sawtooth",
             "Sample and Hold", "Variable Triangle", "Bandlimited Sawtooth", "Reverse Bandlimited Sawtooth",
             "Bandlimited Square"]
CHORD_TYPES = ["Slot default", "Major", "Minor", "Dominant 7", "Major 7", "Minor 7", "Diminished", "Augmented",
               "Major 6", "Minor 6", "Full diminished", "m7b5", "sus4", "sus2", "7sus4", "maj9", "min9", "add9",
               "6/9", "Supermajor triad", "Subminor triad", "Neutral triad", "Harmonic 7th", "Neutral 7th",
               "Subminor 7th", "Utonal tetrad", "Harmonic 9th", "Otonal hexad", "Just augmented", "Supermajor 7th"]


def options(labels, start=0):
    # a label None leaves its value out (the harp plate's numbers for plates not out)
    return [{"value": i + start, "label": label} for i, label in enumerate(labels) if label is not None]


def select(section, group, labels, start=0):
    return {"section": section, "group": group, "ui_type": "select", "options": options(labels, start)}


def control(section, group, ui_type):
    return {"section": section, "group": group, "ui_type": ui_type}


ALT_LAYOUT = lambda: select('chord_parameter', 'Alternate layout', CHORD_TYPES)
# what a harp string or chord voice sounds: its own synth, or a sampled instrument
VOICES = ["Synth", "Piano", "Pizzicato strings", "Choir", "String quartet"]
# a harp or chord voice can also play the song, a second grabbed from the phone (firmware 59)
VOICES_AND_SONG = VOICES + ["The song: a second grabbed from the phone"]
# firmware 73: four more after the song
VOICES_AND_SONG += ["Vibraphone", "Fingered bass", "Sitar", "Electric piano"]
# firmware 78: the reed piano, a model of the Wurlitzer
VOICES_AND_SONG += ["Reed piano (Wurlitzer)"]
# firmware 79: a kalimba and a marimba (VCSL), and the tonewheel organ, a model
VOICES_AND_SONG += ["Kalimba", "Marimba", "Organ (tonewheel)"]
# firmware 80: an upright bass (VSCO 2) and an accordion (FluidR3)
VOICES_AND_SONG += ["Upright bass", "Accordion"]
GROOVES = ["rock", "pop eighths", "pop sixteenths", "ballad", "funk", "disco", "motown", "shuffle", "jazz swing", "waltz",
           "march", "second line", "country two-beat", "folk", "six eight", "habanera", "house", "trap",
           "amen-style break", "funky drummer-style", "think-style break", "boom bap", "drum and bass", "lo-fi",
           "son clave", "rumba clave", "bossa nova", "samba", "cumbia", "baiao", "salsa", "one drop", "dembow", "soca",
           "afrobeat", "12/8 bell", "highlife", "maqsum", "baladi", "saidi", "kehrwa", "dadra", "teental",
           "cliqhop", "clicks and cuts", "idm", "microsound", "kendang"]
# 13 (firmware 113): the player's own one-shots, sent from minicontrol (kits.js names it after the kit)
KITS = ["808", "909", "CR-78", "studio", "brushes", "boom bap", "world percussion", "tabla and doumbek", "trap", "house",
        "glitch", "cliqhop", "your own"]

UI_OVERRIDES = {
    # the firmware's name has an underscore
    187: {"name": "default bpm"},
    # global: device
    20: {"group": "General"},
    32: {"group": "General"},
    244: select('global_parameter', 'General', ["Stock: offered as a speaker, not played",
                                                "Play along: through the minichord",
                                                "No speaker: the host keeps its sound"]),
    384: select('global_parameter', 'General', ["The right way up", "Upside down, for the left hand"]),
    # the tonewheel organ (firmware 79)
    388: select('global_parameter', 'Organ', ["888000000 jazz and blues", "888800000 rock", "838000000 jazz ballad",
                                              "008000000 flute", "688600000 gospel and soul", "800000888 hollow, shrill",
                                              "008080800 reedy", "888888888 full organ"]),
    389: select('global_parameter', 'Organ', ["None", "Second harmonic, fast", "Third harmonic, fast", "Third harmonic, slow"]),
    # global: key and tuning
    30: control('global_parameter', 'Key and tuning', 'discrete_slider'),
    31: select('global_parameter', 'Key and tuning', ["sharp", "flat"]),
    35: select('global_parameter', 'Key and tuning',
               ["C", "G", "D", "A", "E", "B", "F", "Bb", "Eb", "Ab", "Db", "Gb",
                "F#", "C#", "G#", "D#", "A#", "E#", "B#", "Fb", "Cb"]),
    # sent in tenths of a Hz, shown in Hz
    109: {"section": "global_parameter", "group": "Key and tuning", "ui_type": "slider", "data_type": "float",
          "float_multiplier": 10, "step": 0.1, "min_value": 432, "max_value": 446, "default_value": 440,
          "tooltip": "reference pitch for A4, in Hz (432.0 to 446.0, default 440.0). Retunes the synth only; "
                     "MIDI note numbers are unchanged"},
    237: select('global_parameter', 'Key and tuning',
                ["Equal", "Quarter-comma meantone", "Five-limit just (C major)", "Pythagorean",
                 "Werckmeister III", "Kirnberger III", "Vallotti", "Young no. 2", "Kellner",
                 "Sixth-comma meantone", "19-EDO", "24-EDO (quarter tones)", "31-EDO",
                 "Your own (own temperament)"]),
    # how far the modifier moves a note in the divided octaves, and purity (firmware 64, 66)
    349: select('global_parameter', 'Key and tuning',
                ["As the tuning has it", "One step of the tuning", "The chromatic semitone"]),
    358: control('global_parameter', 'Key and tuning', 'slider'),
    # your own temperament, twelve offsets in cents, and a Scala file read into them (firmware 67)
    **{a: control('global_parameter', 'Own temperament', 'cents') for a in range(359, 371)},
    371: control('global_parameter', 'MIDI', 'switch'),
    # the drone (firmware 68)
    372: select('global_parameter', 'Drone',
                ["Off", "Tanpura: Pa, Sa, Sa, low Sa", "Tanpura with Ma", "Tanpura with Ni", "Tanpura: all Sa",
                 "Shruti box: Sa and Pa"]),
    373: control('global_parameter', 'Drone', 'slider'),
    374: control('global_parameter', 'Drone', 'slider'),
    375: select('global_parameter', 'Drone', ["Low: Sa from E2", "Middle: Sa from A2", "High: Sa from D3"]),
    # global: MIDI
    106: select('global_parameter', 'MIDI', [str(i) for i in range(1, 17)], start=1),
    107: select('global_parameter', 'MIDI', [str(i) for i in range(1, 17)], start=1),
    108: control('global_parameter', 'MIDI', 'switch'),
    110: control('global_parameter', 'MIDI', 'switch'),
    238: control('global_parameter', 'MIDI', 'switch'),
    8: control('global_parameter', 'MIDI', 'switch'),
    # global: hover, the harp plate as a fourth knob, which sweeps like one
    249: {"section": "global_parameter", "group": "Hover", "ui_type": "select", "none_option": "none",
          "targets": "sweep"},
    250: control('global_parameter', 'Hover', 'slider'),
    251: control('global_parameter', 'Hover', 'discrete_slider'),
    # global: knobs
    117: select('global_parameter', 'Knobs', ["Main functions", "Alternate functions"]),
    # global: double tap. The firmware calls the second and third pairs "Settings"
    200: {"section": "global_parameter", "group": "Double tap", "ui_type": "select", "none_option": "none",
          "targets": "tap"},
    209: {"section": "global_parameter", "group": "Double tap", "ui_type": "select", "none_option": "none",
          "targets": "tap"},
    211: {"section": "global_parameter", "group": "Double tap", "ui_type": "select", "none_option": "none",
          "targets": "tap"},
    201: control('global_parameter', 'Double tap', 'slider'),
    210: control('global_parameter', 'Double tap', 'slider'),
    212: control('global_parameter', 'Double tap', 'slider'),
    # potentiometers. A knob control's list holds what a knob may sweep; 0, or anything it
    # can't, leaves the knob unassigned
    10: {"section": "chord_potentiometer", "group": "Potentiometer", "targets": "sweep", "none_option": "none"},
    11: {"section": "chord_potentiometer", "group": "Potentiometer"},
    12: {"section": "harp_potentiometer", "group": "Potentiometer", "targets": "sweep", "none_option": "none"},
    13: {"section": "harp_potentiometer", "group": "Potentiometer"},
    14: {"section": "modulation_potentiometer", "group": "Potentiometer", "targets": "sweep", "none_option": "none"},
    15: {"section": "modulation_potentiometer", "group": "Potentiometer"},
    16: {"section": "modulation_potentiometer", "group": "Potentiometer", "targets": "sweep", "none_option": "none"},
    17: {"section": "modulation_potentiometer", "group": "Potentiometer"},
    # chord: buttons
    21: control('chord_parameter', 'Buttons', 'switch'),
    33: control('chord_parameter', 'Buttons', 'switch'),
    34: control('chord_parameter', 'Buttons', 'discrete_slider'),
    39: select('chord_parameter', 'Buttons', ["Standard seven", "Suspended and extended"]),
    # chord: general
    199: control('chord_parameter', 'General', 'slider'),
    # chord: voicing
    37: select('chord_parameter', 'Voicing',
               ["Root position", "First inversion", "Second inversion", "Third inversion / root up an octave"]),
    38: select('chord_parameter', 'Voicing', ["Close", "Drop 2", "Drop 3", "Drop 2 and 4", "Spread outer voices"]),
    111: select('chord_parameter', 'Voicing', ["Off", "On", "Strict"]),
    112: control('chord_parameter', 'Voicing', 'discrete_slider'),
    # chord: slash chords and cantus
    23: control('chord_parameter', 'Slash chords and cantus', 'discrete_slider'),
    113: select('chord_parameter', 'Slash chords and cantus',
                ["Slash level decides", "Bass", "Tenor", "Alto", "Soprano"]),
    114: control('chord_parameter', 'Slash chords and cantus', 'switch'),
    115: select('chord_parameter', 'Slash chords and cantus',
                ["Off", "Bass", "Tenor", "Alto", "Soprano", "Nearest voice"]),
    # chord: alternate layout
    **{address: ALT_LAYOUT() for address in range(202, 209)},
    # chord: formants
    118: control('chord_parameter', 'Formants', 'slider'),
    119: control('chord_parameter', 'Formants', 'slider'),
    239: control('chord_parameter', 'Formants', 'slider'),
    240: control('chord_parameter', 'Formants', 'slider'),
    # chord: oscillators or a sampled instrument
    265: select('chord_parameter', 'Oscillator', VOICES_AND_SONG),
    # each chord note's own voice (firmware 41): 0 follows chord voice, then the voices one up
    **{a: select('chord_parameter', 'Oscillator', ["As the chord voice"] + VOICES_AND_SONG) for a in (270, 271, 272, 273)},
    # global: the bends (firmware 102), what a circuit bender wires into an Omnichord, on the whole instrument
    **{a: control('global_parameter', 'Bends', 'slider') for a in (430, 431, 432, 433, 434, 436, 438)},
    435: select('global_parameter', 'Bends', ["Bits and sample rate", "Bits only", "Sample rate only"]),
    437: select('global_parameter', 'Bends', ["Slower", "Faster"]),
    439: control('global_parameter', 'Bends', 'switch'),
    440: control('global_parameter', 'Bends', 'slider'),
    442: control('global_parameter', 'Bends', 'slider'),
    443: select('global_parameter', 'Bends', ["None", "Pitch drop, clock bend and stutter", "Every bend"]),
    444: control('global_parameter', 'Bends', 'slider'),
    445: control('global_parameter', 'Bends', 'slider'),
    441: select('global_parameter', 'Bends', ["The drums play on through it", "The drums stutter too"]),
    # chord: the ensemble, a slow stereo chorus after the chord chain
    259: control('chord_parameter', 'Ensemble', 'slider'),
    # global: the vocoder, shaped by the sound coming in over USB
    260: control('global_parameter', 'Vocoder', 'slider'),
    261: select('global_parameter', 'Vocoder', ["Chords", "Harp", "Both: the harp through the chords' effects"]),
    262: control('global_parameter', 'Vocoder', 'slider'),
    # harp: notes
    36: select('harp_parameter', 'Notes',
               ["Chord Tones", "Major Scale", "Major Pentatonic", "Minor Pentatonic", "Diminished 6th",
                "Relative Natural Minor", "Relative Harmonic Minor", "Relative Minor Pentatonic",
                "Scale Per Chord", "Scale Per Chord (Pentatonic)", "Custom Scale (key root)",
                "Custom Scale (chord root)", "Generator Scale (key root)", "Generator Scale (chord root)",
                "Maqam (key root)", "Maqam (chord root)"]),
    # melodic direction, the down forms and the maqams (firmware 65)
    351: control('harp_parameter', 'Notes', 'switch'),
    352: control('harp_parameter', 'Notes', 'degrees'),
    **{a: control('harp_parameter', 'Notes', 'steps') for a in (353, 354, 355)},
    356: select('harp_parameter', 'Notes',
                ["Rast", "Bayati", "Saba", "Hijaz", "Sikah", "Nahawand", "Kurd", "Ajam"]),
    357: control('harp_parameter', 'Notes', 'switch'),
    40: control('harp_parameter', 'Notes', 'discrete_slider'),
    98: control('harp_parameter', 'Notes', 'switch'),
    99: control('harp_parameter', 'Notes', 'discrete_slider'),
    116: select('harp_parameter', 'Notes', ["Steps 1-12", "Steps 13-24", "Steps 25-36"], start=1),
    236: control('harp_parameter', 'Notes', 'degrees'),
    # the step scale: the custom scale in steps of 19, 24 or 31, eleven to an address
    **{a: control('harp_parameter', 'Notes', 'steps') for a in (344, 345, 346)},
    # the generator scale: one interval stacked and folded into the octave
    267: control('harp_parameter', 'Notes', 'slider'),
    268: control('harp_parameter', 'Notes', 'slider'),
    269: control('harp_parameter', 'Notes', 'slider'),
    # harp: playing, how the hands meet the harp. Each preset holds these, so the plate and its
    # thresholds sit here rather than with the instrument's own settings under General.
    # The plate fitted, and how firm a touch its zones need
    # (the released plates only: 0-4, zipper 24 and the arcade wheel, 8 and 9, from firmware 99,
    # the drum pads, 13, from firmware 101, piano glide, 12, from firmware 114, the bent board,
    # 5, from firmware 121, the chord plates, the tesseract, torus and Celtic knot, 6, 7 and
    # 14, from firmware 125, the joystick harp, 11, from firmware 132, and the fretless wrap, 10, on
    # 2026-11-30, in the firmware since 98; the numbers above belong to plates not out yet)
    243: select('harp_parameter', 'Plate', ["Stock strip, or any plate of twelve separate zones",
                                            "Keymaster", "Piano plate", "Twin rows", "Framed strings",
                                            "Bent board: a harp of thirteen places, the bend rail, palm pad and thumb ribbon",
                                            "Tesseract: all 24 major and minor chords, one at each corner",
                                            "Torus: the Tonnetz, a chord at each corner",
                                            "Zipper 24", "Arcade wheel", "Fretless wrap",
                                            "Joystick harp: a strip of twelve places, a thumbstick, A, B and its click",
                                            "Piano glide", "Drum pads",
                                            "Celtic knot: the circle of fifths, a chord at each crossing"]),
    # (the entries of plates not shown are dropped from it in main)
    # the drum pads (firmware 101): harp drums turns any plate's strings into the kit's pads, so it
    # sits under Playing beside the drum pads' own settings (drum seams, melodic pads) and the
    # resting hand's, which work on any plate with harp drums on (drum press, pads mute the groove)
    343: control('harp_parameter', 'Drum pads', 'switch'),
    419: control('harp_parameter', 'Drum pads', 'switch'),
    426: control('harp_parameter', 'Drum pads', 'slider'),
    427: control('harp_parameter', 'Drum pads', 'switch'),
    446: control('harp_parameter', 'Drum pads', 'switch'),
    241: control('harp_parameter', 'Plate', 'slider'),
    242: control('harp_parameter', 'Plate', 'slider'),
    # the piano plate's neighbour guard, and how firmly the plate reads a touch (firmware 93)
    416: control('harp_parameter', 'Plate', 'slider'),
    418: control('harp_parameter', 'Plate', 'slider'),
    # the strip guard, for the stock strip and framed strings (firmware 95)
    417: control('harp_parameter', 'Plate', 'slider'),
    # plate detect (firmware 98): on or off here; its actions, 2 forget and 3 teach, are buttons
    # (generate.py's PLATE_TEACH_HTML), as a switch would keep them
    422: control('harp_parameter', 'Plate', 'switch'),
    # when a string sounds and how firmly it's touched, and how it stops
    216: control('harp_parameter', 'Pluck', 'switch'),
    # a finger on a ringing string bends it as far as it is pressed (firmware 49)
    289: select('harp_parameter', 'Pluck', ["Off: a finger stops a ringing string", "1 semitone",
                                            "2 semitones, a whole tone"]
                + [f"{n} semitones" for n in range(3, 12)] + ["12 semitones, an octave"]),
    # koto press in steps of the tuning, and its snap (firmware 64)
    347: control('harp_parameter', 'Pluck', 'switch'),
    348: control('harp_parameter', 'Pluck', 'slider'),
    252: control('harp_parameter', 'Pluck', 'slider'),
    253: select('harp_parameter', 'Pluck', ["Off", "Follow: swells and eases off", "Swell only: keeps the firmest"]),
    213: control('harp_parameter', 'Pluck', 'discrete_slider'),
    214: control('harp_parameter', 'Pluck', 'slider'),
    22: control('harp_parameter', 'Pluck', 'switch'),
    263: control('harp_parameter', 'Pluck', 'slider'),
    # the plucked string model
    217: control('harp_parameter', 'String model', 'slider'),
    218: control('harp_parameter', 'String model', 'slider'),
    219: control('harp_parameter', 'String model', 'slider'),
    # the harp ribbon: the strip as one fretless string
    245: control('harp_parameter', 'Ribbon', 'switch'),
    246: control('harp_parameter', 'Ribbon', 'discrete_slider'),
    247: control('harp_parameter', 'Ribbon', 'slider'),
    248: control('harp_parameter', 'Ribbon', 'slider'),
    350: control('harp_parameter', 'Ribbon', 'slider'),   # ribbon step snap (firmware 64)
    # harp: synth strings or a sampled instrument
    264: select('harp_parameter', 'Oscillator', VOICES_AND_SONG),
    # harp: the strings fanned across the stereo field
    257: control('harp_parameter', 'Spread', 'slider'),
    258: select('harp_parameter', 'Spread', ["By pitch: low strings left, high strings right",
                                             "Alternating: neighbouring strings on opposite sides"]),
    # rhythm mode, in submenus as generate.py lays them out. What it plays: a written style that
    # follows the chord (firmware 42), and how
    274: select('rhythm_parameter', 'Style',
                ["Pattern: the steps below, as always", "Alberti bass", "Waltz", "Boom-chick", "Walking bass",
                 "Boogie", "Travis picking", "Strummed guitar", "Bossa nova", "Arpeggio up",
                 "Arpeggio up and down", "Ballad", "Reggae", "6/8 arpeggio", "Habanera"]),
    275: select('rhythm_parameter', 'Style', ["Plays the style's bass", "Holds the chord's bass note", "Rests"]),
    276: select('rhythm_parameter', 'Style', ["Play the style's chords", "Hold the chord", "Rest"]),
    279: control('rhythm_parameter', 'Style', 'slider'),
    280: control('rhythm_parameter', 'Style', 'slider'),
    # the bar it counts, set by hand: every style and groove wraps to it (firmware 86)
    393: select('rhythm_parameter', 'Style',
                ["The style's own", "1 beat a bar", "2/4 (or 6/8, with a triplet groove)", "3/4 (or 9/8)",
                 "4/4 (or 12/8)", "5/4", "6/4", "7/4", "8/4", "9/4", "10/4", "11/4", "12/4",
                 "5/8 as 2+3", "5/8 as 3+2", "7/8 as 2+2+3", "7/8 as 3+2+2", "9/8 as 2+2+2+3",
                 "11/8 as 2+2+3+2+2", "8/8 as 3+3+2"]),
    # its tempo: tap tempo on the hold button (firmware 44), and the clock it sends other gear (firmware 43)
    187: {"section": "rhythm_parameter", "group": "Tempo", "name": "default bpm"},  # the firmware has default_bpm
    190: {"section": "rhythm_parameter", "group": "Tempo"},
    281: select('rhythm_parameter', 'Tempo', ["A tap a beat", "A tap an eighth (two to the beat)"]),
    266: select('rhythm_parameter', 'Tempo', ["Off", "Port 1 (the chords')", "Port 2 (the harp's)", "Both ports"]),
    # when it plays and takes a new chord, from the buttons or from chords sent in over MIDI (firmware 45)
    189: {"section": "rhythm_parameter", "group": "Chord changes"},
    277: select('rhythm_parameter', 'Chord changes', ["Plays on", "Only while a chord is held",
                                                       "While held, and the bar starts on the press"]),
    278: select('rhythm_parameter', 'Chord changes', ["On its next note", "On the next beat", "On the next bar"]),
    282: select('rhythm_parameter', 'Chord changes', ["Off: notes in do as MIDI in plays says",
                                                       "On: notes in on the chord channel choose the chords"]),
    # the step pattern style 0 plays: its length, its notes' length, and the grid of steps
    188: {"section": "rhythm_parameter", "group": "Pattern"},
    191: {"section": "rhythm_parameter", "group": "Pattern"},
    **{a: {"section": "rhythm_parameter", "group": "Pattern"} for a in range(220, 236)},
    # the looper, which keeps rhythm mode's beat and bars: in time (firmware 46), its phrase in bars (firmware 48)
    283: select('rhythm_parameter', 'Looper', ["Off: as played", "Quarter notes", "Eighths", "Sixteenths", "Eighth triplets"]),
    284: select('rhythm_parameter', 'Looper', ["None: records at once", "One bar", "Two bars"]),
    285: select('rhythm_parameter', 'Looper', ["Off", "The count-in", "The count-in and the recording",
                                                "The count-in, the recording and the playing"]),
    286: control('rhythm_parameter', 'Looper', 'slider'),
    288: select('rhythm_parameter', 'Looper', ["Off: as long as it is played", "One bar"]
                + [f"{n} bars" for n in range(2, 17)]),
    # firmware 51-58: hammer-on, the phone follower, rhythm sections, fingered glide, tap and hold,
    # revert and panic, the held chord pressed again, alternate hover
    302: control('harp_parameter', 'Pluck', 'switch'),
    303: {"section": "global_parameter", "group": "Phone", "ui_type": "select", "none_option": "none", "targets": "sweep"},
    304: control('global_parameter', 'Phone', 'slider'),
    305: select('global_parameter', 'Phone', ["The whole sound", "The bass, under 150 Hz: the kick",
                                              "The treble, over 6 kHz: the hats"]),
    306: control('global_parameter', 'Phone', 'slider'),
    307: {"section": "global_parameter", "group": "Phone", "ui_type": "select", "none_option": "none", "targets": "sweep"},
    308: control('global_parameter', 'Phone', 'slider'),
    309: select('global_parameter', 'Phone', ["The whole sound", "The bass, under 150 Hz: the kick",
                                              "The treble, over 6 kHz: the hats"]),
    310: control('global_parameter', 'Phone', 'slider'),
    311: control('global_parameter', 'Phone', 'switch'),
    312: control('global_parameter', 'Phone', 'switch'),
    313: control('global_parameter', 'Phone', 'slider'),
    314: select('rhythm_parameter', 'Sections',
                ["None: fills only fill", "Alberti bass", "Waltz", "Boom-chick", "Walking bass",
                 "Boogie", "Travis picking", "Strummed guitar", "Bossa nova", "Arpeggio up",
                 "Arpeggio up and down", "Ballad", "Reggae", "6/8 arpeggio", "Habanera"]),
    316: control('rhythm_parameter', 'Sections', 'switch'),
    317: control('rhythm_parameter', 'Sections', 'switch'),
    318: control('rhythm_parameter', 'Sections', 'switch'),
    319: control('rhythm_parameter', 'Sections', 'switch'),
    320: control('chord_parameter', 'General', 'switch'),
    321: control('global_parameter', 'Double tap', 'switch'),
    322: control('global_parameter', 'Double tap', 'switch'),
    324: select('chord_parameter', 'Voicing', ["Strikes it again, as always", "Climbs the inversions, then starts over",
                                               "Climbs the inversions and comes back down", "An octave up, and back"]),
    # firmware 87: brothers again, the same harp note re-voicing the block
    394: select('chord_parameter', 'Slash chords and cantus', ["Leaves the block as it is", "Climbs the drops, then starts over",
                                                               "Climbs the drops and comes back down", "Close and drop 2 in turn"]),
    325: {"section": "global_parameter", "group": "Hover", "ui_type": "select", "none_option": "none", "targets": "sweep"},
    # firmware 111: the bent board's touch areas, each a setting a knob could sweep (as hover's) and its value
    **{a: {"section": "global_parameter", "group": "Bent board", "ui_type": "select", "none_option": "none", "targets": "sweep"}
       for a in range(472, 485, 2)},
    **{a: control('global_parameter', 'Bent board', 'slider') for a in range(473, 486, 2)},
    # bent board options (firmware 121): its switches, a checkbox each, as the custom scale's degrees are
    486: {"section": "global_parameter", "group": "Bent board", "ui_type": "degrees",
          "flag_labels": ["Ribbon by pressure", "Catch with the thumb", "The harp strikes", "Second knob", "Rolls",
                          "Pull the plug", "Palm hold", "Chain order"]},
    # the joystick harp (harp plate 11, firmware 120): the stick's mode and orientation, its bend and
    # vibrato, and the settings its four directions sweep and its three buttons hold. Joystick mode is
    # switches from firmware 132, a checkbox each as bent board options' are: the first the mode (off,
    # each direction pushes a setting of its own), then the modifier's latch and freeze, the chord walk's
    # colours, lean, latched step and walking bass, and the arcade wheel as the stick
    396: {"section": "harp_parameter", "group": "Joystick", "ui_type": "degrees",
          "flag_labels": ["Bend and vibrato", "Modifier latches A, B, click", "Modifier + click freezes",
                          "Colours left and right", "Lean: sus4 up, sus2 down", "Colours a step a flick",
                          "Walking bass up and down", "Arcade wheel as the stick"]},
    397: select('harp_parameter', 'Joystick', ["As drawn", "Axes swapped", "Left and right turned round",
                                               "Axes swapped, left and right turned round", "Up and down turned round",
                                               "Axes swapped, up and down turned round", "Both turned round",
                                               "Axes swapped, both turned round"]),
    398: control('harp_parameter', 'Joystick', 'discrete_slider'),
    399: select('harp_parameter', 'Joystick', ["The harp and the chords", "The harp", "The chords"]),
    400: {"section": "harp_parameter", "group": "Joystick", "ui_type": "slider", "step": 0.01},
    401: {"section": "harp_parameter", "group": "Joystick", "ui_type": "slider", "step": 0.01},
    # up, down, left and right sweep as a knob does; A, B and the click hold a value as the double tap does
    **{a: {"section": "harp_parameter", "group": "Joystick", "ui_type": "select", "none_option": "none",
           "targets": "sweep"} for a in (402, 404, 406, 408)},
    **{a: {"section": "harp_parameter", "group": "Joystick", "ui_type": "select", "none_option": "none",
           "targets": "tap"} for a in (410, 412, 414)},
    **{a: control('harp_parameter', 'Joystick', 'slider') for a in (403, 405, 407, 409, 411, 413, 415)},
    326: control('global_parameter', 'Hover', 'slider'),
    # firmware 59: the DJ box on the song, and the harp that plays it
    327: control('global_parameter', 'Phone', 'slider'),
    328: control('global_parameter', 'Phone', 'slider'),
    329: control('global_parameter', 'Phone', 'slider'),
    330: select('global_parameter', 'Phone', ["An eighth", "A dotted eighth", "A quarter", "A sixteenth", "An eighth triplet"]),
    331: control('global_parameter', 'Phone', 'slider'),
    333: select('global_parameter', 'Phone', ["Off", "On every beat", "Down and up, in eighths"]),
    # firmware 60: the drums
    334: control('rhythm_parameter', 'Drums', 'switch'),
    335: select('rhythm_parameter', 'Drums', ["The rhythm style's own"] + GROOVES),
    336: select('rhythm_parameter', 'Drums', ["As style A has it"] + GROOVES),
    337: select('rhythm_parameter', 'Drums', ["The groove's own"] + KITS),
    338: control('rhythm_parameter', 'Drums', 'slider'),
    339: control('rhythm_parameter', 'Drums', 'slider'),
    340: select('rhythm_parameter', 'Drums', ["Off", "Channel 10 on port 1", "Channel 10 on port 2"]),
    341: control('rhythm_parameter', 'Drums', 'switch'),
    342: control('rhythm_parameter', 'Drums', 'switch'),
    # firmware 69: hammer-on time, tabla laya, the drums' and the drone's reverb, speed ramp
    376: control('harp_parameter', 'Pluck', 'slider'),
    377: select('rhythm_parameter', 'Drums', ["As written: a bol a step", "A bol a beat (the tempo counts matras)",
                                              "Two bols a beat (dugun)", "Four bols a beat (chaugun)"]),
    378: control('rhythm_parameter', 'Drums', 'slider'),
    379: control('global_parameter', 'Drone', 'slider'),
    380: control('global_parameter', 'Effects', 'slider'),
}
# every waveform dropdown gets the same labels
WAVEFORM_ADDRESSES = [42, 59, 62, 93, 100, 122, 125, 128, 152, 156, 160]
for address in WAVEFORM_ADDRESSES:
    UI_OVERRIDES.setdefault(address, {})["options"] = options(WAVEFORMS)

# The harp plates this page offers: those released. The firmware's tooltips describe every plate it
# reads, so the others are taken out of them, and the sync stops before writing if any is still named.
RELEASED_PLATES = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14}
# A local branch can show plates not released yet; the live page shows none.
SHOWN_HERE = set()
SHOWN_PLATES = RELEASED_PLATES | SHOWN_HERE
# Settings only an unreleased plate uses stay off the page until the plate is shown: the joystick harp's (11).
PLATE_ONLY_SETTINGS = {11: set(range(396, 416))}
HELD_BACK = set().union(*(a for plate, a in PLATE_ONLY_SETTINGS.items() if plate not in SHOWN_PLATES))
PLATE_SETTING = 243


def released_plates_only(address, tooltip):
    """harp plate's tooltip gives each plate a sentence starting with its number ("13 is the drum pads:
    ..."), and a setting for some plates lists them as "harp plate 2, the piano plate, and N, the ...
    (...)": the sentences and list entries of plates not released are left out"""
    if address == PLATE_SETTING:
        parts = re.split(r'(?<=\.) (?=\d+ is )', tooltip)
        tooltip = ' '.join(p for p in parts if not re.match(r'\d+ is ', p) or int(p.split()[0]) in SHOWN_PLATES)
    sentences = re.split(r'(?<=\.) ', tooltip)
    tooltip = ' '.join(t for t in sentences
                       if all(int(n) in SHOWN_PLATES for n in re.findall(r'\(harp plate (\d+)\)', t)))
    if 'harp plate' in tooltip:
        tooltip = re.sub(r', and (\d+), the [^,.(]*(?:\([^)]*\))?',
                         lambda m: m.group(0) if int(m.group(1)) in SHOWN_PLATES else '', tooltip)
    return tooltip


def plates_named(param):
    """the plate numbers a setting names: its options for harp plate, and plate numbers in its tooltip"""
    tooltip = param.get('tooltip', '')
    named = re.findall(r'\bplates? (\d+)\b', tooltip) + re.findall(r', and (\d+), the\b', tooltip)
    if param['sysex_adress'] == PLATE_SETTING:
        named += re.findall(r'(?:^|\. )(\d+) is ', tooltip) + [o['value'] for o in param.get('options', [])]
    return {int(n) for n in named}

# the rhythm section and the hidden values live in sections of their own here
RHYTHM_ADDRESSES = set(range(187, 192)) | set(range(220, 236)) | set(range(274, 283))


def guess_ui_type(param):
    if param['data_type'] in ('degrees', 'steps'):
        return param['data_type']
    if param['data_type'] == 'int' and param['min_value'] == 0 and param['max_value'] == 1:
        return 'switch'
    if param['data_type'] == 'int' and param['max_value'] - param['min_value'] <= 12:
        return 'discrete_slider'
    return 'slider'


def main(firmware_file):
    with open(firmware_file) as f:
        firmware = json.load(f)
    with open(PAGE_FILE) as f:
        page = json.load(f)

    current = {}  # address -> (section, entry) as this page has it
    for section, params in page.items():
        for param in params:
            current[param['sysex_adress']] = (section, param)

    merged = {section: [] for section in page}
    seen = set()
    added = []
    for fw_section, params in firmware.items():
        for fw_param in params:
            address = fw_param['sysex_adress']
            if address in HELD_BACK:
                continue
            seen.add(address)
            if address in current:
                section, entry = current[address]
                entry = dict(entry)
            else:
                added.append(address)
                if fw_param['group'] == 'hidden':
                    section = 'hidden'
                elif address in RHYTHM_ADDRESSES:
                    section = 'rhythm_parameter'
                else:
                    section = fw_section
                entry = {'sysex_adress': address, 'group': fw_param['group'], 'ui_type': guess_ui_type(fw_param)}
            for field in FIRMWARE_FIELDS:
                if field in fw_param:
                    entry[field] = fw_param[field]
            if 'controls' not in fw_param:
                entry.pop('controls', None)
            if 'tooltip' in entry:
                entry['tooltip'] = released_plates_only(address, entry['tooltip'])
            # the firmware counts versions in whole numbers, this page in hundredths
            entry['introduction_version'] = round(fw_param.get('introduction_version', 2) / 100.0, 2)
            override = dict(UI_OVERRIDES.get(address, {}))
            section = override.pop('section', section)
            entry.update(override)
            if address == PLATE_SETTING and 'options' in entry:
                entry['options'] = [o for o in entry['options'] if int(o['value']) in SHOWN_PLATES]
            if entry.get("ui_type") == "degrees":
                entry.pop("options", None)   # a setting of switches has no list of choices (486 had two before 121)
            if entry['data_type'] == 'int' and entry['ui_type'] != 'select':
                entry['step'] = 1
            if entry['ui_type'] == 'select' and 'options' in entry:
                entry.setdefault('step', 1)
            merged.setdefault(section, []).append(entry)

    dropped = sorted(address for address in current if address not in seen)
    for section in merged:
        merged[section].sort(key=lambda p: p['sysex_adress'])
    leaks = [f"{p['sysex_adress']} {p['name']}: plates {sorted(plates_named(p) - SHOWN_PLATES)}"
             for params in merged.values() for p in params if plates_named(p) - SHOWN_PLATES]
    if leaks:
        sys.exit("plates not released named, nothing written:\n  " + "\n  ".join(leaks))
    with open(PAGE_FILE, 'w') as f:
        json.dump(merged, f, indent=2)
        f.write('\n')
    print(f"added {len(added)}: {added}")
    print(f"dropped {len(dropped)}: {dropped}")


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
