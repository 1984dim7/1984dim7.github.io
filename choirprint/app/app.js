// Entry module of the Choirprint editor UI.

import { fetchLanes, fetchSpectrogram } from './js/binary.js';
import { onHostEvent, sendToHost, setupNativeDrag } from './js/bridge.js';
import { BRUSH_RADII, SPEC_OPACITY, VOICE_PALETTE } from './js/constants.js';
import { escapeHtml, formatBarBeat, formatBpm, formatPan, midiName, roundRect } from './js/format.js';
import {
  addBrushHits, addBrushSweep, contourBounds, framesInBox, hitRuns, laneMidiAt, laneVoiceAt, nearestLine, snapMidi,
} from './js/lanes.js';
import { appState } from './js/state.js';

const $ = (id) => document.getElementById(id);

const reducedMotionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
function prefersReducedMotion() {
  return Boolean(reducedMotionMq && reducedMotionMq.matches);
}

// Cached DOM references for hot-path updates
const meterFillEls = new Array(7).fill(null);
let exportGoldTimer = null;

function triggerExportGoldCelebration() {
  if (prefersReducedMotion()) return;
  const wrap = $('exportWrap');
  if (!wrap) return;
  wrap.classList.add('is-gold-active');
  if (exportGoldTimer) clearTimeout(exportGoldTimer);
  exportGoldTimer = setTimeout(() => {
    wrap.classList.remove('is-gold-active');
    exportGoldTimer = null;
  }, 2200);
}

async function fetchSpectrogramBinary(clipId, specRev) {
  try {
    const spec = await fetchSpectrogram(clipId, specRev);
    if (!spec) return false;
    if (clipId !== appState.clipId || specRev !== appState.specRevision) return false;
    if (spec.meta.clipId != null && spec.meta.clipId !== appState.clipId) return false;
    if (spec.meta.dataRevision != null && spec.meta.dataRevision !== appState.specRevision) return false;
    appState.specCanvas = spec.canvas;
    appState.specBytes = spec.bytes;
    appState.specMeta = spec.meta;
    requestBaseDraw();
    return true;
  } catch (_) {
    return false;
  }
}

async function fetchLanesBinary(clipId, laneRev) {
  try {
    const lanes = await fetchLanes(clipId, laneRev);
    if (!lanes) return false;
    if (clipId !== appState.clipId || laneRev !== appState.laneRevision) return false;
    if (lanes.meta.clipId != null && lanes.meta.clipId !== appState.clipId) return false;
    if (lanes.meta.dataRevision != null && lanes.meta.dataRevision !== appState.laneRevision) return false;
    appState.lanesData = lanes.data;
    appState.lanesVoice = lanes.voices;
    appState.lanesMeta = lanes.meta;
    clearPendingPreview();
    minimapBgDirty = true;
    requestBaseDraw();
    return true;
  } catch (_) {
    return false;
  }
}

function fitViewport() {
  const dur = Math.max(1, appState.durationSeconds || 10);
  appState.viewT0 = 0;
  appState.viewT1 = dur;

  let lo = Infinity;
  let hi = -Infinity;
  if (appState.lanesData) {
    for (let i = 0; i < appState.lanesData.length; i++) {
      const m = appState.lanesData[i];
      if (m > 20 && m < 110) {
        if (m < lo) lo = m;
        if (m > hi) hi = m;
      }
    }
  }
  if (!Number.isFinite(lo)) {
    lo = 48;
    hi = 76;
  }
  appState.viewM0 = Math.max(36, Math.floor(lo) - 4);
  appState.viewM1 = Math.min(96, Math.ceil(hi) + 4);
  if (appState.viewM1 - appState.viewM0 < 18) {
    const mid = 0.5 * (appState.viewM0 + appState.viewM1);
    appState.viewM0 = Math.max(36, mid - 9);
    appState.viewM1 = Math.min(96, mid + 9);
  }
  requestBaseDraw();
}

// --- 2-Layer Separated Canvas Stage ---
const stageWrap = $('stageWrap');
const stageBase = $('stageBase');
const bctx = stageBase.getContext('2d', { alpha: false });
const stageOverlay = $('stageOverlay');
const octx = stageOverlay.getContext('2d');
const minimap = $('minimap');
const mctx = minimap.getContext('2d');

// Clean, non-overlapping plot geometry (toolbar & sidebar live outside stageWrap!)
const AXIS_LEFT = 46;
const RULER_TOP = 30;
const MARGIN_BOTTOM = 6;
const MARGIN_RIGHT = 8;

function stageWidth() { return stageWrap.clientWidth || 850; }
function stageHeight() { return stageWrap.clientHeight || 560; }

function timeToX(t) {
  const w = stageWidth() - AXIS_LEFT - MARGIN_RIGHT;
  return AXIS_LEFT + ((t - appState.viewT0) / Math.max(0.05, appState.viewT1 - appState.viewT0)) * w;
}

function xToTime(px) {
  const w = stageWidth() - AXIS_LEFT - MARGIN_RIGHT;
  const norm = (px - AXIS_LEFT) / Math.max(1, w);
  return appState.viewT0 + norm * (appState.viewT1 - appState.viewT0);
}

function midiToY(m) {
  const h = stageHeight() - RULER_TOP - MARGIN_BOTTOM;
  return RULER_TOP + ((appState.viewM1 - m) / Math.max(1, appState.viewM1 - appState.viewM0)) * h;
}

const stageGeo = { timeToX: (t) => timeToX(t), midiToY: (m) => midiToY(m), xToTime: (x) => xToTime(x) };

function yToMidi(py) {
  const h = stageHeight() - RULER_TOP - MARGIN_BOTTOM;
  const norm = (py - RULER_TOP) / Math.max(1, h);
  return appState.viewM1 - norm * (appState.viewM1 - appState.viewM0);
}

// Separate dirty flags so 60fps playhead NEVER redraws spectrogram/notes/contours!
let baseDirty = true;
let overlayDirty = true;
let minimapDirty = true;
let minimapBgDirty = false;
let toolIndicatorDirty = false;
let rafScheduled = false;

function scheduleRender() {
  if (rafScheduled) return;
  rafScheduled = true;
  requestAnimationFrame(() => {
    rafScheduled = false;
    if (toolIndicatorDirty) {
      toolIndicatorDirty = false;
      updateToolIndicator();
    }
    if (minimapBgDirty) {
      minimapBgDirty = false;
      bakeMinimapBackground();
    }
    if (baseDirty) {
      baseDirty = false;
      drawBaseStage();
    }
    if (overlayDirty) {
      overlayDirty = false;
      drawOverlayStage();
    }
    if (minimapDirty) {
      minimapDirty = false;
      drawMinimap();
    }
  });
}

function requestBaseDraw() {
  baseDirty = true;
  overlayDirty = true;
  minimapDirty = true;
  scheduleRender();
}

function requestOverlayDraw() {
  overlayDirty = true;
  minimapDirty = true;
  scheduleRender();
}

const CANVAS_BG = '#090b10';

// Builds one Path2D per output voice over frames [fa, fb], routing each slot's
// contour segments by per-frame voice ownership so polyphonic voices draw cleanly
// and voice transitions split smoothly at the midpoint without kinks.
function buildVoicePaths(fa, fb, W) {
  const { frames, lanes, hopSeconds } = appState.lanesMeta;
  const data = appState.lanesData;
  const numVoices = Math.max(1, voiceCount());
  const paths = Array.from({ length: numVoices }, () => new Path2D());
  if (!data || frames <= 0) return paths;
  const fStart = Math.max(fa, Math.floor(appState.viewT0 / hopSeconds) - 1, 0);
  const fEnd = Math.min(fb, Math.ceil(appState.viewT1 / hopSeconds) + 1, frames - 1);
  // Downsample when zoomed far out so long clips stay fast
  const step = Math.max(1, Math.floor((fEnd - fStart) / Math.max(600, W * 1.5)));
  for (let s = 0; s < lanes; s++) {
    let penDown = false;
    let prevVoice = -1;
    let prevX = 0;
    let prevY = 0;
    let prevM = 0;
    for (let f = fStart; f <= fEnd; f += step) {
      const m = data[f * lanes + s];
      if (m > 0) {
        const v = Math.min(numVoices - 1, Math.max(0, laneVoiceAt(f, s)));
        const px = timeToX(f * hopSeconds);
        const py = midiToY(m);
        if (!penDown || Math.abs(m - prevM) > 3.5) {
          paths[v].moveTo(px, py);
          // A lone point still needs a visible dot
          paths[v].lineTo(px + 0.01, py);
        } else if (v !== prevVoice) {
          const mx = 0.5 * (prevX + px);
          const my = 0.5 * (prevY + py);
          paths[prevVoice].lineTo(mx, my);
          paths[v].moveTo(mx, my);
          paths[v].lineTo(px, py);
        } else {
          paths[v].lineTo(px, py);
        }
        penDown = true;
        prevVoice = v;
        prevX = px;
        prevY = py;
        prevM = m;
      } else {
        penDown = false;
        prevVoice = -1;
      }
    }
  }
  return paths;
}

// --- Layer 1 & 2 (Static Base Canvas: Spectrogram + Grid + Notes + Pitch Contours + Axes) ---
function startAssignSweep() {
  if (prefersReducedMotion()) {
    appState.assignSweepActive = false;
    appState.assignSweep = 1;
    requestBaseDraw();
    return;
  }
  appState.assignSweep = 0;
  appState.assignSweepActive = true;
  appState.assignSweepLastMs = performance.now();
  appState.assignSweepVoicesRevealed = 0;
  requestBaseDraw();
}

function stepAssignSweep() {
  if (!appState.assignSweepActive) return;
  const now = performance.now();
  const dt = Math.max(0.001, Math.min(0.05, (now - appState.assignSweepLastMs) / 1000));
  appState.assignSweepLastMs = now;

  if (appState.state === 'analyzing') {
    const sepNorm = Math.max(0, Math.min(0.94, ((appState.progress - 0.80) / 0.15) * 0.94));
    const target = Math.min(0.94, Math.max(sepNorm, appState.assignSweep + 0.52 * dt));
    appState.assignSweep += (target - appState.assignSweep) * Math.min(1, dt * 10);
  } else {
    const step = Math.max(0.85 * dt, (1.04 - appState.assignSweep) * 4.2 * dt);
    appState.assignSweep = Math.min(1, appState.assignSweep + step);
    if (appState.assignSweep >= 0.998) {
      appState.assignSweep = 1;
      appState.assignSweepActive = false;
      triggerExportGoldCelebration();
    }
  }

  // Subtly pulse each sidebar voice card once as the assignment beam sweeps past
  const rows = document.querySelectorAll('#voiceCapsules .voice-row');
  rows.forEach((el, idx) => {
    const bit = 1 << idx;
    if ((appState.assignSweepVoicesRevealed & bit) === 0 && appState.assignSweep >= 0.08 + idx * 0.08) {
      appState.assignSweepVoicesRevealed |= bit;
      el.style.setProperty('--reveal-delay', '0ms');
      el.classList.remove('is-revealing');
      void el.offsetWidth;
      el.classList.add('is-revealing');
      setTimeout(() => el.classList.remove('is-revealing'), 650);
    }
  });
}

