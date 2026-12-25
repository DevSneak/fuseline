// Bot brains. Each Bot produces the same input commands a human client would send,
// so bots obey exactly the same movement, recoil and ability rules as players.

import { BTN, DT, eyeY, curWeapon, abReady, abilityOf, inSite, throwVel, projStep, S_AB, DEFUSE_R } from '../shared/sim.js';
import { WEAPONS, WID } from '../shared/weapons.js';
import { AGENTS } from '../shared/agents.js';
import { wrap, clamp, yawTo, pitchTo, pick, shuffle } from '../shared/math.js';
import { F_SIGHT, F_SHOT } from '../shared/world.js';

export const SKILLS = {
  easy: { name: 'EASY', react: 0.62, err: 3.3, turn: 5, gain: 7, head: 0.1, comp: 0.25, fov: 0.85, hear: 0.6, abil: 0.4, cps: 3.6, move: 0.5 },
  normal: { name: 'NORMAL', react: 0.38, err: 2.0, turn: 7.5, gain: 10, head: 0.24, comp: 0.5, fov: 0.98, hear: 0.85, abil: 0.7, cps: 4.8, move: 0.8 },
  hard: { name: 'HARD', react: 0.24, err: 1.2, turn: 11, gain: 14, head: 0.42, comp: 0.75, fov: 1.05, hear: 1, abil: 0.9, cps: 6, move: 1 },
  expert: { name: 'EXPERT', react: 0.16, err: 0.7, turn: 16, gain: 18, head: 0.6, comp: 0.92, fov: 1.15, hear: 1.1, abil: 1, cps: 7, move: 1 },
};
export const BOT_NAMES = ['Biscuit', 'Turbo', 'Pickles', 'Gizmo', 'Waffle', 'Bolt', 'Nacho', 'Ziggy', 'Pretzel', 'Rocket', 'Mango', 'Domino', 'Sprocket', 'Tofu', 'Rusty', 'Comet', 'Noodle', 'Bandit', 'Pepper', 'Static'];

const R = Math.random;
const gauss = () => (R() + R() + R() - 1.5) / 0.75;
const TRAPS = new Set(['metronome', 'quickset', 'seedmine', 'nailsentry']);
const LOBS = new Set(['greasefire', 'cinder', 'briar', 'silksnare', 'bassdrop', 'flashpan', 'spark', 'snowstorm', 'sonardart', 'racket']);

export class Bot {
  constructor(m, p) {
    this.m = m; this.p = p; this.k = SKILLS[p.skill] || SKILLS.normal;
    this.seq = 0; this.seed = (R() * 1e6) | 0; this.off = p.id % 6;
    this.mem = new Map();
    this.style = R(); // personal taste: guns, aggression
    this.onSpawn(); this.ord = null;
  }

  newRound() { this.mem.clear(); this.ord = null; this.path = null; this.buyT = this.m.time + 0.6 + R() * 3.4; this.didBuy = false; this.castPlan = null; this.placed = 0; this.heard = null; }
  onSpawn() {
    const s = this.p.s;
    this.ay = s.yaw; this.ap = 0; this.path = null; this.pi = 0; this.target = null; this.stuckT = 0; this.lx = s.x; this.lz = s.z; this.lt = this.m.time;
    this.ex = this.ey = this.tx = this.ty = 0; this.errT = 0; this.burst = 0; this.pause = 0; this.strafe = 0; this.strafeT = 0; this.click = 0; this.castPlan = null; this.abT = this.m.time + 2 + R() * 3;
    this.arrived = false; this.look = null; this.sweep = R() * 6; this.jumpT = 0; this.avoidT = 0; this.goalKey = ''; this.lastHurt = -9; this.dummyT = 0; this.mem.clear();
  }
  onHurt(by) {
    this.lastHurt = this.m.time;
    const e = this.mem.get(by.id) || this._mem(by.id);
    if (!e.vis) { e.x = by.s.x + gauss() * 1.2; e.y = by.s.y; e.z = by.s.z + gauss() * 1.2; e.t = this.m.time; }
    // first reaction to being shot: get moving
    if (this.strafeT < this.m.time) { this.strafe = R() < 0.5 ? -1 : 1; this.strafeT = this.m.time + 0.3 + R() * 0.4; }
    if (this.p.s.act === 0 && R() < 0.5 * this.k.abil) this._panic();
  }
  _mem(id) { const e = { id, vis: false, since: 0, t: -99, x: 0, y: 0, z: 0, head: R() < this.k.head }; this.mem.set(id, e); return e; }

