// Turns a baked map into things on screen: world chunks, sky, far scenery, plants, signs, lights.

import * as THREE from 'three';
import { worldMaterial, skyMaterial, G, COMMON, shared } from './shaders.js';
import { Geo } from './geo.js';
import { rng, clamp } from '/shared/math.js';
import { F_SIGHT, newHit } from '/shared/world.js';
import { buildMap } from '/shared/maps/index.js';

const lin = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255].map((v) => v * v);
const _h = newHit();

/** Light at a spot, read from the baked probe grid. */
export class Probes {
  constructor(data, w, h, sun) { this.d = data; this.w = w; this.h = h; this.sun = sun; this.t = new Float32Array(10); }
  at(x, z, o) {
    const X = clamp(x - 0.5, 0, this.w - 1.001), Z = clamp(z - 0.5, 0, this.h - 1.001), i = X | 0, j = Z | 0, fx = X - i, fz = Z - j, t = this.t, d = this.d; t.fill(0);
    for (let q = 0; q < 4; q++) { const k = ((q & 1 ? fx : 1 - fx) * (q & 2 ? fz : 1 - fz)), b = ((j + (q >> 1)) * this.w + i + (q & 1)) * 10; if (k < 1e-3) continue; for (let c = 0; c < 10; c++) t[c] += d[b + c] * k; }
    const s = (v) => { const e = v / 255; return e * e * 4; };
    o.up.setRGB(s(t[0]), s(t[1]), s(t[2])); o.mid.setRGB(s(t[3]), s(t[4]), s(t[5])); o.dn.setRGB(s(t[6]), s(t[7]), s(t[8])); const v = t[9] / 255; o.sun.setRGB(this.sun[0] * v, this.sun[1] * v, this.sun[2] * v); o.vis = v;
    return o;
  }
}
export const newLight = () => ({ up: new THREE.Color(), mid: new THREE.Color(), dn: new THREE.Color(), sun: new THREE.Color(), vis: 1 });

/** Pre-lit vertex colours with optional wind sway in the alpha channel. */
export function propMaterial(o = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared() },
    vertexShader: `attribute vec4 vcol; varying vec3 vC; varying float vD; uniform float uTime;
      void main(){ vC = vcol.rgb * vcol.rgb * 4.0; vec3 p = position; float w = vcol.a; if (w > 0.0) p += vec3(sin(uTime*1.5+p.x*1.1+p.y*1.7), 0.35*sin(uTime*1.9+p.z*1.4), cos(uTime*1.2+p.z*1.2+p.y)) * w;
      vec4 mv = modelViewMatrix * vec4(p, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; varying float vD; ${COMMON} void main(){ gl_FragColor = vec4(finish(vC, vD), 1.0); }`, side: o.side || THREE.FrontSide,
  });
}

/** Geo whose colours are lit while building. */
class LitGeo extends Geo {
  constructor(pr, sunDir) { super(); this.pr = pr; this.sd = sunDir; this.li = newLight(); this.vis = 1; this.wind = 0; this.soft = 0; this.emit = 0; this.varr = 0; this.R = rng(9); }
  /** Set the light for whatever comes next. */
  lightAt(x, z, vis) { this.pr.at(x, z, this.li); this.vis = vis === undefined ? 1 : vis; const s = this.pr.sun, v = vis === undefined ? this.li.vis : vis; this.li.sun.setRGB(s[0] * v, s[1] * v, s[2] * v); return this; }
  vert(p, n, color) {
    const q = p.clone().applyMatrix4(this.m), m = n.clone().transformDirection(this.m), a = lin(color), L = this.li, k = this.varr ? 1 + (this.R() - 0.5) * this.varr : 1;
    const am = m.y > 0 ? L.up : L.dn, y = Math.abs(m.y); let d = m.x * this.sd.x + m.y * this.sd.y + m.z * this.sd.z; d = this.soft ? Math.max(0, d * (1 - this.soft) + this.soft) : Math.max(0, d);
    this.pos.push(q.x, q.y, q.z); this.nor.push(m.x, m.y, m.z);
    const f = (al, mid, e, s) => Math.sqrt((al * k * (mid + (e - mid) * y + s * d) + al * this.emit) / 4);
    this.col.push(f(a[0], L.mid.r, am.r, L.sun.r), f(a[1], L.mid.g, am.g, L.sun.g), f(a[2], L.mid.b, am.b, L.sun.b), this.wind);
    this.skin.push(0, 0, 0, 0); this.wgt.push(1, 0, 0, 0); return this.nv++;
  }
}
const DS = THREE.DoubleSide;