function drawBaseStage() {
  const dpr = window.devicePixelRatio || 1;
  const W = stageWidth();
  const H = stageHeight();
  const pw = Math.round(W * dpr);
  const ph = Math.round(H * dpr);
  if (stageBase.width !== pw || stageBase.height !== ph) {
    stageBase.width = pw;
    stageBase.height = ph;
  }

  bctx.save();
  bctx.scale(dpr, dpr);

  // 1. Clean Obsidian Canvas Background
  bctx.fillStyle = CANVAS_BG;
  bctx.fillRect(0, 0, W, H);

  // 2. Spectrogram (drawn from pre-baked offscreen canvas)
  if (appState.showSpec && appState.specCanvas && appState.durationSeconds > 0) {
    const sp = appState.specMeta;
    const sx0 = timeToX(0);
    const sx1 = timeToX(appState.durationSeconds);
    const syTop = midiToY(sp.midiMax);
    const syBot = midiToY(sp.midiMin);
    bctx.save();
    bctx.beginPath();
    bctx.rect(AXIS_LEFT, RULER_TOP, W - AXIS_LEFT, H - RULER_TOP);
    bctx.clip();
    bctx.globalAlpha = SPEC_OPACITY;
    bctx.imageSmoothingEnabled = true;
    bctx.drawImage(appState.specCanvas, sx0, syTop, Math.max(1, sx1 - sx0), Math.max(1, syBot - syTop));
    bctx.restore();
  }

  // 3. Pitch Horizontal Grid
  const minM = Math.max(24, Math.floor(appState.viewM0) - 2);
  const maxM = Math.min(108, Math.ceil(appState.viewM1) + 2);
  for (let m = minM; m <= maxM; m++) {
    const y = midiToY(m);
    if (y < RULER_TOP || y > H) continue;
    const pc = ((m % 12) + 12) % 12;
    const isC = pc === 0;
    const isC4 = m === 60;
    const isBlack = pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;

    if (isBlack) {
      const rowH = Math.abs(midiToY(m + 1) - y);
      bctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      bctx.fillRect(AXIS_LEFT, y - rowH * 0.5, W - AXIS_LEFT, rowH);
    }

    if (isC) {
      bctx.strokeStyle = isC4 ? 'rgba(56, 189, 248, 0.34)' : 'rgba(255, 255, 255, 0.12)';
      bctx.lineWidth = isC4 ? 1.2 : 1;
      bctx.beginPath();
      bctx.moveTo(AXIS_LEFT, y);
      bctx.lineTo(W, y);
      bctx.stroke();
    } else if (pc === 5 || pc === 7) {
      bctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      bctx.lineWidth = 1;
      bctx.beginPath();
      bctx.moveTo(AXIS_LEFT, y);
      bctx.lineTo(W, y);
      bctx.stroke();
    }
  }

  // 4. Bar / Beat Vertical Grid
  const bpm = appState.bpm > 0 ? appState.bpm : 120;
  const beatsPerBar = Math.max(1, appState.timeSigNum || 4);
  const beatUnitInQuarters = 4 / Math.max(1, appState.timeSigDen || 4);
  const secPerBeat = (60 / bpm) * beatUnitInQuarters;
  const startBeat = appState.startPpq / beatUnitInQuarters;
  const firstBeat = Math.floor(startBeat + appState.viewT0 / secPerBeat);
  const lastBeat = Math.ceil(startBeat + appState.viewT1 / secPerBeat);
  const pxPerBeat = timeToX(secPerBeat) - timeToX(0);

  for (let absBeat = firstBeat; absBeat <= lastBeat; absBeat++) {
    const t = (absBeat - startBeat) * secPerBeat;
    const x = timeToX(t);
    if (x < AXIS_LEFT || x > W) continue;
    const isBar = ((absBeat % beatsPerBar) + beatsPerBar) % beatsPerBar === 0;
    if (!isBar && pxPerBeat < 26) continue;

    bctx.strokeStyle = isBar ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.04)';
    bctx.lineWidth = isBar ? 1 : 0.75;
    bctx.beginPath();
    bctx.moveTo(x, RULER_TOP);
    bctx.lineTo(x, H);
    bctx.stroke();
  }

  // Clip notes & pitch contours cleanly to plot region
  bctx.save();
  bctx.beginPath();
  bctx.rect(AXIS_LEFT, RULER_TOP, W - AXIS_LEFT, H - RULER_TOP);
  bctx.clip();

  const focus = focusedLanes();
  const focusActive = focus.size > 0;
  const markerMode = appState.tool === 'marker';
  const plotW = Math.max(1, W - AXIS_LEFT - MARGIN_RIGHT);
  const sweepVisualActive = Boolean(appState.lanesData) && appState.assignSweepActive && !prefersReducedMotion();
  const sweepX = sweepVisualActive
    ? (AXIS_LEFT + Math.max(0, Math.min(1, appState.assignSweep)) * plotW)
    : (W + 2);

  // 5. MIDI Note Rectangles (quiet so the pitch lines stay on top visually)
  if (appState.showNotes && appState.notes.length > 0) {
    const semitonePx = Math.abs(midiToY(61) - midiToY(60));
    const noteH = Math.max(6, Math.min(18, semitonePx * 0.72));
    bctx.lineWidth = 0.8;
    for (const n of appState.notes) {
      if (n.endTime < appState.viewT0 || n.startTime > appState.viewT1) continue;
      const pal = VOICE_PALETTE[n.lane % VOICE_PALETTE.length];
      const isFocused = focus.has(n.lane);
      const isMuted = Boolean(appState.voiceMix[n.lane]?.mute);
      const isDimmed = isMuted || (!markerMode && focusActive && !isFocused);
      const x0 = timeToX(n.startTime);
      const x1 = timeToX(n.endTime);
      const y = midiToY(n.roundedMidi) - noteH * 0.5;
      const w = Math.max(3, x1 - x0);

      if (sweepVisualActive && sweepX < x0 + w) {
        // Subtle ghosted outline right of the assignment scanhead
        bctx.save();
        bctx.beginPath();
        bctx.rect(Math.max(AXIS_LEFT, sweepX), RULER_TOP, Math.max(0, W - Math.max(AXIS_LEFT, sweepX)), H - RULER_TOP);
        bctx.clip();
        bctx.globalAlpha = 0.06;
        bctx.fillStyle = 'rgb(206, 214, 228)';
        roundRect(bctx, x0, y, w, noteH, 3);
        bctx.fill();
        bctx.globalAlpha = 0.22;
        bctx.strokeStyle = '#9aa6ba';
        bctx.stroke();
        bctx.restore();
      }

      if (!sweepVisualActive || sweepX > AXIS_LEFT) {
        bctx.save();
        if (sweepVisualActive) {
          bctx.beginPath();
          bctx.rect(AXIS_LEFT, RULER_TOP, Math.max(0, sweepX - AXIS_LEFT), H - RULER_TOP);
          bctx.clip();
        }
        bctx.globalAlpha = isDimmed ? 0.06 : (isFocused && !markerMode ? 0.24 : 0.16);
        bctx.fillStyle = `rgb(${pal.rgb})`;
        roundRect(bctx, x0, y, w, noteH, 3);
        bctx.fill();

        bctx.globalAlpha = isDimmed ? 0.14 : (isFocused && !markerMode ? 0.7 : 0.45);
        bctx.strokeStyle = pal.hex;
        bctx.stroke();
        bctx.restore();
      }
    }
    bctx.globalAlpha = 1;
  }

  // 6. Pitch Contours (f0): monochrome silver ahead of assignment sweep, voice color behind
  if (appState.showPitch && appState.lanesData && appState.lanesMeta.frames > 0) {
    const voicePaths = buildVoicePaths(0, appState.lanesMeta.frames - 1, W);
    const count = voicePaths.length;
    const order = [];
    for (let v = 0; v < count; v++) if (!focus.has(v)) order.push(v);
    for (let v = 0; v < count; v++) if (focus.has(v)) order.push(v);

    bctx.lineCap = 'round';
    bctx.lineJoin = 'round';
    for (const v of order) {
      const path = voicePaths[v];
      const pal = VOICE_PALETTE[v % VOICE_PALETTE.length];
      const isMuted = appState.voiceMix[v]?.mute;
      const isFocused = focus.has(v);

      if (sweepVisualActive && sweepX < W) {
        bctx.save();
        bctx.beginPath();
        bctx.rect(Math.max(AXIS_LEFT, sweepX), RULER_TOP, Math.max(0, W - Math.max(AXIS_LEFT, sweepX)), H - RULER_TOP);
        bctx.clip();
        bctx.globalAlpha = 0.82;
        bctx.strokeStyle = CANVAS_BG;
        bctx.lineWidth = 4.6;
        bctx.stroke(path);
        bctx.strokeStyle = 'rgba(220, 228, 240, 0.76)';
        bctx.lineWidth = 2.4;
        bctx.stroke(path);
        bctx.restore();
      }

      if (!sweepVisualActive || sweepX > AXIS_LEFT) {
        bctx.save();
        if (sweepVisualActive && sweepX < W) {
          bctx.beginPath();
          bctx.rect(AXIS_LEFT, RULER_TOP, Math.max(0, sweepX - AXIS_LEFT), H - RULER_TOP);
          bctx.clip();
        }
        if (isMuted) {
          bctx.globalAlpha = markerMode ? 0.45 : 0.15;
          bctx.strokeStyle = pal.hex;
          bctx.lineWidth = 3.0;
          bctx.stroke(path);
        } else if (focusActive && !isFocused && !markerMode) {
          bctx.globalAlpha = 0.22;
          bctx.strokeStyle = pal.hex;
          bctx.lineWidth = 1.8;
          bctx.stroke(path);
        } else {
          // In Marker mode, keep every voice crisp and readable so lines are easy to recolor
          const emphasize = isFocused && !markerMode;
          bctx.globalAlpha = (markerMode && focusActive && !isFocused) ? 0.82 : 1;
          bctx.strokeStyle = CANVAS_BG;
          bctx.lineWidth = emphasize ? 8.5 : 5.5;
          bctx.stroke(path);
          bctx.strokeStyle = pal.hex;
          bctx.lineWidth = emphasize ? 5.0 : 3.2;
          bctx.stroke(path);
        }
        bctx.restore();
      }
      bctx.globalAlpha = 1;
    }
  }

  bctx.restore(); // end plot clip

  if (appState.assignSweepActive) {
    stepAssignSweep();
    if (appState.assignSweepActive) {
      requestBaseDraw();
    }
  }

  // 7. Left Pitch Axis Rail
  bctx.fillStyle = '#0e1118';
  bctx.fillRect(0, 0, AXIS_LEFT, H);
  bctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  bctx.lineWidth = 1;
  bctx.beginPath();
  bctx.moveTo(AXIS_LEFT + 0.5, 0);
  bctx.lineTo(AXIS_LEFT + 0.5, H);
  bctx.stroke();

  bctx.font = '500 10px "Manrope", "Instrument Sans", -apple-system, sans-serif';
  bctx.textAlign = 'right';
  bctx.textBaseline = 'middle';
  const pxPerSemitone = Math.abs(midiToY(61) - midiToY(60));
  for (let m = minM; m <= maxM; m++) {
    const y = midiToY(m);
    if (y < RULER_TOP + 6 || y > H - 6) continue;
    const pc = ((m % 12) + 12) % 12;
    const isC = pc === 0;
    const isNatural = pc === 0 || pc === 2 || pc === 4 || pc === 5 || pc === 7 || pc === 9 || pc === 11;
    if (!isC && !(isNatural && pxPerSemitone >= 13)) continue;
    bctx.fillStyle = m === 60 ? '#38bdf8' : (isC ? 'rgba(255, 255, 255, 0.88)' : 'rgba(235, 238, 245, 0.45)');
    bctx.fillText(midiName(m), AXIS_LEFT - 7, y);
  }

  // 8. Top Bar / Time Ruler (top 9px reserved for cycle bar, lower band for bar & time labels)
  bctx.fillStyle = '#11151e';
  bctx.fillRect(AXIS_LEFT, 0, W - AXIS_LEFT, RULER_TOP);
  bctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  bctx.fillRect(AXIS_LEFT, 0, W - AXIS_LEFT, 9);
  bctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  bctx.beginPath();
  bctx.moveTo(0, RULER_TOP + 0.5);
  bctx.lineTo(W, RULER_TOP + 0.5);
  bctx.stroke();

  bctx.font = '500 9.5px "Manrope", "Instrument Sans", -apple-system, sans-serif';
  bctx.textAlign = 'left';
  bctx.textBaseline = 'middle';
  const minLabelGap = 68;
  let lastLabelX = -1000;
  for (let absBeat = firstBeat; absBeat <= lastBeat; absBeat++) {
    if (((absBeat % beatsPerBar) + beatsPerBar) % beatsPerBar !== 0) continue;
    const t = (absBeat - startBeat) * secPerBeat;
    const x = timeToX(t);
    if (x < AXIS_LEFT || x > W - 24 || x - lastLabelX < minLabelGap) continue;
    const barNum = Math.floor(absBeat / beatsPerBar) + 1;
    bctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    bctx.fillText(`${barNum}`, x + 4, 15);
    bctx.fillStyle = 'rgba(235, 238, 245, 0.44)';
    bctx.fillText(`${Math.max(0, t).toFixed(1)}s`, x + 4, 24);
    lastLabelX = x;
  }

  bctx.restore();
}

