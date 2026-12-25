// Shows where an ability will land while you hold it.

import * as THREE from 'three';
import { DT, abilityOf, placement, throwVel, projStep } from '/shared/sim.js';
import { PROJ_OPT } from './fx.js';

const N = 44, _m = new THREE.Matrix4();
const REACH = { springboard: 'r', metronome: 'r', keystone: 'r', quickset: 'trig', seedmine: 'trig' };

export class Preview {
  constructor(game) {
    this.g = game; const s = (this.group = new THREE.Group()); game.E.scene.add(s); const mat = (o, side) => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: o, depthWrite: false, side: side ? THREE.DoubleSide : THREE.FrontSide });
    this.mats = { ring: mat(0.75, 1), body: mat(0.24, 1), dot: mat(0.85), strip: mat(0.22, 1) }; this.mats.strip.depthTest = false;
    this.geos = { ring: new THREE.RingGeometry(0.955, 1, 48).rotateX(-Math.PI / 2), box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), ball: new THREE.SphereGeometry(1, 20, 12), dot: new THREE.OctahedronGeometry(0.045), plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), fan: new THREE.CircleGeometry(1, 24, Math.PI / 2 - 0.873, 1.746).rotateX(-Math.PI / 2) };
    this.ring = new THREE.Mesh(this.geos.ring, this.mats.ring); this.body = new THREE.Mesh(this.geos.box, this.mats.body); this.strip = new THREE.Mesh(this.geos.plane, this.mats.strip); this.dots = new THREE.InstancedMesh(this.geos.dot, this.mats.dot, N); this.dots.frustumCulled = false; s.add(this.ring, this.body, this.strip, this.dots); s.visible = false;
  }
  update() {
    const g = this.g, ps = g.ps, k = ps.slot - 5, on = ps.alive && k >= 0; this.group.visible = on; if (!on) return; const ab = abilityOf(ps, k), p = ab.p, { ring, body, strip, dots } = this; ring.visible = body.visible = strip.visible = dots.visible = false;
    // use the smooth view position, not the 60 Hz one
    const eye = g.eye, v = { ...ps, x: eye.x, z: eye.z, yaw: g.yaw, pitch: g.pitch }; const tint = (c) => { for (const m of Object.values(this.mats)) m.color.setHex(c); };
    if (ab.kind === 'place' || ab.kind === 'target') {
      const q = placement(v, ab, g.env); tint(q.ok ? 0xffd86a : 0xff4b3e); if (q.y < -5) return; body.visible = true; body.position.set(q.x, q.y + 0.02, q.z); body.rotation.set(0, v.yaw, 0); const r = p[REACH[ab.id]];
      if (r) { ring.visible = true; ring.position.set(q.x, q.y + 0.05, q.z); ring.scale.setScalar(r); }
      if (ab.id === 'dustveil') { body.geometry = this.geos.ball; body.scale.setScalar(p.r); body.position.y = q.y + p.r * 0.42; ring.visible = true; ring.position.set(q.x, q.y + 0.06, q.z); ring.scale.setScalar(p.r); } else { body.geometry = this.geos.box; if (ab.id === 'bulwark') body.scale.set(p.seg * p.segW, p.h, 0.5); else if (ab.id === 'deadchannel') body.scale.set(0.25, p.h, p.len); else if (ab.id === 'keystone') body.scale.set(0.7, 1.4, 0.7); else if (ab.id === 'nailsentry') body.scale.set(0.45, 0.9, 0.55); else body.scale.set(0.6, 0.25, 0.6); }
      if (ab.id === 'nailsentry') { strip.visible = true; strip.geometry = this.geos.fan; strip.position.set(q.x, q.y + 0.06, q.z); strip.rotation.set(0, v.yaw, 0); strip.scale.set(5, 1, 5); }
    } else if (ab.kind === 'aim') { tint(0xffd86a); strip.visible = true; strip.geometry = this.geos.plane; strip.position.set(eye.x, ps.y + 0.08, eye.z); strip.rotation.set(0, v.yaw, 0); strip.scale.set(p.w, 1, p.len); } else {
      tint(0xffd86a); const o = PROJ_OPT[ab.id] || {}, b = throwVel(v, ab, 0), life = p.fuse ? Math.max(p.fuse, 0.4) + 0.9 : 2.4; let n = 0, res = 0; const right = 0.16; const sx = Math.cos(v.yaw) * right, sz = -Math.sin(v.yaw) * right;
      for (let i = 1; i * DT < life && n < N; i++) { res = projStep(b, g.world, DT, o); if (i % 3 === 0 && i > 4) { const f = Math.max(0, 1 - n / 14); _m.makeTranslation(b.x + sx * f, b.y - 0.1 * f, b.z + sz * f); dots.setMatrixAt(n++, _m); } if (res === 2 || (res === 1 && ab.id !== 'stoneskipper')) break; }
      dots.count = n; dots.instanceMatrix.needsUpdate = true; dots.visible = n > 0; if (p.r && ab.id !== 'flashpan' && ab.id !== 'spark' && ab.id !== 'sonardart' && ab.id !== 'stoneskipper' && res) { const y = g.world.groundAt(b.x, b.z, b.y + 0.2, 0.4, 0.05); if (y > -5) { ring.visible = true; ring.position.set(b.x, y + 0.06, b.z); ring.scale.setScalar(p.r); } }
    }
  }
  dispose() { this.group.removeFromParent(); for (const m of Object.values(this.mats)) m.dispose(); for (const g of Object.values(this.geos)) g.dispose(); this.dots.dispose(); }
}
