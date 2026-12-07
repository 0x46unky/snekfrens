// Oberfläche: verbindet Spiel, Zeichnen, Eingabe, Bestenliste und Mehrspieler.
(() => {
  const APP_VERSION = 4; // bei jeder Veröffentlichung erhöhen (auch ?v= in index.html)
  const LANG_KEY = 'snek.lang';
  const GUEST_NAME_KEY = 'snek.guestName';
  const LOCAL_KEY = 'snek.local';       // + .<spieler|guest>: { best, games, vsWins }
  const CORPSE_MS = 700;                // tote Schlangen verblassen

  const $ = id => document.getElementById(id);
  const boardCanvas = $('board');

  const storedLang = localStorage.getItem(LANG_KEY);
  let lang = storedLang ? (storedLang === 'de' ? 'de' : 'en')
    : ((navigator.language || '').toLowerCase().startsWith('de') ? 'de' : 'en');
  let player = Online.getPlayer();     // { id, name } oder null (Gast)

  // mode: menu | solo | paused | over | lobby | countdown | vs | vsDead | watch | result
  let mode = 'menu';
  let game = null;
  let myId = 'me';
  let hosting = false;      // dieser Browser rechnet die Mehrspieler-Runde
  let cell = 24;
  let countdown = 0;
  let lastCount = 0;
  let corpses = [];
  let toastTimer = null;
  let boardTab = 'solo';

  const t = (key, vars = {}) => String(I18N[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '');
  const fmt = n => Number(n || 0).toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB');
  const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

  // ---------- Takt ----------
  // Ein Worker gibt den Takt vor: Timer im Worker werden in Hintergrund-Tabs kaum gebremst,
  // damit läuft die Runde weiter, auch wenn der Gastgeber den Tab wechselt.
  const Clock = (() => {
    let fn = null;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(250, now - last);
      last = now;
      if (fn) fn(dt);
    };
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 8);'], { type: 'text/javascript' }));
      new Worker(url).onmessage = tick;
    } catch (_) {
      setInterval(tick, 8);
    }
    return { set(f) { fn = f; } };
  })();

  // ---------- Lokale Statistik ----------
  const localKey = () => `${LOCAL_KEY}.${player ? player.id : 'guest'}`;
  function getLocal() {
    try { return { best: 0, games: 0, vsWins: null, ...JSON.parse(localStorage.getItem(localKey())) }; }
    catch (_) { return { best: 0, games: 0, vsWins: null }; }
  }
  const saveLocal = s => localStorage.setItem(localKey(), JSON.stringify(s));

  function renderStats() {
    const s = getLocal();
    $('stat-best').textContent = fmt(s.best);
    $('stat-games').textContent = fmt(s.games);
    $('stat-vs').textContent = player && s.vsWins !== null ? fmt(s.vsWins) : '–';
  }

  async function syncStats() {
    if (!player) return;
    const id = player.id;
    try {
      await Online.flush();
      const row = await Online.myBest(id);
      if (!row || !player || player.id !== id) return;
      const s = getLocal();
      saveLocal({ best: Math.max(s.best, Number(row.best)), games: Math.max(s.games, Number(row.games)), vsWins: Number(row.vs_wins) });
      renderStats();
    } catch (err) {
      console.warn('Snekfrens: stats sync failed', err);
    }
  }

  // ---------- Texte ----------
  function applyTexts() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    $('player-name').textContent = player ? player.name : t('guest');
    document.querySelectorAll('.lang-switch button').forEach(b => b.classList.toggle('active', b.dataset.lang === lang));
    $('guest-name-field').classList.toggle('hidden', !!player);
    if (Versus.room) renderLobby();
  }

  function toast(text, bad = false) {
    const el = $('toast');
    el.textContent = text;
    el.classList.toggle('bad', bad);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
  }

  function banner(text, big = false) {
    const el = $('ov-banner');
    el.textContent = text || '';
    el.classList.toggle('big', big);
    el.classList.toggle('hidden', !text);
  }

  const OVERLAYS = ['ov-menu', 'ov-pause', 'ov-over', 'ov-lobby', 'ov-result'];
  function showOverlay(id) {
    for (const o of OVERLAYS) $(o).classList.toggle('hidden', o !== id);
    if (!id && document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  // ---------- Größen ----------
  /** Vorschau-Feld, wenn gerade kein Spiel läuft (im Raum: Größe für die aktuelle Spielerzahl). */
  const previews = new Map();
  function previewGame() {
    const n = Versus.room ? Math.max(2, Math.min(MAX_SNAKES, Versus.members().length)) : 1;
    if (!previews.has(n)) {
      const g = new Game({ players: Array.from({ length: n }, (_, i) => ({ id: 'preview' + i })), seed: 7 + n });
      g.status = 'idle';
      previews.set(n, g);
    }
    return previews.get(n);
  }

  function layout() {
    document.body.classList.toggle('mp', !!Versus.room);
    const g = game || previewGame();
    const narrow = window.innerWidth <= 700;
    const touch = $('touch');
    const touchH = getComputedStyle(touch).display === 'none' ? 0 : touch.offsetHeight + 12;
    const sidesH = narrow ? $('side-left').offsetHeight + (Versus.room ? $('side-right').offsetHeight : 0) + 16 : 0;
    const availH = window.innerHeight - document.querySelector('.topbar').offsetHeight - touchH - sidesH - 50;
    const sidesW = narrow ? 0 : $('side-left').offsetWidth + (Versus.room ? $('side-right').offsetWidth : 0) + 40;
    const availW = window.innerWidth - sidesW - 24;
    cell = Math.max(6, Math.min(32, Math.floor(availH / g.h), Math.floor(availW / g.w)));
    draw();
  }

  // ---------- Zeichnen ----------
  function draw() {
    const g = game || previewGame();
    const now = performance.now();
    corpses = corpses.filter(c => now - c.t < CORPSE_MS);
    const showLabel = !!game && !game.solo && (mode === 'countdown' || (mode === 'vs' && game.tick < 6));
    Render.field(boardCanvas, g, cell, {
      me: game ? myId : null, label: showLabel ? t('youLabel') : '', corpses, now, corpseMs: CORPSE_MS,
    });
    const mine = game && game.snake(myId);
    $('val-score').textContent = fmt(game ? game.score : 0);
    $('val-mice').textContent = mine ? mine.eaten : 0;
    $('val-length').textContent = mine ? mine.body.length : 0;
    $('val-level').textContent = game ? game.level : 1;
  }

  /** Spielerliste rechts (Mehrspieler). */
  function renderPlayers() {
    const list = $('players');
    const show = !!Versus.room && !!game && !game.solo;
    list.classList.toggle('hidden', !show);
    if (!show) return;
    const snakes = [...game.snakes].sort((a, b) =>
      (game.places ? (game.places[a.id] - game.places[b.id]) : 0)
      || (Number(b.alive) - Number(a.alive)) || (b.body.length - a.body.length));
    list.innerHTML = '';
    for (const s of snakes) {
      const li = document.createElement('li');
      li.classList.toggle('me', s.id === myId);
      li.classList.toggle('dead', !s.alive);
      li.style.setProperty('--c', SNAKE_COLORS[s.color]);
      const dot = document.createElement('span');
      dot.className = 'dot';
      const name = document.createElement('span');
      name.className = 'pname';
      name.textContent = s.name;
      const info = document.createElement('span');
      info.className = 'pinfo';
      info.textContent = `🐭 ${s.eaten} · ${s.alive ? s.body.length : '✝'}`;
      li.append(dot, name, info);
      list.appendChild(li);
    }
  }

  // ---------- Solo ----------
  function startSolo() {
    corpses = [];
    myId = 'me';
    hosting = false;
    game = new Game({ players: [{ id: 'me', name: player ? player.name : '' }], seed: randomSeed(), onEvent });
    mode = 'solo';
    showOverlay(null);
    banner('');
    Input.enable(true);
    layout();
  }

  function togglePause() {
    if (mode === 'solo') {
      mode = 'paused';
      Input.enable(false);
      showOverlay('ov-pause');
    } else if (mode === 'paused') {
      mode = 'solo';
      showOverlay(null);
      Input.enable(true);
    }
  }

  function soloOver() {
    mode = 'over';
    Input.enable(false);
    Sound.play.over();
    const eaten = game.snakes[0].eaten;
    const s = getLocal();
    const isBest = game.score > s.best;
    s.games++;
    s.best = Math.max(s.best, game.score);
    saveLocal(s);
    renderStats();
    $('final-score').textContent = fmt(game.score);
    $('final-best').classList.toggle('hidden', !isBest || game.score === 0);
    $('final-info').textContent = `${t('mice')}: ${eaten} · ${t('length')}: ${game.snakes[0].body.length} · ${t('level')}: ${game.level}`;
    showOverlay('ov-over');
    if (player) {
      const id = player.id;
      Online.submitScore(id, { score: game.score, mice: eaten, level: game.level, time: game.time }).then(ok => {
        $('final-info').textContent += ' · ' + t(ok ? 'scoreSaved' : 'scoreQueued');
        if (ok) syncStats();
      });
    }
  }

  // ---------- Spielereignisse (vom eigenen Rechnen und vom Stand des Gastgebers) ----------
  function onEvent(e) {
    switch (e.type) {
      case 'eat':
        if (e.id === myId) Sound.play.eat(); else Sound.play.eatOther();
        if (!game.solo) renderPlayers();
        break;
      case 'die':
        corpses.push({ body: e.body, color: e.color, t: performance.now() });
        if (e.id === myId) {
          Sound.play.die();
          if (mode === 'vs' || mode === 'countdown') {
            mode = 'vsDead';
            Input.enable(false);
            banner(`${t('ko')}\n${t('watching')}`);
          }
        } else {
          Sound.play.otherDie();
        }
        renderPlayers();
        break;
      case 'mice':
        if (!game.solo) { toast(t('moreMice', { n: e.count })); Sound.play.squeak(); }
        break;
      case 'step':
        if (hosting) Versus.sendTick(game.encode());
        break;
      case 'over':
        setTimeout(() => (game && game.solo ? soloOver() : matchOver()), 0);
        break;
    }
  }

  // ---------- Mehrspieler ----------
  function vsName() {
    if (player) return player.name;
    const name = $('input-guest-name').value.trim();
    if (name.length < 2 || name.length > 20) return null;
    localStorage.setItem(GUEST_NAME_KEY, name);
    return name;
  }

  async function enterRoom(code) {
    $('menu-error').textContent = '';
    const name = vsName();
    if (!name) { $('menu-error').textContent = t('errName'); $('input-guest-name').focus(); return; }
    mode = 'lobby';
    game = null;
    showOverlay('ov-lobby');
    $('lobby-code').textContent = code ? Versus.normalizeCode(code) : '····';
    $('lobby-players').innerHTML = '';
    $('lobby-field').textContent = '';
    $('lobby-info').textContent = t('connecting');
    $('btn-start').classList.add('hidden');
    try {
      const room = await Versus.join(code, name);
      const url = new URL(location.href);
      url.searchParams.set('raum', room);
      history.replaceState(null, '', url);
      renderLobby();
      layout();
    } catch (err) {
      console.warn('Snekfrens: join failed', err);
      await Versus.leave();
      toMenu();
      $('menu-error').textContent = t('connError');
    }
  }

  async function leaveRoom() {
    await Versus.leave();
    const url = new URL(location.href);
    url.searchParams.delete('raum');
    history.replaceState(null, '', url);
    toMenu();
  }

  function toMenu() {
    mode = 'menu';
    game = null;
    hosting = false;
    Input.enable(false);
    banner('');
    showOverlay('ov-menu');
    renderPlayers();
    layout();
  }

  function toLobby() {
    mode = 'lobby';
    game = null;
    hosting = false;
    Input.enable(false);
    banner('');
    showOverlay('ov-lobby');
    renderPlayers();
    renderLobby();
    layout();
  }

  function renderLobby() {
    if (!Versus.room) return;
    $('lobby-code').textContent = Versus.room;
    const members = Versus.members();
    const list = $('lobby-players');
    list.innerHTML = '';
    members.forEach((m, i) => {
      const li = document.createElement('li');
      if (m.id === Versus.me.id) li.className = 'me';
      const name = document.createElement('span');
      name.textContent = m.name;
      const tags = [];
      if (i === 0) tags.push(t('host'));
      if (m.id === Versus.me.id) tags.push(t('you'));
      if (i >= Versus.MAX_PLAYERS) tags.push(t('spectator'));
      else if (m.matchId) tags.push(t('inGame'));
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = tags.join(' · ');
      li.append(name, tag);
      list.appendChild(li);
    });
    const n = Math.min(Versus.MAX_PLAYERS, members.length);
    const [w, h] = fieldSize(Math.max(2, n));
    $('lobby-field').textContent = t('fieldInfo', { n: Math.max(2, n), w, h })
      + (members.length > Versus.MAX_PLAYERS ? ' · ' + t('tooMany') : '');
    const host = Versus.isHost();
    const busy = Versus.busy;
    const enough = members.length >= 2;
    $('btn-start').classList.toggle('hidden', !host);
    $('btn-start').disabled = !enough || busy;
    $('lobby-info').textContent = busy ? t('roundRunning') : !enough ? t('needTwo') : host ? '' : t('waitHost');
  }

  function matchOver() {
    const match = Versus.match;
    if (!match || !game || mode === 'result') return;
    Versus.endMatch();
    Input.enable(false);
    banner('');
    renderPlayers();
    const places = game.places || {};
    const standings = game.snakes.map(s => ({
      id: s.id, name: s.name, color: s.color, eaten: s.eaten,
      place: places[s.id] || game.snakes.length, isMe: s.id === myId,
    })).sort((a, b) => a.place - b.place);
    mode = 'result';
    const mine = standings.find(s => s.isMe);
    $('result-title').textContent = mine && mine.place === 1 ? t('winner') : t('results');
    if (mine && mine.place === 1) Sound.play.win(); else Sound.play.over();
    const list = $('result-list');
    list.innerHTML = '';
    for (const s of standings) {
      const li = document.createElement('li');
      li.style.setProperty('--c', SNAKE_COLORS[s.color]);
      const dot = document.createElement('span');
      dot.className = 'dot';
      li.append(dot, document.createTextNode(`${s.name} · 🐭 ${s.eaten}`));
      if (s.isMe) li.className = 'me';
      list.appendChild(li);
    }
    $('btn-rematch').classList.toggle('hidden', !Versus.isHost());
    $('btn-rematch').disabled = false;
    showOverlay('ov-result');
    if (player && mine && !match.spectator) {
      Online.recordMatch(player.id, match.id, mine.place, game.snakes.length).then(ok => { if (ok) syncStats(); });
    }
  }

  Versus.on('change', () => {
    renderLobby();
    if (!game) layout(); // Vorschau-Feld wächst mit der Spielerzahl
  });
  Versus.on('status', s => {
    if (s === 'reconnecting') toast(t('reconnecting'), true);
    if (s === 'error') toast(t('connError'), true);
  });

  Versus.on('start', match => {
    corpses = [];
    myId = Versus.me.id;
    hosting = match.host === myId;
    game = new Game({ players: match.players, seed: match.seed, onEvent });
    mode = match.spectator ? 'watch' : 'countdown';
    countdown = Versus.COUNTDOWN_MS;
    lastCount = 0;
    showOverlay(null);
    banner('');
    Input.enable(!match.spectator); // Richtung schon während des Countdowns wählbar
    renderLobby();
    renderPlayers();
    layout();
  });

  Versus.on('tick', state => {
    if (!game || hosting || game.status !== 'playing') return;
    if ((state.t | 0) <= game.tick) return; // doppelt oder veraltet
    game.applyState(state);
    renderPlayers();
  });

  Versus.on('turn', ({ id, d }) => {
    if (hosting && game) game.turn(id, d);
  });

  Versus.on('gone', id => {
    if (hosting && game) game.kill(id);
  });

  Versus.on('abort', () => {
    if (['countdown', 'vs', 'vsDead', 'watch'].includes(mode)) {
      toast(t('hostLeft'), true);
      toLobby();
    }
  });

  // ---------- Spielschleife ----------
  Clock.set(dt => {
    if (countdown > 0) {
      countdown -= dt;
      const n = Math.ceil(countdown / 1000);
      if (countdown <= 0) {
        countdown = 0;
        banner(mode === 'watch' ? t('spectating') : '');
        if (mode !== 'watch') Sound.play.count(true);
        if (mode === 'countdown') mode = 'vs';
      } else if (n !== lastCount) {
        lastCount = n;
        if (mode !== 'watch') Sound.play.count();
        banner(String(n), true);
      }
    }
    if (game && game.status === 'playing'
        && (mode === 'solo' || (hosting && countdown <= 0 && (mode === 'vs' || mode === 'vsDead')))) {
      game.update(dt);
    }
  });

  function frame() {
    draw();
    requestAnimationFrame(frame);
  }

  Input.setHandlers({
    turn: d => {
      if (!game || game.status !== 'playing') return;
      if (mode === 'solo' || hosting) {
        if (game.turn(myId, d)) Sound.play.turn();
      } else if (mode === 'vs' || mode === 'countdown') {
        Versus.sendTurn(d);
        Sound.play.turn();
      }
    },
    pause: () => togglePause(),
  });
  Input.bindTouch($('touch'));
  Input.bindSwipe(boardCanvas);

  // ---------- Bedienelemente ----------
  $('btn-solo').addEventListener('click', startSolo);
  $('btn-again').addEventListener('click', startSolo);
  $('btn-menu').addEventListener('click', toMenu);
  $('btn-resume').addEventListener('click', togglePause);
  $('btn-quit').addEventListener('click', toMenu);
  $('btn-create-room').addEventListener('click', () => enterRoom(null));
  $('form-join').addEventListener('submit', e => {
    e.preventDefault();
    const code = Versus.normalizeCode($('input-room').value);
    if (code.length >= 4) enterRoom(code);
  });
  $('btn-start').addEventListener('click', () => Versus.start());
  $('btn-leave').addEventListener('click', leaveRoom);
  // Revanche: Gastgeber startet direkt aus dem Ergebnis eine neue Runde
  $('btn-rematch').addEventListener('click', () => {
    // Die anderen melden ihr Rundenende spätestens mit dem nächsten Lebenszeichen (max. 2 s)
    $('btn-rematch').disabled = true;
    const tryStart = (n = 0) => {
      if (mode !== 'result') return;
      if (Versus.busy && n < 6) { setTimeout(() => tryStart(n + 1), 500); return; }
      if (!Versus.start()) $('btn-rematch').disabled = false;
    };
    tryStart();
  });
  $('btn-back-lobby').addEventListener('click', toLobby);
  $('btn-mute').addEventListener('click', () => {
    Sound.toggle();
    $('btn-mute').textContent = Sound.muted ? '🔇' : '🔊';
  });
  $('btn-mute').textContent = Sound.muted ? '🔇' : '🔊';
  document.addEventListener('pointerdown', () => Sound.unlock(), { once: true });
  document.addEventListener('keydown', () => Sound.unlock(), { once: true });

  $('btn-copy-link').addEventListener('click', async () => {
    const url = new URL(location.href);
    url.searchParams.set('raum', Versus.room);
    try { await navigator.clipboard.writeText(url.toString()); $('btn-copy-link').textContent = t('copied'); }
    catch (_) { prompt('Link', url.toString()); }
    setTimeout(() => { $('btn-copy-link').textContent = t('copyLink'); }, 1500);
  });

  document.querySelectorAll('.lang-switch button').forEach(b => b.addEventListener('click', () => {
    lang = b.dataset.lang;
    localStorage.setItem(LANG_KEY, lang);
    applyTexts();
    renderStats();
  }));

  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'solo') togglePause(); });
  window.addEventListener('resize', layout);
  window.addEventListener('beforeunload', () => { if (Versus.room) Versus.leave(); });
  window.addEventListener('online', () => Online.flush());

  // ---------- Spieler ----------
  const dlgPlayer = $('dlg-player');
  function openPlayerDialog() {
    $('player-error').textContent = '';
    $('player-current').classList.toggle('hidden', !player);
    if (player) {
      $('player-current-name').textContent = player.name;
      $('player-code').value = player.id;
    }
    $('input-name').value = '';
    $('input-code').value = '';
    dlgPlayer.showModal();
  }

  function setPlayer(p) {
    player = p;
    applyTexts();
    renderStats();
    syncStats();
  }

  function errorText(err) {
    if (/name_taken|duplicate/i.test(err.message)) return t('errTaken');
    if (/players_name_check|check constraint/i.test(err.message)) return t('errName');
    if (/unknown_code|invalid input syntax/i.test(err.message)) return t('errCode');
    return t('errNetwork');
  }

  $('btn-player').addEventListener('click', openPlayerDialog);
  $('form-register').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('input-name').value.trim();
    if (name.length < 2 || name.length > 20) { $('player-error').textContent = t('errName'); return; }
    try {
      const p = await Online.register(name);
      dlgPlayer.close();
      setPlayer(p);
      toast(t('welcome') + p.name);
    } catch (err) {
      $('player-error').textContent = errorText(err);
    }
  });
  $('form-login').addEventListener('submit', async e => {
    e.preventDefault();
    const code = $('input-code').value.trim();
    if (!code) return;
    try {
      const p = await Online.login(code);
      dlgPlayer.close();
      setPlayer(p);
      toast(t('welcome') + p.name);
    } catch (err) {
      $('player-error').textContent = errorText(err);
    }
  });
  $('btn-logout').addEventListener('click', () => {
    Online.clearPlayer();
    dlgPlayer.close();
    setPlayer(null);
  });
  $('btn-copy-code').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(player.id); $('btn-copy-code').textContent = t('copied'); }
    catch (_) { $('player-code').select(); }
    setTimeout(() => { $('btn-copy-code').textContent = t('copy'); }, 1500);
  });

  // ---------- Bestenliste ----------
  const dlgBoard = $('dlg-board');
  async function loadBoard() {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === boardTab));
    const head = $('board-head');
    const body = $('board-body');
    const status = $('board-status');
    const cols = boardTab === 'solo'
      ? ['#', t('name'), t('score'), t('mice'), t('level'), t('games')]
      : ['#', t('name'), t('wins'), t('played'), t('winPct'), t('avgPlace')];
    head.innerHTML = '<tr>' + cols.map(() => '<th></th>').join('') + '</tr>';
    [...head.querySelectorAll('th')].forEach((th, i) => { th.textContent = cols[i]; });
    body.innerHTML = '';
    status.textContent = t('boardLoading');
    const tab = boardTab;
    try {
      const rows = tab === 'solo' ? await Online.leaderboard() : await Online.vsLeaderboard();
      if (tab !== boardTab) return;
      status.textContent = rows.length ? (player ? '' : t('boardGuest')) : t('boardEmpty');
      rows.forEach((r, i) => {
        const tr = document.createElement('tr');
        if (player && r.name === player.name) tr.className = 'me';
        const vals = tab === 'solo'
          ? [i + 1, r.name, fmt(r.score), fmt(r.mice), r.level, fmt(r.games)]
          : [i + 1, r.name, fmt(r.wins), fmt(r.played), r.win_pct, Number(r.avg_place).toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB')];
        for (const v of vals) {
          const td = document.createElement('td');
          td.textContent = v;
          tr.appendChild(td);
        }
        body.appendChild(tr);
      });
    } catch (err) {
      console.warn('Snekfrens: leaderboard failed', err);
      if (tab === boardTab) status.textContent = t('errNetwork');
    }
  }
  $('btn-board').addEventListener('click', () => { dlgBoard.showModal(); loadBoard(); });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    boardTab = b.dataset.tab;
    loadBoard();
  }));

  // Pause, wenn ein Dialog aufgeht
  $('btn-player').addEventListener('click', () => { if (mode === 'solo') togglePause(); });
  $('btn-board').addEventListener('click', () => { if (mode === 'solo') togglePause(); });

  // ---------- Start ----------
  $('input-guest-name').value = localStorage.getItem(GUEST_NAME_KEY) || '';
  $('footer').textContent = `Snekfrens v${APP_VERSION}`;
  applyTexts();
  renderStats();
  showOverlay('ov-menu');
  layout();
  syncStats();
  requestAnimationFrame(frame);

  // Einladungslink ?raum=ABCD
  const invite = new URLSearchParams(location.search).get('raum');
  if (invite) {
    $('input-room').value = Versus.normalizeCode(invite);
    if (player || $('input-guest-name').value.trim().length >= 2) enterRoom(invite);
    else $('input-guest-name').focus();
  }
})();
