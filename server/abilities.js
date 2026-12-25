// Server side of every agent ability: projectiles, zones, gadgets, walls and ultimates.

import { DT, eyeY, throwVel, projStep, placement, abilityOf, hitZones } from '../shared/sim.js';
import { ABILITY } from '../shared/agents.js';
import { dirFrom, wrap, DEG, r2, r3 } from '../shared/math.js';
import { makeSolid, rotBoxPts, F_SIGHT, F_SHOT, F_ALL, F_DRAW, F_BAKE } from '../shared/world.js';

const PROJ_OPT = {
  stoneskipper: { bounce: 0.86, fric: 0.97, grav: 0.7 },
  sonardart: { stick: true, grav: 0.35 },
  snowstorm: { stick: true }, greasefire: { stick: true }, silksnare: { stick: true }, briar: { stick: true },
};

export class Abilities {
  constructor(match) {
    this.m = match;
    this.nextId = 1;
    this.reset();
  }

  /** Clear everything between rounds. */
  reset() {
    this.projs = []; this.zones = []; this.gadgets = []; this.pending = [];
    this.m.env.zones = this.zones; this.m.env.pads = [];
    for (const s of [...this.m.world.dyn]) if (s.tag === 'wall') this.m.world.removeDyn(s);
  }

  later(t, fn) { this.pending.push({ t, fn }); }

  // ---------------------------------------------------------------- casting
  /** Checked before a charge is spent, so failed casts are free. */
  canCast(p, k) {
    const ab = abilityOf(p.s, k);
    if (ab.kind === 'place' || ab.kind === 'target') return placement(p.s, ab, this.m.env).ok;
    if (ab.id === 'salve') return !!this.salveTarget(p, ab) || p.s.hp < 100;
    if (ab.id === 'secondbloom') return !!this.reviveTarget(p, ab);
    return true;
  }

