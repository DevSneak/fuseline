// Player simulation: movement, weapon handling, ability use, plant/defuse.
// Runs identically on the client (prediction) and the server (authority), one fixed step per command.

import { clamp, approach, dirFrom, rayVCapsule, raySphere, DEG } from './math.js';
import { WEAPONS, MELEE, kickAt } from './weapons.js';
import { AGENTS } from './agents.js';
import { F_SHOT, newHit } from './world.js';

export const TICK = 60;
export const DT = 1 / TICK;

export const RUN = 6.05;        // metres per second holding melee
export const R_BODY = 0.36;
export const R_FOOT = 0.22;
export const H_STAND = 1.8;
export const H_CROUCH = 1.28;
export const EYE_STAND = 1.64;
export const EYE_CROUCH = 1.12;
export const STEP = 0.46;
export const STEP_AIR = 0.2;
export const GRAV = 17.5;
export const JUMP = 6.2;
export const PLANT_T = 3.6;
export const DEFUSE_T = 7;
export const DEFUSE_R = 1.7;

export const BTN = { F: 1, B: 2, L: 4, R: 8, JUMP: 16, CROUCH: 32, WALK: 64, FIRE: 128, ALT: 256, RELOAD: 512, USE: 1024, DROP: 2048, INSPECT: 4096 };

// slot numbers: 1 primary, 2 sidearm, 3 melee, 4 the charge, 5-8 abilities
export const S_PRIM = 1, S_SIDE = 2, S_MELEE = 3, S_CHARGE = 4, S_AB = 5;

export function newPS() {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gnd: 1, cr: 0, yaw: 0, pitch: 0, landT: 0, jl: 0,
    slot: 2, last: 3, eqT: 0, fireT: 0, relT: 0, rec: 0, pp: 0, py: 0, sinceT: 9, latch: 0, burst: 0, zoom: 0, zl: 0,
    w1: 0, m1: 0, r1: 0, w2: 1, m2: 12, r2: 36,
    c0: 0, c1: 0, c2: 0, c3: 0, d0: 0, d1: 0, d2: 0, ux: 0,
    dashT: 0, dashX: 0, dashZ: 0, stimT: 0, odT: 0, cloakT: 0, concT: 0, slowT: 0, slowM: 1, supT: 0, lockT: 0,
    mk: 0, mkx: 0, mky: 0, mkz: 0, mkT: 0,
    act: 0, actT: 0, ul: 0, charge: 0, hp: 100, sh: 0, alive: 0,
    // identity (not synced every snapshot)
    id: 0, team: 0, agent: 0, inf: 0,
  };
}

// Fields sent to the owning client for reconciliation.
export const PS_FIELDS = [
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'gnd', 'cr', 'landT', 'jl',
  'slot', 'last', 'eqT', 'fireT', 'relT', 'rec', 'pp', 'py', 'sinceT', 'latch', 'burst', 'zoom', 'zl',
  'w1', 'm1', 'r1', 'w2', 'm2', 'r2', 'c0', 'c1', 'c2', 'c3', 'd0', 'd1', 'd2', 'ux',
  'dashT', 'dashX', 'dashZ', 'stimT', 'odT', 'cloakT', 'concT', 'slowT', 'slowM', 'supT', 'lockT',
  'mk', 'mkx', 'mky', 'mkz', 'mkT', 'act', 'actT', 'ul', 'charge', 'hp', 'sh', 'alive',
];
export function packPS(ps) {
  const out = new Array(PS_FIELDS.length);
  for (let i = 0; i < PS_FIELDS.length; i++) out[i] = Math.round(ps[PS_FIELDS[i]] * 10000) / 10000;
  return out;
}
export function unpackPS(ps, a) { for (let i = 0; i < PS_FIELDS.length; i++) ps[PS_FIELDS[i]] = a[i]; return ps; }

/** True when two states differ enough that the client should correct itself. */
export function psDiffers(a, arr) {
  for (let i = 0; i < PS_FIELDS.length; i++) {
    const k = PS_FIELDS[i], d = Math.abs(a[k] - arr[i]);
    if (d > (i < 3 ? 0.012 : i < 6 ? 0.06 : 0.02)) return true;
  }
  return false;
}