  order(o) {
    const key = JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 4) / 4 : v));
    if (this.ord && this.ord.key === key) return;
    this.ord = o; o.key = key; this.path = null; this.arrived = false; this.wp = 0; this.look = null;
  }

  // ---------------------------------------------------------------- senses
  sense() {
    const m = this.m, s = this.p.s, t = m.time, blind = t < this.p.blind, dark = t < this.p.dark;
    let best = null, bs = Infinity;
    for (const o of m.players.values()) {
      if (o.s.team === s.team) continue;
      let e = this.mem.get(o.id);
      if (!o.s.alive) { if (e) this.mem.delete(o.id); continue; }
      const dx = o.s.x - s.x, dz = o.s.z - s.z, d = Math.hypot(dx, dz);
      let vis = false;
      if (!blind && d < (dark ? 9 : 75) && !(o.s.cloakT > 0 && d > 4.5)) {
        const a = Math.abs(wrap(yawTo(dx, dz) - this.ay));
        if (a < this.k.fov || d < 2.2 || (e && e.vis && a < 1.7)) vis = m.canSee(s, o.s);
      }
      if (vis) {
        if (!e) e = this._mem(o.id);
        if (!e.vis) { e.since = t - (t - e.t < 1.2 ? this.k.react * 0.6 : 0); e.head = R() < this.k.head; }
        e.vis = true; e.x = o.s.x; e.y = o.s.y; e.z = o.s.z; e.t = t; e.vx = o.s.vx; e.vz = o.s.vz; e.o = o;
        m.brains[this.p.tm] && m.brains[this.p.tm].report(o);
        const sc = d * (e === this.target ? 0.7 : 1) * (o.s.act ? 0.5 : 1);
        if (sc < bs) { bs = sc; best = e; }
      } else if (e) {
        e.vis = false;
        if (t < o.revealed || (t < o.spot && R() < 0.3)) { e.x = o.s.x; e.y = o.s.y; e.z = o.s.z; e.t = t; }
        if (t - e.t > 7) this.mem.delete(o.id);
      } else if (t < o.revealed) { e = this._mem(o.id); e.x = o.s.x; e.y = o.s.y; e.z = o.s.z; e.t = t; }
    }
    this.target = best;
    if (!best) for (let i = m.noises.length - 1; i >= 0; i--) {
      const n = m.noises[i];
      if (t - n.t > 0.16) break;
      if (n.team === s.team) continue;
      const d = Math.hypot(n.x - s.x, n.z - s.z);
      if (d < n.r * this.k.hear) { this.heard = { x: n.x + gauss() * d * 0.07, y: n.y, z: n.z + gauss() * d * 0.07, t, d }; break; }
    }
  }

  // ---------------------------------------------------------------- main
  think() {
    const m = this.m, s = this.p.s, t = m.time, c = { seq: ++this.seq, btn: 0, yaw: this.ay, pitch: this.ap, sel: 0, rt: 0 };
    if (!s.alive || m.phase === 'over') return c;
    if (m.modeId === 'range') return this.dummy(c);
    if ((m.tick + this.off) % 6 === 0) this.sense();
    if (m.phase === 'buy') { if (!this.didBuy && t > this.buyT) { this.didBuy = true; this.shop(); this.p.ready = true; } }
    let mx = 0, mz = 0, walk = false, crouch = false;
    const w = curWeapon(s), tgt = this.target && this.target.o && this.target.o.s.alive ? this.target : null;
    const fighting = tgt && t - tgt.since > this.k.react * 0.4;

    if (!this.ord && !m.mode.rounds) this.order({ k: 'hunt', n: R() });
    // ---- where to go
    const mv = this.navigate();
    if (mv) { mx = mv[0]; mz = mv[1]; }
    let wantUse = false;
    const ord = this.ord;
    if (ord && ord.k === 'plant' && s.charge && inSite(m.env, s.x, s.z, s.y) && (this.arrived || t - (ord.t0 || (ord.t0 = t)) > 6) && !tgt && m.phase === 'live') { wantUse = true; mx = mz = 0; }
    if (ord && ord.k === 'defuse' && m.phase === 'planted') {
      const q = m.env.charge, d = Math.hypot(q.x - s.x, q.z - s.z), left = m.phaseEnd - t;
      if (d < DEFUSE_R - 0.25 && (!tgt || left < 8.2)) { wantUse = true; mx = mz = 0; }
    }

    // ---- where to look
    let dy = null, dp = 0, urgent = false;
    if (this.castPlan) {
      const cp = this.castPlan;
      if (t > cp.until || (tgt && fighting && cp.calm)) this.castPlan = null;
      else { dy = cp.yaw; dp = cp.pitch; urgent = true; }
    }
    if (!this.castPlan && tgt) {
      const o = tgt.o.s, d = Math.hypot(o.x - s.x, o.z - s.z), ty = tgt.head ? eyeY(o) + 0.01 : o.y + (o.cr > 0.5 ? 0.85 : 1.2);
      const lead = 0.03;
      dy = yawTo(o.x + o.vx * lead - s.x, o.z + o.vz * lead - s.z); dp = Math.atan2(ty - eyeY(s), d);
      // believable aim error that settles the longer we track someone
      if (t > this.errT) {
        this.errT = t + 0.18 + R() * 0.22;
        const on = clamp((t - tgt.since) / 1.1, 0, 1), lat = Math.abs((o.vx * (o.z - s.z) - o.vz * (o.x - s.x)) / (d * d + 1));
        const f = (this.k.err * Math.PI / 180) * (1 - 0.62 * on) * (1 + lat * 1.4 + (Math.hypot(s.vx, s.vz) > 2 ? 0.35 : 0)) * (d < 6 ? 1.5 : 1);
        this.tx = gauss() * f; this.ty = gauss() * f * 0.7;
      }
      this.ex += (this.tx - this.ex) * 0.16; this.ey += (this.ty - this.ey) * 0.16;
      dy += this.ex - s.py * this.k.comp; dp += this.ey - s.pp * this.k.comp;
      urgent = true;
    } else if (!this.castPlan) {
      const l = this.lookPoint(mx, mz);
      if (l) { dy = yawTo(l[0] - s.x, l[2] - s.z); dp = clamp(pitchTo(l[0] - s.x, l[1] - eyeY(s), l[2] - s.z), -0.7, 0.5); }
    }
    if (dy !== null) {
      if (t < this.p.blind) { dy = this.ay + Math.sin(t * 3 + this.seed) * 0.02; }
      const mt = (urgent ? this.k.turn : 4.6) * DT, g = (urgent ? this.k.gain : 6) * DT, a = wrap(dy - this.ay), b = dp - this.ap;
      this.ay = wrap(this.ay + clamp(a * g, -mt, mt)); this.ap = clamp(this.ap + clamp(b * g, -mt, mt), -1.4, 1.4);
    }
    c.yaw = this.ay; c.pitch = this.ap;

    // ---- casting
    if (this.castPlan) {
      const cp = this.castPlan, slot = S_AB + cp.k;
      if (cp.instant) { c.sel = slot; this.castPlan = null; }
      else if (s.slot !== slot) { if (!cp.sent || t - cp.sent > 0.5) { c.sel = slot; cp.sent = t; } }
      else if (s.eqT <= 0 && Math.abs(wrap(cp.yaw - this.ay)) < 0.05 && Math.abs(cp.pitch - this.ap) < 0.06) { if ((this.click ^= 1)) c.btn |= cp.alt ? BTN.ALT : BTN.FIRE; if (s.latch === 0) cp.shots = (cp.shots || 0) + 1; if ((cp.shots || 0) > (cp.n || 1) * 2 + 1) this.castPlan = null; }
      if (cp.stop) { mx *= 0.2; mz *= 0.2; }
    } else if (s.slot >= S_AB || (s.slot === 4 && !wantUse)) c.sel = s.w1 ? 1 : 2;
    else if (s.slot === 3) c.sel = s.w1 ? 1 : 2;
    else if (s.slot === 2 && s.w1 && (s.m1 > 0 || !tgt)) c.sel = 1;

    // ---- fighting
    if (tgt && !this.castPlan && w && !wantUse) {
      const o = tgt.o.s, d = Math.hypot(o.x - s.x, o.z - s.z), rdy = t - tgt.since > this.k.react;
      const close = d < 8.5, spray = w.cls === 'smg' || w.cls === 'shotgun', scoped = w.scope;
      if (t > this.strafeT) { this.strafeT = t + 0.28 + R() * 0.6; const r = R(); this.strafe = r < 0.36 ? -1 : r < 0.72 ? 1 : 0; if (R() > this.k.move) this.strafe = 0; }
      const nx = (o.x - s.x) / (d || 1), nz = (o.z - s.z) / (d || 1);
      let sx = -nz * this.strafe, sz = nx * this.strafe;
      const shooting = rdy && this.pause < t;
      if (shooting && !(close && spray)) { sx = sz = 0; } // plant the feet for accuracy
      if (w.cls === 'shotgun' && d > 9) { sx += nx; sz += nz; }
      if (s.hp < 35 && !close && this.style < 0.6) { sx -= nx * 0.8; sz -= nz * 0.8; }
      if (ord && ord.k === 'plant' && s.charge && d > 25) { /* keep going */ } else { mx = sx; mz = sz; }
      if (Math.hypot(mx, mz) > 0.1 && !m.nav.straight(s.x, s.y, s.z, s.x + mx * 0.9, s.y, s.z + mz * 0.9)) { mx = mz = 0; this.strafe *= -1; }
      if (shooting && d > 11 && this.style > 0.45) crouch = true;
      if (scoped && !s.zoom && s.eqT <= 0 && s.relT <= 0 && s.fireT <= 0.25 && d > 7) { if ((m.tick & 7) === 0) c.btn |= BTN.ALT; }
      if (rdy && s.relT <= 0) {
        const aimErr = Math.hypot(wrap(dy - this.ay) * Math.cos(this.ap), dp - this.ap), tol = Math.max(0.016, (close ? 0.5 : 0.3) / Math.max(d, 1));
        const slow = Math.hypot(s.vx, s.vz) < 2.2 || (close && spray) || d < 4.5;
        if (aimErr < tol && t > this.pause && slow && (!scoped || s.zoom || d < 7)) {
          if (w.auto) {
            c.btn |= BTN.FIRE;
            if (!close && s.rec >= (this.burstMax || 5)) { this.pause = t + 0.22 + R() * 0.22; this.burstMax = 3 + ((R() * 5) | 0); }
          } else if (t > this.click2 || this.click2 === undefined) { c.btn |= BTN.FIRE; this.click2 = t + Math.max(1 / w.rps, 1 / this.k.cps) * (0.85 + R() * 0.4); }
        }
      }
      const n = s.slot;
      if (n === 1 && s.m1 === 0 && s.m2 > 0 && d < 16 && s.relT <= 0) c.sel = 2;
    } else if (w && w.mag && !this.castPlan) {
      const n = s.slot, mag = s['m' + n];
      if (s.relT <= 0 && s['r' + n] > 0 && mag < w.mag * (this.recent(3) ? 0.3 : 0.75)) c.btn |= BTN.RELOAD;
      if (s.zoom && w.scope && !this.recent(3)) c.btn |= (m.tick & 7) === 0 ? BTN.ALT : 0;
      // pre-fire a spot where someone just hid, now and then
      const l = this.recent(0.9);
      if (l && s.eqT <= 0 && w.auto && this.k.head > 0.3 && this.style > 0.6 && Math.abs(wrap(yawTo(l.x - s.x, l.z - s.z) - this.ay)) < 0.08 && s.rec < 4 && mag > 8) c.btn |= BTN.FIRE;
    }
    if (!tgt && this.ord && this.ord.k === 'hold' && this.arrived && !wantUse) { crouch = (this.seed + Math.floor(t / 9)) % 3 === 0; }
    if (!tgt && !this.castPlan && t > this.abT && m.mode.abil && m.phase !== 'end') { this.abT = t + 0.5 + R() * 0.6; if (R() < this.k.abil) this.considerAbilities(); }

    // ---- turn a world direction into WASD relative to where we look
    const ml = Math.hypot(mx, mz);
    if (ml > 0.15 && !wantUse) {
      const sy = Math.sin(this.ay), cy = Math.cos(this.ay), f = (-sy * mx - cy * mz) / ml, r = (cy * mx - sy * mz) / ml;
      if (f > 0.38) c.btn |= BTN.F; else if (f < -0.38) c.btn |= BTN.B;
      if (r > 0.38) c.btn |= BTN.R; else if (r < -0.38) c.btn |= BTN.L;
      if (t - this.lt > 0.6) {
        const moved = Math.hypot(s.x - this.lx, s.z - this.lz);
        if (moved < 0.35 && m.phase !== 'buy') { this.stuckT += t - this.lt; if (this.stuckT > 0.5) { c.btn |= BTN.JUMP; } if (this.stuckT > 1.4) { this.path = null; this.stuckT = 0; this.seed = (R() * 1e6) | 0; this.nudge = [gauss(), gauss(), t + 0.5]; } } else this.stuckT = 0;
        this.lx = s.x; this.lz = s.z; this.lt = t;
      }
      if (this.ord && this.ord.quiet && !tgt) walk = true;
    } else { this.lt = t; this.lx = s.x; this.lz = s.z; this.stuckT = 0; }
    if (walk) c.btn |= BTN.WALK;
    if (crouch) c.btn |= BTN.CROUCH;
    if (wantUse) { c.btn = BTN.USE; c.sel = 0; }
    return c;
  }

  /** Most recent enemy memory newer than `age` seconds. */
  recent(age) { let b = null; for (const e of this.mem.values()) if (this.m.time - e.t < age && (!b || e.t > b.t)) b = e; return b; }

  /** Practice range targets: stroll side to side, never shoot. */
  dummy(c) {
    const s = this.p.s, t = this.m.time;
    if (t > this.dummyT) { this.dummyT = t + 0.8 + R() * 1.8; this.strafe = this.style < 0.35 ? 0 : [-1, 0, 1][(R() * 3) | 0]; if (R() < 0.3) this.ay = wrap(this.ay + gauss()); }
    const dx = Math.cos(this.ay) * this.strafe, dz = -Math.sin(this.ay) * this.strafe;
    if (this.strafe && this.m.nav.straight(s.x, s.y, s.z, s.x + dx, s.y, s.z + dz)) c.btn |= this.strafe > 0 ? BTN.R : BTN.L; else this.strafe *= -1;
    if (this.style > 0.8 && (t | 0) % 4 === 0) c.btn |= BTN.CROUCH;
    c.yaw = this.ay; return c;
  }

  // ---------------------------------------------------------------- movement
  goalOf() {
    const o = this.ord, m = this.m;
    if (!o) return null;
    if (o.k === 'route') { const q = o.pts[Math.min(this.wp || 0, o.pts.length - 1)]; return { x: q[0], z: q[1], y: 1, r: 2.2, wp: true }; }
    if (o.k === 'hold') return { x: o.x, y: o.y, z: o.z, r: 0.5 };
    if (o.k === 'go' || o.k === 'plant') return { x: o.x, y: o.y || 0, z: o.z, r: o.r || 0.7 };
    if (o.k === 'defuse') { const q = m.env.charge; return q ? { x: q.x, y: q.y, z: q.z, r: 0.9 } : null; }
    if (o.k === 'follow') { const q = m.players.get(o.id); if (!q || !q.s.alive) return null; const d = Math.hypot(q.s.x - this.p.s.x, q.s.z - this.p.s.z); return d < 3.2 ? { stop: 1 } : { x: q.s.x, y: q.s.y, z: q.s.z, r: 2.6, live: 1 }; }
    if (o.k === 'hunt') {
      const e = this.recent(6); if (e) return { x: e.x, y: e.y, z: e.z, r: 1.6, live: 1 };
      if (!o.x || this.arrived) { const h = this.heard && m.time - this.heard.t < 5 ? this.heard : null; if (h) { o.x = h.x; o.y = h.y; o.z = h.z; } else { const n = m.nav.randomNode(); o.x = m.nav.nx[n]; o.y = m.nav.ny[n]; o.z = m.nav.nz[n]; } this.arrived = false; this.path = null; }
      return { x: o.x, y: o.y, z: o.z, r: 1.4 };
    }
    return null;
  }

  navigate() {
    const m = this.m, s = this.p.s, nav = m.nav, t = m.time;
    if (this.nudge && t < this.nudge[2]) return this.nudge;
    const g = this.goalOf();
    if (!g || g.stop) return null;
    const d = Math.hypot(g.x - s.x, g.z - s.z);
    if (d < g.r && Math.abs((g.y || 0) - s.y) < 2.4 || (g.wp && d < g.r)) {
      if (g.wp && this.wp < this.ord.pts.length - 1) { this.wp++; this.path = null; return this.navigate(); }
      this.arrived = true; if (!g.live) { this.path = null; return null; }
    } else if (this.arrived && this.ord.k === 'hold' && d < 1.1) { this.path = null; return null; }
    else if (d > g.r * 1.6) this.arrived = false;
    const key = Math.round(g.x) + ',' + Math.round(g.z);
    if (!this.path || (g.live && t > this.repath) || (key !== this.goalKey && t > (this.repath || 0) - 0.6)) {
      if (this.failT && t < this.failT) return null;
      const a = nav.nearest(s.x, s.y, s.z, 2.5), b = nav.nearest(g.x, g.wp ? 0.6 : g.y, g.z, 5), sd = this.seed, br = m.brains[this.p.tm];
      const p = nav.path(a, b, (j) => { const h = ((nav.nx[j] / 5) | 0) * 7 + ((nav.nz[j] / 5) | 0) * 13 + sd; let c = ((h * 2654435761) >>> 28) * 0.02; if (br) for (const q of br.danger) if (Math.abs(q.x - nav.nx[j]) < 4 && Math.abs(q.z - nav.nz[j]) < 4) c += 0.5; for (const z of m.env.zones) if (z.dps && Math.abs(z.x - nav.nx[j]) < z.r && Math.abs(z.z - nav.nz[j]) < z.r) c += 4; return c; });
      this.goalKey = key; this.repath = t + 1 + R() * 0.5;
      if (!p) { this.failT = t + 1; this.path = null; return null; }
      this.path = nav.smooth(p); this.pi = 0; if (!this.path.length) this.path.push([g.x, g.y || s.y, g.z]);
    }
    let q = this.path[this.pi];
    while (q && Math.hypot(q[0] - s.x, q[2] - s.z) < (this.pi === this.path.length - 1 ? 0.3 : 0.55)) q = this.path[++this.pi];
    if (!q) { this.path = null; this.arrived = true; return null; }
    let dx = q[0] - s.x, dz = q[2] - s.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    for (const o of m.players.values()) { if (o === this.p || !o.s.alive || o.s.team !== s.team) continue; const ax = s.x - o.s.x, az = s.z - o.s.z, dd = Math.hypot(ax, az); if (dd < 1 && dd > 0.01) { dx += (ax / dd) * (1 - dd) * 0.9; dz += (az / dd) * (1 - dd) * 0.9; } }
    return [dx, dz];
  }

  lookPoint(mx, mz) {
    const m = this.m, s = this.p.s, t = m.time, e = this.recent(this.ord && this.ord.k === 'hold' ? 4 : 1.8);
    if (e) return [e.x, e.y + 1.4, e.z];
    if (this.heard && t - this.heard.t < 1.4 && this.heard.d < 17) return [this.heard.x, this.heard.y + 1.4, this.heard.z];
    const o = this.ord;
    if (o && o.k === 'hold' && this.arrived && o.look) { const a = Math.sin(t * 0.7 + this.sweep) * 0.12, dx = o.look[0] - s.x, dz = o.look[2] - s.z; return [s.x + dx * Math.cos(a) - dz * Math.sin(a), o.look[1], s.z + dx * Math.sin(a) + dz * Math.cos(a)]; }
    if (this.path && this.path.length) {
      let i = this.pi, left = 7, x = s.x, z = s.z, y = s.y;
      while (i < this.path.length) { const q = this.path[i], d = Math.hypot(q[0] - x, q[2] - z); if (d >= left) { const k = left / d; x += (q[0] - x) * k; z += (q[2] - z) * k; y += (q[1] - y) * k; left = 0; break; } left -= d; x = q[0]; y = q[1]; z = q[2]; i++; }
      if (Math.hypot(x - s.x, z - s.z) > 1.2) return [x, y + 1.5, z];
    }
    if (Math.hypot(mx, mz) > 0.2) return [s.x + mx * 6, eyeY(s), s.z + mz * 6];
    if (!this.look || t > this.lookT) { this.lookT = t + 1.6 + R() * 2.4; const a = this.ay + gauss() * 0.9; this.look = [s.x - Math.sin(a) * 8, eyeY(s), s.z - Math.cos(a) * 8]; }
    return this.look;
  }

  // ---------------------------------------------------------------- shop
  shop() {
    const m = this.m, p = this.p, s = p.s; if (!m.mode.econ) return;
    const has = s.w1, cr = p.cr, st = this.style, pistol = m.round === 1 || m.round === m.half + 1;
    const ab = () => { for (const k of shuffle([0, 1, 2])) { const a = AGENTS[s.agent].ab[k]; if (a.cost && p.cr - a.cost >= 0 && R() < 0.8) m.buy(p, 'b:' + k); } };
    if (pistol) { if (st < 0.4) m.buy(p, 'w:' + pick(['shim', 'stapler'])); else if (st < 0.7) m.buy(p, 'a:light'); ab(); return; }
    const poor = m.brains[p.tm].economy() < 2300;
    if (!has) {
      if (cr >= 5900 && st > 0.82) m.buy(p, 'w:auger');
      else if (cr >= 3500) m.buy(p, 'w:' + (st < 0.45 ? 'anvil' : st < 0.85 ? 'lathe' : pick(['plumb', 'caliper'])));
      else if (cr >= 2500 && !poor) m.buy(p, 'w:' + pick(['buzzsaw', 'caliper', 'buzzsaw', 'ratchet']));
      else if (cr >= 1900 && !poor) m.buy(p, 'w:' + pick(['zipper', 'sledge', 'awl', 'zipper']));
      else if (cr >= 700) m.buy(p, 'w:' + pick(['shim', 'stapler']));
    }
    if (p.cr >= 1000 && s.w1) m.buy(p, 'a:heavy'); else if (p.cr >= 400 && (s.w1 || !poor)) m.buy(p, 'a:light');
    if (p.cr > 200 && (s.w1 || !poor)) ab();
  }

  // ---------------------------------------------------------------- abilities
  slotOf(id) { return AGENTS[this.p.s.agent].ab.findIndex((a) => a.id === id); }
  plan(k, yaw, pitch, o = {}) {
    if (this.castPlan || this.p.s.supT > 0 || !abReady(this.p.s, k)) return false;
    this.castPlan = { k, yaw: wrap(yaw), pitch, until: this.m.time + 1.8, ...o }; return true;
  }
  lob(k, x, y, z) {
    // try a few pitches and keep the one that lands closest
    const s = this.p.s, ab = abilityOf(s, k), yaw = yawTo(x - s.x, z - s.z), keep = [s.yaw, s.pitch];
    let best = null, bd = 3.2;
    for (const alt of [0, 1]) for (let p = -0.35; p < 0.95; p += 0.13) {
      s.yaw = yaw; s.pitch = p; const v = throwVel(s, ab, alt), opt = { stick: true, grav: ab.p.grav };
      let i = 0; const lim = ab.id === 'flashpan' || ab.id === 'spark' ? ab.p.fuse / (DT * 2) : 90;
      while (i++ < lim && projStep(v, this.m.world, DT * 2, opt) === 0);
      const d = Math.hypot(v.x - x, (v.y - y) * 0.7, v.z - z); if (d < bd) { bd = d; best = [p, alt]; }
    }
    s.yaw = keep[0]; s.pitch = keep[1];
    return best ? this.plan(k, yaw, best[0], { alt: best[1], stop: 1 }) : false;
  }
  _panic() {
    const s = this.p.s, a = AGENTS[s.agent].ab;
    for (let k = 0; k < 4; k++) {
      if (!abReady(s, k)) continue; const id = a[k].id;
      if (id === 'skipdash' || id === 'sugarrush' && s.stimT <= 0 || id === 'fullboil' || (id === 'rewind' && s.mk && s.hp < 45) || (id === 'chrysalis' && s.hp < 50) || (id === 'salve' && s.hp < 55)) { this.castPlan = { k, instant: 1, yaw: this.ay, pitch: this.ap, until: this.m.time + 0.5 }; return; }
    }
  }

  considerAbilities() {
    const m = this.m, s = this.p.s, t = m.time, br = m.brains[this.p.tm], ab = AGENTS[s.agent].ab, seen = this.recent(3.2), buy = m.phase === 'buy';
    const atk = s.team === m.atk, exec = br && br.st === 'exec' && t - br.execT < 9, planted = m.phase === 'planted', site = br && m.map.sites.find((q) => q.id === br.site);
    const inst = (k) => { this.castPlan = { k, instant: 1, yaw: this.ay, pitch: this.ap, until: t + 0.5 }; return true; };
    for (const k of shuffle([0, 1, 2, 3])) {
      if (!abReady(s, k) || s.supT > 0) continue;
      const id = ab[k].id, holding = this.ord && this.ord.k === 'hold' && this.arrived;
      if (id === 'rewind') { if (!s.mk && (exec || holding) && R() < 0.3) return inst(k); continue; }
      if (TRAPS.has(id) || id === 'bulwark' || id === 'keystone') {
        if (id === 'keystone' && !((planted || exec) && holding)) continue;
        if (holding && this.ord.look && (!atk || planted) && R() < 0.6) {
          const dx = this.ord.look[0] - s.x, dz = this.ord.look[2] - s.z, dd = id === 'keystone' ? 1.6 : id === 'bulwark' ? 5 : 3.5 + R() * 2;
          return this.plan(k, yawTo(dx, dz) + gauss() * 0.15, Math.atan2(-(eyeY(s) - s.y), dd), { calm: 1 });
        }
        continue;
      }
      if (buy) continue;
      if (id === 'salve') {
        if (s.hp < 60) return inst(k);
        for (const o of m.players.values()) if (o !== this.p && o.s.team === s.team && o.s.alive && o.s.hp < 55 && Math.hypot(o.s.x - s.x, o.s.z - s.z) < 13 && m.world.clear(s.x, eyeY(s), s.z, o.s.x, o.s.y + 1.2, o.s.z, F_SHOT)) { this.ay = yawTo(o.s.x - s.x, o.s.z - s.z); return inst(k); }
        continue;
      }
      if (id === 'secondbloom') { if (!seen && m.abil.reviveTarget(this.p, ab[k])) return inst(k); continue; }
      if (id === 'encore' || id === 'lightsout' || id === 'offair') { const foes = m.alive(s.team === 1 ? 2 : 1); if (foes >= 2 && (exec || planted || (seen && R() < 0.3)) && (id !== 'offair' || (seen && Math.hypot(seen.x - s.x, seen.z - s.z) < 19))) return inst(k); continue; }
      if (id === 'fullboil' || id === 'sugarrush' || id === 'chrysalis') { if (exec || (seen && R() < 0.5) || (id === 'sugarrush' && s.hp < 60)) return inst(k); continue; }
      if (id === 'skipdash' || id === 'springboard') continue;
      if (id === 'dustveil' || id === 'deadchannel' || id === 'snowstorm') {
        const pts = site && (exec && atk ? m.map.bots.smokes[site.id] : null); if (!pts) continue;
        const q = pts[(this.placed++ + this.p.id) % pts.length], y = m.nav._yAt(q[0], q[1]), d = Math.hypot(q[0] - s.x, q[1] - s.z);
        if (d < 6 || d > 42) continue;
        if (id === 'snowstorm') { if (d < 26 && this.lob(k, q[0], y, q[1])) return true; continue; }
        if (m.world.clear(s.x, eyeY(s), s.z, q[0], y + 0.25, q[1], F_SHOT)) return this.plan(k, yawTo(q[0] - s.x, q[1] - s.z), pitchTo(q[0] - s.x, y - eyeY(s), q[1] - s.z), { stop: 1 });
        continue;
      }
      let q = seen && !seen.vis ? [seen.x, seen.y, seen.z] : null;
      if (!q && exec && atk && site && R() < 0.5) q = [(site.x0 + site.x1) / 2 + gauss() * 3, site.y, (site.z0 + site.z1) / 2 + gauss() * 3];
      if (!q && planted && !atk && m.env.charge) q = [m.env.charge.x + gauss() * 3, m.env.charge.y, m.env.charge.z + gauss() * 3];
      if (!q && id === 'sonardart' && holding && this.ord.look) q = [this.ord.look[0], this.ord.look[1] - 1.2, this.ord.look[2]];
      if (!q) continue;
      const d = Math.hypot(q[0] - s.x, q[2] - s.z);
      if (id === 'ripple' || id === 'landslide') { if (d < ab[k].p.len - 3 && d > 4) return this.plan(k, yawTo(q[0] - s.x, q[2] - s.z), 0); continue; }
      if (id === 'stoneskipper') { if (d < 26 && d > 6 && seen) return this.plan(k, yawTo(q[0] - s.x, q[2] - s.z), 0.06, { n: 3, until: t + 3.2 }); continue; }
      if (LOBS.has(id) && d > 5 && d < 27 && this.lob(k, q[0], q[1] + (id === 'flashpan' || id === 'spark' ? 1.8 : 0), q[2])) return true;
    }
    return false;
  }
}