  salveTarget(p, ab) {
    let best = null, bd = 0.16;
    for (const o of this.m.players.values()) {
      if (o === p || o.s.team !== p.s.team || !o.s.alive || o.s.hp >= 100) continue;
      const dx = o.s.x - p.s.x, dz = o.s.z - p.s.z, d = Math.hypot(dx, dz);
      if (d > ab.p.range) continue;
      const a = Math.abs(wrap(Math.atan2(-dx, -dz) - p.s.yaw));
      if (a < Math.max(bd, 0.7 / Math.max(1, d)) && this.m.world.clear(p.s.x, eyeY(p.s), p.s.z, o.s.x, o.s.y + 1.2, o.s.z, F_SHOT)) { bd = a; best = o; }
    }
    return best;
  }
  reviveTarget(p, ab) {
    let best = null, bd = ab.p.range;
    for (const o of this.m.players.values()) {
      if (o.s.team !== p.s.team || o.s.alive || !o.corpse) continue;
      const d = Math.hypot(o.corpse.x - p.s.x, o.corpse.z - p.s.z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  cast(p, k, alt) {
    const m = this.m, s = p.s, ab = abilityOf(s, k);
    p.st.casts++;
    m.ev(['cast', s.id, k, r2(s.x), r2(eyeY(s)), r2(s.z)]);
    if (k === 3) m.noise(p, 30);
    if (ab.kind === 'throw') {
      const v = throwVel(s, ab, alt);
      const pr = { id: this.nextId++, ab, own: s.id, team: s.team, t: 0, rest: 0, ...v, opt: PROJ_OPT[ab.id] || {}, wid: s.w1 || s.w2 };
      this.projs.push(pr);
      m.ev(['proj', pr.id, ab.id, s.id, r3(v.x), r3(v.y), r3(v.z), r3(v.vx), r3(v.vy), r3(v.vz)]);
      return;
    }
    if (ab.kind === 'place' || ab.kind === 'target') {
      const pl = placement(s, ab, m.env);
      if (ab.id === 'dustveil') this.smoke(pl.x, pl.y, pl.z, ab.p.r, ab.p.dur, s, 0.55, 'dust');
      else if (ab.id === 'deadchannel') this.curtain(pl.x, pl.y, pl.z, s.yaw, ab, s);
      else if (ab.id === 'bulwark') this.bulwark(pl, ab, s);
      else this.gadget(ab, pl, s);
      return;
    }
    if (ab.kind === 'aim') { this.wave(p, ab); return; }
    this['do_' + ab.id] && this['do_' + ab.id](p, ab);
  }

  // ---------------------------------------------------------------- instants
  do_salve(p, ab) {
    const t = this.salveTarget(p, ab) || p, amt = t === p ? ab.p.self : ab.p.heal;
    t.heals.push({ left: amt, rate: amt / ab.p.dur, by: p.s.id });
    this.m.ev(['heal', p.s.id, t.s.id, ab.p.dur]);
    if (t !== p) p.st.assistFx = 1;
  }
  do_sugarrush(p, ab) { p.heals.push({ left: ab.p.heal, rate: ab.p.heal / 2, by: p.s.id }); }
  do_lightsout(p, ab) {
    for (const o of this.m.players.values()) if (o.s.team !== p.s.team) o.dark = this.m.time + ab.p.dur;
    this.m.ev(['lights', p.s.team, ab.p.dur]);
  }
  do_offair(p, ab) {
    this.m.ev(['pulse', p.s.id, r2(p.s.x), r2(p.s.y + 1), r2(p.s.z), ab.p.r]);
    this.later(0.35, () => {
      for (const o of this.enemies(p.s.team)) {
        if (Math.hypot(o.s.x - p.s.x, o.s.z - p.s.z) > ab.p.r) continue;
        o.s.supT = ab.p.dur; o.jam = this.m.time + ab.p.dur;
        if (o.s.slot >= 5) o.s.slot = o.s.last;
        this.m.assist(o, p); this.m.ev(['sup', o.s.id, ab.p.dur]);
      }
      for (const g of [...this.gadgets]) if (g.team !== p.s.team && Math.hypot(g.x - p.s.x, g.z - p.s.z) < ab.p.r) this.killGadget(g);
    });
  }
  do_encore(p, ab) {
    for (let i = 0; i < ab.p.waves; i++) this.later(0.6 + i * ab.p.gap, () => {
      this.m.ev(['wave', p.s.id, i]);
      for (const o of this.enemies(p.s.team)) this.reveal(o, ab.p.rev, p);
    });
  }
  do_secondbloom(p, ab) {
    const t = this.reviveTarget(p, ab);
    if (!t) return;
    const c = t.corpse;
    this.m.ev(['revive', p.s.id, t.s.id, r2(c.x), r2(c.y), r2(c.z)]);
    t.reviving = 1;
    this.later(1.6, () => { t.reviving = 0; if (!t.s.alive && this.m.roundActive()) this.m.revive(t, c, ab.p.hp); });
  }

  // ---------------------------------------------------------------- effects
  enemies(team) { const out = []; for (const o of this.m.players.values()) if (o.s.alive && o.s.team !== team) out.push(o); return out; }

  reveal(o, dur, by) {
    o.revealed = Math.max(o.revealed, this.m.time + dur);
    if (by) this.m.assist(o, by);
  }

  /** Ground effect: fire, briar, silk, cement. */
  zone(type, x, y, z, r, dur, own, extra = {}) {
    const g = this.m.world.groundAt(x, z, y + 0.3, 0.4, 0.1);
    const q = { id: this.nextId++, type, x, y: g > -9 ? g : y, z, r, until: this.m.time + dur, team: own.team, own: own.id, tick: 0, ...extra };
    this.zones.push(q);
    this.m.ev(['zone', q.id, type, r2(q.x), r2(q.y), r2(q.z), r, dur, own.team]);
    return q;
  }
  smoke(x, y, z, r, dur, own, delay, look) {
    const q = { id: this.nextId++, type: 'smoke', x, y: y + r * 0.42, z, r, from: this.m.time + delay, until: this.m.time + delay + dur, team: own.team, own: own.id };
    this.zones.push(q);
    this.m.ev(['smoke', q.id, r2(q.x), r2(q.y), r2(q.z), r, delay, dur, look, own.team]);
  }
  curtain(x, y, z, yaw, ab, own) {
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw), L = ab.p.len;
    const q = { id: this.nextId++, type: 'curtain', x, y, z, dx, dz, len: L, h: ab.p.h, from: this.m.time + 0.5, until: this.m.time + 0.5 + ab.p.dur, team: own.team, own: own.id };
    this.zones.push(q);
    this.m.ev(['curtain', q.id, r2(x), r2(y), r2(z), r3(yaw), L, ab.p.h, ab.p.dur, own.team]);
  }

  /** Does smoke or a curtain cut the line between two points? */
  smoked(ax, ay, az, bx, by, bz) {
    const t = this.m.time;
    for (const q of this.zones) {
      if (q.type === 'smoke') {
        if (t < q.from) continue;
        const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz || 1;
        let k = ((q.x - ax) * dx + (q.y - ay) * dy + (q.z - az) * dz) / l2; k = k < 0 ? 0 : k > 1 ? 1 : k;
        const px = ax + dx * k - q.x, py = ay + dy * k - q.y, pz = az + dz * k - q.z;
        if (px * px + py * py + pz * pz < q.r * q.r * 0.9) return true;
      } else if (q.type === 'curtain') {
        if (t < q.from) continue;
        const nx = -q.dz, nz = q.dx, da = (ax - q.x) * nx + (az - q.z) * nz, db = (bx - q.x) * nx + (bz - q.z) * nz;
        if (da * db >= 0) continue;
        const k = da / (da - db), cx = ax + (bx - ax) * k, cz = az + (bz - az) * k, cy = ay + (by - ay) * k;
        const u = (cx - q.x) * q.dx + (cz - q.z) * q.dz;
        if (Math.abs(u) < q.len / 2 && cy < q.y + q.h) return true;
      }
    }
    return false;
  }

  flash(x, y, z, ab, own) {
    this.m.ev(['flash', r2(x), r2(y), r2(z), ab.p.dur]);
    this.m.noise({ s: { x, y, z, team: own.team, id: own.id } }, 22);
    for (const o of this.m.players.values()) {
      if (!o.s.alive) continue;
      const ex = o.s.x, ey = eyeY(o.s), ez = o.s.z, dx = x - ex, dy = y - ey, dz = z - ez, d = Math.hypot(dx, dy, dz);
      if (d > ab.p.r || !this.m.world.clear(ex, ey, ez, x, y, z, F_SIGHT) || this.smoked(ex, ey, ez, x, y, z)) continue;
      const f = dirFrom(o.s.yaw, o.s.pitch), c = (f.x * dx + f.y * dy + f.z * dz) / (d || 1);
      let k = c > 0.72 ? 1 : c > 0.3 ? 0.62 : c > -0.1 ? 0.25 : 0;
      if (o.s.id === own.id) k *= 0.55; else if (o.s.team === own.team) k *= 0.8;
      if (!k) continue;
      const dur = ab.p.dur * k * (d > 20 ? 0.8 : 1);
      o.blind = Math.max(o.blind, this.m.time + dur);
      this.m.to(o, ['blind', r2(dur)]);
      this.m.ev(['blinded', o.s.id, r2(dur)]);
      const by = this.m.players.get(own.id); if (by && o.s.team !== own.team) this.m.assist(o, by);
    }
  }
  concuss(o, dur, own) {
    o.s.concT = Math.max(o.s.concT, dur); o.s.zoom = 0;
    this.m.ev(['conc', o.s.id, r2(dur)]);
    const by = this.m.players.get(own); if (by && by.s.team !== o.s.team) this.m.assist(o, by);
  }
  explode(x, y, z, r, dmg, own, kind) {
    this.m.ev(['boom', r2(x), r2(y), r2(z), r, kind]);
    this.m.noise({ s: { x, y, z, team: own.team, id: own.id } }, 34);
    const by = this.m.players.get(own.id);
    for (const o of this.m.players.values()) {
      if (!o.s.alive || (o.s.team === own.team && o.s.id !== own.id)) continue;
      const cy = o.s.y + 0.9, d = Math.hypot(o.s.x - x, cy - y, o.s.z - z);
      if (d > r + 0.3) continue;
      if (!this.m.world.clear(x, y + 0.25, z, o.s.x, cy, o.s.z, F_SHOT) && !this.m.world.clear(x, y + 0.25, z, o.s.x, o.s.y + 1.5, o.s.z, F_SHOT)) continue;
      const k = 1 - 0.62 * Math.min(1, Math.max(0, d - 0.8) / r);
      this.m.damage(o, by, dmg * k * (o.s.id === own.id ? 0.5 : 1), { ab: kind });
    }
    for (const g of [...this.gadgets]) if (g.team !== own.team && Math.hypot(g.x - x, g.z - z) < r) this.hurtGadget(g, dmg, by);
    for (const w of [...this.m.world.dyn]) if (w.tag === 'wall' && w.wteam !== own.team && Math.hypot((w.minX + w.maxX) / 2 - x, (w.minZ + w.maxZ) / 2 - z) < r) this.hurtWall(w, dmg);
  }

  // ---------------------------------------------------------------- shockwaves
  wave(p, ab) {
    const s = p.s, dx = -Math.sin(s.yaw), dz = -Math.cos(s.yaw), hit = new Set();
    const w = { x: s.x, z: s.z, y: s.y, dx, dz, d: 1, ab, own: s.id, team: s.team, hit };
    this.m.ev(['shock', ab.id, r2(s.x), r2(s.y), r2(s.z), r3(s.yaw), ab.p.len, ab.p.w, ab.p.speed, s.team]);
    this.m.noise(p, 30);
    const step = () => {
      w.d += ab.p.speed * DT * 2;
      for (const o of this.enemies(w.team)) {
        if (hit.has(o.s.id)) continue;
        const rx = o.s.x - w.x, rz = o.s.z - w.z, along = rx * dx + rz * dz, side = Math.abs(-rx * dz + rz * dx);
        const half = (ab.p.w / 2) * (ab.id === 'landslide' ? 0.35 + 0.65 * Math.min(1, along / 16) : 1);
        if (along > 0 && along < w.d && along > w.d - 4 && side < half && Math.abs(o.s.y - w.y) < 4.5) {
          hit.add(o.s.id); this.concuss(o, ab.p.dur, w.own);
          if (ab.p.knock && o.s.gnd) { o.s.vy = ab.p.knock; o.s.gnd = 0; }
        }
      }
      if (w.d < ab.p.len) this.later(DT * 2, step);
    };
    this.later(0.25, step);
  }

  // ---------------------------------------------------------------- gadgets
  gadget(ab, pl, s) {
    const m = this.m, g = {
      id: this.nextId++, ab, type: ab.id, x: pl.x, y: pl.y, z: pl.z, yaw: s.yaw, team: s.team, own: s.id,
      hp: ab.p.hp || 1, max: ab.p.hp || 1, born: m.time, armed: m.time + (ab.id === 'nailsentry' ? 0.9 : ab.id === 'keystone' ? 0.5 : 1.0), next: 0, aim: s.yaw, burst: 0,
      until: ab.p.life ? m.time + ab.p.life : ab.p.dur ? m.time + ab.p.dur : Infinity,
    };
    if (ab.id === 'quickset' || ab.id === 'seedmine') g.until = Infinity;
    if (ab.id === 'springboard') m.env.pads.push({ x: g.x, y: g.y, z: g.z, r: ab.p.r, v: ab.p.v, id: g.id });
    this.gadgets.push(g);
    m.ev(['gad', g.id, g.type, r2(g.x), r2(g.y), r2(g.z), r3(g.yaw), g.team, g.own]);
  }
  killGadget(g, quiet) {
    const i = this.gadgets.indexOf(g); if (i < 0) return;
    this.gadgets.splice(i, 1);
    this.m.env.pads = this.m.env.pads.filter((p) => p.id !== g.id);
    this.m.ev(['gadx', g.id, quiet ? 1 : 0]);
  }
  hurtGadget(g, dmg, by) {
    g.hp -= dmg;
    this.m.ev(['gadh', g.id, r2(Math.max(0, g.hp / g.max))]);
    if (g.hp <= 0) { this.killGadget(g); if (by && by.s.team !== g.team) this.m.to(by, ['hitgad', 1]); } else if (by) this.m.to(by, ['hitgad', 0]);
  }
  /** Nearest gadget along a bullet path. */
  rayGadget(ox, oy, oz, dx, dy, dz, maxT, team) {
    let best = null;
    for (const g of this.gadgets) {
      if (g.team === team) continue;
      const r = g.type === 'nailsentry' ? 0.42 : g.type === 'keystone' ? 0.5 : 0.3, cy = g.y + (g.type === 'nailsentry' ? 0.5 : g.type === 'keystone' ? 0.8 : 0.16);
      const ax = g.x - ox, ay = cy - oy, az = g.z - oz, t = ax * dx + ay * dy + az * dz;
      if (t < 0 || t > maxT) continue;
      if ((ax - dx * t) ** 2 + (ay - dy * t) ** 2 + (az - dz * t) ** 2 < r * r && (!best || t < best.t)) best = { t, g };
    }
    return best;
  }

  bulwark(pl, ab, s) {
    const n = ab.p.seg, w = ab.p.segW, rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw), ids = [];
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * w, x = pl.x + rx * o, z = pl.z + rz * o;
      const g = this.m.world.groundAt(x, z, pl.y + 0.5, 0.5, 0.1), y = g > -9 ? g : pl.y;
      const wall = makeSolid(rotBoxPts(x, z, w - 0.02, 0.5, -s.yaw), y - 0.3, y + ab.p.h, { mat: 'brick', flags: F_ALL & ~(F_DRAW | F_BAKE), pen: 9 });
      wall.tag = 'wall'; wall.wid = this.nextId++; wall.hp = ab.p.hp; wall.max = ab.p.hp; wall.wteam = s.team; wall.until = this.m.time + ab.p.life;
      this.m.world.addDyn(wall);
      // shove anyone standing inside out of the bricks
      for (const o2 of this.m.players.values()) if (o2.s.alive && Math.abs(o2.s.y - y) < 2) { const q = { x: o2.s.x, z: o2.s.z, cx: 0, cz: 0, onHit: null }; if (this.m.world.pushOut(q, o2.s.y, 1.7, 0.37, 0.4)) { o2.s.x = q.x; o2.s.z = q.z; } }
      wall.info = ['wall', [[wall.wid, r2(x), r2(y), r2(z)]], r3(s.yaw), w, ab.p.h, s.team]; ids.push(wall.info[1][0]);
    }
    this.m.ev(['wall', ids, r3(s.yaw), w, ab.p.h, s.team]);
  }
  hurtWall(w, dmg) {
    w.hp -= dmg;
    if (w.hp <= 0) { this.m.world.removeDyn(w); this.m.ev(['wallx', w.wid]); } else this.m.ev(['wallh', w.wid, r2(w.hp / w.max)]);
  }

