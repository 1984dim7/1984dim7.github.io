// Optical Liquid Glass helpers (SVG bevel refraction + pointer-reactive Fresnel sheen)
// Inspired by LiquidGlass UI: optical refraction with automatic CSS fallback and zero idle CPU.

export function initGlassEffects() {
  initFaqAccordion();
  initLiquidRefractionFilter();
  initLiquidSpecular();
}

function initFaqAccordion() {
  const items = document.querySelectorAll('.faq-item');
  items.forEach((item) => {
    const btn = item.querySelector('.faq-trigger');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const willOpen = !item.classList.contains('is-open');
      items.forEach((other) => other.classList.remove('is-open'));
      if (willOpen) item.classList.add('is-open');
    });
  });
}

function initLiquidRefractionFilter() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) return;

  // Chromium supports SVG url(#id) inside backdrop-filter; other engines keep clean CSS backdrop blur.
  const isChromium = /Chrome|Chromium|Edg|Brave/.test(navigator.userAgent) && !/Firefox/.test(navigator.userAgent);
  if (!isChromium) return;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const borderWidth = 0.24; // Smooth optical bevel band near edges

  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2 - 1; // -1..1
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1; // -1..1

      // Distance from nearest edge (0 at edge, 1 at center)
      const dx = 1 - Math.abs(nx);
      const dy = 1 - Math.abs(ny);
      const edgeDist = Math.min(dx, dy);

      let dispX = 0;
      let dispY = 0;

      if (edgeDist < borderWidth) {
        // Smooth cubic bevel profile: stronger refraction near rim, flat in center
        const t = 1 - edgeDist / borderWidth;
        const curve = t * t * (3 - 2 * t);
        const len = Math.hypot(nx, ny) || 1;
        dispX = (nx / len) * curve;
        dispY = (ny / len) * curve;
      }

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(128 + dispX * 120);     // R = X displacement
      data[idx + 1] = Math.round(128 + dispY * 120); // G = Y displacement
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const mapUrl = canvas.toDataURL('image/png');

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;overflow:hidden;';

  svg.innerHTML = `
    <defs>
      <filter id="lg-refract" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feImage href="${mapUrl}" result="dispMap" preserveAspectRatio="none" />
        <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="16" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  `;
  document.body.appendChild(svg);
  document.documentElement.classList.add('has-lg-refract');
}

function initLiquidSpecular() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) return;

  const surfaces = document.querySelectorAll('.lg-surface');
  if (!surfaces.length) return;

  surfaces.forEach((el) => {
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;

    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      lastX = e.clientX - rect.left;
      lastY = e.clientY - rect.top;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        el.style.setProperty('--lg-x', `${lastX.toFixed(1)}px`);
        el.style.setProperty('--lg-y', `${lastY.toFixed(1)}px`);
        rafId = 0;
      });
    }, { passive: true });
  });
}

let toastTimer = null;
export function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 3400);
}
