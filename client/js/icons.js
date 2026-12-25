// Ability and interface icons (hand-drawn SVG) plus portraits and gun pictures rendered from the 3D models.

import * as THREE from 'three';
import { G, litMaterial } from './shaders.js';
import { CharModel } from './chars.js';
import { gunWhole } from './guns.js';
import { AGENTS } from '/shared/agents.js';
import { WEAPONS } from '/shared/weapons.js';

// "f" marks filled shapes, everything else is a 3px line
const P = {
  springboard: '<path class="f" d="M8 38h32v4H8z"/><path d="M13 37l5-5-5-5 5-5M35 37l-5-5 5-5-5-5"/><path d="M24 24V7M16 14l8-8 8 8"/>',
  racket: '<circle cx="24" cy="27" r="11"/><path d="M24 21v6l4 3M13 16l-5-4M35 16l5-4M16 38l-3 5M32 38l3 5"/><path d="M19 8q5-4 10 0"/>',
  skipdash: '<path d="M22 10l14 14-14 14M9 10l14 14L9 38"/><path d="M4 18h6M4 30h6"/>',
  stoneskipper: '<ellipse class="f" cx="35" cy="14" rx="8" ry="5"/><path d="M4 38q6-16 12 0 6-18 13-19"/><path d="M4 43h22"/>',
  flashpan: '<circle cx="19" cy="29" r="12"/><path d="M28 20L42 7" stroke-width="5"/><path class="f" d="M19 20l2.500 6.500L28 29l-6.500 2.500L19 38l-2.500-6.500L10 29l6.500-2.500z"/><path d="M7 9l3 4M19 6v5M5 19l-1-1"/>',
  greasefire: '<path d="M19 4h10v8l5 8v21a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3V20l5-8z"/><path class="f" d="M24 21q8 8 6 14a6.200 6.200 0 0 1-12 0q0-4 3-6 1 3 3 3 2-4 0-11z"/>',
  sugarrush: '<circle cx="24" cy="24" r="10"/><path d="M24 14q9 6 0 10t0 10"/><path class="f" d="M34 20l10-7v22l-10-7zM14 20L4 13v22l10-7z"/>',
  fullboil: '<path d="M9 22h30v14a6 6 0 0 1-6 6H15a6 6 0 0 1-6-6z"/><path d="M4 26h5M39 26h5"/><path d="M16 15q-4-5 0-10M24 15q-4-5 0-10M32 15q-4-5 0-10"/><circle class="f" cx="18" cy="31" r="2.500"/><circle class="f" cx="27" cy="34" r="3.200"/><circle class="f" cx="32" cy="28" r="2"/>',
  chrysalis: '<path d="M24 5q11 8 11 21T24 44Q13 39 13 26T24 5z"/><path d="M15 18q9 6 18 0M13 27q11 7 22 0M16 36q8 5 16 0"/>',
  silksnare: '<path d="M24 24L24 4M24 24l17-10M24 24l17 10M24 24v20M24 24L7 34M24 24L7 14"/><path d="M24 14l8.500 5v10L24 34l-8.500-5V19zM24 7l14.500 8.500v17L24 41 9.500 32.500v-17z" stroke-width="2"/>',
  dustveil: '<path d="M14 37a9 9 0 0 1-1-18 12 12 0 0 1 23-2 10 10 0 0 1-1 20z"/><path d="M17 28q4-4 8 0t8 0"/><path d="M12 43h24"/>',
  lightsout: '<path d="M16 28q-6-5-6-12a14 14 0 0 1 28 0q0 7-6 12v5H16z"/><path d="M18 39h12M21 44h6"/><path d="M6 5l36 38" stroke-width="4"/>',
  rewind: '<path class="f" d="M23 12v24L7 24zM41 12v24L25 24z"/>',
  snowstorm: '<path d="M24 5v38M7.500 14.500l33 19M40.500 14.500l-33 19"/><path d="M19 8l5 5 5-5M19 40l5-5 5 5M7 21l7-1-2-7M41 27l-7 1 2 7M41 21l-7-1 2-7M7 27l7 1-2 7"/>',
  deadchannel: '<rect x="5" y="9" width="38" height="30" rx="3"/><path d="M12 15v18M18 20v13M24 14v10M24 29v4M30 18v15M36 15v6M36 27v6"/>',
  offair: '<path d="M24 25v18M17 43h14"/><circle class="f" cx="24" cy="21" r="4"/><path d="M15 30a13 13 0 0 1 0-18M33 30a13 13 0 0 0 0-18M9 36A21 21 0 0 1 9 6M39 36a21 21 0 0 0 0-30" stroke-width="2.500"/><path d="M6 4l36 40" stroke-width="4"/>',
  metronome: '<path d="M18 5h12l8 38H10z"/><path d="M13 32h22"/><path d="M24 32L35 9"/><circle class="f" cx="31" cy="17" r="3.500"/>',
  bassdrop: '<rect x="10" y="4" width="28" height="40" rx="3"/><circle cx="24" cy="30" r="9"/><circle class="f" cx="24" cy="30" r="3.500"/><circle cx="24" cy="12" r="3.500"/>',
  sonardart: '<path class="f" d="M5 43l5-14 9 9z"/><path d="M14 34L27 21"/><path d="M27 12a9 9 0 0 1 9 9M27 5a16 16 0 0 1 16 16"/><circle class="f" cx="28" cy="20" r="3"/>',
  encore: '<circle class="f" cx="24" cy="24" r="4"/><circle cx="24" cy="24" r="11"/><circle cx="24" cy="24" r="19"/>',
  cinder: '<path d="M10 20h8v22h-8zM20 16h8v26h-8zM30 20h8v22h-8z"/><path d="M8 31h32"/><path d="M24 16q0-8 8-8"/><path class="f" d="M34 2l1.500 4L40 7.500 35.500 9 34 13l-1.500-4L28 7.500 32.500 6z"/>',
  spark: '<path class="f" d="M24 3l4.500 14L43 13l-9 11 9 11-14.500-4L24 45l-4.500-14L5 35l9-11-9-11 14.500 4z"/>',
  ripple: '<path d="M4 40h40"/><path d="M4 32q5 0 7-7t6-7 5 12 5-20 5 22 5-10 7 0"/>',
  landslide: '<path d="M3 42L17 13l8 14 5-7 15 22z"/><path class="f" d="M30 5l7 2-1 7-7-1zM40 17l5 2-2 6-5-2zM22 6l4 1-1 4-4-1z"/>',
  quickset: '<path class="f" d="M4 36q20-14 40 0-4 8-20 8T4 36z"/><path d="M24 30V20"/><path class="f" d="M14 6h20l-10 15z"/>',
  nailsentry: '<rect x="10" y="10" width="19" height="14" rx="2"/><path d="M29 14h14M29 20h14" stroke-width="4"/><path d="M19 24v8M19 31L8 44M19 31l11 13M19 31v13"/>',
  bulwark: '<path d="M5 9h38v30H5zM5 19h38M5 29h38M18 9v10M31 9v10M11 19v10M24 19v10M37 19v10M18 29v10M31 29v10"/>',
  keystone: '<path d="M6 43V25a18 18 0 0 1 36 0v18H31V26a7 7 0 0 0-14 0v17z"/><path class="f" d="M18 5h12l-3 12h-6z"/>',
  seedmine: '<path d="M24 14q12 8 9 20-3 9-9 9t-9-9q-3-12 9-20z"/><path d="M24 14V4M24 9q6 0 8-5M24 11q-6 0-8-5"/><path d="M12 22l-6-3M36 22l6-3M12 34l-7 2M36 34l7 2"/>',
  briar: '<path d="M5 42Q12 22 24 24T43 6" stroke-width="4"/><path class="f" d="M12 30l-8-4 9-3zM21 25l-1-11 7 9zM30 23l9 3-7-9zM37 15l-6-7 9 2zM16 26l5 9 1-10z"/>',
  salve: '<path d="M41 6Q15 6 9 21T17 41 38 30 41 6z"/><path d="M8 43Q18 26 32 16"/><path d="M29 27v12M23 33h12" stroke-width="4"/>',
  secondbloom: '<circle class="f" cx="24" cy="18" r="4.500"/><path d="M24 13q-6-9 0-10 6 1 0 10zM28 16q4-10 9-6 2 6-9 6zM28 20q11 0 9 6-5 4-9-6zM20 20q-11 0-9 6 5 4 9-6zM20 16q-4-10-9-6-2 6 9 6z"/><path d="M24 23v21M24 38q8 0 10-7M24 41q-7 0-9-6"/>',
};
const UI = {
  charge: '<rect x="6" y="17" width="36" height="20" rx="4"/><path d="M17 17v20M31 17v20M16 17q0-9 8-9t8 9"/><path class="f" d="M25 20l-6 9h5l-1 6 6-9h-5z"/>', shield: '<path d="M24 4l16 6v12q0 14-16 22Q8 36 8 22V10z"/>', skull: '<path class="f" fill-rule="evenodd" d="M24 4C13 4 6 11 6 21c0 6 3 10 7 13v7a3 3 0 0 0 3 3h16a3 3 0 0 0 3-3v-7c4-3 7-7 7-13C42 11 35 4 24 4zm-8 14a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm16 0a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm-8 11l3 6h-6z"/>',
  head: '<circle cx="24" cy="24" r="14"/><circle class="f" cx="24" cy="24" r="4"/><path d="M24 3v10M24 35v10M3 24h10M35 24h10"/>', wall: '<path d="M8 6v36M16 6v36M24 24h20M36 16l8 8-8 8"/>', cross: '<path class="f" d="M18 6h12v12h12v12H30v12H18V30H6V18h12z"/>', crown: '<path class="f" d="M5 14l10 9 9-15 9 15 10-9-4 24H9z"/>', copy: '<rect x="16" y="16" width="26" height="26" rx="3"/><path d="M32 16V9a3 3 0 0 0-3-3H9a3 3 0 0 0-3 3v20a3 3 0 0 0 3 3h7"/>', gear: '<circle cx="24" cy="24" r="7"/><path d="M24 4v7M24 37v7M4 24h7M37 24h7M10 10l5 5M33 33l5 5M38 10l-5 5M15 33l-5 5"/>', fall: '<path d="M24 5v30M12 24l12 13 12-13M8 43h32"/>', bot: '<rect x="8" y="14" width="32" height="26" rx="5"/><path d="M24 14V6M4 24v8M44 24v8M17 33h14"/><circle class="f" cx="17" cy="25" r="3"/><circle class="f" cx="31" cy="25" r="3"/>', ping: '<path class="f" d="M24 45L11 26a15 15 0 1 1 26 0z"/>', fire: '<path class="f" d="M24 3q14 14 13 27a13 13 0 0 1-26 0q0-8 6-13 1 6 5 7 5-9 2-21z"/>', credit: '<circle cx="24" cy="24" r="19"/><path class="f" d="M27 9L13 27h9l-2 12 15-19h-9z"/>', check: '<path d="M7 25l11 12L41 11" stroke-width="6"/>', x: '<path d="M10 10l28 28M38 10L10 38" stroke-width="5"/>', flag: '<path d="M11 45V5"/><path class="f" d="M12 6h26l-6 9 6 9H12z"/>', clock: '<circle cx="24" cy="24" r="18"/><path d="M24 13v12l8 5"/>', sound: '<path class="f" d="M6 18h9l12-11v34L15 30H6z"/><path d="M33 17q6 7 0 14M38 11q12 13 0 26"/>',
};
export const icon = (id, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 48 48" aria-hidden="true">${P[id] || UI[id] || ''}</svg>`;
/** The same icon as an image for canvas drawing. */
const imgs = {};
export function iconImage(id, color = '#fff') { const k = id + color; if (imgs[k]) return imgs[k]; const i = (imgs[k] = new Image()); i.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><style>*{fill:none;stroke:${color};stroke-width:3.500;stroke-linecap:round;stroke-linejoin:round}.f{fill:${color};stroke-width:1.500}</style>${P[id] || UI[id]}</svg>`); return i; }

// ------------------------------------------------------------------ pictures of the 3D models
export const PIC = { agent: [], bust: [], gun: [] };
const shoot = (E, scene, cam, w, h) => {
  const r = E.r, k = 2, rt = new THREE.WebGLRenderTarget(w * k, h * k, { samples: 0 }), px = new Uint8Array(w * k * h * k * 4), keep = [r.getClearAlpha(), new THREE.Color()]; r.getClearColor(keep[1]);
  r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(scene, cam); r.readRenderTargetPixels(rt, 0, 0, w * k, h * k, px); r.setRenderTarget(null); r.setClearColor(keep[1], keep[0]); rt.dispose();
  const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const x = c.getContext('2d'), im = x.createImageData(w * k, h * k); for (let y = 0; y < h * k; y++) im.data.set(px.subarray((h * k - 1 - y) * w * k * 4, (h * k - y) * w * k * 4), y * w * k * 4); x.putImageData(im, 0, 0);
  const o = document.createElement('canvas'); o.width = w; o.height = h; const q = o.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(c, 0, 0, w, h); return o.toDataURL('image/png');
};
/** Render everything once. Yields between pictures so the page stays responsive. */
export async function makePictures(E, step = () => {}) {
  if (PIC.gun.length) return; const keep = { f: G.uFogR.value.clone(), s: G.uSunDir.value.clone(), e: G.uExp.value, see: G.uSee.value }, scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, 1, 0.1, 50), light = (m) => { const u = m.uniforms; u.uUp.value.setRGB(0.85, 0.9, 0.95); u.uMid.value.setRGB(0.55, 0.56, 0.6); u.uDn.value.setRGB(0.42, 0.36, 0.3); u.uSun.value.setRGB(1.25, 1.12, 0.95); };
  const setG = () => { G.uFogR.value.set(500, 900); G.uSunDir.value.set(-0.45, 0.62, -0.65).normalize(); G.uExp.value = 1; G.uSee.value = 999; }, back = () => { G.uFogR.value.copy(keep.f); G.uSunDir.value.copy(keep.s); G.uExp.value = keep.e; G.uSee.value = keep.see; };
  for (let i = 0; i < AGENTS.length; i++) {
    setG(); keep.f = keep.f; const c = new CharModel(i); light(c.mat); c.setItem(0); c.gun.visible = false; c.root.rotation.y = 0.3; for (let k = 0; k < 40; k++) c.update(0.05, { f: 0, r: 0, vy: 0, gnd: 1, cr: 0, pitch: 0, act: 0, rel: 0, yaw: 0.3 }); scene.add(c.root); c.root.updateMatrixWorld(true);
    cam.aspect = 1; cam.fov = 16; cam.position.set(0, 1.63, -2.55); cam.lookAt(0, 1.63, 0); cam.updateProjectionMatrix(); PIC.agent[i] = shoot(E, scene, cam, 160, 160); cam.fov = 21; cam.aspect = 0.8; cam.position.set(0, 1.52, -3); cam.lookAt(0, 1.47, 0); cam.updateProjectionMatrix(); PIC.bust[i] = shoot(E, scene, cam, 200, 250); c.dispose(); back(); step(); await new Promise((r) => setTimeout(r, 0));
  }
  const m = litMaterial({ spec: 0.4 }); light(m); const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10), gun = new THREE.Mesh(new THREE.BufferGeometry(), m); scene.add(gun); ortho.position.set(3, 0, 0); ortho.lookAt(0, 0, 0);
  for (let i = 1; i < WEAPONS.length; i++) {
    setG(); G.uSunDir.value.set(0.7, 0.68, -0.2).normalize(); const g = gunWhole(i).geo; g.computeBoundingBox(); const b = g.boundingBox, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2, W = 256, H = 88, half = Math.max((b.max.z - b.min.z) / 2, ((b.max.y - b.min.y) / 2) * (W / H)) * 1.04; gun.geometry = g; gun.position.set(0, -cy, -cz); ortho.left = -half; ortho.right = half; ortho.top = (half * H) / W; ortho.bottom = -ortho.top; ortho.updateProjectionMatrix(); PIC.gun[i] = shoot(E, scene, ortho, W, H); back(); if (i % 5 === 0) { step(); await new Promise((r) => setTimeout(r, 0)); }
  }
  m.dispose();
}
