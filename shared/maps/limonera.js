// LIMONERA - a sunny lemon-harbour town. Two sites (A: Press Court, B: Grove), fountain mid.

import { MapBuilder, shade, F_ALL, F_COL, F_SHOT, F_DRAW, F_BAKE, F_DECOR } from './builder.js';

const OCHRE = 0xf3c56b, PEACH = 0xf2a77e, WHITE = 0xf8f0e1, ROSE = 0xe8958a, SKY = 0xbcdadd, SAND = 0xeed9ac;
const TEAL = 0x2c8f8b, BLUE = 0x4377b0, GREEN = 0x5d8f4e, WOOD = 0xb98452, LEMON = 0xffd84a;
const CREAM = 0xfff7e8;

function windowUnit(b, s, u, y, shut, R) {
  const w = 0.92, h = 1.35;
  b.segBox(s, u - w / 2 - 0.1, u + w / 2 + 0.1, y - 0.1, y + h + 0.1, 0.05, 'trim', CREAM);
  b.segBox(s, u - w / 2, u + w / 2, y, y + h, 0.065, 'glass', 0x3f6b86);
  b.segBox(s, u - w / 2 - 0.18, u + w / 2 + 0.18, y - 0.18, y - 0.1, 0.2, 'stone', 0xe6dcc6);
  if (R() < 0.75) {
    b.segBox(s, u - w / 2 - 0.62, u - w / 2 - 0.12, y - 0.04, y + h + 0.04, 0.08, 'planks', shut);
    b.segBox(s, u + w / 2 + 0.12, u + w / 2 + 0.62, y - 0.04, y + h + 0.04, 0.08, 'planks', shut);
  }
  if (R() < 0.3) {
    b.segBox(s, u - w / 2, u + w / 2, y - 0.1, y + 0.1, 0.32, 'planks', WOOD, { inn: 0.06 });
    const [px, pz] = b.segPos(s, u, 0.2);
    b.props.push({ t: 'bush', x: px, z: pz, y: y + 0.12, s: 0.27, seed: (R() * 1e6) | 0, flower: 1 });
  }
}

function doorUnit(b, s, u, y, tint, R, awn) {
  b.segBox(s, u - 0.68, u + 0.68, y, y + 2.36, 0.07, 'stone', 0xe3d6bd);
  b.segBox(s, u - 0.52, u + 0.52, y, y + 2.2, 0.1, 'planks', tint);
  b.segBox(s, u + 0.34, u + 0.42, y + 0.98, y + 1.08, 0.16, 'metal', 0xd8b45a);
  b.segBox(s, u - 0.75, u + 0.75, y, y + 0.09, 0.32, 'stone', 0xd9ccb2);
  if (awn) {
    const [cx, cz] = b.segPos(s, u, 0.02), [nx, nz] = b.segN(s);
    b.awning(cx, cz, nx, nz, 2, 0.95, y + 2.85, awn);
  }
}

