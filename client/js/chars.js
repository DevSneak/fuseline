// The eight agents: one skinned mesh each, built from code, plus a procedural animator
// (gait, crouch, aim, reload, throw, plant, fall) that needs no animation files.

import * as THREE from 'three';
import { Geo, mix, dark } from './geo.js';
import { litMaterial, ghostMaterial } from './shaders.js';
import { gunWhole, chargeGeo } from './guns.js';
import { AGENTS } from '/shared/agents.js';
import { WEAPONS } from '/shared/weapons.js';
import { clamp, lerp, smooth, wrap } from '/shared/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// bone indices
const H = 0, S = 1, C = 2, N = 3, HD = 4, AL = 5, FL = 6, WL = 7, AR = 8, FR = 9, WR = 10, TL = 11, KL = 12, OL = 13, TR = 14, KR = 15, OR = 16;
const BIND = [[0, 0.95, 0], [0, 1.06, 0], [0, 1.22, 0], [0, 1.47, 0], [0, 1.55, 0], [-0.185, 1.42, 0], [-0.185, 1.14, 0], [-0.185, 0.88, 0], [0.185, 1.42, 0], [0.185, 1.14, 0], [0.185, 0.88, 0], [-0.095, 0.93, 0], [-0.095, 0.5, 0], [-0.095, 0.07, 0], [0.095, 0.93, 0], [0.095, 0.5, 0], [0.095, 0.07, 0]];
const UP = 0.28, FO = 0.26, TH = 0.43, SH = 0.43;
const INK = 0x1b1d23, WHITE = 0xf6f3ea;

// ------------------------------------------------------------------ body parts
function legs(g, o) {
  const B = o.bulk || 1, P = o.pants, wide = o.wide || 1;
  for (const s of [-1, 1]) {
    const T = s < 0 ? TL : TR, K = s < 0 ? KL : KR, F = s < 0 ? OL : OR, x = s * 0.095, q = s < 0 ? -1 : 1;
    g.loft([
      { y: 0.97, x: s * 0.07, rx: 0.075 * B, rz: 0.098 * B, w: [H, T, 0.2] }, { y: 0.9, x: s * 0.088, rx: 0.088 * B, rz: 0.104 * B, w: [H, T, 0.55] }, { y: 0.82, x, rx: 0.086 * B, rz: 0.1 * B, w: [T, T, 0] }, { y: 0.66, x, rx: 0.073 * B * wide, rz: 0.083 * B * wide, w: [T, T, 0] }, { y: 0.55, x, rx: 0.064 * B * wide, rz: 0.072 * B * wide, w: [T, K, 0.15] },
      { y: 0.5, x, rx: 0.061 * B * wide, rz: 0.069 * B * wide, z: -0.004, w: [T, K, 0.5] }, { y: 0.45, x, rx: 0.061 * B * wide, rz: 0.068 * B * wide, w: [T, K, 0.85] }, { y: 0.34, x, rx: 0.06 * B * wide, rz: 0.069 * B * wide, z: 0.01, w: [K, K, 0] }, { y: o.cuffY || 0.16, x, rx: 0.05 * B * wide * (o.flare || 1), rz: 0.057 * B * wide * (o.flare || 1), z: 0.004, w: [K, K, 0] },
    ], 10, { c: P });
    if (o.boots) g.loft([{ y: o.boots, x, rx: 0.062 * B, rz: 0.07 * B, z: 0.008 }, { y: o.boots - 0.03, x, rx: 0.06 * B, rz: 0.068 * B, z: 0.008 }, { y: 0.1, x, rx: 0.05 * B, rz: 0.058 * B, z: 0.004 }].map((r) => ({ ...r, w: [K, K, 0] })), 10, { c: o.shoes });
    else g.loft([{ y: 0.19, x, rx: 0.036, rz: 0.04 }, { y: 0.09, x, rx: 0.036, rz: 0.04 }].map((r) => ({ ...r, w: [K, K, 0] })), 8, { c: o.sock || o.skin });
    g.bone = F; const k = 0.5 + B * 0.5;
    g.side([[-0.082, 0.02], [0.15, 0.02], [0.172, 0.045], [0.14, 0.072], [0.062, 0.098], [0.036, 0.142], [-0.056, 0.15], [-0.088, 0.09]].map((p) => [p[0] * k, p[1]]), 0.092 * k, o.shoes, x, 0.014);
    g.side([[-0.09, 0.0], [0.155, 0.0], [0.18, 0.012], [0.176, 0.036], [-0.09, 0.034]].map((p) => [p[0] * k, p[1]]), 0.104 * k, o.sole || WHITE, x, 0.008);
    if (o.lace) for (let i = 0; i < 3; i++) g.box(x, 0.088 + i * 0.016, -(0.092 - i * 0.022) * k, 0.05, 0.008, 0.012, o.lace, 0.003);
    if (o.knee) { g.bone = K; g.push().move(x + q * 0, 0.485, -0.066 * B * wide).rot(-0.1, 0, 0); g.box(0, 0, 0, 0.092, 0.105, 0.03, o.knee, 0.013); g.box(0, 0.004, -0.014, 0.058, 0.062, 0.014, dark(o.knee, 0.75), 0.006); g.pop(); }
  }
  g.bone = 0;
}
function arms(g, o) {
  const B = o.bulk || 1, A = o.armW || B, sl = o.sleeve, sk = o.skin, L = o.sleeveY === undefined ? 0.9 : o.sleeveY;
  for (const s of [-1, 1]) {
    const U = s < 0 ? AL : AR, F = s < 0 ? FL : FR, W = s < 0 ? WL : WR, x = s * 0.185, X = o.shX || 1;
    const rings = [{ y: 1.462, x: x * 0.86, rx: 0.036 * A, rz: 0.044 * A, w: [C, U, 0.35] }, { y: 1.44, x: x * 0.97 * X, rx: 0.06 * A, rz: 0.066 * A, w: [C, U, 0.65] }, { y: 1.4, x: x * 1.0 * X, rx: 0.067 * A, rz: 0.071 * A, w: [C, U, 0.9] }, { y: 1.32, x, rx: 0.06 * A, rz: 0.064 * A, w: [U, U, 0] }, { y: 1.2, x, rx: 0.052 * A, rz: 0.055 * A, w: [U, F, 0.08] }, { y: 1.14, x, rx: 0.05 * A, rz: 0.053 * A, w: [U, F, 0.5] }, { y: 1.08, x, rx: 0.05 * A, rz: 0.053 * A, w: [U, F, 0.92] }, { y: 1.0, x, rx: 0.046 * A, rz: 0.049 * A, w: [F, F, 0] }, { y: 0.9, x, rx: 0.037 * A, rz: 0.04 * A, w: [F, F, 0] }];
    if (L > 0.92) g.loft(rings.map((r) => ({ ...r, rx: r.rx * 0.84, rz: r.rz * 0.84 })), 9, { c: sk });
    const top = rings.filter((r) => r.y >= L - 0.001); if (L > 0.92 && top.length) { const e = top[top.length - 1], f = rings[top.length] || e, t = f === e ? 0 : (e.y - L) / (e.y - f.y); top.push({ ...e, y: L, rx: lerp(e.rx, f.rx, t) * 1.05, rz: lerp(e.rz, f.rz, t) * 1.05, w: e.w }); }
    g.loft(top, 9, { c: sl });
    if (o.cuff) { const y = L, r = rings.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a)); g.loft([{ y: y + 0.03, x, rx: r.rx * 1.14, rz: r.rz * 1.14, w: r.w }, { y: y - 0.012, x, rx: r.rx * 1.16, rz: r.rz * 1.16, w: r.w }], 9, { c: o.cuff }); }
    if (o.band) g.loft([{ y: 1.3, x, rx: 0.066 * A, rz: 0.069 * A, w: [U, U, 0] }, { y: 1.255, x, rx: 0.063 * A, rz: 0.066 * A, w: [U, U, 0] }], 9, { c: o.band });
    hand(g, W, x, s, o.glove || sk, o.fingers || o.glove || sk);
    if (o.glove) g.loft([{ y: 0.945, x, rx: 0.045 * A, rz: 0.048 * A, w: [F, F, 0] }, { y: 0.895, x, rx: 0.04 * A, rz: 0.044 * A, w: [F, W, 0.4] }, { y: 0.868, x, rx: 0.036, rz: 0.042, w: [W, W, 0] }], 9, { c: o.gloveCuff || dark(o.glove, 0.8) });
  }
}
/** Loose fist; reads as gripping whatever it holds. */
function hand(g, W, x, s, c, f) {
  g.bone = W; g.box(x, 0.838, 0, 0.044, 0.078, 0.078, c, 0.014);
  for (let i = 0; i < 4; i++) { const z = -0.028 + i * 0.019; g.box(x - s * 0.012, 0.79, z, 0.05, 0.034, 0.0175, f, 0.007); g.box(x - s * 0.034, 0.812, z, 0.018, 0.036, 0.0168, f, 0.006); }
  g.push().move(x - s * 0.018, 0.832, -0.046).rot(0.3, 0, s * 0.25); g.box(0, 0, 0, 0.026, 0.06, 0.024, f, 0.009); g.pop(); g.bone = 0;
}
function torso(g, o) {
  const B = o.bulk || 1, t = o.waist || 1, R = [
    { y: o.hem || 0.93, rx: 0.15 * B, rz: 0.118 * B, w: [H, H, 0] }, { y: 1.0, rx: 0.147 * B, rz: 0.116 * B, w: [H, S, 0.25] }, { y: 1.08, rx: 0.139 * B * t, rz: 0.108 * B * t, w: [S, S, 0] }, { y: 1.17, rx: 0.145 * B * t, rz: 0.111 * B, w: [S, C, 0.35] },
    { y: 1.27, rx: 0.165 * B, rz: 0.123 * B, z: -0.004, w: [C, C, 0] }, { y: 1.35, rx: 0.174 * B, rz: 0.126 * B, z: -0.005, w: [C, C, 0] }, { y: 1.42, rx: 0.158 * B, rz: 0.113 * B, w: [C, C, 0] }, { y: 1.46, rx: 0.112 * B, rz: 0.088 * B, w: [C, C, 0] }, { y: 1.482, rx: 0.066, rz: 0.064, w: [C, N, 0.4] },
  ];
  g.loft(R.map((r) => ({ ...r, sq: 0.28 })), 14, { c: o.top });
  g.loft([{ y: 1.44, rx: 0.05, rz: 0.052, w: [C, N, 0.5] }, { y: 1.56, rx: 0.047, rz: 0.05, z: -0.004, w: [N, HD, 0.6] }], 9, { c: o.neck || o.skin });
  if (o.belt) { g.bone = H; g.loft([{ y: 0.972, rx: 0.156 * B, rz: 0.124 * B, sq: 0.28 }, { y: 0.93, rx: 0.157 * B, rz: 0.125 * B, sq: 0.28 }], 14, { c: o.belt }); g.box(0, 0.951, -0.126 * B, 0.05, 0.04, 0.014, o.buckle || 0xd8a63c, 0.005); g.bone = 0; }
}
/** Slab that follows the chest curve: vests, straps, zips. */
function chestPlate(g, x, y, w, h, c, o = {}) { const B = o.bulk || 1; g.bone = o.bone === undefined ? C : o.bone; g.push().move(x, y, (o.back ? 1 : -1) * (o.d || 0.124) * B).rot(0, o.back ? Math.PI : 0, o.r || 0); g.box(0, 0, 0, w, h, o.t || 0.022, c, Math.min(0.008, h * 0.4, w * 0.4)); g.pop(); g.bone = 0; }
function strap(g, x0, x1, c, w = 0.036, B = 1) { // diagonal band around the torso
  g.bone = C; const n = 14; for (const f of [1, -1]) for (let i = 0; i < n / 2; i++) { const q = (t) => { const y = 1.45 - t * 0.44, x = lerp(x0, x1, t), rx = lerp(0.165, 0.15, t) * B, rz = lerp(0.118, 0.12, t) * B; return V(x, y, -f * rz * Math.sqrt(Math.max(0.06, 1 - (x / rx) ** 2)) * 1.06); }; const a = q(i / (n / 2)), b = q((i + 1) / (n / 2)), m = a.clone().add(b).multiplyScalar(0.5), d = b.clone().sub(a), l = d.length(); g.push(); g.m.multiply(new THREE.Matrix4().lookAt(V(0, 0, 0), d, V(0, 0, -f)).setPosition(m)); g.box(0, 0, 0, w, 0.014, l * 1.12, c, 0.004); g.pop(); } g.bone = 0;
}

