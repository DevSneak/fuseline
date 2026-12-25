// Collision world. Every solid is a convex polygon footprint (XZ) extruded from a flat
// bottom to a planar (possibly sloped) top. That covers walls, crates, ramps, pillars and
// roofs while keeping collision and raycasts very cheap.

export const F_COL = 1;     // blocks players
export const F_SHOT = 2;    // blocks bullets and projectiles
export const F_SIGHT = 4;   // blocks vision
export const F_DRAW = 8;    // is rendered
export const F_BAKE = 16;   // casts baked light/shadow
export const F_ALL = F_COL | F_SHOT | F_SIGHT | F_DRAW | F_BAKE;
export const F_DECOR = F_DRAW | F_BAKE;
export const F_CLIP = F_COL;

const EPS = 1e-9;

/** Build a solid from polygon points [[x,z],...] in any winding. */
export function makeSolid(points, y0, y1, opts = {}) {
  let pts = points.map((p) => [p[0], p[1]]);
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) pts = pts.reverse();
  const n = pts.length;
  const nx = new Array(n), nz = new Array(n), d = new Array(n);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1;
    nx[i] = ez / len; nz[i] = -ex / len;
    d[i] = nx[i] * a[0] + nz[i] * a[1];
    minX = Math.min(minX, a[0]); maxX = Math.max(maxX, a[0]);
    minZ = Math.min(minZ, a[1]); maxZ = Math.max(maxZ, a[1]);
  }
  const ax = opts.ax || 0, az = opts.az || 0;
  const c = opts.c !== undefined ? opts.c : y1;
  let maxTop = -Infinity, minTop = Infinity;
  for (const p of pts) {
    const t = ax * p[0] + az * p[1] + c;
    maxTop = Math.max(maxTop, t); minTop = Math.min(minTop, t);
  }
  return {
    pts, n, nx, nz, d, y0, ax, az, c, maxTop, minTop, minX, maxX, minZ, maxZ,
    mat: opts.mat || 'plaster', tint: opts.tint || 0xffffff, flags: opts.flags === undefined ? F_ALL : opts.flags,
    pen: opts.pen === undefined ? 2.2 : opts.pen, glow: opts.glow || 0, uv: opts.uv || 0, tag: opts.tag || '',
    sheen: opts.sheen || 0, dyn: 0, team: 0,
  };
}

export const boxPts = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

export function rotBoxPts(cx, cz, w, l, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), hw = w / 2, hl = l / 2;
  return [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]);
}

export function ngonPts(cx, cz, r, n, ang = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = ang + (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return out;
}

export const topAt = (s, x, z) => s.ax * x + s.az * z + s.c;

/** Hit result reused between calls to avoid garbage. */
export function newHit() { return { t: 0, solid: null, side: -1, nx: 0, ny: 0, nz: 0, tOut: 0 }; }

const _cp = { x: 0, z: 0, d: 0, inside: false, nx: 0, nz: 0 };

/** Closest point on a solid's footprint to (x,z). */
function closestOnFootprint(s, x, z, maxR) {
  let maxSep = -Infinity, bi = 0;
  for (let i = 0; i < s.n; i++) {
    const sep = s.nx[i] * x + s.nz[i] * z - s.d[i];
    if (sep > maxR) return false;
    if (sep > maxSep) { maxSep = sep; bi = i; }
  }
  if (maxSep <= 0) {
    _cp.inside = true; _cp.x = x; _cp.z = z; _cp.d = maxSep; _cp.nx = s.nx[bi]; _cp.nz = s.nz[bi];
    return true;
  }
  let bd = Infinity;
  for (let i = 0; i < s.n; i++) {
    if (s.nx[i] * x + s.nz[i] * z - s.d[i] <= 0) continue;
    const a = s.pts[i], b = s.pts[(i + 1) % s.n];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    let t = ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a[0] + ex * t, pz = a[1] + ez * t;
    const dd = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dd < bd) { bd = dd; _cp.x = px; _cp.z = pz; }
  }
  const dist = Math.sqrt(bd);
  if (dist > maxR) return false;
  _cp.inside = false; _cp.d = dist;
  if (dist > 1e-6) { _cp.nx = (x - _cp.x) / dist; _cp.nz = (z - _cp.z) / dist; } else { _cp.nx = s.nx[bi]; _cp.nz = s.nz[bi]; }
  return true;
}

