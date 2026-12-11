// Text formatting and small canvas helpers.

import { NOTE_NAMES } from './constants.js';
import { appState } from './state.js';

export function midiName(m) {
  const r = Math.round(m);
  const n = NOTE_NAMES[((r % 12) + 12) % 12];
  const oct = Math.floor(r / 12) - 1;
  return `${n}${oct}`;
}

export function formatPan(p) {
  const pct = Math.round(p * 100);
  if (Math.abs(pct) <= 2) return 'C';
  return pct < 0 ? `L${Math.abs(pct)}` : `R${pct}`;
}

export function formatBarBeat(sec) {
  const bpm = appState.bpm > 0 ? appState.bpm : 120;
  const beatsPerBar = Math.max(1, appState.timeSigNum || 4);
  const beatUnitInQuarters = 4 / Math.max(1, appState.timeSigDen || 4);
  const totalQuarters = appState.startPpq + (sec * bpm) / 60;
  const totalBeats = totalQuarters / beatUnitInQuarters;
  const bar = Math.floor(totalBeats / beatsPerBar) + 1;
  const beatFloat = ((totalBeats % beatsPerBar) + beatsPerBar) % beatsPerBar;
  const beatInBar = Math.floor(beatFloat) + 1;
  const sub = Math.floor((beatFloat - Math.floor(beatFloat)) * 100);
  return `${String(bar).padStart(3, '0')}.${beatInBar}.${String(sub).padStart(2, '0')}`;
}

// Whole BPM when the tempo is integral, otherwise one decimal (76.4 BPM).
export function formatBpm(bpm) {
  const b = bpm > 0 ? bpm : 120;
  return Math.abs(b - Math.round(b)) < 0.05 ? `${Math.round(b)} BPM` : `${b.toFixed(1)} BPM`;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function roundRect(c, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}