  // ---------------------------------------------------------------- projectiles
  land(p) {
    const ab = p.ab, own = { id: p.own, team: p.team }, m = this.m;
    switch (ab.id) {
      case 'greasefire': this.zone('fire', p.x, p.y, p.z, ab.p.r, ab.p.dur, own, { dps: ab.p.dps }); break;
      case 'silksnare': this.zone('silk', p.x, p.y, p.z, ab.p.r, ab.p.dur, own, { slow: ab.p.slow }); break;
      case 'briar': this.zone('briar', p.x, p.y, p.z, ab.p.r, ab.p.dur, own, { slow: ab.p.slow, dps: ab.p.dps, foe: 1 }); break;
      case 'snowstorm': { const g = m.world.groundAt(p.x, p.z, p.y + 0.2, 0.3, 0.1); this.smoke(p.x, g > -9 ? Math.max(g, p.y - 1.5) : p.y, p.z, ab.p.r, ab.p.dur, own, 0.1, 'snow'); break; }
      case 'flashpan': case 'spark': this.flash(p.x, p.y + 0.1, p.z, ab, own); break;
      case 'bassdrop':
        m.ev(['bass', r2(p.x), r2(p.y), r2(p.z), ab.p.r]); m.noise({ s: { ...p, id: p.own } }, 24);
        for (const o of m.players.values()) { if (!o.s.alive) continue; const d = Math.hypot(o.s.x - p.x, o.s.z - p.z); if (d < ab.p.r && Math.abs(o.s.y - p.y) < 3 && (o.s.team !== p.team || o.s.id === p.own)) this.concuss(o, ab.p.dur * (o.s.id === p.own ? 0.5 : 1), p.own); }
        break;
      case 'cinder': for (let i = 0; i < ab.p.hits; i++) this.later(i * ab.p.gap, () => this.explode(p.x, p.y + 0.1, p.z, ab.p.r, ab.p.dmg, own, 'cinder')); break;
      case 'stoneskipper': this.explode(p.x, p.y, p.z, ab.p.r, ab.p.dmg, own, 'stoneskipper'); break;
      case 'racket': {
        const n = Math.round(ab.p.dur / 0.5);
        for (let i = 0; i < n; i++) this.later(i * 0.5 + Math.random() * 0.2, () => { m.ev(['fake', r2(p.x), r2(p.y), r2(p.z), p.wid, p.team]); m.noise({ s: { x: p.x, y: p.y, z: p.z, team: p.team, id: p.own } }, 40); });
        break;
      }
      case 'sonardart': {
        const by = m.players.get(p.own);
        for (let i = 0; i < ab.p.pulses; i++) this.later(0.5 + i * ab.p.gap, () => {
          if (p.dead) return;
          m.ev(['ping', r2(p.x), r2(p.y), r2(p.z), ab.p.r, p.team]);
          const px = p.x + (p.nx || 0) * 0.3, py = p.y + (p.ny || 0) * 0.3, pz = p.z + (p.nz || 0) * 0.3;
          for (const o of this.enemies(p.team)) if (Math.hypot(o.s.x - p.x, o.s.y - p.y, o.s.z - p.z) < ab.p.r && m.world.clear(px, py, pz, o.s.x, o.s.y + 1.3, o.s.z, F_SIGHT)) this.reveal(o, 1.4, by);
        });
        this.later(0.6 + ab.p.pulses * ab.p.gap, () => m.ev(['projx', p.id]));
        return true;
      }
      default:
    }
    return false;
  }

