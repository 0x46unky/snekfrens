// Minimaler Client für Supabase Realtime (nur Broadcast), ohne Bibliothek.
// Protokoll: Phoenix-Channels über WebSocket (vsn 1.0.0, JSON-Nachrichten).
const Realtime = (() => {
  const URL = `wss://${SUPABASE_PROJECT}.supabase.co/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_KEY)}&vsn=1.0.0`;
  const HEARTBEAT_MS = 25000;
  const JOIN_TIMEOUT_MS = 10000;

  class Channel {
    /** @param {string} name  Kanalname, z. B. "snek-room-ABCD" */
    constructor(name) {
      this.topic = 'realtime:' + name;
      this.handlers = new Map();   // event -> [fn]
      this.ws = null;
      this.ref = 0;
      this.joinRef = null;
      this.state = 'closed';       // closed | joining | joined
      this.closing = false;
      this.heartbeat = null;
      this.retryTimer = null;
      this.retries = 0;
    }

    /** Ereignis abonnieren: eigene Broadcast-Events sowie "status" (joined|reconnecting|error). */
    on(event, fn) {
      if (!this.handlers.has(event)) this.handlers.set(event, []);
      this.handlers.get(event).push(fn);
      return this;
    }

    emit(event, payload) {
      for (const fn of this.handlers.get(event) || []) {
        try { fn(payload); } catch (err) { console.error('Snekfrens realtime handler', err); }
      }
    }

    raw(msg) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    }

    /** Verbinden und dem Kanal beitreten. Löst auf, sobald der Beitritt bestätigt ist. */
    join() {
      this.closing = false;
      return new Promise((resolve, reject) => {
        let settled = false;
        const done = (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          err ? reject(err) : resolve(this);
        };
        const timer = setTimeout(() => done(new Error('join_timeout')), JOIN_TIMEOUT_MS);
        this.connect(done);
      });
    }

    connect(done = () => {}) {
      this.state = 'joining';
      const ws = new WebSocket(URL);
      this.ws = ws;

      ws.onopen = () => {
        this.joinRef = String(++this.ref);
        this.raw({
          topic: this.topic,
          event: 'phx_join',
          payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: false } },
          ref: this.joinRef,
          join_ref: this.joinRef,
        });
        clearInterval(this.heartbeat);
        this.heartbeat = setInterval(() => {
          this.raw({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++this.ref) });
        }, HEARTBEAT_MS);
      };

      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }
        if (msg.topic !== this.topic) return;
        if (msg.event === 'phx_reply' && msg.ref === this.joinRef) {
          if (msg.payload && msg.payload.status === 'ok') {
            this.state = 'joined';
            this.retries = 0;
            this.emit('status', 'joined');
            done(null);
          } else {
            const reason = (msg.payload && msg.payload.response && (msg.payload.response.reason || JSON.stringify(msg.payload.response))) || 'join_failed';
            this.emit('status', 'error');
            done(new Error(reason));
            this.close();
          }
        } else if (msg.event === 'broadcast' && msg.payload) {
          this.emit(msg.payload.event, msg.payload.payload);
        } else if (msg.event === 'phx_error' || msg.event === 'phx_close') {
          if (!this.closing) ws.close();
        } else if (msg.event === 'system' && msg.payload && msg.payload.status === 'error') {
          console.warn('Snekfrens realtime:', msg.payload.message);
        }
      };

      ws.onclose = () => {
        clearInterval(this.heartbeat);
        if (this.ws !== ws) return;
        const wasJoined = this.state === 'joined';
        this.state = 'closed';
        if (this.closing) return;
        done(new Error('connection_closed'));
        if (wasJoined || this.retries > 0) {
          // automatisch neu verbinden (bis zu 1 Minute lang)
          if (this.retries < 20) {
            this.retries++;
            this.emit('status', 'reconnecting');
            this.retryTimer = setTimeout(() => this.connect(), Math.min(3000, 500 * this.retries));
          } else {
            this.emit('status', 'error');
          }
        }
      };
    }

    /** Broadcast an alle anderen im Kanal. */
    send(event, payload) {
      if (this.state !== 'joined') return false;
      this.raw({
        topic: this.topic,
        event: 'broadcast',
        payload: { type: 'broadcast', event, payload },
        ref: String(++this.ref),
        join_ref: this.joinRef,
      });
      return true;
    }

    close() {
      this.closing = true;
      clearTimeout(this.retryTimer);
      clearInterval(this.heartbeat);
      if (this.ws) {
        if (this.state === 'joined') {
          this.raw({ topic: this.topic, event: 'phx_leave', payload: {}, ref: String(++this.ref), join_ref: this.joinRef });
        }
        try { this.ws.close(); } catch (_) { /* schon zu */ }
      }
      this.state = 'closed';
    }
  }

  return { Channel };
})();
