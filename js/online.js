// Spieler und Bestenliste über Supabase (RPC-Funktionen, siehe supabase/schema.sql).
const Online = (() => {
  const API = `https://${SUPABASE_PROJECT}.supabase.co/rest/v1/rpc/`;
  const PLAYER_KEY = 'snek.player';
  // gleicher Spieler wie in Ratne/Blockfrens (gleiche Adresse)
  const SHARED_PLAYER_KEYS = ['fren.player', 'ratne.player'];
  const PENDING_KEY = 'snek.pending';
  const RETRY_DELAY = 10500;               // Server erlaubt ein Ergebnis alle 10 Sekunden

  async function rpc(fn, body = {}) {
    const res = await fetch(API + fn, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = `http_${res.status}`;
      try { msg = JSON.parse(text).message || msg; } catch (_) { /* kein JSON */ }
      throw new Error(msg);
    }
    return text ? JSON.parse(text) : null;
  }

  // ---------- Spieler ----------
  function readPlayer(key) {
    try {
      const p = JSON.parse(localStorage.getItem(key));
      return p && p.id && p.name ? { id: p.id, name: p.name } : null;
    } catch (_) {
      return null;
    }
  }

  function getPlayer() {
    const own = readPlayer(PLAYER_KEY);
    if (own) return own;
    if (localStorage.getItem(PLAYER_KEY) === 'guest') return null;
    for (const key of SHARED_PLAYER_KEYS) {
      const shared = readPlayer(key);
      if (shared) { setPlayer(shared); return shared; }
    }
    return null;
  }
  const setPlayer = p => localStorage.setItem(PLAYER_KEY, JSON.stringify(p));
  /** Abmelden: bewusst als Gast (andere Spiele nicht wieder übernehmen). */
  const clearPlayer = () => localStorage.setItem(PLAYER_KEY, 'guest');

  async function register(name) {
    const id = await rpc('register_player', { p_name: name });
    const player = { id, name };
    setPlayer(player);
    return player;
  }

  async function login(code) {
    const name = await rpc('snek_player', { p_player: code });
    if (!name) throw new Error('unknown_code');
    const player = { id: code, name };
    setPlayer(player);
    return player;
  }

  async function myBest(id) {
    const rows = await rpc('snek_my_best', { p_player: id });
    return rows && rows[0] ? rows[0] : null;
  }

  const leaderboard = (limit = 20) => rpc('snek_leaderboard', { p_limit: limit });
  const vsLeaderboard = (limit = 20) => rpc('snek_vs_leaderboard', { p_limit: limit });

  // ---------- Ergebnisse mit Warteschlange (falls offline oder zu schnell) ----------
  const readPending = () => {
    try { return JSON.parse(localStorage.getItem(PENDING_KEY)) || []; } catch (_) { return []; }
  };
  const writePending = list => localStorage.setItem(PENDING_KEY, JSON.stringify(list));

  let flushing = null;

  /** Überträgt alle offenen Ergebnisse. true, wenn die Warteschlange danach leer ist. */
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      try {
        let list = readPending();
        while (list.length) {
          const e = list[0];
          try {
            if (e.kind === 'match') {
              await rpc('snek_record_match', { p_player: e.player, p_match: e.match, p_place: e.place, p_players: e.players });
            } else {
              await rpc('snek_submit_score', {
                p_player: e.player, p_score: e.score, p_mice: e.mice, p_level: e.level, p_duration_ms: e.duration,
              });
            }
          } catch (err) {
            if (err.message === 'too_fast') { await new Promise(r => setTimeout(r, RETRY_DELAY)); continue; }
            if (/implausible|unknown_player|foreign key|violates|invalid input/i.test(err.message)) {
              console.warn('Snekfrens: result discarded', err.message);
            } else {
              return false; // offline o. Ä.: später erneut
            }
          }
          list = readPending().slice(1);
          writePending(list);
        }
        return true;
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  }

  /** @param {{score:number, mice:number, level:number, time:number}} result */
  function submitScore(playerId, result) {
    writePending([...readPending(), {
      kind: 'score', player: playerId, score: result.score, mice: result.mice,
      level: result.level, duration: Math.round(result.time),
    }]);
    return flush();
  }

  function recordMatch(playerId, matchId, place, players) {
    writePending([...readPending(), { kind: 'match', player: playerId, match: matchId, place, players }]);
    return flush();
  }

  return {
    getPlayer, clearPlayer, register, login, myBest, leaderboard, vsLeaderboard,
    submitScore, recordMatch, flush,
  };
})();
