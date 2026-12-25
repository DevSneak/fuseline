// Small geometry kit. Models are built from code into single vertex-coloured meshes,
// so every gun and character is one draw call and nothing has to be downloaded.

import * as THREE from 'three';

const v = (x, y, z) => new THREE.Vector3(x, y, z);

export class Geo {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.skin = []; this.wgt = []; this.idx = []; this.m = new THREE.Matrix4(); this.st = []; this.bone = 0; this.glow = 0; this.nv = 0; }

  push() { this.st.push(this.m.clone()); return this; }
  pop() { this.m = this.st.pop(); return this; }
  move(x, y, z) { this.m.multiply(new THREE.Matrix4().makeTranslation(x, y, z)); return this; }
  rot(x, y, z) { this.m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z, 'YXZ'))); return this; }
  scale(x, y, z) { this.m.multiply(new THREE.Matrix4().makeScale(x, y === undefined ? x : y, z === undefined ? x : z)); return this; }

  /** Add one vertex, returns its index. w = [boneA, boneB, blendToB] or null for the current bone. */
  vert(p, n, color, w) {
    const q = p.clone().applyMatrix4(this.m), nn = n.clone().transformDirection(this.m);
    this.pos.push(q.x, q.y, q.z); this.nor.push(nn.x, nn.y, nn.z);
    this.col.push(((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, this.glow);
    if (w) { this.skin.push(w[0], w[1], 0, 0); this.wgt.push(1 - w[2], w[2], 0, 0); } else { this.skin.push(this.bone, 0, 0, 0); this.wgt.push(1, 0, 0, 0); }
    return this.nv++;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }

  /** Flat face through a list of points (convex, counter-clockwise from outside). */
  face(pts, color) {
    const n = v().subVectors(pts[1], pts[0]).cross(v().subVectors(pts[2], pts[0])).normalize();
    const ids = pts.map((p) => this.vert(p, n, color));
    for (let i = 1; i + 1 < ids.length; i++) this.tri(ids[0], ids[i], ids[i + 1]);
  }

  /** Box with chamfered edges (b = bevel size). */
  box(cx, cy, cz, w, h, d, color, b = 0) {
    const x = w / 2, y = h / 2, z = d / 2;
    if (!b) {
      const P = (sx, sy, sz) => v(cx + sx * x, cy + sy * y, cz + sz * z);
      this.face([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], color); this.face([P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)], color);
      this.face([P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)], color); this.face([P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)], color);
      this.face([P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1)], color); this.face([P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)], color);
      return this;
    }
    b = Math.min(b, x * 0.95, y * 0.95, z * 0.95);
    const g = this, ax = [x, y, z], C = [cx, cy, cz];
    const pt = (a, sa, u, su, w2, sw, iu, iw) => { const o = [0, 0, 0]; o[a] = sa * ax[a]; o[u] = su * (ax[u] - iu); o[w2] = sw * (ax[w2] - iw); return v(C[0] + o[0], C[1] + o[1], C[2] + o[2]); };
    for (let a = 0; a < 3; a++) { const u = (a + 1) % 3, w2 = (a + 2) % 3; for (const s of [1, -1]) { const q = [pt(a, s, u, -1, w2, -1, b, b), pt(a, s, u, 1, w2, -1, b, b), pt(a, s, u, 1, w2, 1, b, b), pt(a, s, u, -1, w2, 1, b, b)]; g.face(s > 0 ? q : q.reverse(), color); } }
    // edge chamfers
    for (let a = 0; a < 3; a++) {
      const u = (a + 1) % 3, w2 = (a + 2) % 3;
      for (const su of [1, -1]) for (const sw of [1, -1]) {
        const mk = (sa, onU) => { const o = [0, 0, 0]; o[a] = sa * (ax[a] - b); o[u] = su * (onU ? ax[u] : ax[u] - b); o[w2] = sw * (onU ? ax[w2] - b : ax[w2]); return v(C[0] + o[0], C[1] + o[1], C[2] + o[2]); };
        const q = [mk(-1, true), mk(1, true), mk(1, false), mk(-1, false)]; g.face(su * sw > 0 ? q.reverse() : q, color);
      }
    }
    for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
      const t = [v(cx + sx * x, cy + sy * (y - b), cz + sz * (z - b)), v(cx + sx * (x - b), cy + sy * y, cz + sz * (z - b)), v(cx + sx * (x - b), cy + sy * (y - b), cz + sz * z)]; g.face(sx * sy * sz > 0 ? t : t.reverse(), color);
    }
    return this;
  }

  /** Tapered cylinder between two points with smooth sides. */
  cyl(a, b, r0, r1, color, seg = 10, o = {}) {
    const A = v(...a), B = v(...b), d = v().subVectors(B, A).normalize(), t = Math.abs(d.y) < 0.95 ? v(0, 1, 0) : v(1, 0, 0), u = v().crossVectors(t, d).normalize(), w = v().crossVectors(d, u);
    const ring = (C, r, k) => { const out = []; for (let i = 0; i <= seg; i++) { const an = (i / seg) * Math.PI * 2 + (o.ang || 0), n = v().addScaledVector(u, Math.cos(an)).addScaledVector(w, Math.sin(an)); out.push(this.vert(C.clone().addScaledVector(n, r), o.flat ? n : n.clone().addScaledVector(d, (r0 - r1) / (A.distanceTo(B) || 1)).normalize(), k === undefined ? color : k)); } return out; };
    const p = ring(A, r0), q = ring(B, r1);
    for (let i = 0; i < seg; i++) { this.tri(p[i], p[i + 1], q[i + 1]); this.tri(p[i], q[i + 1], q[i]); }
    const cap = (C, r, n, col) => { if (r < 1e-4) return; const c = this.vert(C, n, col), e = []; for (let i = 0; i <= seg; i++) { const an = (i / seg) * Math.PI * 2 + (o.ang || 0); e.push(this.vert(C.clone().addScaledVector(u, Math.cos(an) * r).addScaledVector(w, Math.sin(an) * r), n, col)); } for (let i = 0; i < seg; i++) if (n.dot(d) > 0) this.tri(c, e[i], e[i + 1]); else this.tri(c, e[i + 1], e[i]); };
    if (!o.open) { cap(A, r0, d.clone().negate(), o.capA === undefined ? color : o.capA); cap(B, r1, d, o.capB === undefined ? color : o.capB); }
    return this;
  }

  ball(cx, cy, cz, rx, ry, rz, color, seg = 10, rings = 7, o = {}) {
    const y0 = o.from || 0, y1 = o.to || 1, rows = [];
    for (let j = 0; j <= rings; j++) {
      const ph = (y0 + ((y1 - y0) * j) / rings) * Math.PI, row = [];
      for (let i = 0; i <= seg; i++) { const th = (i / seg) * Math.PI * 2, n = v(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)); row.push(this.vert(v(cx + n.x * rx, cy + n.y * ry, cz + n.z * rz), v(n.x / rx, n.y / ry, n.z / rz).normalize(), color, o.w)); }
      rows.push(row);
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { this.tri(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1]); this.tri(rows[j][i], rows[j + 1][i + 1], rows[j + 1][i]); }
    return this;
  }

  /**
   * Side profile extruded across X. pts are [forward, up]; forward maps to -Z.
   * This is how gun bodies get a proper silhouette. `bev` chamfers both outlines.
   */
  side(pts, width, color, x = 0, bev = 0.003, sideColor) {
    let P = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    if (THREE.ShapeUtils.area(P) < 0) P = P.reverse();
    const n = P.length, hw = width / 2; bev = Math.min(bev, hw * 0.9);
    const inset = P.map((p, i) => { // offset inward along the vertex bisector
      const a = P[(i + n - 1) % n], b = P[(i + 1) % n], e1 = p.clone().sub(a).normalize(), e2 = b.clone().sub(p).normalize();
      const n1 = new THREE.Vector2(-e1.y, e1.x), n2 = new THREE.Vector2(-e2.y, e2.x), m = n1.clone().add(n2); const l = m.length(); if (l < 1e-3) return p.clone(); m.multiplyScalar(1 / l); const k = Math.min(3, 1 / Math.max(0.3, m.dot(n1))); return p.clone().addScaledVector(m, bev * k);
    });
    const tri = THREE.ShapeUtils.triangulateShape(inset, []), T = (p, X) => v(x + X, p.y, -p.x);
    for (const s of [1, -1]) {
      const ids = inset.map((p) => this.vert(T(p, s * hw), v(s, 0, 0), sideColor === undefined ? color : sideColor));
      for (const [a, b, c] of tri) if (s > 0) this.tri(ids[a], ids[b], ids[c]); else this.tri(ids[a], ids[c], ids[b]);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, q = [T(P[i], s * (hw - bev)), T(P[j], s * (hw - bev)), T(inset[j], s * hw), T(inset[i], s * hw)]; if (bev > 0) this.face(s > 0 ? q : q.reverse(), color); }
    }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.face([T(P[i], -(hw - bev)), T(P[j], -(hw - bev)), T(P[j], hw - bev), T(P[i], hw - bev)], color); }
    return this;
  }

  /**
   * Organic tube through elliptical rings. Each ring: {y, rx, rz, x, z, c, w, sq}
   * sq squares the ellipse off a little (0 round .. 1 boxy). Used for limbs, torsos and clothes.
   */
  loft(rings, seg = 10, o = {}) {
    const rows = [], sup = (t, sq) => { const c = Math.cos(t), s = Math.sin(t), e = 1 - 0.55 * sq; return [Math.sign(c) * Math.abs(c) ** e, Math.sign(s) * Math.abs(s) ** e]; };
    const dir = rings[rings.length - 1].y > rings[0].y ? 1 : -1;
    rings.forEach((r, k) => {
      const a = rings[Math.max(0, k - 1)], b = rings[Math.min(rings.length - 1, k + 1)], dy = (b.y - a.y) || 1e-3 * dir, sl = -((b.rx + b.rz) - (a.rx + a.rz)) / 2 / dy, row = [];
      for (let i = 0; i <= seg; i++) { const t = (i / seg) * Math.PI * 2, [c, s] = sup(t, r.sq || 0); const p = v((r.x || 0) + c * r.rx, r.y, (r.z || 0) + s * r.rz); row.push(this.vert(p, v(c / r.rx, sl * 1.0 / Math.max(r.rx, r.rz) * Math.min(1, Math.max(r.rx, r.rz) * 12), s / r.rz).normalize(), r.c === undefined ? o.c : r.c, r.w)); }
      rows.push(row);
    });
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < seg; i++) { const [a, b, c, d] = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]]; if (dir > 0) { this.tri(a, c, b); this.tri(a, d, c); } else { this.tri(a, b, c); this.tri(a, c, d); } }
    const cap = (r, up) => { const n = v(0, up, 0), c = this.vert(v(r.x || 0, r.y, r.z || 0), n, r.c === undefined ? o.c : r.c, r.w), e = []; for (let i = 0; i <= seg; i++) { const [q, s] = sup((i / seg) * Math.PI * 2, r.sq || 0); e.push(this.vert(v((r.x || 0) + q * r.rx, r.y, (r.z || 0) + s * r.rz), n, r.c === undefined ? o.c : r.c, r.w)); } for (let i = 0; i < seg; i++) if (up > 0) this.tri(c, e[i + 1], e[i]); else this.tri(c, e[i], e[i + 1]); };
    if (!o.open) { cap(rings[0], -dir); cap(rings[rings.length - 1], dir); }
    return this;
  }

  build(skinned = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('vcol', new THREE.Float32BufferAttribute(this.col, 4));
    if (skinned) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skin, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.wgt, 4)); }
    g.setIndex(this.nv > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}
export const mix = (a, b, t) => { const f = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t); return (f(16) << 16) | (f(8) << 8) | f(0); };
export const dark = (c, k) => mix(c, 0x000000, 1 - k);
