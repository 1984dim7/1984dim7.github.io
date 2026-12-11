// Decoders for the host's binary endpoints (layout documented in plugin/src/WebBridge.hpp).

import { SPEC_LUT } from './constants.js';

const TRAILER_MAGIC = 0x43504D31; // "CPM1"
const TRAILER_VERSION = 1;

function readUint64LE(dv, offset) {
  const lo = dv.getUint32(offset, true);
  const hi = dv.getUint32(offset + 4, true);
  return lo + hi * 4294967296;
}

function readTrailer(dv, offset) {
  if (dv.byteLength < offset + 24) return { clipId: null, dataRevision: null };
  if (dv.getUint32(offset, true) !== TRAILER_MAGIC) return { clipId: null, dataRevision: null };
  if (dv.getUint32(offset + 4, true) !== TRAILER_VERSION) return { clipId: null, dataRevision: null };
  return {
    clipId: readUint64LE(dv, offset + 8),
    dataRevision: readUint64LE(dv, offset + 16),
  };
}

// Returns { canvas, bytes, meta } or null when there is no spectrogram.
// bytes is column-major: bytes[frame * rows + row], row 0 = midiMin.
export async function fetchSpectrogram(clipId, specRev) {
  const qs = clipId ? `clipId=${clipId}&specRev=${specRev}` : `rev=${specRev}`;
  const resp = await fetch(`api/spectrogram.bin?${qs}`);
  if (!resp.ok) return null;
  const buf = await resp.arrayBuffer();
  if (buf.byteLength < 16) return null;
  const dv = new DataView(buf);
  const frames = dv.getInt32(0, true);
  const rows = dv.getInt32(4, true);
  const midiMin = dv.getFloat32(8, true);
  const midiMax = dv.getFloat32(12, true);
  const pixelBytes = frames * rows;
  if (frames <= 0 || rows <= 0 || buf.byteLength < 16 + pixelBytes) return null;

  const trailer = readTrailer(dv, 16 + pixelBytes);
  const pixels = new Uint8Array(buf, 16, pixelBytes);
  const off = document.createElement('canvas');
  off.width = frames;
  off.height = rows;
  const octx = off.getContext('2d');
  const img = octx.createImageData(frames, rows);
  const data = img.data;
  for (let t = 0; t < frames; t++) {
    const colBase = t * rows;
    for (let r = 0; r < rows; r++) {
      const val = pixels[colBase + r];
      const rgb = SPEC_LUT[val];
      const p = ((rows - 1 - r) * frames + t) * 4;
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
      data[p + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return {
    canvas: off,
    bytes: pixels,
    meta: { frames, rows, midiMin, midiMax, clipId: trailer.clipId, dataRevision: trailer.dataRevision },
  };
}

// Returns { data, voices, meta } or null when there are no lanes.
export async function fetchLanes(clipId, laneRev) {
  const qs = clipId ? `clipId=${clipId}&laneRev=${laneRev}` : `rev=${laneRev}`;
  const resp = await fetch(`api/lanes.bin?${qs}`);
  if (!resp.ok) return null;
  const buf = await resp.arrayBuffer();
  if (buf.byteLength < 16) return null;
  const dv = new DataView(buf);
  const frames = dv.getInt32(0, true);
  const lanes = dv.getInt32(4, true);
  const hopSeconds = dv.getFloat32(8, true);
  const durationSeconds = dv.getFloat32(12, true);
  const count = frames * lanes;
  const midiBytes = count * 4;
  if (frames <= 0 || lanes <= 0 || buf.byteLength < 16 + midiBytes) return null;
  const data = new Float32Array(buf, 16, count);
  let voices;
  let trailerOffset = 16 + midiBytes;
  if (buf.byteLength >= 16 + midiBytes + count) {
    voices = new Uint8Array(buf, 16 + midiBytes, count);
    trailerOffset += count;
  } else {
    voices = new Uint8Array(count);
    for (let f = 0; f < frames; f++) {
      for (let l = 0; l < lanes; l++) voices[f * lanes + l] = l;
    }
  }
  const trailer = readTrailer(dv, trailerOffset);
  return {
    data,
    voices,
    meta: { frames, lanes, hopSeconds, durationSeconds, clipId: trailer.clipId, dataRevision: trailer.dataRevision },
  };
}