  tick() {
    const m = this.m, t = m.time;
    if (this.pending.length) {
      for (const q of this.pending) q.t -= DT;
      const due = this.pending.filter((q) => q.t <= 0);
      if (due.length) { this.pending = this.pending.filter((q) => q.t > 0); for (const q of due) q.fn(); }
    }
    // projectiles
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i], ab = p.ab;
      p.t += DT;
      let end = false;
      if (!p.rest) {
        const r = projStep(p, m.world, DT, p.opt);
        if (r === 1) m.ev(['bnc', p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.vx), r2(p.vy), r2(p.vz)]);
        if (r === 2) { p.rest = 1; if (p.opt.stick) end = true; }
      }
      if (ab.id === 'stoneskipper') {
        if (p.rest || p.t > 3) end = true;
        else for (const o of this.enemies(p.team)) if (Math.hypot(o.s.x - p.x, o.s.y + 1 - p.y, o.s.z - p.z) < 1.5) { end = true; break; }
      } else if (ab.p.fuse) { p.fz = (p.fz || 0) + DT; if (ab.id === 'flashpan' || ab.id === 'spark' ? p.fz >= ab.p.fuse : p.rest ? (p.rt = (p.rt || 0) + DT) >= ab.p.fuse * 0.6 : p.t > 3) end = true; }
      else if (ab.id === 'racket' && (p.rest || p.t > 2)) end = true;
      if (p.y < -15) end = true;
      if (end) {
        this.projs.splice(i, 1);
        const keep = this.land(p);
        m.ev([keep ? 'stick' : 'projx', p.id, r2(p.x), r2(p.y), r2(p.z)]);
      }
    }
    // zones
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const q = this.zones[i];
      if (t >= q.until) { this.zones.splice(i, 1); m.ev(['zonex', q.id]); continue; }
      if (!q.dps) continue;
      q.tick += DT;
      if (q.tick < 0.25) continue;
      q.tick -= 0.25;
      for (const o of m.players.values()) {
        if (!o.s.alive || (o.s.team === q.team && (q.foe || o.s.id !== q.own))) continue;
        if (Math.hypot(o.s.x - q.x, o.s.z - q.z) < q.r && Math.abs(o.s.y - q.y) < 1.6) m.damage(o, m.players.get(q.own), q.dps * 0.25 * (o.s.id === q.own ? 0.6 : 1), { ab: q.type, dot: 1 });
      }
    }
    // walls run out of time
    for (const w of [...m.world.dyn]) if (w.tag === 'wall' && t > w.until) { m.world.removeDyn(w); m.ev(['wallx', w.wid]); }
    // gadgets
    for (const g of [...this.gadgets]) {
      if (t > g.until) { this.killGadget(g, 1); continue; }
      if (t < g.armed) continue;
      const by = m.players.get(g.own), P = g.ab.p;
      if (g.type === 'quickset' || g.type === 'seedmine') {
        for (const o of this.enemies(g.team)) {
          if (Math.hypot(o.s.x - g.x, o.s.z - g.z) > P.trig || Math.abs(o.s.y - g.y) > 1.6) continue;
          this.killGadget(g, 1);
          if (g.type === 'seedmine') { m.ev(['trap', g.type, r2(g.x), r2(g.y), r2(g.z), g.team]); this.later(0.35, () => { this.explode(g.x, g.y + 0.3, g.z, P.r, P.dmg, { id: g.own, team: g.team }, 'seedmine'); if (o.s.alive) this.reveal(o, 1.5, by); }); }
          else { m.ev(['trap', g.type, r2(g.x), r2(g.y), r2(g.z), g.team]); this.zone('cement', g.x, g.y, g.z, P.r, P.dur, { id: g.own, team: g.team }, { slow: P.slow }); this.reveal(o, 2.5, by); }
          break;
        }
      } else if (g.type === 'metronome') {
        if (t < g.next) continue;
        g.next = t + 1; let any = false;
        for (const o of this.enemies(g.team)) if (Math.hypot(o.s.x - g.x, o.s.z - g.z) < P.r && Math.abs(o.s.y - g.y) < 3 && !o.s.cloakT) { this.reveal(o, 1.1, by); any = true; }
        m.ev(['tick', g.id, any ? 1 : 0]);
      } else if (g.type === 'keystone') {
        if (t < g.next) continue;
        g.next = t + 0.5;
        for (const o of m.players.values()) if (o.s.alive && o.s.team === g.team && Math.hypot(o.s.x - g.x, o.s.z - g.z) < P.r) o.s.sh = Math.min(P.sh, o.s.sh + 6);
      } else if (g.type === 'nailsentry') this.sentry(g, P, by);
    }
  }

  sentry(g, P, by) {
    const m = this.m, t = m.time, ey = g.y + 0.62;
    if (t >= (g.scan || 0)) {
      g.scan = t + 0.12; g.tgt = null; let bd = P.see;
      for (const o of this.enemies(g.team)) {
        if (o.s.cloakT > 0) continue;
        const dx = o.s.x - g.x, dz = o.s.z - g.z, d = Math.hypot(dx, dz);
        if (d > bd || Math.abs(wrap(Math.atan2(-dx, -dz) - g.yaw)) > (P.fov / 2) * DEG) continue;
        const ty = o.s.y + 1.0;
        if (m.world.clear(g.x, ey, g.z, o.s.x, ty, o.s.z, F_SIGHT) && !this.smoked(g.x, ey, g.z, o.s.x, ty, o.s.z)) { bd = d; g.tgt = o; }
      }
      if (!g.tgt) g.lock = 0;
    }
    if (!g.tgt || !g.tgt.s.alive) return;
    const o = g.tgt, want = Math.atan2(-(o.s.x - g.x), -(o.s.z - g.z)), da = wrap(want - g.aim), mv = 4.2 * DT;
    g.aim += Math.max(-mv, Math.min(mv, da));
    if (Math.abs(da) > 0.12) return;
    if (!g.lock) { g.lock = t + 0.35; m.ev(['turret', g.id, r3(want), 0]); m.assist(o, by); }
    if (t < g.lock || t < g.next) return;
    g.next = t + 1 / P.rps;
    const d = Math.hypot(o.s.x - g.x, o.s.z - g.z), z = hitZones(o.s), hit = Math.random() < 0.82 - d * 0.014;
    m.ev(['tfire', g.id, r3(g.aim), r2(o.s.x + (hit ? 0 : (Math.random() - 0.5) * 1.6)), r2(z.b1 - 0.15), r2(o.s.z + (hit ? 0 : (Math.random() - 0.5) * 1.6))]);
    if (hit) m.damage(o, by, P.dmg, { ab: 'nailsentry' });
  }
}
export { ABILITY };