export const agentOf = (ps) => AGENTS[ps.agent];
export const abilityOf = (ps, k) => AGENTS[ps.agent].ab[k];

export function curWeapon(ps) {
  if (ps.slot === S_PRIM) return WEAPONS[ps.w1];
  if (ps.slot === S_SIDE) return WEAPONS[ps.w2];
  if (ps.slot === S_MELEE) return WEAPONS[MELEE];
  return null;
}
export const eyeY = (ps) => ps.y + EYE_STAND + (EYE_CROUCH - EYE_STAND) * ps.cr;
export const bodyH = (ps) => H_STAND + (H_CROUCH - H_STAND) * ps.cr;

/** Charges left for an ability slot. For ultimates this is 1 when ready. */
export function abReady(ps, k) {
  if (k === 3) return ps.ux > 0 || ps.c3 >= abilityOf(ps, 3).pts;
  if (abilityOf(ps, k).id === 'rewind' && ps.mk) return true;
  return ps['c' + k] > 0;
}

function spend(ps, k) {
  const ab = abilityOf(ps, k);
  if (ps.inf) return;
  if (k === 3) {
    if (ps.ux > 0) ps.ux--;
    else { ps.c3 = 0; ps.ux = ab.uses - 1; }
    return;
  }
  ps['c' + k]--;
  if (ab.cd && ps['d' + k] <= 0) ps['d' + k] = ab.cd;
}

/** Current spread in degrees. */
export function spreadOf(ps, w) {
  if (w.cls === 'melee') return 0;
  const zoomed = ps.zoom && w.ads;
  let s = zoomed ? w.ads.spr : w.spr;
  if (ps.cr > 0.6) s *= 0.8;
  const sp = Math.hypot(ps.vx, ps.vz);
  s += w.sprMove * clamp((sp - 1.7) / 3.4, 0, 1);
  if (!ps.gnd) s += w.sprAir;
  else if (ps.landT > 0) s += w.sprAir * 0.3 * (ps.landT / 0.2);
  s += Math.min(w.bloomMax, ps.rec * w.bloom);
  if (ps.concT > 0) s += 1.2;
  return s;
}

const _k = { p: 0, y: 0 };
const _p = { x: 0, z: 0, cx: 0, cz: 0, onHit: null };
const _vel = { x: 0, z: 0 };
_p.onHit = (nx, nz) => {
  const d = _vel.x * nx + _vel.z * nz;
  if (d < 0) { _vel.x -= nx * d; _vel.z -= nz * d; }
};

export function inSite(env, x, z, y) {
  for (const s of env.sites) if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && Math.abs(y - s.y) < 1.6) return s;
  return null;
}

function setSlot(ps, slot) {
  if (ps.slot === slot) return;
  if (ps.slot <= 3) ps.last = ps.slot;
  ps.slot = slot;
  ps.relT = 0; ps.zoom = 0; ps.burst = 0; ps.latch = 1; ps.rec = 0;
  const w = curWeapon(ps);
  ps.eqT = w ? w.equip * (ps.stimT > 0 ? 0.7 : 1) : 0.28;
  ps.fireT = 0;
}
export function bestSlot(ps) { return ps.w1 ? S_PRIM : ps.w2 ? S_SIDE : S_MELEE; }

export function canPlantHere(ps, env) {
  return ps.charge && ps.gnd && env.phase === 'live' && !!inSite(env, ps.x, ps.z, ps.y);
}
export function canDefuseHere(ps, env) {
  const c = env.charge;
  return env.phase === 'planted' && c && ps.team === env.defTeam && ps.gnd && Math.abs(c.y - ps.y) < 1.4 && Math.hypot(c.x - ps.x, c.z - ps.z) < DEFUSE_R;
}

/**
 * Advance one player by one tick.
 * cmd: {seq, btn, yaw, pitch, sel}
 * env: {world, phase, frozen, sites, zones, pads, charge, defTeam, peace}
 * ctx: callbacks {fire, cast, deny, planted, defused, use, drop, jump, land, bounce, reload, slot, rewind, canCast}
 */
