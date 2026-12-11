// Pure JavaScript Standard MIDI File (SMF Format 1) generator.
// Exports one dedicated MIDI track & channel per separated vocal lane.

function writeVarLen(value) {
  const bytes = [];
  let buffer = value & 0x7f;
  while ((value >>= 7) > 0) {
    buffer <<= 8;
    buffer |= (value & 0x7f) | 0x80;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

function pushU32(arr, v) {
  arr.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function pushU16(arr, v) {
  arr.push((v >>> 8) & 0xff, v & 0xff);
}

function pushAscii(arr, str) {
  for (let i = 0; i < str.length; i++) {
    arr.push(str.charCodeAt(i) & 0x7f);
  }
}

function buildTrackChunk(events) {
  const body = [];
  let lastTick = 0;
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  for (const ev of events) {
    const delta = Math.max(0, Math.round(ev.tick - lastTick));
    lastTick = Math.round(ev.tick);
    body.push(...writeVarLen(delta), ...ev.bytes);
  }
  // End of track meta event
  body.push(0x00, 0xff, 0x2f, 0x00);

  const chunk = [];
  pushAscii(chunk, 'MTrk');
  pushU32(chunk, body.length);
  chunk.push(...body);
  return chunk;
}

export function exportPresetMidi(preset) {
  const ppq = 480;
  const bpm = preset.bpm || 100;
  const usPerBeat = Math.round(60000000 / bpm);
  const secToTicks = (sec) => Math.round((sec * bpm * ppq) / 60);

  const tracks = [];

  // Track 0: Tempo & time signature meta track
  const metaEvents = [
    {
      tick: 0,
      order: 0,
      bytes: [
        0xff,
        0x51,
        0x03,
        (usPerBeat >>> 16) & 0xff,
        (usPerBeat >>> 8) & 0xff,
        usPerBeat & 0xff,
      ],
    },
  ];
  tracks.push(buildTrackChunk(metaEvents));

  // One MIDI track + channel per voice
  preset.voices.forEach((voice, idx) => {
    const ch = idx % 16;
    const nameBytes = [];
    pushAscii(nameBytes, voice.name);

    const evs = [
      {
        tick: 0,
        order: 0,
        bytes: [0xff, 0x03, nameBytes.length, ...nameBytes],
      },
    ];

    for (const note of voice.notes) {
      const startTick = secToTicks(note.start);
      const endTick = Math.max(startTick + 12, secToTicks(note.end));
      const midi = Math.max(24, Math.min(108, Math.round(note.midi)));
      const vel = Math.max(40, Math.min(120, Math.round((note.vel ?? 0.78) * 127)));

      evs.push({ tick: startTick, order: 2, bytes: [0x90 | ch, midi, vel] });
      evs.push({ tick: endTick, order: 1, bytes: [0x80 | ch, midi, 0] });
    }

    tracks.push(buildTrackChunk(evs));
  });

  // Header chunk: MThd, length 6, format 1, nTracks, ppq
  const file = [];
  pushAscii(file, 'MThd');
  pushU32(file, 6);
  pushU16(file, 1);
  pushU16(file, tracks.length);
  pushU16(file, ppq);
  for (const t of tracks) {
    file.push(...t);
  }

  const blob = new Blob([new Uint8Array(file)], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Choirprint_${preset.id}.mid`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
