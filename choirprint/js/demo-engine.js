// Choirprint Interactive Browser Demo Engine
// - Plays sample-accurate synchronized multi-track vocal stems + Residual + Original + MIDI Tone
// - Automatically loads real WAV stems from ./demo/<preset-id>/ if present,
//   or renders lush multi-formant choral/rock vocal stems via OfflineAudioContext.
// - Renders a 2-layer Canvas (Spectrogram + Pitch f0 Contours + MIDI Notes + 60fps Playhead).

import {
  DEMO_PRESETS,
  VOICE_PALETTE,
  midiToHz,
  midiToName,
} from './demo-presets.js';
import { exportPresetMidi } from './midi-export.js';
import { showToast } from './glass-fx.js';

const VOWEL_FORMANTS = {
  ah: [730, 1090, 2440],
  eh: [530, 1840, 2480],
  ee: [270, 2290, 3010],
  oh: [570, 840, 2410],
  oo: [300, 870, 2240],
};

export class ChoirprintDemo {
  constructor(getDict) {
    this.getDict = getDict;
    this.presetIndex = 0;
    this.preset = DEMO_PRESETS[0];

    this.audioCtx = null;
    this.bufferCache = new Map(); // preset.id -> { isReal, original, voices[], residual, tone }
    this.activeSources = [];
    this.voiceNodes = []; // { gain, pan, analyser, data }
    this.residualNodes = null;
    this.originalGain = null;
    this.toneGain = null;

    this.isPlaying = false;
    this.startTimeCtx = 0;
    this.playOffset = 0;
    this.currentTime = 0;

    this.mode = 'separated'; // 'separated' | 'original'
    this.toneLevel = 0.0;
    this.showSpec = true;
    this.showPitch = true;
    this.showNotes = true;

    this.voiceStates = [];
    this.residualState = { solo: false, mute: false, gain: 0.9 };
    this.hoverInfo = null;
    this.rafId = null;
    this.hasShownNudge = false;
    this.nudgeTimer = null;

    this.el = {
      presetTabs: document.querySelectorAll('.preset-tab'),
      trackTitle: document.getElementById('stTrackTitle'),
      trackMeta: document.getElementById('stTrackMeta'),
      sourceBadge: document.getElementById('audioSourceBadge'),
      voiceList: document.getElementById('voiceList'),
      mobileSoloGrid: document.getElementById('mobileSoloGrid'),
      voiceCount: document.getElementById('sidebarVoiceCount'),
      resRow: document.getElementById('residualRow'),
      resSoloBtn: document.getElementById('resSoloBtn'),
      resMuteBtn: document.getElementById('resMuteBtn'),
      resGainSlider: document.getElementById('resGainSlider'),
      stageWrap: document.getElementById('studioStage'),
      stageBase: document.getElementById('stageBase'),
      stageOverlay: document.getElementById('stageOverlay'),
      pitchPill: document.getElementById('stagePitchPill'),
      guidePill: document.getElementById('stageGuidePill'),
      startOverlay: document.getElementById('stageStartOverlay'),
      startPlayBtn: document.getElementById('startPlayBtn'),
      playBtn: document.getElementById('playBtn'),
      playLabel: document.getElementById('playLabel'),
      playIcon: document.getElementById('playIcon'),
      timeCur: document.getElementById('timeCur'),
      timeTotal: document.getElementById('timeTotal'),
      modeSepBtn: document.getElementById('modeSepBtn'),
      modeOrigBtn: document.getElementById('modeOrigBtn'),
      toneSlider: document.getElementById('toneSlider'),
      toneVal: document.getElementById('toneVal'),
      exportMidiBtn: document.getElementById('exportMidiBtn'),
      layerSpecBtn: document.getElementById('layerSpecBtn'),
      layerPitchBtn: document.getElementById('layerPitchBtn'),
      layerNotesBtn: document.getElementById('layerNotesBtn'),
      creditText: document.getElementById('demoCreditText'),
      creditLink: document.getElementById('demoCreditLink'),
    };

    this.bindEvents();
    this.loadPreset(0);
    this.startAnimationLoop();
  }

