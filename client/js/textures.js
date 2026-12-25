// Every surface texture is painted in code at load time into one texture array, so the
// whole map can be drawn with a single material and nothing extra is downloaded.
// Pixels are brightness multipliers around 0.79 (see worldMaterial), tinted per surface.

import * as THREE from 'three';
import { MATS } from '/shared/maps/builder.js';
import { rng } from '/shared/math.js';

const fract = (v) => v - Math.floor(v);
const mixf = (a, b, t) => a + (b - a) * t;
const step01 = (a, b, v) => { let t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

/** Tileable value noise: grid of n x n random values, smoothly interpolated. */
function makeNoise(seed) {
  const cache = new Map(), R = rng(seed);
  const base = R() * 1e6;
  return (u, v, n, m = n) => {
    const key = n * 1000 + m; let g = cache.get(key);
    if (!g) { const r = rng((base + key * 97) | 0); g = new Float32Array(n * m); for (let i = 0; i < g.length; i++) g[i] = r(); cache.set(key, g); }
    const x = fract(u) * n, y = fract(v) * m, xi = x | 0, yi = y | 0; let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x1 = (xi + 1) % n, y1 = (yi + 1) % m;
    const a = g[yi * n + xi], b = g[yi * n + x1], c = g[y1 * n + xi], d = g[y1 * n + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}
const N = makeNoise(11);
const fbm = (u, v, n, o = 3) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += N(u + i * 0.37, v + i * 0.71, n) * a; t += a; a *= 0.5; n *= 2; } return s / t; };
const cellHash = (a, b, c = 0) => { let h = Math.imul(a + 71, 374761393) ^ Math.imul(b + 13, 668265263) ^ Math.imul(c + 5, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Rounded tile: returns [edgeShade 0..1, bevelLight -1..1]. */
function tile(fu, fv, w, h, gap, bev) {
  const x = Math.min(fu, 1 - fu) * w, y = Math.min(fv, 1 - fv) * h, d = Math.min(x, y) - gap;
  const e = step01(0, bev, d); let l = 0;
  if (e < 1 && d > 0) l = (y < x ? (fv > 0.5 ? 1 : -1) : fu > 0.5 ? 0.35 : -0.35) * (1 - e);
  return [step01(-0.004, 0.004, d), l];
}

// each painter returns [r, g, b] at (u, v); v grows upward on walls
const P = {
  plaster(u, v) {
    const a = fbm(u, v, 5, 4), b = N(u * 1, v * 1, 64), c = N(u + 0.3, v, 6, 40); let k = 0.755 + a * 0.075 + b * 0.02 + (c - 0.5) * 0.022;
    const cr = Math.abs(fbm(u + 0.13, v, 7, 3) - 0.5); if (cr < 0.004 && a > 0.52) k *= 0.93;
    return [k, k, k * (1 - (a - 0.5) * 0.03)];
  },
  stone(u, v) {
    const rows = 6, r = Math.floor(v * rows), h = 1 / rows, n = r % 2 ? 4 : 3, off = cellHash(r, 1) * 0.6, x = fract(u + off) * n, i = Math.floor(x), jig = (cellHash(r, i, 3) - 0.5) * 0;
    const [e, l] = tile(fract(x + jig), fract(v * rows), 2.4 / n, 2.4 * h, 0.012, 0.03), t = cellHash(r, i, 7);
    let k = 0.74 + t * 0.1 + (fbm(u, v, 14, 3) - 0.5) * 0.12 + l * 0.09; k = mixf(0.56, k, e); return [k, k * (0.995 - t * 0.01), k * (0.985 - t * 0.02)];
  },
  paver(u, v) {
    const rows = 8, r = Math.floor(v * rows), x = u * 5 + (r % 2 ? 0.5 : 0), i = Math.floor(x) % 5, [e, l] = tile(fract(x), fract(v * rows), 0.48, 0.3, 0.009, 0.022), t = cellHash(r, i, 2);
    let k = 0.735 + t * 0.11 + (fbm(u, v, 18, 2) - 0.5) * 0.09 + l * 0.05; k = mixf(0.6, k, e); return [k, k * (1 - t * 0.012), k * (0.99 - t * 0.02)];
  },
  brick(u, v) {
    const rows = 10, r = Math.floor(v * rows), x = u * 5 + (r % 2 ? 0.5 : 0), i = Math.floor(x) % 5, [e, l] = tile(fract(x), fract(v * rows), 0.4, 0.2, 0.009, 0.014), t = cellHash(r, i, 5);
    const k = 0.7 + t * 0.15 + (fbm(u, v, 24, 2) - 0.5) * 0.12 + l * 0.07; const m = 0.86 + (N(u, v, 64) - 0.5) * 0.06; return [mixf(m, k * 1.02, e), mixf(m, k, e), mixf(m, k * 0.99, e)];
  },
  rooftile(u, v) {
    const rows = 5, cols = 6, r = Math.floor(v * rows), x = u * cols + (r % 2 ? 0.5 : 0), i = Math.floor(x) % cols, fx = fract(x) - 0.5, fy = fract(v * rows), curve = Math.cos(fx * Math.PI), t = cellHash(r, i, 9);
    let k = 0.62 + curve * 0.2 + t * 0.09 + (fbm(u, v, 20, 2) - 0.5) * 0.08; k *= mixf(0.72, 1, step01(0, 0.16, fy + (1 - curve) * 0.08)); return [k, k * 0.985, k * 0.97];
  },
  planks(u, v) {
    const n = 8, x = u * n, i = Math.floor(x), t = cellHash(i, 1, 4), off = cellHash(i, 2, 4), grain = N(u * 1, v + off, 96, 5), g2 = N(u, v + off, 32, 3), [e, l] = tile(fract(x), 0.5, 0.25, 1, 0.005, 0.014);
    const cut = Math.abs(fract(v + off) - 0.5) < 0.003 ? 0.75 : 1; let k = 0.7 + t * 0.12 + (grain - 0.5) * 0.12 + (g2 - 0.5) * 0.08 + l * 0.06; k = mixf(0.42, k * cut, e); return [k, k * 0.985, k * 0.96];
  },
  crate(u, v) {
    const b = 0.11, inFrame = u < b || u > 1 - b || v < b || v > 1 - b, d = Math.abs(u - v) * 0.7071, brace = !inFrame && d < 0.075; let k, l = 0, e = 1;
    if (inFrame) { const vert = (u < b || u > 1 - b) && v > b && v < 1 - b; k = 0.8 + (vert ? N(u, v, 64, 5) : N(u, v, 5, 64)) * 0.1; const x = Math.min(u, 1 - u), y = Math.min(v, 1 - v), m = Math.min(x, y); l = m < 0.012 ? 0.05 : 0; if (Math.abs(Math.min(x, y) - b) < 0.008) e = 0.62; if (Math.hypot(Math.min(u, 1 - u) - 0.055, Math.min(v, 1 - v) - 0.055) < 0.017) k = 0.5; if (Math.abs(x - b) < 0.005 && y < b) e = 0.75; } else if (brace) { k = 0.79 + N(u + v, u - v, 6, 60) * 0.09; if (d > 0.068) e = 0.66; } else { const n = 6, x = v * n, i = Math.floor(x); k = 0.63 + cellHash(i, 3, 1) * 0.09 + (N(u, v, 6, 80) - 0.5) * 0.12; const q = Math.min(fract(x), 1 - fract(x)); if (q < 0.045) e = 0.6; if (d < 0.1) e *= 0.86; if (Math.min(u, 1 - u, v, 1 - v) < b + 0.028) e *= 0.85; }
    k = (k + l) * e; return [k, k * 0.985, k * 0.955];
  },
  concrete(u, v) {
    const a = fbm(u, v, 6, 4), b = N(u, v, 128); let k = 0.745 + (a - 0.5) * 0.16 + (b - 0.5) * 0.035 + 0.03; const px = Math.min(fract(u * 2), 1 - fract(u * 2)) * 2, py = Math.min(fract(v * 2), 1 - fract(v * 2)) * 2; const s = Math.min(px, py); if (s < 0.012) k *= 0.8; else if (s < 0.03) k *= 1.03;
    if (Math.hypot(px - 0.25, py - 0.25) < 0.022) k *= 0.72; const st = N(u, 0.3, 40, 1); if (st > 0.8) k *= 1 - (st - 0.8) * 0.4 * (1 - fract(v * 2)); return [k, k, k * 1.005];
  },
  metal(u, v) {
    const px = Math.min(fract(u * 2), 1 - fract(u * 2)) * 1, py = Math.min(fract(v * 2), 1 - fract(v * 2)) * 1, s = Math.min(px, py); let k = 0.785 + (N(u, v, 6, 120) - 0.5) * 0.05 + (fbm(u, v, 5, 3) - 0.5) * 0.11; if (s < 0.007) k *= 0.62; else if (s < 0.016) k *= 1.08;
    const rx = Math.abs(fract(u * 8) - 0.5) / 8 * 2, on = py < 0.05 && py > 0.02, ry = Math.abs(py - 0.035); if (on && Math.hypot(rx, ry) < 0.011) k *= rx * 1.2 + ry > 0.009 ? 0.8 : 1.12; const w = fbm(u + 0.4, v, 9, 4); if (w > 0.68) k *= 0.93; return [k, k, k * 1.005];
  },
  corrugated(u, v) { const a = u * 10 * Math.PI * 2, s = Math.sin(a), k = 0.76 + s * 0.13 + Math.sin(a * 2 + 0.6) * 0.02 + (fbm(u, v, 7, 3) - 0.5) * 0.09; return [k, k, k]; },
  grass(u, v) { const a = fbm(u, v, 9, 3), b = N(u, v, 90, 50), c = N(u + 0.5, v, 50, 90), k = 0.66 + a * 0.16 + (b - 0.5) * 0.16 + (c - 0.5) * 0.12; return [k * (0.98 + a * 0.06), k * 1.02, k * 0.9]; },
  checker(u, v) { const n = 4, i = Math.floor(u * n), j = Math.floor(v * n), dk = (i + j) % 2, [e, l] = tile(fract(u * n), fract(v * n), 0.5, 0.5, 0.004, 0.012), t = cellHash(i, j, 8); let k = (dk ? 0.68 : 0.88) + (t - 0.5) * 0.04 + (fbm(u, v, 12, 3) - 0.5) * 0.07 + l * 0.03; k = mixf(0.6, k, e); return [k, k * (dk ? 0.99 : 1), k * (dk ? 0.975 : 0.99)]; },
  snow(u, v) { const a = fbm(u, v, 4, 4), b = N(u, v, 128); let k = 0.79 + (a - 0.5) * 0.09 + (b - 0.5) * 0.02; if (b > 0.985) k += 0.1; return [k * 0.985, k * 0.995, k * 1.02]; },
  trim(u, v) { const k = 0.785 + (fbm(u, v, 8, 3) - 0.5) * 0.05; return [k, k, k]; },
  glass(u, v) { const d = fract((u + v * 0.6) * 1.0), s = step01(0.1, 0.13, d) * (1 - step01(0.3, 0.33, d)) + step01(0.4, 0.42, d) * (1 - step01(0.46, 0.48, d)) * 0.7, k = 0.68 + v * 0.12 + s * 0.17; return [k, k * 1.01, k * 1.02]; },
  fabric(u, v) { const s = fract(u * 3) < 0.5 ? 1 : 0.55, w = (Math.sin(u * 260) * Math.sin(v * 260)) * 0.02, k = 0.88 + w + (fbm(u, v, 6, 2) - 0.5) * 0.06; return s === 1 ? [0.97 * k / 0.88, 0.96 * k / 0.88, 0.92 * k / 0.88] : [k * 0.82, k * 0.8, k * 0.78]; },
  hazard(u, v) { const s = fract((u + v) * 2) < 0.5, n = (fbm(u, v, 14, 3) - 0.5) * 0.14, w = fbm(u + 0.2, v, 20, 3) > 0.66 ? 0.86 : 1; return s ? [(0.94 + n) * w, (0.76 + n) * w, (0.2 + n) * w] : [0.24 + n * 0.6, 0.24 + n * 0.6, 0.27 + n * 0.6]; },
  asphalt(u, v) { const a = fbm(u, v, 6, 3), b = N(u, v, 128), c = N(u + 0.5, v + 0.2, 110); let k = 0.74 + (a - 0.5) * 0.12 + (b - 0.5) * 0.12 + (c > 0.9 ? 0.1 : 0); const cr = Math.abs(fbm(u, v + 0.31, 5, 4) - 0.5); if (cr < 0.005) k *= 0.84; return [k, k, k * 1.01]; },
  grate(u, v) { const n = 10, x = fract(u * n), y = fract(v * n), bar = x < 0.28 || y < 0.28; const k = bar ? 0.82 + (x < 0.08 || y < 0.08 ? 0.12 : 0) : 0.3; return [k, k, k]; },
  sand(u, v) { const a = fbm(u, v, 5, 3), w = Math.sin((v * 22 + a * 3.2 + Math.sin(u * 6.283) * 0.5) * 6.283) * 0.035, b = N(u, v, 128), k = 0.77 + w + (a - 0.5) * 0.08 + (b - 0.5) * 0.05; return [k, k * 0.995, k * 0.975]; },
  sign(u, v) { const m = Math.min(u, 1 - u, v, 1 - v), k = m < 0.04 ? 0.95 : 0.76 + (fbm(u, v, 8, 2) - 0.5) * 0.06; return [k, k, k]; },
  screen(u, v) { const l = fract(v * 32) < 0.5 ? 0.72 : 0.86, g = 1 - Math.hypot(u - 0.5, v - 0.5) * 0.25; return [l * g, l * g, l * g]; },
};

/** Build the texture array. size is 256 normally, 128 on the lowest preset. */
export function buildTextures(size = 256, aniso = 2) {
  const L = MATS.length, data = new Uint8Array(size * size * 4 * L);
  let o = 0;
  for (const name of MATS) {
    const f = P[name] || P.trim;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const c = f((x + 0.5) / size, (y + 0.5) / size);
      data[o++] = c[0] > 1 ? 255 : c[0] * 255; data[o++] = c[1] > 1 ? 255 : c[1] * 255; data[o++] = c[2] > 1 ? 255 : c[2] * 255; data[o++] = 255;
    }
  }
  const t = new THREE.DataArrayTexture(data, size, size, L);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}