// --- Layer 3 (Dynamic Overlay Canvas: Playhead + Spotlight + Selection + Drag Box) ---
function drawOverlayStage() {
  const dpr = window.devicePixelRatio || 1;
  const W = stageWidth();
  const H = stageHeight();
  const pw = Math.round(W * dpr);
  const ph = Math.round(H * dpr);
  if (stageOverlay.width !== pw || stageOverlay.height !== ph) {
    stageOverlay.width = pw;
    stageOverlay.height = ph;
  }

  octx.save();
  octx.scale(dpr, dpr);
  octx.clearRect(0, 0, W, H);

  // 0. Live Transfer Waveform (left-to-right real-time capture visualization)
  if (appState.state === 'armed' || appState.state === 'capturing') {
    const plotW = Math.max(1, W - AXIS_LEFT - MARGIN_RIGHT);
    const plotH = Math.max(1, H - RULER_TOP - MARGIN_BOTTOM);
    const midY = RULER_TOP + plotH * 0.5;

    octx.fillStyle = 'rgba(11, 13, 17, 0.88)';
    octx.fillRect(AXIS_LEFT, RULER_TOP, plotW, plotH);

    // Center baseline
    octx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    octx.lineWidth = 1;
    octx.beginPath();
    octx.moveTo(AXIS_LEFT, midY);
    octx.lineTo(AXIS_LEFT + plotW, midY);
    octx.stroke();

    if (appState.state === 'armed') {
      octx.fillStyle = '#ffd166';
      octx.font = '600 13px -apple-system, BlinkMacSystemFont, sans-serif';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillText('Transfer Armed - Press Play in your DAW to begin capturing', AXIS_LEFT + plotW * 0.5, midY - 8);
      octx.fillStyle = 'rgba(235, 238, 245, 0.55)';
      octx.font = '500 11px -apple-system, BlinkMacSystemFont, sans-serif';
      octx.fillText('Recording stops automatically when DAW playback stops', AXIS_LEFT + plotW * 0.5, midY + 14);
    } else {
      const peaks = appState.livePeaks;
      const bucketSec = 0.05;
      const spanSec = Math.max(10.0, appState.capturedSeconds * 1.15);
      const maxBarH = plotH * 0.42;

      octx.fillStyle = 'rgba(255, 69, 58, 0.78)';
      const barW = Math.max(1.5, (bucketSec / spanSec) * plotW * 0.82);
      for (let i = 0; i < peaks.length; i++) {
        const t = i * bucketSec;
        const x = AXIS_LEFT + (t / spanSec) * plotW;
        const h = Math.max(2, Math.min(1, peaks[i]) * maxBarH);
        octx.fillRect(x, midY - h, barW, h * 2);
      }

      // Live capture head
      const headX = AXIS_LEFT + Math.min(1, appState.capturedSeconds / spanSec) * plotW;
      octx.strokeStyle = '#ff453a';
      octx.lineWidth = 1.5;
      octx.beginPath();
      octx.moveTo(headX, RULER_TOP);
      octx.lineTo(headX, H - MARGIN_BOTTOM);
      octx.stroke();

      octx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      octx.font = '600 11px "Manrope", "Instrument Sans", -apple-system, sans-serif';
      octx.textAlign = 'left';
      octx.textBaseline = 'top';
      octx.fillText(`TRANSFERRING  ${appState.capturedSeconds.toFixed(1)}s`, AXIS_LEFT + 12, RULER_TOP + 10);
    }

    octx.restore();
    return;
  }

  // 0b. Analyzing Stage Scanline & Real-Time Voice Assignment Beam
  const isAnalyzingNow = appState.state === 'analyzing' || appState.state === 'cancelling';
  const showAssignBeam = Boolean(appState.lanesData) && appState.assignSweepActive && !prefersReducedMotion();
  if (isAnalyzingNow || showAssignBeam) {
    const plotW = Math.max(1, W - AXIS_LEFT - MARGIN_RIGHT);
    const plotH = Math.max(1, H - RULER_TOP - MARGIN_BOTTOM);
    const norm = Math.max(0, Math.min(1, appState.progress || 0));
    const beamX = showAssignBeam
      ? (AXIS_LEFT + Math.max(0, Math.min(1, appState.assignSweep)) * plotW)
      : (AXIS_LEFT + norm * plotW);

    if (!appState.lanesData && !appState.specCanvas) {
      octx.fillStyle = 'rgba(9, 11, 16, 0.68)';
      octx.fillRect(AXIS_LEFT, RULER_TOP, plotW, plotH);
    } else if (beamX < AXIS_LEFT + plotW) {
      octx.fillStyle = showAssignBeam ? 'rgba(9, 11, 16, 0.14)' : 'rgba(9, 11, 16, 0.24)';
      octx.fillRect(beamX, RULER_TOP, AXIS_LEFT + plotW - beamX, plotH);
    }

    if (!prefersReducedMotion() && (appState.state === 'analyzing' || showAssignBeam)) {
      const trailStart = Math.max(AXIS_LEFT, beamX - 58);
      const grad = octx.createLinearGradient(trailStart, 0, beamX, 0);
      grad.addColorStop(0, 'rgba(220, 230, 245, 0)');
      grad.addColorStop(1, showAssignBeam ? 'rgba(220, 232, 250, 0.18)' : 'rgba(213, 220, 230, 0.14)');
      octx.fillStyle = grad;
      octx.fillRect(trailStart, RULER_TOP, Math.max(0, beamX - trailStart), plotH);
    }

    octx.strokeStyle = showAssignBeam ? 'rgba(232, 240, 255, 0.85)' : 'rgba(213, 220, 230, 0.72)';
    octx.lineWidth = showAssignBeam ? 1.6 : 1.4;
    octx.beginPath();
    octx.moveTo(beamX, RULER_TOP);
    octx.lineTo(beamX, H - MARGIN_BOTTOM);
    octx.stroke();

    // Voice lock-in nodes where the assignment scanhead crosses each pitch contour
    if (showAssignBeam && appState.showPitch && appState.lanesMeta.frames > 0) {
      const { frames, lanes, hopSeconds } = appState.lanesMeta;
      const sweepFrame = Math.round(xToTime(beamX) / hopSeconds);
      if (sweepFrame >= 0 && sweepFrame < frames) {
        for (let l = 0; l < lanes; l++) {
          const mNow = appState.lanesData[sweepFrame * lanes + l];
          if (mNow > 0) {
            const py = midiToY(mNow);
            if (py >= RULER_TOP && py <= H) {
              const v = laneVoiceAt(sweepFrame, l);
              const pal = VOICE_PALETTE[v % VOICE_PALETTE.length];
              octx.fillStyle = `rgba(${pal.rgb}, 0.42)`;
              octx.beginPath();
              octx.arc(beamX, py, 8.5, 0, Math.PI * 2);
              octx.fill();

              octx.fillStyle = pal.hex;
              octx.beginPath();
              octx.arc(beamX, py, 4.6, 0, Math.PI * 2);
              octx.fill();

              octx.fillStyle = '#ffffff';
              octx.beginPath();
              octx.arc(beamX, py, 2.2, 0, Math.PI * 2);
              octx.fill();
            }
          }
        }
      }
    }

    if (isAnalyzingNow) {
      const phaseLabel = appState.analysisPhase || (appState.state === 'cancelling' ? 'Stopping...' : 'Analyzing...');
      const pctText = `${Math.round(norm * 100)}%`;
      const pillLabel = `${phaseLabel}  ${pctText}`;
      octx.font = '600 11.5px "Instrument Sans", -apple-system, sans-serif';
      const textW = octx.measureText(pillLabel).width;
      const pillW = Math.min(plotW - 24, Math.max(170, textW + 28));
      const pillH = 28;
      const px = AXIS_LEFT + (plotW - pillW) * 0.5;
      const hasVisual = Boolean(appState.lanesData || appState.specCanvas);
      const py = RULER_TOP + (hasVisual ? 14 : plotH * 0.5 - pillH * 0.5);

      octx.fillStyle = 'rgba(18, 22, 30, 0.84)';
      octx.strokeStyle = 'rgba(213, 220, 230, 0.24)';
      octx.lineWidth = 1;
      roundRect(octx, px, py, pillW, pillH, 8);
      octx.fill();
      octx.stroke();

      octx.fillStyle = '#d5dce6';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillText(pillLabel, px + pillW * 0.5, py + pillH * 0.5 + 0.5);
    }
  }

  // 1. Ruler cycle bar (dedicated top lane so bar/time labels stay readable)
  if (appState.loopT1 > appState.loopT0 && appState.loopT0 >= 0) {
    const x0 = Math.max(AXIS_LEFT, timeToX(appState.loopT0));
    const x1 = Math.min(W, timeToX(appState.loopT1));
    if (x1 > x0) {
      const on = appState.loopOn;
      octx.fillStyle = on ? 'rgba(255, 214, 10, 0.9)' : 'rgba(255, 255, 255, 0.22)';
      roundRect(octx, x0, 2, x1 - x0, 6, 3);
      octx.fill();
      if (on) {
        octx.fillStyle = 'rgba(255, 214, 10, 0.055)';
        octx.fillRect(x0, RULER_TOP, x1 - x0, H - RULER_TOP);
      }
    }
  }

  // 1b. Active partial re-separation shimmer band
  if (appState.reseparating && appState.resepEndSec > appState.resepStartSec && appState.resepStartSec >= 0) {
    const x0 = Math.max(AXIS_LEFT, timeToX(appState.resepStartSec));
    const x1 = Math.min(W, timeToX(appState.resepEndSec));
    if (x1 > x0) {
      const phase = (performance.now() * 0.0018) % 1;
      const bandW = x1 - x0;
      const grad = octx.createLinearGradient(x0, 0, x1, 0);
      const c0 = Math.max(0, Math.min(1, phase - 0.28));
      const c1 = Math.max(0, Math.min(1, phase));
      const c2 = Math.max(0, Math.min(1, phase + 0.28));
      grad.addColorStop(0, 'rgba(255, 214, 10, 0.05)');
      grad.addColorStop(c0, 'rgba(255, 214, 10, 0.06)');
      grad.addColorStop(c1, 'rgba(255, 214, 10, 0.20)');
      grad.addColorStop(c2, 'rgba(255, 214, 10, 0.06)');
      grad.addColorStop(1, 'rgba(255, 214, 10, 0.05)');
      octx.fillStyle = grad;
      octx.fillRect(x0, RULER_TOP, bandW, H - RULER_TOP);
      octx.strokeStyle = 'rgba(255, 214, 10, 0.42)';
      octx.lineWidth = 1;
      octx.beginPath();
      octx.moveTo(x0 + 0.5, RULER_TOP);
      octx.lineTo(x0 + 0.5, H);
      octx.moveTo(x1 - 0.5, RULER_TOP);
      octx.lineTo(x1 - 0.5, H);
      octx.stroke();
    }
  }

  // 2. Marquee selection (time + pitch box)
  const marquee = appState.dragOp && appState.dragOp.kind === 'marquee' && appState.dragOp.moved
    ? { t0: appState.dragOp.t0, t1: appState.dragOp.t1, m0: appState.dragOp.m0, m1: appState.dragOp.m1 }
    : (hasSelection() ? { t0: appState.selT0, t1: appState.selT1, m0: appState.selM0, m1: appState.selM1 } : null);
  if (marquee) {
    const x0 = Math.max(AXIS_LEFT, timeToX(Math.min(marquee.t0, marquee.t1)));
    const x1 = Math.min(W, timeToX(Math.max(marquee.t0, marquee.t1)));
    const y0 = Math.max(RULER_TOP, midiToY(Math.max(marquee.m0, marquee.m1)));
    const y1 = Math.min(H, midiToY(Math.min(marquee.m0, marquee.m1)));
    if (x1 > x0 && y1 > y0) {
      octx.fillStyle = 'rgba(10, 132, 255, 0.10)';
      octx.fillRect(x0, y0, x1 - x0, y1 - y0);
      octx.strokeStyle = 'rgba(10, 132, 255, 0.75)';
      octx.lineWidth = 1;
      octx.setLineDash([4, 3]);
      octx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
      octx.setLineDash([]);
      strokeHitRuns(framesInBox(marquee.t0, marquee.t1, marquee.m0, marquee.m1), (run) => {
        octx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        octx.lineWidth = 2;
        octx.stroke(run);
      });
    }
  }

  // 3. Hover highlight (what a click or brush would touch)
  drawHoverHighlight(W);

  // 4. Live drag previews
  drawDragPreview(appState.dragOp || appState.pendingPreview);

  // 5. Tool cursor feedback (Marker / Erase brush ring + target voice pill, Pen voice dot + Snap/Free badge)
  if ((appState.tool === 'marker' || appState.tool === 'erase') && isHoverInPlot(W, H)) {
    const r = BRUSH_RADII[appState.brushIdx];
    const vHex = targetVoiceHex();
    octx.strokeStyle = appState.tool === 'erase' ? 'rgba(255, 69, 58, 0.9)' : vHex;
    octx.lineWidth = 1.25;
    octx.beginPath();
    octx.arc(appState.hoverX, appState.hoverY, r, 0, Math.PI * 2);
    octx.stroke();
    octx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    octx.lineWidth = 0.75;
    octx.beginPath();
    octx.arc(appState.hoverX, appState.hoverY, r + 1.2, 0, Math.PI * 2);
    octx.stroke();

    if (appState.tool === 'marker') {
      const vNum = String(appState.selectedVoice + 1);
      const bx = Math.min(W - 24, appState.hoverX + r + 6);
      const by = Math.max(RULER_TOP + 4, appState.hoverY - 9);
      octx.fillStyle = 'rgba(18, 22, 30, 0.88)';
      octx.strokeStyle = vHex;
      octx.lineWidth = 1;
      roundRect(octx, bx, by, 18, 17, 5);
      octx.fill();
      octx.stroke();
      octx.font = '700 10px "Manrope", "Instrument Sans", -apple-system, sans-serif';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillStyle = vHex;
      octx.fillText(vNum, bx + 9, by + 9);
    }
  } else if (appState.tool === 'pen' && isHoverInPlot(W, H)) {
    const vHex = targetVoiceHex();
    octx.fillStyle = vHex;
    octx.beginPath();
    octx.arc(appState.hoverX, appState.hoverY, 3.2, 0, Math.PI * 2);
    octx.fill();
    octx.strokeStyle = 'rgba(9, 11, 16, 0.85)';
    octx.lineWidth = 1.2;
    octx.stroke();

    const tag = `${appState.selectedVoice + 1} · ${appState.shiftDown ? 'Free' : 'Snap'}`;
    const pillW = 48;
    const bx = Math.min(W - pillW - 6, appState.hoverX + 10);
    const by = Math.max(RULER_TOP + 4, appState.hoverY - 22);
    octx.fillStyle = 'rgba(20, 24, 33, 0.84)';
    octx.strokeStyle = vHex;
    octx.lineWidth = 1;
    roundRect(octx, bx, by, pillW, 17, 5);
    octx.fill();
    octx.stroke();
    octx.font = '600 9.5px "Instrument Sans", -apple-system, sans-serif';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillStyle = appState.shiftDown ? '#ffd60a' : 'rgba(255, 255, 255, 0.92)';
    octx.fillText(tag, bx + pillW * 0.5, by + 9);
  }

  // 6. Playhead Line & Active Pitch Intersection Dots
  if (appState.durationSeconds > 0 && appState.playhead >= appState.viewT0 && appState.playhead <= appState.viewT1) {
    const px = timeToX(appState.playhead);
    if (px >= AXIS_LEFT && px <= W) {
      // Subtle playhead halo + crisp line
      octx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      octx.lineWidth = 4;
      octx.beginPath();
      octx.moveTo(px, RULER_TOP);
      octx.lineTo(px, H);
      octx.stroke();

      octx.strokeStyle = '#e6f4ff';
      octx.lineWidth = 1.25;
      octx.beginPath();
      octx.moveTo(px, RULER_TOP);
      octx.lineTo(px, H);
      octx.stroke();

      // Ruler cap triangle
      octx.fillStyle = '#0a84ff';
      octx.beginPath();
      octx.moveTo(px, RULER_TOP);
      octx.lineTo(px - 5, RULER_TOP - 8);
      octx.lineTo(px + 5, RULER_TOP - 8);
      octx.closePath();
      octx.fill();

      // Spotlight dots where playhead crosses each active voice pitch
      if (appState.showPitch && appState.lanesData && appState.lanesMeta.frames > 0) {
        const { frames, lanes, hopSeconds } = appState.lanesMeta;
        const phFrame = Math.round(appState.playhead / hopSeconds);
        if (phFrame >= 0 && phFrame < frames) {
          for (let l = 0; l < lanes; l++) {
            const v = laneVoiceAt(phFrame, l);
            if (appState.voiceMix[v]?.mute) continue;
            const mNow = appState.lanesData[phFrame * lanes + l];
            if (mNow > 0) {
              const py = midiToY(mNow);
              if (py >= RULER_TOP && py <= H) {
                const pal = VOICE_PALETTE[v % VOICE_PALETTE.length];
                const isSel = isLaneFocused(v);
                octx.fillStyle = `rgba(${pal.rgb}, 0.35)`;
                octx.beginPath();
                octx.arc(px, py, isSel ? 7 : 5.5, 0, Math.PI * 2);
                octx.fill();

                octx.fillStyle = '#ffffff';
                octx.beginPath();
                octx.arc(px, py, isSel ? 3.2 : 2.5, 0, Math.PI * 2);
                octx.fill();
              }
            }
          }
        }
      }
    }
  }

  octx.restore();
}

// --- Overlay helpers ---
function isHoverInPlot(W, H) {
  return appState.hoverX >= AXIS_LEFT && appState.hoverX <= W && appState.hoverY >= RULER_TOP && appState.hoverY <= H;
}

function targetVoiceHex() {
  return VOICE_PALETTE[appState.selectedVoice % VOICE_PALETTE.length].hex;
}

// Calls draw(path, lane) for each run of adjacent hit frames.
function strokeHitRuns(hits, draw, midiOf = laneMidiAt) {
  if (!hits || hits.length === 0) return;
  const { hopSeconds } = appState.lanesMeta;
  octx.lineCap = 'round';
  octx.lineJoin = 'round';
  for (const run of hitRuns(hits)) {
    const path = new Path2D();
    let first = true;
    for (let f = run.f0; f <= run.f1; f++) {
      const m = midiOf(f, run.lane);
      if (m <= 0) { first = true; continue; }
      const x = timeToX(f * hopSeconds);
      const y = midiToY(m);
      if (first) { path.moveTo(x, y); path.lineTo(x + 0.01, y); first = false; } else path.lineTo(x, y);
    }
    draw(path, run.lane);
  }
}

const HOVER_PICK_PX = 9;

function drawHoverHighlight(W) {
  if (appState.dragOp || !appState.lanesData || !isHoverInPlot(W, stageHeight())) return;
  const tool = appState.tool;
  const hoverStyle = (path) => {
    octx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    octx.lineWidth = 11;
    octx.stroke(path);
  };
  if (tool === 'select' || tool === 'octave') {
    const hit = nearestLine(appState.hoverX, appState.hoverY, HOVER_PICK_PX, stageGeo);
    if (!hit) return;
    const [lo, hi] = contourBounds(hit.lane, hit.frame);
    const hits = [];
    for (let f = lo; f <= hi; f++) hits.push({ frame: f, lane: hit.lane });
    strokeHitRuns(hits, hoverStyle);
    if (tool === 'octave') {
      const label = appState.shiftDown ? '+1 oct' : '-1 oct';
      octx.font = '600 10px "Manrope", "Instrument Sans", -apple-system, sans-serif';
      octx.textAlign = 'left';
      octx.textBaseline = 'bottom';
      octx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      octx.fillText(label, appState.hoverX + 10, appState.hoverY - 8);
    }
  } else if (tool === 'marker' || tool === 'erase') {
    const found = new Map();
    const exclude = tool === 'marker' ? appState.selectedVoice : -1;
    addBrushHits(found, appState.hoverX, appState.hoverY, BRUSH_RADII[appState.brushIdx], stageGeo, exclude);
    strokeHitRuns([...found.values()], hoverStyle);
  }
}

function drawDragPreview(op) {
  if (!op) return;
  if (op.kind === 'marker') {
    const pal = VOICE_PALETTE[op.target % VOICE_PALETTE.length];
    strokeHitRuns([...op.hits.values()], (path) => {
      octx.strokeStyle = CANVAS_BG;
      octx.lineWidth = 6.5;
      octx.stroke(path);
      octx.strokeStyle = pal.hex;
      octx.lineWidth = 3.6;
      octx.stroke(path);
    });
  } else if (op.kind === 'erase') {
    strokeHitRuns([...op.hits.values()], (path) => {
      octx.strokeStyle = 'rgba(255, 69, 58, 0.9)';
      octx.lineWidth = 6;
      octx.stroke(path);
    });
  } else if (op.kind === 'pen' && op.points.length > 0) {
    const pts = [...op.points].sort((a, b) => a.t - b.t);
    const path = new Path2D();
    pts.forEach((p, i) => {
      const x = timeToX(p.t);
      const y = midiToY(p.midi);
      if (i === 0) { path.moveTo(x, y); path.lineTo(x + 0.01, y); } else path.lineTo(x, y);
    });
    const pal = VOICE_PALETTE[op.lane % VOICE_PALETTE.length];
    octx.lineCap = 'round';
    octx.lineJoin = 'round';
    octx.strokeStyle = CANVAS_BG;
    octx.lineWidth = 6.5;
    octx.stroke(path);
    octx.strokeStyle = pal.hex;
    octx.lineWidth = 3.6;
    octx.stroke(path);
    octx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    octx.lineWidth = 1;
    octx.setLineDash([3, 4]);
    octx.stroke(path);
    octx.setLineDash([]);
  }
}

