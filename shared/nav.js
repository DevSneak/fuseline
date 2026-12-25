// Navigation grid built from the collision world, plus A* and cover/hold analysis for bots.

import { F_COL, F_SIGHT } from './world.js';

const CS = 0.5;
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

export class Nav {
  constructor(map) {
    this.map = map;
    this.world = map.world;
    const [W, H] = map.size;
    this.w = Math.round(W / CS); this.h = Math.round(H / CS);
    this.first = new Int32Array(this.w * this.h).fill(-1); // first node of a column
    this.nx = []; this.nz = []; this.ny = []; this.next = []; this.col = [];
    this._build();
  }

  _build() {
    const wd = this.world;
    const tops = new Set();
    for (let cz = 0; cz < this.h; cz++) for (let cx = 0; cx < this.w; cx++) {
      const x = (cx + 0.5) * CS, z = (cz + 0.5) * CS;
      tops.clear();
      wd._each(x, z, 0.12, (s) => { if (s.flags & F_COL) { const t = s.ax * x + s.az * z + s.c; if (t > -2 && t < 6) tops.add(Math.round(t * 1000) / 1000); } });
      for (const t of [...tops].sort((a, b) => a - b)) {
        const g = wd.groundAt(x, z, t, 0.02, 0.12);
        if (Math.abs(g - t) > 0.03) continue;
        // room to stand?
        const p = { x, z, cx: 0, cz: 0, onHit: null };
        wd.pushOut(p, t, 1.75, 0.36, 0.46);
        if (Math.hypot(p.x - x, p.z - z) > 0.27) continue;
        const ceil = wd.ceilAt(p.x, p.z, t + 0.5, 0.3);
        if (ceil < t + 1.8) continue;
        const id = this.nx.length;
        this.nx.push(p.x); this.nz.push(p.z); this.ny.push(t);
        this.next.push(this.first[cz * this.w + cx]); this.col.push(cz * this.w + cx);
        this.first[cz * this.w + cx] = id;
      }
    }
    const n = (this.n = this.nx.length);
    // edges
    this.eStart = new Int32Array(n + 1); const to = [], cost = [], drop = [];
    for (let i = 0; i < n; i++) {
      this.eStart[i] = to.length;
      const cx = this.col[i] % this.w, cz = (this.col[i] / this.w) | 0;
      for (const [dx, dz, c] of NB) {
        const ax = cx + dx, az = cz + dz;
        if (ax < 0 || az < 0 || ax >= this.w || az >= this.h) continue;
        for (let j = this.first[az * this.w + ax]; j >= 0; j = this.next[j]) {
          const dy = this.ny[j] - this.ny[i];
          if (dy > 0.46) {
            continue;
          }
          if (dy < -0.46) {
            // drop down: allowed one way from ledges with clear space
            if (dy < -3.2 || c > 1) continue;
            if (wd.inside(this.nx[j], this.ny[i] + 0.6, this.nz[j]) || wd.inside((this.nx[i] + this.nx[j]) / 2, this.ny[i] + 0.7, (this.nz[i] + this.nz[j]) / 2)) continue;
            to.push(j); cost.push(c * CS + 1.5); drop.push(1);
            continue;
          }
          if (c > 1) { // no corner cutting
            if (!this._near(cx + dx, cz, this.ny[i]) || !this._near(cx, cz + dz, this.ny[i])) continue;
          }
          to.push(j); cost.push(c * CS); drop.push(0);
        }
      }
    }
    this.eStart[n] = to.length;
    this.eTo = Int32Array.from(to); this.eCost = Float32Array.from(cost); this.eDrop = Uint8Array.from(drop);
    // wall proximity cost so paths stay off the walls
    this.tight = new Float32Array(n);
    for (let i = 0; i < n; i++) if (this.eStart[i + 1] - this.eStart[i] < 8) this.tight[i] = 0.7;
    // reachability from both spawns
    this.reach = new Uint8Array(n);
    const q = [];
    for (const t of ['atk', 'def']) for (const s of this.map.spawns[t]) { const k = this.nearest(s[0], s[1], s[2]); if (k >= 0 && !this.reach[k]) { this.reach[k] = 1; q.push(k); } }
    while (q.length) { const i = q.pop(); for (let e = this.eStart[i]; e < this.eStart[i + 1]; e++) { const j = this.eTo[e]; if (!this.reach[j]) { this.reach[j] = 1; q.push(j); } } }
    this.ready = true;
    this.g = new Float32Array(n); this.from = new Int32Array(n); this.seen = new Uint32Array(n); this.tag = 0;
    this.danger = null;
    this.good = []; for (let i = 0; i < n; i++) if (this.reach[i]) this.good.push(i);
  }

