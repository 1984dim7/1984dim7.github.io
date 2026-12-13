import { applyStrings } from './i18n.js?v=20261217';
import { initGlassEffects, showToast } from './glass-fx.js?v=20261211';
import { HeroAnagram } from './hero-anagram.js?v=20261216';

const currentDict = applyStrings();

initGlassEffects();
new HeroAnagram();

// Cookieless funnel tracking via Umami Cloud (no-op when script is not loaded or blocked).
function trackEvent(name, data) {
  try {
    if (typeof window.umami?.track === 'function') {
      if (data) window.umami.track(name, data);
      else window.umami.track(name);
    }
  } catch (_) {}
}

// ---- Editor demo: the plugin's own editor (site/app) in an iframe ----------------------------
// The editor is laid out for a plugin window, so it is drawn at a fixed size and scaled to fit.
const EDITOR_W = 1120;
const EDITOR_H = 680;
const CREDITS = {
  'silent-night': {
    text: 'Silent Night (Franz Xaver Gruber / Joseph Mohr, 1818), sung by the US Army Chorus. Public domain (PDM 1.0).',
    link: 'https://commons.wikimedia.org/wiki/File:Silent_Night_(choral).ogg',
  },
  'not-dreaming': {
    text: '"I\'m Not Dreaming" by Josh Woodward, CC BY 3.0, via Free Music Archive. Changes: a 42-second excerpt, the instrumental subtracted to leave the vocals, then analyzed by Choirprint.',
    link: 'https://freemusicarchive.org/music/Josh_Woodward/Breadcrumbs/JoshWoodward-Breadcrumbs-11-ImNotDreaming/',
  },
};

const editorFrame = document.getElementById('editorFrame');
const editorDemo = document.getElementById('editorDemo');

function fitEditor() {
  if (!editorFrame || !editorDemo) return;
  const scale = Math.min(1, editorFrame.clientWidth / EDITOR_W);
  editorDemo.style.width = `${EDITOR_W}px`;
  editorDemo.style.height = `${EDITOR_H}px`;
  editorDemo.style.transform = `scale(${scale})`;
  editorFrame.style.height = `${Math.round(EDITOR_H * scale)}px`;
}

const DEMO_VERSION = '20261213a';
let backingEnabled = true;

if (editorFrame && editorDemo) {
  fitEditor();
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitEditor).observe(editorFrame);
  else window.addEventListener('resize', fitEditor);

  const backingBtn = document.getElementById('backingToggleBtn');
  const transport = document.querySelector('.demo-transport');
  const play = document.getElementById('demoPlay');
  const original = document.getElementById('demoOriginal');
  const mix = document.getElementById('demoMix');
  const solos = document.getElementById('demoSolos');
  const feedback = document.querySelector('.demo-feedback');
  const status = document.getElementById('demoStatus');
  const retry = document.getElementById('demoRetry');
  let demo;
  let preset = 'silent-night';
  let trackedDemoPlay = false;

  function showStatus(message = '', canRetry = false) {
    feedback.hidden = !message;
    status.textContent = message;
    retry.hidden = !canRetry;
  }

  function renderPlayback(state) {
    transport.hidden = !state.ready;
    if (state.sessionError) return showStatus('Could not load the demo.', true);
    if (state.audioError) showStatus('Could not play audio.', true);
    else showStatus(state.pending ? 'Loading audio…' : '');
    if (!state.ready) return;
    if (state.playing && !trackedDemoPlay) {
      trackedDemoPlay = true;
      trackEvent('demo_play', { preset });
    }
    play.textContent = state.pending ? 'Cancel' : state.playing ? 'Stop' : 'Play';
    original.setAttribute('aria-pressed', String(state.original));
    mix.setAttribute('aria-pressed', String(!state.original && !state.residual && !state.solos.includes(true)));
    if (solos.childElementCount !== state.solos.length) {
      solos.replaceChildren(...state.solos.map((_, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `Solo ${i + 1}`;
        button.onclick = () => demo.listen(button.getAttribute('aria-pressed') === 'true' ? 'mix' : i);
        return button;
      }));
    }
    state.solos.forEach((on, i) => {
      solos.children[i].setAttribute('aria-pressed', String(!state.original && on));
    });
  }

  function connectDemo(loaded = false) {
    const next = editorDemo.contentDocument?.defaultView?.choirprintDemo;
    if (!next) {
      if (loaded) showStatus('Could not load the demo.', true);
      return;
    }
    if (next.presetId !== preset) return;
    demo = next;
    next.subscribe(state => { if (demo === next) renderPlayback(state); });
    editorDemo.contentWindow.postMessage({ type: 'set-backing', enabled: backingEnabled }, location.origin);
  }

  function loadPreset(id) {
    preset = id;
    demo = null;
    transport.hidden = true;
    showStatus();
    const backing = id === 'not-dreaming' ? `&backing=${Number(backingEnabled)}` : '';
    editorDemo.src = `./app/?preset=${id}${backing}&v=${DEMO_VERSION}`;
  }

  play.onclick = () => demo.toggle();
  original.onclick = () => demo.listen('original');
  mix.onclick = () => demo.listen('mix');
  retry.onclick = () => transport.hidden ? loadPreset(preset) : demo.toggle();
  editorDemo.addEventListener('load', () => connectDemo(true));
  connectDemo();
  if (backingBtn) {
    backingBtn.addEventListener('click', () => {
      backingEnabled = !backingEnabled;
      backingBtn.textContent = backingEnabled ? 'Backing: ON' : 'Backing: OFF';
      backingBtn.classList.toggle('is-on', backingEnabled);
      backingBtn.setAttribute('aria-pressed', String(backingEnabled));
      editorDemo.contentWindow?.postMessage({ type: 'set-backing', enabled: backingEnabled }, location.origin);
    });
  }

  document.querySelectorAll('.preset-tab[data-preset]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const id = tab.dataset.preset;
      if (!CREDITS[id] || tab.classList.contains('is-active')) return;
      document.querySelectorAll('.preset-tab[data-preset]').forEach((t) => {
        const on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', String(on));
      });
      loadPreset(id);
      if (backingBtn) {
        backingBtn.hidden = id !== 'not-dreaming';
      }
      const credit = document.getElementById('demoCreditText');
      const link = document.getElementById('demoCreditLink');
      if (credit) credit.textContent = CREDITS[id].text;
      if (link) link.href = CREDITS[id].link;
    });
  });
}