// Keeps a committed stroke's preview on screen until the edited lanes arrive.
let pendingPreviewTimer = null;
function holdPendingPreview(op) {
  appState.pendingPreview = op;
  if (pendingPreviewTimer) clearTimeout(pendingPreviewTimer);
  pendingPreviewTimer = setTimeout(clearPendingPreview, 1500);
}
function clearPendingPreview() {
  if (pendingPreviewTimer) clearTimeout(pendingPreviewTimer);
  pendingPreviewTimer = null;
  if (appState.pendingPreview) {
    appState.pendingPreview = null;
    requestOverlayDraw();
  }
}

// --- Baked Minimap Background + Fast Viewport/Playhead Overlay ---
function bakeMinimapBackground() {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(300, minimap.clientWidth || 800);
  const H = Math.max(14, minimap.clientHeight || 16);
  const off = document.createElement('canvas');
  off.width = Math.round(W * dpr);
  off.height = Math.round(H * dpr);
  const c = off.getContext('2d');
  c.scale(dpr, dpr);
  c.clearRect(0, 0, W, H);

  const dur = Math.max(0.1, appState.durationSeconds || 1);
  if (appState.lanesData && appState.lanesMeta.frames > 0) {
    const { frames, lanes, hopSeconds } = appState.lanesMeta;
    const step = Math.max(1, Math.floor(frames / W));
    c.globalAlpha = 0.65;
    for (let l = 0; l < lanes; l++) {
      for (let f = 0; f < frames; f += step) {
        const m = appState.lanesData[f * lanes + l];
        if (m > 0) {
          const v = laneVoiceAt(f, l);
          c.fillStyle = VOICE_PALETTE[v % VOICE_PALETTE.length].hex;
          const x = ((f * hopSeconds) / dur) * W;
          const y = H - ((m - 36) / 60) * H;
          c.fillRect(x, Math.max(1, Math.min(H - 2, y)), 1.5, 1.5);
        }
      }
    }
  }
  appState.minimapBgCanvas = off;
}

function drawMinimap() {
  const dpr = window.devicePixelRatio || 1;
  const W = minimap.clientWidth || 600;
  const H = minimap.clientHeight || 16;
  const pw = Math.round(W * dpr);
  const ph = Math.round(H * dpr);
  if (minimap.width !== pw || minimap.height !== ph) {
    minimap.width = pw;
    minimap.height = ph;
  }

  mctx.save();
  mctx.scale(dpr, dpr);
  mctx.clearRect(0, 0, W, H);

  if (appState.minimapBgCanvas) {
    mctx.drawImage(appState.minimapBgCanvas, 0, 0, W, H);
  }

  const dur = Math.max(0.1, appState.durationSeconds || 1);
  const vx0 = Math.max(0, (appState.viewT0 / dur) * W);
  const vx1 = Math.min(W, (appState.viewT1 / dur) * W);
  mctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  mctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  mctx.lineWidth = 1;
  roundRect(mctx, vx0 + 0.5, 1.5, Math.max(10, vx1 - vx0 - 1), H - 3, 3);
  mctx.fill();
  mctx.stroke();

  if (appState.durationSeconds > 0) {
    const px = (appState.playhead / dur) * W;
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = 1.2;
    mctx.beginPath();
    mctx.moveTo(px, 0);
    mctx.lineTo(px, H);
    mctx.stroke();
  }

  mctx.restore();
}

// --- Sliding Tool Bar Indicator ---
function updateToolIndicator() {
  const bar = $('toolBar');
  const ind = $('toolIndicator');
  const activeBtn = bar?.querySelector('.tool-btn.is-active');
  if (!bar || !ind || !activeBtn) return;
  const barRect = bar.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  const offsetX = btnRect.left - barRect.left - 2;
  ind.style.width = `${btnRect.width}px`;
  ind.style.transform = `translateX(${offsetX}px)`;
}

const TOOL_CURSORS = { select: 'default', marker: 'none', pen: 'crosshair', octave: 'pointer', erase: 'none' };

function setTool(t) {
  appState.tool = t;
  document.querySelectorAll('.tool-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.tool === t);
  });
  stageOverlay.style.cursor = TOOL_CURSORS[t] || 'default';
  updateToolIndicator();
  updateVoiceRowStates();
  requestBaseDraw();
}

function setBrush(idx) {
  appState.brushIdx = Math.max(0, Math.min(BRUSH_RADII.length - 1, idx));
  document.querySelectorAll('#brushSeg .mini-seg-btn').forEach((b) => {
    b.classList.toggle('is-active', parseInt(b.dataset.brush, 10) === appState.brushIdx);
  });
  requestOverlayDraw();
}

function setLayer(which, on) {
  if (which === 'notes') appState.showNotes = on;
  else appState.showSpec = on;
  const btn = $(which === 'notes' ? 'toggleMidiBtn' : 'toggleSpecBtn');
  btn.classList.toggle('is-active', on);
  btn.setAttribute('aria-pressed', String(on));
  requestBaseDraw();
}

// --- Part focus: focused voices == soloed voices, so the sidebar S buttons stay in sync ---
function voiceCount() {
  return Math.max(1, appState.numVoices || appState.voices || 4);
}

function focusedLanes() {
  const out = new Set();
  const n = voiceCount();
  for (let i = 0; i < n; i++) if (appState.voiceMix[i].solo) out.add(i);
  return out;
}

function isLaneFocused(l) {
  return Boolean(appState.voiceMix[l]?.solo);
}

const tempUnmutedForSolo = new Set();

function sendVoiceMix(i) {
  const vm = appState.voiceMix[i];
  sendToHost('set-voice-mix', { voice: i, gain: vm.gain, pan: vm.pan, mute: vm.mute, solo: vm.solo });
}

function applyFocus(nextSet) {
  const n = voiceCount();
  for (let i = 0; i < n; i++) {
    const want = nextSet.has(i);
    let changed = false;
    if (appState.voiceMix[i].solo !== want) {
      appState.voiceMix[i].solo = want;
      changed = true;
    }
    if (!want && tempUnmutedForSolo.has(i)) {
      tempUnmutedForSolo.delete(i);
      if (!appState.voiceMix[i].mute) {
        appState.voiceMix[i].mute = true;
        changed = true;
      }
    }
    if (changed) {
      sendVoiceMix(i);
    }
  }
  updateVoiceRowStates();
  requestBaseDraw();
}

// Plain click: focus and solo only this voice (again on the sole focused voice clears).
// Shift+click: add or remove this voice from the focused set.
function handleLaneClick(lane, additive) {
  const cur = focusedLanes();
  let next;
  if (additive) {
    next = new Set(cur);
    if (next.has(lane)) next.delete(lane);
    else next.add(lane);
  } else if (cur.size === 1 && cur.has(lane)) {
    next = new Set();
  } else {
    next = new Set([lane]);
  }
  // Temporarily unmute while soloed so it isn't silent, restoring saved mute when un-soloed.
  if (next.has(lane) && appState.voiceMix[lane]?.mute) {
    tempUnmutedForSolo.add(lane);
    appState.voiceMix[lane].mute = false;
    sendVoiceMix(lane);
  }
  appState.selectedVoice = lane;
  applyFocus(next);
}

// Pro-standard slider interactions: double-click reset, Shift+drag fine scrub, and wheel fine adjust.
function enhanceSlider(el, { defaultValue, onChange, fineFactor = 0.2 }) {
  if (!el) return;
  const min = parseFloat(el.min || '0');
  const max = parseFloat(el.max || '1');
  const step = parseFloat(el.step || '0.01');
  const clampVal = (v) => {
    const clamped = Math.max(min, Math.min(max, v));
    return Math.round((clamped - min) / step) * step + min;
  };
  const applyVal = (v, fireChange = false) => {
    const next = clampVal(v);
    el.value = String(next);
    if (typeof onChange === 'function') onChange(next, fireChange);
    else el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  el.addEventListener('dblclick', (ev) => {
    ev.stopPropagation();
    applyVal(defaultValue, true);
  });

  el.addEventListener('mousedown', (ev) => {
    if (!ev.shiftKey || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const startX = ev.clientX;
    const startVal = parseFloat(el.value);
    const width = Math.max(60, el.getBoundingClientRect().width);
    const span = max - min;
    const onMove = (mv) => {
      const delta = ((mv.clientX - startX) / width) * span * fineFactor;
      applyVal(startVal + delta, false);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (typeof onChange === 'function') onChange(parseFloat(el.value), true);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });

  el.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const dir = ev.deltaY < 0 ? 1 : -1;
    const mult = ev.shiftKey ? 0.5 : 1.0;
    const delta = Math.max(step, step * mult) * dir;
    applyVal(parseFloat(el.value) + delta, true);
  }, { passive: false });
}

function clearFocus() {
  if (appState.residualMix.solo) {
    appState.residualMix.solo = false;
    sendToHost('set-residual-mix', appState.residualMix);
    $('resSoloBtn')?.classList.remove('is-solo');
  }
  applyFocus(new Set());
}

// --- Marquee selection (editing) ---
function hasSelection() {
  return appState.selT0 >= 0 && appState.selT1 > appState.selT0;
}

function selectionHits() {
  if (!hasSelection()) return [];
  return framesInBox(appState.selT0, appState.selT1, appState.selM0, appState.selM1);
}

function clearSelection() {
  appState.selT0 = -1;
  appState.selT1 = -1;
  updateSelectionPill();
  requestOverlayDraw();
}

function updateSelectionPill() {
  const pill = $('selectionPill');
  const hasSel = hasSelection();
  if (pill) {
    pill.classList.toggle('hidden', !hasSel);
    if (hasSel) {
      $('selRangeLabel').textContent = `${appState.selT0.toFixed(2)}s - ${appState.selT1.toFixed(2)}s`;
    }
  }
  const rangeMeta = $('exportRangeMeta');
  if (rangeMeta) {
    rangeMeta.textContent = hasSel
      ? `MIDI scope: Selection (${appState.selT0.toFixed(2)}s - ${appState.selT1.toFixed(2)}s)`
      : 'MIDI scope: Full clip';
  }
}

function assignSelectionTo(voice) {
  const hits = selectionHits().filter((h) => laneVoiceAt(h.frame, h.lane) !== voice);
  if (hits.length === 0) return;
  const hitMap = new Map();
  for (const h of hits) hitMap.set(`${h.frame}:${h.lane}`, h);
  sendToHost('edit-marker', { targetLane: voice, hits: hits.map((h) => ({ frame: h.frame, srcLane: h.lane })) });
  holdPendingPreview({ kind: 'marker', target: voice, hits: hitMap });
  requestOverlayDraw();
}

function eraseSelection() {
  const hits = selectionHits();
  if (hits.length === 0) return;
  const hitMap = new Map();
  for (const h of hits) hitMap.set(`${h.frame}:${h.lane}`, h);
  sendToHost('edit-erase-frames', { hits });
  holdPendingPreview({ kind: 'erase', hits: hitMap });
  requestOverlayDraw();
}

// --- Ruler cycle (loop audition), independent of the marquee ---
function hasLoopRange() {
  return appState.loopT0 >= 0 && appState.loopT1 > appState.loopT0 + 0.05;
}

function syncLoop() {
  if (appState.loopOn && hasLoopRange()) {
    sendToHost('transport-loop', { startSec: appState.loopT0, endSec: appState.loopT1 });
  } else {
    sendToHost('transport-loop', { startSec: -1, endSec: -1 });
  }
  requestOverlayDraw();
}

function toggleLoop() {
  if (!hasLoopRange()) {
    // No cycle drawn yet: take it from the marquee selection when there is one.
    if (!hasSelection()) return;
    appState.loopT0 = appState.selT0;
    appState.loopT1 = appState.selT1;
    appState.loopOn = true;
  } else {
    appState.loopOn = !appState.loopOn;
  }
  syncLoop();
}

// --- Left Sidebar: Voice Track Inspector (Scales cleanly to 7 voices) ---
function rebuildVoiceSidebar() {
  const container = $('voiceCapsules');
  const count = Math.max(1, appState.numVoices || appState.voices || 4);
  $('sidebarVoiceCount').textContent = String(count);
  container.innerHTML = '';
  meterFillEls.fill(null);

  for (let i = 0; i < count; i++) {
    const vm = appState.voiceMix[i];
    const pal = VOICE_PALETTE[i % VOICE_PALETTE.length];
    const row = document.createElement('div');
    row.className = 'voice-row';
    row.dataset.voice = String(i);
    row.style.setProperty('--v-hex', pal.hex);
    row.style.setProperty('--v-rgb', pal.rgb);
    if (vm.mute) row.classList.add('is-muted');

    row.innerHTML = `
      <div class="v-plate">
        <div class="v-top">
          <span class="v-id mono-num">${i + 1}</span>
          <span class="v-name" title="Double-click to rename">${escapeHtml(vm.name)}</span>
          <div class="v-drags v-drags-inline">
            <span class="drag-chip drag-wav" title="Drag ${escapeHtml(vm.name)} WAV to DAW, or click to save">WAV</span>
            <span class="drag-chip drag-mid" title="Drag ${escapeHtml(vm.name)} MIDI to DAW, or click to save">MID</span>
          </div>
        </div>
        <div class="v-controls">
          <div class="sm-well">
            <button class="sm-toggle ${vm.solo ? 'is-solo' : ''}" data-act="solo" title="Solo">S</button>
            <button class="sm-toggle ${vm.mute ? 'is-mute' : ''}" data-act="mute" title="Mute">M</button>
          </div>
          <input class="mac-slider v-slider" type="range" min="0" max="1.5" step="0.02" value="${vm.gain}" title="Volume (Double-click reset, Shift+drag fine)" />
          <span class="v-pan mono-num" title="Drag left/right to pan (Shift fine), double-click to center">${formatPan(vm.pan)}</span>
        </div>
        <div class="v-meter-track"><div class="v-meter-fill"></div></div>
      </div>
    `;

    meterFillEls[i] = row.querySelector('.v-meter-fill');

    setupNativeDrag(
      row.querySelector('.drag-wav'),
      () => (appState.audioExportLocked || !appState.hasAudio)
        ? null
        : { type: 'drag-voice-wav', payload: { voice: i, residualBlend: 0.0 } },
      () => {
        if (!appState.audioExportLocked && appState.hasAudio) {
          sendToHost('save-voice-wav', { voice: i, residualBlend: 0.0 });
        }
      },
    );
    setupNativeDrag(
      row.querySelector('.drag-mid'),
      () => (!appState.hasAudio || appState.notes.length === 0)
        ? null
        : { type: 'drag-voice-midi', payload: { voice: i, rangeStart: appState.selT0, rangeEnd: appState.selT1 } },
      () => {
        if (appState.hasAudio && appState.notes.length > 0) {
          sendToHost('save-voice-midi', { voice: i, rangeStart: appState.selT0, rangeEnd: appState.selT1 });
        }
      },
    );

    // In Marker/Pen mode, row click picks the target voice without soloing/dimming other voices.
    // In Select/8va/Erase mode, row click focuses + solos this voice (Shift adds to the focused set).
    row.addEventListener('click', (ev) => {
      if (ev.target.closest('button, input, .v-pan, .drag-chip, .v-name-input')) return;
      if (appState.tool === 'marker' || appState.tool === 'pen') {
        appState.selectedVoice = i;
        updateVoiceRowStates();
        requestOverlayDraw();
        return;
      }
      handleLaneClick(i, ev.shiftKey);
    });

    // Double-click name to rename inline
    const nameEl = row.querySelector('.v-name');
    nameEl.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'v-name-input';
      input.value = vm.name;
      input.maxLength = 20;
      nameEl.replaceWith(input);
      input.focus();
      input.select();
      const commit = () => {
        const val = input.value.trim() || `Voice ${i + 1}`;
        vm.name = val;
        sendToHost('set-voice-name', { voice: i, name: val });
        rebuildVoiceSidebar();
        rebuildSwapSelects();
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (ke) => {
        if (ke.key === 'Enter') input.blur();
        if (ke.key === 'Escape') { input.value = vm.name; input.blur(); }
      });
    });

    // Solo / Mute
    row.querySelector('[data-act="solo"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      const nextSolo = !vm.solo;
      if (nextSolo && vm.mute) {
        tempUnmutedForSolo.add(i);
        vm.mute = false;
      } else if (!nextSolo && tempUnmutedForSolo.has(i)) {
        tempUnmutedForSolo.delete(i);
        vm.mute = true;
      }
      vm.solo = nextSolo;
      sendVoiceMix(i);
      updateVoiceRowStates();
      requestBaseDraw();
    });
    row.querySelector('[data-act="mute"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      tempUnmutedForSolo.delete(i);
      vm.mute = !vm.mute;
      sendToHost('set-voice-mix', { voice: i, gain: vm.gain, pan: vm.pan, mute: vm.mute, solo: vm.solo });
      rebuildVoiceSidebar();
      requestBaseDraw();
    });

    // Gain slider (with Shift+drag fine, double-click reset to 1.0, wheel)
    const gainEl = row.querySelector('.v-slider');
    const applyGain = (val) => {
      vm.gain = val;
      sendToHost('set-voice-mix', { voice: i, gain: vm.gain, pan: vm.pan, mute: vm.mute, solo: vm.solo });
    };
    gainEl.addEventListener('input', (ev) => {
      ev.stopPropagation();
      applyGain(parseFloat(gainEl.value));
    });
    enhanceSlider(gainEl, { defaultValue: 1.0, onChange: (val) => applyGain(val) });

    // Pan scrub (Shift+drag fine, double-click center, wheel)
    const panEl = row.querySelector('.v-pan');
    panEl.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      vm.pan = 0;
      panEl.textContent = 'C';
      sendToHost('set-voice-mix', { voice: i, gain: vm.gain, pan: 0, mute: vm.mute, solo: vm.solo });
    });
    panEl.addEventListener('mousedown', (ev) => {
      ev.stopPropagation();
      const sx = ev.clientX;
      const startPan = vm.pan;
      const onMove = (mv) => {
        const rate = mv.shiftKey ? 0.0025 : 0.012;
        vm.pan = Math.max(-1, Math.min(1, startPan + (mv.clientX - sx) * rate));
        panEl.textContent = formatPan(vm.pan);
        sendToHost('set-voice-mix', { voice: i, gain: vm.gain, pan: vm.pan, mute: vm.mute, solo: vm.solo });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
    panEl.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const step = ev.shiftKey ? 0.01 : 0.04;
      const dir = ev.deltaY < 0 ? 1 : -1;
      vm.pan = Math.max(-1, Math.min(1, vm.pan + dir * step));
      panEl.textContent = formatPan(vm.pan);
      sendToHost('set-voice-mix', { voice: i, gain: vm.gain, pan: vm.pan, mute: vm.mute, solo: vm.solo });
    }, { passive: false });

    container.appendChild(row);
  }

  updateVoiceRowStates();
  rebuildSwapSelects();
  rebuildExportPopover();
}