  _near(cx, cz, y) {
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return false;
    for (let j = this.first[cz * this.w + cx]; j >= 0; j = this.next[j]) if (Math.abs(this.ny[j] - y) < 0.47) return true;
    return false;
  }

  nearest(x, y, z, maxR = 5) {
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    let best = -1, bd = Infinity;
    const R = Math.ceil(maxR / CS);
    for (let r = 0; r <= R; r++) {
      for (let a = cz - r; a <= cz + r; a++) for (let b = cx - r; b <= cx + r; b++) {
        if (Math.max(Math.abs(a - cz), Math.abs(b - cx)) !== r || a < 0 || b < 0 || a >= this.h || b >= this.w) continue;
        for (let j = this.first[a * this.w + b]; j >= 0; j = this.next[j]) {
          if (this.ready && !this.reach[j]) continue;
          const dy = Math.abs(this.ny[j] - y);
          const d = Math.hypot(this.nx[j] - x, this.nz[j] - z) + dy * 2;
          if (d < bd) { bd = d; best = j; }
        }
      }
      if (best >= 0 && bd < r * CS) break;
    }
    return best;
  }

  /** A*. extra(node) adds cost. Returns array of node ids or null. */
  path(a, b, extra) {
    if (a < 0 || b < 0) return null;
    if (++this.tag === 0xffffffff) { this.seen.fill(0); this.tag = 1; }
    const { g, from, seen, tag } = this;
    const heapN = [], heapF = [];
    const tx = this.nx[b], tz = this.nz[b], ty = this.ny[b];
    const hf = (i) => Math.hypot(this.nx[i] - tx, this.nz[i] - tz) + Math.abs(this.ny[i] - ty) * 0.2;
    const push = (n, f) => { let i = heapN.length; heapN.push(n); heapF.push(f); while (i) { const p = (i - 1) >> 1; if (heapF[p] <= f) break; heapF[i] = heapF[p]; heapN[i] = heapN[p]; i = p; } heapF[i] = f; heapN[i] = n; };
    const pop = () => {
      const top = heapN[0], f = heapF.pop(), n = heapN.pop();
      if (heapN.length) { let i = 0; const L = heapN.length; for (;;) { let c = i * 2 + 1; if (c >= L) break; if (c + 1 < L && heapF[c + 1] < heapF[c]) c++; if (heapF[c] >= f) break; heapF[i] = heapF[c]; heapN[i] = heapN[c]; i = c; } heapF[i] = f; heapN[i] = n; }
      return top;
    };
    g[a] = 0; from[a] = -1; seen[a] = tag; push(a, hf(a));
    const closed = this._closed || (this._closed = new Uint32Array(this.n));
    let guard = 0;
    while (heapN.length && guard++ < 60000) {
      const i = pop();
      if (closed[i] === tag) continue;
      closed[i] = tag;
      if (i === b) { const out = []; for (let k = b; k >= 0; k = from[k]) out.push(k); return out.reverse(); }
      for (let e = this.eStart[i]; e < this.eStart[i + 1]; e++) {
        const j = this.eTo[e];
        if (closed[j] === tag) continue;
        const c = g[i] + this.eCost[e] + this.tight[j] * 0.5 + (extra ? extra(j) : 0);
        if (seen[j] !== tag || c < g[j]) { seen[j] = tag; g[j] = c; from[j] = i; push(j, c + hf(j)); }
      }
    }
    return null;
  }