/** Leafy lump with a hand-clipped look. */
function leaves(g, x, y, z, r, c, seed, seg = 7, rings = 5, squash = 0.85) {
  const R = rng(seed), rows = [], v = (a, b, d) => new THREE.Vector3(a, b, d);
  for (let j = 0; j <= rings; j++) { const ph = (j / rings) * Math.PI, row = []; for (let i = 0; i <= seg; i++) { if (i === seg) { row.push(row[0]); break; } const th = ((i + (j % 2) * 0.5) / seg) * Math.PI * 2, k = 1 + (R() - 0.5) * 0.34, n = v(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)); const shade = 0.72 + 0.28 * (n.y * 0.5 + 0.5) + (R() - 0.5) * 0.16, cc = (Math.min(255, ((c >> 16) & 255) * shade) << 16) | (Math.min(255, ((c >> 8) & 255) * shade) << 8) | Math.min(255, (c & 255) * shade); if (j === 0 || j === rings) { if (i === 0) row.push(g.vert(v(x, y + n.y * r * squash, z), n, cc)); else row.push(row[0]); } else row.push(g.vert(v(x + n.x * r * k, y + n.y * r * squash * k, z + n.z * r * k), n, cc)); } rows.push(row); }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = rows[j][i], b = rows[j][i + 1], c2 = rows[j + 1][i + 1], d = rows[j + 1][i]; if (j > 0) g.tri(a, b, c2); if (j < rings - 1) g.tri(a, c2, d); if (j === 0) g.tri(a, c2, d); if (j === rings - 1) g.tri(a, b, d); }
}
const GREENS = [0x6da23c, 0x5b9440, 0x7fb04a, 0x4f8a45];

export class MapView {
  constructor(id) { this.id = id; this.map = buildMap(id); this.group = new THREE.Group(); this.emitters = []; this.disp = []; this.tris = 0; }