function rebuildExportPopover() {
  const list = $('exportVoiceList');
  if (!list) return;
  const count = Math.max(1, appState.numVoices || appState.voices || 4);
  const wavLocked = appState.audioExportLocked || !appState.hasAudio;
  const midiLocked = !appState.hasAudio || appState.notes.length === 0;
  const rangeMeta = $('exportRangeMeta');
  if (rangeMeta) {
    rangeMeta.textContent = hasSelection()
      ? `MIDI scope: Selection (${appState.selT0.toFixed(2)}s - ${appState.selT1.toFixed(2)}s)`
      : 'MIDI scope: Full clip';
  }
  list.innerHTML = '';

  for (let i = 0; i < count; i++) {
    const vm = appState.voiceMix[i];
    const pal = VOICE_PALETTE[i % VOICE_PALETTE.length];
    const row = document.createElement('div');
    row.className = 'export-voice-row';
    row.style.setProperty('--v-hex', pal.hex);
    row.style.setProperty('--v-rgb', pal.rgb);
    row.innerHTML = `
      <span class="export-voice-id mono-num">${i + 1}</span>
      <span class="export-voice-name">${escapeHtml(vm.name)}</span>
      <div class="v-drags">
        <span class="drag-chip drag-wav ${wavLocked ? 'is-locked' : ''}" title="Drag ${escapeHtml(vm.name)} WAV to DAW, or click to save">WAV</span>
        <span class="drag-chip drag-mid ${midiLocked ? 'is-locked' : ''}" title="Drag ${escapeHtml(vm.name)} MIDI to DAW, or click to save">MID</span>
      </div>
    `;
    setupNativeDrag(
      row.querySelector('.drag-wav'),
      () => ({ type: 'drag-voice-wav', payload: { voice: i, residualBlend: 0.0 } }),
      () => { closeExportPopover(); sendToHost('save-voice-wav', { voice: i, residualBlend: 0.0 }); },
      closeExportPopover,
    );
    setupNativeDrag(
      row.querySelector('.drag-mid'),
      () => ({ type: 'drag-voice-midi', payload: { voice: i, rangeStart: appState.selT0, rangeEnd: appState.selT1 } }),
      () => { closeExportPopover(); sendToHost('save-voice-midi', { voice: i, rangeStart: appState.selT0, rangeEnd: appState.selT1 }); },
      closeExportPopover,
    );
    list.appendChild(row);
  }

  const resRow = document.createElement('div');
  resRow.className = 'export-voice-row';
  resRow.innerHTML = `
    <span class="export-voice-id mono-num">R</span>
    <span class="export-voice-name">Residual</span>
    <div class="v-drags">
      <span class="drag-chip drag-wav ${wavLocked ? 'is-locked' : ''}" title="Drag Residual WAV to DAW, or click to save">WAV</span>
    </div>
  `;
  setupNativeDrag(
    resRow.querySelector('.drag-wav'),
    () => ({ type: 'drag-residual-wav', payload: {} }),
    () => { closeExportPopover(); sendToHost('save-residual-wav', {}); },
    closeExportPopover,
  );
  list.appendChild(resRow);
}

function closeExportPopover() {
  $('exportPopover')?.classList.add('hidden');
  $('exportBtn')?.classList.remove('is-open');
}

// Target voice (Marker / Pen), focus, solo and mute styles on the sidebar rows.
function updateVoiceRowStates() {
  const focused = focusedLanes();
  const resSolo = Boolean(appState.residualMix.solo);
  const focusActive = focused.size > 0 || resSolo;
  const isTargetTool = appState.tool === 'marker' || appState.tool === 'pen';
  document.querySelectorAll('#voiceCapsules .voice-row').forEach((el) => {
    const idx = parseInt(el.dataset.voice, 10);
    const isFoc = isLaneFocused(idx);
    const isTarget = isTargetTool && idx === appState.selectedVoice;
    const muted = Boolean(appState.voiceMix[idx]?.mute);
    el.classList.toggle('is-selected', idx === appState.selectedVoice);
    el.classList.toggle('is-target', isTarget);
    el.classList.toggle('is-focused', isFoc);
    el.classList.toggle('is-muted', muted);
    el.classList.toggle('is-dimmed', focusActive && !isFoc && !isTarget);
    el.querySelector('[data-act="solo"]')?.classList.toggle('is-solo', isFoc);
    el.querySelector('[data-act="mute"]')?.classList.toggle('is-mute', muted);
  });
  const resRow = $('residualCapsule');
  if (resRow) {
    resRow.classList.toggle('is-focused', resSolo);
    resRow.classList.toggle('is-muted', Boolean(appState.residualMix.mute));
    resRow.classList.toggle('is-dimmed', focusActive && !resSolo);
  }
  const allBtn = $('focusAllBtn');
  if (allBtn) allBtn.disabled = !focusActive;

}

function rebuildSwapSelects() {
  const count = Math.max(1, appState.numVoices || appState.voices || 4);
  const selA = $('swapA');
  const selB = $('swapB');
  const prevA = parseInt(selA.value, 10) || 0;
  const prevB = parseInt(selB.value, 10) || Math.min(1, count - 1);
  selA.innerHTML = '';
  selB.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const label = `${i + 1}: ${appState.voiceMix[i].name}`;
    selA.add(new Option(label, String(i)));
    selB.add(new Option(label, String(i)));
  }
  selA.value = String(Math.min(prevA, count - 1));
  selB.value = String(Math.min(prevB === prevA ? (prevA + 1) % count : prevB, count - 1));
}

// --- Fast Transport & Meter Tick Update (Zero Heavy DOM Thrashing) ---
function updateTransportReadout() {
  const playBtn = $('playBtn');
  playBtn.classList.toggle('is-playing', appState.playing);
  playBtn.disabled = appState.dawPlaying || !appState.hasAudio;
  $('playLabel').textContent = appState.playing ? 'Stop' : 'Play';
  $('playIcon').innerHTML = appState.playing
    ? '<rect x="3.5" y="3.5" width="9" height="9" rx="1.2" fill="currentColor"/>'
    : '<path d="M4.2 2.5l9.3 5.5-9.3 5.5z" fill="currentColor"/>';
  $('barReadout').textContent = formatBarBeat(appState.playhead);
  $('secReadout').textContent = `${appState.playhead.toFixed(2)}s`;
  $('bpmReadout').textContent = formatBpm(appState.bpm);

  const badge = $('routeBadge');
  if (badge) {
    const route = appState.outputRoute || 'DAW Sync';
    const isDirect = route.startsWith('Direct');
    badge.classList.toggle('hidden', !isDirect);
    if (isDirect) badge.textContent = route;
  }
}

function updateVoiceMeters() {
  for (let i = 0; i < 7; i++) {
    const el = meterFillEls[i];
    if (!el) continue;
    const norm = Math.max(0, Math.min(1, (appState.meters[i] || 0) * 1.65));
    el.style.transform = `scaleX(${norm.toFixed(3)})`;
  }
}

// --- Full UI Control Synchronization (Only on State / Snapshot Changes) ---
function updateUiControls() {
  const busy = appState.state === 'analyzing' || appState.state === 'cancelling';
  const armed = appState.state === 'armed';
  const capturing = appState.state === 'capturing';
  const cap = armed || capturing;

  $('emptyState').classList.toggle('hidden', appState.hasAudio || cap || busy);

  const transferBtn = $('transferBtn');
  transferBtn.classList.toggle('is-capturing', capturing);
  transferBtn.classList.toggle('is-armed', armed);
  if (armed) {
    $('transferLabel').textContent = 'Armed';
  } else if (capturing) {
    $('transferLabel').textContent = `Stop ${appState.capturedSeconds.toFixed(1)}s`;
  } else {
    $('transferLabel').textContent = 'Transfer';
  }

  $('reanalyzeBtn').closest('.tb-group').classList.toggle('hidden', busy);
  $('progressWrap').classList.toggle('hidden', !busy);
  $('statusBadge').classList.toggle('hidden', busy);
  if (busy) {
    const pct = Math.round(appState.progress * 100);
    $('progressFill').style.width = `${pct}%`;
    $('progressText').textContent = `${pct}%`;
  } else {
    const status = $('statusBadge');
    status.textContent = appState.reseparating ? 'Updating audio...' : appState.statusMessage;
    status.title = status.textContent;
  }

  $('statusBadge').classList.toggle('is-updating', (appState.separationDirty || appState.reseparating) && !busy && appState.hasAudio);

  // Lock WAV/MIDI export chips while audio is unavailable or partial re-separation is running
  const wavLocked = appState.audioExportLocked || !appState.hasAudio;
  const midiLocked = !appState.hasAudio || appState.notes.length === 0;
  const exportBtn = $('exportBtn');
  if (exportBtn) exportBtn.disabled = !appState.hasAudio || busy;
  $('expAllStemsBtn')?.classList.toggle('is-locked', wavLocked);
  $('expAllMidiBtn')?.classList.toggle('is-locked', midiLocked);
  document.querySelectorAll('#exportVoiceList .drag-wav, #voiceCapsules .drag-wav').forEach((el) => {
    el.classList.toggle('is-locked', wavLocked);
  });
  document.querySelectorAll('#exportVoiceList .drag-mid, #voiceCapsules .drag-mid').forEach((el) => {
    el.classList.toggle('is-locked', midiLocked);
  });
  $('resDragWav')?.classList.toggle('is-locked', wavLocked);

  $('undoBtn').disabled = busy || !appState.canUndo;
  $('redoBtn').disabled = busy || !appState.canRedo;
  const reanalyzeBtn = $('reanalyzeBtn');
  if (reanalyzeBtn) {
    reanalyzeBtn.disabled = busy || !appState.hasAudio;
    reanalyzeBtn.classList.toggle('is-pending', Boolean(appState.paramsDirty && appState.hasAudio && !busy));
  }
  $('sepAllBtn').disabled = busy || !appState.hasAudio;

  $('voicesSelect').value = String(appState.voices);
  $('toneSlider').value = String(appState.toneLevel);
  $('toneVal').textContent = `${Math.round(appState.toneLevel * 100)}%`;
  $('sensSlider').value = String(appState.sensitivity);
  $('sensVal').textContent = `${Math.round(appState.sensitivity * 100)}%`;
  $('minSlider').value = String(Math.round(appState.minNoteMs));
  $('minVal').textContent = `${Math.round(appState.minNoteMs)}ms`;
  $('quantSelect').value = String(appState.quantizeIndex);
  $('modeSepBtn').classList.toggle('is-active', !appState.monitorOriginal);
  $('modeOrigBtn').classList.toggle('is-active', appState.monitorOriginal);
  $('noteCountLabel').textContent = `${appState.notes.length} notes extracted`;

  // Residual row state
  $('resSoloBtn').classList.toggle('is-solo', appState.residualMix.solo);
  $('resMuteBtn').classList.toggle('is-mute', appState.residualMix.mute);
  $('resGainSlider').value = String(appState.residualMix.gain);
  updateVoiceRowStates();

  updateTransportReadout();
}

// --- Stage Mouse & Wheel Interactions (attached to top overlay canvas) ---
function stagePoint(ev) {
  const rect = stageOverlay.getBoundingClientRect();
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
}

