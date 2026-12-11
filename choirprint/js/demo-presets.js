// Choirprint Browser Demo Presets
// Mirrors plugin/web/js/constants.js voice palette and spectrogram ramp.
// Supports drop-in real Choirprint stems placed under ./demo/<preset-id>/
// and falls back to an offline Web Audio formant vocal synthesizer so the
// demo plays immediately with zero external dependencies.

export const VOICE_PALETTE = [
  { hex: '#FF5E7E', rgb: '255, 94, 126' },  // 1 Coral
  { hex: '#38BDF8', rgb: '56, 189, 248' },  // 2 Cyan
  { hex: '#34D399', rgb: '52, 211, 153' },  // 3 Emerald
  { hex: '#FBBF24', rgb: '251, 191, 36' },  // 4 Amber
  { hex: '#A78BFA', rgb: '167, 139, 250' }, // 5 Violet
];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToName(midi) {
  const m = Math.round(midi);
  const name = NOTE_NAMES[((m % 12) + 12) % 12];
  const oct = Math.floor(m / 12) - 1;
  return `${name}${oct}`;
}

export function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Helper to convert beat-based phrases into timed notes
function buildNotes(bpm, tuples) {
  const beatSec = 60 / bpm;
  return tuples.map(([startBeat, durBeats, midi, vowel = 'ah', vel = 0.8]) => ({
    start: startBeat * beatSec,
    end: (startBeat + durBeats) * beatSec,
    midi,
    vowel,
    vel,
  }));
}

// Preset 1: Silent Night (Choral SATB, Public Domain, 3/4, Key of C major)
// Opening 8 measures (24 beats at 96 BPM = 15.0s)
const SILENT_NIGHT_BPM = 96;
const SILENT_NIGHT_VOICES = [
  {
    name: 'Soprano',
    range: 'C4 - A4',
    defaultPan: -0.22,
    formantShift: 1.12,
    vibRate: 5.4,
    vibDepth: 0.14,
    notes: buildNotes(SILENT_NIGHT_BPM, [
      [0, 1.5, 67, 'ah', 0.84], [1.5, 0.5, 69, 'eh', 0.80], [2.0, 1.0, 67, 'oh', 0.82],
      [3.0, 2.8, 64, 'ah', 0.78],
      [6.0, 1.5, 67, 'oh', 0.84], [7.5, 0.5, 69, 'ee', 0.82], [8.0, 1.0, 67, 'oh', 0.82],
      [9.0, 2.8, 64, 'ah', 0.78],
      [12.0, 2.0, 74, 'ah', 0.88], [14.0, 1.0, 74, 'eh', 0.84],
      [15.0, 2.8, 71, 'oh', 0.85],
      [18.0, 2.0, 72, 'ah', 0.88], [20.0, 1.0, 72, 'ee', 0.84],
      [21.0, 2.8, 67, 'oh', 0.80],
    ]),
  },
  {
    name: 'Alto',
    range: 'B3 - F4',
    defaultPan: 0.24,
    formantShift: 1.02,
    vibRate: 5.0,
    vibDepth: 0.11,
    notes: buildNotes(SILENT_NIGHT_BPM, [
      [0, 1.5, 64, 'ah', 0.74], [1.5, 0.5, 65, 'eh', 0.72], [2.0, 1.0, 64, 'oh', 0.74],
      [3.0, 2.8, 60, 'ah', 0.72],
      [6.0, 1.5, 64, 'oh', 0.74], [7.5, 0.5, 65, 'ee', 0.72], [8.0, 1.0, 64, 'oh', 0.74],
      [9.0, 2.8, 60, 'ah', 0.72],
      [12.0, 2.0, 65, 'ah', 0.78], [14.0, 1.0, 65, 'eh', 0.76],
      [15.0, 2.8, 65, 'oh', 0.76],
      [18.0, 2.0, 64, 'ah', 0.78], [20.0, 1.0, 64, 'ee', 0.76],
      [21.0, 2.8, 64, 'oh', 0.74],
    ]),
  },
  {
    name: 'Tenor',
    range: 'G3 - C4',
    defaultPan: -0.35,
    formantShift: 0.90,
    vibRate: 4.8,
    vibDepth: 0.10,
    notes: buildNotes(SILENT_NIGHT_BPM, [
      [0, 3.0, 60, 'oh', 0.72],
      [3.0, 2.8, 55, 'ah', 0.70],
      [6.0, 3.0, 60, 'oh', 0.72],
      [9.0, 2.8, 55, 'ah', 0.70],
      [12.0, 2.0, 59, 'ah', 0.76], [14.0, 1.0, 59, 'eh', 0.74],
      [15.0, 2.8, 62, 'oh', 0.76],
      [18.0, 2.0, 60, 'ah', 0.76], [20.0, 1.0, 60, 'ee', 0.74],
      [21.0, 2.8, 60, 'oh', 0.72],
    ]),
  },
  {
    name: 'Bass',
    range: 'G2 - C3',
    defaultPan: 0.32,
    formantShift: 0.80,
    vibRate: 4.4,
    vibDepth: 0.08,
    notes: buildNotes(SILENT_NIGHT_BPM, [
      [0, 3.0, 48, 'oo', 0.78],
      [3.0, 2.8, 48, 'oh', 0.76],
      [6.0, 3.0, 48, 'oo', 0.78],
      [9.0, 2.8, 48, 'oh', 0.76],
      [12.0, 2.0, 43, 'oh', 0.82], [14.0, 1.0, 43, 'oh', 0.78],
      [15.0, 2.8, 43, 'oo', 0.80],
      [18.0, 2.0, 48, 'oh', 0.82], [20.0, 1.0, 48, 'oh', 0.78],
      [21.0, 2.8, 48, 'oo', 0.78],
    ]),
  },
];