/** Shared plan for one side's bots. */
export class TeamBrain {
  constructor(m, team) { this.m = m; this.team = team; this.st = 'none'; this.site = 'A'; this.danger = []; this.info = []; this.next = 0; this.cmd = null; this.lastSites = []; this.holdCache = {}; this.execT = -99; }

  bots() { return [...this.m.players.values()].filter((p) => p.s.team === this.team && p.ai && p.s.alive); }
  economy() { const l = this.m.team(this.team); return l.reduce((a, p) => a + p.cr + (p.s.w1 ? 2500 : 0), 0) / (l.length || 1); }
  report(o) { const t = this.m.time, e = this.info.find((q) => q.id === o.id); if (e) { e.x = o.s.x; e.z = o.s.z; e.t = t; e.c = o.s.charge; } else this.info.push({ id: o.id, x: o.s.x, z: o.s.z, t, c: o.s.charge }); }
  centre(id) { const s = this.m.map.sites.find((q) => q.id === id) || this.m.map.sites[0]; return [(s.x0 + s.x1) / 2, s.y, (s.z0 + s.z1) / 2]; }

  holds(site, side) {
    const key = site + side; if (this.holdCache[key]) return this.holdCache[key];
    const nav = this.m.nav; nav._holds = nav._holds || {};
    if (!nav._holds[key]) {
      const b = this.m.map.bots, c = this.centre(site); let watch = b.entries[site];
      if (side === 'mid') { const q = b.mid[0]; nav._holds[key] = nav.holds(q[0], nav._yAt(q[0], q[1]), q[1], b.mid.slice(1), 12, 6); return (this.holdCache[key] = nav._holds[key]); }
      // attackers guard against the defenders' doors and the other way round
      const sp = this.m.map.spawns[side === 'atk' ? 'atk' : 'def'][0], far = [...watch].sort((p, q) => Math.hypot(q[0] - sp[0], q[1] - sp[2]) - Math.hypot(p[0] - sp[0], p[1] - sp[2]));
      watch = far.slice(0, Math.max(2, Math.ceil(far.length * 0.65)));
      nav._holds[key] = nav.holds(c[0], c[1], c[2], watch, 15, 14);
    }
    return (this.holdCache[key] = nav._holds[key]);
  }
  warm() { for (const s of this.m.map.sites) { this.holds(s.id, 'atk'); this.holds(s.id, 'def'); } this.holds(this.m.map.sites[0].id, 'mid'); }
  spot(site, side, taken) {
    const l = this.holds(site, side); if (!l.length) { const c = this.centre(site); return { k: 'hold', x: c[0], y: c[1], z: c[2], look: [c[0] + 5, c[1] + 1.4, c[2]] }; }
    const free = l.filter((h) => !taken.has(h.i)), h = pick((free.length ? free : l).slice(0, 8)); taken.add(h.i);
    return { k: 'hold', x: h.x, y: h.y, z: h.z, look: h.look, site };
  }

