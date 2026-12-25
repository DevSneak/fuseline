// Renderer setup, quality levels and automatic resolution scaling.

import * as THREE from 'three';
import { G } from './shaders.js';
import { buildTextures } from './textures.js';

export const QUALITY = {
  potato: { name: 'Potato', scale: 0.55, tex: 128, aniso: 1, parts: 0.4, maxPx: 1280 * 720, decals: 40 },
  low: { name: 'Low', scale: 0.75, tex: 128, aniso: 1, parts: 0.65, maxPx: 1600 * 900, decals: 80 },
  medium: { name: 'Medium', scale: 1, tex: 256, aniso: 2, parts: 1, maxPx: 1920 * 1080, decals: 140 },
  high: { name: 'High', scale: 1, tex: 256, aniso: 8, parts: 1.25, maxPx: 2560 * 1440 * 1.6, decals: 200 },
};

export class Engine {
  constructor(canvas, opt = {}) {
    this.canvas = canvas;
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: !!opt.aa, alpha: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.info.autoReset = false; r.shadowMap.enabled = false;
    r.setClearColor(0x0b100e, 1);
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = true;
    this.cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 700); this.cam.rotation.order = 'YXZ'; this.scene.add(this.cam);
    this.vmScene = new THREE.Scene(); this.vmCam = new THREE.PerspectiveCamera(54, 16 / 9, 0.01, 10); this.showVM = false;
    this.q = QUALITY.medium; this.auto = true; this.dyn = 1; this.userScale = 1; this.fov = 74; this.ms = 16; this.hold = 0; this.target = 60; this.good = 0; this.tex = null; this.texSize = 0;
    const g = r.getContext(), ex = g.getExtension('WEBGL_debug_renderer_info'); this.gpu = ex ? String(g.getParameter(ex.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    this.software = /swiftshader|llvmpipe|software|basic render/i.test(this.gpu);
    this.resize(); addEventListener('resize', () => this.resize());
  }

  /** Sensible first-run preset from the graphics chip's name. */
  guess() {
    const g = this.gpu; if (this.software) return 'potato';
    if (/RTX|RX [5-9]\d{3}|GTX (9[67]0|9[78]0|10[67]\d|16)|Apple M|Arc/i.test(g)) return 'high';
    if (/Intel.*(HD Graphics|GMA|UHD Graphics 6[01]\d)|Radeon.*(R[2-5]|HD)|GeForce.*(MX1[13]0|\d{3}MX|9[1-4]0M|[4-8][1-4]0M)|Mali|Adreno/i.test(g)) return 'low';
    return 'medium';
  }

  setQuality(id, o = {}) {
    this.q = QUALITY[id] || QUALITY.medium; this.auto = o.auto !== false; this.userScale = o.scale || 1; this.dyn = 1; this.fails = this.probe = this.probes = this.capAt = 0; this.target = o.target || 60;
    this.resize();
  }
  textures() {
    if (this.tex && this.texSize === this.q.tex) { return this.tex; }
    if (this.tex) this.tex.dispose(); this.texSize = this.q.tex; return (this.tex = buildTextures(this.q.tex, Math.min(this.q.aniso, this.r.capabilities.getMaxAnisotropy())));
  }

  resize() {
    const w = Math.max(320, innerWidth), h = Math.max(200, innerHeight), dpr = Math.min(devicePixelRatio || 1, 2);
    let s = this.q.scale * this.userScale * this.dyn * (this.q.scale >= 1 ? Math.min(dpr, 1.5) : 1); const px = w * h * s * s; if (px > this.q.maxPx) s *= Math.sqrt(this.q.maxPx / px);
    s = Math.max(s, 0.28); this.w = Math.round(w * s); this.h = Math.round(h * s); this.scale = s;
    this.r.setPixelRatio(1); this.r.setSize(this.w, this.h, false);
    this.cam.aspect = this.vmCam.aspect = w / h; this.setFov(this.fov); this.vmCam.updateProjectionMatrix();
  }
  /** fov is vertical degrees. */
  setFov(f) { this.fov = f; if (this.cam.fov !== f || this._asp !== this.cam.aspect) { this.cam.fov = f; this._asp = this.cam.aspect; this.cam.updateProjectionMatrix(); } }

  /** Lower the resolution when frames take too long, raise it again when there is room. */
  pace(ms) {
    this.ms += (ms - this.ms) * 0.05; if (!this.auto || document.hidden) return; this.hold -= ms / 1000; if (this.hold > 0) return;
    const goal = 1000 / this.target, max = this.dyn >= 1;
    // still slow at the lowest resolution: try full once. If that is no slower, something else limits the frame rate
    // (battery saver, a 30 Hz screen, the processor), so keep the sharp picture.
    if (this.probe) {
      const capped = this.ms < this.probe * 1.12; this.probe = 0;
      if (capped) { this.capAt = this.ms; this.hold = 5; return; } this.dyn = 0.5; this.hold = 20; this.resize(); return;
    }
    if (this.ms > goal * 1.16 && this.dyn <= 0.5 && this.probes < 3) { this.probes++; this.probe = this.ms; this.dyn = 1; this.hold = 2; this.good = 0; this.resize(); return; }
    if (max && this.ms > goal * 1.16 && this.capAt && Math.abs(this.ms - this.capAt) < this.capAt * 0.12) { this.hold = 5; return; }
    if (this.ms > goal * 1.16 && this.dyn > 0.5) { this.dyn = Math.max(0.5, this.dyn - (this.ms > goal * 1.5 ? 0.2 : 0.1)); this.hold = 1.6; this.good = 0; this.resize(); } else if (this.ms < goal * 1.05 && this.dyn < 1) { this.good += ms / 1000; if (this.good > 9 + this.fails * 12) { this.good = 0; this.dyn = Math.min(1, this.dyn + 0.1); this.hold = 2.5; this.raised = performance.now(); this.resize(); } } else this.good = 0;
    if (this.raised && this.ms > goal * 1.16 && performance.now() - this.raised < 6000) { this.fails++; this.raised = 0; }
  }
  fails = 0; probe = 0; probes = 0; capAt = 0;

  render(t) {
    const r = this.r; G.uTime.value = t; r.info.reset(); r.clear(true, true, false); r.render(this.scene, this.cam);
    if (this.showVM) { r.clearDepth(); r.render(this.vmScene, this.vmCam); }
  }
}
