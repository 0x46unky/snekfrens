// Zeichnen auf Canvas: Feld, Schlangen, Mäuse.
const Render = (() => {
  /** Canvas auf Gerätepixel einstellen; gibt den 2D-Kontext in CSS-Pixeln zurück. */
  function setup(canvas, w, h) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function background(ctx, cols, rows, s) {
    ctx.fillStyle = '#150d26';
    ctx.fillRect(0, 0, cols * s, rows * s);
    ctx.fillStyle = 'rgba(167,123,243,.05)';
    for (let y = 0; y < rows; y++) {
      for (let x = (y & 1); x < cols; x += 2) ctx.fillRect(x * s, y * s, s, s);
    }
  }

  /** Mauskopf von vorn: große runde Ohren, Gesicht, Augen, Nase, Schnurrhaare. */
  function mouse(ctx, m, s) {
    const cx = m.x * s + s / 2, cy = m.y * s + s / 2 + s * 0.08;
    const r = s * 0.3;
    // Ohren
    for (const side of [-1, 1]) {
      const ex = cx + side * s * 0.26, ey = cy - s * 0.24;
      ctx.fillStyle = '#d6cabc';
      ctx.beginPath();
      ctx.arc(ex, ey, s * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e9a3b8';
      ctx.beginPath();
      ctx.arc(ex, ey, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    // Gesicht
    ctx.fillStyle = '#d6cabc';
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    // Augen
    ctx.fillStyle = '#1c1230';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + side * s * 0.11, cy - s * 0.05, Math.max(0.8, s * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
    // Nase
    ctx.fillStyle = '#e8577e';
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.08, Math.max(0.8, s * 0.05), 0, Math.PI * 2);
    ctx.fill();
    // Schnurrhaare
    if (s >= 14) {
      ctx.strokeStyle = 'rgba(28,18,48,.55)';
      ctx.lineWidth = Math.max(0.5, s * 0.025);
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const side of [-1, 1]) {
        for (const dy of [-0.03, 0.04]) {
          ctx.moveTo(cx + side * s * 0.08, cy + s * 0.09);
          ctx.lineTo(cx + side * s * 0.4, cy + s * (0.09 + dy * 1.6));
        }
      }
      ctx.stroke();
    }
  }

  function snake(ctx, body, dir, s, color, alpha = 1) {
    if (!body.length) return;
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pts = body.map(([x, y]) => [x * s + s / 2, y * s + s / 2]);
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.01, pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const dx = body[i][0] - body[i - 1][0], dy = body[i][1] - body[i - 1][1];
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          // über den Rand: bis hinter die Kante zeichnen und auf der anderen Seite neu ansetzen
          const sx = -Math.sign(dx) * s, sy = -Math.sign(dy) * s;
          ctx.lineTo(pts[i - 1][0] + sx, pts[i - 1][1] + sy);
          ctx.moveTo(pts[i][0] - sx, pts[i][1] - sy);
        }
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
    };
    ctx.strokeStyle = color;
    ctx.lineWidth = s * 0.74;
    path();
    ctx.stroke();
    // heller Rückenstreifen
    ctx.strokeStyle = 'rgba(255,255,255,.2)';
    ctx.lineWidth = s * 0.22;
    path();
    ctx.stroke();

    // Kopf mit Augen in Blickrichtung
    const [hx, hy] = pts[0];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(hx, hy, s * 0.46, 0, Math.PI * 2);
    ctx.fill();
    const [dx, dy] = DIRS[dir] || [1, 0];
    const px = -dy, py = dx; // quer zur Blickrichtung
    for (const side of [-1, 1]) {
      const ex = hx + dx * s * 0.14 + px * side * s * 0.2;
      const ey = hy + dy * s * 0.14 + py * side * s * 0.2;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(ex, ey, s * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1c1230';
      ctx.beginPath();
      ctx.arc(ex + dx * s * 0.05, ey + dy * s * 0.05, s * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Das ganze Feld.
   * @param {object} opt { me: eigene ID zum Hervorheben, label: Text am eigenen Kopf, corpses: [{body, color, t}], now, corpseMs }
   */
  function field(canvas, game, s, opt = {}) {
    const w = game.w * s, h = game.h * s;
    const key = `${w}x${h}x${window.devicePixelRatio || 1}`;
    if (canvas._key !== key) {
      canvas._ctx = setup(canvas, w, h);
      canvas._key = key;
      // Hintergrund einmal vorzeichnen
      const bg = document.createElement('canvas');
      bg._ctx = setup(bg, w, h);
      background(bg._ctx, game.w, game.h, s);
      canvas._bg = bg;
    }
    const ctx = canvas._ctx;
    ctx.drawImage(canvas._bg, 0, 0, w, h);

    for (const m of game.mice) mouse(ctx, m, s);

    const now = opt.now || performance.now();
    for (const c of opt.corpses || []) {
      const age = (now - c.t) / (opt.corpseMs || 700);
      if (age < 1 && c.body.length) snake(ctx, c.body, 'R', s, SNAKE_COLORS[c.color], 0.55 * (1 - age));
    }

    // die eigene Schlange zuletzt, damit sie oben liegt
    const order = [...game.snakes].sort((a, b) => (a.id === opt.me) - (b.id === opt.me));
    for (const sn of order) {
      if (sn.alive) snake(ctx, sn.body, sn.dir, s, SNAKE_COLORS[sn.color]);
    }

    const mine = opt.me && game.snakes.find(sn => sn.id === opt.me && sn.alive);
    if (mine && opt.label) {
      const [x, y] = mine.body[0];
      const pulse = 0.5 + 0.5 * Math.sin(now / 150);
      ctx.strokeStyle = `rgba(255,255,255,${0.4 + 0.5 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x * s + s / 2, y * s + s / 2, s * (0.9 + 0.3 * pulse), 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = `700 ${Math.max(11, Math.round(s * 0.7))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#fff';
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 4;
      const ty = y * s - s * 0.5 < 14 ? y * s + s * 2.4 : y * s - s * 0.5;
      ctx.fillText(opt.label, Math.min(w - 20, Math.max(20, x * s + s / 2)), ty);
      ctx.shadowBlur = 0;
    }
  }

  return { field };
})();