  newRound() {
    const m = this.m; this.info = []; this.danger = []; this.cmd = null; this.st = 'setup'; this.execT = -99; this.t0 = m.time; this.swapT = 0; this.plantSpot = null;
    this.taken = new Set();
    const sites = m.map.sites.map((s) => s.id);
    if (this.team === m.atk) {
      this.site = this.lastSites.length && sites.length > 1 && R() < 0.62 ? pick(sites.filter((s) => s !== this.lastSites[this.lastSites.length - 1])) : pick(sites);
      this.lastSites.push(this.site); this.rush = R() < 0.32; this.stageMax = this.rush ? 0 : 14 + R() * 20;
    } else {
      this.assign = new Map(); let i = (R() * sites.length) | 0;
      const n = this.m.team(this.team).filter((p) => p.ai).length;
      for (const p of shuffle(this.m.team(this.team).filter((q) => q.ai))) { const mid = sites.length > 1 && n >= 3 && i % 5 === 2; this.assign.set(p.id, mid ? 'mid' : sites[i % sites.length]); i++; }
    }
  }
  onLive() { this.liveT = this.m.time; this.next = 0; if (this.team === this.m.atk) this.st = 'stage'; }
  onPlant() { this.next = 0; this.taken = new Set(); this.st = 'post'; this.plantT = this.m.time; this.site = this.m.env.charge.site; for (const p of this.bots()) p.ai.ord = null; }
  onKill(o) { if (o.s.team === this.team) this.danger.push({ x: o.s.x, z: o.s.z, t: this.m.time }); if (this.danger.length > 6) this.danger.shift(); }