function clampTime(t) {
  return Math.max(0, Math.min(appState.durationSeconds, t));
}

function seekTo(t) {
  appState.playhead = t;
  sendToHost('transport-seek', { seconds: t });
  updateTransportReadout();
  requestOverlayDraw();
}

function penPoint(x, y, free) {
  const t = clampTime(xToTime(x));
  const raw = yToMidi(y);
  return { t, midi: free ? raw : snapMidi(t, raw) };
}

// Note under the pointer, or in `lane` at time t when a lane is given.
function noteAt(t, m, lane = -1) {
  let hit = null;
  let best = lane >= 0 ? Infinity : 0.85;
  for (const n of appState.notes) {
    if (t < n.startTime || t > n.endTime) continue;
    if (lane >= 0 && n.lane !== lane) continue;
    const d = Math.abs(m - n.roundedMidi);
    if (d < best) { best = d; hit = n; }
  }
  return hit;
}

stageOverlay.addEventListener('mousedown', (ev) => {
  if (ev.button !== 0 || !appState.hasAudio) return;
  const { x, y } = stagePoint(ev);
  const t = clampTime(xToTime(x));
  const m = yToMidi(y);
  clearPendingPreview();

  if (y < RULER_TOP) {
    appState.dragOp = { kind: 'ruler', x0: x, t0: t, moved: false };
    return;
  }

  const tool = appState.tool;
  if (tool === 'select') {
    const line = nearestLine(x, y, HOVER_PICK_PX, stageGeo);
    const voice = line ? laneVoiceAt(line.frame, line.lane) : (appState.showNotes ? (noteAt(t, m)?.lane ?? -1) : -1);
    if (voice >= 0) {
      handleLaneClick(voice, ev.shiftKey);
      const note = noteAt(t, m, voice);
      if (note && !appState.dawPlaying) {
        sendToHost('audition-note', { voice: note.lane, startSec: note.startTime, endSec: note.endTime });
      }
      return;
    }
    appState.dragOp = { kind: 'marquee', x0: x, y0: y, t0: t, t1: t, m0: m, m1: m, moved: false };
  } else if (tool === 'marker' || tool === 'erase') {
    const op = {
      kind: tool,
      target: appState.selectedVoice,
      hits: new Map(),
      lastX: x,
      lastY: y,
    };
    addBrushHits(op.hits, x, y, BRUSH_RADII[appState.brushIdx], stageGeo, tool === 'marker' ? op.target : -1);
    appState.dragOp = op;
    requestOverlayDraw();
  } else if (tool === 'pen') {
    appState.dragOp = { kind: 'pen', lane: appState.selectedVoice, points: [penPoint(x, y, ev.shiftKey)] };
    requestOverlayDraw();
  } else if (tool === 'octave') {
    const line = nearestLine(x, y, HOVER_PICK_PX, stageGeo);
    if (line) {
      sendToHost('edit-octave-contour', {
        lane: line.lane,
        timeSec: line.frame * appState.lanesMeta.hopSeconds,
        semitones: ev.shiftKey ? 12 : -12,
      });
    }
  }
});

window.addEventListener('mousemove', (ev) => {
  const { x, y } = stagePoint(ev);
  appState.hoverX = x;
  appState.hoverY = y;
  appState.hoverT = xToTime(x);
  appState.hoverM = yToMidi(y);
  appState.shiftDown = ev.shiftKey;

  const op = appState.dragOp;
  if (!op) {
    if (ev.target === stageOverlay) requestOverlayDraw();
    return;
  }
  const t = clampTime(appState.hoverT);
  const m = appState.hoverM;

  if (op.kind === 'ruler') {
    if (Math.abs(x - op.x0) > 3) op.moved = true;
    if (op.moved) {
      appState.loopT0 = Math.min(op.t0, t);
      appState.loopT1 = Math.max(op.t0, t);
      appState.loopOn = true;
    }
  } else if (op.kind === 'marquee') {
    if (Math.hypot(x - op.x0, y - op.y0) > 3) op.moved = true;
    op.t1 = t;
    op.m1 = m;
  } else if (op.kind === 'marker' || op.kind === 'erase') {
    addBrushSweep(op.hits, op.lastX, op.lastY, x, y, BRUSH_RADII[appState.brushIdx], stageGeo,
      op.kind === 'marker' ? op.target : -1);
    op.lastX = x;
    op.lastY = y;
  } else if (op.kind === 'pen') {
    const last = op.points[op.points.length - 1];
    if (Math.abs(t - last.t) >= appState.lanesMeta.hopSeconds * 0.5) {
      op.points.push(penPoint(x, y, ev.shiftKey));
    }
  }
  requestOverlayDraw();
});

window.addEventListener('mouseup', () => {
  const op = appState.dragOp;
  if (!op) return;
  appState.dragOp = null;

  if (op.kind === 'ruler') {
    if (op.moved) {
      syncLoop();
    } else if (hasLoopRange()) {
      appState.loopOn = !appState.loopOn;
      syncLoop();
    } else {
      seekTo(op.t0);
    }
  } else if (op.kind === 'marquee') {
    if (!op.moved) {
      // Click on empty canvas: drop the selection and seek without breaking Solo focus.
      clearSelection();
      seekTo(op.t0);
    } else {
      appState.selT0 = Math.min(op.t0, op.t1);
      appState.selT1 = Math.max(op.t0, op.t1);
      appState.selM0 = Math.min(op.m0, op.m1);
      appState.selM1 = Math.max(op.m0, op.m1);
      updateSelectionPill();
    }
  } else if (op.kind === 'marker') {
    const hits = [...op.hits.values()].map((h) => ({ frame: h.frame, srcLane: h.lane }));
    if (hits.length > 0) {
      sendToHost('edit-marker', { targetLane: op.target, hits });
      holdPendingPreview(op);
    }
  } else if (op.kind === 'erase') {
    const hits = [...op.hits.values()];
    if (hits.length > 0) {
      sendToHost('edit-erase-frames', { hits });
      holdPendingPreview(op);
    }
  } else if (op.kind === 'pen') {
    sendToHost('edit-draw', { targetLane: op.lane, points: op.points });
    holdPendingPreview(op);
  }
  requestOverlayDraw();
});

window.addEventListener('blur', () => {
  appState.dragOp = null;
  requestOverlayDraw();
});

stageOverlay.addEventListener('mouseleave', () => {
  appState.hoverX = -1;
  appState.hoverY = -1;
  requestOverlayDraw();
});

// Wheel: smooth pan & zoom
stageOverlay.addEventListener('wheel', (ev) => {
  if (!appState.hasAudio) return;
  ev.preventDefault();
  const dur = Math.max(0.5, appState.durationSeconds);
  const spanT = appState.viewT1 - appState.viewT0;
  const spanM = appState.viewM1 - appState.viewM0;
  const unit = ev.deltaMode === 1 ? 16 : (ev.deltaMode === 2 ? stageHeight() : 1);
  const dx = ev.deltaX * unit;
  const dy = ev.deltaY * unit;

  if (ev.ctrlKey || ev.metaKey) {
    if (dy === 0) return;
    const clampedDy = Math.max(-60, Math.min(60, dy));
    // Trackpad pinch fires ctrlKey with smaller deltaY; Cmd+scroll/wheel fires larger deltas
    const sensitivity = (ev.ctrlKey && !ev.metaKey) ? 0.0085 : 0.0035;
    const factor = Math.exp(clampedDy * sensitivity);
    const { x } = stagePoint(ev);
    const anchor = Math.max(0, Math.min(dur, xToTime(x)));
    const newSpan = Math.max(0.5, Math.min(dur, spanT * factor));
    const ratio = (anchor - appState.viewT0) / Math.max(0.01, spanT);
    appState.viewT0 = Math.max(0, anchor - ratio * newSpan);
    appState.viewT1 = Math.min(dur, appState.viewT0 + newSpan);
    if (appState.viewT1 - appState.viewT0 < newSpan) {
      appState.viewT0 = Math.max(0, appState.viewT1 - newSpan);
    }
  } else if (ev.altKey) {
    if (dy === 0) return;
    const clampedDy = Math.max(-60, Math.min(60, dy));
    const factor = Math.exp(clampedDy * 0.0035);
    const { y } = stagePoint(ev);
    const anchorM = Math.max(36, Math.min(96, yToMidi(y)));
    const newSpan = Math.max(12, Math.min(60, spanM * factor));
    const ratio = (anchorM - appState.viewM0) / Math.max(0.01, spanM);
    let m0 = anchorM - ratio * newSpan;
    let m1 = m0 + newSpan;
    if (m0 < 36) { m1 += (36 - m0); m0 = 36; }
    if (m1 > 96) { m0 -= (m1 - 96); m1 = 96; }
    appState.viewM0 = Math.max(36, m0);
    appState.viewM1 = Math.min(96, m1);
  } else {
    const dt = (dx / Math.max(200, stageWidth())) * spanT;
    const dm = -(dy / Math.max(200, stageHeight())) * spanM * 0.45;
    let t0 = appState.viewT0 + dt;
    let t1 = appState.viewT1 + dt;
    if (t0 < 0) { t1 -= t0; t0 = 0; }
    if (t1 > dur) { t0 -= (t1 - dur); t1 = dur; }
    appState.viewT0 = Math.max(0, t0);
    appState.viewT1 = Math.min(dur, t1);

    let m0 = appState.viewM0 + dm;
    let m1 = appState.viewM1 + dm;
    if (m0 < 36) { m1 += (36 - m0); m0 = 36; }
    if (m1 > 96) { m0 -= (m1 - 96); m1 = 96; }
    appState.viewM0 = Math.max(36, m0);
    appState.viewM1 = Math.min(96, m1);
  }
  requestBaseDraw();
}, { passive: false });

// Minimap scrub/pan
minimap.addEventListener('mousedown', (ev) => {
  if (!appState.hasAudio) return;
  const rect = minimap.getBoundingClientRect();
  const dur = Math.max(0.5, appState.durationSeconds);
  const span = appState.viewT1 - appState.viewT0;
  const panTo = (clientX) => {
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const center = norm * dur;
    let t0 = center - span * 0.5;
    let t1 = center + span * 0.5;
    if (t0 < 0) { t1 -= t0; t0 = 0; }
    if (t1 > dur) { t0 -= (t1 - dur); t1 = dur; }
    appState.viewT0 = Math.max(0, t0);
    appState.viewT1 = Math.min(dur, t1);
    requestBaseDraw();
  };
  panTo(ev.clientX);
  const onMove = (mv) => panTo(mv.clientX);
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
});

// --- Wire Controls ---
function toggleSidebar() {
  appState.sidebarOpen = !appState.sidebarOpen;
  $('voiceSidebar').classList.toggle('is-collapsed', !appState.sidebarOpen);
  $('sidebarToggleBtn').classList.toggle('is-active', appState.sidebarOpen);
}
$('sidebarToggleBtn').addEventListener('click', toggleSidebar);

document.querySelectorAll('.tool-btn').forEach((b) => {
  b.addEventListener('click', () => setTool(b.dataset.tool));
});

const handleTransferClick = () => {
  sendToHost('transfer-toggle');
};

$('transferBtn').addEventListener('click', handleTransferClick);
$('emptyTransferBtn').addEventListener('click', handleTransferClick);
$('loadBtn').addEventListener('click', () => sendToHost('load-file'));
$('emptyLoadBtn').addEventListener('click', () => sendToHost('load-file'));
$('cancelBtn').addEventListener('click', () => sendToHost('cancel'));

$('voicesSelect').addEventListener('change', (ev) => {
  appState.voices = parseInt(ev.target.value, 10);
  sendToHost('set-param', { name: 'voices', value: appState.voices });
  if (appState.hasAudio) {
    appState.paramsDirty = true;
    updateUiControls();
  }
});

$('reanalyzeBtn').addEventListener('click', () => {
  appState.paramsDirty = false;
  updateUiControls();
  sendToHost('reanalyze');
});
$('sepAllBtn').addEventListener('click', () => {
  $('viewPopover').classList.add('hidden');
  sendToHost('reseparate-all');
});

$('undoBtn').addEventListener('click', () => sendToHost('edit-undo'));
$('redoBtn').addEventListener('click', () => sendToHost('edit-redo'));

// Contextual selection pill actions
$('selEraseBtn').addEventListener('click', eraseSelection);
$('selClearBtn').addEventListener('click', clearSelection);
$('focusAllBtn').addEventListener('click', clearFocus);

document.querySelectorAll('#brushSeg .mini-seg-btn').forEach((b) => {
  b.addEventListener('click', () => setBrush(parseInt(b.dataset.brush, 10)));
});
$('toggleMidiBtn').addEventListener('click', () => setLayer('notes', !appState.showNotes));
$('toggleSpecBtn').addEventListener('click', () => setLayer('spec', !appState.showSpec));

$('swapApplyBtn').addEventListener('click', () => {
  const a = parseInt($('swapA').value, 10);
  const b = parseInt($('swapB').value, 10);
  const s0 = appState.selT0 >= 0 ? appState.selT0 : appState.viewT0;
  const s1 = appState.selT1 > appState.selT0 ? appState.selT1 : appState.viewT1;
  sendToHost('edit-swap', { laneA: a, laneB: b, startSec: s0, endSec: s1 });
  $('viewPopover').classList.add('hidden');
});

// View & Export Popovers
$('viewBtn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  closeExportPopover();
  $('viewPopover').classList.toggle('hidden');
});
$('exportBtn').addEventListener('click', (ev) => {
  ev.stopPropagation();
  $('viewPopover').classList.add('hidden');
  const pop = $('exportPopover');
  const willOpen = pop.classList.contains('hidden');
  if (willOpen) rebuildExportPopover();
  pop.classList.toggle('hidden', !willOpen);
  $('exportBtn').classList.toggle('is-open', willOpen);
});
document.addEventListener('click', (ev) => {
  if (!ev.target.closest('#viewBtn') && !ev.target.closest('#viewPopover')) {
    $('viewPopover').classList.add('hidden');
  }
  if (!ev.target.closest('.export-popover-anchor')) {
    closeExportPopover();
  }
  if (!ev.target.closest('#quickPalette')) {
    closeQuickPalette();
  }
});
$('chkPitch').addEventListener('change', (ev) => { appState.showPitch = ev.target.checked; requestBaseDraw(); });

// Residual controls
$('resSoloBtn').addEventListener('click', () => {
  appState.residualMix.solo = !appState.residualMix.solo;
  sendToHost('set-residual-mix', appState.residualMix);
  updateUiControls();
});
$('resMuteBtn').addEventListener('click', () => {
  appState.residualMix.mute = !appState.residualMix.mute;
  sendToHost('set-residual-mix', appState.residualMix);
  updateUiControls();
});
const applyResGain = (val) => {
  appState.residualMix.gain = val;
  sendToHost('set-residual-mix', appState.residualMix);
};
$('resGainSlider').addEventListener('input', (ev) => applyResGain(parseFloat(ev.target.value)));
enhanceSlider($('resGainSlider'), { defaultValue: 1.0, onChange: applyResGain });
setupNativeDrag(
  $('resDragWav'),
  () => (appState.audioExportLocked || !appState.hasAudio) ? null : { type: 'drag-residual-wav', payload: {} },
  () => {
    if (!appState.audioExportLocked && appState.hasAudio) {
      sendToHost('save-residual-wav', {});
    }
  },
);

