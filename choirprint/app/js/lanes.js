// Geometry over the lane grid (laneMidi[frame][lane], 0 = silent): hit tests, brush
// coverage, contour bounds, marquee contents and spectrogram ridge snapping.
// `geo` supplies the stage mapping: { timeToX, midiToY, xToTime }.

import { appState } from './state.js';

// Frames up to this many empty frames apart still count as one contour (matches the host).
export const CONTOUR_MAX_GAP = 2;

function laneValue(f, l) {
  const { frames, lanes } = appState.lanesMeta;
  if (!appState.lanesData || f < 0 || f >= frames || l < 0 || l >= lanes) return 0;
  return appState.lanesData[f * lanes + l];
}

function frameRangeAroundX(x, radiusPx, geo) {
  const { frames, hopSeconds } = appState.lanesMeta;
  const f0 = Math.max(0, Math.floor(geo.xToTime(x - radiusPx) / hopSeconds));
  const f1 = Math.min(frames - 1, Math.ceil(geo.xToTime(x + radiusPx) / hopSeconds));
  return [f0, f1];
}

// Nearest voiced lane point to (x, y) within maxDistPx, or null.
export function nearestLine(x, y, maxDistPx, geo) {
  if (!appState.lanesData || appState.lanesMeta.frames <= 0) return null;
  const { lanes, hopSeconds } = appState.lanesMeta;
  const [f0, f1] = frameRangeAroundX(x, maxDistPx, geo);
  let best = null;
  let bestD = maxDistPx;
  for (let f = f0; f <= f1; f++) {
    const dx = geo.timeToX(f * hopSeconds) - x;
    for (let l = 0; l < lanes; l++) {
      const m = laneValue(f, l);
      if (m <= 0) continue;
      const d = Math.hypot(dx, geo.midiToY(m) - y);
      if (d < bestD) {
        bestD = d;
        best = { lane: l, frame: f, dist: d };
      }
    }
  }
  return best;
}

// [lo, hi] frame bounds of the contour in `lane` containing `frame`.
export function contourBounds(lane, frame) {
  let lo = frame;
  let hi = frame;
  for (;;) {
    let prev = -1;
    for (let g = 1; g <= CONTOUR_MAX_GAP + 1; g++) {
      if (laneValue(lo - g, lane) > 0) { prev = lo - g; break; }
    }
    if (prev < 0) break;
    lo = prev;
  }
  for (;;) {
    let next = -1;
    for (let g = 1; g <= CONTOUR_MAX_GAP + 1; g++) {
      if (laneValue(hi + g, lane) > 0) { next = hi + g; break; }
    }
    if (next < 0) break;
    hi = next;
  }
  return [lo, hi];
}

// Adds every voiced (frame, lane) inside the circle to `out` (Map key -> { frame, lane }).
// `excludeVoice` filters out frames already owned by that voice (polyphonic-aware).
export function addBrushHits(out, x, y, radiusPx, geo, excludeVoice = -1) {
  if (!appState.lanesData || appState.lanesMeta.frames <= 0) return;
  const { lanes, hopSeconds } = appState.lanesMeta;
  const [f0, f1] = frameRangeAroundX(x, radiusPx, geo);
  const r2 = radiusPx * radiusPx;
  for (let f = f0; f <= f1; f++) {
    const dx = geo.timeToX(f * hopSeconds) - x;
    if (dx * dx > r2) continue;
    for (let l = 0; l < lanes; l++) {
      if (excludeVoice >= 0 && laneVoiceAt(f, l) === excludeVoice) continue;
      const m = laneValue(f, l);
      if (m <= 0) continue;
      const dy = geo.midiToY(m) - y;
      if (dx * dx + dy * dy <= r2) out.set(f * lanes + l, { frame: f, lane: l });
    }
  }
}

// Brush coverage along the segment (x0, y0) -> (x1, y1), so fast strokes leave no gaps.
export function addBrushSweep(out, x0, y0, x1, y1, radiusPx, geo, excludeVoice = -1) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(len / Math.max(1, radiusPx * 0.5)));
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    addBrushHits(out, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, radiusPx, geo, excludeVoice);
  }
}

// Voiced (frame, lane) pairs inside a time/pitch box.
export function framesInBox(t0, t1, m0, m1) {
  const out = [];
  if (!appState.lanesData || appState.lanesMeta.frames <= 0) return out;
  const { frames, lanes, hopSeconds } = appState.lanesMeta;
  const fa = Math.max(0, Math.ceil(Math.min(t0, t1) / hopSeconds));
  const fb = Math.min(frames - 1, Math.floor(Math.max(t0, t1) / hopSeconds));
  const lo = Math.min(m0, m1);
  const hi = Math.max(m0, m1);
  for (let f = fa; f <= fb; f++) {
    for (let l = 0; l < lanes; l++) {
      const m = laneValue(f, l);
      if (m > 0 && m >= lo && m <= hi) out.push({ frame: f, lane: l });
    }
  }
  return out;
}

// Snaps `midi` to the strongest spectrogram ridge within +/-1 semitone at time `sec`.
export function snapMidi(sec, midi) {
  const bytes = appState.specBytes;
  const { frames, rows, midiMin, midiMax } = appState.specMeta;
  if (!bytes || frames <= 0 || rows <= 1 || appState.durationSeconds <= 0) return midi;
  const col = Math.min(frames - 1, Math.max(0, Math.floor((sec / appState.durationSeconds) * frames)));
  const rowsPerSemi = (rows - 1) / Math.max(1e-6, midiMax - midiMin);
  const center = (midi - midiMin) * rowsPerSemi;
  const r0 = Math.max(0, Math.floor(center - rowsPerSemi));
  const r1 = Math.min(rows - 1, Math.ceil(center + rowsPerSemi));
  if (r1 < r0) return midi;
  const base = col * rows;
  let bestR = -1;
  let bestV = -1;
  for (let r = r0; r <= r1; r++) {
    const v = bytes[base + r];
    if (v > bestV) { bestV = v; bestR = r; }
  }
  if (bestR < 0 || bestV <= 0) return midi;
  // Parabolic refinement between neighbouring rows for a smoother line.
  let off = 0;
  if (bestR > 0 && bestR < rows - 1) {
    const a = bytes[base + bestR - 1];
    const b = bestV;
    const c = bytes[base + bestR + 1];
    const den = a - 2 * b + c;
    if (den < 0) off = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
  }
  return midiMin + (bestR + off) / rowsPerSemi;
}

// Groups hits by lane into runs of adjacent frames, for drawing previews as lines.
export function hitRuns(hits) {
  const byLane = new Map();
  for (const h of hits) {
    if (!byLane.has(h.lane)) byLane.set(h.lane, []);
    byLane.get(h.lane).push(h.frame);
  }
  const runs = [];
  for (const [lane, list] of byLane) {
    list.sort((a, b) => a - b);
    let start = list[0];
    let prev = list[0];
    for (let i = 1; i <= list.length; i++) {
      const f = list[i];
      if (i < list.length && f - prev <= 1) { prev = f; continue; }
      runs.push({ lane, f0: start, f1: prev });
      start = f;
      prev = f;
    }
  }
  return runs;
}

export function laneMidiAt(frame, lane) {
  return laneValue(frame, lane);
}

export function laneVoiceAt(frame, lane) {
  const { frames, lanes } = appState.lanesMeta;
  if (appState.lanesVoice && frame >= 0 && frame < frames && lane >= 0 && lane < lanes) {
    return appState.lanesVoice[frame * lanes + lane];
  }
  return lane;
}