export function simStep(ps, cmd, env, ctx) {
  const dt = DT;
  ps.yaw = cmd.yaw;
  ps.pitch = clamp(cmd.pitch, -1.55, 1.55);
  if (!ps.alive) return;
  const btn = cmd.btn;

  // ---- timers
  if (ps.landT > 0) ps.landT = Math.max(0, ps.landT - dt);
  if (ps.eqT > 0) ps.eqT = Math.max(0, ps.eqT - dt);
  if (ps.stimT > 0) ps.stimT = Math.max(0, ps.stimT - dt);
  if (ps.odT > 0) ps.odT = Math.max(0, ps.odT - dt);
  if (ps.cloakT > 0) ps.cloakT = Math.max(0, ps.cloakT - dt);
  if (ps.concT > 0) ps.concT = Math.max(0, ps.concT - dt);
  if (ps.supT > 0) ps.supT = Math.max(0, ps.supT - dt);
  if (ps.lockT > 0) ps.lockT = Math.max(0, ps.lockT - dt);
  if (ps.slowT > 0) { ps.slowT = Math.max(0, ps.slowT - dt); if (ps.slowT === 0) ps.slowM = 1; }
  if (ps.mkT > 0) { ps.mkT -= dt; if (ps.mkT <= 0) { ps.mkT = 0; ps.mk = 0; } }
  const ag = AGENTS[ps.agent];
  for (let k = 0; k < 3; k++) {
    const dk = 'd' + k;
    if (ps[dk] > 0 && env.phase !== 'buy') {
      ps[dk] -= dt;
      if (ps[dk] <= 0) {
        ps[dk] = 0;
        if (ps['c' + k] < ag.ab[k].max) ps['c' + k]++;
        if (ag.ab[k].cd && ps['c' + k] < ag.ab[k].free) ps[dk] = ag.ab[k].cd;
      }
    }
  }
  if (ps.relT > 0) {
    ps.relT -= dt * (ps.stimT > 0 ? 1.35 : 1);
    if (ps.relT <= 0) {
      ps.relT = 0;
      const n = ps.slot, w = curWeapon(ps);
      if (w && w.mag) {
        const mk = 'm' + n, rk = 'r' + n;
        const take = ps.inf ? w.mag - ps[mk] : Math.min(w.mag - ps[mk], ps[rk]);
        ps[mk] += take; if (!ps.inf) ps[rk] -= take;
        ps.rec = 0;
      }
    }
  }

  // ---- slot selection and abilities
  const sel = cmd.sel | 0;
  const busy = ps.act !== 0;
  if (sel && !busy && !env.frozen) {
    if (sel === S_PRIM && ps.w1) setSlot(ps, S_PRIM);
    else if (sel === S_SIDE && ps.w2) setSlot(ps, S_SIDE);
    else if (sel === S_MELEE) setSlot(ps, S_MELEE);
    else if (sel === S_CHARGE && ps.charge) setSlot(ps, S_CHARGE);
    else if (sel >= S_AB && sel < S_AB + 4) {
      const k = sel - S_AB, ab = ag.ab[k];
      if (ps.slot === sel) setSlot(ps, ps.last === 1 && !ps.w1 ? bestSlot(ps) : ps.last);
      else if (ps.supT > 0) ctx.deny && ctx.deny(ps, k, 'sup');
      else if (!abReady(ps, k)) ctx.deny && ctx.deny(ps, k, 'empty');
      else if (env.peace && ab.kind !== 'place' && ab.kind !== 'target') ctx.deny && ctx.deny(ps, k, 'peace');
      else if (ab.kind === 'instant') castInstant(ps, k, ab, cmd, env, ctx);
      else setSlot(ps, sel);
    }
  }
  if (ps.slot === S_CHARGE && !ps.charge) setSlot(ps, bestSlot(ps));
  if (ps.slot >= S_AB && (ps.supT > 0 || !abReady(ps, ps.slot - S_AB))) setSlot(ps, ps.last === 1 && !ps.w1 ? bestSlot(ps) : ps.last);

  // ---- use key: plant, defuse, pick up
  const use = btn & BTN.USE;
  const wantPlant = canPlantHere(ps, env) && (use || (ps.slot === S_CHARGE && (btn & BTN.FIRE)));
  const wantDefuse = !wantPlant && use && canDefuseHere(ps, env);
  if (wantPlant) {
    if (ps.act !== 1) { ps.act = 1; ps.actT = 0; ps.zoom = 0; ps.relT = 0; }
    ps.actT += dt;
    if (ps.actT >= PLANT_T) { ps.act = 0; ps.actT = 0; ctx.planted && ctx.planted(ps); }
  } else if (wantDefuse) {
    if (ps.act !== 2) { ps.act = 2; ps.actT = env.charge.half ? DEFUSE_T / 2 : 0; ps.zoom = 0; ps.relT = 0; }
    ps.actT += dt;
    if (ps.actT >= DEFUSE_T / 2 && !env.charge.half && ctx.half) ctx.half(ps);
    if (ps.actT >= DEFUSE_T) { ps.act = 0; ps.actT = 0; ctx.defused && ctx.defused(ps); }
  } else {
    if (ps.act) { ps.act = 0; ps.actT = 0; ps.eqT = Math.max(ps.eqT, 0.45); }
    if (use && !ps.ul && ctx.use) ctx.use(ps);
  }
  ps.ul = use ? 1 : 0;
  if ((btn & BTN.DROP) && ctx.drop) ctx.drop(ps);

  move(ps, btn, env, ctx, dt);
  weapon(ps, cmd, env, ctx, dt);
}

