// One running match: rounds, economy, combat, items and state broadcast. The server is the authority.

import { DT, TICK, newPS, packPS, simStep, eyeY, hitPlayer, curWeapon, inSite, bestSlot, spreadOf, S_CHARGE, R_BODY } from '../shared/sim.js';
import { WEAPONS, WID, ARMOR, damageAt, pelletDir, MELEE_RANGE } from '../shared/weapons.js';
import { AGENTS } from '../shared/agents.js';
import { World, makeSolid, boxPts, F_COL, F_SHOT, F_SIGHT, newHit } from '../shared/world.js';
import { buildMap } from '../shared/maps/index.js';
import { dirFrom, r2, r3, wrap, shuffle, clamp } from '../shared/math.js';
import { Nav } from '../shared/nav.js';
import { Abilities } from './abilities.js';
import { Bot, TeamBrain } from './bots.js';

const navCache = {};
export function navFor(id) { return navCache[id] || (navCache[id] = new Nav(buildMap(id))); }

export const MODES = {
  plant: { name: 'STANDARD', rounds: true, charge: true, econ: true, abil: true },
};
const DUEL_GUNS = ['mallet', 'anvil', 'buzzsaw', 'awl', 'lathe', 'sledge', 'caliper', 'shim', 'auger', 'plumb', 'zipper', 'jackhammer'];
const FUSE_TIME = 45, MAX_CR = 9000;
const HIST = 48;
const _d = { x: 0, y: 0, z: 0 }, _h = newHit();

export class Match {
  constructor(opt) {
    this.opt = { win: 5, buy: 22, round: 100, ffaKills: 30, ffaTime: 480, ...opt };
    this.mode = MODES[opt.mode] || MODES.plant;
    this.modeId = opt.mode;
    this.map = buildMap(opt.map);
    this.world = new World(this.map.solids, this.map.bounds);
    this.nav = navFor(opt.map);
    this.players = new Map();
    this.time = 0; this.tick = 0;
    this.events = []; this.noises = []; this.items = [];
    this.itemId = 1; this.sbDirty = true; this.sbNext = 0;
    this.score = { 1: 0, 2: 0 }; this.loss = { 1: 0, 2: 0 };
    this.round = 0; this.atk = 1; this.over = false; this.half = Math.max(1, this.opt.win - 1);
    this.env = {
      world: this.world, phase: 'wait', frozen: false, peace: false, zones: [], pads: [], charge: null, defTeam: 2,
      sites: this.map.sites,
    };
    this.phase = 'wait'; this.phaseEnd = 0;
    this.abil = new Abilities(this);
    this.brains = { 1: new TeamBrain(this, 1), 2: new TeamBrain(this, 2) };
    if (this.mode.charge) this.brains[1].warm();
    this.gunOrder = shuffle([...DUEL_GUNS]);
    this.log = [];
  }

  // ---------------------------------------------------------------- players
  addPlayer(o) {
    const s = newPS();
    s.id = o.id; s.agent = o.agent | 0;
    s.team = this.modeId === 'ffa' ? 10 + o.id : o.team;
    const p = {
      s, id: o.id, name: o.name, bot: !!o.bot, ai: null, conn: o.conn || null, q: [], ack: 0, bank: 12, ev: [],
      cr: 800, bought: [], k: 0, d: 0, a: 0, dmg: 0, hs: 0, hits: 0, mvp: 0, st: { casts: 0, shots: 0 }, plants: 0, defuses: 0,
      blind: 0, dark: 0, jam: 0, revealed: 0, spot: 0, heals: [], hurtBy: new Map(), corpse: null, respawn: 0, ready: false, ping: 0,
      hist: Array.from({ length: HIST }, () => ({ t: -1, x: 0, y: 0, z: 0, cr: 0, yaw: 0, a: 0 })), hi: 0, stepT: 0, dropT: 0, lastBtn: 0, idle: 0, skill: o.skill || 'normal', tm: o.team,
    };
    p.ctx = this._ctx(p);
    if (p.bot) p.ai = new Bot(this, p);
    this.players.set(o.id, p);
    if (this.phase !== 'wait') this._joinLate(p);
    this.sbDirty = true;
    return p;
  }

  removePlayer(id) { const p = this.players.get(id); if (!p) return; if (p.s.alive && p.s.charge) this.dropCharge(p); this.players.delete(id); this.ev(['left', id]); this.sbDirty = true; }

  /** Human left: a bot keeps their seat warm until they come back. */
  setBot(p, on) { p.bot = on; p.ai = on ? new Bot(this, p) : null; p.q.length = 0; if (on) p.conn = null; this.sbDirty = true; }

  _joinLate(p) {
    if (!this.mode.rounds) { this.spawn(p); return; }
    p.s.alive = 0; p.s.hp = 0; p.s.w1 = 0; p.s.w2 = WID.tack;
    if (this.phase === 'buy') this.spawn(p);
  }

  _ctx(p) {
    const m = this;
    return {
      fire: (s, w, i) => m.shoot(p, w, i),
      cast: (s, k, alt) => { if (m.mode.abil) m.abil.cast(p, k, alt); },
      canCast: (s, k) => m.mode.abil && m.abil.canCast(p, k),
      rewind: (s, ox, oy, oz) => m.ev(['tp', s.id, r2(ox), r2(oy), r2(oz), r2(s.x), r2(s.y), r2(s.z)]),
      planted: () => m.onPlant(p), defused: () => m.onDefuse(p),
      half: () => { if (m.env.charge) { m.env.charge.half = 1; m.ev(['half']); } },
      use: () => m.pickup(p, true), drop: () => m.drop(p),
      reload: (s, w) => m.ev(['rel', s.id, w.idx]),
      jump: (s) => { m.ev(['jump', s.id]); m.noise(p, 12); },
      land: (s, v) => { if (v > 4) { m.ev(['land', s.id]); m.noise(p, 13); } },
      bounce: (s, pad) => { m.ev(['pad', s.id, pad.id]); m.noise(p, 18); },
      fell: () => m.damage(p, null, 999, { ab: 'fall' }),
    };
  }