// ------------------------------------------------------------------ heads
const HEAD = [[1.543, 0.044, 0.05, -0.04], [1.568, 0.072, 0.078, -0.027], [1.605, 0.092, 0.1, -0.013], [1.65, 0.102, 0.112, -0.004], [1.7, 0.104, 0.117, 0.003], [1.745, 0.093, 0.106, 0.008], [1.778, 0.064, 0.076, 0.012], [1.794, 0.024, 0.03, 0.014]];
const headAt = (y) => { let i = 0; while (i < HEAD.length - 2 && y > HEAD[i + 1][0]) i++; const a = HEAD[i], b = HEAD[i + 1], t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1); return [lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)]; };
const faceZ = (x, y) => { const [rx, rz, z] = headAt(y); return z - rz * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / rx, 2.3)), 1 / 2.3); };
function head(g, o) {
  g.bone = HD; const j = o.jaw || 1;
  g.loft(HEAD.map(([y, rx, rz, z], i) => ({ y, rx: rx * (i < 3 ? j : 1), rz, z, sq: 0.16, w: [HD, HD, 0] })), 14, { c: o.skin });
  for (const s of [-1, 1]) { g.ball(s * 0.103, 1.652, 0.012, 0.014, 0.027, 0.019, o.skin, 7, 5); }
  if (o.noFace) return;
  const ey = 1.662, ex = 0.041, sh = o.eyeH || 1;
  for (const s of [-1, 1]) {
    const z = faceZ(s * ex, ey), a = s * 0.33;
    g.push().move(s * ex, ey, z + 0.0045).rot(0, -a, -s * (o.tilt || 0.06));
    g.ball(0, 0, 0, 0.0225, 0.0145 * sh, 0.0085, WHITE, 10, 6); g.ball(-s * 0.003, 0, -0.0044, 0.0108, 0.0125 * sh, 0.0062, o.eye || 0x5a3a22, 9, 5); g.ball(-s * 0.003, 0, -0.0072, 0.0058, 0.0072 * sh, 0.0045, 0x0c0d10, 8, 5); g.glow = 0.5; g.ball(s * 0.001, 0.0045, -0.0104, 0.0022, 0.0024, 0.0016, 0xffffff, 5, 4); g.glow = 0;
    g.push().move(0, 0.0125 * sh, -0.004).rot(0.25, 0, s * 0.1); g.box(0, 0, 0, 0.05, 0.0062, 0.011, o.lash || dark(o.hair, 0.55), 0.0025); g.pop();
    g.push().move(s * 0.002, 0.031 + (o.browUp || 0), -0.002).rot(0, 0, s * (o.brow === undefined ? 0.1 : o.brow)); g.box(0, 0, 0, 0.05, o.browH || 0.0095, 0.012, o.browC || dark(o.hair, 0.8), 0.004); g.pop(); g.pop();
  }
  // nose and mouth
  const nz = faceZ(0, 1.632); g.push().move(0, 1.633, nz - 0.003).rot(-0.12, 0, 0); g.side([[0.0, 0.028], [0.013, -0.006], [0.01, -0.013], [-0.008, -0.013], [-0.008, 0.028]], 0.021 * (o.nose || 1), mix(o.skin, 0xc05a3a, 0.1), 0, 0.006); g.pop();
  const mz = faceZ(0, 1.594), sm = o.smile === undefined ? 0.2 : o.smile, lip = o.lip || mix(o.skin, 0x7a2a22, 0.5); for (const s of [-1, 1]) { g.push().move(s * 0.0125, 1.5935, mz + 0.0025).rot(0, -s * 0.2, s * sm); g.box(0, 0, 0, 0.0285, 0.0062, 0.008, lip, 0.002); g.pop(); }
}
/** Hair shell over the skull. front = how low it comes at the forehead. */
function cap(g, c, o = {}) {
  g.bone = HD; const k = o.k || 1.09, rows = []; const seg = 16, rings = 8, F = o.front || 1.722, B = o.back || 1.58, SD = o.side || 1.66;
  for (let j = 0; j <= rings; j++) { const row = []; for (let i = 0; i <= seg; i++) { const th = (i / seg) * Math.PI * 2, c0 = Math.cos(th), s0 = Math.sin(th), low = -s0 > 0 ? lerp(SD, F, Math.pow(-s0, 1.2)) : lerp(SD, B, Math.pow(s0, 1.1)), y = lerp(1.8, low, Math.pow(j / rings, 0.8)); const [rx, rz, z] = headAt(Math.min(y, 1.7935)), p = V(c0 * rx * k + 0, y + (1 - j / rings) * (o.lift || 0.012), z + s0 * rz * k); row.push(g.vert(p, V(c0 / rx, (y - 1.66) * 60, s0 / rz).normalize(), j > rings - 2 ? dark(c, 0.86) : c)); } rows.push(row); }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { g.tri(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1]); g.tri(rows[j][i], rows[j + 1][i + 1], rows[j + 1][i]); }
}
const tuft = (g, pts, r0, r1, c, seg = 6) => { for (let i = 0; i + 1 < pts.length; i++) { const t0 = i / (pts.length - 1), t1 = (i + 1) / (pts.length - 1); g.cyl(pts[i], pts[i + 1], lerp(r0, r1, t0), lerp(r0, r1, t1), c, seg); } };