function castInstant(ps, k, ab, cmd, env, ctx) {
  if (ab.id === 'rewind') {
    if (!ps.mk) {
      if (!ps.gnd) { ctx.deny && ctx.deny(ps, k, 'air'); return; }
      spend(ps, k);
      ps.mk = 1; ps.mkx = ps.x; ps.mky = ps.y; ps.mkz = ps.z; ps.mkT = ab.p.life;
      ctx.cast && ctx.cast(ps, k, 0, cmd);
    } else {
      const ox = ps.x, oy = ps.y, oz = ps.z;
      ps.x = ps.mkx; ps.y = ps.mky + 0.02; ps.z = ps.mkz; ps.vx = ps.vy = ps.vz = 0;
      ps.mk = 0; ps.mkT = 0;
      ctx.rewind && ctx.rewind(ps, ox, oy, oz);
    }
    return;
  }
  if (ab.id === 'skipdash') {
    spend(ps, k);
    const b = cmd.btn;
    let f = (b & BTN.F ? 1 : 0) - (b & BTN.B ? 1 : 0), r = (b & BTN.R ? 1 : 0) - (b & BTN.L ? 1 : 0);
    if (!f && !r) f = 1;
    const sy = Math.sin(ps.yaw), cy = Math.cos(ps.yaw), l = Math.hypot(f, r);
    ps.dashX = (-sy * f + cy * r) / l; ps.dashZ = (-cy * f - sy * r) / l; ps.dashT = ab.p.t;
    ps.gnd = 0;
    ctx.cast && ctx.cast(ps, k, 0, cmd);
    return;
  }
  if (ctx.canCast && !ctx.canCast(ps, k)) { ctx.deny && ctx.deny(ps, k, 'target'); return; }
  spend(ps, k);
  if (ab.id === 'sugarrush') ps.stimT = ab.p.dur;
  else if (ab.id === 'fullboil') { ps.odT = ab.p.dur; ps.stimT = Math.max(ps.stimT, 2); }
  else if (ab.id === 'chrysalis') ps.cloakT = ab.p.dur;
  ctx.cast && ctx.cast(ps, k, 0, cmd);
}

export function moveSpeed(ps, btn) {
  const w = curWeapon(ps);
  let sp = RUN * (w ? w.move : 0.96);
  if (ps.zoom && w && w.ads) sp *= w.ads.move;
  if (btn & BTN.WALK) sp *= 0.53;
  sp *= 1 - 0.48 * ps.cr;
  if (ps.stimT > 0) sp *= 1.2;
  if (ps.odT > 0) sp *= 1.08;
  if (ps.concT > 0) sp *= 0.6;
  sp *= ps.slowM;
  if (ps.landT > 0) sp *= 0.88;
  return sp;
}