// ---- Share ---------------------------------------------------------------------------------
function getShareUrl() {
  const canonical = document.querySelector('link[rel="canonical"]');
  const { protocol, hostname, origin, pathname } = window.location;
  if (protocol.startsWith('http') && hostname !== 'localhost' && hostname !== '127.0.0.1') {
    return `${origin}${pathname}`;
  }
  return (canonical && canonical.href) || window.location.href;
}

const shareXBtn = document.getElementById('shareXBtn');
if (shareXBtn) {
  shareXBtn.href = `https://x.com/intent/tweet?text=${encodeURIComponent(currentDict.share_text)}&url=${encodeURIComponent(getShareUrl())}`;
}

const shareCopyBtn = document.getElementById('shareCopyBtn');
if (shareCopyBtn) {
  shareCopyBtn.addEventListener('click', async () => {
    const url = getShareUrl();
    try {
      await navigator.clipboard.writeText(url);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(currentDict.toast_copied);
  });
}

const shareNativeBtn = document.getElementById('shareNativeBtn');
if (shareNativeBtn && typeof navigator.share === 'function') {
  shareNativeBtn.hidden = false;
  shareNativeBtn.addEventListener('click', async () => {
    try {
      await navigator.share({ title: 'Choirprint', text: currentDict.share_text, url: getShareUrl() });
    } catch (_) {}
  });
}

// Checkout and downloads stay closed until the license Worker is live (see license-worker/).
document.querySelectorAll('a[data-placeholder="true"]').forEach((link) => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    showToast(currentDict.toast_purchase);
  });
});

// ---- Funnel analytics (Umami Cloud, cookieless) --------------------------------------------
function initFunnelTracking() {
  const seenSections = new Set();
  const sections = [
    ['demo', 'section_demo'],
    ['specs', 'section_specs'],
    ['pricing', 'section_pricing'],
    ['faq', 'section_faq'],
  ];

  if (typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const eventName = entry.target.dataset.trackSection;
        if (!eventName || seenSections.has(eventName)) continue;
        seenSections.add(eventName);
        trackEvent(eventName);
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.25 });

    for (const [id, eventName] of sections) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.dataset.trackSection = eventName;
      observer.observe(el);
    }
  }

  document.querySelectorAll('.btn-trial').forEach((link) => {
    link.addEventListener('click', () => {
      const href = link.getAttribute('href') || '';
      const os = href.includes('/windows') ? 'windows' : href.includes('/macos') ? 'macos' : 'other';
      trackEvent('trial_download', { os });
    });
  });

  const purchaseBtn = document.getElementById('purchaseBtn');
  if (purchaseBtn) {
    purchaseBtn.addEventListener('click', () => {
      trackEvent('buy_click');
    });
  }

  document.querySelectorAll('.preset-tab[data-preset]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const presetId = tab.dataset.preset;
      if (presetId) trackEvent('demo_preset', { preset: presetId });
    });
  });

  if (shareXBtn) shareXBtn.addEventListener('click', () => trackEvent('share_click', { channel: 'x' }));
  if (shareCopyBtn) shareCopyBtn.addEventListener('click', () => trackEvent('share_click', { channel: 'copy' }));
  if (shareNativeBtn) shareNativeBtn.addEventListener('click', () => trackEvent('share_click', { channel: 'native' }));
}

initFunnelTracking();