  async load(tex, onStep = () => {}) {
    const base = `/assets/maps/${this.id}/`, map = this.map;
    const [buf, bmp] = await Promise.all([
      fetch(base + 'map.bin').then((r) => { if (!r.ok) throw new Error('map file missing'); return r.arrayBuffer(); }),
      fetch(base + 'light.png').then((r) => r.blob()).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })),
    ]);
    onStep(0.5);
    const hl = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const part = (n) => { const [off, len, ctor] = head.parts[n]; return new globalThis[ctor](buf, 4 + hl + off, len); };
    const sd = new THREE.Vector3(...map.sun.dir).normalize(), sc = map.sun.color.map((c) => c * map.sun.power);
    this.sunDir = sd; this.sunCol = sc; this.probes = new Probes(part('probes'), head.size[0], head.size[1], sc);
    G.uSunDir.value.copy(sd); G.uFogC.value.set(map.fog.color); G.uFogR.value.set(map.fog.near, map.fog.far); G.uSee.value = 999; G.uExp.value = map.night ? 1.25 : 1.0; G.uSat.value = map.night ? 1.1 : 1.14;

    const lm = new THREE.Texture(bmp); lm.flipY = false; lm.generateMipmaps = false; lm.minFilter = lm.magFilter = THREE.LinearFilter; lm.needsUpdate = true; this.disp.push(lm);
    const mat = worldMaterial(tex, lm, head.range); this.disp.push(mat); this.worldMat = mat;
    const at = {
      position: new THREE.BufferAttribute(part('pos'), 3), uvw: new THREE.BufferAttribute(part('uv'), 2), uvl: new THREE.BufferAttribute(part('uv2'), 2, true),
      tint: new THREE.BufferAttribute(part('col'), 4, true), aux: new THREE.BufferAttribute(part('aux'), 4),
    };
    const ix = new THREE.BufferAttribute(part('idx'), 1);
    for (const [s, n, x0, y0, z0, x1, y1, z1] of head.chunks) {
      const g = new THREE.BufferGeometry(); for (const k in at) g.setAttribute(k, at[k]); g.setIndex(ix); g.setDrawRange(s, n);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2);
      const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; this.group.add(m); this.disp.push(g); this.tris += n / 3;
    }
    onStep(0.7);
    this._sky(); this._backdrop(); this._props(); await this._signs(); this._gates(); this._paint(); this._halos();
    onStep(1);
    return this;
  }

  _mesh(geo, mat, order = 0) { const m = new THREE.Mesh(geo, mat); m.renderOrder = order; this.disp.push(geo, mat); this.group.add(m); if (geo.index) this.tris += geo.index.count / 3; return m; }

  _sky() { const m = this.map, s = this._mesh(new THREE.SphereGeometry(300, 24, 14), skyMaterial(m.sky.top, m.sky.hor, m.sun.dir, m.sun.color, m.night), 50); s.frustumCulled = false; this.sky = s; }

  _backdrop() {
    const { map } = this, [W, H] = map.size, cx = W / 2, cz = H / 2, R = rng(31), flat = { at: (x, z, o) => { const a = map.sky; o.up.setRGB(...a.top.map((v, i) => v * 0.5 + a.hor[i] * 0.4)); o.mid.setRGB(...a.hor.map((v) => v * 0.55)); o.dn.setRGB(...a.ground.map((v) => v * 0.4)); o.sun.setRGB(...this.sunCol); o.vis = 1; return o; }, sun: this.sunCol };
    const g = new LitGeo(flat, this.sunDir); g.lightAt(0, 0, 1);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const ridge = (rad, n, h0, h1, col, cap, a0 = 0, a1 = 6.2832, y0 = -6) => {
      const pts = []; for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, k = Math.sin(i * 1.7) * 0.3 + R() * 0.7; pts.push([a, h0 + (h1 - h0) * (i % 2 ? k : k * 0.45), rad * (0.92 + R() * 0.16)]); }
      for (let i = 0; i < n; i++) { const [a, ha, ra] = pts[i], [b, hb, rb] = pts[i + 1], A = V(cx + Math.cos(a) * ra, y0, cz + Math.sin(a) * ra), B = V(cx + Math.cos(b) * rb, y0, cz + Math.sin(b) * rb), C = V(cx + Math.cos(b) * rb * 1.1, hb, cz + Math.sin(b) * rb * 1.1), D = V(cx + Math.cos(a) * ra * 1.1, ha, cz + Math.sin(a) * ra * 1.1); g.face([A, D, C, B], i % 3 ? col : col - 0x040404); if (cap) { const E = A.clone().lerp(D, 0.62 + R() * 0.14), F = B.clone().lerp(C, 0.62 + R() * 0.14); const n0 = V(cx, 0, cz).sub(A).normalize().multiplyScalar(0.4); for (const p of [E, F]) p.add(n0); g.face([E, D.clone().add(n0), C.clone().add(n0), F], cap); } }
    };
    if (map.backdrop === 'sea') {
      ridge(210, 30, 10, 34, 0x7f9a86, 0, 0.35, 2.8); ridge(165, 18, 4, 16, 0x86a06c, 0, 0.2, 1.05); ridge(170, 14, 5, 20, 0x90a673, 0, 2.2, 3.1);
      // lighthouse on a rock
      g.push().move(cx + 34, -2, H + 72); g.cyl([0, -2, 0], [0, 3, 0], 9, 6, 0x9a8f7c, 9); g.cyl([0, 3, 0], [0, 17, 0], 2.2, 1.5, 0xf4efe2, 12); g.cyl([0, 7, 0], [0, 10, 0], 2.02, 1.86, 0xd9583f, 12); g.cyl([0, 17, 0], [0, 17.5, 0], 2.3, 2.3, 0x3a4450, 12); g.cyl([0, 17.5, 0], [0, 19.6, 0], 1.1, 1.1, 0xffe9a8, 10); g.cyl([0, 19.6, 0], [0, 21.2, 0], 1.7, 0.1, 0xd9583f, 12); g.pop();
      for (const [x, z, s, c] of [[8, 34, 1, 0xf6f1e4], [70, 52, 1.5, 0xffcf4a], [cx - 46, 90, 1.8, 0xf6f1e4], [cx + 70, 110, 2, 0xe86a4a]]) { g.push().move(x, -1.5, H + z).rot(0, R() * 6, 0).scale(s, s, s); g.side([[-3, 0.9], [3.6, 1.2], [2.8, -0.3], [-2.6, -0.3]], 1.7, 0xf2ece0, 0, 0.3, 0x3f7f9a); g.cyl([0, 1, 0], [0, 8, 0], 0.07, 0.05, 0x8d6a4a, 5); g.pop(); const sail = new THREE.Matrix4(); void sail; g.push().move(x, -1.5, H + z).rot(0, 0.6 + s, 0).scale(s, s, s); g.face([V(0, 1.8, 0.2), V(0, 1.8, 3.2), V(0, 7.8, 0.2)], c); g.face([V(0, 7.8, 0.2), V(0, 1.8, 3.2), V(0, 1.8, 0.2)], c); g.face([V(0, 1.8, -0.2), V(0, 7.2, -0.2), V(0, 1.8, -2.6)], 0xf6f1e4); g.face([V(0, 1.8, -2.6), V(0, 7.2, -0.2), V(0, 1.8, -0.2)], 0xf6f1e4); g.pop(); }
      this._sea(cx, cz);
    } else if (map.backdrop === 'mountains') {
      ridge(235, 34, 50, 118, 0x6f7a96, 0xf3f4ff); ridge(170, 30, 22, 62, 0x5f6b86, 0xe9edfb); ridge(120, 44, 4, 15, 0xdfe5f4, 0, 0, 6.2832, -4);
      g.face([V(cx - 200, -0.6, cz + 200), V(cx + 200, -0.6, cz + 200), V(cx + 200, -0.6, cz - 200), V(cx - 200, -0.6, cz - 200)], 0xe8edf8);
      for (let i = 0; i < 90; i++) { const a = R() * 6.28, d = 62 + R() * 62, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d * 0.9, s = 4 + R() * 6; for (let k = 0; k < 3; k++) g.cyl([x, k * s * 0.42, z], [x, k * s * 0.42 + s * 0.75, z], s * (0.34 - k * 0.08), 0.02, k === 2 ? 0xe9eef6 : 0x3c5a56, 6); }
      for (const [x, z, h] of [[cx - 62, cz - 60, 30], [cx + 70, cz + 24, 38], [cx + 62, cz - 50, 26]]) { g.cyl([x, -1, z], [x, h, z], 4.4, 3, 0xb9bcc0, 14); g.cyl([x, h - 7, z], [x, h - 4, z], 3.34, 3.2, 0xc2473a, 14); g.cyl([x, h - 1.5, z], [x, h, z], 3.2, 3.16, 0xc2473a, 14); this.emitters.push({ t: 'stack', x, y: h, z }); }
    } else {
      const wins = [0xffcf8a, 0xffe2b0, 0x9fe4ff, 0xff9ad0];
      for (let i = 0; i < 120; i++) {
        const a = (i / 120) * 6.28 + R() * 0.05, far = i % 3, d = 46 + far * 26 + R() * 14, x = cx + Math.cos(a) * d * 1.15, z = cz + Math.sin(a) * d, w = 7 + R() * 9, l = 7 + R() * 9, h = 13 + R() * (14 + far * 24), c = [0x2a2a48, 0x33284a, 0x243350][(R() * 3) | 0];
        g.emit = 0.12; g.box(x, h / 2 - 3, z, w, h + 6, l, c);
        g.emit = 2.4; const nx = cx - x, nz = cz - z; // windows on the two sides that can be seen
        for (let y = 4; y < h - 2; y += 2.6) for (let q = 0; q < 4; q++) { if (R() < 0.62) continue; const wc = wins[(R() * wins.length) | 0], o = (q - 1.5) / 4; if (Math.abs(nx) > Math.abs(nz) * 0.4) { const s = Math.sign(nx), X = x + (s * w) / 2 + s * 0.05, Z = z + o * l; const f = [V(X, y, Z + 0.55 * s), V(X, y, Z - 0.55 * s), V(X, y + 1.2, Z - 0.55 * s), V(X, y + 1.2, Z + 0.55 * s)]; g.face(f, wc); } if (Math.abs(nz) > Math.abs(nx) * 0.4) { const s = Math.sign(nz), Z = z + (s * l) / 2 + s * 0.05, X = x + o * w; g.face([V(X - 0.55 * s, y, Z), V(X + 0.55 * s, y, Z), V(X + 0.55 * s, y + 1.2, Z), V(X - 0.55 * s, y + 1.2, Z)], wc); } }
        if (R() < 0.2) { g.emit = 5; g.box(x, h + 1.5, z, w * 0.7, 0.5, 0.3, [0xff3fa4, 0x35e0ff, 0xffb347][(R() * 3) | 0]); }
        g.emit = 0;
      }
      for (const [x, z] of [[cx + 54, cz - 40], [cx - 60, cz + 34]]) { g.emit = 0.1; g.cyl([x, 0, z], [x, 62, z], 1.6, 0.4, 0x3a3558, 6); g.emit = 6; g.box(x, 63, z, 0.9, 0.9, 0.9, 0xff4a4a); g.emit = 0; }
    }
    const m = this._mesh(g.build(), propMaterial(), 40); m.frustumCulled = false;
  }

  _sea(cx, cz) {
    const g = new THREE.CircleGeometry(300, 40); g.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared(), uSunDir: G.uSunDir },
      vertexShader: 'varying vec3 vW; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec3 vW; varying float vD; uniform float uTime; uniform vec3 uSunDir; ${COMMON}
        void main(){ vec2 p = vW.xz; float t = uTime; vec2 n = vec2(0.0);
          n += vec2(0.9,0.4) * cos(dot(p, vec2(0.9,0.4)) * 0.9 + t * 1.1) * 0.10; n += vec2(-0.5,0.8) * cos(dot(p, vec2(-0.5,0.8)) * 1.7 + t * 1.5) * 0.09; n += vec2(0.3,-1.0) * cos(dot(p, vec2(0.3,-1.0)) * 3.1 + t * 2.0) * 0.06; n += vec2(1.0,0.2) * cos(dot(p, vec2(1.0,0.2)) * 5.3 - t * 2.3) * 0.05;
          float fade = 1.0 / (1.0 + vD * 0.02); vec3 N = normalize(vec3(-n.x * fade, 1.0, -n.y * fade)); vec3 v = normalize(cameraPosition - vW); float f = pow(1.0 - max(0.0, dot(N, v)), 4.0);
          vec3 c = mix(vec3(0.03, 0.22, 0.30), vec3(0.42, 0.66, 0.80), 0.12 + f * 0.8); c += vec3(0.05, 0.16, 0.14) * (n.x + n.y) * 2.0 * fade; float s = pow(max(0.0, dot(N, normalize(v + uSunDir))), 260.0); c += vec3(1.0, 0.92, 0.75) * s * 3.0;
          gl_FragColor = vec4(finish(c, vD), 1.0); }`,
    });
    const m = this._mesh(g, mat, 41); m.position.set(cx, -1.5, cz); m.frustumCulled = false;
  }

  _props() {
    const { map } = this, W = map.world, g = new LitGeo(this.probes, this.sunDir), cloth = new LitGeo(this.probes, this.sunDir), sd = this.sunDir, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const lit = (x, y, z) => (W.raycast(x, y, z, sd.x, sd.y, sd.z, 60, F_SIGHT, _h) ? 0 : 1);
    for (const p of map.props) {
      const R = rng(p.seed || 1);
      if (p.t === 'bush') {
        const vis = lit(p.x, p.y + 0.6, p.z); g.lightAt(p.x, p.z, vis); g.soft = 0.25; g.wind = 0.012;
        const c = GREENS[(R() * 4) | 0], n = p.flower ? 2 : 3, bl = []; for (let i = 0; i < n; i++) { const a = R() * 6.28, d = p.s * 0.55 * R(), q = [p.x + Math.cos(a) * d, p.y + p.s * (0.35 + R() * 0.25), p.z + Math.sin(a) * d, p.s * (0.62 + R() * 0.25)]; bl.push(q); leaves(g, q[0], q[1], q[2], q[3], c, (p.seed + i) | 0, 6, 4); }
        const fc = [0xff6f8d, 0xffd23f, 0xffffff, 0xff8a4a][(R() * 4) | 0], k = p.flower ? 7 : R() < 0.35 ? 5 : 0; for (let i = 0; i < k; i++) { const q = bl[i % n], a = R() * 6.28, h = 0.15 + R() * 0.7, d = Math.sqrt(1 - h * h) * q[3] * 0.97; g.ball(q[0] + Math.cos(a) * d, q[1] + h * q[3] * 0.93, q[2] + Math.sin(a) * d, 0.045, 0.04, 0.045, fc, 5, 3); }
      } else if (p.t === 'tree') {
        g.soft = 0.3; g.wind = 0.03; const s = p.s, n = 8;
        for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + R(), d = i ? s * (0.45 + R() * 0.3) : 0, y = p.y + s * (i ? 0.1 + R() * 0.55 : 0.75), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; g.lightAt(p.x, p.z, lit(x, y + s * 0.4, z)); leaves(g, x, y, z, s * (0.44 + R() * 0.14), GREENS[(R() * 3) | 0], (p.seed + i * 17) | 0, 8, 6); }
        g.lightAt(p.x, p.z, lit(p.x, p.y + s, p.z)); for (let i = 0; i < 16; i++) { const a = R() * 6.28, d = s * (0.75 + R() * 0.3), y = p.y + s * (R() * 0.75 - 0.12); g.ball(p.x + Math.cos(a) * d, y, p.z + Math.sin(a) * d, 0.075, 0.095, 0.075, 0xffd21f, 6, 4); }
      } else if (p.t === 'drift') {
        g.soft = 0.1; g.wind = 0; g.lightAt(p.x, p.z); const s = p.r; for (let i = 0; i < 3; i++) { const a = i * 2.1, d = i ? s * 0.55 : 0, r = s * (i ? 0.7 : 1); g.push().move(p.x + Math.cos(a) * d, p.y - 0.02, p.z + Math.sin(a) * d); g.ball(0, 0, 0, r, r * 0.34, r * 0.85, 0xf6f9ff, 10, 4, { to: 0.5 }); g.pop(); }
      } else if (p.t === 'laundry') {
        const len = Math.hypot(p.x1 - p.x0, p.z1 - p.z0), dx = (p.x1 - p.x0) / len, dz = (p.z1 - p.z0) / len, n = Math.floor(len / 0.8); cloth.wind = 0; cloth.lightAt((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2, 1); cloth.soft = 0.35;
        const sag = (t) => p.y - Math.sin(t * Math.PI) * 0.18; for (let i = 0; i < 8; i++) { const a = i / 8, b = (i + 1) / 8; cloth.cyl([p.x0 + dx * len * a, sag(a), p.z0 + dz * len * a], [p.x0 + dx * len * b, sag(b), p.z0 + dz * len * b], 0.012, 0.012, 0xe8e0cc, 4, { open: 1 }); }
        for (let i = 0; i < n; i++) { const t0 = (i + 0.18) / n, w = (0.5 + R() * 0.2) / len, h = 0.55 + R() * 0.45, c = [0xf4efe2, 0xe86a4a, 0x4f9fbf, 0xffd23f, 0x7fb08a, 0xf4efe2][(R() * 6) | 0], nseg = 3; for (let q = 0; q < nseg; q++) { const y0 = -q * (h / nseg), y1 = -(q + 1) * (h / nseg), P = (t, y) => V(p.x0 + dx * len * t, sag(t) + y, p.z0 + dz * len * t); const nn = V(-dz, 0.1, dx); cloth.wind = q * 0.016; const a = cloth.vert(P(t0, y0), nn, c), b = cloth.vert(P(t0 + w, y0), nn, c); cloth.wind = (q + 1) * 0.016; const d = cloth.vert(P(t0 + w, y1), nn, c), e = cloth.vert(P(t0, y1), nn, c); cloth.tri(a, d, b); cloth.tri(a, e, d); } }
      } else if (p.t === 'string') {
        const a = V(...p.a), b = V(...p.c), len = a.distanceTo(b), n = Math.round(len / 0.9), sag = len * 0.06, at = (t) => a.clone().lerp(b, t).add(V(0, -Math.sin(t * Math.PI) * sag, 0)); cloth.soft = 0.4; cloth.lightAt((a.x + b.x) / 2, (a.z + b.z) / 2, 1); cloth.wind = 0.01;
        for (let i = 0; i < n; i++) { const q = at(i / n), r = at((i + 1) / n); cloth.cyl([q.x, q.y, q.z], [r.x, r.y, r.z], 0.011, 0.011, p.glow ? 0x1c1c26 : 0xe8e0cc, 4, { open: 1 }); }
        const d = b.clone().sub(a).normalize(); for (let i = 1; i < n; i++) { const q = at(i / n); if (p.glow || i % 2) { cloth.emit = p.glow ? 6 : 1.4; cloth.ball(q.x, q.y - 0.09, q.z, 0.05, 0.065, 0.05, p.glow ? [0xffd9a0, 0xffc27a][i % 2] : 0xfff0c8, 6, 4); cloth.emit = 0; if (p.glow) this.halo(q.x, q.y - 0.09, q.z, 0xffc27a, 0.55); } else { const c = [0xffd23f, 0xe86a4a, 0xf4efe2, 0x4f9fbf][(i >> 1) % 4], w = 0.16; cloth.wind = 0.02; const nn = V(-d.z, 0, d.x), A = cloth.vert(q.clone().addScaledVector(d, -w), nn, c), B = cloth.vert(q.clone().addScaledVector(d, w), nn, c); cloth.wind = 0.05; const C = cloth.vert(q.clone().add(V(0, -0.36, 0)), nn, c); cloth.tri(A, C, B); cloth.wind = 0.01; } }
        cloth.wind = 0;
      } else if (p.t === 'fountain') this.emitters.push(p);
      else if (p.t === 'steam') this.emitters.push(p);
    }
    if (g.nv) this._mesh(g.build(), propMaterial());
    if (cloth.nv) this._mesh(cloth.build(), propMaterial({ side: DS }));
    if (map.snow) this.emitters.push({ t: 'snowfall' });
  }

  /** All sign boards share one text atlas. */
  async _signs() {
    const list = this.map.props.filter((p) => p.t === 'sign' && p.h >= 0.1); if (!list.length) return;
    await Promise.all([document.fonts.load('900 64px "Big Shoulders"'), document.fonts.load('700 64px "Big Shoulders"')]).catch(() => {});
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 1024; const c = cv.getContext('2d'); let x = 0, y = 0; const RH = 100, g = new LitGeo(this.probes, this.sunDir), uv = [], gl = [], li = newLight(), V = (a, b, d) => new THREE.Vector3(a, b, d);
    for (const p of list) {
      c.font = '900 72px "Big Shoulders", sans-serif'; const tw = c.measureText(p.text).width, w = Math.ceil(p.bg ? tw + 46 : tw + 10); if (x + w > 1020) { x = 0; y += RH + 4; }
      if (p.bg) { c.fillStyle = p.bg; c.fillRect(x, y, w, RH); c.strokeStyle = p.color; c.globalAlpha = 0.85; c.lineWidth = 4; c.strokeRect(x + 7, y + 7, w - 14, RH - 14); c.globalAlpha = 1; }
      if (p.glow) { c.shadowColor = p.color; c.shadowBlur = 14; } c.fillStyle = p.color; c.textBaseline = 'middle'; c.fillText(p.text, x + (p.bg ? 23 : 5), y + RH / 2 + 5); c.shadowBlur = 0;
      const h = p.h, W = (h * w) / RH, rx = p.nz, rz = -p.nx, X = p.x + p.nx * 0.05, Z = p.z + p.nz * 0.05; this.probes.at(clamp(p.x + p.nx * 0.8, 0.6, this.map.size[0] - 0.6), clamp(p.z + p.nz * 0.8, 0.6, this.map.size[1] - 0.6), li); g.li = li; const nn = V(p.nx, 0, p.nz), P = (a, b) => V(X + rx * a * W, p.y + b * h, Z + rz * a * W);
      const q = [P(-0.5, -0.5), P(0.5, -0.5), P(0.5, 0.5), P(-0.5, 0.5)].map((v) => g.vert(v, nn, 0xffffff)); g.tri(q[0], q[1], q[2]); g.tri(q[0], q[2], q[3]);
      const u0 = x / 1024, u1 = (x + w) / 1024, v0 = 1 - (y + RH) / 1024, v1 = 1 - y / 1024; uv.push(u0, v0, u1, v0, u1, v1, u0, v1); for (let i = 0; i < 4; i++) gl.push(p.glow ? 1 : 0); if (p.glow) this.halo(X + p.nx * 0.2, p.y, Z + p.nz * 0.2, new THREE.Color(p.color).getHex(), W * 0.9, 0.35);
      x += w + 4;
    }
    const t = new THREE.CanvasTexture(cv); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; this.disp.push(t);
    const geo = g.build(); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('gl', new THREE.Float32BufferAttribute(gl, 1));
    this._mesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...shared(), uT: { value: t } }, vertexShader: 'attribute vec4 vcol; attribute float gl; varying vec2 vU; varying vec3 vC; varying float vG; varying float vD; void main(){ vU = uv; vG = gl; vC = vcol.rgb*vcol.rgb*4.0; vec4 mv = modelViewMatrix*vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix*mv; }',
      fragmentShader: `uniform sampler2D uT; varying vec2 vU; varying vec3 vC; varying float vG; varying float vD; ${COMMON} void main(){ vec4 t = texture2D(uT, vU); if (t.a < 0.4) discard; vec3 a = t.rgb*t.rgb; gl_FragColor = vec4(finish(a * mix(vC, vec3(1.7), vG), vD), 1.0); }`, side: DS,
    }));
  }

  halo(x, y, z, color, size, a = 0.5) { (this.hl || (this.hl = [])).push([x, y, z, color, size, a]); }
  /** Soft glow sprites around lamps. Cheap stand-in for bloom. */
  _halos() {
    const { map } = this; if (map.night || map.snow) for (const L of map.lights) this.halo(L.x, L.y + 0.12, L.z, L.color, Math.min(2.6, 0.5 + Math.sqrt(L.power) * 0.34), map.night ? 0.42 : 0.3); if (!this.hl) return;
    const n = this.hl.length, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const p = new Float32Array(n * 4), c = new Float32Array(n * 4);
    this.hl.forEach(([x, y, z, col, s, a], i) => { p.set([x, y, z, s], i * 4); const l = lin(col); c.set([l[0], l[1], l[2], a], i * 4); }); g.setAttribute('ip', new THREE.InstancedBufferAttribute(p, 4)); g.setAttribute('ic', new THREE.InstancedBufferAttribute(c, 4)); g.instanceCount = n;
    const m = this._mesh(g, new THREE.ShaderMaterial({ uniforms: { uSee: G.uSee }, vertexShader: 'attribute vec4 ip; attribute vec4 ic; varying vec2 vU; varying vec4 vC; uniform float uSee; void main(){ vU = position.xy; vec4 mv = viewMatrix * vec4(ip.xyz, 1.0); float d = -mv.z; vC = ic; vC.a *= smoothstep(0.4, 2.5, d) * (1.0 - smoothstep(uSee * 0.5, uSee, d)); mv.xyz += vec3(position.xy * ip.w, 0.0); mv.xyz *= 1.0 - min(0.5, 0.35 / max(1.0, d)); gl_Position = projectionMatrix * mv; }', fragmentShader: 'varying vec2 vU; varying vec4 vC; void main(){ float r = max(0.0, 1.0 - length(vU)); gl_FragColor = vec4(sqrt(vC.rgb) * vC.a * r * r, 1.0); }', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), 60); m.frustumCulled = false; this.halos = m;
  }

  /** Shutters that hold each team back during the buy phase. */
  _gates() {
    const g = new THREE.BufferGeometry(), pos = [], uv = [], idx = [], W = this.map.world; this.gates = [];
    for (const b of this.map.barriers) {
      const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), z0 = Math.min(b.z0, b.z1), z1 = Math.max(b.z0, b.z1), h = x1 - x0 > z1 - z0, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, y = W.groundAt(mx, mz, 3, 3, 0.1), L = h ? x1 - x0 : z1 - z0, i = pos.length / 3, Y = y > -5 ? y - 0.05 : 0;
      if (h) pos.push(x0, Y, mz, x1, Y, mz, x1, Y + 3.4, mz, x0, Y + 3.4, mz); else pos.push(mx, Y, z0, mx, Y, z1, mx, Y + 3.4, z1, mx, Y + 3.4, z0); uv.push(0, 0, L, 0, L, 3.4, 0, 3.4); idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = this._mesh(g, new THREE.ShaderMaterial({ uniforms: { uTime: G.uTime, uK: { value: 0 } }, vertexShader: 'varying vec2 vU; varying float vD; void main(){ vU = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }', fragmentShader: `uniform float uTime; uniform float uK; varying vec2 vU; varying float vD; void main(){ float y = vU.y / 3.4; float cut = step(vU.y, 3.4 * uK); float s = smoothstep(0.42, 0.5, abs(fract((vU.x + vU.y) * 0.9 - uTime * 0.25) - 0.5) * 2.0 - 0.02); float ln = smoothstep(0.93, 1.0, abs(fract(vU.y * 2.4) - 0.5) * 2.0); float edge = smoothstep(0.05, 0.0, vU.y) + smoothstep(3.3, 3.4, vU.y); float a = (0.10 + s * 0.16 + ln * 0.22) * (1.0 - y * 0.55) + edge * 0.6; gl_FragColor = vec4(1.0, 0.78, 0.17, a * cut * uK * smoothstep(0.2, 1.6, vD)); }`, transparent: true, depthWrite: false, side: DS }), 70); m.visible = false; m.frustumCulled = false; this.gate = m;
  }
  setGates(on, now) { if (on) this.gate.visible = true; this.gateOn = on; if (now) { this.gate.material.uniforms.uK.value = on ? 1 : 0; this.gate.visible = on; } }

  /** Painted plant-zone outline and letter on the floor. */
  _paint() {
    const pos = [], uv = [], idx = []; const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const c = cv.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, 8, 128); c.font = '900 104px "Big Shoulders", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    ['A', 'B'].forEach((l, i) => { const x = 20 + i * 118 + 52; c.lineWidth = 7; c.strokeStyle = '#fff'; c.beginPath(); c.arc(x, 64, 48, 0, 7); c.stroke(); c.fillText(l, x, 71); });
    const quad = (x0, z0, x1, z1, y, u) => { const i = pos.length / 3; pos.push(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0); uv.push(u[0], u[1], u[2], u[1], u[2], u[3], u[0], u[3]); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
    const F = [0.005, 0.1, 0.02, 0.9], t = 0.13; for (const s of this.map.sites) {
      const y = s.y + 0.014, dash = 1.1; for (let x = s.x0; x < s.x1; x += dash * 1.6) { const e = Math.min(s.x1, x + dash); quad(x, s.z0, e, s.z0 + t, y, F); quad(x, s.z1 - t, e, s.z1, y, F); } for (let z = s.z0; z < s.z1; z += dash * 1.6) { const e = Math.min(s.z1, z + dash); quad(s.x0, z, s.x0 + t, e, y, F); quad(s.x1 - t, z, s.x1, e, y, F); }
      const k = s.id === 'B' ? 1 : 0, u0 = (20 + k * 118) / 256, u1 = (20 + k * 118 + 104) / 256, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2; quad(cx - 1.6, cz - 1.6, cx + 1.6, cz + 1.6, y, [u0, 0.08, u1, 0.92]);
    }
    const tex = new THREE.CanvasTexture(cv); this.disp.push(tex); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const s0 = this.map.sites[0], li = this.probes.at((s0.x0 + s0.x1) / 2, (s0.z0 + s0.z1) / 2, newLight()), b = clamp((li.up.r + li.up.g + li.up.b) / 3 + li.vis * 0.5, 0.25, 1.4);
    this._mesh(g, new THREE.ShaderMaterial({ uniforms: { ...shared(), uT: { value: tex }, uB: { value: b } }, vertexShader: 'varying vec2 vU; varying float vD; void main(){ vU = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix*mv; }', fragmentShader: `uniform sampler2D uT; uniform float uB; varying vec2 vU; varying float vD; ${COMMON} void main(){ float a = texture2D(uT, vU).a; gl_FragColor = vec4(finish(vec3(1.0,0.74,0.16) * uB, vD), a * 0.62); }`, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 5);
  }

  update(dt, cam) {
    this.sky.position.copy(cam.position);
    const u = this.gate.material.uniforms.uK; if (this.gateOn !== undefined) { u.value = clamp(u.value + (this.gateOn ? dt * 2 : -dt * 1.6), 0, 1); if (!this.gateOn && u.value <= 0) this.gate.visible = false; }
  }
  dispose() { this.group.removeFromParent(); for (const d of this.disp) d.dispose(); this.disp.length = 0; }
}