  /** Radio command from a human teammate. */
  radio(cmd, p) {
    this.cmd = { cmd, id: p.id, t: this.m.time }; this.next = 0;
    if ((cmd === 'A' || cmd === 'B') && this.m.map.sites.some((s) => s.id === cmd)) { this.site = cmd; if (this.team !== this.m.atk) { for (const q of this.bots()) { this.assign && this.assign.set(q.id, cmd); q.ai.ord = null; } } else { this.st = 'exec'; this.execT = this.m.time; for (const q of this.bots()) q.ai.ord = null; } }
  }

  tick() {
    const m = this.m, t = m.time; if (t < this.next) return; this.next = t + 0.4;
    const bots = this.bots(); if (!bots.length) return;
    this.info = this.info.filter((e) => t - e.t < 9);
    if (!m.mode.rounds || !m.mode.charge) { if (m.phase !== 'buy') for (const p of bots) if (!p.ai.ord || p.ai.ord.k !== 'hunt') p.ai.order({ k: 'hunt', n: R() }); return; }
    const c = this.cmd && t - this.cmd.t < 30 ? this.cmd : null;
    if (c && c.cmd === 'follow' && m.phase !== 'planted') { for (const p of bots) if (!p.s.charge || m.players.get(c.id)?.s.alive) p.ai.order({ k: 'follow', id: c.id }); if (m.players.get(c.id)?.s.alive) return; }
    if (c && c.cmd === 'hold' && t - c.t < 15 && m.phase !== 'planted') { for (const p of bots) if (!p.ai.ord || p.ai.ord.src !== 'hold') p.ai.order({ k: 'hold', src: 'hold', x: p.s.x, y: p.s.y, z: p.s.z, look: null }); return; }
    if (this.team === m.atk) this.attack(bots, t); else this.defend(bots, t);
  }