// ------------------------------------------------------------------ the roster
const BUILD = {
  skip(g, A) {
    const amber = A.color, navy = A.color2, o = { skin: A.skin, hair: A.hair };
    legs(g, { ...o, pants: 0x3b4a5c, shoes: amber, sole: WHITE, lace: navy, knee: navy, sock: WHITE, cuffY: 0.18, wide: 1.04 });
    torso(g, { ...o, top: navy, belt: INK, hem: 0.95 }); arms(g, { ...o, sleeve: navy, sleeveY: 1.03, cuff: amber, glove: INK, fingers: A.skin, armW: 1.04, band: amber });
    chestPlate(g, 0, 1.2, 0.016, 0.42, amber, { t: 0.012 }); for (const s of [-1, 1]) chestPlate(g, s * 0.075, 1.37, 0.1, 0.05, amber, { r: s * 0.18, t: 0.014, d: 0.127 });
    g.bone = C; g.loft([{ y: 1.43, rx: 0.12, rz: 0.12, z: 0.03 }, { y: 1.47, rx: 0.108, rz: 0.115, z: 0.035 }, { y: 1.51, rx: 0.085, rz: 0.1, z: 0.045 }], 12, { c: dark(navy, 0.8), open: 1 }); // hood
    strap(g, -0.12, 0.13, amber, 0.045); g.bone = C; g.push().move(0.02, 1.2, 0.2).rot(0.04, 0, -0.12); g.box(0, 0, 0, 0.33, 0.3, 0.15, amber, 0.035); g.box(0, 0.075, 0.066, 0.335, 0.15, 0.035, dark(amber, 0.86), 0.014); g.box(0, 0.005, 0.088, 0.05, 0.04, 0.012, INK, 0.004); g.box(-0.1, -0.08, 0.078, 0.07, 0.05, 0.004, WHITE); g.pop();
    head(g, { ...o, smile: 0.32, eye: 0x4a2c16, brow: 0.05 }); cap(g, A.hair, { front: 1.735, side: 1.7, back: 1.62, k: 1.06 });
    g.bone = HD; const band = (y0, y1, c, k) => g.loft([y0, y1].map((y) => { const [rx, rz, z] = headAt(y); return { y, rx: rx * k, rz: rz * k, z, sq: 0.16 }; }), 14, { c, open: 1 }); band(1.704, 1.738, amber, 1.1);
    for (let i = 0; i < 13; i++) { const a = (i / 13) * 6.28, r = 0.035 + (i % 3) * 0.02, x = Math.cos(a) * r, z = 0.05 + Math.sin(a) * r; tuft(g, [[x, 1.785, z], [x * 1.7, 1.85, z * 1.15 + 0.02], [x * 2.5, 1.85 - (i % 2) * 0.03, z * 1.3 + 0.07]], 0.017, 0.011, i % 4 ? A.hair : mix(A.hair, amber, 0.75), 5); }
    for (const s of [-1, 1]) { g.push().move(s * 0.041, 1.735, faceZ(0.041, 1.735) - 0.012).rot(-0.25, -s * 0.3, 0); g.cyl([0, 0, 0.012], [0, 0, -0.014], 0.031, 0.028, INK, 12); g.glow = 0.25; g.cyl([0, 0, -0.014], [0, 0, -0.016], 0.023, 0.023, 0x7fd8ff, 12); g.glow = 0; g.pop(); }
  },
  saffron(g, A) {
    const red = A.color, cream = A.color2, o = { skin: A.skin, hair: A.hair };
    legs(g, { ...o, pants: 0x4a2b33, shoes: 0x2b2328, sole: red, boots: 0.24, wide: 1.16, cuffY: 0.22 }); torso(g, { ...o, top: red, waist: 0.92, bulk: 0.96, hem: 0.95 }); arms(g, { ...o, sleeve: red, sleeveY: 1.17, cuff: cream, glove: 0x3a2b2c, armW: 0.96 });
    // apron
    g.loft([{ y: 1.36, rx: 0.1, rz: 0.131, w: [C, C, 0] }, { y: 1.2, rx: 0.142, rz: 0.124, w: [S, C, 0.5] }, { y: 1.06, rx: 0.156, rz: 0.126, w: [S, S, 0] }, { y: 0.95, rx: 0.176, rz: 0.142, w: [H, H, 0] }, { y: 0.8, rx: 0.215, rz: 0.178, w: [H, H, 0] }, { y: 0.7, rx: 0.232, rz: 0.196, w: [H, H, 0] }].map((r) => ({ ...r, sq: 0.3 })), 14, { c: cream, open: 1 });
    g.bone = H; g.loft([{ y: 1.0, rx: 0.16, rz: 0.13, sq: 0.3 }, { y: 0.945, rx: 0.166, rz: 0.136, sq: 0.3 }], 14, { c: 0x2f7f79 }); g.box(0, 0.86, -0.156, 0.11, 0.07, 0.012, dark(cream, 0.86), 0.004); for (const [x, c] of [[-0.03, 0xb9c2c9], [0.005, 0x9a6438]]) g.cyl([x, 0.86, -0.163], [x, 0.94, -0.163], 0.008, 0.008, c, 6);
    for (const s of [-1, 1]) { g.bone = C; g.cyl([s * 0.075, 1.36, -0.127], [s * 0.05, 1.475, -0.06], 0.011, 0.011, 0x2f7f79, 6); }
    // gas bottle on her back
    g.bone = C; g.cyl([0, 1.02, 0.185], [0, 1.3, 0.185], 0.082, 0.082, 0x2f7f79, 14); g.ball(0, 1.3, 0.185, 0.082, 0.06, 0.082, 0x2f7f79, 14, 4, { to: 0.5 }); g.cyl([0, 1.35, 0.185], [0, 1.4, 0.185], 0.022, 0.022, 0xd8a63c, 8); g.cyl([0, 1.1, 0.185], [0, 1.16, 0.185], 0.0835, 0.0835, cream, 14); g.box(0, 1.41, 0.185, 0.08, 0.016, 0.026, red, 0.004); for (const y of [1.06, 1.24]) g.box(0, y, 0.12, 0.2, 0.025, 0.05, INK, 0.006); tuft(g, [[0.02, 1.38, 0.185], [0.12, 1.4, 0.15], [0.18, 1.3, 0.06]], 0.009, 0.009, INK, 5);
    head(g, { ...o, eye: 0x7a3d12, smile: 0.26, brow: 0.2, tilt: 0.14, lip: 0xa8352c }); cap(g, A.hair, { front: 1.728, side: 1.655, back: 1.56, k: 1.085 });
    g.bone = HD; g.loft([1.7, 1.752].map((y) => { const [rx, rz, z] = headAt(y); return { y, rx: rx * 1.12, rz: rz * 1.115, z, sq: 0.16 }; }), 14, { c: cream, open: 1 }); for (const s of [-1, 1]) tuft(g, [[s * 0.012, 1.728, 0.13], [s * 0.05, 1.7, 0.175], [s * 0.06, 1.63, 0.19]], 0.016, 0.02, cream, 5);
    g.ball(0, 1.835, 0.03, 0.057, 0.052, 0.057, A.hair, 12, 8); g.loft([{ y: 1.79, rx: 0.04, rz: 0.04, z: 0.025 }, { y: 1.805, rx: 0.044, rz: 0.044, z: 0.025 }], 10, { c: red }); g.cyl([-0.12, 1.88, 0.02], [0.11, 1.8, 0.045], 0.0045, 0.0045, 0xd8b483, 5); g.cyl([-0.1, 1.8, 0.055], [0.12, 1.885, 0.02], 0.0045, 0.0045, 0xd8b483, 5); g.ball(0.125, 1.887, 0.019, 0.013, 0.013, 0.013, red, 7, 5); for (const s of [-1, 1]) tuft(g, [[s * 0.093, 1.7, -0.06], [s * 0.107, 1.64, -0.062], [s * 0.098, 1.59, -0.066]], 0.012, 0.005, A.hair, 5); for (const s of [-1, 1]) { g.ball(s * 0.108, 1.622, 0.0, 0.011, 0.011, 0.011, 0xd8a63c, 7, 5); }
  },
  moth(g, A) {
    const lav = A.color, plum = A.color2, o = { skin: A.skin, hair: A.hair };
    legs(g, { ...o, pants: dark(plum, 0.75), shoes: INK, sole: 0x6a5a92, boots: 0.36, wide: 0.92 }); torso(g, { ...o, top: plum, waist: 0.9, bulk: 0.94, belt: 0x8f7ad0 }); arms(g, { ...o, sleeve: plum, glove: lav, armW: 0.92 });
    // coat tails and wing cape
    for (const s of [-1, 1]) { g.bone = H; const P = [[s * 0.02, 1.02, 0.125], [s * 0.15, 1.02, 0.06], [s * 0.22, 0.62, 0.12], [s * 0.1, 0.5, 0.2], [s * 0.03, 0.62, 0.18]].map((p) => V(...p)); const f = s > 0 ? P : [...P].reverse(); g.face(f, plum); g.face([...f].reverse(), lav); }
    g.bone = C; const n = 12, Lp = []; for (let i = 0; i <= n; i++) { const t = i / n, a = lerp(-1.32, 1.32, t), y1 = 1.03 - Math.abs(Math.sin(a * 1.2)) * 0.1 + (i % 4 === 2 ? 0.045 : 0), sx = Math.sin(a), cz = Math.cos(a); Lp.push([V(sx * 0.13, 1.455, cz * 0.1 + 0.005), V(sx * 0.235, 1.36, cz * 0.165 + 0.02), V(sx * 0.33, 1.2, cz * 0.24 + 0.03), V(sx * 0.41, y1, cz * 0.3 + 0.045)]); }
    const cols = [lav, mix(lav, plum, 0.15), mix(lav, plum, 0.55), mix(lav, 0xffffff, 0.3)]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const q = [Lp[i][k], Lp[i + 1][k], Lp[i + 1][k + 1], Lp[i][k + 1]]; const nn = V().subVectors(q[1], q[0]).cross(V().subVectors(q[3], q[0])).normalize(); const o2 = nn.z < 0 && Math.abs(nn.z) > 0.2 ? -1 : 1; void o2; const ids = q.map((p, z) => g.vert(p, V(p.x * 1.6, 0.35, p.z + 0.08).normalize(), cols[z < 2 ? k : k + 1])); g.tri(ids[0], ids[2], ids[1]); g.tri(ids[0], ids[3], ids[2]); const id2 = q.map((p) => g.vert(p, V(-p.x, 0, -p.z).normalize(), dark(plum, 0.8))); g.tri(id2[0], id2[1], id2[2]); g.tri(id2[0], id2[2], id2[3]); }
    for (const s of [-1, 1]) { g.push().move(s * 0.21, 1.2, 0.225).rot(0, s * 0.75, 0); g.cyl([0, 0, 0.012], [0, 0, 0.026], 0.045, 0.045, WHITE, 12); g.cyl([0, 0, 0.026], [0, 0, 0.032], 0.027, 0.027, INK, 12); g.pop(); }
    g.loft([{ y: 1.425, rx: 0.15, rz: 0.13 }, { y: 1.47, rx: 0.13, rz: 0.12 }, { y: 1.52, rx: 0.1, rz: 0.1, z: 0.01 }], 12, { c: 0xe9e2f6, open: 1 }); g.loft([{ y: 1.52, rx: 0.09, rz: 0.09, z: 0.01 }, { y: 1.44, rx: 0.11, rz: 0.1 }], 12, { c: 0xcfc4e8, open: 1 });
    g.bone = H; g.cyl([0.17, 0.93, -0.02], [0.18, 0.86, -0.02], 0.004, 0.004, 0xd8a63c, 5); g.cyl([0.18, 0.86, -0.02], [0.18, 0.845, -0.02], 0.012, 0.036, 0xd8a63c, 8); g.glow = 1; g.cyl([0.18, 0.845, -0.02], [0.18, 0.77, -0.02], 0.028, 0.028, 0xffe7a8, 8); g.glow = 0; g.cyl([0.18, 0.77, -0.02], [0.18, 0.755, -0.02], 0.036, 0.036, 0xd8a63c, 8);
    head(g, { ...o, eye: 0x7a5cd8, smile: 0.08, brow: -0.12, browC: 0xa59dbd, tilt: 0.02, eyeH: 0.92, lip: 0x9a6a86, lash: 0x4a4068 }); cap(g, A.hair, { front: 1.7, side: 1.6, back: 1.52, k: 1.12, lift: 0.02 }); g.bone = HD;
    for (const s of [-1, 1]) { tuft(g, [[s * 0.085, 1.72, -0.075], [s * 0.108, 1.64, -0.07], [s * 0.1, 1.55, -0.055]], 0.024, 0.008, A.hair, 6); const p = [[s * 0.045, 1.79, -0.05], [s * 0.085, 1.87, -0.075], [s * 0.14, 1.925, -0.07], [s * 0.2, 1.94, -0.04]]; tuft(g, p, 0.007, 0.004, 0x8f7ad0, 5); for (let i = 0; i < 9; i++) { const t = 0.35 + i * 0.075, k = Math.min(2, Math.floor(t * 3)), q = t * 3 - k, a = p[k], b = p[k + 1], x = lerp(a[0], b[0], q), y = lerp(a[1], b[1], q), z = lerp(a[2], b[2], q); g.cyl([x, y, z], [x - s * 0.004, y + 0.036, z + 0.004], 0.0035, 0.0015, lav, 4); g.cyl([x, y, z], [x + s * 0.016, y - 0.032, z + 0.004], 0.0035, 0.0015, lav, 4); } }
  },
  rerun(g, A) {
    const teal = A.color, bone = A.color2, o = { skin: A.skin, hair: A.hair };
    legs(g, { ...o, pants: 0x34394a, shoes: bone, sole: teal, lace: INK, cuffY: 0.15, wide: 1.0, sock: teal }); torso(g, { ...o, top: bone, neck: 0x2b2f3a, bulk: 1.0, belt: 0x34394a, buckle: teal }); arms(g, { ...o, sleeve: bone, glove: 0x34394a, armW: 1.0, cuff: teal });
    for (const s of [-1, 1]) { g.bone = C; g.push().move(s * 0.055, 1.345, -0.125).rot(0.06, 0, s * 0.3); g.box(0, 0, 0, 0.058, 0.2, 0.016, dark(bone, 0.86), 0.005); g.pop(); } g.bone = C; g.side([[0.118, 1.46], [0.133, 1.4], [0.135, 1.26], [0.125, 1.2], [0.118, 1.24]], 0.036, teal, 0, 0.004); g.side([[0.12, 1.462], [0.137, 1.455], [0.137, 1.42], [0.12, 1.42]], 0.044, dark(teal, 0.8), 0, 0.004);
    for (const [y, x] of [[1.2, 0.05], [1.12, 0.05]]) chestPlate(g, x, y, 0.018, 0.018, INK, { bone: S, d: 0.114 }); chestPlate(g, -0.1, 1.31, 0.05, 0.016, teal);
    g.bone = C; g.box(0, 1.24, 0.17, 0.25, 0.24, 0.1, 0x3b4152, 0.02); g.box(0, 1.24, 0.222, 0.2, 0.17, 0.012, 0x20242f, 0.004); for (const s of [-1, 1]) { g.push().move(s * 0.045, 1.25, 0.23); g.cyl([0, 0, 0], [0, 0, 0.01], 0.032, 0.032, bone, 12); g.cyl([0, 0, 0.01], [0, 0, 0.014], 0.012, 0.012, INK, 8); g.pop(); } tuft(g, [[0.09, 1.34, 0.2], [0.13, 1.46, 0.16], [0.06, 1.6, 0.12]], 0.011, 0.011, INK, 6); tuft(g, [[-0.09, 1.34, 0.2], [-0.11, 1.44, 0.17], [-0.04, 1.58, 0.12]], 0.008, 0.008, teal, 6);
    // television head
    g.bone = HD; g.box(0, 1.672, 0.005, 0.292, 0.246, 0.2, bone, 0.034); g.box(0, 1.672, 0.115, 0.22, 0.18, 0.07, dark(bone, 0.82), 0.03); g.box(-0.02, 1.676, -0.093, 0.222, 0.196, 0.018, 0x34394a, 0.02); g.glow = 0.55; g.push().move(-0.02, 1.676, -0.094); g.ball(0, 0, 0, 0.094, 0.082, 0.02, 0x0f4a52, 16, 8); g.pop(); g.glow = 1.2;
    for (const s of [-1, 1]) { g.push().move(-0.02 + s * 0.036, 1.69, -0.1125).rot(0, -s * 0.12, 0); g.box(0, 0, 0, 0.021, 0.044, 0.006, teal, 0.002); g.pop(); } g.push().move(-0.02, 1.644, -0.113); g.box(0, 0, 0, 0.034, 0.008, 0.005, teal, 0.001); for (const s of [-1, 1]) g.box(s * 0.021, 0.006, 0, 0.01, 0.008, 0.005, teal, 0.001); g.pop(); g.glow = 0;
    for (const [y, c] of [[1.735, 0xe86a4a], [1.695, 0x34394a]]) g.cyl([0.118, y, -0.092], [0.118, y, -0.106], 0.0145, 0.0125, c, 10); for (let i = 0; i < 4; i++) g.box(0.118, 1.655 - i * 0.012, -0.096, 0.026, 0.005, 0.004, 0x34394a); g.ball(0, 1.8, 0.02, 0.03, 0.022, 0.03, 0x34394a, 10, 5); for (const s of [-1, 1]) { g.cyl([s * 0.01, 1.805, 0.02], [s * 0.13, 1.98, 0.03], 0.0045, 0.003, 0xb9c2c9, 5); g.ball(s * 0.13, 1.98, 0.03, 0.011, 0.011, 0.011, teal, 7, 5); } for (const s of [-1, 1]) g.cyl([s * 0.144, 1.67, 0.01], [s * 0.16, 1.67, 0.01], 0.034, 0.03, 0x34394a, 12);
  },
  coda(g, A) {
    const blue = A.color, white = A.color2, o = { skin: A.skin, hair: A.hair };
    legs(g, { ...o, pants: 0x262c3b, shoes: white, sole: blue, lace: blue, cuffY: 0.14, wide: 1.08, flare: 1.1, sock: white }); torso(g, { ...o, top: 0x2f3a55, bulk: 0.98 }); arms(g, { ...o, sleeve: 0x2f3a55, sleeveY: 0.96, cuff: blue, glove: INK, fingers: A.skin });
    // puffer vest
    for (const [y0, y1, k] of [[1.0, 1.09, 1.13], [1.09, 1.18, 1.17], [1.18, 1.27, 1.19], [1.27, 1.36, 1.16], [1.36, 1.44, 1.08]]) { const r = (y) => (y < 1.1 ? [0.146, 0.114] : y < 1.25 ? [0.155, 0.117] : y < 1.38 ? [0.174, 0.126] : [0.15, 0.11]), a = r(y0), b = r(y1), m = (y0 + y1) / 2, w = y1 < 1.12 ? [H, S, 0.7] : y1 < 1.2 ? [S, C, 0.4] : [C, C, 0]; g.loft([{ y: y0, rx: a[0] * (k - 0.05), rz: a[1] * (k - 0.05), w }, { y: m, rx: ((a[0] + b[0]) / 2) * k * 1.03, rz: ((a[1] + b[1]) / 2) * k * 1.05, w }, { y: y1, rx: b[0] * (k - 0.05), rz: b[1] * (k - 0.05), w }].map((q) => ({ ...q, sq: 0.3 })), 14, { c: y0 > 1.25 ? blue : white, open: 1 }); }
    chestPlate(g, 0, 1.22, 0.018, 0.42, INK, { d: 0.142, t: 0.01 }); g.bone = C; g.loft([{ y: 1.43, rx: 0.115, rz: 0.105 }, { y: 1.5, rx: 0.1, rz: 0.1 }, { y: 1.52, rx: 0.088, rz: 0.088 }], 12, { c: blue, open: 1 }); g.loft([{ y: 1.52, rx: 0.084, rz: 0.084 }, { y: 1.44, rx: 0.09, rz: 0.088 }], 12, { c: dark(blue, 0.6), open: 1 });
    // speaker pack
    g.box(0, 1.23, 0.205, 0.27, 0.34, 0.12, 0x1f2430, 0.022); for (const [y, r] of [[1.3, 0.062], [1.155, 0.078]]) { g.cyl([0, y, 0.262], [0, y, 0.274], r, r, blue, 16); g.cyl([0, y, 0.274], [0, y, 0.268], r * 0.8, r * 0.3, 0x11141b, 16); g.ball(0, y, 0.268, r * 0.3, r * 0.3, 0.012, white, 10, 5); }
    head(g, { ...o, eye: 0x2c1a10, smile: 0.16, brow: 0.02, eyeH: 0.95, nose: 1.15 }); g.bone = HD; const R = (i) => Math.abs(Math.sin(i * 12.9898) * 43758.5) % 1; cap(g, A.hair, { front: 1.735, side: 1.69, back: 1.6, k: 1.05 });
    for (let i = 0; i < 26; i++) { const u = (i + 0.5) / 26, ph = Math.acos(1 - u * 1.25), th = i * 2.4, r = 0.112; const x = Math.sin(ph) * Math.cos(th) * r, z = 0.03 + Math.sin(ph) * Math.sin(th) * r * 1.05, y = 1.745 + Math.cos(ph) * r * 0.95; if (z < -0.055 && y < 1.77) continue; g.ball(x, y, z, 0.04 + R(i) * 0.014, 0.038 + R(i + 9) * 0.012, 0.04 + R(i + 5) * 0.012, i % 5 === 0 ? mix(A.hair, blue, 0.3) : A.hair, 7, 5); }
    for (const s of [-1, 1]) { g.cyl([s * 0.098, 1.655, 0.012], [s * 0.128, 1.655, 0.012], 0.048, 0.05, INK, 14); g.cyl([s * 0.128, 1.655, 0.012], [s * 0.148, 1.655, 0.012], 0.044, 0.037, blue, 14); g.glow = 0.9; g.cyl([s * 0.148, 1.655, 0.012], [s * 0.15, 1.655, 0.012], 0.018, 0.018, 0xbfe0ff, 10); g.glow = 0; } const hb = []; for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI; hb.push([Math.cos(a) * 0.137, 1.68 + Math.sin(a) * 0.205, 0.016]); } tuft(g, hb, 0.014, 0.014, white, 6); g.cyl([-0.125, 1.63, -0.015], [-0.06, 1.592, -0.115], 0.004, 0.004, INK, 5); g.ball(-0.055, 1.59, -0.12, 0.011, 0.009, 0.011, INK, 7, 5);
  },
  flint(g, A) {
    const rust = A.color, grey = A.color2, o = { skin: A.skin, hair: A.hair, bulk: 1.18 };
    legs(g, { ...o, bulk: 1.12, pants: 0x4b4238, shoes: 0x3a2a20, sole: INK, boots: 0.3, lace: 0xd8a63c, knee: 0x6a5d4c }); torso(g, { ...o, top: 0x8a3f2a, belt: 0x3a2a20, waist: 1.1 }); arms(g, { ...o, sleeve: 0x8a3f2a, sleeveY: 1.06, cuff: 0x6e3222, glove: 0xa9824f, armW: 1.2, shX: 1.09 });
    // blasting vest
    g.loft([{ y: 1.0, rx: 0.192, rz: 0.155, w: [H, S, 0.6] }, { y: 1.14, rx: 0.194, rz: 0.156, w: [S, C, 0.3] }, { y: 1.3, rx: 0.212, rz: 0.162, w: [C, C, 0] }, { y: 1.4, rx: 0.196, rz: 0.148, w: [C, C, 0] }, { y: 1.45, rx: 0.15, rz: 0.12, w: [C, C, 0] }].map((q) => ({ ...q, sq: 0.35 })), 14, { c: grey, open: 1 }); chestPlate(g, 0, 1.22, 0.05, 0.4, rust, { d: 0.162, t: 0.014 });
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { g.bone = C; const x = s * (0.062 + i * 0.042), z = -0.166 + i * 0.012; g.cyl([x, 1.25, z - 0.008], [x, 1.35, z - 0.008], 0.0165, 0.0165, 0xd8442e, 8, { capB: 0xf4e6c8 }); g.cyl([x, 1.35, z - 0.008], [x, 1.372, z - 0.008], 0.003, 0.003, 0xf4e6c8, 4); } for (const s of [-1, 1]) chestPlate(g, s * 0.105, 1.29, 0.14, 0.026, 0x3a2a20, { d: 0.17, t: 0.03, r: 0, bulk: 0.99 });
    g.bone = C; g.push().move(0, 1.24, 0.21); g.box(0, 0, 0, 0.3, 0.3, 0.13, 0x6a5d4c, 0.03); g.cyl([-0.18, 0.19, 0.0], [0.18, 0.19, 0.0], 0.055, 0.055, rust, 12); g.box(0.09, -0.02, 0.07, 0.09, 0.14, 0.03, dark(0x6a5d4c, 0.8), 0.01); g.pop(); g.cyl([0.12, 1.0, 0.27], [-0.13, 1.52, 0.24], 0.013, 0.013, 0x9a6438, 6); g.push().move(-0.14, 1.53, 0.24).rot(0, 0, 0.45); g.box(0, 0, 0, 0.17, 0.052, 0.052, 0x8d969f, 0.008); g.pop();
    head(g, { ...o, jaw: 1.14, eye: 0x4f7f98, brow: 0.14, browH: 0.016, browC: 0xa39d90, smile: 0.02, nose: 1.5, lash: 0x7a7468, eyeH: 0.8 }); cap(g, A.hair, { front: 1.74, side: 1.63, back: 1.57, k: 1.06 }); g.bone = HD;
    // beard
    for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.5, x = Math.sin(a) * 0.085, z = -Math.cos(a) * 0.078 - 0.018; tuft(g, [[x * 1.08, 1.622 - Math.cos(a) * 0.018, z], [x * 0.98, 1.56, z - 0.012], [x * 0.66, 1.485 - Math.cos(a) * 0.03, z - 0.014]], 0.03, 0.01, i % 2 ? A.hair : dark(A.hair, 0.9), 6); } for (const s of [-1, 1]) tuft(g, [[0, 1.612, -0.13], [s * 0.03, 1.607, -0.125], [s * 0.062, 1.588, -0.108]], 0.013, 0.007, mix(A.hair, 0xffffff, 0.25), 6);
    // hard hat with lamp
    g.push().move(0, 1.722, 0.004); g.ball(0, 0, 0, 0.131, 0.108, 0.143, rust, 16, 6, { to: 0.5 }); g.cyl([0, -0.006, 0], [0, 0.004, 0], 0.152, 0.148, rust, 18); g.box(0, 0.052, 0, 0.034, 0.12, 0.26, dark(rust, 0.85), 0.012); g.box(0, 0.002, -0.143, 0.17, 0.012, 0.07, rust, 0.005); g.pop(); g.push().move(0, 1.772, -0.132).rot(0.1, 0, 0); g.cyl([0, 0, 0.02], [0, 0, -0.012], 0.03, 0.034, INK, 12); g.glow = 1.2; g.cyl([0, 0, -0.012], [0, 0, -0.014], 0.027, 0.027, 0xfff1c4, 12); g.glow = 0; g.pop();
  },
  mason(g, A) {
    const yel = A.color, green = A.color2, o = { skin: A.skin, hair: A.hair, bulk: 1.1 };
    legs(g, { ...o, bulk: 1.06, pants: 0x4f6b8a, shoes: 0xb77a3a, sole: 0xe9dcc2, boots: 0.22, lace: INK, knee: INK, cuffY: 0.2 }); torso(g, { ...o, top: WHITE, belt: 0x7a4a26, buckle: 0xb9c2c9 }); arms(g, { ...o, sleeve: green, sleeveY: 1.18, cuff: dark(green, 0.75), glove: yel, fingers: 0xe9dcc2, armW: 1.14, shX: 1.05 });
    g.loft([{ y: 0.985, rx: 0.174, rz: 0.14, w: [H, S, 0.5] }, { y: 1.12, rx: 0.172, rz: 0.138, w: [S, C, 0.2] }, { y: 1.3, rx: 0.198, rz: 0.15, w: [C, C, 0] }, { y: 1.4, rx: 0.184, rz: 0.138, w: [C, C, 0] }, { y: 1.45, rx: 0.14, rz: 0.112, w: [C, C, 0] }].map((q) => ({ ...q, sq: 0.35 })), 14, { c: green, open: 1 });
    for (const y of [1.06, 1.18]) g.loft([{ y: y + 0.024, rx: 0.192, rz: 0.154, w: y > 1.1 ? [S, C, 0.52] : [S, S, 0] }, { y: y - 0.024, rx: 0.189, rz: 0.152, w: y > 1.1 ? [S, C, 0.38] : [H, S, 0.85] }].map((q) => ({ ...q, sq: 0.35 })), 14, { c: yel, open: 1 }); for (const s of [-1, 1]) for (const b of [0, 1]) chestPlate(g, s * 0.095, 1.325, 0.042, 0.25, yel, { d: 0.142, t: 0.022, back: b, r: s * (b ? 0.06 : -0.06), bulk: 1.02 }); chestPlate(g, 0, 1.22, 0.02, 0.42, INK, { d: 0.149, t: 0.008 });
    // tool belt
    g.bone = H; for (const [x, z, c] of [[-0.17, -0.05, 0x7a4a26], [0.17, -0.05, 0x8d5a30], [0.15, 0.08, 0x7a4a26]]) { g.push().move(x, 0.875, z).rot(0, x > 0 ? 0.3 : -0.3, 0); g.box(0, 0, 0, 0.055, 0.12, 0.1, c, 0.012); g.pop(); } g.cyl([-0.18, 0.86, -0.07], [-0.175, 1.0, -0.06], 0.01, 0.01, 0x9a6438, 6); g.push().move(-0.175, 1.005, -0.06); g.box(0, 0, 0, 0.036, 0.03, 0.1, 0x8d969f, 0.005); g.pop(); g.cyl([0.18, 0.9, -0.06], [0.178, 0.98, -0.055], 0.012, 0.012, 0xe86a4a, 6);
    // blueprint tubes
    g.bone = C; for (const [x, c, r, h] of [[-0.075, 0xe9dcc2, 0.046, 0.17], [0.02, 0x4f8fd0, 0.05, 0.22], [0.105, yel, 0.038, 0.13]]) { g.push().move(x, 1.24, 0.2).rot(0.03, 0, -x * 1.2); g.cyl([0, -0.2, 0], [0, h, 0], r, r, c, 12); g.cyl([0, h, 0], [0, h + 0.025, 0], r * 1.1, r * 1.1, INK, 12); g.cyl([0, -0.215, 0], [0, -0.19, 0], r * 1.1, r * 1.1, INK, 12); g.pop(); } g.box(0, 1.32, 0.165, 0.26, 0.04, 0.1, 0x7a4a26, 0.01); g.box(0, 1.12, 0.165, 0.26, 0.04, 0.1, 0x7a4a26, 0.01);
    head(g, { ...o, jaw: 1.12, eye: 0x4a3018, brow: 0.0, browH: 0.013, smile: 0.12, nose: 1.4 }); cap(g, A.hair, { front: 1.735, side: 1.64, back: 1.57, k: 1.06 }); g.bone = HD;
    for (const s of [-1, 1]) tuft(g, [[0, 1.616, -0.127], [s * 0.026, 1.613, -0.125], [s * 0.052, 1.598, -0.112], [s * 0.066, 1.6, -0.1]], 0.0155, 0.005, A.hair, 6); g.loft(HEAD.slice(0, 3).map(([y, rx, rz, z]) => ({ y: y - 0.002, rx: rx * 1.16, rz: rz * 1.03, z: z + 0.002, sq: 0.16 })), 14, { c: mix(A.skin, A.hair, 0.45), open: 1 });
    // cap with brim and pencil
    g.push().move(0, 1.728, 0.004).rot(-0.03, 0, 0); g.ball(0, 0, 0, 0.12, 0.088, 0.133, yel, 16, 6, { to: 0.5 }); g.loft([{ y: 0.012, rx: 0.121, rz: 0.134 }, { y: -0.012, rx: 0.12, rz: 0.133 }], 16, { c: dark(yel, 0.8) }); g.side([[0.11, -0.012], [0.215, -0.028], [0.215, -0.018], [0.11, 0.006]], 0.17, green, 0, 0.004); g.box(0, 0.034, -0.125, 0.05, 0.036, 0.016, green, 0.005); g.ball(0, 0.088, 0, 0.012, 0.006, 0.012, green, 7, 4); g.pop(); g.cyl([0.112, 1.69, -0.06], [0.118, 1.69, 0.08], 0.0045, 0.0045, 0xe86a4a, 6);
  },
  thistle(g, A) {
    const green = A.color, pur = A.color2, o = { skin: A.skin, hair: A.hair };
    legs(g, { ...o, pants: 0x5a4a3a, shoes: 0x7a4a2e, sole: 0xe9dcc2, boots: 0.34, lace: green, wide: 0.94 }); torso(g, { ...o, top: 0xf0e7d2, waist: 0.88, bulk: 0.93, belt: 0x7a4a2e }); arms(g, { ...o, sleeve: 0xf0e7d2, sleeveY: 1.06, cuff: green, glove: 0xc9955a, armW: 0.94 });
    for (const s of [-1, 1]) { const x = s * 0.187, U = s < 0 ? AL : AR; g.loft([{ y: 1.46, x: x * 0.9, rx: 0.05, rz: 0.055, w: [C, U, 0.5] }, { y: 1.42, x, rx: 0.084, rz: 0.086, w: [C, U, 0.75] }, { y: 1.35, x, rx: 0.088, rz: 0.09, w: [U, U, 0] }, { y: 1.29, x, rx: 0.064, rz: 0.066, w: [U, U, 0] }], 10, { c: 0xf0e7d2 }); g.loft([{ y: 1.292, x, rx: 0.064, rz: 0.067, w: [U, U, 0] }, { y: 1.268, x, rx: 0.062, rz: 0.065, w: [U, U, 0] }], 10, { c: green }); }
    // waistcoat and leaf-cut skirt
    g.loft([{ y: 0.97, rx: 0.152, rz: 0.121, w: [H, S, 0.3] }, { y: 1.08, rx: 0.136, rz: 0.108, w: [S, S, 0] }, { y: 1.18, rx: 0.144, rz: 0.115, w: [S, C, 0.4] }, { y: 1.3, rx: 0.166, rz: 0.126, w: [C, C, 0] }, { y: 1.4, rx: 0.145, rz: 0.116, w: [C, C, 0] }].map((q) => ({ ...q, sq: 0.3 })), 14, { c: pur, open: 1 }); chestPlate(g, 0, 1.33, 0.09, 0.15, 0xf0e7d2, { d: 0.114, t: 0.02 }); for (let i = 0; i < 3; i++) chestPlate(g, 0, 1.2 - i * 0.055, 0.016, 0.016, 0xd8a63c, { d: 0.113, bone: S });
    g.bone = H; for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283 + 0.31, r = 0.13, sx = Math.cos(a), sz = Math.sin(a), tx = -sz, tz = sx, w = 0.062, c = i % 2 ? pur : mix(pur, green, 0.55); if (sz < -0.75) continue; const P = [V(sx * r * 1.12 - tx * w * 0.7, 0.98, sz * r * 0.92 - tz * w * 0.7), V(sx * r * 1.12 + tx * w * 0.7, 0.98, sz * r * 0.92 + tz * w * 0.7), V(sx * 0.215 + tx * w, 0.8, sz * 0.19 + tz * w), V(sx * 0.225, 0.68, sz * 0.2), V(sx * 0.215 - tx * w, 0.8, sz * 0.19 - tz * w)]; g.face(P, c); g.face([...P].reverse(), dark(c, 0.7)); }
    // terrarium pack
    g.bone = C; g.cyl([0, 1.06, 0.2], [0, 1.13, 0.2], 0.1, 0.1, 0x7a4a2e, 14); g.cyl([0, 1.13, 0.2], [0, 1.145, 0.2], 0.094, 0.094, 0x4a3424, 14); for (let i = 0; i < 6; i++) { const a = i * 1.05; g.cyl([Math.cos(a) * 0.095, 1.13, 0.2 + Math.sin(a) * 0.095], [Math.cos(a) * 0.095, 1.38, 0.2 + Math.sin(a) * 0.095], 0.005, 0.005, 0xd8a63c, 5); } g.ball(0, 1.38, 0.2, 0.1, 0.055, 0.1, 0xd8a63c, 12, 4, { to: 0.5 }); for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.025 + (i % 3) * 0.017; g.ball(Math.cos(a) * r, 1.19 + (i % 4) * 0.038, 0.2 + Math.sin(a) * r, 0.03, 0.026, 0.03, i % 3 ? green : dark(green, 0.75), 6, 4); } g.glow = 0.4; g.ball(0.01, 1.32, 0.2, 0.024, 0.024, 0.024, 0xff9ad8, 7, 5); g.glow = 0; for (const s of [-1, 1]) g.cyl([s * 0.085, 1.44, 0.02], [s * 0.07, 1.36, 0.12], 0.013, 0.013, 0x7a4a2e, 5);
    head(g, { ...o, eye: 0x3f8a3a, smile: 0.28, brow: 0.02, eyeH: 1.12, lip: 0xb0486a, nose: 0.85 }); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { g.bone = HD; const x = s * (0.05 + i * 0.012), y = 1.634 - (i % 2) * 0.01; g.ball(x, y, faceZ(x, y), 0.0032, 0.0032, 0.002, mix(A.skin, 0x9a4a2a, 0.55), 5, 3); }
    cap(g, A.hair, { front: 1.715, side: 1.61, back: 1.55, k: 1.1, lift: 0.0 }); g.bone = HD; for (const s of [-1, 1]) { const p = [[s * 0.09, 1.65, 0.045], [s * 0.135, 1.58, 0.045], [s * 0.15, 1.49, 0.02], [s * 0.145, 1.4, -0.02]]; for (let i = 0; i < 8; i++) { const t = (i / 8) * 3, k = Math.min(2, t | 0), q = t - k; g.ball(lerp(p[k][0], p[k + 1][0], q), lerp(p[k][1], p[k + 1][1], q), lerp(p[k][2], p[k + 1][2], q), 0.031 - i * 0.0014, 0.024, 0.031 - i * 0.0014, i % 2 ? A.hair : dark(A.hair, 0.88), 8, 5); } g.ball(s * 0.144, 1.385, -0.025, 0.018, 0.015, 0.018, green, 7, 5); g.ball(s * 0.142, 1.36, -0.03, 0.021, 0.026, 0.021, A.hair, 7, 5); }
    // sun hat with a thistle flower
    g.push().move(0, 1.742, 0.012).rot(0.05, 0, 0); const straw = 0xe8c77e; g.cyl([0, -0.008, 0], [0, 0.004, 0], 0.238, 0.226, straw, 22); g.cyl([0, 0.004, 0], [0, 0.006, 0], 0.2, 0.2, dark(straw, 0.9), 22); g.loft([{ y: 0, rx: 0.118, rz: 0.13 }, { y: 0.06, rx: 0.111, rz: 0.122 }, { y: 0.088, rx: 0.085, rz: 0.095 }, { y: 0.096, rx: 0.03, rz: 0.03 }], 16, { c: straw }); g.loft([{ y: 0.006, rx: 0.122, rz: 0.134 }, { y: 0.036, rx: 0.118, rz: 0.13 }], 16, { c: pur, open: 1 }); g.push().move(0.1, 0.035, -0.085); g.ball(0, 0, 0, 0.025, 0.025, 0.025, dark(green, 0.8), 8, 6); for (let i = 0; i < 9; i++) { const a = i * 0.7; g.cyl([0, 0.012, 0], [Math.cos(a) * 0.024, 0.056, Math.sin(a) * 0.024], 0.009, 0.004, i % 2 ? 0xe07ad0 : 0xb45ae0, 5); } g.pop(); g.pop();
  },
};