// Zoom pill
$('zoomYIn').addEventListener('click', () => {
  const mid = 0.5 * (appState.viewM0 + appState.viewM1);
  const span = Math.max(12, (appState.viewM1 - appState.viewM0) * 0.78);
  appState.viewM0 = Math.max(36, mid - span * 0.5);
  appState.viewM1 = Math.min(96, mid + span * 0.5);
  requestBaseDraw();
});
$('zoomYOut').addEventListener('click', () => {
  const mid = 0.5 * (appState.viewM0 + appState.viewM1);
  const span = Math.min(60, (appState.viewM1 - appState.viewM0) * 1.28);
  appState.viewM0 = Math.max(36, mid - span * 0.5);
  appState.viewM1 = Math.min(96, mid + span * 0.5);
  requestBaseDraw();
});
$('zoomXIn').addEventListener('click', () => {
  const dur = Math.max(0.5, appState.durationSeconds || 10);
  const mid = 0.5 * (appState.viewT0 + appState.viewT1);
  const span = Math.max(0.5, (appState.viewT1 - appState.viewT0) * 0.72);
  appState.viewT0 = Math.max(0, mid - span * 0.5);
  appState.viewT1 = Math.min(dur, appState.viewT0 + span);
  requestBaseDraw();
});
$('zoomXOut').addEventListener('click', () => {
  const dur = Math.max(0.5, appState.durationSeconds || 10);
  const mid = 0.5 * (appState.viewT0 + appState.viewT1);
  const span = Math.min(dur, (appState.viewT1 - appState.viewT0) * 1.38);
  appState.viewT0 = Math.max(0, mid - span * 0.5);
  appState.viewT1 = Math.min(dur, appState.viewT0 + span);
  if (appState.viewT1 - appState.viewT0 < span) appState.viewT0 = Math.max(0, appState.viewT1 - span);
  requestBaseDraw();
});
$('zoomFit').addEventListener('click', fitViewport);

// Bottom bar transport, mixer & post-processing
$('playBtn').addEventListener('click', () => {
  if (!appState.hasAudio) return;
  if (appState.playing) sendToHost('transport-stop');
  else sendToHost('transport-play', { startSec: appState.playhead });
});

$('modeSepBtn').addEventListener('click', () => {
  appState.monitorOriginal = false;
  sendToHost('set-monitor-mode', { original: false });
  updateUiControls();
});
$('modeOrigBtn').addEventListener('click', () => {
  appState.monitorOriginal = true;
  sendToHost('set-monitor-mode', { original: true });
  updateUiControls();
});

const applyTone = (val) => {
  appState.toneLevel = val;
  $('toneVal').textContent = `${Math.round(appState.toneLevel * 100)}%`;
  sendToHost('set-tone-level', { level: appState.toneLevel });
};
$('toneSlider').addEventListener('input', (ev) => applyTone(parseFloat(ev.target.value)));
enhanceSlider($('toneSlider'), { defaultValue: 0.0, onChange: applyTone });

const applySensitivity = (val) => {
  appState.sensitivity = val;
  $('sensVal').textContent = `${Math.round(appState.sensitivity * 100)}%`;
  sendToHost('set-param', { name: 'sensitivity', value: appState.sensitivity });
  if (appState.hasAudio) {
    appState.paramsDirty = true;
    $('reanalyzeBtn')?.classList.add('is-pending');
  }
};
$('sensSlider').addEventListener('input', (ev) => applySensitivity(parseFloat(ev.target.value)));
enhanceSlider($('sensSlider'), { defaultValue: 0.5, onChange: applySensitivity });

const applyMinNote = (val) => {
  appState.minNoteMs = val;
  $('minVal').textContent = `${Math.round(appState.minNoteMs)}ms`;
  sendToHost('set-param', { name: 'minNoteMs', value: appState.minNoteMs });
};
$('minSlider').addEventListener('input', (ev) => applyMinNote(parseFloat(ev.target.value)));
enhanceSlider($('minSlider'), { defaultValue: 46, onChange: applyMinNote });

$('quantSelect').addEventListener('change', (ev) => {
  appState.quantizeIndex = parseInt(ev.target.value, 10);
  sendToHost('set-param', { name: 'quantizeIndex', value: appState.quantizeIndex });
});

// Unified Export popover: All Stems & All MIDI (drag to DAW or click to save)
setupNativeDrag(
  $('expAllStemsBtn'),
  () => ({ type: 'drag-all-stems', payload: { includeResidual: true } }),
  () => { closeExportPopover(); sendToHost('save-all-stems', { includeResidual: true }); },
  closeExportPopover,
);
setupNativeDrag(
  $('expAllMidiBtn'),
  () => ({ type: 'drag-all-midi', payload: { rangeStart: appState.selT0, rangeEnd: appState.selT1 } }),
  () => { closeExportPopover(); sendToHost('save-all-midi', { rangeStart: appState.selT0, rangeEnd: appState.selT1 }); },
  closeExportPopover,
);

// --- Stage Right-Click Quick Palette ---
function closeQuickPalette() {
  $('quickPalette')?.classList.add('hidden');
}

function openQuickPalette(clientX, clientY) {
  const palEl = $('quickPalette');
  if (!palEl || !appState.hasAudio) return;
  const count = voiceCount();
  const tools = [
    { id: 'select', label: 'Select' },
    { id: 'marker', label: 'Marker' },
    { id: 'pen', label: 'Pen' },
    { id: 'octave', label: '8va' },
    { id: 'erase', label: 'Erase' },
  ];

  let voicesHtml = '';
  for (let i = 0; i < count; i++) {
    const pal = VOICE_PALETTE[i % VOICE_PALETTE.length];
    const active = i === appState.selectedVoice ? 'is-active' : '';
    voicesHtml += `<button type="button" class="qp-voice-btn ${active}" data-qp-voice="${i}" style="--v-hex:${pal.hex};--v-rgb:${pal.rgb}" title="Voice ${i + 1}">${i + 1}</button>`;
  }
  let toolsHtml = '';
  for (const t of tools) {
    const active = t.id === appState.tool ? 'is-active' : '';
    toolsHtml += `<button type="button" class="qp-tool-btn ${active}" data-qp-tool="${t.id}">${t.label}</button>`;
  }

  palEl.innerHTML = `
    <div class="qp-section-label">Target Voice</div>
    <div class="qp-voices">${voicesHtml}</div>
    <div class="qp-section-label">Tool</div>
    <div class="qp-tools">${toolsHtml}</div>
  `;

  palEl.querySelectorAll('[data-qp-voice]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const idx = parseInt(btn.dataset.qpVoice, 10);
      if (hasSelection()) {
        assignSelectionTo(idx);
      } else {
        appState.selectedVoice = idx;
        updateVoiceRowStates();
        requestOverlayDraw();
      }
      closeQuickPalette();
    });
  });

  palEl.querySelectorAll('[data-qp-tool]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setTool(btn.dataset.qpTool);
      closeQuickPalette();
    });
  });

  const rect = stageWrap.getBoundingClientRect();
  palEl.classList.remove('hidden');
  const pw = palEl.offsetWidth || 200;
  const ph = palEl.offsetHeight || 96;
  const localX = Math.max(8, Math.min(rect.width - pw - 8, clientX - rect.left));
  const localY = Math.max(RULER_TOP + 4, Math.min(rect.height - ph - 8, clientY - rect.top));
  palEl.style.left = `${localX}px`;
  palEl.style.top = `${localY}px`;
}

stageWrap.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (!appState.hasAudio) return;
  openQuickPalette(ev.clientX, ev.clientY);
});

// --- Independent Stage Feedback Banner ---
function updateFeedbackBanner() {
  const banner = $('stageFeedbackBanner');
  const tagEl = $('stageBannerTag');
  const msgEl = $('stageBannerMsg');
  const actsEl = $('stageBannerActions');
  if (!banner || !tagEl || !msgEl || !actsEl) return;

  banner.classList.remove('is-error', 'is-warning', 'is-notice');
  actsEl.innerHTML = '';

  const err = appState.lastError;
  const resepFail = appState.resepFailure;
  const notice = appState.clipNotice;

  const addAction = (label, primary, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = primary ? 'stage-banner-btn stage-banner-btn-primary' : 'stage-banner-btn';
    b.textContent = label;
    b.addEventListener('click', onClick);
    actsEl.appendChild(b);
  };

  if (err && err.active && err.message) {
    banner.classList.add('is-error');
    tagEl.textContent = 'Error';
    msgEl.textContent = String(err.message);
    const acts = Array.isArray(err.actions) ? err.actions : ['dismiss'];
    if (acts.includes('retry')) {
      addAction('Retry', true, () => sendToHost('reanalyze'));
    }
    if (acts.includes('load_file')) {
      addAction('Choose File', !acts.includes('retry'), () => sendToHost('load-file'));
    }
    if (acts.includes('dismiss')) {
      addAction('Dismiss', false, () => {
        appState.lastError = { ...err, active: false };
        updateFeedbackBanner();
        sendToHost('dismiss-error');
      });
    }
    banner.classList.remove('hidden');
    return;
  }

  if (resepFail && resepFail.failed && resepFail.message) {
    banner.classList.add('is-warning');
    tagEl.textContent = 'Audio Sync';
    const spanText = (resepFail.endSec > resepFail.startSec && resepFail.startSec >= 0)
      ? ` (${resepFail.startSec.toFixed(1)}s - ${resepFail.endSec.toFixed(1)}s)`
      : '';
    msgEl.textContent = `${resepFail.message}${spanText}`;
    if (resepFail.canRetry) {
      addAction('Retry', true, () => sendToHost('retry-reseparation'));
    }
    banner.classList.remove('hidden');
    return;
  }

  if (notice && notice.active && notice.message) {
    banner.classList.add('is-notice');
    tagEl.textContent = 'Notice';
    msgEl.textContent = String(notice.message);
    addAction('Dismiss', false, () => {
      appState.clipNotice = { ...notice, active: false };
      updateFeedbackBanner();
      sendToHost('dismiss-notice');
    });
    banner.classList.remove('hidden');
    return;
  }

  banner.classList.add('hidden');
}

// --- Keyboard Shortcuts ---
const TOOL_KEYS = { v: 'select', m: 'marker', p: 'pen', o: 'octave', e: 'erase' };

window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Shift' && !appState.shiftDown) {
    appState.shiftDown = true;
    requestOverlayDraw();
  }
  if (isInfoModalOpen()) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeInfoModal();
    }
    return;
  }
  if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT' || ev.target.tagName === 'TEXTAREA' || ev.target.isContentEditable)) {
    return;
  }
  const key = ev.key.toLowerCase();
  if ((ev.metaKey || ev.ctrlKey) && key === 'z') {
    ev.preventDefault();
    sendToHost(ev.shiftKey ? 'edit-redo' : 'edit-undo');
    return;
  }
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.code === 'Space') {
    ev.preventDefault();
    if (!appState.hasAudio) return;
    if (appState.playing) sendToHost('transport-stop');
    else sendToHost('transport-play', { startSec: appState.playhead });
    return;
  }
  if (ev.key === 'Escape') {
    closeQuickPalette();
    appState.dragOp = null;
    clearSelection();
    clearFocus();
    return;
  }
  if (ev.key === '?') {
    ev.preventDefault();
    openInfoModal('shortcuts');
    return;
  }
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    if (hasSelection()) {
      ev.preventDefault();
      eraseSelection();
    }
    return;
  }
  if (key === 'b') {
    toggleSidebar();
    return;
  }
  if (key === 'c') {
    toggleLoop();
    return;
  }
  if (key === '[' || key === ']') {
    setBrush(appState.brushIdx + (key === ']' ? 1 : -1));
    return;
  }
  if (key >= '1' && key <= '7') {
    const idx = parseInt(key, 10) - 1;
    if (idx >= voiceCount()) return;
    if (hasSelection()) {
      assignSelectionTo(idx);
    } else {
      appState.selectedVoice = idx;
      updateVoiceRowStates();
      requestOverlayDraw();
    }
    return;
  }
  if (TOOL_KEYS[key]) setTool(TOOL_KEYS[key]);
});

window.addEventListener('keyup', (ev) => {
  if (ev.key === 'Shift') {
    appState.shiftDown = false;
    requestOverlayDraw();
  }
});

