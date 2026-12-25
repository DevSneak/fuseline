// Weapon data. All guns are original designs named after workshop tools.
// dmg rows: [maxRange, head, body, leg]. Angles are in degrees, times in seconds.

import { DEG, hash01 } from './math.js';

const W = (id, o) => ({
  id, auto: false, pellets: 1, burst: 0, burstRps: 0, zooms: null, ads: null, silent: false, scope: false,
  pen: 0.6, bloom: 0.1, bloomMax: 0.8, rh: 0.12, rhStart: 4, rvN: 6, rvAfter: 0.25, sprAir: 7, bolt: false, ...o,
});

export const WEAPONS = [
  null,
  // ---- sidearms
  W('tack', { name: 'TACK', cls: 'sidearm', slot: 2, price: 0, mag: 12, reserve: 36, rps: 6.5, move: 0.97, equip: 0.55, reload: 1.5,
    dmg: [[28, 78, 26, 21], [999, 64, 21, 17]], spr: 0.42, sprMove: 1.4, rv: 0.75, rvN: 4, pen: 0.35, bloom: 0.35, bloomMax: 1.6,
    ads: { zoom: 1.12, spr: 0.36, rps: 0.9, move: 0.85 }, blurb: 'Free, light and honest. Everyone starts here.' }),
  W('stapler', { name: 'STAPLER', cls: 'sidearm', slot: 2, price: 300, mag: 16, reserve: 48, rps: 11.5, auto: true, move: 0.97, equip: 0.55, reload: 1.7,
    dmg: [[16, 66, 24, 19], [999, 50, 18, 14]], spr: 0.75, sprMove: 1.6, rv: 0.5, rvN: 8, rh: 0.24, rhStart: 2, pen: 0.35, bloom: 0.16, bloomMax: 1.7,
    blurb: 'A tiny full-auto. Get close and hold on.' }),
  W('doorstop', { name: 'DOORSTOP', cls: 'sidearm', slot: 2, price: 200, mag: 2, reserve: 8, rps: 3.3, pellets: 12, move: 0.97, equip: 0.55, reload: 1.75,
    dmg: [[7, 22, 12, 10], [12, 14, 8, 7], [999, 5, 3, 3]], spr: 3.4, sprMove: 0.4, rv: 2.6, rvN: 2, pen: 0.2, sprAir: 1,
    blurb: 'Two shells, one corner. Do not miss.' }),
  W('shim', { name: 'SHIM', cls: 'sidearm', slot: 2, price: 500, mag: 14, reserve: 42, rps: 6.4, move: 0.97, equip: 0.55, reload: 1.5, silent: true,
    dmg: [[30, 105, 30, 26], [999, 88, 25, 21]], spr: 0.3, sprMove: 1.3, rv: 0.85, rvN: 4, pen: 0.6, bloom: 0.34, bloomMax: 1.5,
    ads: { zoom: 1.15, spr: 0.24, rps: 0.88, move: 0.85 }, blurb: 'Quiet and precise. No tracers for enemies.' }),
  W('mallet', { name: 'MALLET', cls: 'sidearm', slot: 2, price: 800, mag: 6, reserve: 24, rps: 3.4, move: 0.95, equip: 0.7, reload: 2.2,
    dmg: [[30, 160, 55, 46], [999, 145, 50, 42]], spr: 0.25, sprMove: 1.8, rv: 2.5, rvN: 6, pen: 1.1, bloom: 0.55, bloomMax: 2,
    ads: { zoom: 1.15, spr: 0.2, rps: 0.85, move: 0.8 }, blurb: 'Heavy revolver. A clean headshot ends the talk.' }),
  // ---- smgs
  W('zipper', { name: 'ZIPPER', cls: 'smg', slot: 1, price: 1100, mag: 22, reserve: 66, rps: 15.5, auto: true, move: 0.95, equip: 0.7, reload: 2.1,
    dmg: [[14, 68, 26, 22], [999, 55, 21, 18]], spr: 0.62, sprMove: 1.7, rv: 0.42, rvN: 9, rh: 0.2, rhStart: 3, pen: 0.35, bloom: 0.09, bloomMax: 1.2,
    ads: { zoom: 1.15, spr: 0.45, rps: 0.85, move: 0.84 }, blurb: 'Cheap bullet hose for early rounds.' }),
  W('buzzsaw', { name: 'BUZZSAW', cls: 'smg', slot: 1, price: 1650, mag: 30, reserve: 90, rps: 13, auto: true, move: 0.95, equip: 0.7, reload: 2.2, silent: true,
    dmg: [[16, 78, 26, 22], [30, 66, 22, 19], [999, 58, 19, 16]], spr: 0.4, sprMove: 1.5, rv: 0.36, rvN: 9, rh: 0.14, rhStart: 5, pen: 0.6, bloom: 0.07, bloomMax: 0.9,
    ads: { zoom: 1.15, spr: 0.3, rps: 0.88, move: 0.84 }, blurb: 'Silenced and forgiving, even on the move.' }),
  // ---- shotguns
  W('sledge', { name: 'SLEDGE', cls: 'shotgun', slot: 1, price: 950, mag: 5, reserve: 20, rps: 1.15, pellets: 14, move: 0.93, equip: 0.9, reload: 2.6, bolt: true,
    dmg: [[8, 32, 18, 15], [14, 20, 11, 9], [999, 10, 6, 5]], spr: 2.5, sprMove: 0.3, rv: 3.2, rvN: 2, pen: 0.35, sprAir: 0.8,
    blurb: 'Pump-action. Owns every tight doorway.' }),
  W('thresher', { name: 'THRESHER', cls: 'shotgun', slot: 1, price: 1900, mag: 7, reserve: 21, rps: 3.2, auto: true, pellets: 11, move: 0.93, equip: 1, reload: 2.7,
    dmg: [[9, 24, 13, 11], [14, 16, 9, 7], [999, 9, 5, 4]], spr: 3, sprMove: 0.4, rv: 1.9, rvN: 5, pen: 0.35, sprAir: 0.8,
    blurb: 'Automatic shotgun for clearing rooms.' }),
  // ---- rifles
  W('caliper', { name: 'CALIPER', cls: 'rifle', slot: 1, price: 2050, mag: 24, reserve: 72, rps: 2.7, burst: 3, burstRps: 14, move: 0.91, equip: 1, reload: 2.4,
    dmg: [[50, 122, 36, 30], [999, 110, 33, 27]], spr: 0.22, sprMove: 4.6, rv: 0.55, rvN: 5, pen: 0.9, bloom: 0.1, bloomMax: 0.7,
    ads: { zoom: 1.5, spr: 0.12, rps: 1, move: 0.78 }, blurb: 'Three-round burst with a tidy group.' }),
  W('plumb', { name: 'PLUMB', cls: 'rifle', slot: 1, price: 2250, mag: 12, reserve: 36, rps: 4.9, move: 0.9, equip: 1, reload: 2.5,
    dmg: [[999, 195, 66, 50]], spr: 0.1, sprMove: 5, rv: 1.15, rvN: 3, pen: 1.1, bloom: 0.4, bloomMax: 1.8,
    ads: { zoom: 1.5, spr: 0.04, rps: 0.9, move: 0.78 }, blurb: 'Semi-auto marksman rifle. One tap, one lesson.' }),
  W('lathe', { name: 'LATHE', cls: 'rifle', slot: 1, price: 2900, mag: 30, reserve: 90, rps: 10.8, auto: true, move: 0.91, equip: 1, reload: 2.4, silent: true,
    dmg: [[16, 156, 39, 33], [32, 141, 35, 30], [999, 128, 32, 27]], spr: 0.2, sprMove: 4.6, rv: 0.45, rvN: 8, rh: 0.13, rhStart: 6, pen: 0.9, bloom: 0.045, bloomMax: 0.55,
    ads: { zoom: 1.25, spr: 0.12, rps: 0.9, move: 0.78 }, blurb: 'Suppressed and smooth. Best up to mid range.' }),
  W('anvil', { name: 'ANVIL', cls: 'rifle', slot: 1, price: 2900, mag: 25, reserve: 75, rps: 9.6, auto: true, move: 0.9, equip: 1, reload: 2.5,
    dmg: [[999, 162, 41, 35]], spr: 0.25, sprMove: 5, rv: 0.6, rvN: 7, rh: 0.17, rhStart: 5, pen: 0.9, bloom: 0.06, bloomMax: 0.7,
    ads: { zoom: 1.25, spr: 0.16, rps: 0.9, move: 0.78 }, blurb: 'Hits like its name. One headshot at any range.' }),
  // ---- snipers
  W('awl', { name: 'AWL', cls: 'sniper', slot: 1, price: 1000, mag: 5, reserve: 15, rps: 1.45, move: 0.92, equip: 1, reload: 2.4, bolt: true, scope: true,
    dmg: [[999, 210, 101, 84]], spr: 1.4, sprMove: 5, rv: 2.2, rvN: 1, pen: 1.1,
    ads: { zoom: 3.2, spr: 0, rps: 1, move: 0.76 }, blurb: 'Budget bolt-action. Light on the feet.' }),
  W('auger', { name: 'AUGER', cls: 'sniper', slot: 1, price: 4700, mag: 5, reserve: 10, rps: 0.68, move: 0.8, equip: 1.4, reload: 3.6, bolt: true, scope: true,
    dmg: [[999, 260, 155, 122]], spr: 4.5, sprMove: 6, rv: 3.4, rvN: 1, pen: 1.6,
    ads: { zoom: 2.6, zoom2: 5.4, spr: 0, rps: 1, move: 0.62 }, blurb: 'Drills one hole through almost anything.' }),
  // ---- heavies
  W('ratchet', { name: 'RATCHET', cls: 'heavy', slot: 1, price: 1600, mag: 50, reserve: 100, rps: 10.5, auto: true, move: 0.84, equip: 1.2, reload: 4.2,
    dmg: [[28, 74, 30, 25], [999, 62, 25, 21]], spr: 0.55, sprMove: 4, rv: 0.4, rvN: 8, rh: 0.2, rhStart: 4, pen: 1.5, bloom: 0.03, bloomMax: 0.5,
    ads: { zoom: 1.15, spr: 0.42, rps: 0.9, move: 0.75 }, blurb: 'Budget suppression. Chews through walls.' }),
  W('jackhammer', { name: 'JACKHAMMER', cls: 'heavy', slot: 1, price: 3200, mag: 100, reserve: 100, rps: 12, auto: true, move: 0.8, equip: 1.3, reload: 5,
    dmg: [[30, 96, 38, 32], [999, 82, 32, 27]], spr: 0.6, sprMove: 4, rv: 0.45, rvN: 9, rh: 0.22, rhStart: 4, pen: 1.8, bloom: 0.02, bloomMax: 0.4,
    ads: { zoom: 1.15, spr: 0.45, rps: 0.95, move: 0.75 }, blurb: 'A hundred rounds of bad news.' }),
  // ---- melee
  W('cutter', { name: 'BOX CUTTER', cls: 'melee', slot: 3, price: 0, mag: 0, reserve: 0, rps: 1.8, auto: true, move: 1, equip: 0.4, reload: 0,
    dmg: [[999, 50, 50, 50]], spr: 0, sprMove: 0, rv: 0, pen: 0, blurb: 'Fast hands, fast feet.' }),
];