// Preset 2: Harmony (Rock Chorus Stack, inspired by Snowflake "Harmony", 6/8 in A major)
// 8 bars of 6/8 (24 dotted-eighth/quarter pulses at 112 BPM = 12.86s)
const HARMONY_BPM = 112;
const HARMONY_VOICES = [
  {
    name: 'Lead Vocal',
    range: 'A4 - E5',
    defaultPan: 0.0,
    formantShift: 1.08,
    vibRate: 5.9,
    vibDepth: 0.19,
    notes: buildNotes(HARMONY_BPM, [
      [0.0, 1.5, 73, 'ah', 0.88], [1.5, 1.0, 76, 'eh', 0.90], [2.5, 0.5, 73, 'ah', 0.82],
      [3.0, 2.6, 71, 'oh', 0.86],
      [6.0, 1.5, 69, 'ah', 0.85], [7.5, 1.0, 73, 'ee', 0.88], [8.5, 0.5, 71, 'eh', 0.82],
      [9.0, 2.6, 69, 'ah', 0.84],
      [12.0, 1.5, 74, 'ah', 0.92], [13.5, 1.5, 76, 'eh', 0.94],
      [15.0, 2.6, 73, 'oh', 0.88],
      [18.0, 1.0, 71, 'eh', 0.86], [19.0, 1.0, 73, 'ah', 0.88], [20.0, 1.0, 71, 'oh', 0.84],
      [21.0, 2.8, 69, 'ah', 0.86],
    ]),
  },
  {
    name: 'High Harmony',
    range: 'C#5 - A5',
    defaultPan: -0.45,
    formantShift: 1.15,
    vibRate: 5.6,
    vibDepth: 0.15,
    notes: buildNotes(HARMONY_BPM, [
      [0.0, 1.5, 76, 'ah', 0.74], [1.5, 1.5, 81, 'eh', 0.78],
      [3.0, 2.6, 76, 'oh', 0.74],
      [6.0, 1.5, 73, 'ah', 0.72], [7.5, 1.5, 76, 'ee', 0.76],
      [9.0, 2.6, 73, 'ah', 0.72],
      [12.0, 1.5, 78, 'ah', 0.80], [13.5, 1.5, 80, 'eh', 0.82],
      [15.0, 2.6, 76, 'oh', 0.78],
      [18.0, 2.0, 76, 'eh', 0.76], [20.0, 1.0, 74, 'oh', 0.74],
      [21.0, 2.8, 73, 'ah', 0.76],
    ]),
  },
  {
    name: 'Mid Harmony',
    range: 'E4 - B4',
    defaultPan: 0.45,
    formantShift: 0.98,
    vibRate: 5.2,
    vibDepth: 0.13,
    notes: buildNotes(HARMONY_BPM, [
      [0.0, 3.0, 69, 'ah', 0.74],
      [3.0, 2.6, 68, 'oh', 0.74],
      [6.0, 3.0, 64, 'ah', 0.72],
      [9.0, 2.6, 64, 'ah', 0.72],
      [12.0, 1.5, 69, 'ah', 0.78], [13.5, 1.5, 71, 'eh', 0.78],
      [15.0, 2.6, 69, 'oh', 0.76],
      [18.0, 2.0, 68, 'eh', 0.76], [20.0, 1.0, 68, 'oh', 0.74],
      [21.0, 2.8, 64, 'ah', 0.74],
    ]),
  },
  {
    name: 'Low Harmony',
    range: 'A3 - E4',
    defaultPan: -0.18,
    formantShift: 0.85,
    vibRate: 4.7,
    vibDepth: 0.10,
    notes: buildNotes(HARMONY_BPM, [
      [0.0, 3.0, 57, 'oo', 0.78],
      [3.0, 2.6, 56, 'oh', 0.76],
      [6.0, 3.0, 54, 'oo', 0.76],
      [9.0, 2.6, 57, 'oh', 0.76],
      [12.0, 1.5, 62, 'oh', 0.82], [13.5, 1.5, 64, 'oh', 0.82],
      [15.0, 2.6, 57, 'oo', 0.78],
      [18.0, 3.0, 64, 'oh', 0.80],
      [21.0, 2.8, 57, 'oo', 0.80],
    ]),
  },
];

export const DEMO_PRESETS = [
  {
    id: 'silent-night',
    title: 'Silent Night',
    subtitle: 'US Army Chorus (TTBB) · 4 Voices + Residual',
    bpm: SILENT_NIGHT_BPM,
    duration: (24 * 60) / SILENT_NIGHT_BPM, // 15.0s
    midiMin: 44,
    midiMax: 78,
    creditKey: 'credit_preset_1',
    creditUrl: 'https://commons.wikimedia.org/wiki/File:Silent_Night_(choral).ogg',
    realVoiceNames: ['Bass', 'Baritone', 'Tenor II', 'Tenor I'],
    voices: SILENT_NIGHT_VOICES,
    // Drop-in real Choirprint stems folder (optional; falls back to synth if absent)
    stemsDir: './demo/silent-night',
  },
  {
    id: 'harmony-rock',
    title: 'Harmony — Snowflake',
    subtitle: 'Rock Chorus Stack · 4 Voices + Residual',
    bpm: HARMONY_BPM,
    duration: (24 * 60) / HARMONY_BPM, // ~12.86s
    midiMin: 50,
    midiMax: 84,
    creditKey: 'credit_preset_2',
    creditUrl: 'https://ccmixter.org/files/snowflake/24553',
    voices: HARMONY_VOICES,
    stemsDir: './demo/harmony-rock',
  },
];