  attack(bots, t) {
    const m = this.m;
    if (m.phase === 'planted') {
      const e = m.env.charge, defusing = [...m.players.values()].some((p) => p.s.act === 2);
      for (const p of bots) { if (defusing && Math.hypot(p.s.x - e.x, p.s.z - e.z) < 26) p.ai.order({ k: 'go', x: e.x, y: e.y, z: e.z, r: 3.5 }); else if (!p.ai.ord || p.ai.ord.k !== 'hold') p.ai.order(this.spot(e.site, 'atk', this.taken)); }
      return;
    }
    const routes = m.map.bots.routes, all = m.team(this.team), carrier = all.find((p) => p.s.alive && p.s.charge), drop = m.items.find((i) => i.kind === 'c'), live = m.phase === 'live' ? t - this.liveT : 0, left = m.phase === 'live' ? m.phaseEnd - t : 99;
    if (carrier && !carrier.ai && this.st !== 'exec') {
      // a human has the charge: read where they are heading and commit with them
      for (const s of m.map.sites) { const d = Math.hypot((s.x0 + s.x1) / 2 - carrier.s.x, (s.z0 + s.z1) / 2 - carrier.s.z); if (d < 21) { if (this.site !== s.id) { this.site = s.id; for (const p of bots) p.ai.ord = null; } this.go(t); } }
    }
    let fetch = null;
    if (drop && !carrier) { let bd = 1e9; for (const p of bots) { const d = Math.hypot(p.s.x - drop.x, p.s.z - drop.z); if (d < bd) { bd = d; fetch = p; } } if (fetch) fetch.ai.order({ k: 'go', x: drop.x, y: drop.y, z: drop.z, r: 0.35 }); }
    if (this.st === 'stage' || this.st === 'setup') {
      let ready = 0;
      bots.forEach((p, i) => {
        if (p === fetch) return;
        const rs = routes[this.site], r = rs[(i + (this.rush ? 0 : p.id)) % rs.length];
        if (!p.ai.ord || p.ai.ord.k !== 'route' || p.ai.ord.site !== this.site) p.ai.order({ k: 'route', site: this.site, pts: r.slice(0, Math.max(1, r.length - (this.rush ? 0 : 1))) });
        if (p.ai.arrived || p.ai.target) ready++;
      });
      if (this.st === 'stage' && (live > this.stageMax || (ready >= Math.ceil(bots.length * 0.7) && live > 5) || left < 42)) this.go(t);
      return;
    }
    // execute
    if (!this.plantSpot || this.plantSpot.site !== this.site) {
      const s = m.map.sites.find((q) => q.id === this.site), pool = m.nav.good.filter((i) => m.nav.nx[i] > s.x0 + 0.6 && m.nav.nx[i] < s.x1 - 0.6 && m.nav.nz[i] > s.z0 + 0.6 && m.nav.nz[i] < s.z1 - 0.6 && Math.abs(m.nav.ny[i] - s.y) < 0.4);
      const n = pick(pool); this.plantSpot = { site: s.id, x: m.nav.nx[n], y: m.nav.ny[n], z: m.nav.nz[n] };
    }
    const ps = this.plantSpot;
    for (const p of bots) {
      if (p === fetch) continue;
      if (p.s.charge) { p.ai.order({ k: 'plant', x: ps.x, y: ps.y, z: ps.z, r: 0.8, site: ps.site }); continue; }
      if (!p.ai.ord || p.ai.ord.k !== 'hold' || p.ai.ord.site !== this.site) p.ai.order(this.spot(this.site, 'atk', this.taken));
    }
  }
  go(t) { if (this.st === 'exec') return; this.st = 'exec'; this.execT = t; this.taken = new Set(); }