const geos = {};
export function agentGeo(i) { if (!geos[i]) { const g = new Geo(); BUILD[AGENTS[i].id](g, AGENTS[i]); geos[i] = g.build(true); geos[i].boundingSphere = new THREE.Sphere(V(0, 1, 0), 1.7); } return geos[i]; }

// ------------------------------------------------------------------ animator helpers
const t1 = V(), t2 = V(), t3 = V(), t4 = V(), t5 = V(), t6 = V(), _x = V(), _z = V();
function basis(m, p, y, f) { _z.copy(f).addScaledVector(y, -f.dot(y)); if (_z.lengthSq() < 1e-8) _z.set(0, 0, -1).addScaledVector(y, y.z); _z.normalize().negate(); _x.crossVectors(y, _z); return m.makeBasis(_x, y, _z).setPosition(p); }
/** Two-bone IK. Writes the middle joint into mid and the reachable end into end. */
function ik(a, t, l1, l2, pole, mid, end) {
  const d = t1.subVectors(t, a), D = d.length() || 1e-4, L = clamp(D, 0.05, l1 + l2 - 0.0015); d.multiplyScalar(1 / D);
  const c = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), s = Math.sqrt(Math.max(0, 1 - c * c)); const p = t2.copy(pole).addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-8) p.set(0, 0, 1); p.normalize();
  mid.copy(a).addScaledVector(d, l1 * c).addScaledVector(p, l1 * s); end.copy(a).addScaledVector(d, L);
}
const E = new THREE.Euler(0, 0, 0, 'YXZ');
const rotM = (m, yaw, pitch, roll) => m.makeRotationFromEuler(E.set(pitch, yaw, roll));
const HOLD = { rifle: [0.115, -0.1, -0.31], pistol: [0.02, -0.055, -0.5], heavy: [0.135, -0.17, -0.27], melee: [0.2, -0.2, -0.4], item: [0.16, -0.14, -0.4] };
let sharedCharge = null; const orbGeo = {};
function itemGeo(color) { if (!orbGeo[color]) { const g = new Geo(); g.cyl([0, -0.045, 0], [0, 0.045, 0], 0.03, 0.03, 0x2b3036, 10); g.glow = 1; g.ball(0, 0, 0, 0.042, 0.03, 0.042, color, 10, 6); g.glow = 0; orbGeo[color] = g.build(); } return orbGeo[color]; }

