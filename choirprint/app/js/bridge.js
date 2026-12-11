// Messages to and from the JUCE host (WebBrowserComponent native integration).

export function sendToHost(type, payload = {}) {
  if (window.__JUCE__ && window.__JUCE__.backend) {
    window.__JUCE__.backend.emitEvent('choirprintMsg', { type, payload });
  }
}

export function setupNativeDrag(el, buildMsg, onClick, onDragStart) {
  if (!el) return;
  let startX = 0;
  let startY = 0;
  let armed = false;
  let fired = false;

  const onMove = (ev) => {
    if (!armed || fired) return;
    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 5) {
      fired = true;
      armed = false;
      cleanup();
      if (typeof onDragStart === 'function') onDragStart();
      const msg = buildMsg();
      if (msg) sendToHost(msg.type, msg.payload);
    }
  };
  const onUp = () => {
    const wasArmed = armed;
    armed = false;
    cleanup();
    if (wasArmed && !fired && typeof onClick === 'function') {
      onClick();
    }
  };
  const cleanup = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  };

  el.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    startX = ev.clientX;
    startY = ev.clientY;
    armed = true;
    fired = false;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
}

export function onHostEvent(handler) {
  if (window.__JUCE__ && window.__JUCE__.backend) {
    window.__JUCE__.backend.addEventListener('choirprintHostEvent', handler);
  }
}