  bindEvents() {
    this.el.presetTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const idx = Number(tab.dataset.preset);
        if (idx === this.presetIndex) return;
        const wasPlaying = this.isPlaying;
        this.stop();
        this.loadPreset(idx);
        if (wasPlaying) this.play();
      });
    });

    this.el.startPlayBtn.addEventListener('click', () => {
      this.el.startOverlay.classList.add('is-hidden');
      this.play();
    });

    this.el.playBtn.addEventListener('click', () => {
      this.el.startOverlay.classList.add('is-hidden');
      if (this.isPlaying) this.stop();
      else this.play();
    });

    this.el.modeSepBtn.addEventListener('click', () => this.setMode('separated'));
    this.el.modeOrigBtn.addEventListener('click', () => this.setMode('original'));

    this.el.toneSlider.addEventListener('input', (e) => {
      this.toneLevel = Number(e.target.value);
      this.el.toneVal.textContent = `${Math.round(this.toneLevel * 100)}%`;
      this.updateMixerGains();
    });

    this.el.resSoloBtn.addEventListener('click', () => {
      this.residualState.solo = !this.residualState.solo;
      if (this.residualState.solo) this.residualState.mute = false;
      this.syncResidualUi();
      this.updateMixerGains();
    });

    this.el.resMuteBtn.addEventListener('click', () => {
      this.residualState.mute = !this.residualState.mute;
      if (this.residualState.mute) this.residualState.solo = false;
      this.syncResidualUi();
      this.updateMixerGains();
    });

    this.el.resGainSlider.addEventListener('input', (e) => {
      this.residualState.gain = Number(e.target.value);
      this.updateMixerGains();
    });

    const toggleLayer = (btn, prop) => {
      btn.addEventListener('click', () => {
        this[prop] = !this[prop];
        btn.classList.toggle('is-active', this[prop]);
        this.renderBaseCanvas();
        this.renderOverlayCanvas();
      });
    };
    toggleLayer(this.el.layerSpecBtn, 'showSpec');
    toggleLayer(this.el.layerPitchBtn, 'showPitch');
    toggleLayer(this.el.layerNotesBtn, 'showNotes');

    this.el.exportMidiBtn.addEventListener('click', () => {
      exportPresetMidi(this.preset);
      const dict = this.getDict();
      showToast(dict.toast_midi);
    });

    // Canvas seek & pitch readout
    this.el.stageOverlay.addEventListener('pointerdown', (e) => {
      this.el.startOverlay.classList.add('is-hidden');
      const rect = this.el.stageOverlay.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      this.playOffset = frac * this.preset.duration;
      this.currentTime = this.playOffset;
      if (this.isPlaying) {
        this.stop(true);
        this.play();
      } else {
        this.updateTimeReadout();
        this.renderOverlayCanvas();
      }
    });

    this.el.stageOverlay.addEventListener('pointermove', (e) => {
      const rect = this.el.stageOverlay.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const t = (x / rect.width) * this.preset.duration;
      const midi =
        this.preset.midiMax - (y / rect.height) * (this.preset.midiMax - this.preset.midiMin);
      this.hoverInfo = { t, midi };
      this.el.pitchPill.textContent = `${midiToName(midi)} · ${t.toFixed(2)}s`;
    });

    this.el.stageOverlay.addEventListener('pointerleave', () => {
      this.hoverInfo = null;
      this.el.pitchPill.textContent = `${this.preset.bpm} BPM`;
    });

    // Keyboard Spacebar play/stop when demo is visible
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && e.target === document.body) {
        const rect = this.el.stageWrap.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
          e.preventDefault();
          this.el.startOverlay.classList.add('is-hidden');
          if (this.isPlaying) this.stop();
          else this.play();
        }
      }
    });

    const ro = new ResizeObserver(() => {
      this.resizeCanvases();
      this.renderBaseCanvas();
      this.renderOverlayCanvas();
    });
    ro.observe(this.el.stageWrap);
  }

  loadPreset(idx) {
    this.presetIndex = idx;
    this.preset = DEMO_PRESETS[idx];
    this.playOffset = 0;
    this.currentTime = 0;

    this.el.presetTabs.forEach((tab, i) => {
      tab.classList.toggle('is-active', i === idx);
    });

    this.el.trackTitle.textContent = this.preset.title;
    this.el.trackMeta.textContent = `${this.preset.subtitle} · ${this.preset.bpm} BPM`;
    this.el.voiceCount.textContent = String(this.preset.voices.length);
    this.el.pitchPill.textContent = `${this.preset.bpm} BPM`;

    this.voiceStates = this.preset.voices.map((v) => ({
      solo: false,
      mute: false,
      gain: 1.0,
      pan: v.defaultPan || 0,
    }));
    this.residualState = { solo: false, mute: false, gain: 0.9 };

    this.buildVoiceSidebar();
    this.buildMobileSoloBar();
    this.syncResidualUi();
    this.updateCreditUi();
    this.updateTimeReadout();
    this.resizeCanvases();
    this.renderBaseCanvas();
    this.renderOverlayCanvas();
    this.prefetchAnalysis(this.preset);
  }

  startFromHero() {
    this.el.startOverlay.classList.add('is-hidden');
    if (!this.isPlaying) {
      this.play();
    }
  }

  triggerSoloNudge() {
    if (this.hasShownNudge) return;
    this.hasShownNudge = true;
    if (this.el.guidePill) {
      this.el.guidePill.classList.add('is-visible');
    }
    const soloBtns = this.el.voiceList.querySelectorAll('[data-act="solo"]');
    [1, 2].forEach((idx) => {
      if (soloBtns[idx]) soloBtns[idx].classList.add('is-nudge');
    });
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(() => {
      soloBtns.forEach((b) => b.classList.remove('is-nudge'));
      if (this.el.guidePill) {
        this.el.guidePill.classList.remove('is-visible');
      }
    }, 5200);
  }

  buildMobileSoloBar() {
    if (!this.el.mobileSoloGrid) return;
    const dict = this.getDict();
    this.el.mobileSoloGrid.innerHTML = '';

    const makeBtn = (label, hex, act, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mobile-solo-btn';
      if (hex) btn.style.setProperty('--v-hex', hex);
      btn.dataset.mobileAct = act;
      if (idx != null) btn.dataset.voiceIdx = String(idx);
      btn.innerHTML = `<span class="mobile-solo-dot"></span><span>${label}</span>`;
      btn.addEventListener('click', () => {
        this.el.startOverlay.classList.add('is-hidden');
        if (this.mode !== 'separated') this.setMode('separated');
        if (act === 'all') {
          this.voiceStates.forEach((v) => { v.solo = false; v.mute = false; });
          this.residualState.solo = false;
          this.residualState.mute = false;
        } else if (act === 'residual') {
          const next = !this.residualState.solo;
          this.voiceStates.forEach((v) => { v.solo = false; v.mute = false; });
          this.residualState.solo = next;
          this.residualState.mute = false;
        } else if (act === 'voice') {
          const next = !this.voiceStates[idx].solo;
          this.voiceStates.forEach((v, vi) => { v.solo = vi === idx ? next : false; v.mute = false; });
          this.residualState.solo = false;
          this.residualState.mute = false;
        }
        this.syncVoiceRowsUi();
        this.updateMixerGains();
        if (!this.isPlaying) this.play();
      });
      this.el.mobileSoloGrid.appendChild(btn);
    };

    makeBtn(dict.mobile_all_voices || 'All Voices', '#f1f3f7', 'all', null);
    this.preset.voices.forEach((v, i) => {
      const pal = VOICE_PALETTE[i % VOICE_PALETTE.length];
      makeBtn(v.name, pal.hex, 'voice', i);
    });
    makeBtn(dict.residual_name || 'Residual', '#7c8596', 'residual', null);
    this.syncMobileSoloUi();
  }

  syncMobileSoloUi() {
    if (!this.el.mobileSoloGrid) return;
    const anySolo = this.voiceStates.some((v) => v.solo) || this.residualState.solo;
    this.el.mobileSoloGrid.querySelectorAll('.mobile-solo-btn').forEach((btn) => {
      const act = btn.dataset.mobileAct;
      if (act === 'all') {
        btn.classList.toggle('is-active', !anySolo);
      } else if (act === 'residual') {
        btn.classList.toggle('is-active', this.residualState.solo);
      } else if (act === 'voice') {
        const idx = Number(btn.dataset.voiceIdx);
        btn.classList.toggle('is-active', Boolean(this.voiceStates[idx] && this.voiceStates[idx].solo));
      }
    });
  }

  async prefetchAnalysis(preset) {
    if (preset.hasRealAnalysis) return;
    try {
      const aRes = await fetch(`${preset.stemsDir}/analysis.json`);
      if (!aRes.ok) return;
      const analysis = await aRes.json();
      this.applyRealAnalysis(preset, analysis);
      if (this.preset.id === preset.id) {
        this.voiceStates = preset.voices.map(() => ({
          solo: false,
          mute: false,
          gain: 1.0,
          pan: 0,
        }));
        this.buildVoiceSidebar();
        this.buildMobileSoloBar();
        this.syncResidualUi();
        this.updateCreditUi();
        this.updateTimeReadout();
        this.renderBaseCanvas();
        this.renderOverlayCanvas();
      }
    } catch (_) {}
  }

  applyRealAnalysis(preset, analysis) {
    preset.duration = analysis.duration || preset.duration;
    preset.midiMin = analysis.midiMin ?? preset.midiMin;
    preset.midiMax = analysis.midiMax ?? preset.midiMax;
    preset.hopSeconds = analysis.hopSeconds || 0.02;
    preset.hasRealAnalysis = true;
    if (Array.isArray(analysis.voices)) {
      analysis.voices.forEach((av, idx) => {
        if (preset.voices[idx]) {
          preset.voices[idx].notes = av.notes || [];
          preset.voices[idx].realPitch = av.pitch || null;
          if (preset.realVoiceNames && preset.realVoiceNames[idx]) {
            preset.voices[idx].name = preset.realVoiceNames[idx];
          }
          const midis = (av.notes || []).map((n) => n.midi);
          if (midis.length > 0) {
            preset.voices[idx].range = `${midiToName(Math.min(...midis))} - ${midiToName(Math.max(...midis))}`;
          }
          preset.voices[idx].defaultPan = 0;
        }
      });
    }
  }

  updateCreditUi() {
    const dict = this.getDict();
    this.el.creditText.textContent = dict[this.preset.creditKey] || '';
    this.el.creditLink.href = this.preset.creditUrl;
    const cached = this.bufferCache.get(this.preset.id);
    const isReal = Boolean((cached && cached.isReal) || this.preset.hasRealAnalysis);
    this.el.sourceBadge.textContent = isReal ? dict.source_real : dict.source_synth;
    this.el.playLabel.textContent = this.isPlaying ? dict.btn_stop : dict.btn_play;
  }

  buildVoiceSidebar() {
    this.el.voiceList.innerHTML = '';
    this.preset.voices.forEach((voice, i) => {
      const pal = VOICE_PALETTE[i % VOICE_PALETTE.length];
      const st = this.voiceStates[i];
      const row = document.createElement('div');
      row.className = 'voice-row';
      row.style.setProperty('--v-hex', pal.hex);
      row.style.setProperty('--v-rgb', pal.rgb);

      const panText = (p) => {
        if (Math.abs(p) < 0.04) return 'C';
        return p < 0 ? `L${Math.round(Math.abs(p) * 50)}` : `R${Math.round(p * 50)}`;
      };

      row.innerHTML = `
        <div class="v-bar"></div>
        <div class="v-body">
          <div class="v-top">
            <div class="v-name-wrap">
              <span class="v-name">${voice.name}</span>
              <span class="v-range mono">${voice.range}</span>
            </div>
          </div>
          <div class="v-controls">
            <button class="sm-btn" data-act="solo" title="Solo">S</button>
            <button class="sm-btn" data-act="mute" title="Mute">M</button>
            <input class="mac-slider" type="range" min="0" max="1.4" step="0.02" value="${st.gain}" aria-label="${voice.name} gain" />
            <span class="v-pan mono" title="Click to cycle Pan">${panText(st.pan)}</span>
          </div>
          <div class="v-meter-track"><div class="v-meter-fill" data-meter="${i}"></div></div>
        </div>
      `;

      const soloBtn = row.querySelector('[data-act="solo"]');
      const muteBtn = row.querySelector('[data-act="mute"]');
      const slider = row.querySelector('input[type="range"]');
      const panEl = row.querySelector('.v-pan');

      soloBtn.addEventListener('click', () => {
        st.solo = !st.solo;
        if (st.solo) st.mute = false;
        this.syncVoiceRowsUi();
        this.updateMixerGains();
      });

      muteBtn.addEventListener('click', () => {
        st.mute = !st.mute;
        if (st.mute) st.solo = false;
        this.syncVoiceRowsUi();
        this.updateMixerGains();
      });

      slider.addEventListener('input', (e) => {
        st.gain = Number(e.target.value);
        this.updateMixerGains();
      });

      panEl.addEventListener('click', () => {
        const stops = [-0.5, -0.25, 0, 0.25, 0.5];
        const nextIdx = (stops.findIndex((s) => Math.abs(s - st.pan) < 0.15) + 1) % stops.length;
        st.pan = stops[nextIdx];
        panEl.textContent = panText(st.pan);
        this.updateMixerGains();
      });

      this.el.voiceList.appendChild(row);
    });
  }

  syncVoiceRowsUi() {
    const anySolo =
      this.voiceStates.some((v) => v.solo) || this.residualState.solo;
    const rows = this.el.voiceList.querySelectorAll('.voice-row');
    rows.forEach((row, i) => {
      const st = this.voiceStates[i];
      const audible = anySolo ? st.solo : !st.mute;
      row.classList.toggle('is-soloed', st.solo);
      row.classList.toggle('is-muted', !audible);
      row.querySelector('[data-act="solo"]').classList.toggle('is-solo', st.solo);
      row.querySelector('[data-act="mute"]').classList.toggle('is-mute', st.mute);
    });
    this.syncResidualUi();
    this.syncMobileSoloUi();
    this.renderOverlayCanvas();
  }

  syncResidualUi() {
    const anySolo =
      this.voiceStates.some((v) => v.solo) || this.residualState.solo;
    const audible = anySolo ? this.residualState.solo : !this.residualState.mute;
    this.el.resRow.classList.toggle('is-soloed', this.residualState.solo);
    this.el.resRow.classList.toggle('is-muted', !audible);
    this.el.resSoloBtn.classList.toggle('is-solo', this.residualState.solo);
    this.el.resMuteBtn.classList.toggle('is-mute', this.residualState.mute);
    this.syncMobileSoloUi();
  }

  setMode(mode) {
    this.mode = mode;
    this.el.modeSepBtn.classList.toggle('is-active', mode === 'separated');
    this.el.modeOrigBtn.classList.toggle('is-active', mode === 'original');
    this.updateMixerGains();
  }

  async ensureBuffers(preset) {
    if (this.bufferCache.has(preset.id)) {
      return this.bufferCache.get(preset.id);
    }

    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new Ctx();
    }

    // Try loading drop-in real Choirprint WAV stems + optional real analysis.json first
    try {
      const probe = await fetch(`${preset.stemsDir}/original.wav`, { method: 'HEAD' });
      if (probe.ok) {
        try {
          const aRes = await fetch(`${preset.stemsDir}/analysis.json`);
          if (aRes.ok) {
            const analysis = await aRes.json();
            preset.duration = analysis.duration || preset.duration;
            preset.midiMin = analysis.midiMin ?? preset.midiMin;
            preset.midiMax = analysis.midiMax ?? preset.midiMax;
            preset.hopSeconds = analysis.hopSeconds || 0.02;
            preset.hasRealAnalysis = true;
            if (Array.isArray(analysis.voices)) {
              analysis.voices.forEach((av, idx) => {
                if (preset.voices[idx]) {
                  preset.voices[idx].notes = av.notes || [];
                  preset.voices[idx].realPitch = av.pitch || null;
                }
              });
            }
          }
        } catch (_) {}

        const loadAudio = async (url) => {
          const res = await fetch(url);
          if (!res.ok) throw new Error('missing');
          const arr = await res.arrayBuffer();
          return this.audioCtx.decodeAudioData(arr);
        };
        const [original, residual, ...voices] = await Promise.all([
          loadAudio(`${preset.stemsDir}/original.wav`),
          loadAudio(`${preset.stemsDir}/residual.wav`),
          ...preset.voices.map((_, i) => loadAudio(`${preset.stemsDir}/voice_${i + 1}.wav`)),
        ]);
        const tone = await this.renderToneBuffer(preset);
        const pack = { isReal: true, original, voices, residual, tone };
        this.bufferCache.set(preset.id, pack);
        this.updateCreditUi();
        this.updateTimeReadout();
        this.renderBaseCanvas();
        this.renderOverlayCanvas();
        return pack;
      }
    } catch (_) {
      // Fall back silently to offline formant vocal synthesis
    }

    const pack = await this.synthesizePresetBuffers(preset);
    this.bufferCache.set(preset.id, pack);
    this.updateCreditUi();
    return pack;
  }

  async synthesizePresetBuffers(preset) {
    const sr = 44100;
    const len = Math.ceil((preset.duration + 0.8) * sr);

    const renderVoice = async (voice) => {
      const off = new OfflineAudioContext(1, len, sr);
      const master = off.createGain();
      master.gain.value = 0.28;
      master.connect(off.destination);

      for (const note of voice.notes) {
        const baseHz = midiToHz(note.midi);
        const dur = Math.max(0.08, note.end - note.start);
        const formants = VOWEL_FORMANTS[note.vowel] || VOWEL_FORMANTS.ah;

        // 2 slightly detuned sawtooth oscillators for natural choral ensemble warmth
        const voiceEnv = off.createGain();
        voiceEnv.gain.setValueAtTime(0.0001, note.start);
        voiceEnv.gain.linearRampToValueAtTime(note.vel * 0.9, note.start + Math.min(0.09, dur * 0.25));
        voiceEnv.gain.setValueAtTime(note.vel * 0.82, Math.max(note.start + 0.09, note.end - 0.1));
        voiceEnv.gain.exponentialRampToValueAtTime(0.0001, note.end + 0.14);

        const lfo = off.createOscillator();
        const lfoGain = off.createGain();
        lfo.frequency.value = voice.vibRate || 5.2;
        lfoGain.gain.value = baseHz * (voice.vibDepth || 0.12) * 0.06;
        lfo.connect(lfoGain);

        const sourceBus = off.createGain();
        sourceBus.gain.value = 0.55;

        [-4.5, 4.5].forEach((cents) => {
          const osc = off.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.value = baseHz * Math.pow(2, cents / 1200);
          lfoGain.connect(osc.frequency);
          osc.connect(sourceBus);
          osc.start(note.start);
          osc.stop(note.end + 0.18);
        });
        lfo.start(note.start);
        lfo.stop(note.end + 0.18);

        // Parallel 3-band vowel formant resonator
        const fGains = [1.0, 0.52, 0.22];
        const fQs = [5.5, 7.2, 9.0];
        formants.forEach((freq, fi) => {
          const bp = off.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = freq * (voice.formantShift || 1.0);
          bp.Q.value = fQs[fi];
          const fg = off.createGain();
          fg.gain.value = fGains[fi];
          sourceBus.connect(bp);
          bp.connect(fg);
          fg.connect(voiceEnv);
        });

        // Warm fundamental reinforcement
        const lp = off.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = baseHz * 1.8;
        const lg = off.createGain();
        lg.gain.value = 0.34;
        sourceBus.connect(lp);
        lp.connect(lg);
        lg.connect(voiceEnv);

        voiceEnv.connect(master);
      }

      return off.startRendering();
    };

    // Synthesize breath & sibilant air residual aligned to phrase attacks
    const renderResidual = async () => {
      const off = new OfflineAudioContext(1, len, sr);
      const noiseBuf = off.createBuffer(1, len, sr);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        data[i] = (b0 + b1 + b2 + w * 0.18) * 0.22;
      }

      const src = off.createBufferSource();
      src.buffer = noiseBuf;

      const hp = off.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 3400;
      hp.Q.value = 0.85;

      const env = off.createGain();
      env.gain.setValueAtTime(0.06, 0);
      // Add subtle breath swells on phrase onsets of Voice 1
      for (const n of preset.voices[0].notes) {
        env.gain.setValueAtTime(0.06, Math.max(0, n.start - 0.05));
        env.gain.linearRampToValueAtTime(0.26, n.start + 0.03);
        env.gain.exponentialRampToValueAtTime(0.07, n.start + 0.24);
      }

      src.connect(hp);
      hp.connect(env);
      env.connect(off.destination);
      src.start(0);
      return off.startRendering();
    };

    const [voices, residual, tone] = await Promise.all([
      Promise.all(preset.voices.map((v) => renderVoice(v))),
      renderResidual(),
      this.renderToneBuffer(preset),
    ]);

    // Build stereo Original mix by summing all voices + residual with gentle studio hall air
    const original = this.audioCtx.createBuffer(2, len, sr);
    const outL = original.getChannelData(0);
    const outR = original.getChannelData(1);
    const resData = residual.getChannelData(0);

    for (let i = 0; i < len; i++) {
      let l = resData[i] * 0.85;
      let r = resData[i] * 0.85;
      for (let v = 0; v < voices.length; v++) {
        const s = voices[v].getChannelData(0)[i];
        const pan = preset.voices[v].defaultPan || 0;
        const gL = Math.cos(((pan + 1) * Math.PI) / 4);
        const gR = Math.sin(((pan + 1) * Math.PI) / 4);
        l += s * gL;
        r += s * gR;
      }
      outL[i] = Math.tanh(l * 0.95);
      outR[i] = Math.tanh(r * 0.95);
    }

    return { isReal: false, original, voices, residual, tone };
  }

  async renderToneBuffer(preset) {
    const sr = 44100;
    const len = Math.ceil((preset.duration + 0.5) * sr);
    const off = new OfflineAudioContext(1, len, sr);
    const master = off.createGain();
    master.gain.value = 0.2;
    master.connect(off.destination);

    preset.voices.forEach((voice) => {
      voice.notes.forEach((note) => {
        const osc = off.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = midiToHz(note.midi);
        const g = off.createGain();
        g.gain.setValueAtTime(0.0001, note.start);
        g.gain.linearRampToValueAtTime(0.32, note.start + 0.02);
        g.gain.setValueAtTime(0.24, Math.max(note.start + 0.02, note.end - 0.04));
        g.gain.exponentialRampToValueAtTime(0.0001, note.end + 0.05);
        osc.connect(g);
        g.connect(master);
        osc.start(note.start);
        osc.stop(note.end + 0.08);
      });
    });

    return off.startRendering();
  }

  async play() {
    const pack = await this.ensureBuffers(this.preset);
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.stop(true);
    const now = this.audioCtx.currentTime;
    const offset = this.playOffset % this.preset.duration;
    this.startTimeCtx = now - offset;
    this.isPlaying = true;
    this.activeSources = [];
    this.voiceNodes = [];

    // Voice tracks
    pack.voices.forEach((buf, i) => {
      const src = this.audioCtx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = this.preset.duration;

      const gain = this.audioCtx.createGain();
      const pan = this.audioCtx.createStereoPanner();
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;

      src.connect(gain);
      gain.connect(pan);
      pan.connect(analyser);
      analyser.connect(this.audioCtx.destination);
      src.start(now, offset);

      this.activeSources.push(src);
      this.voiceNodes.push({
        gain,
        pan,
        analyser,
        data: new Uint8Array(analyser.fftSize),
      });
    });

    // Residual track
    const resSrc = this.audioCtx.createBufferSource();
    resSrc.buffer = pack.residual;
    resSrc.loop = true;
    resSrc.loopStart = 0;
    resSrc.loopEnd = this.preset.duration;
    const resGain = this.audioCtx.createGain();
    resSrc.connect(resGain);
    resGain.connect(this.audioCtx.destination);
    resSrc.start(now, offset);
    this.activeSources.push(resSrc);
    this.residualNodes = { gain: resGain };

    // Original stereo track
    const origSrc = this.audioCtx.createBufferSource();
    origSrc.buffer = pack.original;
    origSrc.loop = true;
    origSrc.loopStart = 0;
    origSrc.loopEnd = this.preset.duration;
    const origGain = this.audioCtx.createGain();
    origSrc.connect(origGain);
    origGain.connect(this.audioCtx.destination);
    origSrc.start(now, offset);
    this.activeSources.push(origSrc);
    this.originalGain = origGain;

    // MIDI Audition Tone track
    const toneSrc = this.audioCtx.createBufferSource();
    toneSrc.buffer = pack.tone;
    toneSrc.loop = true;
    toneSrc.loopStart = 0;
    toneSrc.loopEnd = this.preset.duration;
    const toneGain = this.audioCtx.createGain();
    toneSrc.connect(toneGain);
    toneGain.connect(this.audioCtx.destination);
    toneSrc.start(now, offset);
    this.activeSources.push(toneSrc);
    this.toneGain = toneGain;

    this.updateMixerGains();
    this.syncPlayButtonUi();
    this.triggerSoloNudge();
  }

  stop(keepOffset = false) {
    if (this.isPlaying && this.audioCtx) {
      this.playOffset = (this.audioCtx.currentTime - this.startTimeCtx) % this.preset.duration;
    }
    if (!keepOffset) {
      this.currentTime = this.playOffset;
    }
    this.activeSources.forEach((s) => {
      try { s.stop(); } catch (_) {}
      try { s.disconnect(); } catch (_) {}
    });
    this.activeSources = [];
    this.voiceNodes = [];
    this.residualNodes = null;
    this.originalGain = null;
    this.toneGain = null;
    this.isPlaying = false;
    this.syncPlayButtonUi();
    this.clearMeters();
  }

  updateMixerGains() {
    if (!this.audioCtx || !this.isPlaying) return;
    const t = this.audioCtx.currentTime;
    const isOrig = this.mode === 'original';
    const anySolo =
      this.voiceStates.some((v) => v.solo) || this.residualState.solo;

    this.voiceNodes.forEach((node, i) => {
      const st = this.voiceStates[i];
      const audible = !isOrig && (anySolo ? st.solo : !st.mute);
      node.gain.gain.setTargetAtTime(audible ? st.gain : 0, t, 0.015);
      node.pan.pan.setTargetAtTime(st.pan, t, 0.015);
    });

    if (this.residualNodes) {
      const resAudible =
        !isOrig && (anySolo ? this.residualState.solo : !this.residualState.mute);
      this.residualNodes.gain.gain.setTargetAtTime(
        resAudible ? this.residualState.gain : 0,
        t,
        0.015
      );
    }

    if (this.originalGain) {
      this.originalGain.gain.setTargetAtTime(isOrig ? 1.0 : 0, t, 0.015);
    }

    if (this.toneGain) {
      this.toneGain.gain.setTargetAtTime(this.toneLevel * 0.9, t, 0.015);
    }
  }

  syncPlayButtonUi() {
    const dict = this.getDict();
    this.el.playBtn.classList.toggle('is-playing', this.isPlaying);
    this.el.playLabel.textContent = this.isPlaying ? dict.btn_stop : dict.btn_play;
    this.el.playIcon.innerHTML = this.isPlaying
      ? '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor"/>'
      : '<path d="M4.2 2.5l9.3 5.5-9.3 5.5z" fill="currentColor"/>';
  }

  clearMeters() {
    this.el.voiceList.querySelectorAll('.v-meter-fill').forEach((m) => {
      m.style.width = '0%';
    });
  }

  updateTimeReadout() {
    this.el.timeCur.textContent = `${this.currentTime.toFixed(2)}s`;
    this.el.timeTotal.textContent = `/ ${this.preset.duration.toFixed(2)}s`;
  }

  resizeCanvases() {
    const rect = this.el.stageWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    [this.el.stageBase, this.el.stageOverlay].forEach((c) => {
      c.width = Math.max(1, Math.floor(rect.width * dpr));
      c.height = Math.max(1, Math.floor(rect.height * dpr));
    });
  }

  renderBaseCanvas() {
    const c = this.el.stageBase;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.fillStyle = '#0b0d11';
    ctx.fillRect(0, 0, w, h);

    const { midiMin, midiMax, duration, voices } = this.preset;
    const midiSpan = midiMax - midiMin;
    const yForMidi = (m) => h * (1 - (m - midiMin) / midiSpan);
    const xForTime = (t) => (t / duration) * w;

    // 1. Spectrogram harmonic glow layer
    if (this.showSpec) {
      ctx.save();
      voices.forEach((v) => {
        v.notes.forEach((n) => {
          const x0 = xForTime(n.start);
          const x1 = xForTime(n.end);
          // Fundamental + 2nd & 3rd harmonics in Deep Slate -> Steel Blue -> Ice ramp
          [0, 12, 19].forEach((semi, hi) => {
            const m = n.midi + semi;
            if (m > midiMax + 2 || m < midiMin - 2) return;
            const y = yForMidi(m);
            const bandH = (hi === 0 ? 18 : hi === 1 ? 12 : 8) * dpr;
            const alpha = hi === 0 ? 0.28 : hi === 1 ? 0.14 : 0.07;
            const grad = ctx.createLinearGradient(0, y - bandH, 0, y + bandH);
            grad.addColorStop(0, 'rgba(28, 48, 82, 0)');
            grad.addColorStop(0.5, `rgba(96, 158, 212, ${alpha})`);
            grad.addColorStop(1, 'rgba(28, 48, 82, 0)');
            ctx.fillStyle = grad;
            ctx.fillRect(x0, y - bandH, Math.max(2, x1 - x0), bandH * 2);
          });
        });
      });
      ctx.restore();
    }

    // 2. Pitch horizontal grid (C notes highlighted)
    ctx.save();
    ctx.font = `${10 * dpr}px "SF Mono", ui-monospace, monospace`;
    for (let m = Math.ceil(midiMin); m <= Math.floor(midiMax); m++) {
      const y = Math.round(yForMidi(m)) + 0.5;
      const isC = ((m % 12) + 12) % 12 === 0;
      const isF = ((m % 12) + 12) % 12 === 5;
      if (!isC && !isF) continue;
      ctx.strokeStyle = isC ? 'rgba(255, 255, 255, 0.1)' : 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      if (isC) {
        ctx.fillStyle = 'rgba(226, 232, 245, 0.36)';
        ctx.fillText(midiToName(m), 8 * dpr, y - 4 * dpr);
      }
    }

    // 3. Beat vertical grid
    const beatSec = 60 / this.preset.bpm;
    for (let b = 0; b * beatSec < duration; b++) {
      const x = Math.round(xForTime(b * beatSec)) + 0.5;
      const isBar = b % 3 === 0;
      ctx.strokeStyle = isBar ? 'rgba(255, 255, 255, 0.085)' : 'rgba(255, 255, 255, 0.03)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    ctx.restore();
  }

  renderOverlayCanvas() {
    const c = this.el.stageOverlay;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, w, h);

    const { midiMin, midiMax, duration, voices } = this.preset;
    const midiSpan = midiMax - midiMin;
    const yForMidi = (m) => h * (1 - (m - midiMin) / midiSpan);
    const xForTime = (t) => (t / duration) * w;
    const anySolo =
      this.voiceStates.some((v) => v.solo) || this.residualState.solo;

    voices.forEach((voice, vi) => {
      const pal = VOICE_PALETTE[vi % VOICE_PALETTE.length];
      const st = this.voiceStates[vi];
      const audible = this.mode === 'original' || (anySolo ? st.solo : !st.mute);
      const alpha = audible ? 1.0 : 0.16;

      // MIDI note pills
      if (this.showNotes) {
        const noteH = Math.max(7 * dpr, (h / midiSpan) * 0.72);
        voice.notes.forEach((n) => {
          const x0 = xForTime(n.start);
          const x1 = xForTime(n.end);
          const y = yForMidi(n.midi) - noteH / 2;
          const isActive =
            this.isPlaying && this.currentTime >= n.start && this.currentTime <= n.end && audible;

          ctx.save();
          ctx.fillStyle = `rgba(${pal.rgb}, ${isActive ? 0.36 : 0.18 * alpha})`;
          ctx.strokeStyle = `rgba(${pal.rgb}, ${isActive ? 0.95 : 0.58 * alpha})`;
          ctx.lineWidth = (isActive ? 1.6 : 1.0) * dpr;
          this.roundRect(ctx, x0, y, Math.max(4 * dpr, x1 - x0), noteH, 4 * dpr);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        });
      }

      // Expressive f0 pitch contour curves (real Choirprint f0 when available, else synth preview)
      if (this.showPitch) {
        ctx.save();
        ctx.strokeStyle = `rgba(${pal.rgb}, ${0.95 * alpha})`;
        ctx.lineWidth = 2.0 * dpr;
        ctx.lineCap = 'round';
        ctx.shadowColor = `rgba(${pal.rgb}, ${0.45 * alpha})`;
        ctx.shadowBlur = 8 * dpr;

        if (Array.isArray(voice.realPitch) && voice.realPitch.length > 0) {
          const hop = this.preset.hopSeconds || 0.02;
          let inPath = false;
          let prevM = 0;
          ctx.beginPath();
          for (let f = 0; f < voice.realPitch.length; f++) {
            const m = voice.realPitch[f];
            if (m <= 0) {
              inPath = false;
              continue;
            }
            const x = xForTime(f * hop);
            const y = yForMidi(m);
            if (!inPath || Math.abs(m - prevM) > 4.0) {
              ctx.moveTo(x, y);
              inPath = true;
            } else {
              ctx.lineTo(x, y);
            }
            prevM = m;
          }
          ctx.stroke();
        } else {
          voice.notes.forEach((n) => {
            const steps = Math.max(10, Math.round((n.end - n.start) * 32));
            ctx.beginPath();
            for (let s = 0; s <= steps; s++) {
              const frac = s / steps;
              const t = n.start + frac * (n.end - n.start);
              const scoop = frac < 0.08 ? -0.25 * (1 - frac / 0.08) : 0;
              const vib =
                Math.sin(t * (voice.vibRate || 5.2) * Math.PI * 2) *
                (voice.vibDepth || 0.12) *
                Math.min(1, frac * 3);
              const x = xForTime(t);
              const y = yForMidi(n.midi + scoop + vib);
              if (s === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          });
        }
        ctx.restore();
      }
    });

    // Playhead
    const px = xForTime(this.currentTime);
    ctx.save();
    const glow = ctx.createLinearGradient(px - 22 * dpr, 0, px + 2 * dpr, 0);
    glow.addColorStop(0, 'rgba(254, 234, 165, 0)');
    glow.addColorStop(1, 'rgba(254, 234, 165, 0.24)');
    ctx.fillStyle = glow;
    ctx.fillRect(px - 22 * dpr, 0, 22 * dpr, h);

    ctx.strokeStyle = '#feeaa5';
    ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    ctx.restore();
  }

  roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  startAnimationLoop() {
    const tick = () => {
      if (this.isPlaying && this.audioCtx) {
        this.currentTime =
          (this.audioCtx.currentTime - this.startTimeCtx) % this.preset.duration;
        this.updateTimeReadout();
        this.renderOverlayCanvas();

        // Update real-time per-voice meters
        this.voiceNodes.forEach((node, i) => {
          node.analyser.getByteTimeDomainData(node.data);
          let sum = 0;
          for (let j = 0; j < node.data.length; j++) {
            const v = (node.data[j] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / node.data.length);
          const pct = Math.min(100, Math.round(rms * 360));
          const meterEl = this.el.voiceList.querySelector(`[data-meter="${i}"]`);
          if (meterEl) meterEl.style.width = `${pct}%`;
        });
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
