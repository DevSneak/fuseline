// Start-up, screen flow and the frame loop.

import * as THREE from 'three';
import { Engine } from './engine.js';
import { MapView } from './mapview.js';
import { CharModel } from './chars.js';
import { Audio } from './audio.js';
import { Input, goFullscreen } from './input.js';
import { Net } from './net.js';
import { Hud } from './hud.js';
import { Ui } from './ui.js';
import { Game } from './game.js';
import { S, onSettings } from './settings.js';
import { makePictures } from './icons.js';
import { MAP_LIST } from '/shared/maps/index.js';
import { G } from './shaders.js';

const $ = (id) => document.getElementById(id);

class App {
  async boot() {
    const canvas = $('view'); try { this.E = new Engine(canvas, { aa: S.aa === 'auto' ? !/potato|low/.test(S.quality) : S.aa === 'on' }); } catch { $('boot').innerHTML = '<b>This browser cannot show 3D graphics.</b><p>Turn on hardware acceleration in the browser settings, or try Chrome or Edge.</p>'; return; }
    this.quality(); this.audio = new Audio(); this.input = new Input(canvas); this.net = new Net(); this.hud = new Hud(this, $('hud')); this.ui = new Ui(this, $('ui')); this.game = null; this.view = null; this.local = false; this.loadN = 0; this.t = 0; this.last = 0; this.wire();
    onSettings((w) => { if (w === 'quality' || w === 'dynamic' || w === 'all') this.quality(); if (this.game) this.game.restyle(); });
    const step = (k) => { $('bootbar').style.transform = `scaleX(${k})`; }; try { step(0.1); await Promise.all([document.fonts.load('900 20px "Big Shoulders"'), document.fonts.load('600 16px "Barlow SC"')]); await this.loadMap(MAP_LIST[0].id, (k) => step(0.1 + k * 0.6)); step(0.75); let n = 0; await makePictures(this.E, () => step(0.75 + ++n * 0.02)); } catch (e) { console.error(e); $('boot').innerHTML = '<b>The game files did not load.</b><p>Reload the page. If it keeps happening, restart FUSELINE on the host PC.</p>'; return; }
    this.ui.invite = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); if (this.ui.invite.length !== 4) this.ui.invite = ''; this.ui.show('home'); $('boot').remove(); const wake = () => { this.audio.start(); this.audio.music(!this.game); }; addEventListener('pointerdown', wake); addEventListener('keydown', wake); this.net.connect().catch(() => {}); requestAnimationFrame((t) => this.frame(t));
  }
  quality() { this.E.setQuality(S.quality === 'auto' ? this.E.guess() : S.quality, { auto: S.dynamic, scale: S.scale / 100, target: 60 }); }
  async loadMap(id, step) { if (this.view && this.view.id === id) return; if (this.view) { this.view.group.removeFromParent(); this.view.dispose(); } this.view = null; const v = new MapView(id); await v.load(this.E.textures(), step); this.E.scene.add(v.group); this.view = v; }

  // ---------------------------------------------------------------- network and screens
  wire() {
    const n = this.net, g = (f) => (...a) => { if (this.game) f(this.game, ...a); }; n.on = {
      hi: (m) => { this.local = m.local; if (!n.host) this.ver = m.v; else if (this.ver && m.v !== this.ver) this.ui.toast('Your friend has a different version of the game. Use the same copy.'); }, joined: () => { $('lost').classList.remove('on'); history.replaceState(null, '', location.pathname); if (this.ui.lobby) this.ui.setLobby(this.ui.lobby); }, left: () => this.home(), err: (m) => { this.ui.toast(m.m); if (!n.room) { $('lost').classList.remove('on'); if (this.ui.screen !== 'home') this.home(); } }, toast: (m) => this.ui.toast(m.m),
      lobby: (m) => { this.ui.lobby = m; if (m.state === 'lobby') { if (this.game) this.stop(); if (this.ui.screen !== 'lobby' && this.ui.screen !== 'settings') this.ui.show('lobby'); this.ui.setLobby(m); this.stage(null); this.audio.music(true); } else if (m.state === 'pick' && this.ui.screen === 'pick') this.ui.drawPick(); },
      pick: (m) => this.ui.setPick(m), full: (m) => this.enter(m), snap: g((q, m) => q.snap(m)), events: g((q, l) => q.events(l)), chat: (m) => { if (this.game) this.hud.say(m.n + (m.team ? '' : ' (all)'), m.m, m.team ? 'team' : ''); else this.ui.chat(m); this.audio.ui_('chat', 0.7); },
      lost: () => $('lost').classList.add('on'), gone: () => { $('lost').classList.remove('on'); this.ui.toast('Lost the connection to the host.'); this.home(); },
    };
    const i = this.input, o = i.on, d = (f) => (down) => { if (down && this.game && !this.hud.typing && this.ui.screen === '') f(this.game); };
    Object.assign(o, { raw: (c) => this.hud.raw(c), escape: () => { if (this.hud.shopOn) this.hud.closeShop(); else if (this.ui.screen === '') this.pause(); }, slot1: d((q) => q.select(1)), slot2: d((q) => q.select(2)), slot3: d((q) => q.select(3)), slot4: d((q) => q.select(4)), prev: d((q) => q.cycle(-1)), next: d((q) => q.cycle(1)), ab0: d((q) => q.select(5)), ab1: d((q) => q.select(6)), ab2: d((q) => q.select(7)), ab3: d((q) => q.select(8)), shop: d(() => this.hud.toggleShop()), map: d(() => this.hud.big(!this.hud.bigOn)), ping: d((q) => q.markSpot()), radio: d(() => this.hud.radioOn()), chat: d(() => this.hud.chatOn()), inspect: d((q) => { q.inspect = 1; }), fire: d((q) => { if (!q.ps.alive) q.nextSpec(); }), score: (down) => { if (this.game) this.hud.score(down); } });
    i.onLock = (on) => { if (on) { if (this.ui.screen === 'click' || this.ui.screen === 'pause') this.ui.show(''); i.play = true; } else { this.hud.score(false); if (this.game && !this.hud.modal && this.ui.screen === '') this.pause(); } }; addEventListener('beforeunload', (e) => { if (this.game) { e.preventDefault(); e.returnValue = ''; } });
  }
  async enter(m) {
    const k = ++this.loadN; if (this.game) this.stop(); this.stage(null); this.ui.show('loading'); this.audio.music(false); try { await this.loadMap(m.map, (q) => this.ui.load(q)); } catch (e) { console.error(e); this.ui.toast('The map did not load. Try again.'); this.leave(); return; } if (k !== this.loadN) return; this.ui.load(1);
    this.game = new Game(this, this.view, m); window.game = this.game; this.hud.attach(this.game); this.audio.ambience(this.view.map.ambience); await new Promise((r) => setTimeout(r, 60)); if (k !== this.loadN) return; this.net.send({ t: 'loaded' }); this.input.play = true; this.input.tog = { crouch: 0, walk: 0, alt: 0 }; this.ui.show('click');
    if (S.fullscreen && document.fullscreenElement) this.input.lock();
  }
  stop() { const g = this.game; this.game = null; window.game = null; this.input.play = false; this.input.unlock(); this.hud.detach(); if (g) g.dispose(); this.audio.ambience(null); }
  home() { this.loadN++; if (this.game) this.stop(); this.stage(null); this.ui.lobby = null; this.ui.show('home'); this.audio.music(true); }
  leave() { this.net.leave(); this.ui.invite = ''; this.home(); }
  pause() { if (!this.game) return; this.input.play = false; this.input.clear(); this.input.unlock(); this.ui.show('pause'); }
  /** Mouse first: some browsers never answer the fullscreen request. */
  async resume() { if (!this.game) return; this.input.play = true; const ok = this.input.lock(); if (S.fullscreen) goFullscreen(); if (await ok) { if (this.input.locked) this.ui.show(''); else { this.input.play = false; this.ui.show('click'); } } else { this.ui.show('click'); this.ui.toast('The browser needs a second. Click again.'); } }
  needClick() { if (this.game && !this.input.locked) this.ui.show('click'); }
  matchOver(g, win, me) { this.hud.closeShop(true); this.input.play = false; setTimeout(() => { if (this.game === g) { this.ui.over(g, win, me); this.input.unlock(); } }, 2200); }

  // ---------------------------------------------------------------- the model shown while picking an agent
  stage(i) {
    if (i !== null && this.game) return;
    if (i === null) { if (this.st) { this.st.c.dispose(); this.st = null; } return; } const L = (m) => { const u = m.uniforms; u.uUp.value.setRGB(0.8, 0.86, 0.95); u.uMid.value.setRGB(0.4, 0.42, 0.46); u.uDn.value.setRGB(0.3, 0.24, 0.16); u.uSun.value.setRGB(1.5, 1.25, 0.95); };
    if (!this.st) { const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 30), c = new CharModel(i); L(c.mat); c.setItem(13); s.add(c.root); const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.12, 40).translate(0, -0.06, 0), new THREE.MeshBasicMaterial({ color: 0x1d2a25 })), ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 0.93, 48).rotateX(-Math.PI / 2).translate(0, 0.004, 0), new THREE.MeshBasicMaterial({ color: 0xffc72c })); s.add(disc, ring); this.st = { s, cam, c, i, t: 0 }; } else if (this.st.i !== i) { this.st.c.setAgent(i); this.st.i = i; this.st.t = 0; }
  }
  drawStage(dt) { const q = this.st, { cam, c } = q, E = this.E; q.t += dt; cam.aspect = innerWidth / innerHeight; cam.position.set(0, 1.1, -5.9); cam.lookAt(0, 0.56, 0); cam.updateProjectionMatrix(); const yaw = 0.35 + Math.sin(q.t * 0.4) * 0.45; c.root.rotation.y = yaw; c.update(dt, { f: 0, r: 0, vy: 0, gnd: 1, cr: 0, pitch: 0, act: 0, rel: 0, yaw }); const k = [G.uFogR.value.x, G.uFogR.value.y, G.uSunDir.value.clone()]; G.uFogR.value.set(500, 900); G.uSunDir.value.set(-0.5, 0.6, -0.62).normalize(); E.r.setClearColor(0x0e1512, 1); E.r.clear(); E.r.render(q.s, cam); E.r.setClearColor(0x0b100e, 1); G.uFogR.value.set(k[0], k[1]); G.uSunDir.value.copy(k[2]); }

  frame(now) {
    requestAnimationFrame((t) => this.frame(t)); const ms = now - this.last; if (S.fpsLimit && ms < 1000 / S.fpsLimit - 1.5) return; this.last = now; const dt = Math.min(0.1, Math.max(0.001, ms / 1000)); this.t += dt; const E = this.E; this.ui.tick();
    if (this.st) { this.drawStage(dt); return; }
    if (this.game) { this.game.frame(dt); E.pace(Math.min(ms, 100)); } else { // slow flight around the plaza behind the menus
      const a = this.t * 0.045 + 0.6, [w, h] = this.view.map.size, c = E.cam; c.position.set(w / 2 + Math.cos(a) * 7.2, 5.4, h / 2 + 1 + Math.sin(a) * 6.4); c.rotation.set(-0.06, Math.atan2(Math.cos(a), Math.sin(a)) + 0.25, 0); E.setFov(62); c.updateMatrixWorld(); this.view.update(dt, c);
    }
    E.render(this.t);
  }
}
const app = (window.app = new App()); app.boot();
