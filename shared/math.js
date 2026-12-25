// Small math helpers shared by the browser client, the server and the tools.

export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** Wrap an angle to (-PI, PI]. */
export function wrap(a) {
  a = a % TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
}
export const angDiff = (from, to) => wrap(to - from);
export const lerpAngle = (a, b, t) => a + wrap(b - a) * t;

/** Move `v` toward `target` by at most `step`. */
export function approach(v, target, step) {
  if (v < target) return Math.min(v + step, target);
  return Math.max(v - step, target);
}

/** Deterministic PRNG. Returns a function giving floats in [0,1). */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash two ints + salt to a float in [0,1). Used for bullet spread so both ends agree. */
export function hash01(a, b, c = 0) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Forward vector for yaw/pitch. yaw 0 looks toward -Z (north), positive yaw turns left. */
export function dirFrom(yaw, pitch, out = { x: 0, y: 0, z: 0 }) {
  const cp = Math.cos(pitch);
  out.x = -Math.sin(yaw) * cp;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * cp;
  return out;
}
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
export const pitchTo = (dx, dy, dz) => Math.atan2(dy, Math.hypot(dx, dz));

export const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export const r2 = (v) => Math.round(v * 100) / 100;
export const r3 = (v) => Math.round(v * 1000) / 1000;
export const r4 = (v) => Math.round(v * 10000) / 10000;

export function pick(arr, rand = Math.random) { return arr[Math.floor(rand() * arr.length)]; }
export function shuffle(arr, rand = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Closest distance between a ray segment and a vertical capsule/sphere is needed for hit tests. */
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const mx = ox - cx, my = oy - cy, mz = oz - cz;
  const b = mx * dx + my * dy + mz * dz;
  const c = mx * mx + my * my + mz * mz - r * r;
  if (c > 0 && b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t < 0 ? 0 : t;
}

/** Ray against a vertical capsule whose axis runs from (cx,y0,cz) to (cx,y1,cz). */
export function rayVCapsule(ox, oy, oz, dx, dy, dz, cx, cz, y0, y1, r) {
  const mx = ox - cx, mz = oz - cz;
  const a = dx * dx + dz * dz;
  let best = -1;
  if (a > 1e-9) {
    const b = mx * dx + mz * dz;
    const c = mx * mx + mz * mz - r * r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      let t = (-b - Math.sqrt(disc)) / a;
      if (t < 0 && c <= 0) t = 0;
      if (t >= 0) {
        const y = oy + dy * t;
        if (y >= y0 && y <= y1) best = t;
      }
    }
  }
  const s0 = raySphere(ox, oy, oz, dx, dy, dz, cx, y0, cz, r);
  if (s0 >= 0 && (best < 0 || s0 < best)) best = s0;
  const s1 = raySphere(ox, oy, oz, dx, dy, dz, cx, y1, cz, r);
  if (s1 >= 0 && (best < 0 || s1 < best)) best = s1;
  return best;
}