export class World {
  constructor(solids, bounds, cell = 4) {
    this.solids = solids;
    this.bounds = bounds; // {x0,z0,x1,z1}
    this.dyn = [];
    this.cell = cell;
    let x0 = bounds.x0, z0 = bounds.z0, x1 = bounds.x1, z1 = bounds.z1;
    for (const s of solids) {
      x0 = Math.min(x0, s.minX); z0 = Math.min(z0, s.minZ);
      x1 = Math.max(x1, s.maxX); z1 = Math.max(z1, s.maxZ);
    }
    this.gx0 = x0 - 0.01; this.gz0 = z0 - 0.01;
    this.gx1 = x1 + 0.01; this.gz1 = z1 + 0.01;
    this.gw = Math.max(1, Math.ceil((this.gx1 - this.gx0) / cell));
    this.gh = Math.max(1, Math.ceil((this.gz1 - this.gz0) / cell));
    this.maxY = 0;
    const lists = Array.from({ length: this.gw * this.gh }, () => []);
    solids.forEach((s, i) => {
      s.idx = i;
      this.maxY = Math.max(this.maxY, s.maxTop);
      if (!(s.flags & (F_COL | F_SHOT | F_SIGHT | F_BAKE))) return;
      const cx0 = this._cx(s.minX), cx1 = this._cx(s.maxX), cz0 = this._cz(s.minZ), cz1 = this._cz(s.maxZ);
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) lists[cz * this.gw + cx].push(s);
    });
    this.cells = lists;
    this.stamp = new Uint32Array(solids.length + 1);
    this.q = 0;
    this._tmp = newHit();
  }

  _cx(x) { const c = Math.floor((x - this.gx0) / this.cell); return c < 0 ? 0 : c >= this.gw ? this.gw - 1 : c; }
  _cz(z) { const c = Math.floor((z - this.gz0) / this.cell); return c < 0 ? 0 : c >= this.gh ? this.gh - 1 : c; }

  addDyn(s) { s.dyn = 1; this.dyn.push(s); return s; }
  removeDyn(s) { const i = this.dyn.indexOf(s); if (i >= 0) this.dyn.splice(i, 1); }
  clearDyn() { this.dyn.length = 0; }

  /** Clip a ray to a solid. Writes entry data to `h` and returns true on hit. */
  _raySolid(s, ox, oy, oz, dx, dy, dz, maxT, h) {
    let tn = 0, tf = maxT, side = -1;
    for (let i = 0; i < s.n; i++) {
      const den = s.nx[i] * dx + s.nz[i] * dz;
      const dist = s.d[i] - (s.nx[i] * ox + s.nz[i] * oz);
      if (den > -EPS && den < EPS) { if (dist < 0) return false; continue; }
      const t = dist / den;
      if (den < 0) { if (t > tn) { tn = t; side = i; } } else if (t < tf) tf = t;
      if (tn > tf) return false;
    }
    // bottom
    if (dy > -EPS && dy < EPS) { if (oy < s.y0) return false; } else {
      const t = (s.y0 - oy) / dy;
      if (dy > 0) { if (t > tn) { tn = t; side = -2; } } else if (t < tf) tf = t;
      if (tn > tf) return false;
    }
    // top plane: y - ax*x - az*z - c <= 0
    const den = dy - s.ax * dx - s.az * dz;
    const dist = s.c + s.ax * ox + s.az * oz - oy;
    if (den > -EPS && den < EPS) { if (dist < 0) return false; } else {
      const t = dist / den;
      if (den < 0) { if (t > tn) { tn = t; side = -3; } } else if (t < tf) tf = t;
      if (tn > tf) return false;
    }
    h.t = tn; h.tOut = tf; h.side = side; h.solid = s;
    return true;
  }

  _normal(h) {
    const s = h.solid;
    if (h.side >= 0) { h.nx = s.nx[h.side]; h.ny = 0; h.nz = s.nz[h.side]; }
    else if (h.side === -2) { h.nx = 0; h.ny = -1; h.nz = 0; }
    else {
      const l = Math.hypot(s.ax, 1, s.az);
      h.nx = -s.ax / l; h.ny = 1 / l; h.nz = -s.az / l;
    }
  }

  /**
   * Nearest hit along a ray. `mask` selects solid flags. Returns true and fills `out`.
   * Direction must be normalised for `t` to be metres.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxT, mask, out) {
    const h = this._tmp;
    let best = maxT, found = false;
    for (let i = 0; i < this.dyn.length; i++) {
      const s = this.dyn[i];
      if (!(s.flags & mask)) continue;
      if (this._raySolid(s, ox, oy, oz, dx, dy, dz, best, h) && h.t < best) {
        best = h.t; found = true; out.t = h.t; out.tOut = h.tOut; out.side = h.side; out.solid = s;
      }
    }
    // clip to grid
    let t0 = 0, t1 = best;
    if (Math.abs(dx) > EPS) {
      let a = (this.gx0 - ox) / dx, b = (this.gx1 - ox) / dx; if (a > b) { const t = a; a = b; b = t; }
      if (a > t0) t0 = a; if (b < t1) t1 = b;
    } else if (ox < this.gx0 || ox > this.gx1) t1 = -1;
    if (Math.abs(dz) > EPS) {
      let a = (this.gz0 - oz) / dz, b = (this.gz1 - oz) / dz; if (a > b) { const t = a; a = b; b = t; }
      if (a > t0) t0 = a; if (b < t1) t1 = b;
    } else if (oz < this.gz0 || oz > this.gz1) t1 = -1;
    if (t0 <= t1) {
      if (++this.q === 0xffffffff) { this.stamp.fill(0); this.q = 1; }
      const q = this.q, cs = this.cell, stamp = this.stamp;
      const sx = ox + dx * t0, sz = oz + dz * t0;
      let ix = this._cx(sx), iz = this._cz(sz);
      const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
      const tdx = Math.abs(dx) > EPS ? cs / Math.abs(dx) : Infinity;
      const tdz = Math.abs(dz) > EPS ? cs / Math.abs(dz) : Infinity;
      let tmx = Math.abs(dx) > EPS ? (this.gx0 + (ix + (dx > 0 ? 1 : 0)) * cs - ox) / dx : Infinity;
      let tmz = Math.abs(dz) > EPS ? (this.gz0 + (iz + (dz > 0 ? 1 : 0)) * cs - oz) / dz : Infinity;
      for (;;) {
        const list = this.cells[iz * this.gw + ix];
        for (let k = 0; k < list.length; k++) {
          const s = list[k];
          if (stamp[s.idx] === q) continue;
          stamp[s.idx] = q;
          if (!(s.flags & mask)) continue;
          if (this._raySolid(s, ox, oy, oz, dx, dy, dz, best, h) && h.t < best) {
            best = h.t; found = true; out.t = h.t; out.tOut = h.tOut; out.side = h.side; out.solid = s;
          }
        }
        const tExit = tmx < tmz ? tmx : tmz;
        if (best <= tExit || tExit > t1) break;
        if (dy > 0 && oy + dy * tExit > this.maxY) break;
        if (tmx < tmz) { ix += stepX; tmx += tdx; if (ix < 0 || ix >= this.gw) break; }
        else { iz += stepZ; tmz += tdz; if (iz < 0 || iz >= this.gh) break; }
      }
    }
    if (found) this._normal(out);
    return found;
  }

  /** True if nothing with `mask` blocks the segment a->b. */
  clear(ax, ay, az, bx, by, bz, mask = F_SIGHT) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return true;
    return !this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.02, mask, this._los || (this._los = newHit()));
  }

  /** All solids crossed by a ray, sorted by entry distance (for wall penetration). */
  rayAll(ox, oy, oz, dx, dy, dz, maxT, mask) {
    const res = [];
    const test = (s) => {
      if (!(s.flags & mask)) return;
      const h = newHit();
      if (this._raySolid(s, ox, oy, oz, dx, dy, dz, maxT, h)) { this._normal(h); res.push(h); }
    };
    for (const s of this.dyn) test(s);
    if (++this.q === 0xffffffff) { this.stamp.fill(0); this.q = 1; }
    const q = this.q, steps = Math.ceil(maxT / (this.cell * 0.5));
    let last = -1;
    for (let i = 0; i <= steps; i++) {
      const t = Math.min(maxT, i * this.cell * 0.5);
      const x = ox + dx * t, z = oz + dz * t;
      if (x < this.gx0 || x > this.gx1 || z < this.gz0 || z > this.gz1) continue;
      const cx = this._cx(x), cz = this._cz(z);
      // also visit neighbours so diagonal crossings are never missed
      const key = cz * this.gw + cx;
      if (key === last) continue;
      last = key;
      for (let a = Math.max(0, cz - 1); a <= Math.min(this.gh - 1, cz + 1); a++) {
        for (let b = Math.max(0, cx - 1); b <= Math.min(this.gw - 1, cx + 1); b++) {
          for (const s of this.cells[a * this.gw + b]) {
            if (this.stamp[s.idx] === q) continue;
            this.stamp[s.idx] = q; test(s);
          }
        }
      }
    }
    res.sort((a, b) => a.t - b.t);
    return res;
  }

  _each(x, z, r, fn) {
    for (let i = 0; i < this.dyn.length; i++) {
      const s = this.dyn[i];
      if (x + r < s.minX || x - r > s.maxX || z + r < s.minZ || z - r > s.maxZ) continue;
      fn(s);
    }
    const cx0 = this._cx(x - r), cx1 = this._cx(x + r), cz0 = this._cz(z - r), cz1 = this._cz(z + r);
    const multi = cx0 !== cx1 || cz0 !== cz1;
    if (multi && ++this.q === 0xffffffff) { this.stamp.fill(0); this.q = 1; }
    const q = this.q;
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const list = this.cells[cz * this.gw + cx];
      for (let k = 0; k < list.length; k++) {
        const s = list[k];
        if (multi) { if (this.stamp[s.idx] === q) continue; this.stamp[s.idx] = q; }
        if (x + r < s.minX || x - r > s.maxX || z + r < s.minZ || z - r > s.maxZ) continue;
        fn(s);
      }
    }
  }

  /**
   * Push a vertical cylinder out of walls. `p` has x,z and is modified in place.
   * Solids whose top is within `step` of the feet are treated as walkable.
   * Contact normals are written to p.cx/p.cz so velocity can be clipped.
   */
  pushOut(p, y, h, r, step, team = 0) {
    let hit = false;
    p.cx = 0; p.cz = 0;
    for (let it = 0; it < 4; it++) {
      let moved = false;
      this._each(p.x, p.z, r, (s) => {
        if (!(s.flags & F_COL)) return;
        if (s.team && s.team === team) return;
        if (s.y0 >= y + h - 0.02 || s.maxTop <= y + step) return;
        if (!closestOnFootprint(s, p.x, p.z, r)) return;
        if (s.ax || s.az) { if (topAt(s, _cp.x, _cp.z) <= y + step) return; }
        const push = _cp.inside ? r - _cp.d : r - _cp.d;
        if (push <= 1e-5) return;
        p.x += _cp.nx * push; p.z += _cp.nz * push;
        p.cx = _cp.nx; p.cz = _cp.nz;
        if (p.onHit) p.onHit(_cp.nx, _cp.nz);
        moved = true; hit = true;
      });
      if (!moved) break;
    }
    return hit;
  }

  /** Highest walkable surface under a foot circle at or below y+step. */
  groundAt(x, z, y, step, r) {
    let best = -Infinity;
    this._each(x, z, r, (s) => {
      if (!(s.flags & F_COL) || s.minTop > y + step || s.team) return;
      if (!closestOnFootprint(s, x, z, r)) return;
      const t = topAt(s, _cp.x, _cp.z);
      if (t <= y + step + 1e-4 && t > best) best = t;
    });
    return best;
  }

  /** Lowest ceiling above y for a circle. */
  ceilAt(x, z, y, r) {
    let best = Infinity;
    this._each(x, z, r, (s) => {
      if (!(s.flags & F_COL) || s.y0 < y || s.y0 >= best || s.team) return;
      if (!closestOnFootprint(s, x, z, r)) return;
      best = s.y0;
    });
    return best;
  }

  /** True if a point is inside any solid matching mask. */
  inside(x, y, z, mask = F_COL) {
    let r = false;
    this._each(x, z, 0.001, (s) => {
      if (r || !(s.flags & mask) || y <= s.y0 || y >= s.maxTop) return;
      for (let i = 0; i < s.n; i++) if (s.nx[i] * x + s.nz[i] * z - s.d[i] > 0) return;
      if (y < topAt(s, x, z)) r = true;
    });
    return r;
  }
}