function move(ps, btn, env, ctx, dt) {
  const world = env.world;
  const locked = env.frozen || ps.act !== 0 || ps.lockT > 0;

  // crouch
  const wantCr = (btn & BTN.CROUCH) && !env.frozen || ps.act !== 0;
  if (wantCr) ps.cr = Math.min(1, ps.cr + dt * 7.5);
  else if (ps.cr > 0) {
    const ceil = world.ceilAt(ps.x, ps.z, ps.y + H_CROUCH * 0.9, R_BODY * 0.9);
    if (ceil >= ps.y + H_STAND) ps.cr = Math.max(0, ps.cr - dt * 7);
  }

  // slowing ground effects from enemies
  if (env.zones) for (const z of env.zones) {
    if (!z.slow || z.team === ps.team) continue;
    const dx = ps.x - z.x, dz = ps.z - z.z;
    if (dx * dx + dz * dz < z.r * z.r && Math.abs(ps.y - z.y) < 1.8) { ps.slowT = 0.35; ps.slowM = Math.min(ps.slowM, z.slow); }
  }

  let f = 0, r = 0;
  if (!locked) {
    f = (btn & BTN.F ? 1 : 0) - (btn & BTN.B ? 1 : 0);
    r = (btn & BTN.R ? 1 : 0) - (btn & BTN.L ? 1 : 0);
  }
  const l = Math.hypot(f, r) || 1;
  const sy = Math.sin(ps.yaw), cy = Math.cos(ps.yaw);
  const wx = (-sy * f + cy * r) / l, wz = (-cy * f - sy * r) / l;
  const moving = f !== 0 || r !== 0;

  if (ps.dashT > 0) {
    ps.dashT -= dt;
    const v = 27;
    ps.vx = ps.dashX * v; ps.vz = ps.dashZ * v; ps.vy = 0;
    if (ps.dashT <= 0) { ps.dashT = 0; ps.vx = ps.dashX * 6; ps.vz = ps.dashZ * 6; }
  } else {
    const sp = moveSpeed(ps, btn);
    const tx = moving ? wx * sp : 0, tz = moving ? wz * sp : 0;
    if (ps.gnd) {
      let dx = tx - ps.vx, dz = tz - ps.vz;
      const dl = Math.hypot(dx, dz), rate = (moving ? 52 : 58) * dt;
      if (dl > rate) { dx *= rate / dl; dz *= rate / dl; }
      ps.vx += dx; ps.vz += dz;
    } else if (moving) {
      // air control: steer without gaining speed
      const cur = Math.hypot(ps.vx, ps.vz), cap = Math.max(cur, sp);
      ps.vx += wx * 13 * dt; ps.vz += wz * 13 * dt;
      const now = Math.hypot(ps.vx, ps.vz);
      if (now > cap) { ps.vx *= cap / now; ps.vz *= cap / now; }
    }
  }

  // jump
  const j = btn & BTN.JUMP;
  if (j && !ps.jl && ps.gnd && !locked && ps.cr < 0.98) {
    ps.vy = JUMP; ps.gnd = 0; ctx.jump && ctx.jump(ps);
  }
  ps.jl = j ? 1 : 0;

  // horizontal move with sub-steps so dashes never tunnel
  const h = bodyH(ps);
  const dist = Math.hypot(ps.vx, ps.vz) * dt;
  const n = Math.max(1, Math.ceil(dist / 0.24));
  for (let i = 0; i < n; i++) {
    _p.x = ps.x + ps.vx * dt / n; _p.z = ps.z + ps.vz * dt / n;
    _vel.x = ps.vx; _vel.z = ps.vz;
    if (world.pushOut(_p, ps.y, h, R_BODY, ps.gnd ? STEP : STEP_AIR, ps.team)) { ps.vx = _vel.x; ps.vz = _vel.z; }
    ps.x = _p.x; ps.z = _p.z;
    if (ps.gnd && n > 1) {
      const g = world.groundAt(ps.x, ps.z, ps.y, STEP, R_FOOT);
      if (g > ps.y - STEP) ps.y = g;
    }
  }

  // vertical
  if (ps.gnd) {
    const g = world.groundAt(ps.x, ps.z, ps.y, STEP, R_FOOT);
    if (g >= ps.y - STEP) { ps.y = g; ps.vy = 0; } else { ps.gnd = 0; ps.vy = 0; }
  }
  if (!ps.gnd && ps.dashT <= 0) {
    ps.vy -= GRAV * dt;
    let ny = ps.y + ps.vy * dt;
    if (ps.vy > 0) {
      const c = world.ceilAt(ps.x, ps.z, ps.y + h - 0.05, R_BODY * 0.8);
      if (ny + h > c) { ny = c - h; ps.vy = 0; }
    } else {
      const g = world.groundAt(ps.x, ps.z, ps.y, STEP_AIR, R_FOOT);
      if (ny <= g) {
        const hard = -ps.vy;
        ny = g; ps.vy = 0; ps.gnd = 1;
        if (hard > 3) ps.landT = 0.2;
        ctx.land && ctx.land(ps, hard);
      }
    }
    ps.y = ny;
  }

  // bounce pads
  if (env.pads && ps.vy <= 0.1) for (const p of env.pads) {
    const dx = ps.x - p.x, dz = ps.z - p.z;
    if (dx * dx + dz * dz < p.r * p.r && ps.y - p.y < 0.35 && ps.y - p.y > -0.4) {
      ps.vy = p.v; ps.gnd = 0; ps.dashT = 0; ctx.bounce && ctx.bounce(ps, p);
    }
  }
  if (ps.y < -30) { ps.hp = 0; ctx.fell && ctx.fell(ps); }
}

