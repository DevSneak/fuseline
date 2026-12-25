// Map construction kit. You describe walkable areas; everything else becomes buildings.
// The same output feeds collision (client + server), bots, and the offline light baker.

import { makeSolid, boxPts, rotBoxPts, ngonPts, World, F_ALL, F_COL, F_SHOT, F_SIGHT, F_DRAW, F_BAKE, F_DECOR } from '../world.js';
import { rng } from '../math.js';

// Texture layers. Order matters: the client builds its texture array in the same order.
export const MATS = [
  'plaster', 'stone', 'paver', 'brick', 'rooftile', 'planks', 'crate', 'concrete', 'metal', 'corrugated',
  'grass', 'checker', 'snow', 'trim', 'glass', 'fabric', 'hazard', 'asphalt', 'grate', 'sand', 'sign', 'screen',
];
// metres covered by one repeat of each texture
export const MAT_SCALE = {
  plaster: 4, stone: 2.4, paver: 2.4, brick: 2, rooftile: 1.6, planks: 2, crate: 1, concrete: 4, metal: 2, corrugated: 1.6,
  grass: 3, checker: 2, snow: 5, trim: 4, glass: 1.4, fabric: 1.2, hazard: 1.2, asphalt: 4, grate: 1, sand: 4, sign: 1, screen: 1,
};

const shade = (c, k) => {
  const r = Math.min(255, ((c >> 16) & 255) * k) | 0, g = Math.min(255, ((c >> 8) & 255) * k) | 0, b = Math.min(255, (c & 255) * k) | 0;
  return (r << 16) | (g << 8) | b;
};
export { shade };

export class MapBuilder {
  constructor(def) {
    Object.assign(this, { base: -3, defFloor: { mat: 'paver', tint: 0xffffff } }, def);
    this.solids = [];
    this.areas = [];
    this.lots = [];
    this.props = [];      // things the client draws itself: trees, lamps, flags, water
    this.lights = [];     // baked point lights
    this.sites = [];
    this.spawns = { atk: [], def: [] };
    this.barriers = [];
    this.callouts = [];
    this.bots = { routes: {}, holds: {}, post: {}, smokes: {}, mid: [] };
    this.rand = rng(def.seed || 7);
  }

  add(points, y0, y1, opts) { const s = makeSolid(points, y0, y1, opts); this.solids.push(s); return s; }
  box(x0, z0, x1, z1, y0, y1, mat, tint, o = {}) { return this.add(boxPts(x0, z0, x1, z1), y0, y1, { mat, tint, ...o }); }
  rbox(cx, cz, w, l, ang, y0, y1, mat, tint, o = {}) { return this.add(rotBoxPts(cx, cz, w, l, ang), y0, y1, { mat, tint, ...o }); }
  cyl(cx, cz, r, y0, y1, mat, tint, o = {}) { return this.add(ngonPts(cx, cz, r, o.sides || 10, o.ang || 0), y0, y1, { mat, tint, ...o }); }
  clip(x0, z0, x1, z1, y0 = this.base, y1 = 30) { return this.box(x0, z0, x1, z1, y0, y1, 'trim', 0xffffff, { flags: F_COL }); }

  /** Sloped block. `dir` is the uphill direction: n (-z), s (+z), e (+x), w (-x). */
  slope(x0, z0, x1, z1, ya, yb, dir, o = {}) {
    let ax = 0, az = 0, c = 0;
    if (dir === 'e') { ax = (yb - ya) / (x1 - x0); c = ya - ax * x0; }
    if (dir === 'w') { ax = (ya - yb) / (x1 - x0); c = yb - ax * x0; }
    if (dir === 's') { az = (yb - ya) / (z1 - z0); c = ya - az * z0; }
    if (dir === 'n') { az = (ya - yb) / (z1 - z0); c = yb - az * z0; }
    return this.add(boxPts(x0, z0, x1, z1), o.y0 === undefined ? this.base : o.y0, 0, { mat: 'paver', ...o, ax, az, c });
  }

