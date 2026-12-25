// Everything drawn over the 3D view during a match. DOM writes only happen when a value changes.

import * as THREE from 'three';
import { WEAPONS, WID, CLASSES, ARMOR } from '/shared/weapons.js';
import { AGENTS, ABILITY } from '/shared/agents.js';
import { curWeapon, abReady, abilityOf, canPlantHere, canDefuseHere, spreadOf, PLANT_T, DEFUSE_T } from '/shared/sim.js';
import { clamp, wrap, DEG, dist2 } from '/shared/math.js';
import { S, keyFor, onSettings, ENEMY } from './settings.js';
import { icon, iconImage, PIC } from './icons.js';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const ROUND = { 2: 'DOUBLE', 3: 'TRIPLE', 4: 'QUADRA', 5: 'FULL HOUSE' };
const RADIO = [['A', 'Go to site A'], ['B', 'Go to site B'], ['follow', 'Follow me'], ['hold', 'Hold your spot'], ['free', 'Do your own thing']];

const HTML = `
<div class="ov flash" data-k="flash"></div><div class="ov conc" data-k="conc"></div><div class="ov low" data-k="low"></div><div class="ov tint" data-k="tint"></div>
<div class="scope" data-k="scope"><i></i><b></b><u></u></div>
<div class="labels" data-k="labels"></div>
<canvas class="cross" data-k="cross" width="200" height="200"></canvas>
<svg class="hitm" data-k="hitm" viewBox="0 0 40 40"><path d="M6 6l9 9M34 6l-9 9M6 34l9-9M34 34l-9-9"/></svg>
<div class="dirs" data-k="dirs"></div>
<div class="mini" data-k="miniBox"><canvas data-k="mini"></canvas><span data-k="place"></span></div>
<div class="top" data-k="top"><div class="chips l" data-k="chipsL"></div><div class="sc me" data-k="s1">0</div><div class="clock"><small data-k="round"></small><b data-k="time">0:00</b><div class="fuse"><i data-k="fuse"></i></div></div><div class="sc foe" data-k="s2">0</div><div class="chips r" data-k="chipsR"></div></div>
<div class="feed" data-k="feed"></div>
<div class="banner" data-k="banner"></div>
<div class="medal" data-k="medal"></div>
<div class="prompt" data-k="prompt"></div>
<div class="act" data-k="act"><span data-k="actT"></span><div><i data-k="actB"></i><em></em></div></div>
<div class="toasts" data-k="toasts"></div>
<div class="vit" data-k="vit"><div class="hp"><b data-k="hp">100</b><div class="bar"><i data-k="hpB"></i></div></div><div class="sh" data-k="shW">${icon('shield')}<b data-k="sh">0</b></div></div>
<div class="abs" data-k="abs"></div>
<div class="gun" data-k="gun"><div><b data-k="mag"></b><span data-k="res"></span></div><img data-k="gunI" alt=""><small data-k="gunN"></small></div>
<div class="cash" data-k="cash"></div>
<div class="log" data-k="log"></div><input class="say" data-k="say" maxlength="120" placeholder="Message your team. Start with ! to reach everyone.">
<div class="radio" data-k="radio"></div>
<div class="death" data-k="death"></div><div class="spec" data-k="spec"></div>
<div class="perf" data-k="perf"></div>
<div class="big" data-k="big"><canvas data-k="bigC"></canvas></div>
<div class="score" data-k="score"></div>
<div class="shop" data-k="shop"></div>`;

export class Hud {
  constructor(app, el) {
    this.app = app; this.el = el; el.innerHTML = HTML; this.$ = {}; for (const e of el.querySelectorAll('[data-k]')) this.$[e.dataset.k] = e; this.c = {}; this.shopOn = false; this.typing = false; this.dirs = []; this.nums = []; this.lab = []; this.labN = 0; this.fr = 0; this.scoreOn = false; this.bigOn = false; this.g = null; this.miniImg = new Image();
    this.$.shop.addEventListener('click', (e) => this.shopClick(e, 0)); this.$.shop.addEventListener('contextmenu', (e) => { e.preventDefault(); this.shopClick(e, 1); }); this.$.shop.addEventListener('mouseover', (e) => { const t = e.target.closest('[data-w]'); if (t) this.stats(+t.dataset.w); });
    this.$.say.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Enter' || e.code === 'Escape') { e.preventDefault(); const v = this.$.say.value.trim(); if (v && e.code === 'Enter') { const all = v[0] === '!'; this.app.net.send({ t: 'chat', m: all ? v.slice(1) : v, team: !all }); } this.chatOff(); } });
    onSettings(() => { this.crossKey = ''; this.sizes(); }); this.sizes();
  }
  sizes() { this.el.style.setProperty('--hs', S.hudSize / 100); this.el.style.setProperty('--ms', S.mapSize / 100); this.el.style.setProperty('--foe', hex(ENEMY[S.enemy])); this.absKey = ''; }
  get modal() { return this.shopOn || this.typing; }
  /** Cached setters. */
  t(k, v) { if (this.c[k] !== v) { this.c[k] = v; this.$[k].textContent = v; } }
  h(k, v) { if (this.c['h' + k] !== v) { this.c['h' + k] = v; this.$[k].innerHTML = v; } }
  on(k, v) { v = !!v; if (this.c['o' + k] !== v) { this.c['o' + k] = v; this.$[k].classList.toggle('on', v); } }
  css(k, p, v) { const q = k + p; if (this.c[q] !== v) { this.c[q] = v; this.$[k].style.setProperty(p, v); } }