function weapon(ps, cmd, env, ctx, dt) {
  const btn = cmd.btn;
  const trig = btn & BTN.FIRE, alt = btn & BTN.ALT;
  ps.sinceT += dt;
  if (ps.sinceT > 0.125) {
    ps.rec = Math.max(0, ps.rec - dt * 11);
    const k = Math.exp(-dt * 8.5);
    ps.pp *= k; ps.py *= k;
    if (Math.abs(ps.pp) < 1e-5) ps.pp = 0;
    if (Math.abs(ps.py) < 1e-5) ps.py = 0;
  }
  if (ps.fireT > 0) ps.fireT -= dt;
  if (!trig && !alt) ps.latch = 0;
  if (env.frozen || ps.act !== 0) { ps.zoom = 0; ps.zl = alt ? 1 : 0; return; }

  // ability in hand
  if (ps.slot >= S_AB) {
    ps.zl = alt ? 1 : 0;
    if ((trig || alt) && !ps.latch && ps.eqT <= 0) {
      const k = ps.slot - S_AB;
      ps.latch = 1;
      if (env.peace && abilityOf(ps, k).kind !== 'place' && abilityOf(ps, k).kind !== 'target') { ctx.deny && ctx.deny(ps, k, 'peace'); return; }
      if (ctx.canCast && !ctx.canCast(ps, k, alt && !trig ? 1 : 0)) { ctx.deny && ctx.deny(ps, k, 'spot'); return; }
      spend(ps, k);
      ctx.cast && ctx.cast(ps, k, alt && !trig ? 1 : 0, cmd);
      ps.eqT = 0.35;
      const more = k === 3 ? ps.ux > 0 : false;
      if (!more) { const back = ps.last === 1 && !ps.w1 ? bestSlot(ps) : ps.last; setSlot(ps, back); ps.eqT = 0.4; }
    }
    return;
  }
  const w = curWeapon(ps);
  if (!w) return;

  if (w.cls === 'melee') {
    ps.zl = alt ? 1 : 0;
    if (ps.eqT <= 0 && ps.fireT <= 0 && (trig || alt)) {
      const heavy = alt && !trig;
      ps.fireT = heavy ? 1.05 : 0.5;
      ps.cloakT = 0;
      ctx.fire && ctx.fire(ps, w, { yaw: ps.yaw, pitch: ps.pitch, spread: 0, seq: cmd.seq, alt: heavy ? 1 : 0, rt: cmd.rt });
    }
    return;
  }

  // zoom: toggle on press for scopes, hold for the rest
  if (w.ads) {
    if (w.scope) {
      if (alt && !ps.zl && ps.eqT <= 0 && ps.relT <= 0) ps.zoom = (ps.zoom + 1) % (w.ads.zoom2 ? 3 : 2);
    } else ps.zoom = alt && ps.eqT <= 0 && ps.relT <= 0 ? 1 : 0;
  }
  ps.zl = alt ? 1 : 0;

  const n = ps.slot, mk = 'm' + n, rk = 'r' + n;
  if ((btn & BTN.RELOAD) && ps.relT <= 0 && ps.eqT <= 0 && ps[mk] < w.mag && (ps[rk] > 0 || ps.inf)) startReload(ps, w, ctx);

  if (ps.eqT > 0 || ps.relT > 0) { if (ps.relT > 0 && trig && !ps.latch && ps[mk] > 0 && w.cls === 'shotgun') ps.relT = 0; return; }

  const rps = (w.burst ? w.burstRps : w.rps) * (ps.zoom && w.ads ? w.ads.rps : 1) * (ps.odT > 0 ? 1.18 : 1);
  const go = ps.burst > 0 || (trig && (w.auto || !ps.latch));
  if (!go || ps.fireT > 0) return;
  if (ps[mk] <= 0) {
    ps.burst = 0;
    if (!ps.latch) ctx.dry && ctx.dry(ps);
    ps.latch = 1;
    if (ps[rk] > 0 || ps.inf) startReload(ps, w, ctx);
    return;
  }
  const spread = spreadOf(ps, w);
  ps[mk]--;
  ps.latch = 1;
  ps.cloakT = 0;
  const carry = Math.max(ps.fireT, -dt);
  if (w.burst) {
    if (ps.burst <= 0) ps.burst = w.burst;
    ps.burst--;
    ps.fireT = ps.burst > 0 ? carry + 1 / rps : 1 / w.rps - (w.burst - 1) / w.burstRps;
  } else ps.fireT = carry + 1 / rps;
  ctx.fire && ctx.fire(ps, w, { yaw: ps.yaw + ps.py, pitch: ps.pitch + ps.pp, spread, seq: cmd.seq, alt: 0, rt: cmd.rt });
  kickAt(w, ps.rec, _k);
  const soft = (ps.cr > 0.6 ? 0.82 : 1) * (ps.zoom ? 0.85 : 1);
  ps.pp += _k.p * soft; ps.py += _k.y * soft;
  ps.rec += 1; ps.sinceT = 0;
  if (w.bolt && w.scope) ps.zoom = 0;
}