  /** Stairs: smooth ramp for feet, stepped boxes for eyes. */
  stairs(x0, z0, x1, z1, ya, yb, dir, o = {}) {
    this.slope(x0, z0, x1, z1, ya, yb, dir, { ...o, flags: F_COL | F_SHOT });
    const along = dir === 'e' || dir === 'w' ? x1 - x0 : z1 - z0;
    const n = Math.max(2, Math.round((yb - ya) / 0.17));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * along, b = ((i + 1) / n) * along, top = ya + (yb - ya) * ((i + 1) / n);
      let r;
      if (dir === 'e') r = [x0 + a, z0, x0 + b, z1];
      if (dir === 'w') r = [x1 - b, z0, x1 - a, z1];
      if (dir === 's') r = [x0, z0 + a, x1, z0 + b];
      if (dir === 'n') r = [x0, z1 - b, x1, z1 - a];
      this.box(...r, this.base, top, o.mat || 'stone', i % 2 ? o.tint || 0xffffff : shade(o.tint || 0xffffff, 0.94), { flags: F_DECOR | F_SIGHT });
    }
  }

  area(x0, z0, x1, z1, y = 0, o = {}) { this.areas.push({ x0, z0, x1, z1, y, ...this.defFloor, ...o }); }
  lot(x0, z0, x1, z1, o) { this.lots.push({ x0, z0, x1, z1, ...o }); }
  callout(name, x0, z0, x1, z1) { this.callouts.push({ name, x0, z0, x1, z1 }); }
  site(id, name, x0, z0, x1, z1, y) { this.sites.push({ id, name, x0, z0, x1, z1, y }); }

  /** Thin wall along an axis with openings. gaps: [{a,b,y0,y1}] measured from the start. */
  wall(x0, z0, x1, z1, y0, y1, mat, tint, gaps = [], o = {}) {
    const horiz = x1 - x0 > z1 - z0, len = horiz ? x1 - x0 : z1 - z0;
    const put = (a, b, lo, hi) => {
      if (b - a < 0.01 || hi - lo < 0.01) return;
      if (horiz) this.box(x0 + a, z0, x0 + b, z1, lo, hi, mat, tint, o); else this.box(x0, z0 + a, x1, z0 + b, lo, hi, mat, tint, o);
    };
    let cur = 0;
    for (const g of [...gaps].sort((p, q) => p.a - q.a)) {
      put(cur, g.a, y0, y1);
      put(g.a, g.b, y0, g.y0 === undefined ? y0 : g.y0);
      put(g.a, g.b, g.y1, y1);
      cur = g.b;
    }
    put(cur, len, y0, y1);
  }

  // ---- props with collision -------------------------------------------------
  crate(x, z, s = 1.1, o = {}) {
    const y = o.y || 0, h = o.h || s;
    return this.rbox(x, z, o.w || s, o.l || s, o.rot || 0, y, y + h, 'crate', o.tint || 0xd9a866, { uv: 1, pen: 1, ...o.s });
  }
  steelCrate(x, z, w, l, h, o = {}) {
    const y = o.y || 0;
    this.rbox(x, z, w, l, o.rot || 0, y, y + h, 'corrugated', o.tint || 0x4c8577, { pen: 3 });
    this.rbox(x, z, w + 0.06, l + 0.06, o.rot || 0, y + h - 0.12, y + h + 0.02, 'metal', shade(o.tint || 0x4c8577, 0.7), { flags: F_DECOR });
    this.rbox(x, z, w + 0.06, l + 0.06, o.rot || 0, y, y + 0.12, 'metal', shade(o.tint || 0x4c8577, 0.7), { flags: F_DECOR });
  }
  barrel(x, z, o = {}) {
    const y = o.y || 0, r = o.r || 0.36, h = o.h || 1.05, t = o.tint || 0x3f7f86;
    this.cyl(x, z, r, y, y + h, 'metal', t, { pen: 1.6 });
    this.cyl(x, z, r + 0.025, y + h * 0.3, y + h * 0.36, 'metal', shade(t, 0.7), { flags: F_DECOR });
    this.cyl(x, z, r + 0.025, y + h * 0.66, y + h * 0.72, 'metal', shade(t, 0.7), { flags: F_DECOR });
  }
  planter(x0, z0, x1, z1, y, h, tint = 0xcfc3ad) {
    this.box(x0, z0, x1, z1, y, y + h, 'stone', tint);
    this.box(x0 + 0.14, z0 + 0.14, x1 - 0.14, z1 - 0.14, y + h, y + h + 0.03, 'grass', 0x8a6a45, { flags: F_DECOR });
    const w = x1 - x0, l = z1 - z0, n = Math.max(1, Math.round(Math.max(w, l) / 0.7));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      this.props.push({ t: 'bush', x: w > l ? x0 + w * t : (x0 + x1) / 2, z: w > l ? (z0 + z1) / 2 : z0 + l * t, y: y + h, s: 0.34 + this.rand() * 0.14, seed: (this.rand() * 1e6) | 0 });
    }
  }
  tree(x, z, y, o = {}) {
    const h = o.h || 2.3, s = o.s || 1.5;
    this.cyl(x, z, 0.16, y, y + h, 'planks', 0x8d6a4a, { sides: 7, flags: F_DRAW | F_BAKE | F_SHOT | F_COL, pen: 0.8 });
    this.props.push({ t: 'tree', x, z, y: y + h, s, kind: o.kind || 'lemon', seed: (this.rand() * 1e6) | 0 });
    // canopy blockers so the baked light gets dappled leaf shade
    for (let i = 0; i < 9; i++) {
      const a = this.rand() * 6.28, r = s * 0.75 * Math.sqrt(this.rand());
      const hh = y + h + (this.rand() - 0.2) * s * 0.7;
      this.cyl(x + Math.cos(a) * r, z + Math.sin(a) * r, s * (0.22 + this.rand() * 0.16), hh, hh + s * 0.35, 'grass', 0x6f9a3a, { sides: 6, flags: F_BAKE });
    }
  }
  /** Lamp fixture with baked light. */
  lamp(x, y, z, color, power, o = {}) {
    if (!o.bare) this.box(x - 0.14, z - 0.14, x + 0.14, z + 0.14, y - 0.12, y + 0.12, 'trim', color, { flags: F_DRAW, glow: 1 });
    this.lights.push({ x, y: y - (o.drop === undefined ? 0.25 : o.drop), z, color, power, r: o.r || 0.12 });
  }
  strip(x0, z0, x1, z1, y0, y1, color, glow = 1) {
    this.box(x0, z0, x1, z1, y0, y1, 'trim', color, { flags: F_DRAW, glow });
  }
  /** Striped awning that slopes down away from a wall. nx/nz is the wall's outward normal. */
  awning(cx, cz, nx, nz, w, d, y, tint) {
    const tx = -nz, tz = nx;
    const p = [[cx - tx * w / 2, cz - tz * w / 2], [cx + tx * w / 2, cz + tz * w / 2], [cx + tx * w / 2 + nx * d, cz + tz * w / 2 + nz * d], [cx - tx * w / 2 + nx * d, cz - tz * w / 2 + nz * d]];
    const k = -0.42;
    const c = y - k * (nx * cx + nz * cz);
    this.add(p, y + k * d - 0.05, y, { mat: 'fabric', tint, ax: k * nx, az: k * nz, c, flags: F_DECOR });
  }

  // ---- carving --------------------------------------------------------------
  /** Turn areas + lots into floors, buildings and facades. Call after areas and lots are set. */
  carve() {
    const [W, H] = this.size;
    const cell = new Int16Array(W * H).fill(-1);
    this.areas.forEach((a, i) => {
      for (let z = a.z0; z < a.z1; z++) for (let x = a.x0; x < a.x1; x++) cell[z * W + x] = i;
    });
    this.cell = cell;
    const at = (x, z) => (x < 0 || z < 0 || x >= W || z >= H ? -2 : cell[z * W + x]);
    // floors
    for (const r of mergeRects(cell, W, H, (v) => v >= 0)) {
      const a = this.areas[r.v];
      if (a.nofloor) continue;
      this.box(r.x0, r.z0, r.x1, r.z1, this.base, a.y, a.mat, a.tint, { flags: F_ALL, pen: 9, tag: 'floor' });
    }
    // buildings
    const lotOf = new Int16Array(W * H).fill(-1);
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      if (cell[z * W + x] >= 0) continue;
      let li = this.lots.length; // default lot
      for (let i = this.lots.length - 1; i >= 0; i--) {
        const l = this.lots[i];
        if (x >= l.x0 && x < l.x1 && z >= l.z0 && z < l.z1) { li = i; break; }
      }
      lotOf[z * W + x] = li;
    }
    const lots = [...this.lots, this.defLot];
    for (const r of mergeRects(lotOf, W, H, (v) => v >= 0)) {
      const l = lots[r.v];
      if (l.open) { this.clip(r.x0, r.z0, r.x1, r.z1); continue; }
      this.box(r.x0, r.z0, r.x1, r.z1, this.base, l.h, l.mat || 'plaster', l.tint, { pen: l.pen || 3.2, tag: 'bld' });
      this.box(r.x0, r.z0, r.x1, r.z1, l.h, l.h + 0.02, l.roofMat || 'rooftile', l.roof || 0xc8683f, { flags: F_DECOR, tag: 'roof' });
      this.clip(r.x0, r.z0, r.x1, r.z1, l.h, 40); // nobody walks on the skyline
    }
    // exposed wall segments
    this.segs = [];
    const scan = (horiz) => {
      const A = horiz ? H : W, B = horiz ? W : H;
      for (let k = 0; k <= A; k++) for (const sgn of [1, -1]) {
        let cur = null;
        for (let j = 0; j <= B; j++) {
          let lot = -1, fy = 0;
          if (j < B) {
            const wallC = horiz ? [j, sgn > 0 ? k - 1 : k] : [sgn > 0 ? k - 1 : k, j];
            const walkC = horiz ? [j, sgn > 0 ? k : k - 1] : [sgn > 0 ? k : k - 1, j];
            const wv = at(...walkC);
            if (at(...wallC) === -1 && wv >= 0) { lot = lotOf[wallC[1] * W + wallC[0]]; fy = this.areas[wv].y; }
          }
          if (cur && (cur.lot !== lot || Math.abs(cur.y - fy) > 0.01)) { cur.b = j; this.segs.push(cur); cur = null; }
          if (!cur && lot >= 0) cur = { horiz, k, a: j, b: j, sgn, lot, y: fy };
        }
      }
    };
    scan(true); scan(false);
    for (const s of this.segs) {
      const l = lots[s.lot];
      if (l.open) { if (l.parapet) this.segBox(s, 0, s.b - s.a, s.y, s.y + l.parapet, 0.35, l.pMat || 'stone', l.pTint || 0xd8cdb8, { flags: F_ALL }); continue; }
      const f = this.facades && this.facades[l.style || 'none'];
      if (f) f(this, s, l, s.b - s.a);
    }
  }

  /** Box glued to a wall segment: u along the wall, y up, d out from the wall. */
  segBox(s, u0, u1, y0, y1, d, mat, tint, o = {}) {
    const inn = o.inn || 0;
    const a = s.a + u0, b = s.a + u1;
    const p0 = s.k + s.sgn * inn, p1 = s.k + s.sgn * d;
    const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
    const q = { flags: d < 0.11 ? F_DRAW : F_DECOR, ...o };
    return s.horiz ? this.box(a, lo, b, hi, y0, y1, mat, tint, q) : this.box(lo, a, hi, b, y0, y1, mat, tint, q);
  }
  segPos(s, u, d) { return s.horiz ? [s.a + u, s.k + s.sgn * d] : [s.k + s.sgn * d, s.a + u]; }
  segN(s) { return s.horiz ? [0, s.sgn] : [s.sgn, 0]; }

  finish() {
    const [W, H] = this.size;
    this.bounds = { x0: 0, z0: 0, x1: W, z1: H };
    this.world = new World(this.solids, this.bounds);
    return this;
  }
}

/** Greedy rectangle merge over a labelled grid. */
export function mergeRects(grid, W, H, ok) {
  const done = new Uint8Array(W * H), out = [];
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    const i = z * W + x, v = grid[i];
    if (done[i] || !ok(v)) continue;
    let x1 = x + 1;
    while (x1 < W && grid[z * W + x1] === v && !done[z * W + x1]) x1++;
    let z1 = z + 1;
    outer: while (z1 < H) {
      for (let q = x; q < x1; q++) if (grid[z1 * W + q] !== v || done[z1 * W + q]) break outer;
      z1++;
    }
    for (let a = z; a < z1; a++) for (let b = x; b < x1; b++) done[a * W + b] = 1;
    out.push({ x0: x, z0: z, x1, z1, v });
  }
  return out;
}

export { F_ALL, F_COL, F_SHOT, F_SIGHT, F_DRAW, F_BAKE, F_DECOR };
