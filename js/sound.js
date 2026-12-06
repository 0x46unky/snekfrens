// Eigene, per WebAudio erzeugte Töne (keine Audiodateien). Stumm schalten wird gespeichert.
const Sound = (() => {
  const MUTE_KEY = 'snek.mute';
  let ctx = null;
  let muted = localStorage.getItem(MUTE_KEY) === '1';

  /** Audio erst nach einer Nutzeraktion starten (Browser-Vorgabe). */
  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /** Ein Ton: Frequenz (Hz), Dauer (s), Wellenform, Lautstärke, Startverzögerung, Zielfrequenz. */
  function tone(freq, dur, type = 'square', vol = 0.06, delay = 0, slideTo = null) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  const play = {
    turn: () => tone(260, 0.025, 'triangle', 0.025),
    eat() { tone(660, 0.06, 'square', 0.05, 0, 990); tone(1320, 0.08, 'triangle', 0.04, 0.05); },
    eatOther: () => tone(440, 0.05, 'triangle', 0.02, 0, 520),
    squeak() { tone(1800, 0.05, 'sine', 0.04, 0, 2400); tone(2000, 0.05, 'sine', 0.04, 0.08, 2600); },
    die: () => tone(320, 0.35, 'sawtooth', 0.05, 0, 60),
    otherDie: () => tone(220, 0.15, 'triangle', 0.04, 0, 90),
    count: (last = false) => tone(last ? 880 : 440, last ? 0.25 : 0.12, 'square', 0.05),
    over() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.22, 'triangle', 0.07, i * 0.16)); },
    win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', 0.05, i * 0.11)); },
  };

  return {
    play,
    unlock: ensure,
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
      if (!muted) ensure();
      return muted;
    },
  };
})();
