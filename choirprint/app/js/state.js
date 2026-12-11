// Single mutable UI state. Modules mutate its properties; never reassign the object.

export const appState = {
  state: 'idle',
  prevState: 'idle',
  progress: 0,
  analysisPhase: '',
  capturedSeconds: 0,
  playing: false,
  dawPlaying: false,
  playhead: 0,
  meters: [0, 0, 0, 0, 0, 0, 0],
  outputRoute: 'DAW Sync',
  reseparating: false,
  resepStartSec: -1,
  resepEndSec: -1,
  audioExportLocked: false,
  livePeaks: [],
  lastError: null,
  clipNotice: null,
  resepFailure: null,
  assignSweepActive: false,
  assignSweep: 0,
  assignSweepLastMs: 0,
  assignSweepVoicesRevealed: 0,
  paramsDirty: false,

  // Parameters
  voices: 0,
  sensitivity: 0.5,
  minNoteMs: 46,
  quantizeIndex: 0,
  monitorOriginal: false,
  toneLevel: 0,

  // Mixer
  voiceMix: Array.from({ length: 7 }, (_, i) => ({
    name: `Voice ${i + 1}`,
    gain: 1.0,
    pan: 0.0,
    mute: false,
    solo: false,
  })),
  residualMix: { gain: 1.0, mute: false, solo: false },

  // Snapshot
  revision: 0,
  clipId: 0,
  laneRevision: 0,
  appliedAudioLaneRevision: 0,
  specRevision: 0,
  isPreliminary: false,
  origin: 'file',
  durationSeconds: 0,
  hopSeconds: 0.01,
  startPpq: 0,
  bpm: 120,
  timeSigNum: 4,
  timeSigDen: 4,
  numVoices: 0,
  separationDirty: false,
  canUndo: false,
  canRedo: false,
  hasAudio: false,
  hasSpectrogram: false,
  statusMessage: 'Ready',
  notes: [],

  // Binary buffers & baked offscreen caches
  specCanvas: null,
  specBytes: null,
  specMeta: { frames: 0, rows: 0, midiMin: 36, midiMax: 96 },
  lanesData: null,
  lanesVoice: null,
  lanesMeta: { frames: 0, lanes: 0, hopSeconds: 0.01, durationSeconds: 0 },
  minimapBgCanvas: null,

  // Editor UI state
  selectedVoice: 0,
  tool: 'select',
  brushIdx: 1,
  showSpec: true,
  showPitch: true,
  showNotes: true,
  sidebarOpen: true,

  // Viewport (time in seconds, pitch in MIDI)
  viewT0: 0,
  viewT1: 10,
  viewM0: 45,
  viewM1: 79,

  // Marquee selection for editing (seconds / MIDI). selT0 < 0 means none.
  selT0: -1,
  selT1: -1,
  selM0: 0,
  selM1: 0,

  // Ruler cycle range for loop audition, independent of the marquee selection.
  loopT0: -1,
  loopT1: -1,
  loopOn: false,

  // Active drag interaction on canvas
  dragOp: null,
  pendingPreview: null,
  hoverT: -1,
  hoverM: -1,
  hoverX: -1,
  hoverY: -1,
  shiftDown: false,
};
