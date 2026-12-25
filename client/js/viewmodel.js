// First-person arms and gun: sway, bob, recoil, reload, inspect, throw.

import * as THREE from 'three';
import { Geo, dark, mix } from './geo.js';
import { litMaterial } from './shaders.js';
import { gunParts, chargeGeo } from './guns.js';
import { itemGeo } from './chars.js';
import { AGENTS } from '/shared/agents.js';
import { WEAPONS } from '/shared/weapons.js';
import { clamp, lerp, smooth } from '/shared/math.js';

const INK = 0x1b1d23;
// fore: bare forearm or sleeve colour, roll: how far the sleeve is pushed up (0 = to the wrist)
const ARM = {
  skip: { sleeve: 0x23405e, skin: 0x8a5a3c, cuff: 0xffb21a, glove: INK, fing: 0x8a5a3c, roll: 0.45 }, saffron: { sleeve: 0xff5a36, skin: 0xc98a5e, cuff: 0xf4e6c8, glove: 0x3a2b2c, fing: 0x3a2b2c, roll: 0.95 },
  moth: { sleeve: 0x3a3350, skin: 0xe3c1a8, cuff: 0x8f7ad0, glove: 0xb79cff, fing: 0xb79cff, roll: 0 }, rerun: { sleeve: 0xe8e2d0, skin: 0x2b2f3a, cuff: 0x35d6c3, glove: 0x34394a, fing: 0x34394a, roll: 0 },
  coda: { sleeve: 0x2f3a55, skin: 0x5d3b2a, cuff: 0x3f8cff, glove: INK, fing: 0x5d3b2a, roll: 0.25 }, flint: { sleeve: 0x8a3f2a, skin: 0xd6a184, cuff: 0x6e3222, glove: 0xa9824f, fing: 0xa9824f, roll: 0.6, fat: 1.18 },
  mason: { sleeve: 0x2f4f46, skin: 0xb27a55, cuff: 0x1f3a33, glove: 0xffd23f, fing: 0xe9dcc2, roll: 1, fat: 1.14 }, thistle: { sleeve: 0xf0e7d2, skin: 0xefc9b0, cuff: 0x6fcf4f, glove: 0xc9955a, fing: 0xc9955a, roll: 0.5, fat: 0.94 },
};
const finger = (g, pts, r, c) => { for (let i = 0; i < pts.length; i++) { const k = r * (1 - i * 0.06); g.ball(pts[i][0], pts[i][1], pts[i][2], k, k, k, c, 7, 5); if (i) g.cyl(pts[i - 1], pts[i], r * (1 - (i - 1) * 0.06), k, c, 7, { open: 1 }); } };
function forearm(g, a, from, to) { // from wrist to elbow
  const F = a.fat || 1, d = to.map((v, i) => v - from[i]), at = (t) => from.map((v, i) => v + d[i] * t); const R = (t) => (0.029 + 0.021 * smooth(t * 1.3)) * F;
  g.cyl(at(-0.03), at(0.12), R(0) * 1.1, R(0.12) * 1.16, a.glove, 12); g.cyl(at(0.105), at(0.135), R(0.12) * 1.24, R(0.13) * 1.24, dark(a.glove, 0.75), 12);
  const s = 0.13 + a.roll * 0.55; if (a.roll > 0) g.cyl(at(0.1), at(s + 0.05), R(0.1), R(s), a.skin, 12); g.cyl(at(s), at(s + 0.07), R(s) * 1.26, R(s) * 1.3, a.cuff, 12); g.cyl(at(s + 0.05), at(1.02), R(s) * 1.2, R(1) * 1.3, a.sleeve, 12);
}
const armCache = {};
function armGeos(agent) {
  const id = AGENTS[agent].id; if (armCache[id]) return armCache[id]; const a = ARM[id], F = a.fat || 1, r = 0.0098 * F;
  const R = new Geo(); // right hand closed around a pistol grip at the origin
  R.box(0.027, -0.05, 0.018, 0.022, 0.092, 0.07, a.glove, 0.01); R.box(0.012, -0.022, 0.05, 0.04, 0.056, 0.028, a.glove, 0.012);
  [[-0.034, 0], [-0.0565, 0.001], [-0.078, 0.004]].forEach(([y, z]) => finger(R, [[0.031, y + 0.004, -0.004 + z], [0.022, y, -0.036 + z], [-0.006, y - 0.002, -0.041 + z], [-0.0245, y - 0.002, -0.018 + z]], r, a.fing)); finger(R, [[0.031, -0.01, -0.006], [0.0265, -0.009, -0.04], [0.012, -0.012, -0.06]], r * 0.95, a.fing); finger(R, [[0.004, 0.002, 0.05], [-0.0225, 0.004, 0.02], [-0.0245, 0.002, -0.018]], r * 1.12, a.fing);
  forearm(R, a, [0.022, -0.06, 0.07], [0.12, -0.21, 0.4]);
  const K = new Geo(); K.push().rot(-Math.PI / 2, 0, 0); // fist around a handle that points forward
  K.box(0.026, -0.05, 0.012, 0.022, 0.09, 0.066, a.glove, 0.01); K.box(0.012, -0.088, 0.03, 0.04, 0.03, 0.05, a.glove, 0.012);
  [-0.02, -0.0405, -0.061, -0.081].forEach((y, i) => finger(K, [[0.03, y, -0.004], [0.024, y, -0.026], [-0.002, y, -0.0295], [-0.0215, y - 0.001, -0.012], [-0.0205, y, 0.004 - (i === 3 ? 0.004 : 0)]], r * (i === 3 ? 0.88 : 1), a.fing)); finger(K, [[0.02, -0.05, 0.036], [0.004, -0.026, 0.03], [-0.004, 0.006, 0.0235]], r * 1.12, a.fing); K.pop();
  forearm(K, a, [0.024, 0.0, 0.112], [0.115, -0.15, 0.43]);
  const L = new Geo(); // left hand cupped under a handguard at the origin
  L.box(-0.006, -0.03, 0.012, 0.062, 0.022, 0.084, a.glove, 0.01); L.box(-0.026, -0.022, 0.05, 0.036, 0.034, 0.04, a.glove, 0.012);
  for (let i = 0; i < 4; i++) { const z = -0.024 + i * 0.0205; finger(L, [[0.016, -0.031, z], [0.034, -0.017, z - 0.004], [0.0355, 0.006, z - 0.006], [0.027, 0.018, z - 0.006]], r, a.fing); } finger(L, [[-0.03, -0.026, 0.026], [-0.0365, -0.004, 0.006], [-0.035, 0.014, -0.016]], r * 1.12, a.fing);
  forearm(L, a, [-0.034, -0.032, 0.07], [-0.2, -0.17, 0.36]);
  return (armCache[id] = { R: R.build(), L: L.build(), K: K.build() });
}

