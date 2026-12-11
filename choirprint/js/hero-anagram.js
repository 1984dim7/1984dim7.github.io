// Scroll-driven Playhead Scan (Pattern C) character-level anagram split
// for the English Hero headline — W 500, Flat finish, Steel palette.
// Exact 32-letter bijection:
//   Full Mix : "Isolate singers even in close harmony."
//   Voice 1  : "Hear inner voices."       (15 letters, Vermilion #E85D4A)
//   Voice 2  : "Solo any single stem."    (17 letters, Ice Steel #7EB6D9)

const ANAGRAM_DATA = {
  full: 'Isolate singers even in close harmony.',
  voices: [
    {
      id: 'v1',
      label: 'V1',
      hex: '#E85D4A',
      rgb: [232, 93, 74],
      text: 'Hear inner voices.',
    },
    {
      id: 'v2',
      label: 'V2',
      hex: '#7EB6D9',
      rgb: [126, 182, 217],
      text: 'Solo any single stem.',
    },
  ],
};

const WHITE_RGB = [241, 242, 242];
const isAlpha = (ch) => /[a-z]/i.test(ch);
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

function lerpRgb(a, b, t) {
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

// Build a deterministic 1-to-1 letter mapping from Full Mix -> Voices.
function buildLetterMapping(fullText, voices) {
  const targetBuckets = new Map();
  voices.forEach((voice, vIdx) => {
    for (let i = 0; i < voice.text.length; i++) {
      const ch = voice.text[i];
      if (!isAlpha(ch)) continue;
      const key = ch.toLowerCase();
      if (!targetBuckets.has(key)) targetBuckets.set(key, []);
      targetBuckets.get(key).push({ voiceIndex: vIdx, charIndex: i, targetChar: ch });
    }
  });

  const mapping = [];
  for (let i = 0; i < fullText.length; i++) {
    const ch = fullText[i];
    if (!isAlpha(ch)) continue;
    const key = ch.toLowerCase();
    const bucket = targetBuckets.get(key);
    if (!bucket || bucket.length === 0) {
      throw new Error(`Anagram mismatch for letter: ${ch}`);
    }
    const target = bucket.shift();
    mapping.push({
      fullIndex: i,
      fullChar: ch,
      voiceIndex: target.voiceIndex,
      targetCharIndex: target.charIndex,
      targetChar: target.targetChar,
    });
  }
  return mapping;
}

// Split a string into word-wrapped spans so browser line-wrapping stays natural.
function renderSlots(container, text, slotPrefix) {
  container.innerHTML = '';
  const slotMap = new Map();
  const tokens = text.split(/( )/);
  let cursor = 0;

  tokens.forEach((token) => {
    if (token === ' ') {
      const sp = document.createElement('span');
      sp.className = 'ag-space';
      sp.textContent = ' ';
      container.appendChild(sp);
      cursor += 1;
      return;
    }
    const wordSpan = document.createElement('span');
    wordSpan.className = 'ag-word';
    for (let i = 0; i < token.length; i++) {
      const idx = cursor + i;
      const ch = token[i];
      const chSpan = document.createElement('span');
      chSpan.className = isAlpha(ch) ? 'ag-slot is-alpha' : 'ag-slot is-punct';
      chSpan.dataset.slot = `${slotPrefix}-${idx}`;
      chSpan.textContent = ch;
      wordSpan.appendChild(chSpan);
      slotMap.set(idx, chSpan);
    }
    container.appendChild(wordSpan);
    cursor += token.length;
  });

  return slotMap;
}

export class HeroAnagram {
  constructor() {
    this.root = document.getElementById('heroAnagram');
    if (!this.root) return;

    this.track = document.getElementById('heroScrollTrack');
    this.header = document.querySelector('.site-header');
    this.stage = document.getElementById('heroAnagramStage');
    this.fullRef = document.getElementById('heroAnagramFullRef');
    this.splitRef = document.getElementById('heroAnagramSplitRef');
    this.scanline = document.getElementById('heroAnagramScanline');
    this.glyphLayer = document.getElementById('heroAnagramGlyphs');
    this.scrubFill = document.getElementById('heroAnagramScrubFill');
    this.btnFull = document.getElementById('agModeFullBtn');
    this.btnSplit = document.getElementById('agModeSplitBtn');

    this.progress = 0;
    this.stageWidth = 360;
    this.rafId = null;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.mapping = buildLetterMapping(ANAGRAM_DATA.full, ANAGRAM_DATA.voices);

    this.buildDom();
    this.bindEvents();

    const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    ready.then(() => {
      this.measure();
      this.render(this.reducedMotion ? 0 : this.getScrollProgress());
    });
  }

  buildDom() {
    this.fullSlots = renderSlots(this.fullRef, ANAGRAM_DATA.full, 'full');

    this.splitRef.innerHTML = '';
    this.voiceSlots = [];
    this.laneBars = [];
    this.laneTags = [];

    ANAGRAM_DATA.voices.forEach((voice, vIdx) => {
      const lane = document.createElement('div');
      lane.className = 'ag-lane';
      lane.style.setProperty('--ag-hex', voice.hex);

      const bar = document.createElement('span');
      bar.className = 'ag-lane-bar';
      this.laneBars.push(bar);

      const tag = document.createElement('span');
      tag.className = 'ag-lane-tag mono';
      tag.textContent = voice.label;
      this.laneTags.push(tag);

      const textWrap = document.createElement('span');
      textWrap.className = 'ag-lane-text';
      const slots = renderSlots(textWrap, voice.text, `v${vIdx}`);
      this.voiceSlots.push(slots);

      lane.append(bar, tag, textWrap);
      this.splitRef.appendChild(lane);
    });

    this.fullPunct = Array.from(this.fullRef.querySelectorAll('.is-punct'));
    this.splitPunct = Array.from(this.splitRef.querySelectorAll('.is-punct'));

    this.glyphLayer.innerHTML = '';
    this.glyphs = this.mapping.map((item) => {
      const el = document.createElement('span');
      el.className = `ag-glyph is-v${item.voiceIndex + 1}`;
      el.textContent = item.fullChar;
      this.glyphLayer.appendChild(el);
      return {
        el,
        ...item,
        voice: ANAGRAM_DATA.voices[item.voiceIndex],
        fromX: 0,
        fromY: 0,
        toX: 0,
        toY: 0,
        scaleRatio: 0.8,
        xNorm: 0,
      };
    });
  }

  bindEvents() {
    if (this.btnFull) {
      this.btnFull.addEventListener('click', () => this.jumpTo(0));
    }
    if (this.btnSplit) {
      this.btnSplit.addEventListener('click', () => this.jumpTo(1));
    }
    if (this.stage) {
      this.stage.addEventListener('click', () => {
        this.jumpTo(this.progress > 0.5 ? 0 : 1);
      });
    }

    const onScroll = () => {
      if (this.reducedMotion || this.rafId) return;
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.render(this.getScrollProgress());
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    let resizeTimer = null;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        this.measure();
        this.render(this.reducedMotion ? this.progress : this.getScrollProgress());
      }, 60);
    };
    window.addEventListener('resize', onResize);

    if (typeof ResizeObserver === 'function') {
      this.ro = new ResizeObserver(onResize);
      this.ro.observe(this.stage);
    }
  }

  getHeaderHeight() {
    return this.header ? this.header.offsetHeight : 49;
  }

  getScrollableDistance() {
    if (!this.track) return 1;
    const rect = this.track.getBoundingClientRect();
    const stickyH = window.innerHeight - this.getHeaderHeight();
    return Math.max(1, rect.height - stickyH);
  }

  getScrollProgress() {
    if (!this.track) return 0;
    const headerH = this.getHeaderHeight();
    const rect = this.track.getBoundingClientRect();
    const scrollable = this.getScrollableDistance();
    const scrolled = clamp(-rect.top + headerH, 0, scrollable);
    return scrolled / scrollable;
  }

  jumpTo(targetProgress) {
    if (this.reducedMotion || !this.track) {
      this.render(targetProgress);
      return;
    }
    const headerH = this.getHeaderHeight();
    const trackTop = this.track.getBoundingClientRect().top + window.scrollY;
    const scrollable = this.getScrollableDistance();
    const y = Math.max(0, trackTop - headerH + scrollable * targetProgress);
    window.scrollTo({ top: y, behavior: 'smooth' });
  }

  measure() {
    if (!this.stage) return;
    const fullH = this.fullRef.getBoundingClientRect().height;
    const splitH = this.splitRef.getBoundingClientRect().height;
    const lockedH = Math.ceil(Math.max(fullH, splitH));
    if (lockedH > 0) {
      this.stage.style.minHeight = `${lockedH}px`;
    }

    const base = this.stage.getBoundingClientRect();
    if (base.width === 0) return;
    this.stageWidth = Math.max(1, base.width);

    const fullFs = parseFloat(getComputedStyle(this.fullRef).fontSize) || 40;
    const laneEl = this.splitRef.querySelector('.ag-lane');
    const splitFs = (laneEl && parseFloat(getComputedStyle(laneEl).fontSize)) || 32;
    const scaleRatio = splitFs / fullFs;

    this.glyphs.forEach((g) => {
      const rf = this.fullSlots.get(g.fullIndex).getBoundingClientRect();
      const rt = this.voiceSlots[g.voiceIndex].get(g.targetCharIndex).getBoundingClientRect();
      g.fromX = rf.left - base.left;
      g.fromY = rf.top - base.top;
      g.toX = rt.left - base.left;
      g.toY = rt.top - base.top;
      g.scaleRatio = scaleRatio;
      g.xNorm = clamp((g.fromX + rf.width * 0.5) / this.stageWidth);
    });
  }

  render(p) {
    this.progress = clamp(p);
    const isSplit = this.progress >= 0.5;
    this.root.dataset.agState = isSplit ? 'split' : 'full';

    if (this.btnFull && this.btnSplit) {
      this.btnFull.classList.toggle('is-active', !isSplit);
      this.btnSplit.classList.toggle('is-active', isSplit);
    }

    if (this.scrubFill) {
      this.scrubFill.style.width = `${(this.progress * 100).toFixed(1)}%`;
    }

    // Punctuation & lane chrome
    const punctFadeOut = 1 - smoothstep(0.18, 0.36, this.progress);
    const punctFadeIn = smoothstep(0.76, 0.96, this.progress);
    this.fullPunct.forEach((el) => { el.style.opacity = punctFadeOut.toFixed(3); });
    this.splitPunct.forEach((el) => { el.style.opacity = punctFadeIn.toFixed(3); });

    const chromeT = easeOutCubic(smoothstep(0.72, 0.96, this.progress));
    this.laneBars.forEach((bar) => {
      bar.style.opacity = chromeT.toFixed(3);
      bar.style.transform = `scaleY(${(0.2 + 0.8 * chromeT).toFixed(3)})`;
    });
    this.laneTags.forEach((tag) => {
      tag.style.opacity = (0.92 * chromeT).toFixed(3);
      tag.style.transform = `translateX(${(-6 * (1 - chromeT)).toFixed(2)}px)`;
    });

    // Pattern C: Studio Playhead Scanline
    if (this.scanline) {
      if (this.reducedMotion) {
        this.scanline.style.opacity = '0';
      } else {
        const scanP = smoothstep(0.04, 0.72, this.progress);
        const scanAlpha = smoothstep(0.02, 0.1, this.progress) * (1 - smoothstep(0.7, 0.82, this.progress));
        this.scanline.style.opacity = scanAlpha.toFixed(3);
        this.scanline.style.transform = `translate3d(${(scanP * this.stageWidth).toFixed(2)}px, 0, 0)`;
      }
    }

    this.glyphs.forEach((g) => {
      let colorT;
      let moveT;
      let arcY = 0;
      let glowAlpha = 0;

      if (this.reducedMotion) {
        colorT = isSplit ? 1 : 0;
        moveT = isSplit ? 1 : 0;
      } else {
        const trigger = 0.05 + g.xNorm * 0.64;
        colorT = smoothstep(trigger - 0.04, trigger + 0.04, this.progress);
        moveT = easeOutCubic(smoothstep(trigger, trigger + 0.28, this.progress));
        const lift = Math.sin(moveT * Math.PI);
        arcY = (g.voiceIndex === 0 ? -10 : 10) * lift;
        glowAlpha = smoothstep(trigger - 0.03, trigger + 0.02, this.progress) * (1 - moveT) * 0.7;
      }

      const x = g.fromX + (g.toX - g.fromX) * moveT;
      const y = g.fromY + (g.toY - g.fromY) * moveT + arcY;
      const scale = 1 + (g.scaleRatio - 1) * moveT;

      g.el.textContent = moveT > 0.45 ? g.targetChar : g.fullChar;
      g.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      g.el.style.color = lerpRgb(WHITE_RGB, g.voice.rgb, colorT);
      g.el.style.textShadow = glowAlpha > 0.03
        ? `0 0 16px rgba(${g.voice.rgb.join(',')}, ${glowAlpha.toFixed(2)})`
        : 'none';
      g.el.style.zIndex = g.voiceIndex === 0 ? '4' : '2';
    });
  }
}
