// A room: lobby, agent select, and the match it runs.

import { Match, MODES } from './match.js';
import { BOT_NAMES, SKILLS } from './bots.js';
import { MAP_LIST } from '../shared/maps/index.js';
import { AGENTS } from '../shared/agents.js';
import { shuffle, clamp } from '../shared/math.js';
import { tunnel } from './tunnel.js';

const LENGTHS = [3, 5, 7, 9, 13];

export class Room {
  constructor(code, now) {
    this.code = code; this.seats = []; this.host = 0; this.state = 'lobby'; this.match = null; this.nextId = 1; this.touched = now;
    this.set = { map: 'limonera', mode: 'plant', win: 5, size: 3, bots: true, skill: 'normal' };
    this.picks = {}; this.pickEnd = 0; this.chatT = {};
  }
  get humans() { return this.seats.filter((s) => s.conn); }

  send(seat, o) { if (seat.conn) seat.conn.send(typeof o === 'string' ? o : JSON.stringify(o)); }
  all(o) { const s = JSON.stringify(o); for (const q of this.seats) this.send(q, s); }

  join(conn, name, token, now) {
    let seat = token && this.seats.find((s) => s.token === token && !s.conn);
    if (seat) { seat.conn = conn; seat.name = name; seat.gone = 0; } else {
      if (this.seats.length >= 10) return null;
      const n = [0, 0, 0]; for (const s of this.seats) n[s.team]++;
      seat = { id: this.nextId++, token, name, conn, team: n[1] <= n[2] ? 1 : 2, gone: 0 };
      // two friends usually want to be on the same side against bots
      if (this.set.bots && this.seats.length && this.set.mode === 'plant') seat.team = this.seats[0].team;
      if (n[seat.team] >= 5) seat.team = seat.team === 1 ? 2 : 1;
      this.seats.push(seat);
    }
    if (!this.host || !this.seats.some((s) => s.id === this.host && s.conn)) this.host = seat.id;
    this.touched = now; conn.room = this; conn.seat = seat;
    this.pushLobby();
    if (this.state === 'pick') this.pushPick();
    if (this.state === 'game') this.enterMatch(seat);
    return seat;
  }

  leave(conn, now, final) {
    const seat = conn.seat; if (!seat || seat.conn !== conn) return;
    seat.conn = null; seat.gone = now; conn.room = null; conn.seat = null; this.touched = now;
    if (this.match) { const p = this.match.players.get(seat.id); if (p) this.match.setBot(p, true); }
    if (final || this.state === 'lobby') { this.seats = this.seats.filter((s) => s !== seat); delete this.picks[seat.id]; }
    if (this.host === seat.id) { const n = this.humans[0]; this.host = n ? n.id : 0; }
    this.pushLobby();
    if (this.state === 'pick') this.pushPick();
  }

  lobbyMsg() { return { t: 'lobby', code: this.code, host: this.host, state: this.state, set: this.set, seats: this.seats.map((s) => ({ id: s.id, name: s.name, team: s.team, on: !!s.conn, ping: s.ping || 0 })), net: this.net ? this.net() : null, tun: { state: tunnel.state, url: tunnel.url, msg: tunnel.msg, pct: tunnel.pct, have: tunnel.have() } }; }
  pushLobby() { this.all(this.lobbyMsg()); }

  /** Lobby changes. Only the host can edit settings. */
  configure(seat, m) {
    if (m.team && this.state === 'lobby') { const t = m.team === 2 ? 2 : 1; if (this.seats.filter((s) => s.team === t).length < 5) seat.team = t; }
    if (seat.id === this.host && this.state === 'lobby' && m.set && typeof m.set === 'object') {
      const s = m.set, q = this.set;
      if (MAP_LIST.some((x) => x.id === s.map)) q.map = s.map;
      if (Object.hasOwn(MODES, s.mode || '')) q.mode = s.mode;
      if (LENGTHS.includes(s.win)) q.win = s.win;
      if (Number.isInteger(s.size)) q.size = clamp(s.size, 1, 5);
      if (typeof s.bots === 'boolean') q.bots = s.bots;
      if (Object.hasOwn(SKILLS, s.skill || '')) q.skill = s.skill;
    }
    this.pushLobby();
  }

  start(seat, now) {
    if (seat.id !== this.host || this.state !== 'lobby') return;
    this.state = 'pick'; this.picks = {}; this.pickEnd = now + (this.set.mode === 'range' ? 60 : 45);
    this.pushLobby(); this.pushPick();
  }
  pushPick() { const now = performance.now() / 1000; this.all({ t: 'pick', left: Math.max(0, this.pickEnd - now), picks: this.picks }); }

