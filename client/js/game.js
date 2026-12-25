// One running match on the client: predicts your own movement, smooths everyone else,
// and turns server events into models, effects, sound and HUD updates.

import * as THREE from 'three';
import { DT, PS_FIELDS, newPS, packPS, unpackPS, simStep, curWeapon, eyeY, abilityOf, abReady, placement, throwVel, projStep, spreadOf, hitPlayer, canPlantHere, canDefuseHere, H_STAND } from '/shared/sim.js';
import { WEAPONS, MELEE_RANGE, pelletDir } from '/shared/weapons.js';
import { AGENTS, ABILITY } from '/shared/agents.js';
import { World, makeSolid, boxPts, rotBoxPts, newHit, F_COL, F_SHOT, F_SIGHT, F_ALL, F_DRAW, F_BAKE } from '/shared/world.js';
import { clamp, lerp, smooth, wrap, lerpAngle, dirFrom, dist2, DEG } from '/shared/math.js';
import { G } from './shaders.js';
import { newLight } from './mapview.js';
import { CharModel } from './chars.js';
import { ViewModel } from './viewmodel.js';
import { FX, PROJ_OPT } from './fx.js';
import { Preview } from './preview.js';
import { S, ENEMY, keyFor } from './settings.js';

export const ALLY = 0x6fc3ff, SLOW = { silk: 0.5, briar: 0.6, cement: 0.42 };
const RING = 240, NF = PS_FIELDS.length, V = (x, y, z) => new THREE.Vector3(x, y, z), _h = newHit(), _d = { x: 0, y: 0, z: 0 }, _v = V(), _w = V(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const CAST_SND = { springboard: 'gadplace', metronome: 'gadplace', quickset: 'gadplace', nailsentry: 'gadplace', seedmine: 'gadplace', keystone: 'gadplace', skipdash: 'dash', sugarrush: 'stim', fullboil: 'ignite', chrysalis: 'cloak', deadchannel: 'static', rewind: 'setmark', dustveil: 'throw' };
const WHY = { sup: 'Your abilities are jammed', empty: 'No charges left', peace: 'Not during the buy phase', air: 'You need to be on the ground', target: 'Nobody to use it on', spot: 'It does not fit there' };

export class Game {
  constructor(app, view, m) {
    Object.assign(this, { app, E: app.E, net: app.net, inp: app.input, aud: app.audio, hud: app.hud, view, map: view.map });
    this.world = new World(this.map.solids, this.map.bounds); this.fx = new FX(this.E, view, this.world, { parts: this.E.q.parts, decals: this.E.q.decals }); this.vm = new ViewModel(this.E); this.vm.bobK = S.bob ? 1 : 0.25; this.pre = new Preview(this);
    this.ps = newPS(); this.prev = { x: 0, y: 0, z: 0, cr: 0, pp: 0, py: 0 }; this.yaw = 0; this.pitch = 0; this.seq = 0; this.acc = 0; this.pend = []; this.pool = []; this.err = V(); this.step = 0; this.sels = []; this.quiet = false;
    this.env = { world: this.world, phase: 'wait', frozen: false, peace: false, zones: [], pads: [], charge: null, defTeam: 2, sites: this.map.sites };
    this.rem = new Map(); this.rows = new Map(); this.off = null; this.jit = 0; this.delay = 70; this.rt = 0; this.t = 0; this.bits = 0; this.cr = 800; this.st = { phase: 'wait', end: 0, round: 0, s1: 0, s2: 0, atk: 1, win: 5 };
    this.zoom = 1; this.blind = 0; this.blindD = 1; this.conc = 0; this.dark = 0; this.eye = V(); this.camT = 0; this.stepD = 0; this.stepY = 0; this.dipV = 0; this.dip = 0; this.spec = 0; this.deadT = 0; this.killer = 0; this.li = newLight(); this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.beepT = 0; this.kr = 0; this.marks = []; this.mini = { ghosts: new Map() }; this.corpses = new Map(); this.loops = new Map(); this.lastCount = 0; this._sp = new THREE.Sphere(V(), 1.35);
    this.aud.occl = (x, y, z) => !this.world.clear(this.cam.x, this.cam.y, this.cam.z, x, y + 0.4, z, F_SIGHT); this.cam = this.E.cam.position; this.E.showVM = true; this.ctx = this._ctx(); this.mute = this._mute(); this.setup(m);
  }

  // ---------------------------------------------------------------- entering a match
  setup(m) {
    this.mode = m.mode; this.id = m.you; this.team = m.team; this.fx.team = m.team; this.ps.id = m.you; this.ps.team = m.team; this.ps.inf = m.mode === 'range' ? 1 : 0; this.off = m.time - performance.now(); this.setRows(m.rows); this.ps.agent = m.agent; this.you(m.ps, m.yaw); this.vm.setAgent(m.agent);
    this.events([m.st, ...m.items, ...m.gads, ...m.zones, ...(m.walls || [])]);
  }
  get ffa() { return this.mode === 'ffa'; }
  get rounds() { return this.mode === 'plant' || this.mode === 'duel'; }
  foe(id) { const r = this.rows.get(id); return id !== this.id && (this.ffa || !r || r.team !== this.team); }
  name(id) { const r = this.rows.get(id); return r ? r.name : 'Someone'; }
  now() { return performance.now() + (this.off || 0); }
  /** Seconds left in the current phase. */
  left() { return Math.max(0, (this.st.end - this.now()) / 1000); }

  setRows(rows) {
    const seen = new Set(); for (const q of rows) { const [id, name, team, agent, bot, k, d, a, cr, ult, w, sh, dmg, hs, mvp, ping, plants, defuses, ready] = q; seen.add(id); this.rows.set(id, { id, name, team, agent, bot, k, d, a, cr, ult, w, sh, dmg, hs, mvp, ping, plants, defuses, ready }); if (id === this.id) { if (this.ps.agent !== agent) { this.ps.agent = agent; this.vm.setAgent(agent); } } else { const r = this.remote(id); if (r.m && r.m.agent !== agent) r.m.setAgent(agent); } }
    for (const id of [...this.rows.keys()]) if (!seen.has(id)) { this.rows.delete(id); this.dropRemote(id); } this.sbDirty = true;
  }
  remote(id) { let r = this.rem.get(id); if (!r) this.rem.set(id, (r = { id, buf: [], m: null, s: { x: 0, y: -50, z: 0, yaw: 0, pitch: 0, cr: 0 }, fl: 0, it: 0, hp: 100, vx: 0, vy: 0, vz: 0, walk: 0, seen: 0, down: 0, sh: 0 })); return r; }
  dropRemote(id) { const r = this.rem.get(id); if (r) { if (r.m) r.m.dispose(); this.rem.delete(id); } }
  model(r) { if (!r.m) { const q = this.rows.get(r.id); r.m = new CharModel(q ? q.agent : 0); this.rim(r); this.E.scene.add(r.m.root); } return r.m; }
  rim(r) { if (!r.m) return; const f = this.foe(r.id); r.m.setRim(f ? ENEMY[S.enemy] : ALLY, f ? 1.5 : 0.35); r.m.mat.uniforms.uRimP.value = f ? 2.0 : 2.6; }
  restyle() { for (const r of this.rem.values()) this.rim(r); this.vm.bobK = S.bob ? 1 : 0.25; }

  // ---------------------------------------------------------------- prediction
  _ctx() {
    const g = this; return {
      fire: (s, w, i) => g.fired(w, i), dry: () => g.aud.play('dry', { gain: 0.6 }), reload: (s, w) => g.reloadSnd(w, null),
      cast: (s, k) => { const ab = abilityOf(s, k); g.vm.throwIt(); g.aud.play(CAST_SND[ab.id] || 'throw', { gain: 0.8 }); if (ab.id === 'chrysalis') g.hud.toast('Hidden. Shooting breaks it.'); if (ab.id === 'rewind') g.hud.toast('Bookmark set. Press ' + keyFor('ab0') + ' again to snap back.'); if (k === 3) g.hud.ult(g.id); },
      canCast: (s, k) => g.canCast(k), deny: (s, k, why) => { if (g.t - (g.denyT || -9) < 0.4) return; g.denyT = g.t; g.aud.ui_('error', 0.7); const ab = abilityOf(s, k); g.hud.toast(why === 'empty' && k === 3 ? `Ultimate needs ${ab.pts - s.c3} more points` : why === 'empty' && ab.cost && g.mode === 'plant' ? `${ab.name}: buy charges in the shop` : WHY[why] || 'Not now'); },
      jump: () => g.aud.play('jump', { gain: 0.5 }), land: (s, v) => { if (v > 4) { g.aud.play('land', { gain: clamp(v / 12, 0.3, 0.9) }); g.vm.land(v); g.dipV -= clamp(v * 0.09, 0, 1); } },
      bounce: (s, p) => { g.aud.play('spring', { gain: 0.8 }); const q = g.fx.gads.get(p.id); if (q) q.sq = 1; g.vm.land(-6); }, rewind: (s, ox, oy, oz) => { g.aud.play('rewind', { gain: 0.9 }); g.fx.sparks(ox, oy + 1, oz, 0x35d6c3, 18, 3); g.hud.flashTint('#35d6c3', 0.35); g.prev.x = s.x; g.prev.y = s.y; g.prev.z = s.z; },
      use: () => {}, drop: () => {}, half: () => {}, planted: () => {}, defused: () => {}, fell: () => {},
    };
  }
  _mute() { const f = () => {}; return { fire: f, dry: f, reload: f, cast: f, canCast: (s, k) => this.canCast(k), deny: f, jump: f, land: f, bounce: f, rewind: f, use: f, drop: f, half: f, planted: f, defused: f, fell: f }; }
  canCast(k) {
    if (this.ffa) return false; const s = this.ps, ab = abilityOf(s, k); if (ab.kind === 'place' || ab.kind === 'target') return placement(s, ab, this.env).ok; if (ab.id === 'salve') return s.hp < 100 || !!this.healTarget(ab); if (ab.id === 'secondbloom') return !!this.reviveTarget(ab); return true;
  }
  healTarget(ab) { let best = null, bd = 0.16; for (const r of this.rem.values()) { if (!(r.fl & 1) || this.foe(r.id) || r.hp >= 100) continue; const dx = r.s.x - this.ps.x, dz = r.s.z - this.ps.z, d = Math.hypot(dx, dz); if (d > ab.p.range) continue; const a = Math.abs(wrap(Math.atan2(-dx, -dz) - this.yaw)); if (a < Math.max(bd, 0.7 / Math.max(1, d))) { bd = a; best = r; } } return best; }
  reviveTarget(ab) { let best = null, bd = ab.p.range; for (const [id, c] of this.corpses) { if (this.foe(id)) continue; const d = dist2(c.x, c.z, this.ps.x, this.ps.z); if (d < bd) { bd = d; best = { id, ...c }; } } return best; }

  save(e) { const s = e.st || (e.st = new Float64Array(NF)); for (let i = 0; i < NF; i++) s[i] = this.ps[PS_FIELDS[i]]; }
  tick(out) {
    const ps = this.ps, p = this.prev, w = curWeapon(ps), scoped = w && w.scope, e = this.pool.pop() || { cmd: {}, st: null }, c = e.cmd; c.seq = ++this.seq; const bits = this.inp.bits(scoped); c.btn = this.inp.play ? (this.hud.modal ? bits & 127 : bits) : 0; // with the shop open you can move but not shoot
    c.yaw = Math.round(this.yaw * 1e5) / 1e5; c.pitch = Math.round(this.pitch * 1e5) / 1e5; c.sel = this.sels.length ? this.sels.shift() : 0; c.rt = Math.round(this.rt);
    p.x = ps.x; p.y = ps.y; p.z = ps.z; p.cr = ps.cr; p.pp = ps.pp; p.py = ps.py; const slot = ps.slot, gnd = ps.gnd; simStep(ps, c, this.env, this.ctx);
    if (ps.alive) {
      if (ps.slot !== slot) this.slotChanged(); if (gnd && ps.gnd && Math.abs(ps.y - p.y) > 0.015) { this.stepY -= ps.y - p.y; this.stepY = clamp(this.stepY, -0.6, 0.6); } const sp = Math.hypot(ps.x - p.x, ps.z - p.z);
      if (ps.gnd && sp / DT > 3.9 && sp < 0.4) { this.stepD += sp; if (this.stepD > 2.2) { this.stepD = 0; this.aud.step(this.floor(ps.x, ps.y, ps.z), { gain: 0.42 }); } } else if (!ps.gnd) this.stepD = 1.4;
    }
    this.save(e); this.pend.push(e); if (this.pend.length > RING) this.pool.push(this.pend.shift()); out.push([c.seq, c.btn, c.yaw, c.pitch, c.sel, c.rt]);
  }
  floor(x, y, z) { return this.world.raycast(x, y + 0.35, z, 0, -1, 0, 1, F_COL | F_SHOT, _h) ? _h.solid.mat : 'stone'; }
  slotChanged() { this.aud.play('equip', { gain: 0.7 }); }

  /** The server confirmed commands up to `ack`. Compare, and replay the rest if we guessed wrong. */
  reconcile(ack, a) {
    let e = null; while (this.pend.length && this.pend[0].cmd.seq <= ack) { if (e) this.pool.push(e); e = this.pend.shift(); }
    if (e && e.cmd.seq === ack) { let same = true; const s = e.st; for (let i = 0; i < NF; i++) if (Math.abs(s[i] - a[i]) > (i < 3 ? 0.012 : i < 6 ? 0.06 : 0.02)) { same = false; break; } this.pool.push(e); if (same) return; } else if (e) this.pool.push(e);
    const ps = this.ps, ox = ps.x, oy = ps.y, oz = ps.z, was = ps.alive, slot = ps.slot; unpackPS(ps, a); if (e) this.fixes = (this.fixes || 0) + 1; for (const q of this.pend) { simStep(ps, q.cmd, this.env, this.mute); this.save(q); }
    if (ps.alive && was) { const dx = ox - ps.x, dy = oy - ps.y, dz = oz - ps.z; if (dx * dx + dy * dy + dz * dz < 4) { this.err.x += dx; this.err.y += dy; this.err.z += dz; } else this.err.set(0, 0, 0); this.prev.x -= dx; this.prev.y -= dy; this.prev.z -= dz; } if (slot !== ps.slot && ps.alive) this.slotChanged();
  }
  you(a, yaw) { const ps = this.ps; unpackPS(ps, a); this.pool.push(...this.pend); this.pend.length = 0; this.sels.length = 0; this.yaw = yaw; this.pitch = 0; this.err.set(0, 0, 0); this.stepY = 0; Object.assign(this.prev, { x: ps.x, y: ps.y, z: ps.z, cr: ps.cr, pp: 0, py: 0 }); if (ps.alive) { this.deadT = 0; this.spec = 0; this.hud.alive(); } this.blind = 0; this.conc = 0; }

  snap(m) {
    const [, t, ack, a, list, bits, cr] = m, n = performance.now(), o = t - n; if (this.off === null) this.off = o; else { const d = o - this.off; this.jit = Math.max(this.jit * 0.985, -d); this.off += d > 0 ? d * 0.25 : d * 0.004; if (Math.abs(d) > 800) this.off = o; }
    this.reconcile(ack, a); this.bits = bits; this.cr = cr; for (const q of list) { if (q[0] === this.id) continue; const r = this.remote(q[0]), b = r.buf; b.push({ t, x: q[1] / 100, y: q[2] / 100, z: q[3] / 100, yaw: q[4] / 1000, pitch: q[5] / 1000, fl: q[6], it: q[7], hp: q[8] }); if (b.length > 14) b.shift(); }
  }

  // ---------------------------------------------------------------- your own shots
  muzzleWorld(out) { const E = this.E, k = Math.tan((E.cam.fov * DEG) / 2) / Math.tan((E.vmCam.fov * DEG) / 2), m = this.vm.mz; return out.set(m.x * k, m.y * k, m.z).applyQuaternion(E.cam.quaternion).add(E.cam.position); }
  fired(w, i) {
    const s = this.ps, a = this.aud; if (w.cls === 'melee') { this.vm.swing(i.alt); a.play('swing', { gain: 0.7, rate: i.alt ? 0.8 : 1 }); dirFrom(i.yaw, i.pitch, _d); const oy = eyeY(s); if (this.world.raycast(s.x, oy, s.z, _d.x, _d.y, _d.z, MELEE_RANGE, F_SHOT, _h)) { a.play('wallhit', { gain: 0.6, at: 0.06 }); this.fx.impact(s.x, oy, s.z, s.x + _d.x * _h.t, oy + _d.y * _h.t, s.z + _d.z * _h.t, 0.7); } return; }
    this.vm.fire(w); a.shot(w, { gain: w.silent ? 0.75 : 0.8 }); this.spreadKick = Math.min(1, (this.spreadKick || 0) + 0.35); const oy = eyeY(s), mz = this.muzzleWorld(_v), foes = []; if (!this.env.peace) for (const r of this.rem.values()) if (r.fl & 1 && this.foe(r.id)) foes.push(r);
    for (let k = 0; k < w.pellets; k++) {
      pelletDir(s.id, i.seq, k, i.yaw, i.pitch, i.spread, _d); const { x: dx, y: dy, z: dz } = _d; let t = 120, hit = null; const wall = this.world.raycast(s.x, oy, s.z, dx, dy, dz, 200, F_SHOT, _h); if (wall) t = _h.t; for (const r of foes) { const h = hitPlayer(r.s, s.x, oy, s.z, dx, dy, dz, t); if (h && h.t < t) { t = h.t; hit = h; } }
      const x = s.x + dx * t, y = oy + dy * t, z = s.z + dz * t; if (w.pellets === 1 || k % 3 === 0) this.fx.tracer(mz.x, mz.y, mz.z, x, y, z, w.silent ? 0x9fb8c4 : 0xffd98a, w.silent ? 0.006 : 0.011); if (hit) this.fx.hitBurst(x, y, z, hit.zone === 0, 1); else if (wall) this.fx.impact(s.x, oy, s.z, x, y, z, w.cls === 'sniper' ? 1.5 : 1); if (wall && !hit && k === 0 && t > 4) a.play(/metal|corr|grate|hazard/.test(_h.solid ? _h.solid.mat : '') ? 'impactm' : 'impact', { x, y, z, gain: 0.5, ref: 3, max: 30, at: t / 340 });
    }
    if (this.fx.q >= 1 && !w.scope) { const q = this.E.cam.quaternion, r = _w.set(1, 0.6, 0.1).applyQuaternion(q); this.fx.p({ x: mz.x - r.x * 0.02, y: mz.y - 0.03, z: mz.z, vx: r.x * 1.6, vy: 1.4, vz: r.z * 1.6, t: 0.5, s: 0.008, c: 0xd8a63c, g: 12, sh: 4, spin: 18 }); }
  }
  reloadSnd(w, at) {
    const o = at ? { ...at, ref: 3, max: 20, gain: 0.7 } : { gain: 0.75 }, d = w.reload / (this.ps.stimT > 0 && !at ? 1.35 : 1), p = (n, t, r = 1) => this.aud.play(n, { ...o, at: t * d, rate: r }); if (at) { p('magout', 0.24); p('magin', 0.58); return; }
    if (w.id === 'sledge') { for (let i = 0; i < 4; i++) p('shell', 0.2 + i * 0.18); p('pump', 0.86); } else if (w.id === 'mallet' || w.id === 'doorstop') { p('bolt', 0.1, 1.2); p('shell', 0.4); p('shell', 0.5); p('bolt', 0.76, 0.95); } else { const r = w.slot === 2 ? 1.25 : w.cls === 'heavy' ? 0.75 : 1; p('magout', 0.2, r); p('magin', 0.55, r); p('bolt', 0.73, r); }
  }

  // ---------------------------------------------------------------- server events
  events(list) { for (const e of list) { const f = this['e_' + e[0]]; if (f) f.call(this, e); } }
  at(id) { if (id === this.id) return { x: this.ps.x, y: this.ps.y + 1.3, z: this.ps.z }; const r = this.rem.get(id); return r ? { x: r.s.x, y: r.s.y + 1.3, z: r.s.z } : { x: 0, y: -99, z: 0 }; }

  e_st([, ph, end, round, s1, s2, atk, charge, win, mode, gun]) {
    const o = this.st, was = o.phase, newRound = ph === 'buy' && was !== 'buy'; Object.assign(o, { phase: ph, end, round, s1, s2, atk, win, gun, charge: charge || null }); const env = this.env; env.phase = ph === 'live' && mode !== 'plant' ? 'open' : ph; env.peace = ph === 'buy'; env.frozen = ph === 'over'; env.defTeam = atk === 1 ? 2 : 1; env.charge = charge ? { x: charge[0], y: charge[1], z: charge[2], half: 0 } : null; this.fx.setCharge(charge || null);
    if (this.rounds) this.gates(ph === 'buy'); if (newRound) { this.kr = 0; this.hud.roundStart(this); this.corpses.clear(); } if (ph === 'live' && was === 'buy') { this.aud.ui_('start', 0.8); this.hud.closeShop(); this.hud.banner(mode === 'plant' ? (this.team === atk ? 'Plant the charge' : 'Defend the sites') : 'Fight', mode === 'plant' ? `Round ${round}` : `Round ${round}: ${WEAPONS[gun] ? WEAPONS[gun].name : ''}`, '', 2.2); } if (ph === 'planted' && was !== 'planted') this.beepT = 0; this.sbDirty = true;
  }
  gates(on) { for (const s of [...this.world.dyn]) if (s.tag === 'gate') this.world.removeDyn(s); if (on) for (const b of this.map.barriers) { const g = makeSolid(boxPts(Math.min(b.x0, b.x1), Math.min(b.z0, b.z1), Math.max(b.x0, b.x1), Math.max(b.z0, b.z1)), -4, 12, { flags: F_COL }); g.tag = 'gate'; this.world.addDyn(g); } this.view.setGates(on); }
  e_wipe() { this.fx.wipe(); this.env.zones = []; this.env.pads = []; for (const s of [...this.world.dyn]) if (s.tag === 'wall') this.world.removeDyn(s); for (const r of this.rem.values()) { r.down = 0; r.buf.length = 0; if (r.m) { r.m.live(); r.m.root.visible = false; } } this.corpses.clear(); for (const l of this.loops.values()) l.stop(); this.loops.clear(); this.marks.length = 0; this.mini.ghosts.clear(); this.hud.wipe(); }
  e_swap([, atk]) { this.hud.banner('Switching sides', this.team === atk ? 'You are attacking now' : 'You are defending now', '', 3.4); }
  e_rend([, win, why, mvp, n]) { const me = win === this.team, W = { elim: 'Everyone down', time: 'Time ran out', boom: 'The charge went off', defuse: 'Charge defused' }; this.aud.ui_(win === 0 ? 'last' : me ? 'win' : 'lose', 0.9); this.hud.roundEnd(win === 0 ? 'Draw' : me ? 'Round won' : 'Round lost', W[why] || '', me, mvp ? this.rows.get(mvp) : null, n); }
  e_over([, win, rows]) { this.setRows(rows); const me = this.ffa ? win === this.id : win === this.team; this.aud.ui_(win === 0 ? 'last' : me ? 'ace' : 'lose', 1); this.app.matchOver(this, win, me); }
  e_sb([, rows]) { this.setRows(rows); }
  e_left([, id]) { this.rows.delete(id); this.dropRemote(id); this.sbDirty = true; }
  e_spawn([, id, x, y, z, yaw]) { this.corpses.delete(id); if (id === this.id) return; const r = this.remote(id); r.buf.length = 0; r.down = 0; r.s.x = x; r.s.y = y; r.s.z = z; r.s.yaw = yaw; if (r.m) { r.m.live(); r.m.fy = undefined; } if (!this.rounds) this.fx.sparks(x, y + 0.8, z, 0xbfe0ff, 10, 2); }
  e_you([, a, yaw]) { this.you(a, yaw); }

  e_shot(e) {
    const id = e[1], w = WEAPONS[e[2]]; if (id === this.id) return; const r = this.rem.get(id); if (!r) return; const foe = this.foe(id), o = _v, vis = r.m && r.m.root.visible; r.lastShot = this.t; if (r.m) r.m.fire(); if (vis) r.m.muzzle(o); else o.set(r.s.x - Math.sin(r.s.yaw) * 0.6, r.s.y + 1.45 - r.s.cr * 0.5, r.s.z - Math.cos(r.s.yaw) * 0.6); const ox = o.x, oy = o.y, oz = o.z;
    this.aud.shot(w, { x: ox, y: oy, z: oz }); let near = 9; for (let i = 3, k = 0; i + 3 < e.length; i += 4, k++) {
      const x = e[i], y = e[i + 1], z = e[i + 2], kind = e[i + 3], dx = x - ox, dy = y - oy, dz = z - oz, l = Math.hypot(dx, dy, dz) || 1; if (k === 0) { if (vis && !(w.silent && foe)) this.fx.muzzle(ox, oy, oz, dx / l, dy / l, dz / l, w.cls === 'shotgun' || w.cls === 'sniper' ? 1.4 : 1); } if ((k % 3 === 0 || e.length < 12) && !(w.silent && foe)) this.fx.tracer(ox, oy, oz, x, y, z, foe ? 0xffb07a : 0xbfe4ff); if (kind === 1 && dist2(x, z, this.cam.x, this.cam.z) < 45) this.fx.impact(ox, oy, oz, x, y, z); else if (kind === 2 && (k % 3 === 0 || e.length < 12)) this.fx.hitBurst(x, y, z, 0, foe ? 0 : 1); else if (kind === 3) this.fx.sparks(x, y, z, 0xffd27a, 5, 2);
      if (foe) { const c = this.cam, t = clamp(((c.x - ox) * dx + (c.y - oy) * dy + (c.z - oz) * dz) / (l * l), 0, 1), d = Math.hypot(ox + dx * t - c.x, oy + dy * t - c.y, oz + dz * t - c.z); if (t > 0.08 && t < 1 && d < near) { near = d; this._wx = [ox + dx * t, oy + dy * t, oz + dz * t]; } }
    }
    if (near < 1.9 && near > 0.35 && this.ps.alive) this.aud.play('whiz', { x: this._wx[0], y: this._wx[1], z: this._wx[2], gain: 0.7, ref: 1.5, max: 6, thru: 1 });
  }
  e_slash([, id]) { if (id === this.id) return; const r = this.rem.get(id); if (r && r.m) r.m.swing(); this.aud.play('swing', { ...this.at(id), ref: 2, max: 16 }); }
  e_rel([, id, w]) { if (id !== this.id) this.reloadSnd(WEAPONS[w], this.at(id)); }
  e_jump([, id]) { if (id !== this.id) this.aud.play('jump', { ...this.at(id), ref: 2, max: 16, gain: 0.8 }); }
  e_land([, id]) { if (id !== this.id) this.aud.play('land', { ...this.at(id), ref: 3, max: 24 }); }
  e_pad([, id, pad]) { if (id === this.id) return; this.aud.play('spring', { ...this.at(id), max: 40 }); const g = this.fx.gads.get(pad); if (g) g.sq = 1; }
  e_bleed([, id, head]) { const r = this.rem.get(id); if (!r) return; if (r.m) r.m.flinch(); this.aud.play('flesh', { ...this.at(id), ref: 3, max: 22, gain: head ? 0.9 : 0.6 }); }
  e_hit([, vic, dmg, head, dead, x, y, z]) { this.hud.hitmark(head, dead); this.aud.ui_(head ? 'head' : 'hit', head ? 0.85 : 0.7, 1 + Math.random() * 0.04); if (S.dmgNums === 'always' || (S.dmgNums === 'practice' && this.mode === 'range')) this.hud.number(x, y + 0.4, z, dmg, head); const r = this.rem.get(vic); if (r) r.lastHit = this.t; }
  e_hitgad([, dead]) { this.hud.hitmark(0, dead); this.aud.ui_('hit', 0.6, dead ? 0.8 : 1.15); }
  e_hurt([, dmg, x, z, foe]) { this.hud.hurt(dmg, foe ? { x, z } : null); this.aud.play('hurt', { gain: clamp(0.45 + dmg / 90, 0.45, 1) }); this.fx.shake = Math.min(1.2, this.fx.shake + clamp(dmg / 130, 0.06, 0.5)); if (this.ps.zoom) this.kickView = (this.kickView || 0) + 0.006; }
  e_kill([, by, vic, w, ab, head, bang, as, ang]) {
    this.hud.feed(this, { by, vic, w, ab, head, bang, as }); const mine = by === this.id && vic !== this.id; if (mine) { this.kr++; const n = this.kr; this.aud.ui_(n >= 5 ? 'ace' : 'kill', 0.95, 1 + Math.min(4, n - 1) * 0.1); this.hud.kill(this.name(vic), n, head); if (this.ps.odT > 0) this.fx.heal(this.ps.x, this.ps.y, this.ps.z, 0xffb347); }
    const at = this.at(vic); this.corpses.set(vic, { x: at.x, y: at.y - 1.3, z: at.z, t: this.t }); if (vic === this.id) { this.killer = by; this.deadT = 0.001; this.deathAt = { x: this.eye.x, y: this.eye.y, z: this.eye.z, yaw: this.yaw, pitch: this.pitch, floor: this.ps.y }; this.aud.play('dead', { gain: 0.8 }); this.hud.closeShop(); return; } const r = this.rem.get(vic); if (!r) return; r.down = this.t || 0.001; if (r.m) { r.m.setGhost(false); r.m.die(ang - r.m.root.rotation.y); } this.aud.play('flesh', { ...at, ref: 4, max: 30, rate: 0.75 }); this.mini.ghosts.delete(vic);
  }
  e_dead([, by, w, ab, hp, rep]) { this.hud.death(this, { by, w, ab, hp, rep }); }

  e_item([, id, kind, w, x, y, z]) { this.fx.item(id, kind, w, x, y, z); if (kind === 'c') this.dropped = { x, y, z, id }; if (this.t > 1) this.aud.play('wallhit', { x, y, z, gain: 0.5, max: 18 }); }
  e_itemx([, id]) { const i = this.fx.items.get(id); if (i) this.aud.play('pickup', { x: i.x, y: i.y, z: i.z, gain: 0.7, max: 14 }); this.fx.itemGone(id); if (this.dropped && this.dropped.id === id) this.dropped = null; }
  e_cdrop([, id]) { if (!this.foe(id)) this.hud.toast(id === this.id ? 'You dropped the charge' : 'The charge is on the ground'); }
  e_cpick([, id]) { if (this.foe(id)) return; if (id === this.id) { this.hud.toast(`You carry the charge. Plant it at a site with ${keyFor('use')}.`); this.aud.ui_('pickup', 0.9); } }
  e_got([, w]) { this.aud.ui_('pickup', 0.8); }
  e_plant([, id, site]) { this.aud.ui_('planted', 0.9); this.env.site = site; this.hud.banner('Charge planted', `Site ${site}. ${this.team === this.st.atk ? 'Protect it' : 'Find it and defuse it'}`, 'warn', 3); }
  e_defuse([, id]) { this.aud.ui_('defused', 0.9); this.fx.setCharge(null); }
  e_half() { if (this.env.charge) this.env.charge.half = 1; if (this.team !== this.st.atk) this.hud.toast('Halfway. The next defuse starts from here.'); }
  e_kaboom([, x, y, z]) { this.fx.setCharge(null); this.fx.kaboom(x, y, z); this.aud.play('kaboom', { x, y, z, ref: 30, max: 300, thru: 1 }); }
  e_bought() { this.aud.ui_('buy', 0.8); this.hud.shopDirty = true; } e_sold() { this.aud.ui_('sell', 0.8); this.hud.shopDirty = true; } e_nobuy([, m]) { this.aud.ui_('error', 0.8); this.hud.toast(m); }

  // ---- abilities
  e_cast([, id, k, x, y, z]) { const row = this.rows.get(id); if (!row) return; const ab = AGENTS[row.agent].ab[k]; if (k === 3 && id !== this.id) { this.hud.ult(id); this.aud.ui_(this.foe(id) ? 'last' : 'ready', 0.7); } if (id === this.id) return; const r = this.rem.get(id); if (r && r.m && ab.kind !== 'instant') r.m.throwIt(); const s = CAST_SND[ab.id] || (ab.kind === 'throw' ? 'throw' : ''); if (s) this.aud.play(s, { x, y, z, ref: 3, max: 26 }); }
  e_proj([, id, ab, own, x, y, z, vx, vy, vz]) { this.fx.projectile(id, ab, own, x, y, z, vx, vy, vz); if (ab === 'stoneskipper') this.aud.play('disc', { x, y, z, max: 50 }); }
  e_bnc([, id, x, y, z, vx, vy, vz]) { const p = this.fx.proj.get(id); this.fx.projSync(id, x, y, z, vx, vy, vz); this.aud.play(p && p.ab === 'stoneskipper' ? 'disc' : 'bounce', { x, y, z, ref: 3, max: 28 }); }
  e_projx([, id]) { this.fx.projGone(id); } e_stick([, id, x, y, z]) { this.fx.projStick(id, x, y, z); this.aud.play('impact', { x, y, z, max: 30 }); }
  e_zone([, id, type, x, y, z, r, dur, team]) { this.fx.zone(id, type, x, y, z, r, dur); this.env.zones.push({ id, slow: SLOW[type] || 0, team, x, y, z, r, type }); this.aud.play({ fire: 'ignite', silk: 'silk', briar: 'briar', cement: 'cement' }[type], { x, y, z, ref: 5, max: 45 }); if (type === 'fire') this.loops.set(id, this.aud.loop('fire', { x, y: y + 0.3, z, ref: 4, max: 26, gain: 0.8 })); }
  e_zonex([, id]) { this.fx.zoneEnd(id); this.env.zones = this.env.zones.filter((q) => q.id !== id); const l = this.loops.get(id); if (l) { l.stop(0.5); this.loops.delete(id); } }
  e_smoke([, id, x, y, z, r, delay, dur, look, team]) { this.fx.smoke(id, x, y, z, r, delay, dur, look, team); this.aud.play('smoke', { x, y, z, at: delay, ref: 5, max: 40 }); }
  e_curtain([, id, x, y, z, yaw, len, h, dur, team]) { this.fx.curtain(id, x, y, z, yaw, len, h, dur, team); this.aud.play('static', { x, y: y + 1.5, z, at: 0.4, ref: 6, max: 45 }); this.loops.set(id, this.aud.loop('static', { x, y: y + 1.5, z, ref: 3, max: 14, gain: 0.3 })); }
  e_gad([, id, type, x, y, z, yaw, team, own]) { this.fx.gadget(id, type, x, y, z, yaw, team, own); if (type === 'springboard') { const p = ABILITY.springboard.p; this.env.pads.push({ x, y, z, r: p.r, v: p.v, id }); } if (own !== this.id && this.t > 1 && !(this.foeTeam(team) && (type === 'quickset' || type === 'seedmine'))) this.aud.play('gadplace', { x, y, z, ref: 3, max: 24 }); }
  foeTeam(t) { return t !== this.team; }
  e_gadx([, id, quiet]) { const g = this.fx.gads.get(id); if (g && !quiet) this.aud.play('gadbreak', { x: g.x, y: g.y, z: g.z, max: 40 }); this.fx.gadgetGone(id, quiet); this.env.pads = this.env.pads.filter((p) => p.id !== id); }
  e_gadh([, id]) { const g = this.fx.gads.get(id); if (g) { g.hit = 1; this.aud.play('impactm', { x: g.x, y: g.y, z: g.z, gain: 0.6, max: 24 }); } }
  e_tick([, id, found]) { const g = this.fx.gads.get(id); if (!g) return; const mine = g.team === this.team; if (found) { this.fx.ring(g.x, g.y, g.z, 7.5, 0.7, mine ? ALLY : 0xff5a4a); this.aud.play('alert', { x: g.x, y: g.y, z: g.z, ref: mine ? 12 : 5, max: 60, thru: mine ? 1 : 0 }); } else this.aud.play('tick', { x: g.x, y: g.y, z: g.z, ref: 3, max: 13 }); }
  e_turret([, id, yaw]) { const g = this.fx.gads.get(id); if (g) { g.want = yaw; g.act = g.t; this.aud.play('turlock', { x: g.x, y: g.y + 0.6, z: g.z, ref: 5, max: 40 }); } }
  e_tfire([, id, yaw, x, y, z]) { const g = this.fx.gads.get(id); if (!g) return; g.want = yaw; g.act = g.t; g.kick = 1; const ox = g.x - Math.sin(yaw) * 0.4, oy = g.y + 0.62, oz = g.z - Math.cos(yaw) * 0.4; this.fx.muzzle(ox, oy, oz, -Math.sin(yaw), 0, -Math.cos(yaw), 0.6); this.fx.tracer(ox, oy, oz, x, y, z, 0xffe08a, 0.009); this.aud.play('turret', { x: ox, y: oy, z: oz, ref: 6, max: 50 }); }
  e_trap([, type, x, y, z, team]) { this.aud.play('trap', { x, y, z, ref: 6, max: 40 }); this.fx.ring(x, y, z, 2.4, 0.35, type === 'seedmine' ? 0xff7ad0 : 0xffd23f); if (team === this.team) this.hud.toast(type === 'seedmine' ? 'Seed mine triggered' : 'Quickset trap triggered'); }
  e_wall([, ids, yaw, segW, h, team]) { for (const [wid, x, y, z] of ids) { const s = makeSolid(rotBoxPts(x, z, segW - 0.02, 0.5, -yaw), y - 0.3, y + h, { mat: 'brick', flags: F_ALL & ~(F_DRAW | F_BAKE), pen: 9 }); s.tag = 'wall'; s.wid = wid; s.wteam = team; this.world.addDyn(s); } this.fx.wall(ids, yaw, segW, h); const c = ids[(ids.length / 2) | 0]; this.aud.play('wall', { x: c[1], y: c[2] + 1, z: c[3], ref: 6, max: 50 }); }
  e_wallx([, wid]) { const w = this.fx.walls.get(wid); if (w) this.aud.play('crumble', { x: w.x, y: w.y + 1, z: w.z, ref: 6, max: 50 }); this.fx.wallGone(wid); for (const s of [...this.world.dyn]) if (s.wid === wid) this.world.removeDyn(s); }
  e_wallh([, wid, k]) { const w = this.fx.walls.get(wid); if (w) this.aud.play('brick', { x: w.x, y: w.y + 1, z: w.z, gain: 0.7, max: 30 }); this.fx.wallHurt(wid, k); }
  e_flash([, x, y, z]) { this.fx.p({ x, y, z, t: 0.16, s: 0.5, e: 2.2, c: 0xffffff, a: 1, add: 1, sh: 0 }); this.fx.sparks(x, y, z, 0xffffff, 12, 5); this.aud.play('flash', { x, y, z, ref: 10, max: 70 }); }
  e_blind([, dur]) { this.blind = Math.max(this.blind, dur); this.blindD = Math.max(0.3, this.blind); if (dur > 0.8) this.aud.play('ring', { gain: clamp(dur / 2, 0.3, 0.9) }); }
  e_blinded([, id, dur]) { const r = this.rem.get(id); if (r) r.blindT = this.t + dur; }
  e_conc([, id, dur]) { if (id === this.id) { this.conc = Math.max(this.conc, dur); this.aud.play('conc', { gain: 0.9 }); this.fx.shake = Math.min(1.3, this.fx.shake + 0.8); } else this.aud.play('conc', { ...this.at(id), gain: 0.5, max: 26 }); }
  e_sup([, id, dur]) { if (id === this.id) { this.hud.toast('Your abilities are jammed'); this.aud.ui_('offair', 0.6); } }
  e_lights([, team, dur]) { this.aud.ui_('lights', 0.9); if (team !== this.team) this.hud.banner('Lights out', 'You can only see a few metres', 'bad', 2.4); }
  e_boom([, x, y, z, r, kind]) { this.fx.boom(x, y, z, r, { seedmine: 0xff7ad0, stoneskipper: 0xffb21a }[kind]); this.aud.play('boom', { x, y, z, ref: 12, max: 110, rate: kind === 'cinder' ? 0.85 : 1 }); }
  e_bass([, x, y, z, r]) { this.fx.ring(x, y, z, r, 0.45, 0x3f8cff, { dome: 1 }); this.fx.kick(x, y, z, 0.6, 16); this.aud.play('bass', { x, y, z, ref: 9, max: 70 }); }
  e_shock([, ab, x, y, z, yaw, len, w, speed]) { this.waves = this.waves || []; this.waves.push({ ab, x, y, z, dx: -Math.sin(yaw), dz: -Math.cos(yaw), d: 0, len, w, sp: speed, t: -0.2, ac: 0 }); this.aud.play('quake', { x, y, z, ref: ab === 'landslide' ? 20 : 9, max: ab === 'landslide' ? 160 : 80, thru: 1, rate: ab === 'landslide' ? 0.8 : 1.15 }); }
  e_fake([, x, y, z, wid]) { const w = WEAPONS[wid] || WEAPONS[1]; this.aud.shot(w, { x, y, z }); this.fx.p({ x, y: y + 0.1, z, t: 0.05, s: 0.2, c: 0xffc25a, add: 1, sh: 0 }); }
  e_ping([, x, y, z, r, team]) { this.fx.ring(x, y, z, r * 0.6, 0.9, team === this.team ? 0x3f8cff : 0xff5a4a, { dome: 1 }); this.aud.play('ping', { x, y, z, ref: 8, max: 70 }); }
  e_wave([, pid]) { const f = this.foe(pid); this.hud.sweep(f); this.aud.ui_('wave', 0.8); }
  e_pulse([, pid, x, y, z, r]) { this.fx.ring(x, y - 1, z, r, 0.6, 0x35d6c3, { dome: 1 }); this.aud.play('offair', { x, y, z, ref: 14, max: 90, thru: 1 }); }
  e_heal([, by, to]) { const p = this.at(to); this.fx.heal(p.x, p.y - 1, p.z); this.aud.play('heal', { x: p.x, y: p.y, z: p.z, ref: 5, max: 30, thru: to === this.id ? 1 : 0 }); if (to === this.id) this.hud.toast(by === this.id ? 'Healing yourself' : this.name(by) + ' is healing you'); }
  e_revive([, by, to, x, y, z]) { this.fx.ring(x, y, z, 2.2, 1.6, 0xff7ad0, { lin: 1 }); this.aud.play('revive', { x, y, z, ref: 10, max: 70 }); this.reviving = { x, y, z, t: 1.6 }; if (to === this.id) this.hud.toast(this.name(by) + ' is bringing you back'); }
  e_tp([, id, ox, oy, oz, x, y, z]) { if (id === this.id) return; this.fx.sparks(ox, oy + 1, oz, 0x35d6c3, 18, 3); this.fx.sparks(x, y + 1, z, 0x35d6c3, 18, 3); this.aud.play('rewind', { x: ox, y: oy, z: oz, max: 40 }); this.aud.play('rewind', { x, y, z, max: 40 }); const r = this.rem.get(id); if (r) r.buf.length = 0; }
  e_radio([, id, c, team]) { if (team !== this.team) return; this.aud.ui_('radio', 0.7); this.hud.say(this.name(id), { A: 'Go to site A', B: 'Go to site B', follow: 'Follow me', hold: 'Hold your spot', free: 'Do your own thing' }[c], 'team'); }
  e_mark([, id, x, y, z, team]) { if (team !== this.team && !this.ffa) return; if (this.ffa && id !== this.id) return; this.marks = this.marks.filter((m) => m.id !== id); this.marks.push({ id, x, y, z, t: 0 }); this.aud.ui_('mark', 0.7); }

  // ---------------------------------------------------------------- controls that are not held buttons
  select(n) { if (this.ps.alive) this.sels.push(n); }
  cycle(d) { const s = this.ps, own = [1, 2, 3, 4].filter((n) => (n === 1 ? s.w1 : n === 2 ? s.w2 : n === 4 ? s.charge : 1)), i = own.indexOf(s.slot); this.select(own[(i + d + own.length) % own.length] || 2); }
  markSpot() { const c = this.cam; dirFrom(this.yaw, this.pitch, _d); if (this.world.raycast(c.x, c.y, c.z, _d.x, _d.y, _d.z, 150, F_SHOT, _h)) this.net.send({ t: 'mark', x: c.x + _d.x * _h.t, y: c.y + _d.y * _h.t + 0.05, z: c.z + _d.z * _h.t }); }
  mates() { return [...this.rem.values()].filter((r) => r.fl & 1 && !this.foe(r.id)); }
  nextSpec(d = 1) { const l = this.mates(); if (!l.length) { this.spec = 0; return; } const i = l.findIndex((r) => r.id === this.spec); this.spec = l[(i + d + l.length) % l.length].id; this.specYaw = null; }

  // ---------------------------------------------------------------- frame
  frame(dt) {
    const inp = this.inp, ps = this.ps, E = this.E; this.t += dt; const w = curWeapon(ps);
    const k = (0.07 * DEG * S.sens) / Math.pow(this.zoom, 1) * (this.zoom > 1.05 ? S.scopeSens : 1), mx = inp.dx, my = inp.dy; inp.dx = inp.dy = 0;
    if (ps.alive || !this.spec) { this.yaw = wrap(this.yaw - mx * k); this.pitch = clamp(this.pitch - my * k * (S.invertY ? -1 : 1), -1.55, 1.55); } else { this.specYaw = (this.specYaw || 0) - mx * k; }
    // others: figure out which moment in the past we are drawing
    const want = clamp(58 + this.jit * 1.15, 62, 220); this.delay += (want - this.delay) * Math.min(1, dt * 1.5); this.rt = this.now() - this.delay; this.pose(dt);
    // our own fixed-rate simulation
    this.acc = Math.min(this.acc + dt, 0.25); const out = []; while (this.acc >= DT) { this.acc -= DT; this.tick(out); } for (let i = 0; i < out.length; i += 10) this.net.raw(['c', ...out.slice(i, i + 10)]);
    this.camera(dt); this.look(dt, mx, my, w); this.world3d(dt); this.pre.update(dt); this.view.update(dt, E.cam); this.fx.update(dt, this.t); this.timers(dt); this.aud.listen(this.cam.x, this.cam.y, this.cam.z, E.cam.rotation.y); this.aud.update(this.t); this.hud.update(this, dt);
  }

  /** Interpolate every other player and drive their models. */
  pose(dt) {
    const T = this.rt; this.pm.multiplyMatrices(this.E.cam.projectionMatrix, this.E.cam.matrixWorldInverse); this.fr.setFromProjectionMatrix(this.pm); let i = 0;
    for (const r of this.rem.values()) {
      const b = r.buf, s = r.s; if (b.length) {
        while (b.length > 2 && b[1].t <= T) b.shift(); const a = b[0], c = b[1] || a, span = c.t - a.t, u = span > 0 ? clamp((T - a.t) / span, 0, 1.6) : 0, jump = Math.hypot(c.x - a.x, c.z - a.z) > 3.4 || Math.abs(c.y - a.y) > 3, v = jump ? (u > 0.5 ? 1 : 0) : u; const ox = s.x, oy = s.y, oz = s.z; s.x = lerp(a.x, c.x, v); s.y = lerp(a.y, c.y, Math.min(1, v)); s.z = lerp(a.z, c.z, v); const vv = Math.min(1, v); s.yaw = lerpAngle(a.yaw, c.yaw, vv); s.pitch = lerp(a.pitch, c.pitch, vv); const n = v < 0.5 ? a : c; r.fl = n.fl; r.it = n.it; r.hp = n.hp; s.cr += ((r.fl & 2 ? 1 : 0) - s.cr) * Math.min(1, dt * 16);
        if (span > 0 && !jump) { const q = 1000 / span; r.vx = (c.x - a.x) * q; r.vy = (c.y - a.y) * q; r.vz = (c.z - a.z) * q; } else r.vx = r.vy = r.vz = 0; if (r.fl & 1 && !jump) this.walk(r, Math.hypot(s.x - ox, s.z - oz), dt);
      }
      const on = r.fl & 1, m = on || r.down ? this.model(r) : r.m, sl = i++; if (!m) { this.fx.shadow(sl, 0, 0, 0, 0); continue; } if (!on && !r.down) { m.root.visible = false; this.fx.shadow(sl, 0, 0, 0, 0); continue; }
      if (r.down) { const t = this.t - r.down; if (!on) { m.root.visible = this.rounds || t < 2.7; if (t < 1.6) this.anim(r, m, dt); this.fx.shadow(sl, s.x, s.y, s.z, 0.45); continue; } r.down = 0; m.live(); }
      m.root.position.set(s.x, s.y, s.z); m.root.rotation.y = s.yaw; const foe = this.foe(r.id), cl = r.fl & 64, near = dist2(s.x, s.z, this.cam.x, this.cam.z); this._sp.center.set(s.x, s.y + 0.95, s.z); const inView = this.fr.intersectsSphere(this._sp), hideSelf = this.spec === r.id && this.firstSpec; m.root.visible = inView && !hideSelf; const u = m.mat.uniforms, al = cl ? (foe ? clamp(0.22 - near * 0.012, 0.045, 0.2) : 0.35) : 1; u.uAlpha.value += (al - u.uAlpha.value) * Math.min(1, dt * 9); m.mat.transparent = u.uAlpha.value < 0.985; this.fx.shadow(sl, s.x, s.y, s.z, inView && near < 60 ? 0.62 * u.uAlpha.value : 0);
      if (inView) { this.view.probes.at(s.x, s.z, this.li); const L = this.li, q = Math.min(1, dt * 12); u.uUp.value.lerp(L.up, q); u.uMid.value.lerp(L.mid, q); u.uDn.value.lerp(L.dn, q); u.uSun.value.lerp(L.sun, q); const od = r.fl & 16384 ? 0.12 + Math.sin(this.t * 14) * 0.05 : 0, bl = r.blindT > this.t ? 0.5 : 0; u.uAdd.value.setRGB(od * 1.4 + bl, od * 0.6 + bl, bl); this.anim(r, m, dt); }
      m.setGhost(foe && r.fl & 1024 ? 1 : 0, ENEMY[S.enemy]); if (r.fl & 16384 && inView && Math.random() < dt * 20) this.fx.p({ x: s.x + (Math.random() - 0.5) * 0.5, y: s.y + Math.random() * 1.4, z: s.z + (Math.random() - 0.5) * 0.5, vy: 1.3, t: 0.5, s: 0.09, e: 0.01, c: 0xff8a2a, a: 0.8, add: 1, sh: 7, r: 0 });
    }
    for (; i < 14; i++) this.fx.shadow(i, 0, 0, 0, 0);
  }
  anim(r, m, dt) { const s = r.s, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), f = -r.vx * sy - r.vz * cy, q = r.vx * cy - r.vz * sy; m.setItem(r.it); m.update(dt, { f, r: q, vy: r.vy, gnd: r.fl & 4 ? 1 : 0, cr: s.cr, pitch: s.pitch, act: r.fl & 32 ? 1 : 0, rel: r.fl & 8 ? 1 : 0, yaw: s.yaw }); }
  walk(r, d, dt) { const sp = Math.hypot(r.vx, r.vz); if (!(r.fl & 4) || sp < 3.9 || d > 1.5) { if (!(r.fl & 4)) r.walk = 1.4; return; } r.walk += d; if (r.walk > 2.2) { r.walk = 0; this.aud.step(this.floor(r.s.x, r.s.y, r.s.z), { x: r.s.x, y: r.s.y + 0.1, z: r.s.z, gain: this.foe(r.id) ? 1 : 0.45 }); } }

  camera(dt) {
    const E = this.E, c = E.cam, ps = this.ps, p = this.prev, a = this.acc / DT, D = Math.exp(-dt * 13); this.err.multiplyScalar(D); this.stepY *= Math.exp(-dt * 15); this.dipV += (-this.dip * 190 - this.dipV * 20) * dt; this.dip += this.dipV * dt;
    const sh = this.fx.shake * this.fx.shake, n = this.t * 34, rx = (Math.sin(n) + Math.sin(n * 1.7 + 1)) * 0.011 * sh, ry = (Math.sin(n * 1.3 + 2) + Math.sin(n * 2.1)) * 0.011 * sh, cs = this.conc > 0 ? Math.min(1, this.conc) : 0; this.firstSpec = false;
    if (ps.alive) {
      const cr = lerp(p.cr, ps.cr, a), ey = 1.64 - 0.52 * cr; this.eye.set(lerp(p.x, ps.x, a) + this.err.x, lerp(p.y, ps.y, a) + ey + this.err.y + this.stepY + this.dip * 0.06, lerp(p.z, ps.z, a) + this.err.z); c.position.copy(this.eye);
      c.rotation.set(this.pitch + lerp(p.pp, ps.pp, a) + rx + cs * Math.sin(this.t * 2.3) * 0.03, this.yaw + lerp(p.py, ps.py, a) + ry + cs * Math.sin(this.t * 1.7) * 0.035, cs * Math.sin(this.t * 1.9) * 0.09);
    } else {
      this.deadT += dt; const d = this.deathAt; if (this.deadT > 2.4 && this.rounds && (!this.spec || !this.mates().some((r) => r.id === this.spec))) { const had = this.spec; this.spec = 0; this.nextSpec(); if (!this.spec && had) this.spec = 0; }
      const r = this.spec && this.rem.get(this.spec);
      if (r) { // over the shoulder of a teammate
        const s = r.s, yaw = s.yaw + (this.specYaw || 0), pt = clamp(s.pitch * 0.7 - 0.12, -1, 0.8), hy = s.y + 1.72 - s.cr * 0.45; dirFrom(yaw, pt, _d); const rxx = Math.cos(yaw) * 0.45, rzz = -Math.sin(yaw) * 0.45; let q = 2.5; const l = Math.hypot(-_d.x * q + rxx, -_d.y * q, -_d.z * q + rzz), dx = (-_d.x * q + rxx) / l, dy = (-_d.y * q) / l, dz = (-_d.z * q + rzz) / l; let t = l; if (this.world.raycast(s.x, hy, s.z, dx, dy, dz, l + 0.25, F_SIGHT | F_SHOT, _h)) t = Math.max(0.15, _h.t - 0.25); _w.set(s.x + dx * t, hy + dy * t, s.z + dz * t); if (this.specLast !== r.id) { c.position.copy(_w); this.specLast = r.id; } else c.position.lerp(_w, Math.min(1, dt * 16)); c.rotation.set(pt, yaw, 0); this.yaw = s.yaw;
      } else if (d) { const k = smooth(this.deadT / 0.7), kr = this.rem.get(this.killer); let yaw = d.yaw, pit = d.pitch; if (kr && this.killer) { const q = smooth((this.deadT - 0.25) / 0.7), dx = kr.s.x - d.x, dz = kr.s.z - d.z; yaw = lerpAngle(d.yaw, Math.atan2(-dx, -dz), q); pit = lerp(d.pitch, Math.atan2(kr.s.y + 1.3 - (d.floor + 0.5), Math.hypot(dx, dz)), q); } c.position.set(d.x, lerp(d.y, d.floor + 0.42, k), d.z); c.rotation.set(pit, yaw, k * 0.16); this.specLast = 0; }
    }
    c.updateMatrixWorld();
  }

  /** Field of view, scope, first-person arms and what your eyes can see. */
  look(dt, mx, my, w) {
    const E = this.E, ps = this.ps, z = ps.alive && ps.zoom && w && w.ads ? (ps.zoom === 2 ? w.ads.zoom2 : w.ads.zoom) : 1; this.zoom += (z - this.zoom) * Math.min(1, dt * 19); if (Math.abs(z - this.zoom) < 0.005) this.zoom = z; if (this.zoomWas !== ps.zoom) { if (w && w.scope && ps.alive) this.aud.play('zoom', { gain: 0.8 }); this.zoomWas = ps.zoom; }
    const base = Math.tan((S.fov * DEG) / 2) / (16 / 9), f = (2 * Math.atan(base / this.zoom)) / DEG; if (Math.abs(f - E.fov) > 0.004) E.setFov(f);
    const vm = this.vm; vm.hidden = !ps.alive; const it = ps.slot <= 3 ? (w ? w.idx : 0) : ps.slot === 4 ? 50 : 55 + ps.slot; vm.setItem(it); this.view.probes.at(this.eye.x, this.eye.z, this.li); const L = this.vl || (this.vl = newLight()), q = Math.min(1, dt * 9); L.up.lerp(this.li.up, q); L.mid.lerp(this.li.mid, q); L.dn.lerp(this.li.dn, q); L.sun.lerp(this.li.sun, q);
    if (this.inspect) { vm.inspect(); this.inspect = 0; } const sp = Math.hypot(ps.vx, ps.vz), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); vm.update(dt, { ps, quat: E.cam.quaternion, light: L, dx: mx, dy: my, speed: sp, strafe: (ps.vx * cy - ps.vz * sy) / 6 }); vm.mat.transparent = ps.cloakT > 0; vm.mat.uniforms.uAlpha.value = ps.cloakT > 0 ? 0.4 : 1; if (ps.odT > 0) { const o = 0.05 + Math.sin(this.t * 12) * 0.03; vm.mat.uniforms.uAdd.value.r += o * 1.5; vm.mat.uniforms.uAdd.value.g += o * 0.6; } E.showVM = ps.alive && vm.root.visible;
    // limits on sight: inside smoke, or while the lights are out
    const sm = this.fx.inSmoke(this.cam.x, this.cam.y, this.cam.z); this.dark += ((this.bits & 1 ? 1 : 0) - this.dark) * Math.min(1, dt * 5); let see = 999; if (this.dark > 0.02) { see = lerp(60, 9, smooth(this.dark)); G.uSeeC.value.setHex(0x05040a); } if (sm > 0.02) { see = Math.min(see, lerp(16, 2.1, sm)); G.uSeeC.value.setHex(this.fx.smLook === 'snow' ? 0xa9c2c8 : 0x82769f); G.uSeeC.value.r **= 2; G.uSeeC.value.g **= 2; G.uSeeC.value.b **= 2; } G.uSee.value = see; this.smokeK = sm; G.uExp.value = (this.map.night ? 1.25 : 1) * (S.bright / 100);
  }

  world3d(dt) {
    if (this.waves) for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i]; w.t += dt; if (w.t < 0) continue; w.d += w.sp * dt; w.ac += dt * (w.ab === 'landslide' ? 190 : 80) * this.fx.q; const half = (w.w / 2) * (w.ab === 'landslide' ? 0.35 + 0.65 * Math.min(1, w.d / 16) : 1);
      while (w.ac > 1) { w.ac--; const o = (Math.random() * 2 - 1) * half, d = w.d - Math.random() * 1.6, x = w.x + w.dx * d - w.dz * o, z = w.z + w.dz * d + w.dx * o, g = this.world.groundAt(x, z, w.y + 2.5, 3, 0.05); if (g < -9) continue; const big = Math.random() < 0.3; this.fx.p({ x, y: g + 0.1, z, vx: (Math.random() - 0.5) * 1.6, vy: 1.8 + Math.random() * 3.4, vz: (Math.random() - 0.5) * 1.6, t: 0.55 + Math.random() * 0.4, s: big ? 0.09 : 0.2, e: big ? 0.07 : 0.85, c: big ? 0x8a7a66 : 0xc9b79a, a: big ? 1 : 0.42, sh: big ? 4 : 2, g: big ? 13 : 3, spin: 7, floor: g + 0.03 }); }
      if (Math.abs((this.cam.x - w.x) * w.dx + (this.cam.z - w.z) * w.dz - w.d) < 5) this.fx.shake = Math.max(this.fx.shake, 0.42); if (w.d > w.len) this.waves.splice(i, 1);
    }
    if (this.reviving) { const r = this.reviving; r.t -= dt; if (Math.random() < dt * 40) this.fx.p({ x: r.x + (Math.random() - 0.5) * 1.3, y: r.y + 0.1, z: r.z + (Math.random() - 0.5) * 1.3, vy: 1.6, t: 0.9, s: 0.06, c: Math.random() < 0.5 ? 0xff9ad8 : 0x9fe87a, add: 0.7, sh: 6, r: 0 }); if (r.t <= 0) this.reviving = null; }
    for (let i = this.marks.length - 1; i >= 0; i--) { this.marks[i].t += dt; if (this.marks[i].t > 6) this.marks.splice(i, 1); }
    if (this.ps.mk) { const p = this.ps; if (Math.random() < dt * 14) this.fx.p({ x: p.mkx + (Math.random() - 0.5) * 0.6, y: p.mky + 0.05, z: p.mkz + (Math.random() - 0.5) * 0.6, vy: 0.9, t: 0.8, s: 0.03, c: 0x35d6c3, add: 1, sh: 1 }); }
  }

  timers(dt) {
    const st = this.st, left = this.left(); this.conc = Math.max(0, this.conc - dt); if (this.blind > 0) this.blind = Math.max(0, this.blind - dt); this.aud.muffle(Math.max(clamp(this.blind / 1.6, 0, 0.75), this.conc > 0 ? 0.55 : 0, this.smokeK * 0.1));
    if (st.phase === 'planted' && this.fx.charge && this.env.charge) { this.beepT -= dt; if (this.beepT <= 0) { const c = this.fx.charge; this.beepT = left > 25 ? 1 : left > 12 ? 0.5 : left > 5 ? 0.25 : 0.125; c.beat = 1; this.aud.play('beep', { x: c.x, y: c.y + 0.3, z: c.z, ref: 9, max: 75, vary: 0, rate: left < 5 ? 1.12 : 1 }); } }
    if (st.phase === 'buy' || (st.phase === 'live' && this.mode === 'plant')) { const s = Math.ceil(left); if (s !== this.lastCount) { this.lastCount = s; if (st.phase === 'buy' ? s <= 3 && s > 0 : s === 10) this.aud.ui_('count', 0.8, st.phase === 'buy' ? 1 : 0.75); } }
    const act = this.ps.act; if (act && this.ps.alive) { this.actT = (this.actT || 0) - dt; if (this.actT <= 0) { this.actT = act === 1 ? 0.24 : 0.32; this.aud.play('armtick', { gain: 0.8, rate: act === 1 ? 1 + this.ps.actT * 0.08 : 0.8 }); } } else this.actT = 0;
  }

  dispose() {
    for (const r of this.rem.values()) if (r.m) r.m.dispose(); this.rem.clear(); this.pre.dispose(); this.fx.dispose(); this.vm.root.removeFromParent(); this.vm.mat.dispose(); for (const l of this.loops.values()) l.stop(); this.view.setGates(false, 1); this.E.showVM = false; this.aud.occl = null; this.aud.muffle(0); G.uSee.value = 999; G.uExp.value = (this.map.night ? 1.25 : 1) * (S.bright / 100);
  }
}
export { projStep, throwVel, PROJ_OPT, abReady, canPlantHere, canDefuseHere, spreadOf, packPS, H_STAND };