  alive(team) { let n = 0; for (const p of this.players.values()) if (p.s.team === team && p.s.alive) n++; return n; }
  team(team) { return [...this.players.values()].filter((p) => p.s.team === team); }
  roundActive() { return this.phase === 'live' || this.phase === 'planted'; }
  ev(e) { this.events.push(e); }
  to(p, e) { if (p && p.conn) p.ev.push(e); }
  noise(p, r) { this.noises.push({ x: p.s.x, y: p.s.y, z: p.s.z, team: p.s.team, id: p.s.id, t: this.time, r }); if (this.noises.length > 120) this.noises.splice(0, 40); }
  assist(victim, by) { if (by && by.s.team !== victim.s.team) victim.hurtBy.set(by.id, this.time); }

  // ---------------------------------------------------------------- flow
  start() {
    if (this.mode.rounds) this.nextRound();
    else {
      this.setPhase('live', this.modeId === 'ffa' ? this.opt.ffaTime : 1e6);
      for (const p of this.players.values()) this.spawn(p);
    }
  }

  setPhase(ph, dur) {
    this.phase = ph; this.phaseEnd = this.time + dur;
    this.env.phase = ph === 'live' && !this.mode.charge ? 'open' : ph;
    this.env.peace = ph === 'buy'; this.env.frozen = ph === 'over';
    this.env.defTeam = this.atk === 1 ? 2 : 1;
    this.pushState();
  }
  stateMsg() {
    const c = this.env.charge;
    return ['st', this.phase, Math.round(this.phaseEnd * 1000), this.round, this.score[1], this.score[2], this.atk, c ? [r2(c.x), r2(c.y), r2(c.z), c.site, Math.round(c.end * 1000)] : 0, this.opt.win, this.modeId, this.duelGun || 0];
  }
  pushState() { this.ev(this.stateMsg()); }

  nextRound() {
    this.round++;
    const half = this.round === this.half * 1 + 1 && this.opt.win > 1, last = this.score[1] === this.opt.win - 1 && this.score[2] === this.opt.win - 1;
    let fresh = this.round === 1;
    if (half && !last || (half && last)) { this.atk = this.atk === 1 ? 2 : 1; fresh = true; this.loss = { 1: 0, 2: 0 }; }
    this.env.charge = null; this.items = []; this.ev(['wipe']);
    this.abil.reset();
    this._barriers(true);
    if (!this.mode.econ) this.duelGun = this.gunOrder[(this.round - 1) % this.gunOrder.length];
    const seats = { 1: 0, 2: 0 };
    const atkP = [];
    for (const p of this.players.values()) {
      const t = p.s.team;
      if (fresh) { p.cr = last && !this.opt.short ? 5000 : 800; p.s.w1 = 0; p.s.w2 = WID.tack; p.s.sh = 0; p.s.alive = 0; for (let k = 0; k < 3; k++) p.s['c' + k] = 0; }
      if (this.opt.rich) p.cr = MAX_CR;
      this.spawn(p, seats[t]++);
      if (t === this.atk) atkP.push(p);
    }
    if (this.mode.charge && atkP.length) {
      const humans = atkP.filter((p) => !p.bot), pool = humans.length && Math.random() < 0.6 ? humans : atkP;
      pool[(Math.random() * pool.length) | 0].s.charge = 1;
    }
    this.setPhase('buy', this.mode.econ ? (fresh ? this.opt.buy + 6 : this.opt.buy) : 6);
    for (const b of [1, 2]) this.brains[b].newRound();
    for (const p of this.players.values()) { p.ready = false; if (p.ai) p.ai.newRound(); }
    if (fresh && this.round > 1) this.ev(['swap', this.atk]);
    this.sbDirty = true;
  }

  _barriers(on) {
    for (const s of [...this.world.dyn]) if (s.tag === 'gate') this.world.removeDyn(s);
    if (!on) return;
    for (const b of this.map.barriers) {
      const g = makeSolid(boxPts(Math.min(b.x0, b.x1), Math.min(b.z0, b.z1), Math.max(b.x0, b.x1), Math.max(b.z0, b.z1)), -4, 12, { flags: F_COL });
      g.tag = 'gate'; this.world.addDyn(g);
    }
  }

