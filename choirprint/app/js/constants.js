// Fixed tables shared by the renderer and the sidebar.

// Refined high-contrast voice palette (voices own the color; UI chrome stays neutral)
export const VOICE_PALETTE = [
  { hex: '#FF5E7E', rgb: '255, 94, 126' },  // 1 Coral
  { hex: '#38BDF8', rgb: '56, 189, 248' },  // 2 Cyan
  { hex: '#34D399', rgb: '52, 211, 153' },  // 3 Emerald
  { hex: '#FBBF24', rgb: '251, 191, 36' },  // 4 Amber
  { hex: '#A78BFA', rgb: '167, 139, 250' }, // 5 Violet
  { hex: '#FB7185', rgb: '251, 113, 133' }, // 6 Rose
  { hex: '#60A5FA', rgb: '96, 165, 250' },  // 7 Sky
];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// --- Spectrogram LUT (low-saturation slate so all seven voice colors read on top) ---
const SPEC_RAMP = [
  [11, 13, 17],
  [28, 33, 42],
  [54, 66, 84],
  [118, 132, 152],
  [224, 230, 238],
];
export const SPEC_OPACITY = 0.65;

// Brush radii in CSS pixels for Marker / Erase (S / M / L).
export const BRUSH_RADII = [7, 16, 30];

export const SPEC_LUT = Array.from({ length: 256 }, (_, v) => {
  const p = (v / 255) * (SPEC_RAMP.length - 1);
  const i = Math.min(SPEC_RAMP.length - 2, Math.floor(p));
  const f = p - i;
  return [
    Math.round(SPEC_RAMP[i][0] + (SPEC_RAMP[i + 1][0] - SPEC_RAMP[i][0]) * f),
    Math.round(SPEC_RAMP[i][1] + (SPEC_RAMP[i + 1][1] - SPEC_RAMP[i][1]) * f),
    Math.round(SPEC_RAMP[i][2] + (SPEC_RAMP[i + 1][2] - SPEC_RAMP[i][2]) * f),
  ];
});