  pick(seat, agent, lock, now) {
    if (this.state === 'game' && this.match && (this.match.modeId === 'range' || this.match.modeId === 'ffa')) { // swap on the fly
      const p = this.match.players.get(seat.id); if (p && AGENTS[agent]) { p.s.agent = agent; if (p.s.alive) this.match.spawn(p); }
      return;
    }
    if (this.state !== 'pick' || !AGENTS[agent]) return;
    const cur = this.picks[seat.id]; if (cur && cur.lock) return;
    const taken = this.set.mode !== 'ffa' && this.set.mode !== 'range' && this.seats.some((s) => s !== seat && s.team === seat.team && this.picks[s.id] && this.picks[s.id].lock && this.picks[s.id].agent === agent);
    if (taken) { if (lock) this.send(seat, { t: 'toast', m: 'A teammate already took that agent' }); return; }
    this.picks[seat.id] = { agent, lock: !!lock };
    if (this.humans.every((s) => this.picks[s.id] && this.picks[s.id].lock)) this.pickEnd = Math.min(this.pickEnd, now + 1.4);
    this.pushPick();
  }

  launch(now) {
    const q = this.set, m = (this.match = new Match({ map: q.map, mode: q.mode, win: q.win }));
    const used = { 1: new Set(), 2: new Set() };
    for (const s of this.seats) { const p = this.picks[s.id]; if (p && p.lock) used[s.team].add(p.agent); }
    const free = (t) => { const l = shuffle(AGENTS.map((_, i) => i).filter((i) => !used[t].has(i))); const a = l.length ? l[0] : (Math.random() * AGENTS.length) | 0; used[t].add(a); return a; };
    const cnt = { 1: 0, 2: 0 };
    for (const s of this.seats) {
      let a = this.picks[s.id]; a = a ? (a.lock || !used[s.team].has(a.agent) ? a.agent : free(s.team)) : free(s.team); used[s.team].add(a); cnt[s.team]++;
      m.addPlayer({ id: s.id, name: s.name, team: s.team, agent: a, bot: false });
    }
    const names = shuffle([...BOT_NAMES]);
    const solo = q.mode === 'range' ? { 1: cnt[1], 2: cnt[2] + 7 } : { 1: q.bots ? Math.max(q.size, cnt[1]) : cnt[1], 2: q.bots ? Math.max(q.size, cnt[2]) : cnt[2] };
    for (const t of [1, 2]) for (let i = cnt[t]; i < solo[t]; i++) m.addPlayer({ id: 50 + this.nextId++, name: names.pop() || 'Bot', team: q.mode === 'range' ? 2 : t, agent: free(t), bot: true, skill: q.skill });
    this.state = 'game'; this.waiting = now + 25; this.started = false; this.loaded = new Set();
    this.pushLobby();
    for (const s of this.seats) if (s.conn) this.enterMatch(s); else { const p = m.players.get(s.id); if (p) m.setBot(p, true); }
  }

  /** Give a connected seat its body in the running match (new, or back from a bot). */
  enterMatch(seat) {
    const m = this.match; let p = m.players.get(seat.id);
    if (!p) {
      // hot join: take over a bot on the emptier side
      const hum = (t) => [...m.players.values()].filter((x) => !x.bot && x.tm === t).length;
      const t = hum(1) <= hum(2) ? 1 : 2, b = [...m.players.values()].find((x) => x.bot && x.tm === t && x.id > 50) || [...m.players.values()].find((x) => x.bot && x.id > 50);
      const team = b && m.modeId !== 'range' ? b.tm : t; seat.team = team;
      const keep = b && m.modeId !== 'range' ? { agent: b.s.agent, cr: b.cr, k: b.k, d: b.d, a: b.a } : null;
      if (keep) m.removePlayer(b.id);
      p = m.addPlayer({ id: seat.id, name: seat.name, team, agent: keep ? keep.agent : (Math.random() * AGENTS.length) | 0, bot: false });
      if (keep) { p.cr = keep.cr; p.k = keep.k; p.d = keep.d; p.a = keep.a; }
      this.pushLobby();
    } else if (p.bot) m.setBot(p, false);
    p.name = seat.name; p.conn = null;
    this.send(seat, m.fullState(p));
  }
  ready(seat) {
    const m = this.match; if (!m) return; const p = m.players.get(seat.id); if (!p) return;
    p.conn = (s) => { if (seat.conn) seat.conn.send(s); }; p.q.length = 0; p.ack = 0; this.loaded.add(seat.id);
    const f = m.fullState(p); // things may have changed while this player was loading
    this.send(seat, ['e', [['wipe'], m.stateMsg(), ['sb', f.rows], ...f.items, ...f.gads, ...f.zones, ...f.walls, ['you', m.snapshot(p)[3], p.s.yaw]]]);
  }
  endMatch() { this.match = null; this.state = 'lobby'; this.picks = {}; this.seats = this.seats.filter((s) => s.conn); this.pushLobby(); }

  /** Called about 60 times a second with how many fixed ticks to run. */
  update(ticks, now) {
    if (this.state === 'pick') {
      if (now >= this.pickEnd) this.launch(now);
    } else if (this.state === 'game' && this.match) {
      if (!this.started) {
        const hs = this.humans; if ((hs.length && hs.every((s) => this.loaded.has(s.id))) || now > this.waiting) { this.started = true; this.match.start(); }
        else return;
      }
      for (let i = 0; i < ticks; i++) this.match.update();
      if (this.match.over && this.match.time > this.match.phaseEnd) this.endMatch();
    }
  }
}