  pathLen(p) { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(this.nx[p[i]] - this.nx[p[i - 1]], this.nz[p[i]] - this.nz[p[i - 1]]); return l; }

  /** Can a bot walk straight between two points without leaving the grid? */
  straight(x0, y0, z0, x1, y1, z1) {
    const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.3);
    let y = y0;
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
      if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return false;
      let ok = false;
      for (let j = this.first[cz * this.w + cx]; j >= 0; j = this.next[j]) if (Math.abs(this.ny[j] - y) < 0.5) { ok = true; y = this.ny[j]; break; }
      if (!ok) return false;
    }
    return Math.abs(y - y1) < 0.8;
  }

  /** Turn a node path into a short list of corner points. */
  smooth(p) {
    const out = [];
    let i = 0;
    while (i < p.length - 1) {
      let k = i + 1;
      for (let j = Math.min(p.length - 1, i + 44); j > i + 1; j -= j - i > 12 ? 4 : 1) {
        if (this.straight(this.nx[p[i]], this.ny[p[i]], this.nz[p[i]], this.nx[p[j]], this.ny[p[j]], this.nz[p[j]])) { k = j; break; }
      }
      out.push([this.nx[p[k]], this.ny[p[k]], this.nz[p[k]]]);
      i = k;
    }
    return out;
  }

  randomNode(rand = Math.random) { return this.good[(rand() * this.good.length) | 0]; }

  /**
   * Score defensive positions around a point: spots that can see one or two of the
   * `watch` points, sit next to cover and are not exposed to everything.
   */
  holds(cx, cy, cz, watch, rad = 15, count = 14) {
    const wd = this.world, list = [];
    for (const i of this.good) {
      const x = this.nx[i], y = this.ny[i], z = this.nz[i];
      const d = Math.hypot(x - cx, z - cz);
      if (d > rad || Math.abs(y - cy) > 2.6 || ((this.col[i] % this.w) + ((this.col[i] / this.w) | 0) * 2) % 5) continue;
      let seen = 0, look = null, bd = 0;
      for (const w of watch) {
        const wy = this._yAt(w[0], w[1]) + 1.4, dd = Math.hypot(w[0] - x, w[1] - z);
        if (dd < 4.5 || dd > 34) continue;
        if (wd.clear(x, y + 1.55, z, w[0], wy, w[1], F_SIGHT)) { seen++; if (!look || dd > bd) { look = [w[0], wy, w[1]]; bd = dd; } }
      }
      if (!seen) continue;
      let cover = 0;
      const dx = (look[0] - x) / bd, dz = (look[2] - z) / bd;
      for (const s of [-1, 1]) if (!wd.clear(x - dz * 0.9 * s, y + 0.9, z + dx * 0.9 * s, x - dz * 0.9 * s + dx * 1.6, y + 0.9, z + dx * 0.9 * s + dz * 1.6, F_COL)) cover += 1;
      let open = 0;
      for (let a = 0; a < 8; a++) { const an = (a * Math.PI) / 4; if (wd.clear(x, y + 1.2, z, x + Math.cos(an) * 5, y + 1.2, z + Math.sin(an) * 5, F_SIGHT)) open++; }
      const score = cover * 2.4 + (seen === 1 ? 1.2 : seen === 2 ? 0.8 : 0) - open * 0.32 - Math.abs(bd - 15) * 0.05 - d * 0.03;
      list.push({ i, x, y, z, look, score, d });
    }
    list.sort((a, b) => b.score - a.score);
    const out = [];
    for (const h of list) { if (out.every((o) => Math.hypot(o.x - h.x, o.z - h.z) > 2.6)) out.push(h); if (out.length >= count) break; }
    return out;
  }
  _yAt(x, z) { const n = this.nearest(x, 0.8, z, 2); return n >= 0 ? this.ny[n] : 0; }
}
