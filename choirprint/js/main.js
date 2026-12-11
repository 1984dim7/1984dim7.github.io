import { applyStrings } from './i18n.js?v=20261215';
import { initGlassEffects, showToast } from './glass-fx.js?v=20261211';
import { ChoirprintDemo } from './demo-engine.js?v=20261210';
import { HeroAnagram } from './hero-anagram.js?v=20261215';

const currentDict = applyStrings();

initGlassEffects();
new HeroAnagram();
const demo = new ChoirprintDemo(() => currentDict);

const heroPlayBtn = document.getElementById('heroPlayBtn');
if (heroPlayBtn) {
  heroPlayBtn.addEventListener('click', () => {
    const demoEl = document.getElementById('demo');
    if (demoEl) {
      demoEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    demo.startFromHero();
  });
}

function getShareUrl() {
  const canonical = document.querySelector('link[rel="canonical"]');
  const { protocol, hostname, origin, pathname } = window.location;
  if (protocol.startsWith('http') && hostname !== 'localhost' && hostname !== '127.0.0.1') {
    return `${origin}${pathname}`;
  }
  return (canonical && canonical.href) || window.location.href;
}

function syncShareLinks() {
  const shareXBtn = document.getElementById('shareXBtn');
  if (!shareXBtn) return;
  const text = currentDict.share_text || document.title;
  const url = getShareUrl();
  shareXBtn.href = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}

syncShareLinks();

const shareCopyBtn = document.getElementById('shareCopyBtn');
if (shareCopyBtn) {
  shareCopyBtn.addEventListener('click', async () => {
    const url = getShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      showToast(currentDict.toast_copied);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(currentDict.toast_copied);
    }
  });
}

const shareNativeBtn = document.getElementById('shareNativeBtn');
if (shareNativeBtn && typeof navigator.share === 'function') {
  shareNativeBtn.hidden = false;
  shareNativeBtn.addEventListener('click', async () => {
    try {
      await navigator.share({
        title: 'Altview Audio Choirprint',
        text: currentDict.share_text || document.title,
        url: getShareUrl(),
      });
    } catch (_) {}
  });
}

const purchaseBtn = document.getElementById('purchaseBtn');
if (purchaseBtn) {
  purchaseBtn.addEventListener('click', (e) => {
    if (purchaseBtn.dataset.placeholder === 'true') {
      e.preventDefault();
      showToast(currentDict.toast_purchase);
    }
  });
}