  spawn(p, seat = 0) {
    const s = p.s, was = s.alive;
    let pos, yaw = 0;
    if (this.mode.rounds) {
      const list = this.map.spawns[s.team === this.atk ? 'atk' : 'def'], q = list[seat % list.length];
      pos = [q[0], q[1], q[2]]; yaw = q[3];
      if (seat >= list.length) pos[0] += 0.8;
    } else { const n = this._safeNode(p); pos = [this.nav.nx[n], this.nav.ny[n], this.nav.nz[n]]; yaw = this._openYaw(pos); }
    Object.assign(s, {
      x: pos[0], y: pos[1], z: pos[2], vx: 0, vy: 0, vz: 0, gnd: 1, cr: 0, yaw, pitch: 0, landT: 0, jl: 0, eqT: 0, fireT: 0, relT: 0, rec: 0, pp: 0, py: 0, sinceT: 9, latch: 1, burst: 0, zoom: 0, zl: 0,
      dashT: 0, stimT: 0, odT: 0, cloakT: 0, concT: 0, slowT: 0, slowM: 1, supT: 0, lockT: 0, mk: 0, mkT: 0, act: 0, actT: 0, ul: 0, charge: 0, hp: 100, alive: 1, ux: 0, d0: 0, d1: 0, d2: 0,
      inf: this.modeId === 'range' && !p.bot ? 1 : 0,
    });
    const ag = AGENTS[s.agent];
    if (this.mode.econ) {
      if (!was) { s.w1 = 0; s.w2 = WID.tack; s.sh = 0; }
      for (let k = 0; k < 3; k++) s['c' + k] = Math.max(s['c' + k], ag.ab[k].free);
    } else if (this.modeId === 'duel') {
      const w = WEAPONS[WID[this.duelGun]]; s.w1 = w.slot === 1 ? w.idx : 0; s.w2 = w.slot === 2 ? w.idx : WID.tack; s.sh = 50;
      for (let k = 0; k < 3; k++) s['c' + k] = Math.min(1, ag.ab[k].max);
    } else {
      if (!s.w1 && !p.gun) { s.w1 = p.bot ? WID[['anvil', 'lathe', 'buzzsaw', 'caliper', 'zipper', 'sledge'][(Math.random() * 6) | 0]] : WID.anvil; if (s.w2 <= WID.tack) s.w2 = WID.shim; }
      if (p.gun) { const w = WEAPONS[p.gun]; if (w.slot === 1) s.w1 = w.idx; else s.w2 = w.idx; }
      s.sh = 50;
      if (this.modeId === 'range') { for (let k = 0; k < 3; k++) s['c' + k] = ag.ab[k].max; s.c3 = ag.ab[3].pts; }
    }
    this.refill(s);
    s.slot = s.w1 ? 1 : 2; s.last = 3; s.eqT = 0.3;
    p.bought = []; p.heals = []; p.hurtBy.clear(); p.corpse = null; p.reviving = 0; p.blind = p.dark = p.jam = p.revealed = p.spot = 0; p.respawn = 0; p.dropT = 0; p.dealt = {}; p.taken = {}; p.shield = this.time + (this.mode.rounds ? 0 : 1.6);
    for (const h of p.hist) h.t = -1;
    this.ev(['spawn', s.id, r2(s.x), r2(s.y), r2(s.z), r3(yaw)]);
    this.to(p, ['you', packPS(s), r3(yaw)]);
    if (p.ai) p.ai.onSpawn();
    this.sbDirty = true;
  }
  refill(s) {
    const a = WEAPONS[s.w1], b = WEAPONS[s.w2];
    if (a) { s.m1 = a.mag; s.r1 = a.reserve; } else { s.m1 = s.r1 = 0; }
    if (b) { s.m2 = b.mag; s.r2 = b.reserve; }
  }
  _openYaw(p) { let by = 0, bd = -1; for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; const d = this.world.raycast(p[0], p[1] + 1.5, p[2], -Math.sin(a), 0, -Math.cos(a), 40, F_SIGHT, _h) ? _h.t : 40; if (d > bd) { bd = d; by = a; } } return by; }
  _safeNode(p) {
    let best = this.nav.good[0], bs = -Infinity;
    for (let i = 0; i < 26; i++) {
      const n = this.nav.randomNode(); let near = 60, seen = 0;
      for (const o of this.players.values()) {
        if (o === p || !o.s.alive || (this.modeId === 'range' && o.bot === p.bot)) continue;
        const d = Math.hypot(o.s.x - this.nav.nx[n], o.s.z - this.nav.nz[n]); near = Math.min(near, d);
        if (d < 45 && this.world.clear(o.s.x, eyeY(o.s), o.s.z, this.nav.nx[n], this.nav.ny[n] + 1.4, this.nav.nz[n])) seen++;
      }
      const sc = Math.min(near, 28) - seen * 22 + Math.random() * 6;
      if (sc > bs) { bs = sc; best = n; }
    }
    return best;
  }

  endRound(win, why) {
    if (this.phase === 'end' || this.phase === 'over') return;
    const lose = win === 1 ? 2 : 1;
    if (win) { this.score[win]++; this.loss[win] = 0; this.loss[lose]++; }
    if (this.mode.econ && win) {
      for (const p of this.players.values()) {
        const w = p.s.team === win;
        p.cr = Math.min(MAX_CR, p.cr + (w ? 3000 : p.s.alive && lose === this.atk && why === 'time' ? 1000 : 1900 + 500 * Math.min(2, this.loss[lose] - 1)));
      }
    }
    let mvp = null, bs = -1;
    for (const p of this.players.values()) { const v = (p.rk || 0) * 100 + (p.rd || 0) + (p.robj || 0) * 120; if (p.s.team === win && v > bs) { bs = v; mvp = p; } }
    if (mvp) mvp.mvp++;
    this.log.push({ r: this.round, win, why });
    this.ev(['rend', win, why, mvp ? mvp.id : 0, mvp ? mvp.rk || 0 : 0]);
    for (const p of this.players.values()) { p.rk = p.rd = p.robj = 0; }
    this.setPhase('end', 6);
    this.sbDirty = true;
  }

  finish() {
    this.over = true;
    this.setPhase('over', 14);
    const w = this.modeId === 'ffa' ? [...this.players.values()].sort((a, b) => b.k - a.k || a.d - b.d)[0]?.id || 0 : this.score[1] === this.score[2] ? 0 : this.score[1] > this.score[2] ? 1 : 2;
    this.ev(['over', w, this.scoreRows()]);
  }

  // ---------------------------------------------------------------- objective
  onPlant(p) {
    if (this.phase !== 'live') return;
    const s = p.s, site = inSite(this.env, s.x, s.z, s.y) || this.map.sites[0];
    s.charge = 0; s.slot = bestSlot(s); s.eqT = 0.5;
    this.env.charge = { x: s.x - Math.sin(s.yaw) * 0.35, y: s.y, z: s.z - Math.cos(s.yaw) * 0.35, site: site.id, half: 0, end: this.time + FUSE_TIME };
    p.plants++; p.robj = 1; p.cr = Math.min(MAX_CR, p.cr + 300); this.ult(p, 1);
    this.ev(['plant', p.id, site.id]);
    this.setPhase('planted', FUSE_TIME); this.noise(p, 60);
    for (const b of [1, 2]) this.brains[b].onPlant();
  }
  onDefuse(p) {
    if (this.phase !== 'planted') return;
    p.defuses++; p.robj = 1; this.ult(p, 1); this.ev(['defuse', p.id]);
    this.endRound(this.env.defTeam, 'defuse');
  }
  detonate() {
    const c = this.env.charge;
    this.ev(['kaboom', r2(c.x), r2(c.y), r2(c.z)]);
    for (const p of this.players.values()) if (p.s.alive && Math.hypot(p.s.x - c.x, p.s.z - c.z) < 15) this.damage(p, null, 250, { ab: 'charge' });
    this.endRound(this.atk, 'boom');
  }
  ult(p, n) { const pts = AGENTS[p.s.agent].ab[3].pts; if (!this.mode.abil) return; p.s.c3 = Math.min(pts, p.s.c3 + n); this.sbDirty = true; }

  // ---------------------------------------------------------------- items
  dropItem(o) { const g = this.world.groundAt(o.x, o.z, o.y + 0.5, 0.5, 0.15); const it = { id: this.itemId++, t: this.time, ...o, y: g > -9 ? g : o.y }; this.items.push(it); this.ev(['item', it.id, it.kind, it.wid || 0, r2(it.x), r2(it.y), r2(it.z)]); return it; }
  takeItem(it) { this.items.splice(this.items.indexOf(it), 1); this.ev(['itemx', it.id]); }
  dropCharge(p) { p.s.charge = 0; if (p.s.slot === S_CHARGE) { p.s.slot = bestSlot(p.s); } const a = Math.random() * 6; this.dropItem({ kind: 'c', x: p.s.x + Math.cos(a) * 0.3, y: p.s.y, z: p.s.z + Math.sin(a) * 0.3, by: p.id }); this.ev(['cdrop', p.id]); }
  _throwSpot(s, d) { const f = dirFrom(s.yaw, 0, _d); let t = d; if (this.world.raycast(s.x, s.y + 0.8, s.z, f.x, 0, f.z, d + 0.3, F_COL, _h)) t = Math.max(0, _h.t - 0.3); return { x: s.x + f.x * t, y: s.y, z: s.z + f.z * t }; }

  drop(p) {
    if (this.time - p.dropT < 0.4 || !this.mode.econ) return;
    const s = p.s; p.dropT = this.time;
    if (s.slot === S_CHARGE && s.charge) { s.charge = 0; s.slot = bestSlot(s); s.eqT = 0.4; this.dropItem({ kind: 'c', ...this._throwSpot(s, 2.6), by: p.id }); this.ev(['cdrop', p.id]); return; }
    const n = s.slot; if (n !== 1 && n !== 2) return;
    const w = WEAPONS[s['w' + n]]; if (!w || (n === 2 && w.price === 0)) return;
    this.dropItem({ kind: 'w', wid: w.idx, mag: s['m' + n], res: s['r' + n], ...this._throwSpot(s, 2.4), by: p.id });
    p.bought = p.bought.filter((b) => b.t !== 'w' + n);
    if (n === 1) { s.w1 = s.m1 = s.r1 = 0; } else { s.w2 = WID.tack; s.m2 = WEAPONS[WID.tack].mag; s.r2 = WEAPONS[WID.tack].reserve; }
    s.slot = bestSlot(s); s.eqT = 0.5; s.relT = 0; s.zoom = 0; this.sbDirty = true;
  }

  pickup(p, manual) {
    const s = p.s; let best = null, bd = manual ? 1.9 : 1.05;
    for (const it of this.items) {
      const d = Math.hypot(it.x - s.x, it.z - s.z); if (d > bd || Math.abs(it.y - s.y) > 1.5) continue;
      if (it.by === p.id && this.time - it.t < 1.6) continue;
      if (it.kind === 'c' && s.team !== this.atk) continue;
      if (it.kind === 'w' && !manual) { const w = WEAPONS[it.wid]; if (w.slot === 1 ? s.w1 : s.w2 !== WID.tack) continue; }
      bd = d; best = it;
    }
    if (!best) return;
    this.takeItem(best);
    if (best.kind === 'c') { s.charge = 1; this.ev(['cpick', p.id]); return; }
    const w = WEAPONS[best.wid], n = w.slot;
    if (s['w' + n] && !(n === 2 && s.w2 === WID.tack)) this.dropItem({ kind: 'w', wid: s['w' + n], mag: s['m' + n], res: s['r' + n], x: best.x, y: best.y, z: best.z, by: p.id });
    s['w' + n] = w.idx; s['m' + n] = best.mag; s['r' + n] = best.res; p.bought = p.bought.filter((b) => b.t !== 'w' + n);
    s.slot = n; s.eqT = w.equip; s.relT = 0; s.zoom = 0; s.latch = 1; this.to(p, ['got', w.idx]); this.sbDirty = true;
  }

  // ---------------------------------------------------------------- shop
  buy(p, what) {
    const s = p.s, no = (m) => { this.to(p, ['nobuy', m]); return false; };
    if (typeof what !== 'string') return false;
    const [kind, id] = what.split(':');
    if (!this.mode.econ) {
      if (kind !== 'w' || this.modeId === 'duel') return no('Guns are chosen for you in this mode');
      const w = WEAPONS[WID[id]]; if (!w || w.slot === 3) return false;
      p.gun = w.idx; s['w' + w.slot] = w.idx; s['m' + w.slot] = w.mag; s['r' + w.slot] = w.reserve; s.slot = w.slot; s.eqT = w.equip; s.relT = 0; s.zoom = 0; this.to(p, ['got', w.idx]); this.sbDirty = true;
      return true;
    }
    if (this.phase !== 'buy' || !s.alive) return no('The shop is only open before the round');
    if (kind === 'w') {
      const w = WEAPONS[WID[id]]; if (!w || w.slot === 3) return false;
      const n = w.slot, tag = 'w' + n, prev = p.bought.find((b) => b.t === tag);
      if (s[tag] === w.idx) return no('You already have this');
      const refund = prev ? prev.price : 0;
      if (p.cr + refund < w.price) return no('Not enough credits');
      if (prev) { p.cr += refund; p.bought.splice(p.bought.indexOf(prev), 1); } else if (s[tag] && !(n === 2 && s.w2 === WID.tack)) this.dropItem({ kind: 'w', wid: s[tag], mag: s['m' + n], res: s['r' + n], ...this._throwSpot(s, 1.6), by: p.id });
      p.cr -= w.price; p.bought.push({ t: tag, id, price: w.price });
      s[tag] = w.idx; s['m' + n] = w.mag; s['r' + n] = w.reserve; s.slot = n; s.eqT = 0.4; s.relT = 0; s.zoom = 0; s.latch = 1;
    } else if (kind === 'a') {
      const a = ARMOR.find((q) => q.id === id); if (!a || !a.sh) return false;
      const prev = p.bought.find((b) => b.t === 'a'), have = prev ? prev.was : s.sh;
      if (have >= a.sh) return no('Your vest is already as good');
      if (p.cr + (prev ? prev.price : 0) < a.price) return no('Not enough credits');
      if (prev) { p.cr += prev.price; p.bought.splice(p.bought.indexOf(prev), 1); }
      p.cr -= a.price; p.bought.push({ t: 'a', id, price: a.price, was: have }); s.sh = a.sh;
    } else if (kind === 'b') {
      const k = +id, ab = AGENTS[s.agent].ab[k]; if (!ab || k > 2 || !ab.cost) return false;
      if (s['c' + k] >= ab.max) return no('Already at the maximum');
      if (p.cr < ab.cost) return no('Not enough credits');
      p.cr -= ab.cost; s['c' + k]++; p.bought.push({ t: 'b' + k, id, price: ab.cost });
    } else return false;
    this.to(p, ['bought', what]); this.sbDirty = true;
    return true;
  }
  sell(p, what) {
    if (!this.mode.econ || this.phase !== 'buy' || typeof what !== 'string') return;
    const [kind, id] = what.split(':'), s = p.s, i = p.bought.findIndex((b) => b.id === id && b.t[0] === kind);
    if (i < 0) return;
    const b = p.bought[i];
    if (kind === 'w') { const n = +b.t[1]; if (n === 1) { s.w1 = s.m1 = s.r1 = 0; } else { s.w2 = WID.tack; this.refillSlot(s, 2); } s.slot = bestSlot(s); s.eqT = 0.3; }
    if (kind === 'a') s.sh = b.was;
    if (kind === 'b') { const k = +b.t[1]; if (s['c' + k] <= 0) return; s['c' + k]--; }
    p.bought.splice(i, 1); p.cr += b.price; this.to(p, ['sold', what]); this.sbDirty = true;
  }
  refillSlot(s, n) { const w = WEAPONS[s['w' + n]]; if (w) { s['m' + n] = w.mag; s['r' + n] = w.reserve; } }

  // ---------------------------------------------------------------- combat
  rewound(o, rt) {
    if (rt >= this.time) return o.s;
    let a = null, b = null;
    for (const h of o.hist) { if (h.t < 0) continue; if (h.t <= rt && (!a || h.t > a.t)) a = h; if (h.t >= rt && (!b || h.t < b.t)) b = h; }
    if (!a || !b) return a || b || o.s;
    const k = b.t === a.t ? 0 : (rt - a.t) / (b.t - a.t);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, cr: a.cr + (b.cr - a.cr) * k, yaw: b.yaw };
  }

  shoot(p, w, i) {
    const s = p.s, ox = s.x, oy = eyeY(s), oz = s.z;
    const rt = p.bot || !i.rt ? this.time : clamp(i.rt / 1000, this.time - 0.35, this.time);
    if (w.cls === 'melee') { this.melee(p, i, rt); return; }
    p.st.shots++; p.shield = 0;
    this.noise(p, w.silent ? 20 : 46);
    const foes = [];
    if (this.phase !== 'buy') for (const o of this.players.values()) if (o.s.alive && o.s.team !== s.team) foes.push([o, this.rewound(o, rt)]);
    const ends = [], dealt = new Map();
    for (let k = 0; k < w.pellets; k++) {
      pelletDir(s.id, i.seq, k, i.yaw, i.pitch, i.spread, _d);
      const dx = _d.x, dy = _d.y, dz = _d.z;
      let hit = null;
      for (const [o, st] of foes) { const h = hitPlayer(st, ox, oy, oz, dx, dy, dz, 200); if (h && (!hit || h.t < hit.t)) hit = { ...h, o }; }
      const gad = this.abil.rayGadget(ox, oy, oz, dx, dy, dz, 120, s.team);
      const wall = this.world.raycast(ox, oy, oz, dx, dy, dz, 200, F_SHOT, _h) ? { t: _h.t, solid: _h.solid } : null;
      let mul = 1, end = wall ? wall.t : 120, kind = wall ? 1 : 0;
      if (wall && (wall.solid.tag === 'wall') && !(hit && hit.t < wall.t)) { if (wall.solid.wteam !== s.team && this.phase !== 'buy') this.abil.hurtWall(wall.solid, damageAt(w, wall.t, 1)); hit = null; }
      if (hit && wall && hit.t > wall.t) {
        // try to punch through everything between us and them
        let power = w.pen, cur = 0;
        for (const q of this.world.rayAll(ox, oy, oz, dx, dy, dz, hit.t, F_SHOT)) {
          const a = Math.max(q.t, cur); if (q.tOut <= a) continue;
          power -= (Math.min(q.tOut, hit.t) - a) * q.solid.pen; cur = q.tOut; if (power < 0) break;
        }
        if (power < 0) hit = null; else mul = 0.35 + 0.5 * (power / w.pen);
      }
      if (gad && (!wall || gad.t < wall.t) && (!hit || gad.t < hit.t)) { this.abil.hurtGadget(gad.g, damageAt(w, gad.t, 1), p); end = gad.t; kind = 3; hit = null; }
      if (hit) {
        end = hit.t; kind = 2;
        const dmg = damageAt(w, hit.t, hit.zone) * mul, e = dealt.get(hit.o) || { d: 0, head: 0, bang: 0 };
        e.d += dmg; e.head = Math.max(e.head, hit.zone === 0 ? 1 : 0); e.bang = mul < 1 ? 1 : 0; e.zone = hit.zone; dealt.set(hit.o, e);
      }
      ends.push(r2(ox + dx * end), r2(oy + dy * end), r2(oz + dz * end), kind);
    }
    this.ev(['shot', s.id, w.idx, ...ends]);
    for (const [o, e] of dealt) { p.hits++; this.damage(o, p, e.d, { w: w.idx, head: e.head, bang: e.bang, zone: e.zone }); }
  }

  melee(p, i, rt) {
    const s = p.s, oy = eyeY(s); dirFrom(i.yaw, i.pitch, _d);
    this.ev(['slash', s.id, i.alt]); this.noise(p, 9);
    if (this.phase === 'buy') return;
    let best = null;
    for (const o of this.players.values()) {
      if (!o.s.alive || o.s.team === s.team) continue;
      const st = this.rewound(o, rt), dx = st.x - s.x, dz = st.z - s.z, d = Math.hypot(dx, dz);
      if (d > MELEE_RANGE || Math.abs(st.y - s.y) > 1.8) continue;
      if (Math.abs(wrap(Math.atan2(-dx, -dz) - i.yaw)) < 0.75 && (!best || d < best.d)) best = { o, d, st };
    }
    if (best && this.world.clear(s.x, oy, s.z, best.st.x, best.st.y + 1.1, best.st.z, F_SHOT)) {
      const back = Math.cos(wrap(best.st.yaw - i.yaw)) > 0.4;
      this.damage(best.o, p, (i.alt ? 75 : 50) * (back ? 2 : 1), { w: WID.cutter });
    } else {
      const g = this.abil.rayGadget(s.x, oy, s.z, _d.x, _d.y, _d.z, MELEE_RANGE, s.team); if (g) this.abil.hurtGadget(g.g, 60, p);
      if (this.world.raycast(s.x, oy, s.z, _d.x, _d.y, _d.z, MELEE_RANGE, F_SHOT, _h) && _h.solid.tag === 'wall' && _h.solid.wteam !== s.team) this.abil.hurtWall(_h.solid, 60);
    }
  }

  /** by may be null (fall, charge). why: {w}|{ab}, head, bang, dot */
  damage(o, by, amount, why) {
    const s = o.s;
    if (!s.alive || amount <= 0 || this.phase === 'buy' || this.phase === 'over' || this.time < o.shield) return;
    let dmg = Math.round(amount);
    if (dmg < 1) dmg = 1;
    const abs = Math.min(s.sh, Math.round(dmg * 0.66));
    s.sh -= abs; const taken = Math.min(s.hp, dmg - abs); s.hp -= dmg - abs;
    if (!why.dot) s.stimT = s.stimT; // speed buffs persist through damage on purpose
    if (this.modeId === 'range' && !o.bot && s.hp <= 0) s.hp = 1;
    const foe = by && by !== o;
    if (foe) {
      const real = taken + abs; by.dmg += real; by.rd = (by.rd || 0) + real; o.hurtBy.set(by.id, this.time);
      by.dealt[o.id] = (by.dealt[o.id] || 0) + real; o.taken[by.id] = (o.taken[by.id] || 0) + real;
      this.to(by, ['hit', o.id, dmg, why.head ? 1 : 0, s.hp <= 0 ? 1 : 0, r2(s.x), r2(s.y + 1.5), r2(s.z)]);
      if (o.ai) o.ai.onHurt(by);
    }
    this.to(o, ['hurt', dmg, foe ? r2(by.s.x) : 0, foe ? r2(by.s.z) : 0, foe ? 1 : 0]);
    if (!why.dot) this.ev(['bleed', o.id, why.head ? 1 : 0]);
    if (s.hp <= 0) this.kill(o, by, why);
  }

  kill(o, by, why) {
    const s = o.s;
    s.hp = 0; s.alive = 0; s.act = 0; o.d++; o.corpse = { x: s.x, y: s.y, z: s.z };
    const foe = by && by !== o, assists = [];
    for (const [id, t] of o.hurtBy) if ((!by || id !== by.id) && this.time - t < 8) { const q = this.players.get(id); if (q) { q.a++; assists.push(id); } }
    if (foe) {
      by.k++; by.rk = (by.rk || 0) + 1; if (why.head) by.hs++;
      by.cr = Math.min(MAX_CR, by.cr + 200); this.ult(by, 1);
      if (by.s.odT > 0) by.heals.push({ left: 60, rate: 120, by: by.id });
      if (this.modeId === 'ffa') { by.s.hp = Math.min(100, by.s.hp + 50); by.s.sh = 50; this.refillSlot(by.s, by.s.slot <= 2 ? by.s.slot : 1); }
    }
    this.ult(o, 1);
    if (this.mode.econ) {
      const n = s.w1 ? 1 : s.w2 !== WID.tack ? 2 : 0;
      if (n) this.dropItem({ kind: 'w', wid: s['w' + n], mag: Math.max(s['m' + n], 1), res: s['r' + n], x: s.x, y: s.y, z: s.z, by: 0 });
    }
    if (s.charge) this.dropCharge(o);
    for (let k = 0; k < 3; k++) if (this.mode.econ) s['c' + k] = Math.min(s['c' + k], 99);
    this.ev(['kill', by ? by.id : 0, o.id, why.w || 0, why.ab || 0, why.head ? 1 : 0, why.bang ? 1 : 0, assists, r2(Math.atan2(by ? s.x - by.s.x : 0, by ? s.z - by.s.z : 1))]);
    const rep = []; const ids = new Set([...Object.keys(o.dealt), ...Object.keys(o.taken)]);
    for (const id of ids) rep.push([+id, Math.round(o.dealt[id] || 0), Math.round(o.taken[id] || 0)]);
    this.to(o, ['dead', by ? by.id : 0, why.w || 0, why.ab || 0, by ? Math.max(0, Math.round(by.s.hp)) : 0, rep]);
    if (!this.mode.rounds) o.respawn = this.time + (this.modeId === 'range' ? 1.6 : 2.8);
    for (const b of [1, 2]) this.brains[b].onKill(o, by);
    this.sbDirty = true;
  }

  revive(p, c, hp) {
    const s = p.s, keep = { w1: 0, w2: WID.tack };
    Object.assign(s, { x: c.x, y: c.y + 0.05, z: c.z, vx: 0, vy: 0, vz: 0, gnd: 1, cr: 0, hp, sh: 0, alive: 1, act: 0, relT: 0, zoom: 0, latch: 1, eqT: 0.8, concT: 0, supT: 0, slowT: 0, slowM: 1, dashT: 0, ...keep });
    this.refill(s); s.slot = 2; p.corpse = null; p.shield = this.time + 1; p.blind = 0;
    for (const h of p.hist) h.t = -1;
    this.ev(['spawn', s.id, r2(s.x), r2(s.y), r2(s.z), r3(s.yaw)]); this.to(p, ['you', packPS(s), r3(s.yaw)]);
    if (p.ai) p.ai.onSpawn(); this.sbDirty = true;
  }

  // ---------------------------------------------------------------- tick
  input(p, c) {
    // c = [seq, btn, yaw, pitch, sel, rt]
    if (p.q.length > 40) p.q.splice(0, 20);
    p.q.push({ seq: c[0] | 0, btn: c[1] | 0, yaw: +c[2] || 0, pitch: +c[3] || 0, sel: c[4] | 0, rt: +c[5] || 0 });
  }

  step() {
    this.time += DT; this.tick++;
    const t = this.time;
    for (const b of [1, 2]) this.brains[b].tick();
    for (const p of this.players.values()) {
      if (p.ai) simStep(p.s, p.ai.think(), this.env, p.ctx);
      else {
        p.bank = Math.min(20, p.bank + 1.06);
        let n = p.q.length > 6 ? 3 : p.q.length > 2 ? 2 : 1;
        while (n-- && p.q.length && p.bank >= 1) {
          const c = p.q.shift(); p.bank--; p.ack = c.seq; p.lastRt = c.rt;
          if (c.btn !== p.lastBtn) { p.idle = 0; p.lastBtn = c.btn; }
          simStep(p.s, c, this.env, p.ctx);
        }
      }
      const s = p.s;
      if (s.alive) {
        // footsteps for bot hearing
        const sp = Math.hypot(s.vx, s.vz);
        if (s.gnd && sp > 3.9 && t > p.stepT) { p.stepT = t + 0.36; this.noise(p, 15); }
        for (const h of p.heals) { const k = Math.min(h.left, h.rate * DT); h.left -= k; s.hp = Math.min(100, s.hp + k); }
        if (p.heals.length) p.heals = p.heals.filter((h) => h.left > 0);
        if (this.items.length && this.tick % 4 === 0) this.pickup(p, false);
        const h = p.hist[p.hi = (p.hi + 1) % HIST]; h.t = t; h.x = s.x; h.y = s.y; h.z = s.z; h.cr = s.cr; h.yaw = s.yaw;
      } else if (p.respawn && t >= p.respawn) this.spawn(p);
    }
    this.abil.tick();
    if (this.tick % 6 === 0) this._spot();
    this._flow();
  }

  _spot() {
    const ps = [...this.players.values()].filter((p) => p.s.alive);
    for (const v of ps) {
      if (this.time < v.blind) continue;
      for (const o of ps) {
        if (o.s.team === v.s.team) continue;
        if (o.spot > this.time + 0.4 && o.spotBy === v.s.team) continue;
        const dx = o.s.x - v.s.x, dz = o.s.z - v.s.z, d = Math.hypot(dx, dz);
        if (d > 70 || (d > 3 && Math.abs(wrap(Math.atan2(-dx, -dz) - v.s.yaw)) > 0.95) || (o.s.cloakT > 0 && d > 6) || (this.time < v.dark && d > 9)) continue;
        if (this.canSee(v.s, o.s)) { o.spot = this.time + 0.7; o.spotBy = v.s.team; }
      }
    }
  }
  /** Eye to head or chest, respecting walls and smokes. */
  canSee(a, b) {
    const ay = eyeY(a);
    for (const h of [b.cr > 0.5 ? 1.12 : 1.6, 0.95 - b.cr * 0.3]) {
      const by = b.y + h;
      if (this.world.clear(a.x, ay, a.z, b.x, by, b.z, F_SIGHT) && !this.abil.smoked(a.x, ay, a.z, b.x, by, b.z)) return true;
    }
    return false;
  }

  _flow() {
    const t = this.time, ph = this.phase;
    if (ph === 'over') return;
    if (!this.mode.rounds) {
      if (this.modeId === 'ffa') { let top = 0; for (const p of this.players.values()) top = Math.max(top, p.k); if (top >= this.opt.ffaKills || t >= this.phaseEnd) this.finish(); }
      return;
    }
    if (ph === 'buy') {
      const hs = [...this.players.values()].filter((p) => !p.bot);
      if (hs.length && hs.every((p) => p.ready) && this.phaseEnd - t > 3) { this.phaseEnd = t + 3; this.pushState(); }
      if (t >= this.phaseEnd) { this._barriers(false); this.setPhase('live', this.mode.charge ? this.opt.round : 60); for (const b of [1, 2]) this.brains[b].onLive(); }
    } else if (ph === 'live' || ph === 'planted') {
      const def = this.env.defTeam, na = this.alive(this.atk), nd = this.alive(def);
      if (ph === 'planted') {
        if (nd === 0) this.endRound(this.atk, 'elim');
        else if (t >= this.phaseEnd) this.detonate();
      } else if (na === 0 && nd === 0) this.endRound(this.mode.charge ? def : 0, 'elim');
      else if (na === 0) this.endRound(def, 'elim');
      else if (nd === 0) this.endRound(this.atk, 'elim');
      else if (t >= this.phaseEnd) {
        if (this.mode.charge) this.endRound(def, 'time');
        else { const hp = { 1: 0, 2: 0 }; for (const p of this.players.values()) if (p.s.alive) hp[p.s.team] += 1000 + p.s.hp + p.s.sh; this.endRound(hp[1] === hp[2] ? 0 : hp[1] > hp[2] ? 1 : 2, 'time'); }
      }
    } else if (ph === 'end' && t >= this.phaseEnd) {
      if (this.score[1] >= this.opt.win || this.score[2] >= this.opt.win) this.finish(); else this.nextRound();
    }
  }

  // ---------------------------------------------------------------- output
  scoreRows() {
    return [...this.players.values()].map((p) => [p.id, p.name, p.tm, p.s.agent, p.bot ? 1 : 0, p.k, p.d, p.a, p.cr, p.s.c3, p.s.w1 || p.s.w2, p.s.sh, Math.round(p.dmg), p.hs, p.mvp, p.ping, p.plants, p.defuses, p.ready ? 1 : 0]);
  }
  flags(p, view) {
    const s = p.s, t = this.time, foe = view.s.team !== s.team;
    return (s.alive ? 1 : 0) | (s.cr > 0.5 ? 2 : 0) | (s.gnd ? 4 : 0) | (s.relT > 0 ? 8 : 0) | (s.zoom ? 16 : 0) | (s.act ? 32 : 0) | (s.cloakT > 0 ? 64 : 0) | (t < p.blind ? 128 : 0) | (s.concT > 0 ? 256 : 0) |
      (foe && t < p.spot && (p.spotBy === view.s.team) ? 512 : 0) | (foe && t < p.revealed ? 1024 : 0) | (s.charge && (!foe) ? 2048 : 0) | (s.stimT > 0 ? 8192 : 0) | (s.odT > 0 ? 16384 : 0) | (s.supT > 0 ? 32768 : 0) | (p.reviving ? 65536 : 0);
  }
  snapshot(v) {
    const list = [];
    for (const p of this.players.values()) {
      const s = p.s, mate = s.team === v.s.team;
      if (p === v && s.alive) continue;
      const it = s.slot <= 3 ? (curWeapon(s) || { idx: 0 }).idx : s.slot === 4 ? 50 : 56 + s.slot - 1;
      list.push([s.id, Math.round(s.x * 100), Math.round(s.y * 100), Math.round(s.z * 100), Math.round(wrap(s.yaw) * 1000), Math.round(s.pitch * 1000), this.flags(p, v), it, mate || !v.s.alive ? Math.ceil(s.hp) : 0]);
    }
    const t = this.time;
    return ['s', Math.round(t * 1000), v.ack, packPS(v.s), list, (t < v.dark ? 1 : 0) | (t < v.jam ? 2 : 0) | (v.s.odT > 0 ? 4 : 0) | (t < v.revealed ? 8 : 0), v.cr];
  }
  /** Everything needed by someone who joins or reconnects mid-match. */
  fullState(v) {
    const a = this.abil, t = this.time;
    return {
      t: 'full', map: this.map.id, mode: this.modeId, you: v.id, team: v.s.team, time: Math.round(t * 1000), ps: packPS(v.s), agent: v.s.agent, yaw: r3(v.s.yaw),
      st: this.stateMsg(), rows: this.scoreRows(), items: this.items.map((i) => ['item', i.id, i.kind, i.wid || 0, r2(i.x), r2(i.y), r2(i.z)]),
      walls: this.world.dyn.filter((w) => w.info).map((w) => w.info),
      gads: a.gadgets.map((g) => ['gad', g.id, g.type, r2(g.x), r2(g.y), r2(g.z), r3(g.yaw), g.team, g.own]),
      zones: a.zones.map((q) => (q.type === 'smoke' ? ['smoke', q.id, r2(q.x), r2(q.y), r2(q.z), q.r, 0, r2(q.until - t), 'dust', q.team] : q.type === 'curtain' ? ['curtain', q.id, r2(q.x), r2(q.y), r2(q.z), r3(Math.atan2(-q.dx, -q.dz)), q.len, q.h, r2(q.until - t), q.team] : ['zone', q.id, q.type, r2(q.x), r2(q.y), r2(q.z), q.r, r2(q.until - t), q.team])),
    };
  }

  /** Run one tick and push network messages. */
  update() {
    this.step();
    const evs = this.events; this.events = [];
    if (this.sbDirty && this.time > this.sbNext) { this.sbDirty = false; this.sbNext = this.time + 0.2; evs.push(['sb', this.scoreRows()]); }
    let shared = null;
    for (const p of this.players.values()) {
      if (!p.conn) { p.ev.length = 0; continue; }
      if (p.ev.length) { p.conn(JSON.stringify(['e', evs.concat(p.ev)])); p.ev = []; } else if (evs.length) p.conn(shared || (shared = JSON.stringify(['e', evs])));
      if (this.tick % 2 === 0) p.conn(JSON.stringify(this.snapshot(p)));
    }
  }
}
export { TICK, spreadOf, R_BODY };
