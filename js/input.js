// Tastatur, Wischgesten auf dem Feld und Touch-Tasten. Liefert Richtungen U/D/L/R.
const Input = (() => {
  const KEYMAP = {
    ArrowUp: 'U', KeyW: 'U',
    ArrowDown: 'D', KeyS: 'D',
    ArrowLeft: 'L', KeyA: 'L',
    ArrowRight: 'R', KeyD: 'R',
    KeyP: 'pause', Escape: 'pause',
  };
  const SWIPE_PX = 18;

  let handlers = {};
  let enabled = false;

  function act(action) {
    if (action === 'pause') { handlers.pause && handlers.pause(); return; }
    if (enabled && handlers.turn) handlers.turn(action);
  }

  function isTyping(e) {
    const el = e.target;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  document.addEventListener('keydown', e => {
    if (isTyping(e) || document.querySelector('dialog[open]')) return;
    const action = KEYMAP[e.code];
    if (!action) return;
    e.preventDefault();
    if (e.repeat) return;
    act(action);
  });

  /** Touch-Tasten: Elemente mit data-action (U/D/L/R/pause). */
  function bindTouch(root) {
    root.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('pointerdown', e => { e.preventDefault(); act(btn.dataset.action); });
      btn.addEventListener('contextmenu', e => e.preventDefault());
    });
  }

  /** Wischen auf dem Spielfeld; mehrere Richtungen in einer Bewegung möglich. */
  function bindSwipe(el) {
    let start = null;
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      start = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', e => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
      act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
      start = { x: e.clientX, y: e.clientY };
    });
    const end = () => { start = null; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  return {
    setHandlers(h) { handlers = h; },
    enable(on) { enabled = on; },
    bindTouch,
    bindSwipe,
  };
})();