function startReload(ps, w, ctx) {
  ps.relT = w.reload; ps.zoom = 0; ps.burst = 0;
  ctx.reload && ctx.reload(ps, w);
}

/** Where a player's hit volumes are, based only on synced data. */
export function hitZones(t) {
  const cr = t.cr;
  const eye = t.y + EYE_STAND + (EYE_CROUCH - EYE_STAND) * cr;
  return { hx: t.x - Math.sin(t.yaw) * 0.05, hy: eye + 0.02, hz: t.z - Math.cos(t.yaw) * 0.05, hr: 0.155, b0: t.y + 0.92 - 0.42 * cr, b1: eye - 0.36, br: 0.27, l0: t.y + 0.17, l1: t.y + 0.8 - 0.35 * cr, lr: 0.2 };
}

/** Ray vs player. Returns {t, zone} or null. zone 0 head, 1 body, 2 legs. */
export function hitPlayer(t, ox, oy, oz, dx, dy, dz, maxT) {
  const ax = t.x - ox, az = t.z - oz, along = ax * dx + (t.y + 0.9 - oy) * dy + az * dz;
  if (along < -1.5 || along > maxT + 1.5) return null;
  const z = hitZones(t);
  let best = Infinity, zone = -1;
  const h = raySphere(ox, oy, oz, dx, dy, dz, z.hx, z.hy, z.hz, z.hr);
  if (h >= 0) { best = h; zone = 0; }
  const b = rayVCapsule(ox, oy, oz, dx, dy, dz, t.x, t.z, z.b0, z.b1, z.br);
  if (b >= 0 && b < best - (zone === 0 ? 0.12 : 0)) { best = b; zone = 1; }
  const l = rayVCapsule(ox, oy, oz, dx, dy, dz, t.x, t.z, z.l0, z.l1, z.lr);
  if (l >= 0 && l < best) { best = l; zone = 2; }
  if (zone < 0 || best > maxT) return null;
  return { t: best, zone };
}

