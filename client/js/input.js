// Keyboard and mouse. Turns key bindings into the button bits the simulation understands.

import { BTN } from '/shared/sim.js';
import { S, onSettings } from './settings.js';

const HOLD = { forward: BTN.F, back: BTN.B, left: BTN.L, right: BTN.R, jump: BTN.JUMP, crouch: BTN.CROUCH, walk: BTN.WALK, fire: BTN.FIRE, alt: BTN.ALT, reload: BTN.RELOAD, use: BTN.USE, drop: BTN.DROP, inspect: BTN.INSPECT };

export class Input {
  constructor(el) {
    this.el = el; this.held = new Set(); this.dx = 0; this.dy = 0; this.tap = 0; this.locked = false; this.typing = false; this.play = false; this.on = {}; this.any = null; this.tog = { crouch: 0, walk: 0, alt: 0 }; this.onLock = () => {}; this.wantLock = false;
    this.map(); onSettings((w) => { if (w === 'keys' || w === 'all') this.map(); });
    addEventListener('keydown', (e) => this.key(e, e.code, 1)); addEventListener('keyup', (e) => this.key(e, e.code, 0));
    addEventListener('mousedown', (e) => { if (this.locked || this.any) this.key(e, 'Mouse' + e.button, 1); }); addEventListener('mouseup', (e) => this.key(e, 'Mouse' + e.button, 0));
    addEventListener('wheel', (e) => { if (!this.locked && !this.any) return; const c = e.deltaY < 0 ? 'WheelUp' : 'WheelDown'; this.key(e, c, 1); this.key(e, c, 0); }, { passive: true });
    addEventListener('contextmenu', (e) => { if (this.play || this.any) e.preventDefault(); });
    document.addEventListener('mousemove', (e) => { if (!this.locked) return; const x = e.movementX, y = e.movementY; if (Math.abs(x) > 900 || Math.abs(y) > 900) return; this.dx += x; this.dy += y; }); // some drivers report a huge jump when the pointer locks
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; if (!this.locked) this.clear(); this.onLock(this.locked); });
    addEventListener('blur', () => this.clear());
  }
  map() { this.by = new Map(); for (const a in S.keys) for (const c of S.keys[a]) if (c) { if (!this.by.has(c)) this.by.set(c, []); this.by.get(c).push(a); } }
  clear() { this.held.clear(); this.tap = 0; this.dx = this.dy = 0; }

  key(e, code, down) {
    if (this.any && down) { e.preventDefault(); const f = this.any; this.any = null; f(code); return; } // rebinding
    const t = e.target; if (t && t.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'range' && t.type !== 'checkbox') return;
    if (!this.play) return;
    const list = this.by.get(code); if (code === 'Escape') { if (down && this.on.escape) this.on.escape(); return; }
    if (!code.startsWith('Mouse') && !code.startsWith('Wheel') && !/^F\d+$/.test(code)) e.preventDefault();
    if (!list) { if (down && !e.repeat && this.on.raw) this.on.raw(code); return; }
    if (down) { if (e.repeat || this.held.has(code)) return; if (!code.startsWith('Wheel')) this.held.add(code); if (this.on.raw && this.on.raw(code)) return; } else this.held.delete(code);
    for (const a of list) {
      if (down) { this.tap |= HOLD[a] || 0; if (a === 'crouch' && S.toggleCrouch) this.tog.crouch ^= 1; if (a === 'walk' && S.toggleWalk) this.tog.walk ^= 1; if (a === 'alt' && S.toggleAim) this.tog.alt ^= 1; }
      const f = this.on[a]; if (f) f(down);
    }
  }
  is(a) { const k = S.keys[a]; return (k[0] && this.held.has(k[0])) || (k[1] && this.held.has(k[1])); }

  /** Button bits for one simulation tick. Quick taps between ticks are never lost. */
  bits(scoped) {
    let b = this.tap; this.tap = 0; for (const a in HOLD) if (this.is(a)) b |= HOLD[a];
    if (S.toggleCrouch) b = this.tog.crouch ? b | BTN.CROUCH : b & ~BTN.CROUCH; if (S.toggleWalk) b = this.tog.walk ? b | BTN.WALK : b & ~BTN.WALK; if (S.toggleAim && !scoped) b = this.tog.alt ? b | BTN.ALT : b & ~BTN.ALT;
    return b;
  }

  async lock() {
    if (this.locked) return true; this.wantLock = true;
    try { const p = this.el.requestPointerLock(S.raw ? { unadjustedMovement: true } : undefined); if (p) await p; } catch (err) {
      if (err && err.name === 'NotSupportedError') { try { const q = this.el.requestPointerLock(); if (q) await q; } catch { return false; } }
      else if (err && err.name === 'WrongDocumentError') { this.free = true; this.locked = true; this.onLock(true); } // embedded browsers without mouse capture: follow the bare cursor
      else return false;
    }
    return true;
  }
  unlock() { this.wantLock = false; if (this.free) { this.free = false; this.locked = false; this.onLock(false); return; } if (document.pointerLockElement) document.exitPointerLock(); }
}

/** Fullscreen also lets us keep Ctrl+W and friends from closing the tab, where the browser supports it. */
export async function goFullscreen() {
  if (document.fullscreenElement) return; try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { return; }
  try { if (navigator.keyboard && navigator.keyboard.lock) await navigator.keyboard.lock(['KeyW', 'KeyT', 'KeyN', 'KeyR', 'KeyS', 'KeyD', 'KeyQ', 'Tab', 'ControlLeft', 'AltLeft']); } catch { /* optional */ }
}
