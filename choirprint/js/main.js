import { applyStrings } from './i18n.js?v=20261217';
import { initGlassEffects, showToast } from './glass-fx.js?v=20261211';
import { HeroAnagram } from './hero-anagram.js?v=20261216';

const currentDict = applyStrings();

initGlassEffects();
new HeroAnagram();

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

const DEMO_VERSION = '20261212b';
let backingEnabled = true;

if (editorFrame && editorDemo) {
  fitEditor();
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitEditor).observe(editorFrame);
  else window.addEventListener('resize', fitEditor);

  const backingBtn = document.getElementById('backingToggleBtn');
  if (backingBtn) {
    backingBtn.addEventListener('click', () => {
      backingEnabled = !backingEnabled;
      backingBtn.textContent = backingEnabled ? 'Backing: ON' : 'Backing: OFF';
      backingBtn.classList.toggle('is-on', backingEnabled);
      backingBtn.setAttribute('aria-pressed', String(backingEnabled));
      editorDemo.contentWindow?.postMessage({ type: 'set-backing', enabled: backingEnabled }, '*');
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
      const url = id === 'not-dreaming'
        ? `./app/?preset=${id}&backing=${backingEnabled ? '1' : '0'}&v=${DEMO_VERSION}`
        : `./app/?preset=${id}&v=${DEMO_VERSION}`;
      editorDemo.src = url;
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