export const WID = {};
WEAPONS.forEach((w, i) => { if (w) { w.idx = i; WID[w.id] = i; } });
export const MELEE = WID.cutter;
export const MELEE_RANGE = 2.1;

export const CLASSES = [
  ['sidearm', 'SIDEARMS'], ['smg', 'SMGS'], ['shotgun', 'SHOTGUNS'],
  ['rifle', 'RIFLES'], ['sniper', 'SNIPERS'], ['heavy', 'HEAVY'],
];

export const ARMOR = [
  { id: 'none', name: 'NO VEST', price: 0, sh: 0 },
  { id: 'light', name: 'LIGHT VEST', price: 400, sh: 25 },
  { id: 'heavy', name: 'HEAVY VEST', price: 1000, sh: 50 },
];

/** Damage for a hit. zone: 0 head, 1 body, 2 leg. */
export function damageAt(w, dist, zone) {
  for (const row of w.dmg) if (dist <= row[0]) return row[1 + zone];
  return w.dmg[w.dmg.length - 1][1 + zone];
}

/** View kick (radians) for shot number n of a spray. */
export function kickAt(w, n, out) {
  const climb = n < w.rvN ? 1 - 0.35 * (n / w.rvN) : w.rvAfter;
  out.p = w.rv * climb * DEG;
  const k = n - w.rhStart;
  out.y = (k < 0 ? Math.sin(n * 2.1 + w.idx) * 0.25 : Math.sin(k * 0.62 + w.idx * 1.7) * 1.6) * w.rh * DEG;
  return out;
}

/** Bullet direction for a pellet, identical on client and server. */
export function pelletDir(pid, seq, i, yaw, pitch, spreadDeg, out) {
  const a = hash01(pid * 131 + i, seq, 17) * Math.PI * 2;
  const r = Math.sqrt(hash01(pid * 131 + i, seq, 91)) * Math.tan(spreadDeg * DEG);
  const u = Math.cos(a) * r, v = Math.sin(a) * r;
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  // forward, right, up basis
  const fx = -sy * cp, fy = sp, fz = -cy * cp;
  const rx = cy, rz = -sy;
  const ux = sy * sp, uy = cp, uz = cy * sp;
  let x = fx + rx * u + ux * v, y = fy + uy * v, z = fz + rz * u + uz * v;
  const l = Math.hypot(x, y, z);
  out.x = x / l; out.y = y / l; out.z = z / l;
  return out;
}