const _dir = { x: 0, y: 0, z: 0 };
const _hit = newHit();

/**
 * Resolve where a 'place' or 'target' ability would go.
 * Returns {ok, x, y, z, yaw} - used for the ghost preview, the client check and the server.
 */
export function placement(ps, ab, env) {
  const world = env.world;
  const ey = eyeY(ps);
  dirFrom(ps.yaw, ps.pitch, _dir);
  const range = ab.p.range || 6;
  let t = range, wall = false;
  if (world.raycast(ps.x, ey, ps.z, _dir.x, _dir.y, _dir.z, range, F_SHOT, _hit)) {
    t = _hit.t; wall = Math.abs(_hit.ny) < 0.5;
  }
  let x = ps.x + _dir.x * t, y = ey + _dir.y * t, z = ps.z + _dir.z * t;
  if (wall) { x += _hit.nx * 0.45; z += _hit.nz * 0.45; }
  else if (_hit.ny < -0.5 && t < range) y -= 0.3;
  const g = world.groundAt(x, z, y, 0.35, 0.05);
  const b = env.world.bounds;
  let ok = g > -5 && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
  if (ok && ab.kind === 'place') {
    // must be on standable floor with a bit of room, and reachable by sight
    if (y - g > 3.2) ok = false;
    if (world.inside(x, g + 0.3, z)) ok = false;
    const need = ab.id === 'bulwark' ? 0 : 0.3;
    if (need) { const q = { x, z, cx: 0, cz: 0, onHit: null }; world.pushOut(q, g, 0.5, need, 0.2); x = q.x; z = q.z; }
  }
  return { ok, x, y: g, z, yaw: ps.yaw };
}

/** Throw origin and velocity shared by server projectiles and the client's arc preview. */
export function throwVel(ps, ab, alt) {
  dirFrom(ps.yaw, ps.pitch, _dir);
  const sp = ab.p.speed * (alt ? 0.5 : 1);
  const up = ab.p.stick ? 0.4 : 2.4;
  return {
    x: ps.x + _dir.x * 0.35, y: eyeY(ps) - 0.08, z: ps.z + _dir.z * 0.35,
    vx: _dir.x * sp + ps.vx * 0.3, vy: _dir.y * sp + up, vz: _dir.z * sp + ps.vz * 0.3,
  };
}

/** Step a projectile. Returns 0 flying, 1 bounced, 2 came to rest or stuck. */
export function projStep(p, world, dt, opt) {
  p.vy -= GRAV * (opt.grav === undefined ? 1 : opt.grav) * dt;
  const sp = Math.hypot(p.vx, p.vy, p.vz);
  if (sp < 1e-4) return 2;
  const dx = p.vx / sp, dy = p.vy / sp, dz = p.vz / sp;
  if (world.raycast(p.x, p.y, p.z, dx, dy, dz, sp * dt + 0.09, F_SHOT, _hit)) {
    const t = Math.max(0, _hit.t - 0.09);
    p.x += dx * t; p.y += dy * t; p.z += dz * t;
    p.nx = _hit.nx; p.ny = _hit.ny; p.nz = _hit.nz;
    if (opt.stick) return 2;
    const vn = p.vx * _hit.nx + p.vy * _hit.ny + p.vz * _hit.nz;
    const e = opt.bounce === undefined ? 0.42 : opt.bounce, fr = opt.fric === undefined ? 0.72 : opt.fric;
    const tx = p.vx - vn * _hit.nx, ty = p.vy - vn * _hit.ny, tz = p.vz - vn * _hit.nz;
    p.vx = tx * fr - vn * e * _hit.nx; p.vy = ty * fr - vn * e * _hit.ny; p.vz = tz * fr - vn * e * _hit.nz;
    if (_hit.ny > 0.7 && Math.hypot(p.vx, p.vy, p.vz) < 1.6) { p.vx = p.vy = p.vz = 0; return 2; }
    return 1;
  }
  p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  if (p.y < -20) return 2;
  return 0;
}

export { DEG, approach };