// --- Host Event Listener ---
function handleHostEvent(env) {
  if (!env || !env.type) return;
  const pl = env.payload || {};

  if (env.type === 'file-drag-hover') {
    $('dropOverlay').classList.toggle('hidden', !pl.active);
    return;
  }

  if (env.type === 'init-state') {
    appState.voices = pl.voices ?? 0;
    appState.sensitivity = pl.sensitivity ?? 0.5;
    appState.minNoteMs = pl.minNoteMs ?? 46;
    appState.quantizeIndex = pl.quantizeIndex ?? 0;
    appState.monitorOriginal = Boolean(pl.monitorOriginal);
    appState.toneLevel = pl.toneLevel ?? 0;
    appState.outputRoute = pl.outputRoute || 'DAW Sync';
    appState.reseparating = Boolean(pl.reseparating);
    appState.audioExportLocked = Boolean(pl.audioExportLocked);
    appState.state = pl.state || 'idle';
    appState.prevState = appState.state;
    appState.progress = pl.progress || 0;
    appState.analysisPhase = pl.analysisPhase || '';
    appState.capturedSeconds = pl.capturedSeconds || 0;
    appState.lastError = pl.lastError || null;
    appState.clipNotice = pl.clipNotice || null;
    appState.resepFailure = pl.resepFailure || null;

    if (Array.isArray(pl.voiceMix)) {
      for (let i = 0; i < Math.min(7, pl.voiceMix.length); i++) {
        appState.voiceMix[i] = { ...appState.voiceMix[i], ...pl.voiceMix[i] };
      }
    }
    if (pl.residualMix) {
      appState.residualMix = { ...appState.residualMix, ...pl.residualMix };
    }

    if (pl.version) {
      const ver = String(pl.version);
      const badge = $('aboutVersionBadge');
      const text = $('aboutVersionText');
      if (badge) badge.textContent = `v${ver}`;
      if (text) text.textContent = ver;
    }
    if (pl.wrapperType) {
      const fmt = $('aboutFormatText');
      if (fmt) fmt.textContent = String(pl.wrapperType);
    }
    if (pl.license) {
      renderLicenseStatus(pl.license);
    }

    rebuildVoiceSidebar();
    updateUiControls();
    updateFeedbackBanner();
    requestAnimationFrame(updateToolIndicator);
    requestBaseDraw();
    return;
  }

  if (env.type === 'license-status') {
    renderLicenseStatus(pl);
    return;
  }

  if (env.type === 'snapshot') {
    const prevClipId = appState.clipId;
    const prevSpecRev = appState.specRevision;
    const prevLaneRev = appState.laneRevision;
    const prevDur = appState.durationSeconds;
    const prevNumV = appState.numVoices;

    const nextClipId = pl.clipId || 0;
    const clipIdChanged = nextClipId !== 0 && nextClipId !== prevClipId;

    appState.revision = pl.revision || 0;
    appState.clipId = nextClipId;
    appState.laneRevision = pl.laneRevision || 0;
    appState.appliedAudioLaneRevision = pl.appliedAudioLaneRevision || 0;
    appState.specRevision = pl.specRevision || 0;
    appState.isPreliminary = Boolean(pl.isPreliminary);
    appState.origin = pl.origin || 'file';
    appState.durationSeconds = pl.durationSeconds || 0;
    appState.hopSeconds = pl.hopSeconds || 0.01;
    appState.startPpq = pl.startPpq || 0;
    appState.bpm = pl.bpm || 120;
    appState.timeSigNum = pl.timeSigNum || 4;
    appState.timeSigDen = pl.timeSigDen || 4;
    appState.numVoices = pl.numVoices || 0;
    appState.separationDirty = Boolean(pl.separationDirty);
    appState.canUndo = Boolean(pl.canUndo);
    appState.canRedo = Boolean(pl.canRedo);
    appState.hasAudio = Boolean(pl.hasAudio);
    appState.hasSpectrogram = Boolean(pl.hasSpectrogram);
    appState.statusMessage = pl.statusMessage || 'Ready';
    appState.notes = Array.isArray(pl.notes) ? pl.notes : [];
    if (pl.clipNotice) {
      appState.clipNotice = pl.clipNotice;
      updateFeedbackBanner();
    }
    if (!appState.isPreliminary) {
      appState.paramsDirty = false;
    }

    if (clipIdChanged) {
      clearSelection();
      appState.loopT0 = -1;
      appState.loopT1 = -1;
      appState.loopOn = false;
      syncLoop();
      tempUnmutedForSolo.clear();
    }

    if (appState.selectedVoice >= Math.max(1, appState.numVoices)) {
      appState.selectedVoice = 0;
    }
    if (prevNumV !== appState.numVoices) {
      rebuildVoiceSidebar();
    }
    if (appState.hasSpectrogram && (appState.specRevision !== prevSpecRev || clipIdChanged)) {
      fetchSpectrogramBinary(appState.clipId, appState.specRevision).then((ok) => {
        if (ok && appState.isPreliminary && appState.laneRevision === 0) {
          appState.viewT0 = 0;
          appState.viewT1 = Math.max(1, appState.durationSeconds || 10);
          appState.viewM0 = 45;
          appState.viewM1 = 79;
          requestBaseDraw();
        }
      });
    }
    if (appState.isPreliminary && appState.laneRevision === 0) {
      appState.lanesData = null;
      appState.lanesVoice = null;
      appState.notes = [];
      appState.assignSweepActive = false;
      appState.assignSweep = 0;
    } else if (appState.hasAudio || (appState.isPreliminary && appState.laneRevision > 0)) {
      if (appState.laneRevision !== prevLaneRev || clipIdChanged || !appState.lanesData) {
        const wasPreliminary = appState.isPreliminary;
        fetchLanesBinary(appState.clipId, appState.laneRevision).then((ok) => {
          if (!ok) return;
          if (clipIdChanged || Math.abs(prevDur - appState.durationSeconds) > 0.05 || prevDur === 0 || wasPreliminary) {
            fitViewport();
          }
          if (wasPreliminary && !prefersReducedMotion()) {
            startAssignSweep();
          }
        });
      }
    } else {
      appState.lanesData = null;
      appState.lanesVoice = null;
      appState.specCanvas = null;
      appState.specBytes = null;
      appState.minimapBgCanvas = null;
      appState.assignSweepActive = false;
      appState.assignSweep = 0;
    }
    updateUiControls();
    requestBaseDraw();
    return;
  }

  if (env.type === 'tick') {
    const prevState = appState.state;
    const prevProgress = appState.progress;
    const prevPhase = appState.analysisPhase;
    const prevResep = appState.reseparating;
    const prevLock = appState.audioExportLocked;
    const prevRoute = appState.outputRoute;
    const prevErrSeq = appState.lastError?.sequence || 0;
    const prevNoticeSeq = appState.clipNotice?.sequence || 0;
    const prevResepFailSeq = appState.resepFailure?.sequence || 0;

    const nextState = pl.state || appState.state;
    const nextProgress = pl.progress ?? appState.progress;
    const nextPhase = pl.analysisPhase ?? appState.analysisPhase;
    const nextResep = Boolean(pl.reseparating);
    const nextLock = Boolean(pl.audioExportLocked);
    const nextRoute = pl.outputRoute || appState.outputRoute;
    const nextErr = pl.lastError || appState.lastError;
    const nextNotice = pl.clipNotice || appState.clipNotice;
    const nextResepFail = pl.resepFailure || appState.resepFailure;

    const feedbackChanged =
      (nextErr?.sequence || 0) !== prevErrSeq ||
      (nextNotice?.sequence || 0) !== prevNoticeSeq ||
      (nextResepFail?.sequence || 0) !== prevResepFailSeq;

    const stateChanged = nextState !== prevState ||
                         nextPhase !== prevPhase ||
                         nextResep !== prevResep ||
                         nextLock !== prevLock ||
                         nextRoute !== prevRoute ||
                         Math.abs(nextProgress - prevProgress) > 0.005 ||
                         (nextState === 'capturing' && Math.abs((pl.capturedSeconds ?? appState.capturedSeconds) - appState.capturedSeconds) > 0.05);

    appState.state = nextState;
    appState.progress = nextProgress;
    appState.analysisPhase = nextPhase;
    appState.capturedSeconds = pl.capturedSeconds ?? appState.capturedSeconds;
    appState.playing = Boolean(pl.playing);
    appState.dawPlaying = Boolean(pl.dawPlaying);
    appState.playhead = pl.playhead ?? appState.playhead;
    appState.reseparating = nextResep;
    if (nextResep && typeof pl.resepStartSec === 'number' && typeof pl.resepEndSec === 'number') {
      appState.resepStartSec = pl.resepStartSec;
      appState.resepEndSec = pl.resepEndSec;
    } else if (!nextResep) {
      appState.resepStartSec = -1;
      appState.resepEndSec = -1;
    }
    appState.audioExportLocked = nextLock;
    appState.outputRoute = nextRoute;
    appState.lastError = nextErr;
    appState.clipNotice = nextNotice;
    appState.resepFailure = nextResepFail;
    if (Array.isArray(pl.meters)) appState.meters = pl.meters;

    if (pl.resetLivePeaks || (prevState !== 'capturing' && nextState === 'capturing')) {
      appState.livePeaks = [];
    }
    if (Array.isArray(pl.newLivePeaks) && pl.newLivePeaks.length > 0) {
      for (const p of pl.newLivePeaks) appState.livePeaks.push(p);
    }

    if (feedbackChanged) {
      updateFeedbackBanner();
    }

    if (prevState !== 'analyzing' && nextState === 'analyzing') {
      appState.assignSweepActive = false;
      appState.assignSweep = 0;
      appState.assignSweepVoicesRevealed = 0;
    }

    // Smoothly finish the voice assignment sweep on analysis completion
    const completedAnalysis = prevState === 'analyzing' && nextState === 'ready' &&
                              nextProgress >= 0.99 && !(nextErr && nextErr.active);
    if (completedAnalysis) {
      if (prefersReducedMotion()) {
        appState.assignSweepActive = false;
        appState.assignSweep = 1;
        requestBaseDraw();
      } else if (!appState.assignSweepActive && appState.lanesData) {
        startAssignSweep();
      } else {
        requestBaseDraw();
      }
    }

    if (stateChanged) {
      updateUiControls();
    } else {
      updateTransportReadout();
    }
    updateVoiceMeters();

    // ONLY redraw the ultra-lightweight overlay canvas on playhead / live-waveform ticks!
    requestOverlayDraw();
  }
}

// --- Help, Shortcuts, About & License Modal ---
let currentCheckoutUrl = 'https://dim7.jp/choirprint/#pricing';

function isInfoModalOpen() {
  const modal = $('infoModal');
  return Boolean(modal && !modal.classList.contains('hidden'));
}

function setInfoTab(tab) {
  document.querySelector('.info-modal-body').scrollTop = 0;
  document.querySelectorAll('[data-info-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.infoTab === tab);
    btn.setAttribute('aria-selected', String(btn.dataset.infoTab === tab));
  });
  document.querySelectorAll('[data-info-pane]').forEach((pane) => {
    pane.classList.toggle('hidden', pane.dataset.infoPane !== tab);
  });
}

let modalPrevFocusEl = null;

function openInfoModal(tab = 'shortcuts') {
  modalPrevFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  closeExportPopover();
  closeQuickPalette();
  $('viewPopover')?.classList.add('hidden');
  setInfoTab(tab);
  const appEl = $('app');
  if (appEl) appEl.inert = true;
  $('infoModal')?.classList.remove('hidden');
  $('infoModalClose')?.focus();
}

function closeInfoModal() {
  $('infoModal')?.classList.add('hidden');
  const appEl = $('app');
  if (appEl) appEl.inert = false;
  if (modalPrevFocusEl && typeof modalPrevFocusEl.focus === 'function') {
    modalPrevFocusEl.focus();
  }
  modalPrevFocusEl = null;
}

function formatTrialCountdown(totalSeconds) {
  const clamped = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mm = String(Math.floor(clamped / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function renderLicenseStatus(lic) {
  if (!lic) return;
  if (lic.checkoutUrl) currentCheckoutUrl = String(lic.checkoutUrl);
  const pill = $('licStatusPill');
  const details = $('licDetails');
  const form = $('licActivateBox');
  const err = $('licErrorMsg');
  const deactBtn = $('licDeactivateBtn');
  const actBtn = $('licActivateBtn');
  const keyInput = $('licKeyInput');

  if (actBtn) actBtn.disabled = false;
  if (deactBtn) deactBtn.disabled = false;

  const required = Boolean(lic.required);
  const licensed = Boolean(lic.licensed);
  const trialActive = Boolean(lic.trialActive);
  const trialStarted = Boolean(lic.trialStarted);
  const trialExpired = Boolean(lic.trialExpired);
  const remainingSec = Math.max(0, Math.floor(Number(lic.trialRemainingSeconds ?? 0)));
  const countdownText = formatTrialCountdown(remainingSec);

  const trialTimer = $('trialTimer');
  if (trialTimer) {
    const showTrial = required && !licensed;
    trialTimer.classList.toggle('hidden', !showTrial);
    if (showTrial) {
      $('trialTime').textContent = trialExpired
        ? 'Ended'
        : trialStarted
          ? countdownText
          : 'Ready';
      trialTimer.classList.toggle('is-low', trialExpired || (trialStarted && remainingSec <= 60));
      trialTimer.title = trialExpired
        ? 'Demo ended - Click to activate license'
        : trialStarted
          ? `15-minute demo active (${countdownText} remaining) - Click to activate license`
          : '15-minute demo ready (starts on Transfer or Load) - Click to activate license';
    }
  }

  if (pill) {
    pill.classList.remove('is-licensed', 'is-unlicensed');
    if (!required) {
      pill.textContent = 'Dev / Unrestricted';
      pill.classList.add('is-licensed');
    } else if (licensed) {
      pill.textContent = 'Activated';
      pill.classList.add('is-licensed');
    } else if (trialExpired) {
      pill.textContent = 'Demo Ended';
      pill.classList.add('is-unlicensed');
    } else if (trialActive) {
      pill.textContent = `Demo (${countdownText})`;
      pill.classList.add('is-unlicensed');
    } else {
      pill.textContent = 'Not Activated';
      pill.classList.add('is-unlicensed');
    }
  }

  if (details) {
    if (!required) {
      details.textContent = 'License verification is disabled in this development build.';
    } else if (licensed) {
      const parts = [];
      if (lic.email) parts.push(`Licensed to ${lic.email}`);
      if (lic.keyMasked) parts.push(`Key: ${lic.keyMasked}`);
      details.textContent = parts.length > 0 ? parts.join(' · ') : 'This machine is activated for Choirprint.';
    } else if (trialExpired) {
      details.textContent = 'Your 15-minute demo has ended. Enter your Altview Audio license key below to unlock Choirprint.';
    } else if (trialStarted) {
      details.textContent = `15-minute full-featured demo active (${countdownText} remaining). Enter a license key below at any time.`;
    } else {
      details.textContent = `15-minute full-featured demo ready (${countdownText}). The timer starts when you first load or transfer audio.`;
    }
  }

  if (form) form.classList.toggle('hidden', !required || licensed);
  if (deactBtn) deactBtn.classList.toggle('hidden', !required || !licensed);
  if (err) err.textContent = lic.error ? String(lic.error) : '';
  if (licensed && keyInput) keyInput.value = '';
}

$('brandAboutBtn')?.addEventListener('click', () => openInfoModal('about'));
$('helpBtn')?.addEventListener('click', () => openInfoModal('shortcuts'));
$('trialTimer')?.addEventListener('click', () => openInfoModal('license'));
$('infoModalClose')?.addEventListener('click', closeInfoModal);
$('infoModal')?.addEventListener('click', (ev) => {
  if (ev.target === $('infoModal')) closeInfoModal();
});
document.querySelectorAll('[data-info-tab]').forEach((btn) => {
  btn.addEventListener('click', () => setInfoTab(btn.dataset.infoTab));
});

const feedbackMessage = $('feedbackMessage');
$('feedbackType').addEventListener('change', () => {
  feedbackMessage.placeholder = $('feedbackType').selectedIndex === 1
    ? 'Include your OS, DAW and version, steps to reproduce, what you expected and what happened.'
    : 'What would you like to see in Choirprint?';
});
feedbackMessage.addEventListener('input', () => {
  $('feedbackDraft').disabled = !feedbackMessage.value.trim();
});
$('feedbackDraft').addEventListener('click', () => {
  const message = feedbackMessage.value.trim();
  if (message) sendToHost('feedback-draft', { topic: $('feedbackType').value, message });
});

const submitLicenseKey = () => {
  const key = ($('licKeyInput')?.value || '').trim();
  const err = $('licErrorMsg');
  if (!key) {
    if (err) err.textContent = 'Please enter your license key.';
    return;
  }
  if (err) err.textContent = '';
  if ($('licActivateBtn')) $('licActivateBtn').disabled = true;
  sendToHost('license-activate', { key });
};
$('licActivateBtn')?.addEventListener('click', submitLicenseKey);
$('licKeyInput')?.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    submitLicenseKey();
  } else if (ev.key === 'Escape') {
    closeInfoModal();
  }
});
$('licDeactivateBtn')?.addEventListener('click', () => {
  if ($('licDeactivateBtn')) $('licDeactivateBtn').disabled = true;
  sendToHost('license-deactivate', {});
});
$('licBuyBtn')?.addEventListener('click', () => {
  sendToHost('open-external-url', { url: currentCheckoutUrl });
});

onHostEvent(handleHostEvent);

// ResizeObserver on stageWrap (handles both window resize and sidebar collapse smoothly)
const ro = new ResizeObserver(() => {
  minimapBgDirty = true;
  toolIndicatorDirty = true;
  requestBaseDraw();
});
ro.observe(stageWrap);

// Re-render crisply when moved between Retina and non-Retina displays
let lastDpr = window.devicePixelRatio || 1;
window.addEventListener('resize', () => {
  const nextDpr = window.devicePixelRatio || 1;
  if (nextDpr !== lastDpr) {
    lastDpr = nextDpr;
    minimapBgDirty = true;
    requestBaseDraw();
  }
});

rebuildVoiceSidebar();
updateUiControls();
setTool(appState.tool);
setBrush(appState.brushIdx);
requestAnimationFrame(updateToolIndicator);
requestBaseDraw();
sendToHost('init');