  defend(bots, t) {
    const m = this.m;
    if (m.phase === 'planted') {
      const c = m.env.charge, left = m.phaseEnd - t, human = [...m.players.values()].find((p) => p.s.team === this.team && !p.ai && p.s.act === 2);
      let near = null, bd = 1e9; for (const p of bots) { const d = Math.hypot(p.s.x - c.x, p.s.z - c.z) + (p.ai.target ? 12 : 0); if (d < bd) { bd = d; near = p; } }
      const gather = left > 24 && t - this.plantT < 5 + bots.length && bots.length > 1;
      for (const p of bots) {
        const d = Math.hypot(p.s.x - c.x, p.s.z - c.z);
        if (gather && d > 22) { if (!p.ai.ord || p.ai.ord.src !== 'gather') { const e = pick(m.map.bots.entries[c.site]); p.ai.order({ k: 'go', src: 'gather', x: e[0], y: 1, z: e[1], r: 3 }); } continue; }
        if (p === near && !human && (left > 7.3 || c.half)) { p.ai.order({ k: 'defuse' }); continue; }
        if (!p.ai.ord || (p.ai.ord.k !== 'hold' && p.ai.ord.k !== 'defuse') || (p !== near && p.ai.ord.k === 'defuse')) p.ai.order(this.spot(c.site, 'atk', this.taken));
        if (left < 4 && !p.s.act) p.ai.order({ k: 'route', src: 'run', pts: [[m.map.spawns.def[0][0], m.map.spawns.def[0][2]]] });
      }
      return;
    }
    // where are they? shift people when a site is under pressure
    const press = {}; for (const s of m.map.sites) press[s.id] = 0;
    for (const e of this.info) for (const s of m.map.sites) { const d = Math.hypot((s.x0 + s.x1) / 2 - e.x, (s.z0 + s.z1) / 2 - e.z); if (d < 27) press[s.id] += (e.c ? 2 : 1) * (d < 16 ? 1.3 : 1); }
    if (m.map.sites.length > 1 && m.phase === 'live' && t > (this.swapT || 0)) {
      const [hi, lo] = Object.keys(press).sort((a, b) => press[b] - press[a]);
      if (press[hi] >= 2 && press[hi] > press[lo] * 1.8) {
        this.swapT = t + 9; let kept = 0;
        for (const p of bots) { const a = this.assign.get(p.id); if (a === hi) continue; if (a === lo && kept++ < 1 && bots.length > 2 && press[hi] < 4) continue; this.assign.set(p.id, hi); p.ai.ord = null; }
      }
    }
    for (const p of bots) {
      if (!this.assign) this.newRound();
      const a = this.assign.get(p.id) || m.map.sites[0].id;
      if (!p.ai.ord || p.ai.ord.want !== a || (t > (p.ai.moveT || 0) && !p.ai.target && !p.ai.recent(4))) {
        const o = a === 'mid' ? this.spot(m.map.sites[0].id, 'mid', this.taken) : this.spot(a, 'def', this.taken);
        o.want = a; p.ai.order(o); p.ai.moveT = t + 13 + R() * 16;
      }
    }
  }
}
export { WEAPONS, WID, F_SIGHT };
