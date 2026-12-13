// Update check page. The plugin opens update.html?v=<version>&os=<macos|windows> in the browser.
// Bump LATEST_VERSION with every release, together with LATEST_* in license-worker/wrangler.jsonc.
(() => {
  const LATEST_VERSION = '1.0.2';

  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(window.location.search);
  const current = (params.get('v') || '').trim();
  const os = params.get('os');

  const parse = (v) => (/^\d+(\.\d+){0,3}$/.test(v) ? v.split('.').map(Number) : null);
  const compare = (a, b) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (a[i] || 0) - (b[i] || 0);
      if (d !== 0) return d;
    }
    return 0;
  };

  $('latestVersion').textContent = LATEST_VERSION;

  // Put the user's platform first and hide the other one.
  if (os === 'macos') $('dlWindows').hidden = true;
  if (os === 'windows') $('dlMacos').hidden = true;

  const cur = parse(current);
  if (!cur) return;
  const diff = compare(cur, parse(LATEST_VERSION));
  if (diff < 0) {
    $('updateHeadline').textContent = `Version ${LATEST_VERSION} is available`;
    $('updateStatus').textContent = `You have version ${current}. Download the installer below and run it over the current version.`;
  } else {
    $('updateHeadline').textContent = 'Choirprint is up to date';
    $('updateStatus').textContent = `You have version ${current}, the latest release. There is nothing to install.`;
    $('dlMacos').hidden = true;
    $('dlWindows').hidden = true;
  }
})();