function coast(b, s, l, L) {
  const R = b.rand, y = s.y;
  b.segBox(s, 0, L, y, y + 0.42, 0.045, 'stone', 0xcfc0a5);
  b.segBox(s, 0, L, l.h - 0.42, l.h - 0.24, 0.1, 'trim', CREAM);
  b.segBox(s, 0, L, l.h - 0.14, l.h + 0.05, 0.46, 'rooftile', l.roof || 0xc8683f);
  if (L < 2 || l.plain) return;
  const shut = l.shut || TEAL;
  const n = Math.floor((L - 0.6) / 2.7);
  for (const fy of l.h > 8.2 ? [3.35, 5.95] : [3.45]) {
    if (y + fy + 1.7 > l.h - 0.4) continue;
    for (let i = 0; i < n; i++) if (R() > 0.12) windowUnit(b, s, (L * (i + 0.5)) / n, y + fy, shut, R);
  }
  const m = Math.floor(L / 3.9);
  for (let i = 0; i < m; i++) {
    const u = (L * (i + 0.5)) / m + (R() - 0.5) * 0.5, k = R();
    if (k < 0.36) doorUnit(b, s, u, y, [shut, WOOD, 0x9c4a3a, GREEN][(R() * 4) | 0], R, R() < 0.55 ? [0xf4f0e4, LEMON, ROSE, 0x7fc4bd][(R() * 4) | 0] : 0);
    else if (k < 0.52) {
      b.segBox(s, u - 0.55, u + 0.55, y + 1.05, y + 1.95, 0.05, 'trim', CREAM);
      b.segBox(s, u - 0.45, u + 0.45, y + 1.15, y + 1.85, 0.065, 'glass', 0x35556a);
      for (let q = -1; q <= 1; q++) b.segBox(s, u + q * 0.26 - 0.015, u + q * 0.26 + 0.015, y + 1.1, y + 1.9, 0.12, 'metal', 0x3a3d42, { inn: 0.08 });
    } else if (k < 0.66) {
      const t = [0x2c8f8b, 0x3e6ea8, 0xd98a3a][(R() * 3) | 0];
      b.segBox(s, u - 0.6, u + 0.6, y + 1.1, y + 1.9, 0.03, 'checker', t);
      b.segBox(s, u - 0.66, u + 0.66, y + 1.04, y + 1.1, 0.05, 'trim', CREAM);
      b.segBox(s, u - 0.66, u + 0.66, y + 1.9, y + 1.96, 0.05, 'trim', CREAM);
    } else if (k < 0.78) {
      b.segBox(s, u - 0.05, u + 0.05, y, l.h - 0.3, 0.13, 'metal', 0x8f9a97, { inn: 0.03 });
    }
  }
  // wall lanterns
  if (L > 7 && R() < 0.7) {
    const u = L * (0.3 + R() * 0.4), [px, pz] = b.segPos(s, u, 0.34);
    b.segBox(s, u - 0.03, u + 0.03, y + 3.02, y + 3.08, 0.36, 'metal', 0x30333a);
    b.box(px - 0.1, pz - 0.1, px + 0.1, pz + 0.1, y + 2.7, y + 3.0, 'trim', 0xffe2a0, { flags: F_DRAW, glow: 0.8 });
    b.box(px - 0.13, pz - 0.13, px + 0.13, pz + 0.13, y + 3.0, y + 3.05, 'metal', 0x30333a, { flags: F_DRAW });
  }
}

