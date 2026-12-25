// WebSocket connection to the game server, with automatic rejoin.

export class Net {
  constructor() {
    this.on = {}; this.ws = null; this.up = false; this.room = ''; this.id = 0; this.tries = 0; this.closing = false; this.rtt = 0; this.bytes = 0;
    try { this.token = sessionStorage.getItem('fuseline.token') || ''; } catch { this.token = ''; }
    this.host = ''; // empty: the server this page came from. Otherwise a friend's address
    if (!this.token) { this.token = Array.from(crypto.getRandomValues(new Uint8Array(15)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 30); try { sessionStorage.setItem('fuseline.token', this.token); } catch { /* fine */ } }
  }
  /** Choose whose server to talk to. */
  use(host) { if (host === this.host) return; this.host = host; this.room = ''; this.tries = 0; const w = this.ws; this.ws = null; this.up = false; this.wait = null; if (w) w.close(); }
  emit(k, ...a) { const f = this.on[k]; if (f) f(...a); }

  connect() {
    if (this.up) return Promise.resolve(); if (this.wait) return this.wait;
    return (this.wait = new Promise((ok, no) => {
      const ws = (this.ws = new WebSocket((this.host || location.origin).replace(/^http/, 'ws') + '/ws')); const t = setTimeout(() => ws.close(), 9000);
      ws.onopen = () => { clearTimeout(t); if (this.ws !== ws) return ws.close(); this.up = true; this.tries = 0; this.wait = null; ok(); };
      ws.onmessage = (e) => { if (this.ws !== ws) return; this.bytes += e.data.length; this.recv(JSON.parse(e.data)); };
      ws.onclose = () => { clearTimeout(t); if (this.ws !== ws) return no(new Error('replaced')); const was = this.up; this.up = false; this.wait = null; if (!was) { no(new Error('The game server did not answer.')); } if (this.room && !this.closing) this.retry(); else if (was) this.emit('down'); };
    }));
  }
  retry() {
    this.emit('lost', this.tries); if (this.tries++ > 14) { this.room = ''; this.emit('gone'); return; }
    setTimeout(() => this.connect().then(() => this.send({ t: 'join', code: this.room, name: this.name, token: this.token })).catch(() => {}), Math.min(4000, 500 + this.tries * 350));
  }
  recv(m) {
    if (Array.isArray(m)) { if (m[0] === 's') this.emit('snap', m); else if (m[0] === 'e') this.emit('events', m[1]); else if (m[0] === 'p') this.raw(['p', m[1]]); return; }
    if (m.t === 'joined') { this.room = m.code; this.id = m.id; } if (m.t === 'left') this.room = '';
    if (m.t === 'err' && this.room && !this.inRoom) this.room = ''; this.emit(m.t, m);
  }
  raw(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  send(o) { this.raw(o); }
  async create(name, o = {}) { this.name = name; await this.connect(); this.send({ t: 'create', name, token: this.token, ...o }); }
  async join(code, name) { this.name = name; await this.connect(); this.send({ t: 'join', code, name, token: this.token }); }
  leave() { this.room = ''; this.send({ t: 'leave' }); }
}