export const HIP = { rifle: [0.135, -0.15, -0.40], smg: [0.13, -0.142, -0.40], shotgun: [0.135, -0.148, -0.40], sniper: [0.135, -0.155, -0.38], heavy: [0.145, -0.165, -0.38], sidearm: [0.115, -0.13, -0.46], melee: [0.16, -0.14, -0.42], item: [0.14, -0.14, -0.44] };
const spring = (s, to, dt, k, c) => { s.v += ((to - s.x) * k - s.v * c) * dt; s.x += s.v * dt; return s.x; };
const S0 = () => ({ x: 0, v: 0 });
const FLASH = `varying vec2 vU; uniform float uS; uniform vec3 uC; void main(){ vec2 p = vU; float r = length(p), a = atan(p.y, p.x) + uS; float st = pow(abs(cos(a * 2.5)), 6.0) * 0.75 + pow(abs(cos(a * 1.5 + 1.3)), 10.0) * 0.6; float f = smoothstep(0.42 + st * 0.5, 0.0, r); float core = smoothstep(0.3, 0.0, r); gl_FragColor = vec4(uC * f * 1.3 + vec3(1.0,0.95,0.8) * core * 1.4, 1.0); }`;

export class ViewModel {
  constructor(engine) {
    this.e = engine; this.root = new THREE.Group(); engine.vmScene.add(this.root); this.g = new THREE.Group(); this.root.add(this.g); this.mat = litMaterial({ spec: 0.4 }); const M = () => { const m = new THREE.Mesh(new THREE.BufferGeometry(), this.mat); m.frustumCulled = false; return m; };
    this.body = M(); this.mag = M(); this.slide = M(); this.rh = M(); this.lh = M(); this.lhG = new THREE.Group(); this.lhG.add(this.lh); this.g.add(this.body, this.mag, this.slide, this.rh, this.lhG); this.off = new THREE.Vector3();
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { uS: { value: 0 }, uC: { value: new THREE.Color(1, 0.72, 0.3) } }, vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }', fragmentShader: FLASH, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); this.flash.visible = false; this.flash.frustumCulled = false; this.g.add(this.flash); this.flT = 0;
    this.kz = S0(); this.kp = S0(); this.kr = S0(); this.sx = S0(); this.sy = S0(); this.dip = S0(); this.ph = 0; this.bobA = 0; this.ads = 0; this.item = -1; this.agent = -1; this.cls = 'rifle'; this.info = null; this.insp = 0; this.sw = 0; this.swH = 0; this.thr = 0; this.shot = 0; this.down = 0; this.w = null; this.hidden = false; this.bobK = 1; this.mz = new THREE.Vector3(0, 0, -0.5); this.anim = 0;
  }
  setAgent(i) { if (i === this.agent) return; this.agent = i; const a = (this.arms = armGeos(i)); this.rh.geometry = a.R; this.lh.geometry = a.L; this.item = -1; }
  /** item codes match the network ones: weapon index, 50 charge, 60+ ability. */
  setItem(it) {
    if (it === this.item) return; this.item = it; this.insp = 0; this.sw = 0; this.shot = 0; this.down = 1; this.w = it > 0 && it < 50 ? WEAPONS[it] : null; const E = Geo.empty || (Geo.empty = new THREE.BufferGeometry());
    if (this.w) { const p = gunParts(it); this.body.geometry = p.body; this.mag.geometry = p.mag || E; this.mag.visible = !!p.mag; this.slide.geometry = p.slide || E; this.slide.visible = !!p.slide; this.info = p.info; this.cls = this.w.cls; } else { this.body.geometry = it === 50 ? this.ch || (this.ch = chargeGeo()) : itemGeo(AGENTS[Math.max(0, this.agent)].color); this.mag.visible = this.slide.visible = false; this.info = { muz: [0, 0, -0.1], fore: [-0.12, 0.02, 0.0] }; this.cls = 'item'; }
    const kn = this.cls === 'melee'; if (this.arms) this.rh.geometry = kn ? this.arms.K : this.arms.R; this.body.scale.setScalar(it === 50 ? 0.62 : 1); this.body.position.set(0, it === 50 ? -0.06 : 0, it === 50 ? -0.02 : kn ? 0.05 : 0);
  }
  fire(w) { this.insp = 0; if (w.cls === 'melee') return; const k = clamp(w.rv, 0.35, 3.2); this.kz.v += 0.55 + k * 0.28; this.kp.v += 0.55 + k * 0.7; this.kr.v += (Math.random() - 0.5) * (1.2 + k); this.shot = 1; if (!w.silent) { this.flT = 0.045; this.flash.material.uniforms.uS.value = Math.random() * 6.28; this.flS = w.cls === 'shotgun' || w.cls === 'sniper' ? 0.2 : w.cls === 'sidearm' ? 0.1 : 0.14; } else { this.flT = 0.02; this.flS = 0.05; } }
  swing(heavy) { this.sw = 1; this.swH = heavy; this.swS = -(this.swS || 1); this.insp = 0; } throwIt() { this.thr = 1; } inspect() { if (!this.insp) this.insp = 1e-3; } land(v) { this.dip.v -= clamp(v * 0.05, 0, 0.6); }

  /** o: {ps, cam, light, dx, dy (mouse), speed, zoomFov} */
  update(dt, o) {
    const ps = o.ps, w = this.w, G = this.g, cam = this.e.vmCam, k = (r) => 1 - Math.exp(-dt * r); dt = Math.min(dt, 0.05); this.anim += dt;
    this.root.quaternion.copy(o.quat); cam.quaternion.copy(o.quat); const u = this.mat.uniforms, L = o.light; u.uUp.value.copy(L.up); u.uMid.value.copy(L.mid); u.uDn.value.copy(L.dn); u.uSun.value.copy(L.sun).multiplyScalar(0.85); const fl = this.flT > 0 ? 0.35 : 0; u.uAdd.value.setRGB(fl * 0.5, fl * 0.36, fl * 0.16);
    const zoom = ps.zoom && w && w.ads ? 1 : 0; this.ads += (zoom - this.ads) * k(w && w.scope ? 20 : 17); const A = smooth(this.ads), eqF = w ? clamp(ps.eqT / w.equip, 0, 1) : clamp(ps.eqT / 0.3, 0, 1); this.down += (0 - this.down) * k(9); const lowT = Math.max(smooth(eqF) * 0.9, this.down * 0.5, this.act || 0); this.act = (this.act || 0) + ((ps.act ? 1.4 : 0) - (this.act || 0)) * k(12);
    // sway and bob
    const lim = 0.03 * (1 - A * 0.75); spring(this.sx, clamp(-o.dx * 0.0009, -lim, lim), dt, 190, 21); spring(this.sy, clamp(o.dy * 0.0009, -lim, lim), dt, 190, 21); spring(this.dip, 0, dt, 150, 17); this.bobA += ((ps.gnd ? clamp(o.speed / 5.8, 0, 1) : 0) - this.bobA) * k(9); this.ph += dt * (4.4 + o.speed * 0.92); const bb = this.bobA * (1 - A * 0.86) * this.bobK, bx = Math.sin(this.ph) * 0.0085 * bb, by = -Math.abs(Math.cos(this.ph)) * 0.0085 * bb, br = Math.sin(this.anim * 1.5) * 0.0012 * (1 - A);
    const st = 1 - A * 0.5; spring(this.kz, 0, dt, 260, 24); spring(this.kp, 0, dt, 240, 23); spring(this.kr, 0, dt, 200, 20); this.shot = Math.max(0, this.shot - dt * 14);
    const h = HIP[this.cls], sy = (this.info && this.info.sy) || 0; let x = lerp(h[0], 0, A), y = lerp(h[1], -sy - 0.003, A), z = lerp(h[2], -0.235, A), rx = 0.012 * (1 - A), ry = (this.cls === 'sidearm' ? 0.05 : 0.035) * (1 - A), rz = 0;
    if (w && w.scope) { z = lerp(h[2], -0.16, A); }
    x += bx + this.sx.x * 0.9; y += by + br + this.sy.x * 0.7 + this.dip.x * 0.5 - lowT * 0.24; z += this.kz.x * 0.06 * st; rx += this.kp.x * 0.075 * st - lowT * 0.85 + this.dip.x * 0.4; ry += this.sx.x * 0.9; rz += this.kr.x * 0.03 - this.sx.x * 1.4 - clamp(o.strafe || 0, -1, 1) * 0.02 * (1 - A); if (!ps.gnd) { y += clamp(-ps.vy * 0.0016, -0.012, 0.012); rx += clamp(-ps.vy * 0.004, -0.03, 0.03); }
    // left hand: where it rests, then whatever the reload asks for
    const fo = this.info.fore, two = this.info.two, one = this.info.one || (this.cls === 'item' && this.item !== 50); let lx = fo[0], ly = fo[1], lz = fo[2], lr = 0, lp = 0, mx = 0, my = 0, mz = 0, mr = 0, sl = 0, showL = !one, showM = true; if (two) { lx = -0.012; ly = -0.062; lz = -0.014; lr = -0.5; }
    if (w && ps.relT > 0 && w.reload) {
      const r = 1 - ps.relT / w.reload, a = smooth(r / 0.14) * (1 - smooth((r - 0.86) / 0.14)), shells = w.id === 'sledge', rev = w.id === 'mallet', db = w.id === 'doorstop'; x -= a * 0.03; y += a * 0.035; rx += a * 0.26; rz += a * (rev || db ? -0.35 : 0.42); ry += a * 0.2; const seg = (p, q) => clamp((r - p) / (q - p), 0, 1);
      if (shells) { const n = 4, q = clamp((r - 0.12) / 0.72, 0, 0.9999) * n, f = q - Math.floor(q), up = Math.sin(f * Math.PI); lx = lerp(lx, 0.0, a); ly = lerp(ly, -0.16 + up * 0.13, a); lz = lerp(lz, -0.05 - up * 0.04, a); rx += up * a * 0.03; if (r > 0.86) sl = Math.sin(seg(0.86, 0.98) * Math.PI) * 0.07; } else if (rev || db) { const op = smooth(seg(0.1, 0.24)) * (1 - smooth(seg(0.72, 0.84))); if (rev) { mx = -0.05 * op; my = -0.012 * op; } else mr = 0; if (db) rx += op * 0.4; const go = smooth(seg(0.2, 0.36)) * (1 - smooth(seg(0.84, 0.97))); lx = lerp(lx, rev ? -0.05 : 0.0, go); ly = lerp(ly, rev ? -0.02 : 0.0, go) - Math.sin(seg(0.36, 0.62) * Math.PI) * 0.24; lz = lerp(lz, rev ? 0.02 : 0.05, go); } else {
        const g1 = smooth(seg(0.08, 0.2)), out = smooth(seg(0.2, 0.36)), inn = smooth(seg(0.44, 0.6)), bolt = smooth(seg(0.64, 0.74)) * (1 - smooth(seg(0.86, 0.98))), magX = 0, magY = -0.08, magZ = two ? 0.02 : -0.105, drop = out * (1 - inn); mx = -drop * 0.06; my = -drop * 0.32; mz = drop * 0.1; mr = drop * 0.4; if (r > 0.36 && r < 0.44) showM = false; const at = g1 * (1 - smooth(seg(0.6, 0.68))); lx = lerp(lx, magX + mx - 0.004, at); ly = lerp(ly, magY + my, at); lz = lerp(lz, magZ + mz, at); lx = lerp(lx, 0.03, bolt); ly = lerp(ly, 0.055, bolt); lz = lerp(lz, two ? 0.0 : -0.05 + Math.sin(seg(0.72, 0.84) * Math.PI) * 0.05, bolt); lr = lerp(lr, 0.2, at); sl = Math.sin(seg(0.72, 0.86) * Math.PI) * (two ? 0.032 : 0.045); if (r > 0.58 && r < 0.64) y += 0.006; }
    } else if (w && w.bolt && ps.fireT > 0.02) { const b = 1 - ps.fireT * w.rps, q = clamp((b - 0.18) / 0.62, 0, 1), m = Math.sin(q * Math.PI); sl = m * 0.075; if (w.id === 'sledge') { lz += m * 0.075; rx += m * 0.03; } else { rx -= m * 0.05; rz -= m * 0.12; y -= m * 0.012; } } else if (w && this.shot > 0 && this.slide.visible && !w.bolt && w.id !== 'mallet' && w.id !== 'doorstop') sl = this.shot * (w.slot === 2 ? 0.026 : 0.03);
    // inspect
    if (this.insp > 0) { this.insp += dt / 2.6; if (this.insp >= 1 || ps.zoom || ps.relT > 0 || ps.act) this.insp = 0; else { const q = this.insp, a = smooth(q / 0.16) * (1 - smooth((q - 0.86) / 0.14)), f = smooth((q - 0.42) / 0.16); if (w && w.cls === 'melee') { rx += a * Math.sin(q * 14) * 1.2; ry += a * 0.5; y += a * 0.05; x -= a * 0.04; } else { x -= a * 0.06; y += a * 0.045; z += a * 0.03; ry += a * lerp(0.95, -0.75, f); rz += a * lerp(0.45, -0.6, f); rx += a * 0.18; } } }
    if (this.cls === 'melee') { ry += 0.5; rz -= 0.5; rx += 0.32; if (this.sw > 0) { this.sw = Math.max(0, this.sw - dt / (this.swH ? 0.5 : 0.34)); const q = 1 - this.sw, s = this.swS, m = Math.sin(q * Math.PI); if (this.swH) { z -= m * 0.2; y += m * 0.05; x -= m * 0.09; ry -= m * 0.5; rz += m * 0.5; } else { const c = smooth(q * 1.25); x += lerp(0.1, -0.34, c) * m * 1.05 * (s > 0 ? 1 : 0.9); y += m * (s > 0 ? 0.07 : 0.02); z -= m * 0.13; ry += m * 1.0; rz += (s > 0 ? -0.7 : 0.9) * m; } } }
    if (this.thr > 0) { this.thr = Math.max(0, this.thr - dt * 3.1); const q = 1 - this.thr, m = q < 0.35 ? -smooth(q / 0.35) * 0.4 : Math.sin(((q - 0.35) / 0.65) * Math.PI); z -= m * 0.17; y += m * 0.07; rx -= m * 0.55; }
    if (this.cls === 'item' && this.item !== 50) { y += Math.sin(this.anim * 2.3) * 0.003; ry += 0.2; rx += 0.14; } if (this.item === 50) { x = lerp(0, x, 0.15); y -= 0.02; }
    G.position.set(x, y, z); G.rotation.set(rx, ry, rz, 'YXZ'); this.lhG.visible = showL; this.lhG.position.set(lx, ly, lz); this.lhG.rotation.set(lp, 0, lr); this.mag.position.set(mx, my, mz); this.mag.rotation.set(mr, 0, 0); this.mag.visible = this.mag.geometry.index !== null && showM; this.slide.position.set(0, 0, sl);
    if (this.flT > 0) { this.flT -= dt; const m = this.info.muz; this.flash.visible = this.flT > 0; this.flash.position.set(m[0], m[1], m[2] - 0.02); this.flash.scale.setScalar(this.flS * (1 - A * 0.35)); this.flash.quaternion.copy(G.quaternion).invert(); } else this.flash.visible = false;
    const m = this.info.muz; this.mz.set(m[0], m[1], m[2]).applyEuler(G.rotation).add(G.position);
    this.root.visible = !this.hidden && !(w && w.scope && this.ads > 0.82) && this.item !== 0;
  }
}
export { mix };