export function build() {
  const b = new MapBuilder({
    id: 'limonera', name: 'LIMONERA', size: [76, 68], seed: 1123,
    blurb: 'Lemon-harbour town. Tight lanes, open courts, a wide sunny plaza in the middle.',
    sun: { dir: [-0.52, 0.74, 0.42], color: [1.0, 0.9, 0.74], power: 3.1 },
    sky: { top: [0.2, 0.46, 0.86], hor: [0.78, 0.9, 0.96], ground: [0.62, 0.55, 0.42], power: 0.95 },
    fog: { color: 0xcfe6ee, near: 45, far: 210 }, ambience: 'harbour', backdrop: 'sea',
    facades: { coast },
    defLot: { h: 8, tint: SAND, style: 'coast' },
    defFloor: { mat: 'paver', tint: 0xe6d8bd },
  });

  // ---- walkable areas ------------------------------------------------------
  b.area(30, 58, 46, 66, 0, { mat: 'planks', tint: 0xcfa87c });
  b.area(8, 52, 68, 58, 0);
  // west / A
  b.area(6, 42, 18, 52, 0, { mat: 'sand', tint: 0xf0dcae });
  b.area(6, 28, 11, 42, 0);
  b.area(18, 45, 24, 49, 0, { mat: 'checker', tint: 0xe9d9c2 });
  b.area(20, 34, 24, 45, 0, { mat: 'checker', tint: 0xe9d9c2 });
  b.area(20, 28, 24, 34, 0);
  b.area(24, 29, 30, 33, 0);
  b.area(6, 10, 27, 28, 0, { mat: 'stone', tint: 0xefe1c4 });
  // mid
  b.area(33, 46, 43, 52, 0);
  b.area(30, 26, 46, 34, 1.2, { mat: 'stone', tint: 0xf1e6cf });
  b.area(26, 34, 48, 46, 1.2, { mat: 'stone', tint: 0xf1e6cf });
  b.area(35, 14, 41, 26, 1.2, { mat: 'checker', tint: 0xf0e0c4 });
  // east / B
  b.area(58, 42, 70, 52, 0);
  b.area(64, 26, 70, 42, 0);
  b.area(50, 34, 54, 52, 0);
  b.area(50, 26, 54, 34, 1.2);
  b.area(46, 30, 50, 34, 1.2);
  b.area(49, 8, 70, 26, 1.2, { mat: 'stone', tint: 0xefe3cb });
  // defenders
  b.area(29, 2, 47, 14, 1.2, { mat: 'paver', tint: 0xefe5cf });
  b.area(18, 3, 29, 7, 1.2);
  b.area(18, 7, 22, 10, 0);
  b.area(9, 3, 18, 7, 1.2);
  b.area(9, 7, 16, 12, 2.2, { mat: 'planks', tint: 0xd6ab7a });
  b.area(47, 3, 58, 8, 1.2);
  b.area(41, 18, 49, 22, 1.2, { mat: 'checker', tint: 0xf0e0c4 });

  // ---- buildings -----------------------------------------------------------
  const lot = (x0, z0, x1, z1, h, tint, shut, roof, o = {}) => b.lot(x0, z0, x1, z1, { h, tint, shut, roof, style: 'coast', ...o });
  lot(0, 0, 76, 3, 9, WHITE, BLUE, 0xc8683f);
  lot(0, 0, 6, 30, 8.6, ROSE, GREEN, 0xb85c3a);
  lot(0, 30, 6, 52, 7.6, WHITE, BLUE, 0xc8683f);
  lot(0, 52, 30, 68, 7, OCHRE, TEAL, 0xb85c3a);
  lot(11, 28, 20, 42, 8.4, PEACH, TEAL, 0xc8683f);
  lot(11, 42, 34, 52, 7.4, SAND, BLUE, 0xb85c3a);
  lot(24, 33, 34, 52, 9, WHITE, BLUE, 0xc8683f);
  lot(24, 14, 35, 29, 8.6, OCHRE, GREEN, 0xb85c3a);
  lot(0, 0, 9, 10, 8.6, ROSE, GREEN, 0xb85c3a);
  lot(16, 7, 35, 14, 7.6, WHITE, TEAL, 0xc8683f);
  lot(41, 8, 49, 18, 10.5, WHITE, BLUE, 0x3f8f9a);
  lot(41, 22, 50, 30, 8.2, PEACH, TEAL, 0xc8683f);
  lot(42, 34, 50, 52, 9, SKY, 0xd9764a, 0xb85c3a);
  lot(54, 26, 64, 42, 8.2, OCHRE, BLUE, 0xc8683f);
  lot(54, 42, 58, 52, 7.4, ROSE, TEAL, 0xb85c3a);
  lot(58, 0, 76, 8, 8.4, PEACH, GREEN, 0xc8683f);
  lot(70, 0, 76, 40, 8.8, WHITE, TEAL, 0xb85c3a);
  lot(70, 40, 76, 68, 7.4, OCHRE, BLUE, 0xc8683f);
  lot(46, 58, 76, 68, 7.2, SKY, 0xd9764a, 0xb85c3a);
  b.lot(28, 66, 48, 68, { open: true, parapet: 0.95, h: 0 });

  b.carve();

  // ---- height changes ------------------------------------------------------
  const ST = { mat: 'stone', tint: 0xe9dcc2 };
  b.stairs(24, 29, 30, 33, 0, 1.2, 'e', ST);
  b.stairs(33, 46, 43, 49, 0, 1.2, 'n', ST);
  b.stairs(50, 34, 54, 37, 0, 1.2, 'n', ST);
  b.slope(64, 26, 70, 31, 0, 1.2, 'n', { mat: 'paver', tint: 0xe6d8bd });
  b.stairs(18, 7, 22, 10, 0, 1.2, 'n', ST);
  b.stairs(14.6, 3, 18, 7, 1.2, 2.2, 'w', ST);
  b.box(9, 3, 14.6, 7, 1.2, 2.2, 'planks', 0xd6ab7a);

  // ---- A site: Press Court -------------------------------------------------
  b.site('A', 'PRESS COURT', 11, 14, 20.5, 23.5, 0);
  // the old lemon press
  b.cyl(21.6, 17.4, 1.7, 0, 0.8, 'stone', 0xd8cbb0, { sides: 12, pen: 6 });
  b.cyl(21.6, 17.4, 1.15, 0.8, 2.3, 'stone', 0xc9bb9f, { sides: 12, pen: 6 });
  b.cyl(21.6, 17.4, 0.16, 2.3, 3.6, 'planks', 0x8d6a4a, { sides: 6, flags: F_DECOR });
  b.rbox(21.6, 17.4, 5.2, 0.24, 0.5, 2.72, 2.96, 'planks', 0x9a7450, { flags: F_DECOR });
  b.crate(12.2, 21.2, 1.15, { rot: 0.1, tint: LEMON }); b.crate(13.45, 21.35, 1.15, { rot: -0.06 });
  b.crate(12.8, 21.25, 1.1, { y: 1.15, rot: 0.2 });
  b.crate(16.4, 15.1, 1.9, { h: 1.95, rot: 0.12, tint: 0xcf9f63 });
  b.crate(15.0, 15.4, 1.1, { rot: 0.4, tint: LEMON });
  b.box(6, 18.6, 9.4, 19.2, 0, 1.15, 'stone', 0xe2d4b8);
  b.box(5.98, 18.55, 9.5, 19.25, 1.15, 1.25, 'trim', CREAM);
  b.planter(23.6, 22.2, 24.6, 26, 0, 1.0);
  b.crate(25.7, 13, 1.3, { h: 1.3, rot: 0.05 }); b.crate(25.8, 14.3, 1.1, { rot: -0.1, tint: LEMON });
  b.barrel(7, 25.8); b.barrel(7.7, 26.2, { tint: 0xc9553d }); b.barrel(7.1, 26.7, { tint: 0x3f7f86 });
  b.tree(17.6, 25.6, 0, { s: 1.7, h: 2.4 });
  b.planter(16.6, 24.8, 18.6, 26.4, 0, 0.55);
  // perch railing and jump-down gap
  b.box(9, 11.78, 12.2, 12, 2.2, 3.15, 'planks', 0xc99a68);
  b.box(13.8, 11.78, 16, 12, 2.2, 3.15, 'planks', 0xc99a68);
  b.box(15.78, 7, 16, 12, 2.2, 3.15, 'planks', 0xc99a68, { });
  b.crate(10, 8.2, 1.1, { y: 2.2, rot: 0.2 });
  for (const [x, z] of [[9.4, 11.6], [15.6, 11.6]]) b.box(x - 0.1, z - 0.1, x + 0.1, z + 0.1, 3.1, 4.7, 'planks', 0x9a7450, { flags: F_DECOR });
  b.box(9, 7, 16, 12.3, 4.7, 4.82, 'fabric', 0xf4efe2, { flags: F_DECOR });

  // ---- crossing / cellar / pantry -----------------------------------------
  b.box(20, 34.02, 24, 45, 2.95, 3.4, 'planks', 0xa67c55, { pen: 4 });
  b.box(18.1, 45, 24, 49, 2.95, 3.4, 'planks', 0xa67c55, { pen: 4 });
  for (const z of [36, 38.5, 41, 43.5]) b.box(20, z, 24, z + 0.22, 2.7, 2.95, 'planks', 0x7d5a3c, { flags: F_DECOR });
  b.lamp(22, 2.78, 39.6, 0xffc070, 9); b.lamp(21, 2.78, 47, 0xffc070, 8);
  b.wall(20, 33.7, 24, 34, 0, 7.6, 'plaster', PEACH, [{ a: 0.7, b: 3.3, y1: 2.6 }]);
  b.wall(18, 45, 18.3, 49, 0, 7.4, 'plaster', SAND, [{ a: 0.6, b: 3.4, y1: 2.6 }]);
  b.barrel(23.4, 42.4, { tint: 0x9a6a42, r: 0.42, h: 1.1 }); b.barrel(23.5, 41.4, { tint: 0x9a6a42, r: 0.42, h: 1.1 }); b.barrel(23.5, 41.9, { y: 1.1, tint: 0x9a6a42, r: 0.42, h: 0.9 });
  b.crate(20.7, 35.2, 1.05, { rot: 0.1 });
  b.box(24.1, 29, 29.9, 33, 4.4, 4.9, 'planks', 0xa67c55, { pen: 4 });
  b.wall(24, 29, 24.3, 33, 0, 8.4, 'plaster', OCHRE, [{ a: 0.5, b: 3.5, y1: 2.7 }]);
  b.wall(29.7, 29, 30, 33, 1.2, 8.4, 'plaster', OCHRE, [{ a: 0.5, b: 3.5, y1: 3.9 }]);
  b.lamp(27, 4.2, 31, 0xffc070, 8);

  // ---- boatyard and net lane ----------------------------------------------
  const hull = (x, z, a, t) => {
    b.rbox(x, z, 1.7, 3.2, a, 0.35, 1.25, 'planks', t, { pen: 1.2 });
    const c = Math.cos(a), s = Math.sin(a), pt = (px, pz) => [x + px * c - pz * s, z + px * s + pz * c];
    b.add([pt(-0.85, 1.6), pt(0.85, 1.6), pt(0, 3.1)], 0.35, 1.35, { mat: 'planks', tint: t, pen: 1.2 });
    b.rbox(x, z, 1.4, 2.8, a, 1.25, 1.27, 'planks', 0x7d5a3c, { flags: F_DRAW });
    b.rbox(x, z, 1.9, 0.2, a, 0, 0.35, 'planks', 0x7d5a3c);
  };
  hull(11.6, 46.2, 0.5, 0x3f7fa8); hull(15.4, 43.9, 1.4, 0xd9764a);
  b.crate(7, 51, 1.15, { rot: 0.05 }); b.crate(8.2, 51.1, 1.15, { rot: -0.1, tint: LEMON }); b.crate(7.5, 51, 1.1, { y: 1.15 });
  b.crate(10.2, 34.4, 1.2, { rot: 0.06, h: 1.2 }); b.crate(10.1, 33.1, 1.1, { rot: -0.1, tint: LEMON });
  b.box(6, 38, 6.9, 40.4, 0, 1.1, 'planks', WOOD, { pen: 1 });
  b.box(6, 28, 11, 28.35, 3.1, 4.1, 'plaster', PEACH); b.box(6, 27.95, 11, 28.4, 4.1, 4.25, 'rooftile', 0xc8683f, { flags: F_DECOR });
  b.box(6, 28, 6.6, 28.35, 0, 3.1, 'plaster', PEACH); b.box(10.4, 28, 11, 28.35, 0, 3.1, 'plaster', PEACH);

  // ---- mid: fountain square -----------------------------------------------
  b.cyl(38, 34.2, 2.5, 1.2, 1.85, 'stone', 0xe5d9c0, { sides: 12, pen: 6 });
  b.cyl(38, 34.2, 2.15, 1.85, 1.87, 'glass', 0x58b7c9, { sides: 12, flags: F_DRAW });
  b.cyl(38, 34.2, 0.62, 1.2, 3.5, 'stone', 0xdccfb4, { sides: 8, pen: 6 });
  b.cyl(38, 34.2, 1.2, 3.3, 3.55, 'stone', 0xe5d9c0, { sides: 12, pen: 6 });
  b.cyl(38, 34.2, 0.35, 3.55, 4.5, 'stone', 0xdccfb4, { sides: 8 });
  b.props.push({ t: 'fountain', x: 38, y: 1.87, z: 34.2, r: 2.1, top: 4.5 });
  const stall = (x, z, w, l, y, cloth, goods) => {
    b.box(x, z, x + w, z + l, y, y + 1.05, 'planks', WOOD, { pen: 1 });
    b.box(x + 0.06, z + 0.06, x + w - 0.06, z + l - 0.06, y + 1.05, y + 1.17, 'grass', goods, { flags: F_DECOR });
    for (const [px, pz] of [[x + 0.06, z + 0.06], [x + w - 0.06, z + 0.06], [x + 0.06, z + l - 0.06], [x + w - 0.06, z + l - 0.06]]) b.box(px - 0.05, pz - 0.05, px + 0.05, pz + 0.05, y + 1.05, y + 2.5, 'planks', 0x8d6a4a, { flags: F_DECOR });
    b.box(x - 0.3, z - 0.3, x + w + 0.3, z + l + 0.3, y + 2.5, y + 2.58, 'fabric', cloth, { flags: F_DECOR });
  };
  stall(29.6, 36.2, 1.5, 3, 1.2, 0xf6c94a, LEMON); stall(43.2, 28.2, 1.5, 2.8, 1.2, 0x7fc4bd, 0xd9764a); stall(45.2, 41.4, 1.5, 2.8, 1.2, 0xf4f0e4, 0x8fb45a);
  // plaza cover: two tree islands and low benches so the open square has stepping stones
  b.planter(31.2, 42, 34, 43.2, 1.2, 0.95); b.box(41.4, 41.2, 43.8, 41.8, 1.2, 2.2, 'stone', 0xe2d4b8); b.box(41.35, 41.15, 43.85, 41.85, 2.2, 2.3, 'trim', CREAM);
  b.cyl(28.2, 43.6, 1.05, 1.2, 1.8, 'stone', 0xe5d9c0, { sides: 8 }); b.tree(28.2, 43.6, 1.75, { s: 1.7, h: 2.5 });
  b.barrel(26.7, 34.8, { y: 1.2 }); b.barrel(26.7, 35.6, { y: 1.2, tint: 0xc9553d });
  b.crate(44.6, 35.4, 1.3, { y: 1.2, rot: 0.1 }); b.crate(44.7, 36.8, 1.1, { y: 1.2, rot: -0.1, tint: LEMON });
  b.crate(32, 27.2, 1.2, { y: 1.2, rot: 0.08 });
  // arcade: roof on pillars
  b.box(35, 14, 41, 25.4, 4.5, 4.95, 'plaster', WHITE, { pen: 4 });
  b.box(34.9, 13.9, 41.1, 25.5, 4.95, 5.05, 'rooftile', 0x3f8f9a, { flags: F_DECOR });
  for (const z of [16.2, 22.6, 25]) for (const x of [35.35, 40.65]) {
    b.box(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 1.2, 4.5, 'plaster', WHITE);
    b.box(x - 0.42, z - 0.42, x + 0.42, z + 0.42, 4.0, 4.15, 'trim', CREAM, { flags: F_DECOR });
  }
  b.box(36.9, 19.2, 39.1, 19.9, 1.2, 2.3, 'stone', 0xe2d4b8);
  b.lamp(38, 4.3, 17.4, 0xffd9a0, 6);

  // ---- B site: Grove -------------------------------------------------------
  b.site('B', 'GROVE', 55, 11.5, 65, 20.5, 1.2);
  b.cyl(60.4, 16.2, 2.0, 1.2, 2.25, 'stone', 0xe5d9c0, { sides: 6, pen: 6 });
  b.cyl(60.4, 16.2, 1.75, 2.25, 2.29, 'grass', 0x8a6a45, { sides: 6, flags: F_DECOR });
  b.tree(60.4, 16.2, 2.25, { s: 2.3, h: 2.2 });
  b.crate(56.2, 20.8, 1.9, { y: 1.2, h: 1.95, rot: 0.07, tint: 0xcf9f63 }); b.crate(57.8, 21.1, 1.15, { y: 1.2, rot: 0.25, tint: LEMON });
  b.crate(67.6, 13.4, 1.8, { y: 1.2, h: 1.9, rot: -0.08 }); b.crate(66.1, 13.6, 1.1, { y: 1.2, rot: 0.3, tint: LEMON });
  b.box(52.6, 12.4, 53.2, 16.6, 1.2, 2.35, 'stone', 0xe2d4b8); b.box(52.55, 12.35, 53.25, 16.65, 2.35, 2.45, 'trim', CREAM);
  // juice kiosk
  b.box(66.4, 20.6, 69.4, 23, 1.2, 3.7, 'planks', 0x2c8f8b, { pen: 2 }); b.box(66.1, 20.3, 69.7, 23.3, 3.7, 3.85, 'fabric', LEMON, { flags: F_DECOR });
  b.box(66.33, 21, 66.4, 22.6, 2.3, 3.3, 'trim', CREAM, { flags: F_DECOR });
  b.planter(61, 8.6, 64.6, 9.6, 1.2, 0.95);
  b.tree(51.2, 10, 1.2, { s: 1.6, h: 2.5 }); b.barrel(50, 24.8, { y: 1.2 }); b.barrel(50.1, 24, { y: 1.2, tint: 0xc9553d });
  b.crate(63.2, 24.9, 1.2, { y: 1.2, rot: 0.1 });
  // lemon row
  b.crate(69.2, 35.6, 1.2, { rot: 0.05 }); b.crate(69.1, 36.9, 1.1, { rot: -0.1, tint: LEMON }); b.crate(69.2, 36.2, 1.05, { y: 1.2, rot: 0.2 });
  b.planter(64, 38.4, 65, 41.2, 0, 1.0);
  b.box(64, 31, 64.6, 31.4, 0, 3.4, 'plaster', OCHRE); b.box(69.4, 31, 70, 31.4, 0, 3.4, 'plaster', OCHRE); b.box(64, 31, 70, 31.4, 3.4, 4.3, 'plaster', OCHRE);
  b.box(63.95, 30.95, 70.05, 31.45, 4.3, 4.45, 'rooftile', 0xc8683f, { flags: F_DECOR });
  // laundry
  b.crate(50.7, 43.4, 1.15, { rot: 0.1 }); b.crate(53.3, 47.6, 1.1, { rot: -0.1, tint: LEMON });
  b.barrel(53.5, 39.2); b.props.push({ t: 'laundry', x0: 50, z0: 41, x1: 54, z1: 41.6, y: 4.6 }); b.props.push({ t: 'laundry', x0: 50, z0: 46, x1: 54, z1: 45.4, y: 5 });
  b.wall(50, 25.7, 54, 26, 1.2, 8, 'plaster', PEACH, [{ a: 0.6, b: 3.4, y1: 3.9 }]);
  b.crate(53.4, 32.9, 1.05, { y: 1.2, rot: 0.1 });
  b.wall(48.7, 18, 49, 22, 1.2, 8.2, 'plaster', PEACH, [{ a: 0.6, b: 3.4, y1: 3.9 }]);
  b.box(41.05, 18, 48.9, 22, 4.6, 5, 'planks', 0xa67c55, { pen: 4 }); b.lamp(45, 4.4, 20, 0xffc070, 9);

  // ---- ropewalk, south street, quay ---------------------------------------
  b.cyl(66.6, 48.6, 0.95, 0, 1.0, 'planks', WOOD, { sides: 10, pen: 1 }); b.cyl(66.6, 48.6, 0.5, 1.0, 1.25, 'planks', 0x8d6a4a, { sides: 8, flags: F_DECOR });
  b.steelCrate(61.2, 45.4, 2.2, 4.4, 2.1, { tint: 0x3f7fa8 }); b.crate(59.2, 50.7, 1.2, { rot: 0.1 });
  b.crate(24.6, 53.2, 1.2, { rot: 0.1, tint: LEMON }); b.crate(25.9, 53.1, 1.1, { rot: -0.05 }); b.steelCrate(56, 56.6, 4.4, 2, 2.1, { tint: 0xd9764a });
  b.steelCrate(17, 56.9, 4.4, 2, 2.1, { tint: 0x2c8f8b });
  b.planter(33.2, 58.6, 34.2, 61.4, 0, 0.9); b.planter(41.8, 58.6, 42.8, 61.4, 0, 0.9);
  b.barrel(31, 65); b.barrel(31.8, 65.2, { tint: 0xc9553d }); b.crate(44.8, 64.8, 1.2, { rot: 0.2 });
  for (const x of [32, 38, 44]) b.cyl(x, 65.6, 0.2, 0.95, 1.4, 'metal', 0x3a3d42, { sides: 8, flags: F_DECOR });
  // chapel yard
  b.cyl(38, 7.4, 1.3, 1.2, 1.75, 'stone', 0xe5d9c0, { sides: 8 }); b.tree(38, 7.4, 1.7, { s: 1.9, h: 2.4 });
  b.planter(30, 11.4, 33, 12.4, 1.2, 0.9); b.planter(43, 11.4, 46, 12.4, 1.2, 0.9);
  b.box(42.5, 8.5, 47, 14, 10.5, 15, 'plaster', WHITE, { flags: F_DECOR }); b.box(42.2, 8.2, 47.3, 14.3, 15, 15.3, 'trim', CREAM, { flags: F_DECOR });
  b.box(43.6, 13.9, 45.9, 14.05, 11.8, 14.2, 'glass', 0x39424e, { flags: F_DECOR }); b.cyl(44.75, 11.25, 2.3, 15.3, 16.2, 'rooftile', 0x3f8f9a, { flags: F_DECOR, sides: 8 }); b.cyl(44.75, 11.25, 1.5, 16.2, 17, 'rooftile', 0x3f8f9a, { flags: F_DECOR, sides: 8 }); b.cyl(44.75, 11.25, 0.6, 17, 18.1, 'rooftile', 0x3f8f9a, { flags: F_DECOR, sides: 8 });

  // ---- string lights and signs --------------------------------------------
  b.props.push({ t: 'string', a: [30.2, 6.4, 27], c: [47.8, 6.4, 45] }, { t: 'string', a: [45.8, 6.4, 27], c: [26.2, 6.4, 45] });
  b.props.push({ t: 'string', a: [6.2, 6, 12], c: [26.8, 6, 26] }, { t: 'string', a: [49.2, 6.8, 9], c: [69.8, 6.8, 25] });
  const sign = (text, x, y, z, nx, nz, h, color, bg) => b.props.push({ t: 'sign', text, x, y, z, nx, nz, h, color, bg });
  sign('A', 6.12, 4.4, 20, 1, 0, 2.4, '#fff7e8', '#c9553d'); sign('B', 69.86, 5.6, 17, -1, 0, 2.4, '#fff7e8', '#2c8f8b');
  sign('LIMONERA FRUIT CO.', 38, 5.6, 57.9, 0, -1, 0.01, '#fff7e8', '');
  sign('A  \u2190', 18.4, 3.4, 51.88, 0, 1, 0.7, '#fff7e8', '#c9553d'); sign('\u2192  B', 56, 3.4, 51.88, 0, 1, 0.7, '#fff7e8', '#2c8f8b');
  sign('MARE', 27, 5.2, 27.86, 0, 1, 0.01, '#fff', '');
  sign('BAR LIMON', 47.86, 5.2, 36, -1, 0, 0.62, '#4a2b12', '#ffd84a'); sign('PESCHERIA', 26.14, 5.2, 39, 1, 0, 0.62, '#fff7e8', '#2c6f8b');

  // ---- gameplay data -------------------------------------------------------
  for (const [x, z] of [[34, 63.4], [36, 64], [38, 63.4], [40, 64], [42, 63.4]]) b.spawns.atk.push([x, 0, z, 0]);
  for (const [x, z] of [[34, 5], [36, 4.2], [38, 5], [40, 4.2], [42, 5]]) b.spawns.def.push([x, 1.2, z, Math.PI]);
  b.barriers.push(
    { team: 'atk', x0: 18, z0: 51.8, x1: 8, z1: 52 }, { team: 'atk', x0: 33, z0: 51.8, x1: 43, z1: 52 },
    { team: 'atk', x0: 50, z0: 51.8, x1: 54, z1: 52 }, { team: 'atk', x0: 58, z0: 51.8, x1: 68, z1: 52 },
    { team: 'def', x0: 6, z0: 28, x1: 11, z1: 28.2 }, { team: 'def', x0: 20, z0: 28, x1: 24, z1: 28.2 },
    { team: 'def', x0: 35, z0: 25.8, x1: 41, z1: 26 }, { team: 'def', x0: 50, z0: 26, x1: 54, z1: 26.2 }, { team: 'def', x0: 64, z0: 26, x1: 70, z1: 26.2 },
  );
  b.callout('Quay', 28, 58, 48, 68); b.callout('South Street', 8, 52, 68, 58); b.callout('Boatyard', 6, 42, 18, 52);
  b.callout('Net Lane', 6, 28, 11, 42); b.callout('Cellar', 18, 34, 24, 49); b.callout('Crossing', 20, 28, 24, 34); b.callout('Pantry', 24, 29, 30, 33);
  b.callout('Perch', 9, 3, 16, 12); b.callout('Press Court', 6, 10, 27, 28); b.callout('Fish Steps', 33, 46, 43, 52); b.callout('Plaza', 26, 26, 48, 46);
  b.callout('Arcade', 35, 14, 41, 26); b.callout('Vestry', 41, 18, 49, 22); b.callout('Ropewalk', 58, 42, 70, 52); b.callout('Lemon Row', 64, 26, 70, 42);
  b.callout('Laundry', 46, 26, 54, 52); b.callout('Grove', 49, 8, 70, 26); b.callout('Chapel Yard', 29, 2, 47, 14); b.callout('Sacristy', 18, 3, 29, 10); b.callout('Back Lane', 47, 3, 58, 8);
  b.bots.routes = {
    A: [[[12, 49], [8.5, 38], [8.5, 29]], [[20, 47], [22, 40], [22, 30]], [[38, 48], [33, 34], [27, 31], [22, 30]]],
    B: [[[62, 49], [67, 39], [67, 28]], [[52, 49], [52, 38], [52, 28]], [[38, 48], [43, 34], [48, 32], [52, 28]], [[38, 48], [38, 28], [38, 21], [46, 20]]],
  };
  b.bots.entries = { A: [[8.5, 27], [22, 27], [20, 9.5], [13, 10]], B: [[67, 27], [52, 25], [50.5, 20], [55, 8.5]] };
  b.bots.smokes = { A: [[20, 9.2], [13, 11.2], [24, 17]], B: [[55.5, 8.6], [50.6, 20], [52.8, 14.4]] };
  b.bots.mid = [[38, 22], [38, 27.5], [33, 31], [44, 32]];
  return b.finish();
}
