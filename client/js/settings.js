// Player settings, kept in this browser only.

const KEY = 'fuseline.settings.1';

export const KEYS = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  jump: ['Space', ''], crouch: ['KeyC', 'ControlLeft'], walk: ['ShiftLeft', ''],
  fire: ['Mouse0', ''], alt: ['Mouse2', ''], reload: ['KeyR', ''], use: ['KeyF', ''], drop: ['KeyG', ''], inspect: ['KeyY', ''],
  slot1: ['Digit1', ''], slot2: ['Digit2', ''], slot3: ['Digit3', ''], slot4: ['Digit4', ''], prev: ['WheelUp', ''], next: ['WheelDown', ''],
  ab0: ['KeyQ', ''], ab1: ['KeyE', ''], ab2: ['KeyV', ''], ab3: ['KeyX', ''],
  shop: ['KeyB', ''], score: ['Tab', ''], map: ['KeyM', ''], ping: ['Mouse1', 'KeyT'], radio: ['KeyZ', ''], chat: ['Enter', ''],
};
export const DEFAULTS = {
  name: '', sens: 0.4, scopeSens: 1, invertY: false, raw: true, toggleCrouch: false, toggleWalk: false, toggleAim: false,
  quality: 'auto', scale: 100, dynamic: true, target: 60, fpsLimit: 0, fov: 103, aa: 'auto', showFps: true, bob: true, bright: 100, fullscreen: true,
  master: 80, sfx: 100, music: 45, ambience: 60, hrtf: false,
  chColor: '#7dffb0', chLen: 6, chThick: 2, chGap: 3, chDot: false, chOutline: true, chDyn: true, chAlpha: 100,
  enemy: 'red', dmgNums: 'always', mapSpin: true, mapSize: 100, hudSize: 100, calm: false,
  keys: KEYS,
};
export const ENEMY = { red: 0xff3b30, magenta: 0xff3fd0, yellow: 0xffe02e };

function load() {
  let s = {}; try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* first run or blocked storage */ }
  const out = { ...DEFAULTS }; for (const k in DEFAULTS) if (k !== 'keys' && typeof s[k] === typeof DEFAULTS[k]) out[k] = s[k];
  out.keys = {}; for (const k in KEYS) { const v = s.keys && s.keys[k]; out.keys[k] = Array.isArray(v) && v.length === 2 && v.every((q) => typeof q === 'string') ? [...v] : [...KEYS[k]]; }
  return out;
}
export const S = load();
const subs = [];
export function onSettings(fn) { subs.push(fn); }
let timer = 0;
export function saveSettings(what) {
  for (const f of subs) f(what);
  clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode */ } }, 150);
}
export function resetSettings() { const n = S.name; Object.assign(S, structuredClone(DEFAULTS), { name: n }); saveSettings('all'); }

const NICE = { Space: 'SPACE', ShiftLeft: 'SHIFT', ShiftRight: 'R SHIFT', ControlLeft: 'CTRL', ControlRight: 'R CTRL', AltLeft: 'ALT', AltRight: 'R ALT', Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Mouse3: 'MOUSE 4', Mouse4: 'MOUSE 5', WheelUp: 'WHEEL UP', WheelDown: 'WHEEL DN', Tab: 'TAB', Enter: 'ENTER', Backquote: '`', Escape: 'ESC', CapsLock: 'CAPS', ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Minus: '-', Equal: '=' };
export const keyName = (c) => (!c ? '-' : NICE[c] || c.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'NUM ').toUpperCase());
/** Short label for an action, such as "F". */
export const keyFor = (a) => keyName(S.keys[a][0] || S.keys[a][1]);