/** One visible character. Feed it state every frame through update(). */
export class CharModel {
  constructor(agent, rim) {
    this.agent = agent; this.root = new THREE.Group(); this.root.rotation.order = 'YXZ';
    this.mat = litMaterial({ spec: 0.22 }); if (rim) this.setRim(rim[0], rim[1]);
    this.bones = BIND.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
    this.sk = new THREE.Skeleton(this.bones, BIND.map((p) => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2])));
    this.mesh = new THREE.SkinnedMesh(agentGeo(agent), this.mat); this.mesh.bindMode = 'detached'; this.mesh.skeleton = this.sk; this.mesh.bindMatrix.identity(); this.mesh.bindMatrixInverse.identity(); this.mesh.boundingSphere = new THREE.Sphere(V(0, 0.9, 0), 1.7); this.root.add(this.mesh);
    this.gun = new THREE.Mesh(gunWhole(1).geo, this.mat); this.gun.matrixAutoUpdate = false; this.gun.frustumCulled = false; this.root.add(this.gun); this.item = -1; this.kind = 'pistol'; this.info = null;
    this.ph = Math.random(); this.sp = 0; this.hipYaw = 0; this.feetYaw = 0; this.cr = 0; this.air = 0; this.t = Math.random() * 9; this.kick = 0; this.rel = -1; this.relDur = 2; this.thr = 0; this.slash = 0; this.fl = 0; this.dead = 0; this.deadA = 0; this.blade = 0.5; this.hold = V(...HOLD.pistol); this.turn = 0; this.lean = 0; this.act = 0; this.lf = 0; this.lr = 0; this.dip = 0; this.vy = 0; this.raise = 1;
    this.M = new THREE.Matrix4(); this.gm = new THREE.Matrix4(); this.ghost = null; this.p = { hips: V(), sp: V(), ch: V(), nk: V(), hd: V() };
  }
  setRim(hex, k) { this.mat.uniforms.uRim.value.set(hex).multiplyScalar(k); }
  setAgent(i) { if (i === this.agent) return; this.agent = i; this.mesh.geometry = agentGeo(i); if (this.ghost) this.ghost.geometry = this.mesh.geometry; }
  /** item: weapon index, 50 the charge, 60+ ability slot, 0 nothing. */
  setItem(it) {
    if (it === this.item) return; this.item = it; this.raise = 0; this.gun.visible = it > 0; this.rel = -1;
    if (it > 0 && it < 50) { const w = WEAPONS[it], q = gunWhole(it); this.gun.geometry = q.geo; this.info = q.info; this.kind = w.cls === 'melee' ? 'melee' : w.slot === 2 && w.id !== 'stapler' ? 'pistol' : w.cls === 'heavy' ? 'heavy' : 'rifle'; } else if (it === 50) { this.gun.geometry = sharedCharge || (sharedCharge = chargeGeo()); this.kind = 'item'; this.info = null; } else if (it >= 60) { this.gun.geometry = itemGeo(AGENTS[this.agent].color); this.kind = 'item'; this.info = null; }
  }
  setGhost(on, color) { if (on && !this.ghost) { this.ghost = new THREE.SkinnedMesh(this.mesh.geometry, ghostMaterial(color)); this.ghost.bindMode = 'detached'; this.ghost.skeleton = this.sk; this.ghost.bindMatrix.identity(); this.ghost.bindMatrixInverse.identity(); this.ghost.boundingSphere = this.mesh.boundingSphere; this.ghost.renderOrder = 90; this.root.add(this.ghost); } if (this.ghost) { this.ghost.visible = !!on; if (on) this.ghost.material.uniforms.uC.value.set(color); } }
  fire() { this.kick = 1; } reload(d) { this.rel = 0; this.relDur = d; } throwIt() { this.thr = 1; } swing() { this.slash = 1; } flinch() { this.fl = 1; }
  die(angle) { this.dead = 1e-4; this.deadA = angle; this.deadS = Math.random() < 0.5 ? -1 : 1; this.rel = -1; } live() { this.dead = 0; this.air = 0; this.cr = 0; }
  /** World position of the gun's muzzle. */
  muzzle(out) { const m = (this.info && this.info.muz) || [0, 0, -0.2]; return out.set(m[0], m[1], m[2]).applyMatrix4(this.gun.matrix).applyMatrix4(this.root.matrixWorld); }

  /**
   * st: {f, r (local velocity m/s), vy, gnd, cr, pitch, act, yaw}
   */
  update(dt, st) {
    dt = Math.min(dt, 0.1); this.t += dt; const P = this.p, B = this.bones, k = (r) => 1 - Math.exp(-dt * r);
    this.lf += (st.f - this.lf) * k(14); this.lr += (st.r - this.lr) * k(14); this.cr += (st.cr - this.cr) * k(18); this.air += ((st.gnd ? 0 : 1) - this.air) * k(st.gnd ? 20 : 12); this.vy = st.vy || 0;
    this.kick *= Math.exp(-dt * 13); this.thr = Math.max(0, this.thr - dt * 2.6); this.slash = Math.max(0, this.slash - dt * 2.7); this.fl *= Math.exp(-dt * 9); this.act += ((st.act ? 1 : 0) - this.act) * k(9); this.raise += (1 - this.raise) * k(9);
    if (this.rel >= 0) { this.rel += dt / this.relDur; if (this.rel >= 1 || !st.rel) this.rel = -1; } else if (st.rel) this.rel = 0;
    if (this.dead) this.dead += dt; const D = this.dead ? smooth(this.dead / 0.35) : 0;
    const sp = Math.hypot(this.lf, this.lr), mv = clamp(sp / 1.2, 0, 1) * (1 - D), c = this.cr, run = clamp(sp / 5.6, 0, 1), pitch = lerp(st.pitch, 0, D), br = Math.sin(this.t * 1.7);
    // ---- gait
    const stride = lerp(0.62, 1.42, run) * (1 - c * 0.3); this.ph = (this.ph + (sp * dt) / (stride * 1.38)) % 1;
    let ma = Math.atan2(-this.lr, this.lf); if (Math.abs(ma) > Math.PI * 0.56) ma = wrap(ma + Math.PI); const wantHip = mv * clamp(ma, -1.1, 1.1) * 0.62; this.hipYaw += (wantHip - this.hipYaw) * k(10);
    // feet stay planted while turning on the spot
    if (st.yaw !== undefined) { if (this.fy === undefined) this.fy = st.yaw; let d = wrap(st.yaw - this.fy); if (sp > 0.6 || this.air > 0.4) this.fy = st.yaw; else { if (Math.abs(d) > 0.85) this.turning = 1; if (this.turning) { const s = Math.sign(d) * Math.min(Math.abs(d), dt * 7); this.fy = wrap(this.fy + s); this.turn = Math.min(1, this.turn + dt * 8); if (Math.abs(d) < 0.06) this.turning = 0; } } d = clamp(wrap(st.yaw - this.fy), -1.2, 1.2); this.feetYaw = -d; } if (!this.turning) this.turn = Math.max(0, this.turn - dt * 5);
    const stand = 1 - mv, fyaw = this.hipYaw * mv + this.feetYaw * stand;
    const kindB = this.kind === 'pistol' ? 0.16 : this.kind === 'melee' || this.kind === 'item' ? 0.3 : 0.56; this.blade += (kindB - this.blade) * k(8);
    const bob = mv * run * (1 - c) * Math.cos(this.ph * Math.PI * 4) * 0.022, runLean = clamp(this.lf / 5.6, -0.6, 1) * 0.15 * mv, roll = -clamp(this.lr / 5.6, -1, 1) * 0.07 * mv;
    this.lean = lerp(0.07, 0.5, c) + runLean + this.act * 0.22 + this.fl * 0.05;
    // ---- torso, solved so the head sits exactly where the server's head hitbox is
    const Rh = B[H].matrixWorld, Rs = B[S].matrixWorld, Rc = B[C].matrixWorld, Rn = B[N].matrixWorld, Rd = B[HD].matrixWorld, bl = this.blade * (1 - D), sway = mv * Math.sin(this.ph * Math.PI * 2) * 0.07 * run;
    rotM(Rh, fyaw * 0.85 + sway, -this.lean * 0.45, roll * 0.5); rotM(Rs, lerp(fyaw, -bl, 0.5), -this.lean * 0.85 + pitch * 0.16, roll); rotM(Rc, -bl - sway * 0.6, -this.lean + pitch * 0.36 + br * 0.008 - this.kick * -0.02, roll); rotM(Rn, -bl * 0.35, -this.lean * 0.45 + pitch * 0.5, roll * 0.5); rotM(Rd, 0, clamp(pitch * 0.86, -1, 1.1) - this.act * 0.35 + this.fl * 0.12, D * 0.35 * (this.deadS || 1));
    const set = (v, x, y, z, m) => v.set(x, y, z).applyMatrix4(m); P.hips.set(0, 0, 0); P.sp.copy(set(t1, 0, 0.11, 0, Rh)); P.ch.copy(P.sp).add(set(t1, 0, 0.16, 0, Rs)); P.nk.copy(P.ch).add(set(t1, 0, 0.25, 0, Rc)); P.hd.copy(P.nk).add(set(t1, 0, 0.08, 0, Rn)); t2.copy(P.hd).add(set(t1, 0, 0.115, -0.005, Rd));
    t3.set(0, lerp(1.66, 1.14, c) + bob - this.act * 0.05, -0.05).sub(t2); for (const q of [P.hips, P.sp, P.ch, P.nk, P.hd]) q.add(t3);
    Rh.setPosition(P.hips); Rs.setPosition(P.sp); Rc.setPosition(P.ch); Rn.setPosition(P.nk); Rd.setPosition(P.hd);
    // ---- legs
    const cy = Math.cos(fyaw), sy = Math.sin(fyaw), dirX = sp > 0.05 ? this.lr / sp : 0, dirZ = sp > 0.05 ? -this.lf / sp : -1;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, T = i ? TR : TL, K = i ? KR : KL, O = i ? OR : OL; let ph = (this.ph + (i ? 0.5 : 0)) % 1, al, lift = 0, tip = 0; const half = (stride / 2) * 0.62;
      if (ph < 0.42) { al = lerp(half, -half, ph / 0.42); tip = ph < 0.08 ? 0.25 * (1 - ph / 0.08) : ph > 0.3 ? -((ph - 0.3) / 0.12) * 0.55 : 0; } else { const u = (ph - 0.42) / 0.58; al = lerp(-half, half, smooth(u)); lift = Math.sin(Math.min(1, u * 1.08) * Math.PI) * lerp(0.07, 0.27, run) * (1 - c * 0.55); tip = lerp(-0.95, 0.25, smooth(u)) * lerp(0.4, 1, run); }
      const sx = s * lerp(0.115, 0.15, c), sz = (i ? 0.13 : -0.1) * (1 + c * 0.75) - 0.01, ix = sx * cy + sz * sy, iz = -sx * sy + sz * cy;
      let fx = lerp(ix, s * 0.085 * cy + dirX * al, mv), fz = lerp(iz, -s * 0.085 * sy + dirZ * al, mv), fyy = 0.07 + lift * mv + (this.turn * Math.max(0, Math.sin(this.t * 16 + i * 3.14))) * 0.07;
      if (this.air > 0.01) { const a = this.air, up = this.vy > 0 ? 0.2 : 0.1; fx = lerp(fx, s * 0.12, a); fz = lerp(fz, i ? 0.16 : -0.14, a); fyy = lerp(fyy, 0.07 + up + (i ? 0.1 : 0), a); tip = lerp(tip * mv, -0.5, a); } else tip *= mv; if (D) { fx = lerp(fx, s * (0.17 + (i ? 0.05 : 0)), D); fz = lerp(fz, i ? -0.1 : 0.05, D); fyy = lerp(fyy, 0.07 + (i ? 0.16 : 0.03), D); tip = lerp(tip, -0.8, D); }
      const hp = t4.set(s * 0.095, -0.02, 0).applyMatrix4(Rh); const fw = t5.set(-sy + s * cy * (0.12 + c * 0.25), 0, -cy - s * sy * 0.12).normalize(), foot = t6.set(fx, fyy, fz); const mid = this._a || (this._a = V()), end = this._b || (this._b = V()); ik(hp, foot, TH, SH, fw, mid, end);
      const y1 = _y1.subVectors(hp, mid).normalize(); basis(B[T].matrixWorld, hp, y1, fw); const y2 = _y2.subVectors(mid, end).normalize(); basis(B[K].matrixWorld, mid, y2, fw); const ft = _y3.set(-fw.x * Math.sin(-tip), Math.cos(tip), -fw.z * Math.sin(-tip)).normalize(); basis(B[O].matrixWorld, end, ft, _f.set(fw.x * Math.cos(tip), Math.sin(tip), fw.z * Math.cos(tip)));
    }
    // ---- gun and arms
    const h = HOLD[this.kind]; this.hold.x += (h[0] - this.hold.x) * k(12); this.hold.y += (h[1] - this.hold.y) * k(12); this.hold.z += (h[2] - this.hold.z) * k(12);
    const G = this.gm, low = (1 - this.raise) * 0.7 + this.act * 0.5; let gy = 0, gp = pitch * (1 - this.act) - low + this.kick * 0.05, gr = 0, ox = this.hold.x, oy = this.hold.y + br * 0.003, oz = this.hold.z + this.kick * 0.045; const rl = this.rel >= 0 ? Math.sin(Math.min(1, this.rel * 1.15) * Math.PI) : 0; gp -= rl * 0.22; gr += rl * 0.5; oy -= rl * 0.03;
    if (this.kind === 'melee') { const q = this.slash; gy = 0.5 - Math.sin(q * Math.PI) * 1.7; ox += 0.06 - Math.sin(q * Math.PI) * 0.34; oz -= Math.sin(q * Math.PI) * 0.16; gp += 0.5 - Math.sin(q * Math.PI) * 0.45; } if (this.kind === 'item') { gp += 0.2; } if (this.thr > 0) { const q = 1 - this.thr, a = q < 0.4 ? smooth(q / 0.4) : 1 - smooth((q - 0.4) / 0.6); oy += a * 0.16; oz += q < 0.32 ? a * 0.2 : -a * 0.22; }
    const an = t4.set(P.nk.x, P.nk.y - 0.04, P.nk.z); rotM(this.M, 0, gp, 0); t5.set(ox, oy, oz).applyMatrix4(this.M).add(an); rotM(G, gy, gp, gr).setPosition(t5); if (this.act > 0.02) { G.elements[12] = lerp(G.elements[12], 0.05, this.act); G.elements[13] = lerp(G.elements[13], 0.34, this.act); G.elements[14] = lerp(G.elements[14], -0.42, this.act); }
    if (this.item === 50) G.scale(_s.set(0.8, 0.8, 0.8)); this.gun.matrix.copy(G); if (this.item === 50) { G.scale(_s.set(1.25, 1.25, 1.25)); }
    const two = this.kind === 'rifle' || this.kind === 'heavy', fo = this.info && this.info.fore;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, U = i ? AR : AL, F = i ? FR : FL, W = i ? WR : WL, sh = _sh.set(s * 0.185, 0.2, 0).applyMatrix4(Rc), tg = _tg, pole = _po, hy = _hy, hf = _hf; // hy: from knuckles to wrist
      if (i) { tg.set(0.0, -0.045, 0.045).applyMatrix4(G); pole.set(0.75, -1, 0.35); hy.set(0, -0.12, 1).transformDirection(G); hf.set(0, 1, 0.1).transformDirection(G); } else if (this.item === 50) { tg.set(-0.12, 0.05, 0.02).applyMatrix4(G); pole.set(-0.8, -1, 0.3); hy.set(-0.3, 0, 1).transformDirection(G); hf.set(0, 1, 0).transformDirection(G); } else if (two && fo) {
        tg.set(fo[0] - 0.02, fo[1] - 0.03, fo[2] + 0.05); const mag = -0.12; if (this.rel >= 0) { const r = this.rel, a = r < 0.18 ? smooth(r / 0.18) : r > 0.78 ? 1 - smooth((r - 0.78) / 0.22) : 1; tg.lerp(t1.set(0, -0.14, mag), a); if (r > 0.25 && r < 0.62) tg.lerp(t1.set(-0.12, -0.42, 0.14), Math.sin(((r - 0.25) / 0.37) * Math.PI)); } tg.applyMatrix4(G); t2.subVectors(tg, sh); const over = t2.length() - (UP + FO - 0.015); if (over > 0) { t1.set(0, 0, 1).transformDirection(G); tg.addScaledVector(t1, over * 1.25); } pole.set(-0.55, -1, 0.1); hy.set(-0.35, -0.35, 1).transformDirection(G); hf.set(-1, 0.35, 0).transformDirection(G);
      } else if (this.kind === 'pistol') { tg.set(-0.022, -0.055, 0.03); if (this.rel >= 0) { const r = this.rel, a = Math.sin(clamp((r - 0.08) / 0.8, 0, 1) * Math.PI); tg.lerp(t1.set(-0.12, -0.3, 0.12), a); } tg.applyMatrix4(G); pole.set(-0.8, -1, 0.35); hy.set(-0.35, -0.1, 1).transformDirection(G); hf.set(-0.6, 1, 0).transformDirection(G); } else { rotM(this.M, 0, pitch * 0.6, 0); const q = this.thr; tg.set(-0.13, -0.17, -0.34 - Math.sin(q * 3.14) * 0.08).applyMatrix4(this.M).add(an); pole.set(-0.9, -1, 0.3); hy.set(0.2, -0.7, 0.6).normalize(); hf.set(0, 0.6, -0.8); }
      if (this.act > 0.02) { t1.set(s * 0.09, 0.3 + Math.sin(this.t * 9 + i * 2) * 0.02, -0.46); tg.lerp(t1, this.act); pole.set(s, -0.4, 0.4); } if (D) { t1.set(s * 0.62, P.ch.y + 0.12 + (i ? 0.16 : -0.05), 0.1 * s); tg.lerp(t1, D); pole.lerp(t1.set(0, -0.3, 1), D); hy.lerp(t1.set(-s, 0, 0), D).normalize(); hf.lerp(t1.set(0, 0.2, -1), D); }
      hy.normalize(); const wr = _wr.copy(tg).addScaledVector(hy, 0.055); ik(sh, wr, UP, FO, pole.normalize(), _mid, _end); basis(B[U].matrixWorld, sh, _y1.subVectors(sh, _mid).normalize(), _f.copy(pole).negate()); basis(B[F].matrixWorld, _mid, _y2.subVectors(_mid, _end).normalize(), _f.copy(pole).negate()); basis(B[W].matrixWorld, _end, hy, hf);
    }
    // ---- falling over
    if (this.dead) {
      const t = this.dead, q = clamp(t / 0.62, 0, 1), ang = (q < 1 ? q * q * 1.5 : 1.5 - Math.max(0, Math.sin((t - 0.62) * 14)) * 0.05 * Math.exp(-(t - 0.62) * 7)), a = this.deadA, ax = _f.set(Math.cos(a), 0, -Math.sin(a)); this.M.makeRotationAxis(ax, ang); const dn = lerp(0, 0.1, q); this.M.setPosition(-Math.sin(a) * -0.0, dn - q * 0.0, 0);
      for (const b of B) { b.matrixWorld.premultiply(this.M); b.matrixWorld.elements[13] = Math.max(0.05, b.matrixWorld.elements[13]); } this.gun.matrix.premultiply(this.M);
    }
    this.gun.matrixWorldNeedsUpdate = true;
  }
  dispose() { this.root.removeFromParent(); this.mat.dispose(); if (this.ghost) this.ghost.material.dispose(); this.sk.dispose(); }
}
const _y1 = V(), _y2 = V(), _y3 = V(), _f = V(), _s = V(), _sh = V(), _tg = V(), _po = V(), _hy = V(), _hf = V(), _wr = V(), _mid = V(), _end = V();
export { itemGeo };