  attach(g) { this.g = g; this.c = {}; this.wipe(); this.$.feed.innerHTML = ''; this.$.log.innerHTML = ''; this.$.toasts.innerHTML = ''; this.$.banner.className = 'banner'; this.on('death', 0); this.on('score', 0); this.on('big', 0); this.scoreOn = this.bigOn = false; this.absKey = this.chipKey = ''; this.miniImg.src = `/assets/maps/${g.map.id}/mini.png`; this.el.classList.add('on'); this.el.dataset.mode = g.mode; }
  detach() { this.closeShop(true); this.chatOff(true); this.g = null; this.el.classList.remove('on'); }

  // ---------------------------------------------------------------- one-off messages
  toast(m) { const e = document.createElement('div'); e.textContent = m; this.$.toasts.append(e); while (this.$.toasts.children.length > 3) this.$.toasts.firstChild.remove(); setTimeout(() => e.remove(), 3200); }
  banner(a, b, kind = '', sec = 2.5) { const e = this.$.banner; e.innerHTML = `<b>${esc(a)}</b><span>${esc(b)}</span>`; e.className = 'banner ' + kind; void e.offsetWidth; e.classList.add('on'); clearTimeout(this.bt); this.bt = setTimeout(() => e.classList.remove('on'), sec * 1000); }
  say(who, m, kind) { const e = document.createElement('div'); e.className = kind || ''; e.innerHTML = `<b>${esc(who)}</b> ${esc(m)}`; this.$.log.append(e); while (this.$.log.children.length > 6) this.$.log.firstChild.remove(); setTimeout(() => e.remove(), 9000); }
  flashTint(c, a) { const e = this.$.tint; e.style.background = c; e.animate([{ opacity: S.calm ? a * 0.4 : a }, { opacity: 0 }], 450); }
  hitmark(head, dead) { const e = this.$.hitm; e.setAttribute('class', 'hitm' + (dead ? ' dead' : head ? ' head' : '')); e.animate([{ opacity: 1, transform: `translate(-50%,-50%) scale(${dead ? 1.5 : 1.15})` }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.4 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' }], dead ? 420 : 240); }
  number(x, y, z, dmg, head) { const e = document.createElement('b'); e.className = 'num' + (head ? ' head' : ''); e.textContent = Math.round(dmg); this.$.labels.append(e); this.nums.push({ x: x + (Math.random() - 0.5) * 0.4, y, z, t: 0, e }); }
  hurt(dmg, at) { this.hurtT = 1; if (!at) return; const e = document.createElement('i'); this.$.dirs.append(e); this.dirs.push({ ...at, t: 1.3, e }); if (this.dirs.length > 6) this.dirs.shift().e.remove(); }
  kill(name, n, head) { const e = this.$.medal; e.innerHTML = `<div class="nails">${'<i></i>'.repeat(Math.min(n, 5))}</div><b>${esc(name)}</b>${head ? icon('head') : ''}${ROUND[n] && this.g.rounds ? `<span>${ROUND[n]}</span>` : ''}`; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(this.mt); this.mt = setTimeout(() => e.classList.remove('on'), 1900); }
  ult(id) { const r = this.g.rows.get(id); if (!r) return; const a = AGENTS[r.agent], e = document.createElement('div'); e.className = 'fe ult ' + (this.g.foe(id) ? 'foe' : 'me'); e.innerHTML = `${icon(a.ab[3].id)}<b>${esc(r.name)}</b><span>${a.ab[3].name}</span>`; this.push(e); }
  sweep(foe) { const e = this.$.tint; e.style.background = `linear-gradient(90deg,transparent,${foe ? '#ff4b3e' : '#3f8cff'}55,transparent)`; e.animate([{ opacity: 1, transform: 'translateX(-100%)' }, { opacity: 1, transform: 'translateX(100%)' }], 900); }
  push(e) { this.$.feed.append(e); while (this.$.feed.children.length > 6) this.$.feed.firstChild.remove(); setTimeout(() => e.remove(), 6500); }
  feed(g, k) {
    const c = (id) => (id === g.id ? 'you' : g.foe(id) ? 'foe' : 'me'), e = document.createElement('div'); const how = k.w ? `<img src="${PIC.gun[k.w]}" alt="${WEAPONS[k.w].name}">` : ABILITY[k.ab] ? icon(k.ab) : icon({ fall: 'fall', charge: 'charge', fire: 'fire' }[k.ab] || 'skull'); e.className = 'fe ' + (k.by === g.id ? 'mine' : k.vic === g.id ? 'dead' : '');
    e.innerHTML = `${k.by && k.by !== k.vic ? `<b class="${c(k.by)}">${esc(g.name(k.by))}</b>` : ''}${how}${k.bang ? icon('wall') : ''}${k.head ? icon('head') : ''}<b class="${c(k.vic)}">${esc(g.name(k.vic))}</b>`; this.push(e);
  }
  roundStart() { this.on('death', 0); this.$.medal.classList.remove('on'); this.absKey = ''; }
  roundEnd(a, b, me, mvp, n) { this.banner(a, b + (mvp && n > 1 ? `. ${mvp.name} took ${n}` : ''), me ? 'good' : 'bad', 4.6); }
  alive() { this.on('death', 0); }
  wipe() { for (const d of this.dirs) d.e.remove(); for (const n of this.nums) n.e.remove(); this.dirs.length = this.nums.length = 0; }
  death(g, { by, w, ab, hp, rep }) {
    const r = g.rows.get(by), how = w ? WEAPONS[w].name : ABILITY[ab] ? ABILITY[ab].name : { fall: 'a long fall', charge: 'the charge', fire: 'fire' }[ab] || 'bad luck'; this.$.death.innerHTML = `${r && by !== g.id ? `<img src="${PIC.agent[r.agent]}" alt=""><div><small>Taken down by</small><b>${esc(r.name)}</b><span>${how} &middot; ${Math.ceil(hp)} health left</span></div>` : `<div><small>Taken down by</small><b>${how}</b></div>`}<table>${rep.map(([id, d, t]) => `<tr><td>${esc(g.name(id))}</td><td>${Math.round(d)} dealt</td><td>${Math.round(t)} taken</td></tr>`).join('')}</table>`; this.on('death', 1); clearTimeout(this.dt); this.dt = setTimeout(() => this.on('death', 0), g.rounds ? 6500 : 2600);
  }

  // ---------------------------------------------------------------- toggles
  chatOn() { if (!this.g || this.shopOn) return; this.typing = true; this.app.input.clear(); this.$.say.classList.add('on'); this.$.say.value = ''; setTimeout(() => this.$.say.focus(), 0); }
  chatOff() { if (!this.typing) return; this.typing = false; this.$.say.classList.remove('on'); this.$.say.blur(); }
  radioOn() { const g = this.g; if (!g || g.ffa || g.mode === 'range') return; if (this.radioO) { this.radioOff(); return; } this.radioO = true; this.$.radio.innerHTML = '<small>BOT ORDERS</small>' + RADIO.map(([, n], i) => `<div><kbd>${i + 1}</kbd>${n}</div>`).join(''); this.on('radio', 1); clearTimeout(this.rt); this.rt = setTimeout(() => this.radioOff(), 5000); }
  radioOff() { this.radioO = false; this.on('radio', 0); }
  /** Number keys go to the order menu while it is open. */
  raw(code) { if (!this.radioO) return false; const m = /^Digit([1-5])$/.exec(code); if (!m) return false; this.app.net.send({ t: 'radio', c: RADIO[m[1] - 1][0] }); this.radioOff(); return true; }

  // ---------------------------------------------------------------- shop
  toggleShop() { if (this.shopOn) this.closeShop(); else this.openShop(); }
  openShop() {
    const g = this.g; if (!g || this.typing) return; if (g.mode === 'duel') { this.toast('Everyone gets the same gun in a duel'); return; } if (g.mode === 'plant' && g.st.phase !== 'buy') { this.toast('The shop is only open before the round'); return; } if (!g.ps.alive) return;
    this.shopOn = true; this.shopDirty = true; this.on('shop', 1); this.app.input.unlock(); this.drawShop(); this.stats(g.ps.w1 || g.ps.w2 || 1);
  }
  closeShop(quiet) { if (!this.shopOn) return; this.shopOn = false; this.on('shop', 0); if (!quiet) this.app.input.lock().then((ok) => { if (!ok) this.app.needClick(); }); }
  drawShop() {
    const g = this.g, s = g.ps, econ = g.mode === 'plant', ag = AGENTS[s.agent], can = (p) => !econ || g.cr >= p; const key = [g.cr, s.w1, s.w2, s.sh, s.c0, s.c1, s.c2, s.agent, this.rdy()].join(); if (key === this.shopKey && !this.shopDirty) return; this.shopKey = key; this.shopDirty = false;
    const gun = (w) => { const own = s.w1 === w.idx || s.w2 === w.idx; return `<button class="gc ${own ? 'own' : can(w.price) ? '' : 'no'}" data-b="w:${w.id}" data-w="${w.idx}"><img src="${PIC.gun[w.idx]}" alt=""><b>${w.name}</b><span>${own ? 'OWNED' : econ ? (w.price ? '&#8353; ' + w.price : 'FREE') : ''}</span></button>`; };
    const cols = CLASSES.map(([c, n]) => `<section><h4>${n}</h4>${WEAPONS.filter((w) => w && w.cls === c).map(gun).join('')}</section>`).join('');
    const vest = econ ? `<h4>VESTS</h4>${ARMOR.filter((a) => a.sh).map((a) => `<button class="vc ${s.sh >= a.sh ? 'own' : can(a.price) ? '' : 'no'}" data-b="a:${a.id}">${icon('shield')}<b>${a.name}</b><span>&#8353; ${a.price}</span></button>`).join('')}` : '';
    const abs = econ ? `<h4>${ag.name}</h4>${ag.ab.slice(0, 3).map((a, k) => `<button class="ac ${!a.cost ? 'free' : s['c' + k] >= a.max ? 'own' : can(a.cost) ? '' : 'no'}" data-b="b:${k}" ${a.cost ? '' : 'disabled'} title="${esc(a.desc)}">${icon(a.id)}<b>${a.name}</b><em>${'<i class="f"></i>'.repeat(s['c' + k])}${'<i></i>'.repeat(Math.max(0, a.max - s['c' + k]))}</em><span>${a.cost ? '&#8353; ' + a.cost : 'FREE EACH ROUND'}</span></button>`).join('')}` : '';
    if (!this.$.shop.firstChild) this.$.shop.innerHTML = '<div class="panel"><header></header><div class="cols"></div><aside><div class="extra"></div><div class="stats"></div></aside><footer></footer></div>'; const q = (x) => this.$.shop.querySelector(x);
    q('header').innerHTML = `<h2>SHOP</h2><p>${econ ? 'Click to buy, right-click to sell back' : 'Everything is free here'}</p><b class="cr">${econ ? '&#8353; ' + g.cr : ''}</b><b class="tm"></b>`; q('.cols').innerHTML = cols; q('.extra').innerHTML = vest + abs; q('footer').innerHTML = `${econ ? `<button class="btn ${this.rdy() ? 'yes' : ''}" data-x="ready">${this.rdy() ? 'READY &#10003;' : 'READY UP'}</button>` : ''}<button class="btn ghost" data-x="close">CLOSE <kbd>${keyFor('shop')}</kbd></button>`;
  }
  rdy() { const r = this.g.rows.get(this.g.id); return r && r.ready ? 1 : 0; }
  stats(i) { const w = WEAPONS[i], e = this.$.shop.querySelector('.stats'); if (!w || !e) return; const bar = (n, v, k) => `<div><span>${n}</span><i style="--v:${clamp(k, 0.04, 1)}"></i><b>${v}</b></div>`, d = w.dmg[0], p = w.pellets; e.innerHTML = `<h3>${w.name}</h3><p>${w.blurb}</p>${bar('Head', Math.round(d[1]) + (p > 1 ? '×' + p : ''), (d[1] * p) / 200)}${bar('Body', Math.round(d[2]) + (p > 1 ? '×' + p : ''), (d[2] * p) / 150)}${bar('Fire rate', w.rps + '/s', w.rps / 16)}${bar('Magazine', w.mag, w.mag / 60)}${bar('Mobility', Math.round(w.move * 100) + '%', (w.move - 0.7) / 0.3)}<small>${[w.auto ? 'Automatic' : w.burst ? 'Burst' : 'Single shot', w.silent ? 'Suppressed' : '', w.scope ? 'Scoped' : '', w.pen > 0.8 ? 'Shoots through walls' : ''].filter(Boolean).join(' &middot; ')}</small>`; }
  shopClick(e, sell) { const x = e.target.closest('[data-x]'); if (x) { if (x.dataset.x === 'close') this.closeShop(); else this.app.net.send({ t: 'ready' }); return; } const b = e.target.closest('[data-b]'); if (!b) return; const own = b.classList.contains('own') && b.dataset.b[0] !== 'b'; this.app.net.send({ t: sell || own ? 'sell' : 'buy', i: b.dataset.b }); }

  // ---------------------------------------------------------------- scoreboard
  drawScore() {
    const g = this.g, all = [...g.rows.values()].sort((a, b) => b.k - a.k || a.d - b.d), row = (r) => { const m = g.rem.get(r.id), al = r.id === g.id ? g.ps.alive : m && m.fl & 1, foe = g.foe(r.id), a = AGENTS[r.agent]; return `<tr class="${r.id === g.id ? 'you' : ''} ${al ? '' : 'out'}"><td><img src="${PIC.agent[r.agent]}" alt=""></td><td><b>${esc(r.name)}</b><small>${a.name}</small></td><td>${foe && g.mode !== 'range' && !g.ffa ? '' : `${Math.min(r.ult, a.ab[3].pts)}/${a.ab[3].pts}`}</td><td>${r.k}</td><td>${r.d}</td><td>${r.a}</td><td>${r.k + r.d ? Math.round((r.hs || 0) * 100) / 100 || 0 : 0}</td><td>${foe || g.mode !== 'plant' ? '' : '&#8353; ' + r.cr}</td><td>${r.bot ? 'BOT' : r.ping + ' ms'}</td></tr>`; };
    const tb = (l, c, n) => `<div class="tb ${c}"><h3>${n}</h3><table><thead><tr><th></th><th></th><th>ULT</th><th>K</th><th>D</th><th>A</th><th>HEADSHOTS</th><th>CREDITS</th><th>PING</th></tr></thead><tbody>${l.map(row).join('')}</tbody></table></div>`;
    this.h('score', g.ffa ? tb(all, 'me', 'DEATHMATCH') : tb(all.filter((r) => r.team === g.team), 'me', g.mode === 'plant' ? (g.team === g.st.atk ? 'YOUR TEAM: ATTACKING' : 'YOUR TEAM: DEFENDING') : 'YOUR TEAM') + tb(all.filter((r) => r.team !== g.team), 'foe', g.mode === 'range' ? 'TARGETS' : 'ENEMY TEAM'));
  }

  // ---------------------------------------------------------------- every frame
  update(g, dt) {
    this.fr++; const s = g.ps, w = curWeapon(s), st = g.st, left = g.left(), half = this.fr & 1;
    this.cross(g, s, w); this.over(g, s, w, dt); this.world(g, dt);
    for (let i = this.dirs.length - 1; i >= 0; i--) { const d = this.dirs[i]; d.t -= dt; if (d.t <= 0) { d.e.remove(); this.dirs.splice(i, 1); continue; } const a = wrap(Math.atan2(-(d.x - g.cam.x), -(d.z - g.cam.z)) - g.E.cam.rotation.y); d.e.style.transform = `rotate(${-a}rad)`; d.e.style.opacity = Math.min(1, d.t); }
    if (half) this.map(g, this.$.mini, false); if (this.bigOn && half) this.map(g, this.$.bigC, true); if (!half) return;

    // clock and score
    const sec = Math.ceil(left), pl = st.phase === 'planted'; this.t('time', st.phase === 'wait' ? 'WAIT' : g.mode === 'range' ? 'OPEN' : pl ? '\u26A1' : st.phase === 'end' || st.phase === 'over' ? '-' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`); if (st.end !== this.endK) { this.endK = st.end; this.total = Math.max(1, left); } this.css('fuse', '--k', pl ? '1' : clamp(left / this.total, 0, 1).toFixed(3)); this.$.top.classList.toggle('hot', pl || (st.phase === 'live' && g.mode === 'plant' && left < 15)); this.t('round', st.phase === 'buy' ? (g.mode === 'plant' ? 'BUY PHASE' : 'GET READY') : g.rounds ? 'ROUND ' + st.round : g.ffa ? 'FIRST TO 30' : 'PRACTICE');
    if (g.ffa) { const rows = [...g.rows.values()], me = g.rows.get(g.id), top = Math.max(0, ...rows.filter((r) => r.id !== g.id).map((r) => r.k)); this.t('s1', String(me ? me.k : 0)); this.t('s2', String(top)); } else { this.t('s1', String(g.team === 1 ? st.s1 : st.s2)); this.t('s2', String(g.team === 1 ? st.s2 : st.s1)); } this.on('top', 1); this.chips(g);

    // own numbers, or those of the teammate being watched
    const r = !s.alive && g.spec ? g.rem.get(g.spec) : null, hp = s.alive ? Math.ceil(s.hp) : r ? r.hp : 0; this.on('vit', s.alive || r); this.t('hp', String(hp)); this.css('hpB', '--k', (hp / 100).toFixed(2)); this.$.vit.classList.toggle('lowhp', hp <= 30); this.on('shW', s.alive && s.sh > 0); this.t('sh', String(Math.ceil(s.sh)));
    this.on('gun', s.alive); if (s.alive) { const k = s.slot, ab = k >= 5 ? abilityOf(s, k - 5) : null; if (w) { this.pic('gunI', PIC.gun[w.idx]); this.t('gunN', w.name); this.t('mag', w.mag ? String(s['m' + k]) : ''); this.t('res', w.mag ? (s.relT > 0 ? 'reloading' : '/ ' + (s.inf ? '\u221E' : s['r' + k])) : ''); this.$.gun.classList.toggle('dry', !!w.mag && s['m' + k] <= w.mag * 0.25); } else { this.pic('gunI', ''); this.t('gunN', ab ? ab.name : 'The charge'); this.t('mag', ''); this.t('res', ab ? (ab.kind === 'throw' ? 'LMB throw, RMB short toss' : 'LMB to use') : 'Hold LMB at a site'); } }
    this.on('abs', s.alive); this.abil(g, s); this.on('cash', g.mode === 'plant' && s.alive); this.t('cash', '\u20A1 ' + g.cr);

    // hints
    let p = ''; if (s.alive && !s.act && !this.shopOn) { if (canPlantHere(s, g.env)) p = `Hold <kbd>${keyFor('use')}</kbd> to plant the charge`; else if (canDefuseHere(s, g.env)) p = `Hold <kbd>${keyFor('use')}</kbd> to defuse`; else { let b = null, bd = 1.9; for (const i of g.fx.items.values()) { const d = Math.hypot(i.x - s.x, i.z - s.z); if (i.kind === 'w' && d < bd && Math.abs(i.y - s.y) < 1.5) { bd = d; b = i; } } if (b) p = `<kbd>${keyFor('use')}</kbd> Pick up ${WEAPONS[b.wid].name}`; else if (st.phase === 'buy' && g.mode === 'plant') p = `<kbd>${keyFor('shop')}</kbd> Open the shop`; else if ((g.mode === 'range' || g.ffa) && g.t < 14) p = `<kbd>${keyFor('shop')}</kbd> Pick any gun`; } } this.h('prompt', p); this.on('prompt', p);
    this.on('act', s.alive && s.act); if (s.act) { this.t('actT', s.act === 1 ? 'PLANTING' : 'DEFUSING'); this.css('actB', '--k', clamp(s.actT / (s.act === 1 ? PLANT_T : DEFUSE_T), 0, 1).toFixed(3)); this.$.act.classList.toggle('def', s.act === 2); }
    this.on('spec', !s.alive && r); if (r) this.h('spec', `<small>WATCHING</small><b>${esc(g.name(r.id))}</b><span>LMB for the next teammate</span>`); if (this.shopOn) { this.drawShop(); const e = this.$.shop.querySelector('.tm'); if (e) e.textContent = g.mode === 'plant' ? sec + ' s' : ''; }
    if (this.scoreOn && this.fr % 10 < 2) this.drawScore(); if (this.fr % 20 < 2) { const me = g.rows.get(g.id); this.t('perf', S.showFps ? `${Math.round(1000 / Math.max(1, g.E.ms))} fps  ${me ? me.ping : 0} ms` : ''); let n = ''; for (const c of g.map.callouts) if (g.cam.x >= c.x0 && g.cam.x <= c.x1 && g.cam.z >= c.z0 && g.cam.z <= c.z1) { n = c.name; break; } this.t('place', n); }
  }
  pic(k, src) { if (this.c[k] !== src) { this.c[k] = src; if (src) this.$[k].src = src; this.$[k].style.visibility = src ? '' : 'hidden'; } }
  score(on) { this.scoreOn = !!on; if (on) this.drawScore(); this.on('score', on); }
  big(on) { this.bigOn = on; this.on('big', on); }

  chips(g) {
    if (g.ffa || g.mode === 'range') { this.h('chipsL', ''); this.h('chipsR', ''); return; } let L = '', R = '', key = ''; const one = (r) => { const m = g.rem.get(r.id), me = r.id === g.id, al = me ? g.ps.alive : m && m.fl & 1, foe = g.foe(r.id), hp = me ? g.ps.hp : m ? m.hp : 0; key += r.id + ':' + r.agent + (al ? 1 : 0) + (foe ? '' : Math.round(hp / 5)) + (r.ult >= AGENTS[r.agent].ab[3].pts); return `<div class="chip ${al ? '' : 'out'} ${me ? 'you' : ''}"><img src="${PIC.agent[r.agent]}" alt="">${foe ? '' : `<i style="--k:${clamp(hp / 100, 0, 1).toFixed(2)}"></i>`}</div>`; };
    for (const r of g.rows.values()) if (g.foe(r.id)) R += one(r); else L += one(r); if (key !== this.chipKey) { this.chipKey = key; this.$.chipsL.innerHTML = L; this.$.chipsR.innerHTML = R; }
  }
  abil(g, s) {
    const a = AGENTS[s.agent].ab; let key = s.agent + '|' + s.slot + '|' + (s.supT > 0) + (g.ffa ? 'x' : ''); for (let k = 0; k < 4; k++) key += k < 3 ? `${s['c' + k]},${Math.ceil(s['d' + k])};` : `${s.c3},${s.ux}`; key += s.mk; if (key === this.absKey) return; this.absKey = key; if (g.ffa) { this.$.abs.innerHTML = ''; return; }
    this.$.abs.innerHTML = a.map((b, k) => { const rd = abReady(s, k), u = k === 3; return `<div class="ab ${rd ? 'rd' : ''} ${s.slot === 5 + k ? 'sel' : ''} ${u ? 'ul' : ''} ${s.supT > 0 ? 'jam' : ''}">${icon(b.id)}${!u && s['d' + k] > 0 && !s['c' + k] ? `<u>${Math.ceil(s['d' + k])}</u>` : ''}<em>${u ? (s.ux ? '<i class="f"></i>'.repeat(s.ux) : `<i class="p" style="--k:${clamp(s.c3 / b.pts, 0, 1)}"></i>`) : '<i class="f"></i>'.repeat(s['c' + k]) + '<i></i>'.repeat(Math.max(0, b.max - s['c' + k]))}</em><kbd>${keyFor('ab' + k)}</kbd></div>`; }).join('');
  }

  // ---------------------------------------------------------------- crosshair and screen effects
  cross(g, s, w) {
    const H = innerHeight, k = Math.max(1, H / 1080), zoomed = s.zoom && w && w.ads, scope = zoomed && w.scope; let gap = S.chGap * k, show = s.alive && !scope && !this.shopOn; if (S.chDyn && w && w.cls !== 'melee' && s.alive) { const sp = spreadOf(s, w); gap = Math.max(gap, (Math.tan(sp * DEG) / Math.tan((g.E.fov * DEG) / 2)) * (H / 2)); } gap = Math.round(Math.min(gap, 70 * k) * 2) / 2; this.on('cross', show);
    const key = `${gap}|${zoomed ? 1 : 0}|${k}`; if (key === this.crossKey) return; this.crossKey = key; const c = this.$.cross, d = Math.min(2, devicePixelRatio || 1), n = Math.round(200 * k); if (c.width !== n * d) { c.width = c.height = n * d; c.style.width = c.style.height = n + 'px'; } const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, (n * d) / 2, (n * d) / 2); x.clearRect(-n, -n, 2 * n, 2 * n); const L = S.chLen * k, T = Math.max(1, Math.round(S.chThick * k)), o = 1; x.globalAlpha = S.chAlpha / 100;
    const bars = zoomed ? [] : [[gap, -T / 2, L, T], [-gap - L, -T / 2, L, T], [-T / 2, gap, T, L], [-T / 2, -gap - L, T, L]]; if (S.chDot || zoomed) bars.push([-T / 2, -T / 2, T, T]); if (S.chOutline) { x.fillStyle = 'rgba(0,0,0,.75)'; for (const b of bars) x.fillRect(b[0] - o, b[1] - o, b[2] + 2 * o, b[3] + 2 * o); } x.fillStyle = S.chColor; for (const b of bars) x.fillRect(...b);
  }
  over(g, s, w, dt) {
    const f = g.blind > 0 ? clamp(g.blind / Math.min(g.blindD, 0.9), 0, 1) : 0; this.css('flash', 'opacity', f.toFixed(2)); this.$.flash.classList.toggle('calm', S.calm); this.css('conc', 'opacity', clamp(g.conc, 0, 1).toFixed(2)); this.hurtT = Math.max(0, (this.hurtT || 0) - dt * 2.4); const lo = s.alive ? Math.max(this.hurtT * 0.7, s.hp < 35 ? 0.35 + Math.sin(g.t * 5) * 0.1 : 0) : 0; this.css('low', 'opacity', lo.toFixed(2)); this.on('scope', s.alive && w && w.scope && g.vm.ads > 0.82);
  }

  /** Names, marks, objective icons and damage numbers that stick to points in the world. */
  world(g, dt) {
    this.labN = 0; const c = g.cam, fwd = this.fw || (this.fw = new THREE.Vector3()); g.E.cam.getWorldDirection(fwd); this.W = innerWidth; this.H = innerHeight;
    for (const r of g.rem.values()) { if (!(r.fl & 1) || g.foe(r.id) || g.spec === r.id) continue; const d = Math.hypot(r.s.x - c.x, r.s.z - c.z); this.label(g, r.s.x, r.s.y + 2.05 - r.s.cr * 0.5, r.s.z, `<b>${esc(g.name(r.id))}</b><i style="--k:${(r.hp / 100).toFixed(2)}"></i>`, 'ally', d > 40 ? 0.5 : 0.9); }
    for (const m of g.marks) this.label(g, m.x, m.y + 0.2, m.z, `${icon('ping')}<b>${esc(g.name(m.id))}</b><span>${Math.round(Math.hypot(m.x - c.x, m.z - c.z))} m</span>`, 'mark', Math.min(1, 6 - m.t), 1);
    if (g.env.charge) this.label(g, g.env.charge.x, g.env.charge.y + 0.7, g.env.charge.z, icon('charge'), 'chg hot', 1, 1); else if (g.dropped && g.team === g.st.atk) this.label(g, g.dropped.x, g.dropped.y + 0.7, g.dropped.z, icon('charge'), 'chg', 1, 1);
    if (g.mode === 'plant' && (g.st.phase === 'buy' || (g.ps.charge && g.st.phase === 'live'))) for (const q of g.map.sites) this.label(g, (q.x0 + q.x1) / 2, q.y + 3, (q.z0 + q.z1) / 2, q.id, 'site', 0.85, 1);
    for (let i = this.labN; i < this.lab.length; i++) if (this.lab[i].on) { this.lab[i].on = 0; this.lab[i].e.style.display = 'none'; }
    for (let i = this.nums.length - 1; i >= 0; i--) { const n = this.nums[i]; n.t += dt; if (n.t > 0.9) { n.e.remove(); this.nums.splice(i, 1); continue; } const p = this.proj(g, n.x, n.y + n.t * 0.7, n.z); n.e.style.opacity = p.back ? 0 : Math.min(1, (0.9 - n.t) * 3); n.e.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)`; }
  }
  proj(g, x, y, z) { const v = this.pv || (this.pv = new THREE.Vector3()), b = (x - g.cam.x) * this.fw.x + (y - g.cam.y) * this.fw.y + (z - g.cam.z) * this.fw.z; v.set(x, y, z).project(g.E.cam); return { x: (v.x * 0.5 + 0.5) * this.W, y: (-v.y * 0.5 + 0.5) * this.H, back: b < 0.1 }; }
  label(g, x, y, z, html, cls, a, edge) {
    const p = this.proj(g, x, y, z); if (edge) { if (p.back) { p.x = this.W - p.x; p.y = this.H * 0.85; } p.x = clamp(p.x, 46, this.W - 46); p.y = clamp(p.y, 90, this.H - 120); } else if (p.back || p.x < -60 || p.x > this.W + 60) return;
    let l = this.lab[this.labN++]; if (!l) { l = { e: document.createElement('div'), h: '', c: '', on: 0 }; this.$.labels.append(l.e); this.lab.push(l); } if (!l.on) { l.on = 1; l.e.style.display = ''; } if (l.h !== html) { l.h = html; l.e.innerHTML = html; } if (l.c !== cls) { l.c = cls; l.e.className = 'wl ' + cls; } l.e.style.opacity = a; l.e.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`;
  }

  // ---------------------------------------------------------------- minimap
  map(g, c, big) {
    const im = this.miniImg; if (!im.complete || !im.width) return; const d = Math.min(2, devicePixelRatio || 1), W = Math.round(c.clientWidth * d), H = Math.round(c.clientHeight * d); if (!W) return; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const x = c.getContext('2d'), [mw, mh] = g.map.size, spin = !big && S.mapSpin, k = spin ? W / 50 : Math.min(W / mw, H / mh) * 0.97, me = g.ps.alive || !g.spec ? g.ps : g.rem.get(g.spec).s, yaw = g.ps.alive ? g.yaw : me.yaw || 0; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H);
    if (g.bits & 3 && !big) { x.fillStyle = '#0e1512'; x.fillRect(0, 0, W, H); for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(200,220,210,${Math.random() * 0.35})`; x.fillRect(Math.random() * W, Math.random() * H, 14 * d, 2 * d); } return; }
    x.translate(W / 2, H / 2); if (spin) { x.rotate(yaw); x.scale(k, k); x.translate(-me.x, -me.z); } else { x.scale(k, k); x.translate(-mw / 2, -mh / 2); } const u = d / k; x.globalAlpha = 0.86; x.drawImage(im, 0, 0, im.width / 10, im.height / 10); x.globalAlpha = 1; const text = (t, px, pz, s, col) => { x.save(); x.translate(px, pz); if (spin) x.rotate(-yaw); x.fillStyle = col; x.font = `900 ${s * u}px "Big Shoulders", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 0, 0); x.restore(); }, img = (id, px, pz, s, col) => { const q = iconImage(id, col); if (!q.complete) return; x.save(); x.translate(px, pz); if (spin) x.rotate(-yaw); x.drawImage(q, (-s / 2) * u, (-s / 2) * u, s * u, s * u); x.restore(); };
    if (g.mode === 'plant') for (const q of g.map.sites) { x.fillStyle = 'rgba(255,199,44,.22)'; x.fillRect(q.x0, q.z0, q.x1 - q.x0, q.z1 - q.z0); text(q.id, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, big ? 34 : 20, '#ffc72c'); } if (big) for (const q of g.map.callouts) text(q.name, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2 + (/Court|Grove/.test(q.name) ? 6 : 0), 13, '#f3f1e7');
    for (const q of g.fx.smokes.values()) { x.fillStyle = 'rgba(190,180,215,.6)'; if (!q.curtain) { x.beginPath(); x.arc(q.x, q.z, q.r, 0, 7); x.fill(); } } for (const q of g.fx.gads.values()) if (q.team === g.team) { x.fillStyle = '#6fc3ff'; x.fillRect(q.x - 2 * u, q.z - 2 * u, 4 * u, 4 * u); }
    const arrow = (px, pz, yw, col, s) => { x.save(); x.translate(px, pz); x.rotate(-yw); x.fillStyle = col; x.strokeStyle = 'rgba(0,0,0,.7)'; x.lineWidth = 1.2 * u; x.beginPath(); x.moveTo(0, -s * u); x.lineTo(s * 0.72 * u, s * 0.75 * u); x.lineTo(0, s * 0.35 * u); x.lineTo(-s * 0.72 * u, s * 0.75 * u); x.closePath(); x.fill(); x.stroke(); x.restore(); };
    const foeC = hex(ENEMY[S.enemy]); for (const r of g.rem.values()) { if (!(r.fl & 1)) continue; if (!g.foe(r.id)) { arrow(r.s.x, r.s.z, r.s.yaw, r.fl & 2048 ? '#ffc72c' : '#6fc3ff', 7); continue; } if (r.fl & 512) { x.fillStyle = foeC; x.strokeStyle = '#000'; x.lineWidth = 1.2 * u; x.beginPath(); x.arc(r.s.x, r.s.z, 4.6 * u, 0, 7); x.fill(); x.stroke(); g.mini.ghosts.set(r.id, { x: r.s.x, z: r.s.z, t: g.t }); } } for (const [id, q] of g.mini.ghosts) { const a = g.t - q.t; if (a > 3.5) g.mini.ghosts.delete(id); else if (a > 0.1) { x.globalAlpha = 1 - a / 3.5; text('?', q.x, q.z, 15, foeC); x.globalAlpha = 1; } }
    if (g.env.charge) img('charge', g.env.charge.x, g.env.charge.z, 17, '#ff4b3e'); else if (g.dropped && g.team === g.st.atk) img('charge', g.dropped.x, g.dropped.z, 16, '#ffc72c'); for (const m of g.marks) img('ping', m.x, m.z, 15, '#fff'); if (g.ps.alive) { x.save(); x.translate(me.x, me.z); x.rotate(-yaw); const q = x.createRadialGradient(0, 0, 0, 0, 0, 13); q.addColorStop(0, 'rgba(255,255,255,.4)'); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 13, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85); x.fill(); x.restore(); arrow(me.x, me.z, yaw, '#fff', 8.5); }
  }
}
export { WID, dist2 };
