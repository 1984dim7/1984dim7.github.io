// Stand-in for the JUCE host so the real Choirprint editor (copied from plugin/web by
// tools/build_site_demo.sh) runs in a browser on pre-analysed demo clips.
//
// The clips in demo/<preset>/ were produced by tools/export_demo_stems.cpp with the plugin's own
// analysis: spectrogram.bin and lanes.bin have the layout of the host's api/*.bin endpoints and
// session.json carries the snapshot fields. This file replays the analysis animation, plays the
// stems with Web Audio (voice gain / pan / mute / solo, residual, original monitor, loop, seek,
// note audition) and exports MIDI. Editing, re-analysis and audio export answer with a notice:
// they need the plugin.
//
// Loaded as a classic script before app.js (a module), so window.__JUCE__ exists when app.js runs.

(function () {
  'use strict';

  const ASSET_V = '20261212b';
  const PRESETS = {
    'silent-night': { dir: 'demo/silent-night', voiceNames: ['Tenor I', 'Tenor II', 'Baritone', 'Bass'], hasBacking: false },
    // Lanes here cross in register, so the editor's default names (Voice 1..2) fit better.
    'not-dreaming': { dir: 'demo/not-dreaming', voiceNames: [], hasBacking: true },
  };
  const params = new URLSearchParams(location.search);
  const presetId = PRESETS[params.get('preset')] ? params.get('preset') : 'silent-night';
  const preset = PRESETS[presetId];
  const TRY_URL = 'https://dim7.jp/choirprint/#try';
  const voiceNames = preset.voiceNames.slice();

  const listeners = [];
  const emit = (type, payload) => {
    for (const fn of listeners) fn({ type, payload });
  };

  // ---- host state ----------------------------------------------------------------------------
  let session = null;
  const host = {
    state: 'idle',
    progress: 0,
    phase: '',
    playing: false,
    playhead: 0,
    loop: null, // [start, end]
    monitorOriginal: false,
    backingEnabled: Boolean(preset.hasBacking && params.get('backing') !== '0'),
    voiceMix: Array.from({ length: 7 }, () => ({ gain: 1, pan: 0, mute: false, solo: false })),
    residualMix: { gain: 1, mute: false, solo: false },
    notice: null,
    noticeSeq: 0,
  };

  function notice(message) {
    host.notice = { active: true, code: 'demo', reason: 'demo', message, sequence: ++host.noticeSeq };
    sendTick();
  }

  const NEEDS_PLUGIN = 'Editing, re-analysis and stem export run in the plugin. Try the full version free for 15 minutes.';

  // ---- data ----------------------------------------------------------------------------------
  const realFetch = window.fetch.bind(window);
  async function readAsset(name, format) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await realFetch(`${preset.dir}/${name}?v=${ASSET_V}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
      return await response[format]();
    } finally {
      clearTimeout(timer);
    }
  }

  const dataReady = readAsset('session.json', 'json').then((s) => {
    if (!Number.isInteger(s.numVoices) || s.numVoices < 1 || s.numVoices > 7 || !Array.isArray(s.notes))
      throw new Error('Invalid demo session');
    session = s;
    return s;
  }).catch(() => {
    host.state = 'error';
    publish();
    return null;
  });

  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('api/spectrogram.bin')) return realFetch(`${preset.dir}/spectrogram.bin?v=${ASSET_V}`, init);
    if (url.startsWith('api/lanes.bin')) return realFetch(`${preset.dir}/lanes.bin?v=${ASSET_V}`, init);
    return realFetch(input, init);
  };

  // ---- audio ---------------------------------------------------------------------------------
  let ctx = null;
  let buffers = null; // { original, voices: [], residual, backing }
  let graph = null;
  let audioLoading = null;
  let startCtxTime = 0;
  let startOffset = 0;

  let pending = false;
  let audioError = false;
  let requestId = 0;
  let listener;

  function publish() {
    listener?.({
      ready: host.state === 'ready', sessionError: host.state === 'error',
      playing: host.playing, pending, audioError,
      original: host.monitorOriginal, residual: host.residualMix.solo,
      solos: host.voiceMix.slice(0, session?.numVoices || 0).map(v => v.solo),
    });
  }

  // Use the editor's controls so its selection, mute restoration and mixer stay in sync.
  window.choirprintDemo = {
    presetId,
    subscribe(fn) { listener = fn; publish(); },
    toggle() { if (host.playing || pending) stop(); else play(); },
    listen(mode) {
      const click = id => document.getElementById(id).click();
      if (mode === 'original') return click('modeOrigBtn');
      click('modeSepBtn');
      click('focusAllBtn');
      if (Number.isInteger(mode)) {
        document.querySelector(`.voice-row[data-voice="${mode}"] [data-act="solo"]`)?.click();
      }
    },
  };

  function loadAudio() {
    if (audioLoading) return audioLoading;
    const get = (name) => readAsset(`${name}.m4a`, 'arrayBuffer')
      .then((b) => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej)));
    const attempt = dataReady.then((s) => Promise.all([
      get('original'),
      Promise.all(Array.from({ length: s.numVoices }, (_, i) => get(`voice_${i + 1}`))),
      get('residual'),
      preset.hasBacking ? get('backing') : Promise.resolve(null),
    ])).then(([original, voices, residual, backing]) => {
      if (audioLoading !== attempt) return;
      buffers = { original, voices, residual, backing };
      buildGraph();
    }).catch(error => {
      if (audioLoading === attempt) audioLoading = null;
      throw error;
    });
    audioLoading = attempt;
    return attempt;
  }

  function buildGraph() {
    const master = ctx.createGain();
    master.connect(ctx.destination);
    const strip = () => {
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const meter = ctx.createAnalyser();
      meter.fftSize = 1024;
      if (pan) { gain.connect(pan); pan.connect(meter); } else { gain.connect(meter); }
      meter.connect(master);
      return { gain, pan, meter, src: null };
    };
    graph = {
      master,
      voices: buffers.voices.map(strip),
      residual: strip(),
      original: strip(),
      backing: buffers.backing ? strip() : null,
      meterBuf: new Float32Array(1024),
    };
    applyMix();
  }

  function applyMix() {
    publish();
    if (!graph) return;
    const anySolo = host.voiceMix.some((v, i) => i < graph.voices.length && v.solo) || host.residualMix.solo;
    const level = (m) => (anySolo ? (m.solo ? m.gain : 0) : (m.mute ? 0 : m.gain));
    const sep = host.monitorOriginal ? 0 : 1;
    graph.voices.forEach((s, i) => {
      const m = host.voiceMix[i];
      s.gain.gain.setTargetAtTime(level(m) * sep, ctx.currentTime, 0.01);
      if (s.pan) s.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, m.pan || 0)), ctx.currentTime, 0.01);
    });
    graph.residual.gain.gain.setTargetAtTime(level(host.residualMix) * sep, ctx.currentTime, 0.01);
    graph.original.gain.gain.setTargetAtTime(host.monitorOriginal ? 1 : 0, ctx.currentTime, 0.01);
    if (graph.backing) {
      graph.backing.gain.gain.setTargetAtTime(host.backingEnabled ? 1 : 0, ctx.currentTime, 0.015);
    }
  }

  function stopSources() {
    if (!graph) return;
    const strips = [...graph.voices, graph.residual, graph.original];
    if (graph.backing) strips.push(graph.backing);
    for (const s of strips) {
      if (s.src) {
        s.src.onended = null;
        try { s.src.stop(); } catch (_) { /* already stopped */ }
        s.src = null;
      }
    }
  }

  function startSources(offset, endAt) {
    stopSources();
    const when = ctx.currentTime + 0.03;
    const pairs = [
      ...graph.voices.map((s, i) => [s, buffers.voices[i]]),
      [graph.residual, buffers.residual],
      [graph.original, buffers.original],
    ];
    if (graph.backing && buffers.backing) {
      pairs.push([graph.backing, buffers.backing]);
    }
    for (const [s, buf] of pairs) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(s.gain);
      if (endAt != null) src.start(when, offset, Math.max(0.01, endAt - offset));
      else src.start(when, offset);
      s.src = src;
    }
    startCtxTime = when;
    startOffset = offset;
  }

  function currentTime() {
    if (!host.playing || !ctx) return host.playhead;
    return startOffset + Math.max(0, ctx.currentTime - startCtxTime);
  }

  async function withAudio(start) {
    const id = ++requestId;
    audioError = false;
    pending = !buffers;
    publish();
    let timer;
    try {
      // Resume within the tap, before fetching or decoding stems.
      ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      const resume = ctx.resume();
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Playback timed out')), 25000);
      });
      await Promise.race([Promise.all([resume, loadAudio()]), timeout]);
      if (id !== requestId) return;
      pending = false;
      start();
    } catch {
      if (id !== requestId) return;
      if (!buffers) audioLoading = null;
      audioError = true;
      stop();
    } finally {
      clearTimeout(timer);
    }
  }

  function play(fromSec) {
    withAudio(() => {
      const dur = session.durationSeconds;
      let t = Math.max(0, Math.min(fromSec ?? host.playhead, dur - 0.05));
      if (host.loop && (t < host.loop[0] || t >= host.loop[1])) t = host.loop[0];
      if (t >= dur - 0.05) t = 0;
      host.playing = true;
      startSources(t, null);
      publish();
      sendTick();
    });
  }

  function stop() {
    requestId++;
    pending = false;
    host.playhead = currentTime();
    host.playing = false;
    stopSources();
    publish();
    sendTick();
  }

  function audition(voice, startSec, endSec) {
    withAudio(() => {
      if (host.playing) stop();
      publish();
      // Play the separated voice alone for the note's span.
      const src = ctx.createBufferSource();
      src.buffer = buffers.voices[voice] || buffers.original;
      src.connect(graph.master);
      src.start(ctx.currentTime + 0.01, Math.max(0, startSec), Math.max(0.05, endSec - startSec));
    });
  }

  // ---- ticks ---------------------------------------------------------------------------------
  function meters() {
    if (!graph || !host.playing) return [];
    const rms = (an) => {
      an.getFloatTimeDomainData(graph.meterBuf);
      let sum = 0;
      for (let i = 0; i < graph.meterBuf.length; i++) sum += graph.meterBuf[i] * graph.meterBuf[i];
      return Math.sqrt(sum / graph.meterBuf.length);
    };
    const out = graph.voices.map((s) => rms(s.meter));
    while (out.length < 7) out.push(0);
    out.push(rms(graph.residual.meter));
    return out;
  }

  function sendTick() {
    if (host.playing && session) {
      let t = currentTime();
      if (host.loop && t >= host.loop[1]) {
        startSources(host.loop[0], null);
        t = host.loop[0];
      } else if (t >= session.durationSeconds) {
        host.playing = false;
        stopSources();
        publish();
        t = 0;
      }
      host.playhead = t;
    }
    emit('tick', {
      state: host.state,
      progress: host.progress,
      analysisPhase: host.phase,
      capturedSeconds: 0,
      playing: host.playing,
      dawPlaying: false,
      playhead: host.playhead,
      reseparating: false,
      audioExportLocked: false,
      outputRoute: 'Preview',
      lastError: null,
      clipNotice: host.notice,
      resepFailure: null,
      meters: meters(),
    });
  }
  setInterval(() => { if (host.playing || host.state === 'analyzing') sendTick(); }, 33);

  // ---- analysis replay -----------------------------------------------------------------------
  function snapshot(extra) {
    return {
      revision: 1,
      clipId: 1,
      laneRevision: 0,
      appliedAudioLaneRevision: 0,
      audioRevision: 1,
      specRevision: 1,
      isPreliminary: true,
      origin: 'file',
      sampleRate: session.sampleRate,
      durationSeconds: session.durationSeconds,
      hopSeconds: session.hopSeconds,
      startPpq: 0,
      bpm: session.bpm,
      timeSigNum: session.timeSigNum,
      timeSigDen: session.timeSigDen,
      numVoices: 0,
      separationDirty: true,
      canUndo: false,
      canRedo: false,
      hasAudio: false,
      hasSpectrogram: true,
      statusMessage: 'Analyzing pitch...',
      notes: [],
      ...extra,
    };
  }

  const PHASES = [
    [0.0, 'Preprocessing audio...'],
    [0.12, 'Extracting harmonic features...'],
    [0.3, 'Analyzing pitch...'],
    [0.62, 'Tracking voices...'],
    [0.8, 'Separating stems...'],
    [0.93, 'Building stems and preview...'],
  ];

  let analysisStarted = false;
  function runAnalysis() {
    if (analysisStarted) return;
    analysisStarted = true;
    dataReady.then(() => {
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const total = reduced ? 300 : 3200;
      const t0 = performance.now();
      let sentSpec = false;
      let sentLanes = false;
      host.state = 'analyzing';
      const step = () => {
        const p = Math.min(1, (performance.now() - t0) / total);
        host.progress = p * 0.95;
        host.phase = PHASES.filter(([at]) => p >= at).pop()[1];
        if (!sentSpec && p >= 0.3) {
          sentSpec = true;
          emit('snapshot', snapshot({}));
        }
        if (!sentLanes && p >= 0.62) {
          sentLanes = true;
          // Lanes while still preliminary: the editor plays its voice-assignment sweep.
          emit('snapshot', snapshot({ laneRevision: 1, numVoices: session.numVoices, statusMessage: 'Tracking voices...' }));
        }
        if (p < 1) {
          requestAnimationFrame(step);
          return;
        }
        host.state = 'ready';
        publish();
        host.progress = 1;
        host.phase = '';
        emit('snapshot', snapshot({
          revision: 2,
          laneRevision: 1,
          appliedAudioLaneRevision: 1,
          isPreliminary: false,
          numVoices: session.numVoices,
          separationDirty: false,
          hasAudio: true,
          statusMessage: session.statusMessage,
          notes: session.notes,
        }));
        sendTick();
      };
      requestAnimationFrame(step);
    });
  }

  // Start when the editor scrolls into view on the product page (or at once when opened alone).
  function startWhenVisible() {
    if (!('IntersectionObserver' in window) || window.top === window) {
      runAnalysis();
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        runAnalysis();
      }
    }, { threshold: 0.35 });
    io.observe(document.documentElement);
  }

  // ---- MIDI export ---------------------------------------------------------------------------
  function exportMidi(voiceIndex, rangeStart, rangeEnd) {
    import('./demo-midi.js').then(({ exportPresetMidi }) => {
      const hasRange = rangeEnd > rangeStart && rangeStart >= 0;
      const voices = [];
      for (let v = 0; v < session.numVoices; v++) {
        if (voiceIndex != null && v !== voiceIndex) continue;
        voices.push({
          name: voiceNames[v] || `Voice ${v + 1}`,
          notes: session.notes
            .filter((n) => n.lane === v && (!hasRange || (n.endTime > rangeStart && n.startTime < rangeEnd)))
            .map((n) => ({
              start: hasRange ? Math.max(0, n.startTime - rangeStart) : n.startTime,
              end: hasRange ? Math.min(rangeEnd, n.endTime) - rangeStart : n.endTime,
              midi: n.roundedMidi,
              vel: n.velocity / 127,
            })),
        });
      }
      const bytes = exportPresetMidi({ bpm: session.bpm, voices });
      const blob = new Blob([bytes], { type: 'audio/midi' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = voiceIndex == null ? `Choirprint-${presetId}.mid` : `Choirprint-${presetId}-${voices[0].name}.mid`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  }

  // ---- messages from the editor --------------------------------------------------------------
  function onMessage(msg) {
    const { type, payload: p = {} } = msg || {};
    switch (type) {
      case 'init':
        dataReady.then(s => s && emit('init-state', {
          voices: 0,
          sensitivity: 0.5,
          minNoteMs: 46,
          quantizeIndex: 0,
          monitorOriginal: false,
          toneLevel: 0,
          outputRoute: 'Preview',
          reseparating: false,
          audioExportLocked: false,
          wrapperType: 'Web Demo',
          version: '1.0.2',
          state: 'idle',
          progress: 0,
          analysisPhase: '',
          capturedSeconds: 0,
          license: { required: false, licensed: true, checkoutUrl: TRY_URL },
          // Voice names as a user would set them in the inspector.
          voiceMix: voiceNames.map((name) => ({ name })), // empty: keep the editor's defaults
        })).then(() => { if (session) startWhenVisible(); });
        break;
      case 'transport-play': play(p.startSec); break;
      case 'transport-stop': stop(); break;
      case 'transport-seek':
        host.playhead = Math.max(0, p.seconds || 0);
        if (host.playing) play(host.playhead); else sendTick();
        break;
      case 'transport-loop':
        host.loop = p.endSec > p.startSec && p.startSec >= 0 ? [p.startSec, p.endSec] : null;
        break;
      case 'set-voice-mix':
        host.voiceMix[p.voice] = { gain: p.gain, pan: p.pan, mute: p.mute, solo: p.solo };
        applyMix();
        break;
      case 'set-residual-mix':
        host.residualMix = { gain: p.gain ?? 1, mute: Boolean(p.mute), solo: Boolean(p.solo) };
        applyMix();
        break;
      case 'set-monitor-mode':
        host.monitorOriginal = Boolean(p.original);
        applyMix();
        break;
      case 'audition-note': audition(p.voice, p.startSec, p.endSec); break;
      case 'save-voice-midi': exportMidi(p.voice, p.rangeStart, p.rangeEnd); break;
      case 'save-all-midi': exportMidi(null, p.rangeStart, p.rangeEnd); break;
      case 'dismiss-notice':
        host.notice = null;
        break;
      case 'feedback-draft':
        window.location.href = `mailto:support@dim7.jp?subject=${encodeURIComponent('Choirprint demo ' + p.topic)}&body=${encodeURIComponent(p.message)}`;
        break;
      case 'open-external-url':
        window.open(TRY_URL, '_top');
        break;
      case 'set-voice-name':
        voiceNames[p.voice] = p.name;
        break;
      case 'set-tone-level':
      case 'dismiss-error':
      case 'ev':
        break;
      case 'load-file':
        notice('In the plugin you drop your own vocals here or capture them from the DAW. Try it free for 15 minutes.');
        break;
      case 'transfer-toggle':
        notice('Transfer records the vocal track straight from your DAW. Try it free for 15 minutes.');
        break;
      default:
        if (/^(edit-|save-|reanalyze|reseparate|set-param|retry|license-)/.test(type)) notice(NEEDS_PLUGIN);
        break;
    }
  }

  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (ev.source === parent && msg && msg.type === 'set-backing' && preset.hasBacking) {
      host.backingEnabled = Boolean(msg.enabled);
      applyMix();
    }
  });

  window.__JUCE__ = {
    backend: {
      emitEvent(name, data) {
        if (name !== 'choirprintMsg') return;
        if (data.type === 'transport-play' || data.type === 'audition-note' || data.type === 'feedback-draft') onMessage(data);
        else setTimeout(() => onMessage(data), 0);
      },
      addEventListener(name, fn) {
        if (name === 'choirprintHostEvent') listeners.push(fn);
      },
    },
  };
})();
