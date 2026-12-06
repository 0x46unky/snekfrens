// Mehrspieler: Raum über Supabase Realtime, Lobby, Rundenstart.
// Anders als bei Blockfrens teilen sich alle EIN Feld. Deshalb rechnet nur der Gastgeber das
// Spiel: die anderen schicken ihm Richtungswünsche ("turn"), er schickt jedem Schritt den Stand ("tick").
// Jeder Teilnehmer hat eine zufällige Sitzungs-ID – die geheime Spieler-ID wird nie gesendet.
const Versus = (() => {
  const HELLO_MS = 2000;        // "ich bin da" an alle
  const TIMEOUT_MS = 7000;      // ohne Lebenszeichen gilt ein Teilnehmer als weg
  const TICK_TIMEOUT_MS = 4000; // ohne Spielstand vom Gastgeber gilt die Runde als abgebrochen
  const COUNTDOWN_MS = 3000;
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const MAX_PLAYERS = 8;

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c =>
      (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

  let channel = null;
  let room = null;            // Raumcode
  let me = null;              // { id, name, joinedAt }
  const peers = new Map();    // id -> { id, name, joinedAt, lastSeen, matchId }
  // { id, seed, players: [{id, name}], host, spectator, ended, lastTick }
  let match = null;
  let helloTimer = null;
  let tickTimer = null;
  const listeners = {};

  const emit = (event, data) => listeners[event] && listeners[event](data);

  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)),
    b => CODE_CHARS[b % CODE_CHARS.length]).join('');
  const normalizeCode = code => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

  // ---------- Raum ----------
  async function join(code, name) {
    await leave();
    room = normalizeCode(code) || newCode();
    me = { id: uuid(), name: String(name).slice(0, 20), joinedAt: Date.now() };
    peers.clear();
    match = null;
    channel = new Realtime.Channel('snek-room-' + room);
    channel
      .on('status', s => {
        emit('status', s);
        if (s === 'joined') hello();
      })
      .on('hello', onHello)
      .on('bye', p => { if (p && p.id) dropPeer(p.id); })
      .on('start', onStart)
      .on('tick', onTick)
      .on('turn', onTurn);
    await channel.join();
    helloTimer = setInterval(hello, HELLO_MS);
    tickTimer = setInterval(prune, 1000);
    emit('change');
    return room;
  }

  async function leave() {
    clearInterval(helloTimer);
    clearInterval(tickTimer);
    if (channel) {
      channel.send('bye', { id: me.id });
      channel.close();
    }
    channel = null;
    room = null;
    match = null;
    peers.clear();
  }

  function hello() {
    if (!channel) return;
    channel.send('hello', { id: me.id, name: me.name, joinedAt: me.joinedAt, matchId: match && !match.ended ? match.id : null });
  }

  function onHello(p) {
    if (!p || !p.id || p.id === me.id) return;
    const known = peers.get(p.id);
    if (!known && peers.size + 1 >= MAX_PLAYERS * 2) return;
    peers.set(p.id, {
      id: String(p.id), name: String(p.name || '?').slice(0, 20), joinedAt: Number(p.joinedAt) || Date.now(),
      lastSeen: Date.now(), matchId: p.matchId || null,
    });
    if (!known) { hello(); emit('change'); } // Neuling: sofort antworten, damit er uns sieht
  }

  function dropPeer(id) {
    if (!peers.has(id)) return;
    peers.delete(id);
    if (match && !match.ended) {
      if (id === match.host) abort();
      else if (match.host === me.id && match.players.some(p => p.id === id)) emit('gone', id);
    }
    emit('change');
  }

  function abort() {
    if (!match || match.ended) return;
    match.ended = true;
    hello();
    emit('abort');
  }

  function prune() {
    const now = Date.now();
    for (const p of [...peers.values()]) if (now - p.lastSeen > TIMEOUT_MS) dropPeer(p.id);
    if (match && !match.ended && match.host !== me.id && now - match.lastTick > TICK_TIMEOUT_MS) abort();
  }

  /** Alle Teilnehmer, nach Beitrittszeit sortiert; der erste ist Gastgeber. */
  function members() {
    const all = [me, ...peers.values()].filter(Boolean);
    return all.sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1));
  }
  const isHost = () => !!me && members()[0].id === me.id;
  /** Läuft gerade eine Runde (bei uns oder laut den anderen)? */
  const busyPeers = () => (match && !match.ended) || [...peers.values()].some(p => p.matchId);

  // ---------- Runde ----------
  function start() {
    if (!isHost() || busyPeers()) return false;
    const players = members().slice(0, MAX_PLAYERS).map(p => ({ id: p.id, name: p.name }));
    if (players.length < 2) return false;
    const msg = { matchId: uuid(), seed: crypto.getRandomValues(new Uint32Array(1))[0], players, host: me.id };
    channel.send('start', msg);
    onStart(msg);
    return true;
  }

  function onStart(p) {
    if (!p || !p.matchId || !Array.isArray(p.players) || !p.host) return;
    if (match && match.id === p.matchId) return;
    const players = p.players.slice(0, MAX_PLAYERS)
      .filter(x => x && x.id)
      .map(x => ({ id: String(x.id), name: String(x.name || '?').slice(0, 20) }));
    if (players.length < 2) return;
    match = {
      id: p.matchId, seed: Number(p.seed) >>> 0, players, host: String(p.host),
      spectator: !players.some(x => x.id === me.id), ended: false,
      lastTick: Date.now() + COUNTDOWN_MS + 2000,
    };
    for (const x of players) {
      const peer = peers.get(x.id);
      if (peer) peer.matchId = match.id;
    }
    emit('start', match);
  }

  function onTick(p) {
    if (!p || !match || match.ended || p.m !== match.id || match.host === me.id) return;
    match.lastTick = Date.now();
    const host = peers.get(match.host);
    if (host) host.lastSeen = Date.now();
    emit('tick', p);
  }

  function onTurn(p) {
    if (!p || !match || match.ended || p.m !== match.id || match.host !== me.id) return;
    if (typeof p.d !== 'string' || !/^[UDLR]$/.test(p.d)) return;
    emit('turn', { id: String(p.id), d: p.d });
  }

  /** Gastgeber: Spielstand an alle. Der letzte Stand (mit Platzierungen) geht sicherheitshalber dreimal raus. */
  function sendTick(state) {
    if (!channel || !match) return;
    const msg = { m: match.id, ...state };
    channel.send('tick', msg);
    if (state.p) {
      setTimeout(() => channel && channel.send('tick', msg), 400);
      setTimeout(() => channel && channel.send('tick', msg), 1200);
    }
  }

  /** Mitspieler: Richtungswunsch an den Gastgeber. */
  function sendTurn(d) {
    if (!channel || !match || match.ended) return;
    channel.send('turn', { m: match.id, id: me.id, d });
  }

  /** Runde ist vorbei (vom Spiel aufgerufen). */
  function endMatch() {
    if (!match || match.ended) return;
    match.ended = true;
    hello();
  }

  return {
    join, leave, start, sendTick, sendTurn, endMatch, isHost, members, normalizeCode,
    COUNTDOWN_MS, MAX_PLAYERS,
    on(event, fn) { listeners[event] = fn; },
    get room() { return room; },
    get me() { return me; },
    get match() { return match; },
    get peers() { return peers; },
    get busy() { return busyPeers(); },
    get connected() { return !!channel && channel.state === 'joined'; },
  };
})();
