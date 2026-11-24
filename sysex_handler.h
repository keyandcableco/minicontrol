#ifndef SYSEX_HANDLER_H
#define SYSEX_HANDLER_H

void apply_audio_parameter(int adress, int value) {
    switch(adress) {

        case 2:
            string_gain.amplitude(value/100.0,100);  harp_attack_velocity=value/100.0*127; harp_drum_gain=harp_drum_taper(value/100.0);
            break;
        case 3:
            chords_gain.amplitude(value/100.0,100); chord_attack_velocity=value/100.0*127;
            break;
        case 4:
            chord_pot.set_alternate_default(value);chord_pot.force_update();
            break;
        case 5:
            harp_pot.set_alternate_default(value);harp_pot.force_update();
            break;
        case 6:
            mod_pot.set_alternate_default(value);mod_pot.force_update();
            break;
        case 7:
            current_sysex_parameters[7]=version_ID;
            break;
        case 8:
            midi_in_set(value);
            break;
        case 10:
            chord_pot.set_alternate(control_can_sweep(value) ? value : 0);
            break;
        case 11:
            chord_pot.set_alternate_range(value);
            break;
        case 12:
            harp_pot.set_alternate(control_can_sweep(value) ? value : 0);
            break;
        case 13:
            harp_pot.set_alternate_range(value);
            break;
        case 14:
            mod_pot.set_main(control_can_sweep(value) ? value : 0);
            break;
        case 15:
            mod_pot.set_main_range(value);
            break;
        case 16:
            mod_pot.set_alternate(control_can_sweep(value) ? value : 0);
            break;
        case 17:
            mod_pot.set_alternate_range(value);
            break;
        case 20:
            bank_led_hue=value; set_led_color(bank_led_hue, bank_led_saturation(), 1-led_attenuation);
            break;
        case 21:
            retrigger_chord=value;
            break;
        case 22:
            change_held_strings=value;
            break;
        case 23:
            note_slash_level=value;
            break;
        case 24:
            main_reverb.size(value/100.0);
            break;
        case 25:
            main_reverb.hidamp(value/100.0);
            break;
        case 26:
            main_reverb.lodamp(value/100.0);
            break;
        case 27:
            main_reverb.lowpass(value/100.0);
            break;
        case 28:
            main_reverb.diffusion(value/100.0);
            break;
        case 29:
            pan=value/100.0;apply_harp_bus();apply_chord_bus();apply_string_spreads();
            break;
        case 30:
            transpose_semitones=value;transpose_steps=(transpose_semitones*EDO+6)/12;midi_base_note_transposed=midi_base_note+transpose_semitones; purity_follow_chord();
            break;
        case 31:
            flat_button_modifier=value;
            break;
        case 32:
            led_attenuation=value/100.0; set_led_color(bank_led_hue, bank_led_saturation(), 1-led_attenuation);
            break;
        case 33:
            barry_harris_mode=value;
            break;
        case 34:
            chord_frame_shift=value;
            break;
        case 35:
            key_signature_selection=constrain(value,0,20); purity_follow_chord();
            break;
        case 36:
            scalar_harp_selection=value; for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 37:
            chord_inversion=value; refresh_chord_voicing();
            break;
        case 38:
            chord_spacing=value; refresh_chord_voicing();
            break;
        case 39:
            alt_chord_layout=value;
            break;
        case 40:
            for (int i=0;i<12;i++){
                harp_shuffling_selection=constrain(value,0,6); current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active);
            }
            break;
        case 41:
            string_level=value/100.0; for (int s=0;s<12;s++) apply_string_firmness(s);
            break;
        case 42:
            for (int i=0;i<12;i++){
                string_waveform_array[i]->begin(waveform_array[constrain(value,0,11)]);
            }
            break;
        case 43:
            for (int i=0;i<12;i++){
                string_enveloppe_array[i]->attack(value);
            }
            break;
        case 44:
            for (int i=0;i<12;i++){
                string_enveloppe_array[i]->hold(value);
            }
            break;
        case 45:
            for (int i=0;i<12;i++){
                string_enveloppe_array[i]->decay(value);
            }
            break;
        case 46:
            for (int i=0;i<12;i++){
                    string_enveloppe_array[i]->sustain(value/100.0);
            }
            break;
        case 47:
            for (int i=0;i<12;i++){
                string_enveloppe_array[i]->release(value); string_release=value;
            }
            break;
        case 48:
            for (int i=0;i<12;i++){
                string_enveloppe_array[i]->releaseNoteOn(value);
            }
            break;
        case 49:
            string_filter_base_freq=value; refresh_string_filters();
            break;
        case 50:
            string_filter_keytrack=value/100.0; refresh_string_filters();
            break;
        case 51:
            for (int i=0;i<12;i++){
                string_filter_array[i]->resonance(value/100.0);
            }
            break;
        case 52:
            for (int i=0;i<12;i++){
                string_enveloppe_filter_array[i]->attack(value);
            }
            break;
        case 53:
            for (int i=0;i<12;i++){
                string_enveloppe_filter_array[i]->hold(value);
            }
            break;
        case 54:
            for (int i=0;i<12;i++){
                string_enveloppe_filter_array[i]->decay(value);
            }
            break;
        case 55:
            for (int i=0;i<12;i++){
                string_enveloppe_filter_array[i]->sustain(value/100.0);
            }
            break;
        case 56:
            for (int i=0;i<12;i++){
                string_enveloppe_filter_array[i]->release(value);
            }
            break;
        case 57:
            for (int i=0;i<12;i++){
                string_enveloppe_filter_array[i]->releaseNoteOn(value);
            }
            break;
        case 58:
            for (int i=0;i<12;i++){
                string_filter_array[i]->octaveControl(value/100.0);
            }
            break;
        case 59:
            string_tremolo_lfo.begin(waveform_array[constrain(value,0,11)]);
            break;
        case 60:
            lfo_rate(RAMP_HARP_TREMOLO,value/100.0);
            break;
        case 61:
            string_tremolo_lfo.amplitude(0.01+value/100.0);string_tremolo_lfo.offset(1-value/100.0);
            break;
        case 62:
            string_vibrato_lfo.begin(waveform_array[constrain(value,0,11)]);
            break;
        case 63:
            lfo_rate(RAMP_HARP_VIBRATO,value/100.0);
            break;
        case 64:
            string_vibrato_lfo.amplitude(0.01+value/100.0);
            break;
        case 65:
            envelope_string_vibrato_lfo.attack(value);
            break;
        case 66:
            envelope_string_vibrato_lfo.hold(value);
            break;
        case 67:
            envelope_string_vibrato_lfo.decay(value);
            break;
        case 68:
            envelope_string_vibrato_lfo.sustain(value/100.0);
            break;
        case 69:
            envelope_string_vibrato_lfo.release(value);
            break;
        case 70:
            envelope_string_vibrato_lfo.releaseNoteOn(value);
            break;
        case 71:
            string_vibrato_dc.amplitude(value/100.0-1);
            break;
        case 72:
            envelope_string_vibrato_dc.attack(value);
            break;
        case 73:
            envelope_string_vibrato_dc.hold(value);
            break;
        case 74:
            envelope_string_vibrato_dc.decay(value);
            break;
        case 75:
            envelope_string_vibrato_dc.releaseNoteOn(value);
            break;
        case 76:
            for (int i=0;i<12;i++){
                string_waveform_array[i]->frequencyModulation(value/100.0); string_pluck_array[i]->frequencyModulation(value/100.0); harp_vibrato_tap.octaves(value/100.0);
            }
            break;
        case 77:
            delay_strings.delay(0,value);delay_strings_r.delay(0,value);
            break;
        case 78:
            filter_delay_strings.frequency(value);filter_delay_strings_r.frequency(value);
            break;
        case 79:
            filter_delay_strings.resonance(value/100.0);filter_delay_strings_r.resonance(value/100.0);
            break;
        case 80:
            string_delay_mix.gain(1,value/100.0);string_delay_mix_r.gain(1,value/100.0);
            break;
        case 81:
            string_delay_mix.gain(2,value/100.0);string_delay_mix_r.gain(2,value/100.0);
            break;
        case 82:
            string_delay_mix.gain(3,value/100.0);string_delay_mix_r.gain(3,value/100.0);
            break;
        case 83:
            strings_effect_mix.gain(0,value/100.0);strings_effect_mix_r.gain(0,value/100.0);
            break;
        case 84:
            strings_effect_mix.gain(1,value/100.0);strings_effect_mix_r.gain(1,value/100.0);
            break;
        case 85:
            reverb_mixer.gain(0,value/100.0/2);reverb_mixer.gain(2,value/100.0/2);string_dry=1-reverb_dry_proportion*value/100.0;apply_harp_bus();
            break;
        case 86:
            string_waveshaper_mix.gain(0,1-value/100.0);string_waveshaper_mix_r.gain(0,1-value/100.0);string_waveshaper_mix.gain(1,value/100.0);string_waveshaper_mix_r.gain(1,value/100.0);
            break;
        case 87:
            ws_sin_param=value;calculate_ws_array(); string_waveshape.shape(wave_shape,257); string_waveshape_r.shape(wave_shape,257);
            break;
        case 88:
            string_filter.frequency(value);string_filter_r.frequency(value);
            break;
        case 89:
            string_filter.resonance(value/100.0);string_filter_r.resonance(value/100.0);
            break;
        case 90:
            string_filter_mixer.gain(0,value/100.0);string_filter_mixer_r.gain(0,value/100.0);
            break;
        case 91:
            string_filter_mixer.gain(1,value/100.0);string_filter_mixer_r.gain(1,value/100.0);
            break;
        case 92:
            string_filter_mixer.gain(2,value/100.0);string_filter_mixer_r.gain(2,value/100.0);
            break;
        case 93:
            string_filter_lfo.begin(waveform_array[constrain(value,0,11)]);
            break;
        case 94:
            string_filter_lfo.frequency(value/100.0);
            break;
        case 95:
            string_filter_lfo.amplitude(value/100.0);
            break;
        case 96:
            string_filter.octaveControl(value/100.0);string_filter_r.octaveControl(value/100.0);
            break;
        case 97:
            string_amplifier.gain(value/100.0);string_amplifier_r.gain(value/100.0);
            break;
        case 98:
            chromatic_harp_mode=value; for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 99:
            for (int i=0;i<12;i++){
                harp_octave_change=value; current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active);
            }
            break;
        case 100:
            for (int i=0;i<12;i++){
                string_transient_waveform_array[i]->begin(waveform_array[constrain(value,0,11)]);
            }
            break;
        case 101:
            transient_level=value/100.0; for (int s=0;s<12;s++) apply_string_firmness(s);
            break;
        case 102:
            for (int i=0;i<12;i++){
                string_transient_envelope_array[i]->attack(value);
            }
            break;
        case 103:
            for (int i=0;i<12;i++){
                string_transient_envelope_array[i]->hold(value);
            }
            break;
        case 104:
            for (int i=0;i<12;i++){
                string_transient_envelope_array[i]->decay(value);string_transient_envelope_array[i]->release(value);
            }
            break;
        case 105:
            transient_note_level=value;
            break;
        case 106:
            chord_channel=max(value,1);
            break;
        case 107:
            harp_channel=max(value,1);
            break;
        case 108:
            harp_port=1-value; mpe_configure();
            break;
        case 109:
            { int tenths = (value == 0) ? 4400 : constrain(value, 4320, 4460); float tuned_c_frequency = 130.81 * (tenths / 4400.0); if (tuned_c_frequency != c_frequency) { c_frequency = tuned_c_frequency; retune_active_voices(); } };
            break;
        case 110:
            mpe_set_mode(value);
            break;
        case 111:
            voice_leading=value; refresh_chord_voicing();
            break;
        case 112:
            voice_leading_range=value; refresh_chord_voicing();
            break;
        case 113:
            slash_voice=value; refresh_chord_voicing();
            break;
        case 114:
            slash_revoice=value; refresh_chord_voicing();
            break;
        case 115:
            cantus_voice=value; if (!cantus_voice) cantus_pc=-1; refresh_chord_voicing();
            break;
        case 116:
            harp_rank=value; for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 117:
            if (knob_layer != (bool)value) { chord_pot.pickup_on_next_switch(); harp_pot.pickup_on_next_switch(); mod_pot.pickup_on_next_switch(); } knob_layer=value; set_led_color(bank_led_hue, bank_led_saturation(), 1-led_attenuation);
            break;
        case 118:
            formant_vowel=value; update_formants();
            break;
        case 119:
            formant_amount=value; update_formants();
            break;
        case 120:
            chord_shuffling_selection=constrain(value,0,5); refresh_chord_voicing();
            break;
        case 121:
            for (int i=0;i<4;i++){
                chord_osc_1_array[i]->amplitude(value/100.0);
            }
            break;
        case 122:
            for (int i=0;i<4;i++){
                chord_osc_1_array[i]->begin(waveform_array[constrain(value,0,11)]);
            }
            break;
        case 123:
            osc_1_freq_multiplier=value/100.0;
            break;
        case 124:
            for (int i=0;i<4;i++){
                chord_osc_2_array[i]->amplitude(value/100.0);
            }
            break;
        case 125:
            for (int i=0;i<4;i++){
                chord_osc_2_array[i]->begin(waveform_array[constrain(value,0,11)]);
            }
            break;
        case 126:
            osc_2_freq_multiplier=value/100.0;
            break;
        case 127:
            for (int i=0;i<4;i++){
                chord_osc_3_array[i]->amplitude(value/100.0);
            }
            break;
        case 128:
            for (int i=0;i<4;i++){
                chord_osc_3_array[i]->begin(waveform_array[constrain(value,0,11)]);
            }
            break;
        case 129:
            osc_3_freq_multiplier=value/100.0;
            break;
        case 130:
            chord_noise_level=value/100.0; for (int v=0;v<4;v++) apply_chord_voice_level(v);
            break;
        case 131:
            chord_voice_mixer.gain(0,value/100.0);
            break;
        case 132:
            chord_voice_mixer.gain(1,value/100.0);
            break;
        case 133:
            chord_voice_mixer.gain(2,value/100.0);
            break;
        case 134:
            chord_voice_mixer.gain(3,value/100.0);
            break;
        case 135:
            inter_string_delay=value*1000;
            break;
        case 136:
            random_delay=value*1000;
            break;
        case 137:
            for (int i=0;i<4;i++){
                chord_envelope_array[i]->attack(value);
            }
            break;
        case 138:
            for (int i=0;i<4;i++){
                chord_envelope_array[i]->hold(value);
            }
            break;
        case 139:
            for (int i=0;i<4;i++){
                chord_envelope_array[i]->decay(value);
            }
            break;
        case 140:
            for (int i=0;i<4;i++){
                    chord_envelope_array[i]->sustain(value/100.0);
            }
            break;
        case 141:
            for (int i=0;i<4;i++){
                chord_envelope_array[i]->release(value);
            }
            break;
        case 142:
            for (int i=0;i<4;i++){
                chord_envelope_array[i]->releaseNoteOn(value); chord_retrigger_release=value;
            }
            break;
        case 143:
            chord_filter_base_freq=value; refresh_chord_filter();
            break;
        case 144:
            chord_filter_keytrack=value/100.0; refresh_chord_filter();
            break;
        case 145:
            for (int i=0;i<4;i++){
                chord_voice_filter_array[i]->resonance(value/100.0);
            }
            break;
        case 146:
            for (int i=0;i<4;i++){
                chord_envelope_filter_array[i]->attack(value);
            }
            break;
        case 147:
            for (int i=0;i<4;i++){
                chord_envelope_filter_array[i]->hold(value);
            }
            break;
        case 148:
            for (int i=0;i<4;i++){
                chord_envelope_filter_array[i]->decay(value);
            }
            break;
        case 149:
            for (int i=0;i<4;i++){
                chord_envelope_filter_array[i]->sustain(value/100.0);
            }
            break;
        case 150:
            for (int i=0;i<4;i++){
                chord_envelope_filter_array[i]->release(value);
            }
            break;
        case 151:
            for (int i=0;i<4;i++){
                chord_envelope_filter_array[i]->releaseNoteOn(value);
            }
            break;
        case 152:
            chords_filter_LFO.begin(waveform_array[constrain(value,0,11)]);
            break;
        case 153:
            chords_filter_LFO.frequency(value/100.0);
            break;
        case 154:
            chords_filter_LFO.amplitude(0.01+value/100.0);chords_filter_LFO.offset(1-value/100.0);
            break;
        case 155:
            for (int i=0;i<4;i++){
                chord_voice_filter_array[i]->octaveControl(value/100.0);
            }
            break;
        case 156:
            for (int i=0;i<4;i++){
                chords_tremolo_lfo.begin(waveform_array[constrain(value,0,11)]);
            }
            break;
        case 157:
            chord_tremolo_base_freq=value/100.0; chord_lfo_rates();
            break;
        case 158:
            chord_tremolo_keytrack=value/100.0; chord_lfo_rates();
            break;
        case 159:
            for (int i=0;i<4;i++){
                chords_tremolo_lfo.amplitude(0.01+value/100.0);chords_tremolo_lfo.offset(1-value/100.0);
            }
            break;
        case 160:
            for (int i=0;i<4;i++){
                chords_vibrato_lfo.begin(waveform_array[constrain(value,0,11)]);
            }
            break;
        case 161:
            chord_vibrato_base_freq=value/100.0; chord_lfo_rates();
            break;
        case 162:
            chord_vibrato_keytrack=value/100.0; chord_lfo_rates();
            break;
        case 163:
            chords_vibrato_lfo.amplitude(0.01+value/100.0);
            break;
        case 164:
            for (int i=0;i<4;i++){
                chord_vibrato_envelope_array[i]->attack(value);
            }
            break;
        case 165:
            for (int i=0;i<4;i++){
                chord_vibrato_envelope_array[i]->hold(value);
            }
            break;
        case 166:
            for (int i=0;i<4;i++){
                chord_vibrato_envelope_array[i]->decay(value);
            }
            break;
        case 167:
            for (int i=0;i<4;i++){
                chord_vibrato_envelope_array[i]->sustain(value/100.0);
            }
            break;
        case 168:
            for (int i=0;i<4;i++){
                chord_vibrato_envelope_array[i]->release(value);
            }
            break;
        case 169:
            for (int i=0;i<4;i++){
                chord_vibrato_envelope_array[i]->releaseNoteOn(value);
            }
            break;
        case 170:
            chords_vibrato_dc.amplitude(value/100.0-1);
            break;
        case 171:
            for (int i=0;i<4;i++){
                chord_vibrato_dc_envelope_array[i]->attack(value);
            }
            break;
        case 172:
            for (int i=0;i<4;i++){
                chord_vibrato_dc_envelope_array[i]->hold(value);
            }
            break;
        case 173:
            for (int i=0;i<4;i++){
                chord_vibrato_dc_envelope_array[i]->decay(value);
            }
            break;
        case 174:
            for (int i=0;i<4;i++){
                chord_vibrato_dc_envelope_array[i]->releaseNoteOn(value);
            }
            break;
        case 175:
            for (int i=0;i<4;i++){
                chord_vibrato_mixer_array[i]->gain(0,value/100.0/4.0);chord_vibrato_mixer_array[i]->gain(1,value/100.0/4.0);
            }
            break;
        case 176:
            delay_chords.delay(0,value);
            break;
        case 177:
            filter_delay_chords.frequency(value);
            break;
        case 178:
            filter_delay_chords.resonance(value/100.0);
            break;
        case 179:
            chord_delay_mix.gain(1,value/100.0);
            break;
        case 180:
            chord_delay_mix.gain(2,value/100.0);
            break;
        case 181:
            chord_delay_mix.gain(3,value/100.0);
            break;
        case 182:
            chords_effect_mix.gain(0,value/100.0);
            break;
        case 183:
            chords_effect_mix.gain(1,value/100.0);
            break;
        case 184:
            reverb_mixer.gain(1,value/100.0);chord_dry=1.0-reverb_dry_proportion*value/100.0;apply_chord_bus();
            break;
        case 185:
            chord_waveshaper_mix.gain(0,1-value/100.0);chord_waveshaper_mix.gain(1,value/100.0);
            break;
        case 186:
            ws_sin_param=value;calculate_ws_array(); chord_waveshape.shape(wave_shape,257);
            break;
        case 187:
            rythm_bpm=constrain(value,30,300);
            break;
        case 188:
            rythm_loop_length=constrain(value,1,16);
            break;
        case 189:
            rythm_limit_change_to_every=constrain(value,1,8);
            break;
        case 190:
            shuffle=value/100.0;
            break;
        case 191:
            note_pushed_duration=value;
            break;
        case 192:
            chords_main_filter.frequency(value);
            break;
        case 193:
            chords_main_filter.resonance(value/100.0);
            break;
        case 194:
            chords_main_filter_mixer.gain(0,value/100.0);
            break;
        case 195:
            chords_main_filter_mixer.gain(1,value/100.0);
            break;
        case 196:
            chords_main_filter_mixer.gain(2,value/100.0);
            break;
        case 197:
            chords_amplifier.gain(value/100.0);
            break;
        case 198:
            chord_octave_change=value; refresh_chord_voicing();
            break;
        case 199:
            glide_length=value;
            break;
        case 213:
            palm_mute_pads=value ? max(value,2) : 0;
            break;
        case 214:
            palm_mute_release=max(value,1);
            break;
        case 215:
            harp_note_off_on_lift=value;
            break;
        case 216:
            harp_pluck_on_lift=value;
            break;
        case 217:
            string_blend=value/100.0;apply_string_blend();
            break;
        case 218:
            for (int s=0;s<12;s++) string_pluck_array[s]->decay(value/100.0 > 0 ? value/100.0 : 3.0);
            break;
        case 219:
            for (int s=0;s<12;s++) string_pluck_array[s]->damping(value/100.0);
            break;
        case 220:
            rythm_pattern[0]=value;
            break;
        case 221:
            rythm_pattern[1]=value;
            break;
        case 222:
            rythm_pattern[2]=value;
            break;
        case 223:
            rythm_pattern[3]=value;
            break;
        case 224:
            rythm_pattern[4]=value;
            break;
        case 225:
            rythm_pattern[5]=value;
            break;
        case 226:
            rythm_pattern[6]=value;
            break;
        case 227:
            rythm_pattern[7]=value;
            break;
        case 228:
            rythm_pattern[8]=value;
            break;
        case 229:
            rythm_pattern[9]=value;
            break;
        case 230:
            rythm_pattern[10]=value;
            break;
        case 231:
            rythm_pattern[11]=value;
            break;
        case 232:
            rythm_pattern[12]=value;
            break;
        case 233:
            rythm_pattern[13]=value;
            break;
        case 234:
            rythm_pattern[14]=value;
            break;
        case 235:
            rythm_pattern[15]=value;
            break;
        case 236:
            custom_scale_mask=value; rebuild_custom_scale(); for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 237:
            apply_temperament(value);
            break;
        case 238:
            knob_midi=value; knob_midi_resend=true;
            break;
        case 239:
            formant_size=value; update_formants();
            break;
        case 240:
            formant_resonance=value; update_formants();
            break;
        case 241:
            harp_touch_threshold=value; apply_harp_thresholds();
            break;
        case 242:
            harp_release_threshold=value; apply_harp_thresholds();
            break;
        case 243:
            choose_harp_plate(value);
            break;
        case 244:
            usb_audio_request(value);
            break;
        case 245:
            harp_ribbon=value; apply_harp_thresholds();
            break;
        case 246:
            ribbon_span=value;
            break;
        case 247:
            ribbon_snap=value;
            break;
        case 248:
            ribbon_glide_ms=value;
            break;
        case 249:
            hover_set_target(constrain(value,0,parameter_size-1));
            break;
        case 250:
            hover_value=value; hover_reapply=true;
            break;
        case 251:
            hover_reach=value ? constrain(value,3,10) : 7;
            break;
        case 252:
            touch_velocity=value;
            break;
        case 253:
            touch_pressure=value;
            break;
        case 256:
            looper_action(value);
            break;
        case 257:
            string_spread=value; apply_string_spreads(); apply_harp_bus();
            break;
        case 258:
            string_spread_pattern=value; apply_string_spreads();
            break;
        case 259:
            set_chord_ensemble(value);
            break;
        case 260:
            vocoder_amount=value; vocoder_set();
            break;
        case 261:
            vocoder_carrier=value; vocoder_set();
            break;
        case 262:
            vocoder_consonants=value; vocoder_set();
            break;
        case 263:
            strum_velocity=value;
            break;
        case 264:
            set_harp_source(value);
            break;
        case 265:
            set_chord_source(value);
            break;
        case 266:
            midi_clock_out=value; acc_clock_out_changed();
            break;
        case 267:
            generator_steps=value; rebuild_generator_scale(); for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 268:
            generator_size=value; rebuild_generator_scale(); for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 269:
            generator_mode=value; rebuild_generator_scale(); for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 270:
            set_chord_note_source(0,value);
            break;
        case 271:
            set_chord_note_source(1,value);
            break;
        case 272:
            set_chord_note_source(2,value);
            break;
        case 273:
            set_chord_note_source(3,value);
            break;
        case 274:
            acc_style=value; acc_settings_changed();
            break;
        case 275:
            acc_bass_part=value; acc_settings_changed();
            break;
        case 276:
            acc_chord_part=value; acc_settings_changed();
            break;
        case 277:
            acc_follow=value; acc_settings_changed();
            break;
        case 278:
            acc_change=value;
            break;
        case 279:
            acc_articulation=value;
            break;
        case 280:
            acc_accents=value;
            break;
        case 281:
            tap_counts=value;
            break;
        case 282:
            midi_chords=value; if (!value) midi_chords_clear();
            break;
        case 283:
            looper_quantize=value;
            break;
        case 284:
            looper_count_in=value;
            break;
        case 285:
            looper_click=value;
            break;
        case 286:
            looper_click_level=value;
            break;
        case 287:
            chord_memory_action(value);
            break;
        case 288:
            looper_length=value;
            break;
        case 289:
            koto_press=value;
            break;
        case 302:
            hammer_on=value;
            break;
        case 303:
            phone_set_target(0,constrain(value,0,parameter_size-1));
            break;
        case 304:
            phone_follow[0].value=value; phone_follow[0].reapply=true;
            break;
        case 305:
            phone_follow[0].band=constrain(value,0,2);
            break;
        case 306:
            phone_follow[0].release_ms=constrain(value,10,2000);
            break;
        case 307:
            phone_set_target(1,constrain(value,0,parameter_size-1));
            break;
        case 308:
            phone_follow[1].value=value; phone_follow[1].reapply=true;
            break;
        case 309:
            phone_follow[1].band=constrain(value,0,2);
            break;
        case 310:
            phone_follow[1].release_ms=constrain(value,10,2000);
            break;
        case 311:
            phone_beat=value; phone_set();
            break;
        case 312:
            phone_kick_stab=value; phone_set();
            break;
        case 313:
            phone_kick_note=value; phone_set();
            break;
        case 314:
            acc_style_b=value; acc_settings_changed();
            break;
        case 315:
            rhythm_fill_action(value);
            break;
        case 316:
            rhythm_fill_combo=value;
            break;
        case 317:
            rhythm_intro=value;
            break;
        case 318:
            rhythm_ending=value;
            break;
        case 319:
            rhythm_palm_break=value;
            break;
        case 320:
            fingered_glide=value;
            break;
        case 321:
            double_tap_hold=value;
            break;
        case 322:
            modifier_preset_combo=value;
            break;
        case 323:
            preset_action(value);
            break;
        case 324:
            repress_mode=value;
            break;
        case 325:
            hover_alt_target=constrain(value,0,parameter_size-1); hover_reapply=true;
            break;
        case 326:
            hover_alt_value=value; hover_reapply=true;
            break;
        case 327:
            phone_dj_filter_value=value; phone_dj_set();
            break;
        case 328:
            phone_dj_resonance=value; phone_dj_set();
            break;
        case 329:
            phone_echo_send=value; phone_dj_set();
            break;
        case 330:
            phone_echo_time=value; phone_dj_set();
            break;
        case 331:
            phone_echo_feedback=value; phone_dj_set();
            break;
        case 332:
            phone_deck_action(value);
            break;
        case 333:
            phone_strum=value; phone_set();
            break;
        case 334:
            drums_on=value;
            break;
        case 335:
            drum_groove=value;
            break;
        case 336:
            drum_groove_b=value;
            break;
        case 337:
            drum_kit=value;
            break;
        case 338:
            drum_level=value; drums_set();
            break;
        case 339:
            drum_humanize=value;
            break;
        case 340:
            drum_midi=value;
            break;
        case 341:
            count_in=value;
            break;
        case 342:
            drums_only=value;
            break;
        case 343:
            harp_drums=value; apply_harp_thresholds();
            break;
        case 344:
            step_scale_mask[0]=value; rebuild_custom_scale(); for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 345:
            step_scale_mask[1]=value; rebuild_custom_scale(); for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 346:
            step_scale_mask[2]=value; rebuild_custom_scale(); for (int i=0;i<12;i++){ current_harp_notes[i]=calculate_note_harp(i,slash_chord,sharp_active); };
            break;
        case 347:
            koto_press_steps=value;
            break;
        case 348:
            koto_press_snap=value;
            break;
        case 349:
            modifier_step_choice=value; apply_modifier_step();
            break;
        case 350:
            ribbon_step_snap=value;
            break;
        case 351:
            melodic_direction=value;
            break;
        case 352:
            custom_scale_down_mask=value; rebuild_custom_scale();
            break;
        case 353:
            step_scale_down_mask[0]=value; rebuild_custom_scale();
            break;
        case 354:
            step_scale_down_mask[1]=value; rebuild_custom_scale();
            break;
        case 355:
            step_scale_down_mask[2]=value; rebuild_custom_scale();
            break;
        case 356:
            maqam_selection=value; rebuild_maqam();
            break;
        case 357:
            maqam_upper_jins=value; rebuild_maqam();
            break;
        case 358:
            purity=value; rebuild_purity(); retune_active_voices();
            break;
        case 359:
            own_temperament_cents[0]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 360:
            own_temperament_cents[1]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 361:
            own_temperament_cents[2]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 362:
            own_temperament_cents[3]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 363:
            own_temperament_cents[4]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 364:
            own_temperament_cents[5]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 365:
            own_temperament_cents[6]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 366:
            own_temperament_cents[7]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 367:
            own_temperament_cents[8]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 368:
            own_temperament_cents[9]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 369:
            own_temperament_cents[10]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 370:
            own_temperament_cents[11]=(value-1000)/10.0f; if (temperament_selection==own_temperament) { purity_follow_chord(); retune_active_voices(); };
            break;
        case 371:
            mts_output=value; mts_reset();
            break;
        case 372:
            drone_set_mode(value);
            break;
        case 373:
            drum_machine.drone.level(value/100.0f);
            break;
        case 374:
            drum_machine.drone.pace(value/10.0f);
            break;
        case 375:
            drone_register=value; drone_set_mode(drone_mode);
            break;
        case 376:
            hammer_after_ms=value;
            break;
        case 377:
            tabla_laya=value;
            break;
        case 378:
            drum_machine.drumReverb(value/100.0f);
            break;
        case 379:
            drum_machine.droneReverb(value/100.0f);
            break;
        case 380:
            speed_ramp=value;
            break;
        case 381:
            drum_machine.drone.jawari(value/100.0f);
            break;
        case 384:
            upside_down_request(value);
            break;
        case 385:
            lock_action(value);
            break;
        case 386:
            harp_reed_bark=value/100.0f;
            break;
        case 387:
            chord_reed_bark=value/100.0f;
            break;
        case 388:
            ToneOrgan::registration(value);
            break;
        case 389:
            ToneOrgan::percussion(value);
            break;
        case 390:
            brothers_mode=value; if (!brothers_mode) { brothers_note=-1; brothers_drop=0; brothers_drop_dir=1; } refresh_chord_voicing(); for (int i=0;i<12;i++){ current_harp_notes[i]=harp_string_note(i,chord_context_slashed,chord_context_sharp); };
            break;
        case 393:
            acc_meter=value; acc_meter_changed();
            break;
        case 394:
            brothers_again=value; if (!brothers_again) { brothers_drop=0; brothers_drop_dir=1; } refresh_chord_voicing();
            break;
        case 395:
            chord_touch=value; if (!chord_touch) { chord_touch_gain=1; chord_touch_vscale=1; chord_touch_firmness=1; chord_touch_unwind=true; };
            break;
        case 396:
            joystick_set_mode(value);
            break;
        case 397:
            joystick_orientation=value;
            break;
        case 398:
            joystick_bend_range=value;
            break;
        case 399:
            joystick_bend_voices=value;
            break;
        case 400:
            joystick_vibrato_depth=value/100.0;
            break;
        case 401:
            joystick_vibrato_rate=value/100.0;
            break;
        case 402:
            joystick_set_target(0, constrain(value,0,parameter_size-1));
            break;
        case 403:
            joystick_to[0]=value; joystick_reapply=true;
            break;
        case 404:
            joystick_set_target(1, constrain(value,0,parameter_size-1));
            break;
        case 405:
            joystick_to[1]=value; joystick_reapply=true;
            break;
        case 406:
            joystick_set_target(2, constrain(value,0,parameter_size-1));
            break;
        case 407:
            joystick_to[2]=value; joystick_reapply=true;
            break;
        case 408:
            joystick_set_target(3, constrain(value,0,parameter_size-1));
            break;
        case 409:
            joystick_to[3]=value; joystick_reapply=true;
            break;
        case 410:
            joystick_set_button_target(0, constrain(value,0,parameter_size-1));
            break;
        case 411:
            joystick_button_to[0]=value; joystick_reapply=true;
            break;
        case 412:
            joystick_set_button_target(1, constrain(value,0,parameter_size-1));
            break;
        case 413:
            joystick_button_to[1]=value; joystick_reapply=true;
            break;
        case 414:
            joystick_set_button_target(2, constrain(value,0,parameter_size-1));
            break;
        case 415:
            joystick_button_to[2]=value; joystick_reapply=true;
            break;
        case 416:
            neighbour_guard=value;
            break;
        case 417:
            strip_guard=value; apply_harp_thresholds();
            break;
        case 418:
            harp_touch_scale=value; apply_harp_touch_scale();
            break;
        case 419:
            drum_seams=value;
            break;
        case 422:
            plate_detect_set(value);
            break;
        case 426:
            drum_press_semis=value;
            break;
        case 427:
            pads_mute_groove=value;
            break;
        case 430:
            bend_setting[0]=value; bend_apply();
            break;
        case 431:
            pitch_drop_range=value; bend_apply();
            break;
        case 432:
            pitch_drop_sag=value; bend_apply();
            break;
        case 433:
            bend_setting[1]=value; bend_apply();
            break;
        case 434:
            bend_setting[2]=value; bend_apply();
            break;
        case 435:
            bitcrush_mode=value; bend_apply();
            break;
        case 436:
            bend_setting[3]=value; bend_apply();
            break;
        case 437:
            clock_bend_faster=value; bend_apply();
            break;
        case 438:
            stutter_setting(value);
            break;
        case 439:
            stutter_sync=value; bend_apply();
            break;
        case 440:
            stutter_shortest_ms=value < 3 ? 25 : value; bend_apply();
            break;
        case 441:
            stutter_drums=value; bend_apply();
            break;
        case 442:
            bends_interact=value; bend_apply();
            break;
        case 443:
            spring_back=value; bend_apply();
            break;
        case 444:
            spring_ms=value < 50 ? 1000 : value;
            break;
        case 445:
            stutter_refresh_ms=value; bend_apply();
            break;
        case 446:
            melodic_pads=value;
            break;
        case 472:
            bent_area_target(0, value);
            break;
        case 473:
            bent_area_value(0, value);
            break;
        case 474:
            bent_area_target(1, value);
            break;
        case 475:
            bent_area_value(1, value);
            break;
        case 476:
            bent_area_target(2, value);
            break;
        case 477:
            bent_area_value(2, value);
            break;
        case 478:
            bent_area_target(3, value);
            break;
        case 479:
            bent_area_value(3, value);
            break;
        case 480:
            bent_area_target(4, value);
            break;
        case 481:
            bent_area_value(4, value);
            break;
        case 482:
            bent_area_target(5, value);
            break;
        case 483:
            bent_area_value(5, value);
            break;
        case 484:
            bent_area_target(6, value);
            break;
        case 485:
            bent_area_value(6, value);
            break;
        case 486:
            bent_options(value);
            break;
        default:
            break;
    }
}

#endif // SYSEX_HANDLER_H
