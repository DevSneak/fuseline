// Menus: home, lobby, agent select, loading, pause, settings and the end screen.

import { AGENTS, ROLES } from '/shared/agents.js';
import { MAP_LIST } from '/shared/maps/index.js';
import { S, saveSettings, resetSettings, keyFor } from './settings.js';
import { icon, PIC } from './icons.js';
import { esc, hex } from './hud.js';
import { QUALITY } from './engine.js';
import { goFullscreen } from './input.js';

const MAP = MAP_LIST[0], APP = /Electron/.test(navigator.userAgent);
const TIPS = ['Walking is silent. Running can be heard about 25 metres away.', 'Stop moving before you shoot. Guns are far more accurate when you stand still.', 'Headshots do three to four times the damage.', 'Right-click a gun in the shop to sell it back.', 'Defusing halfway is saved. You can finish it later.', 'Middle mouse marks a spot for your team.', 'Losing rounds in a row pays more, so you can always buy back in.', 'The knife makes you run faster.'];
const CONTROLS = () => [['WASD', 'Move'], [keyFor('jump'), 'Jump'], [keyFor('walk'), 'Walk silently'], ['C / CTRL', 'Crouch'], ['LMB / RMB', 'Fire / aim'], [keyFor('reload'), 'Reload'], ['1 2 3 4', 'Rifle, pistol, knife, charge'], [`${keyFor('ab0')} ${keyFor('ab1')} ${keyFor('ab2')} ${keyFor('ab3')}`, 'Abilities (X is the ultimate)'], [keyFor('use'), 'Plant, defuse, pick up'], [keyFor('drop'), 'Drop weapon'], [keyFor('shop'), 'Shop'], ['TAB', 'Scoreboard'], [keyFor('map'), 'Big map'], ['MMB', 'Mark a spot'], [keyFor('radio'), 'Give bots orders'], ['ENTER', 'Chat'], ['ESC', 'Menu']];
const seg = (k, opts, v) => `<div class="seg">${opts.map(([id, n]) => `<button data-a="${k}" data-v="${id}" class="${String(id) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;

export class Ui {
  constructor(app, el) {
    this.app = app; this.el = el; this.screen = ''; this.lobby = null; this.picks = {}; this.sel = 0; this.back = 'home';
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; app.audio.start(); app.audio.ui_('click', 0.8); const f = this['a_' + b.dataset.a]; if (f) f.call(this, b.dataset.v, b); });
    el.addEventListener('mouseover', (e) => { const b = e.target.closest('button'); if (b && b !== this.hov) { this.hov = b; app.audio.ui_('hover', 0.6); } else if (!b) this.hov = null; });
    el.addEventListener('input', (e) => { const t = e.target, k = t.dataset.s; if (k) { S[k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value; const o = t.parentElement.querySelector('output'); if (o) o.textContent = this.fmt(k); saveSettings(k); } if (t.dataset.n) { S.name = t.value.slice(0, 16); saveSettings('name'); }  });
    el.addEventListener('keydown', (e) => { if (e.code !== 'Enter') return; if (e.target.dataset.code) this.a_join(); if (e.target.dataset.chat) { const v = e.target.value.trim(); if (v) app.net.send({ t: 'chat', m: v, team: false }); e.target.value = ''; } });
  }
  show(name) { this.screen = name; this.el.className = 'on s-' + name; this.el.innerHTML = this['r_' + name] ? this['r_' + name]() : ''; if (!name) this.el.className = ''; }
  toast(m) { const t = document.getElementById('note'); t.textContent = m; t.classList.add('on'); clearTimeout(this.nt); this.nt = setTimeout(() => t.classList.remove('on'), 4200); }
  name() { if (!S.name.trim()) { S.name = 'Player' + (10 + ((Math.random() * 89) | 0)); saveSettings('name'); } return S.name.trim(); }

  // ---------------------------------------------------------------- home
  r_home() {
    const code = this.invite || ''; return `<div class="home"><h1>FUSELINE</h1><div class="line"><i></i></div><p>Plant the charge or stop it. Five a side, bots fill the gaps.</p>
    <label class="fld"><span>Your name</span><input data-n="1" maxlength="16" value="${esc(S.name)}" placeholder="Type a name" spellcheck="false"></label>
    ${code ? `<button class="btn wide" data-a="join">JOIN ROOM ${esc(code)}</button><button class="btn ghost wide" data-a="create">CREATE MY OWN GAME</button>` : `<button class="btn wide" data-a="create">CREATE GAME</button><div class="row"><input data-code="1" class="code" placeholder="Paste your friend's link" maxlength="200" spellcheck="false" autocomplete="off"><button class="btn ghost" data-a="join">JOIN</button></div>`}
    <button class="link" data-a="settings">Settings and controls</button>${APP ? '<button class="link" data-a="quit">Quit</button>' : ''}</div>`;
  }
  a_quit() { window.close(); }
  async go(f) { try { await f(); } catch { this.toast('No answer from the host. Ask if the game is still open, or for a new link.'); } }
  a_create() { this.app.net.use(''); this.go(() => this.app.net.create(this.name())); }
  a_join() {
    const i = this.el.querySelector('[data-code]'), v = (i ? i.value : this.invite || '').trim(); let c = v.toUpperCase(), host = '';
    if (!/^[A-Z]{4}$/.test(c)) { // a link such as https://name.trycloudflare.com/?room=ABCD
      try { const u = new URL(/^https?:\/\//i.test(v) ? v : (/^[\d.:]+(\/|$)/.test(v) ? 'http://' : 'https://') + v); c = (u.searchParams.get('room') || '').toUpperCase(); host = u.origin === location.origin ? '' : u.origin; } catch { c = ''; }
      if (!/^[A-Z]{4}$/.test(c)) { this.toast(v ? 'That link is not complete. Copy the whole link from your friend.' : 'Paste the link your friend sent you'); return; }
    }
    this.app.net.use(host); this.go(() => this.app.net.join(c, this.name()));
  }

  // ---------------------------------------------------------------- lobby
  r_lobby() { return `<div class="lob"><header><button class="btn ghost" data-a="leave">LEAVE</button><h2>LOBBY</h2><div data-r="code"></div></header><section class="inv" data-r="inv"></section><section class="teams" data-r="teams"></section><section class="opts" data-r="opts"></section><section class="chat"><div data-r="log"></div><input data-chat="1" maxlength="120" placeholder="Say something"></section><footer data-r="foot"></footer></div>`; }
  part(k, html) { const e = this.el.querySelector(`[data-r="${k}"]`); if (e && e._h !== html) { e._h = html; e.innerHTML = html; } }
  setLobby(m) {
    this.lobby = m; if (this.screen !== 'lobby') return; const me = this.app.net.id, host = m.host === me, q = m.set, local = this.app.local; this.part('code', `<small>ROOM CODE</small><b>${m.code}</b>`);
    const links = []; if (m.tun.state === 'on') links.push(['Friend anywhere', m.tun.url]); for (const l of m.net.lan) links.push([l.kind === 'vpn' ? 'Friend on your VPN' : 'Friend on the same Wi-Fi', l.url]); if (!links.length && !/^(localhost|127\.)/.test(location.hostname)) links.push(['Invite link', location.origin]); this.links = links.map(([, u]) => `${u}/?room=${m.code}`);
    const tn = { off: 'CREATE ONLINE LINK', download: m.tun.pct >= 100 ? 'CHECKING THE FILE...' : `DOWNLOADING ${Math.round(m.tun.pct || 0)}%`, busy: 'OPENING LINK...', on: 'CLOSE ONLINE LINK', error: 'TRY ONLINE LINK AGAIN' }[m.tun.state];
    this.part('inv', `<h3>INVITE YOUR FRIEND</h3>${links.map(([n], i) => `<div class="lnk"><span>${n}</span><code>${esc(this.links[i])}</code><button class="btn sm" data-a="copy" data-v="${i}">COPY</button></div>`).join('')}${local && host ? `<button class="btn ghost" data-a="online" data-v="${m.tun.state === 'on' ? 0 : 1}" ${m.tun.state === 'download' || m.tun.state === 'busy' ? 'disabled' : ''}>${tn}</button><p>${m.tun.state === 'error' ? esc(m.tun.msg) : m.tun.state === 'on' ? 'Send this link to your friend. It works until you close the game.' : `For a friend in another house. Uses a free Cloudflare tunnel${m.tun.have ? '' : ' (downloads a small tool from Cloudflare the first time)'}.`}</p>` : ''}`);
    const side = (t) => { const l = m.seats.filter((s) => s.team === t), n = q.bots ? Math.max(q.size, l.length) : l.length; let h = ''; for (let i = 0; i < Math.max(n, q.size); i++) { const s = l[i]; h += s ? `<li class="${s.id === me ? 'me' : ''}"><b>${esc(s.name)}</b><span>${s.id === m.host ? 'HOST' : ''} ${s.ping ? s.ping + ' ms' : ''}</span></li>` : `<li class="bot">${q.bots ? icon('bot') + ' Bot' : 'Empty'}</li>`; } return `<div class="tm t${t}"><h3>${t === 1 ? 'ATTACK FIRST' : 'DEFEND FIRST'}</h3><ul>${h}</ul>${m.seats.some((s) => s.id === me && s.team === t) ? '' : `<button class="btn ghost sm" data-a="team" data-v="${t}">JOIN THIS SIDE</button>`}</div>`; }; this.part('teams', side(1) + side(2));
    this.part('opts', `<fieldset ${host ? '' : 'disabled'}><h3>MATCH${host ? '' : ' (THE HOST CHOOSES)'}</h3><label>Players per side</label>${seg('size', [1, 2, 3, 4, 5].map((n) => [n, n]), q.size)}<label>Rounds to win</label>${seg('win', [3, 5, 7, 9, 13].map((n) => [n, n]), q.win)}<label>Bots</label>${seg('skill', [['off', 'None'], ['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['expert', 'Expert']], q.bots ? q.skill : 'off')}</fieldset>`);
    this.part('foot', `<span>Map: <b>${MAP.name}</b>. ${MAP.blurb}</span>${host ? '<button class="btn" data-a="start">START MATCH</button>' : '<em>Waiting for the host to start</em>'}`);
  }
  chat(m) { const e = this.el.querySelector('[data-r="log"]'); if (!e) return; const d = document.createElement('div'); d.innerHTML = `<b>${esc(m.n)}</b> ${esc(m.m)}`; e.append(d); while (e.children.length > 40) e.firstChild.remove(); e.scrollTop = 1e6; }
  cfg(set) { this.app.net.send({ t: 'cfg', set }); }
  a_size(v) { this.cfg({ size: +v }); } a_win(v) { this.cfg({ win: +v }); } a_skill(v) { this.cfg(v === 'off' ? { bots: false } : { bots: true, skill: v }); } a_team(v) { this.app.net.send({ t: 'cfg', team: +v }); }
  a_start() { const m = this.lobby; if (!m.set.bots && !(m.seats.some((s) => s.team === 1) && m.seats.some((s) => s.team === 2))) { this.toast('Without bots, both sides need a player'); return; } if (S.fullscreen) goFullscreen(); this.app.net.send({ t: 'start' }); }
  a_leave() { this.app.leave(); } a_online(v) { this.app.net.send({ t: 'online', on: v === '1' }); }
  async a_copy(v, b) { const u = this.links[v]; try { await navigator.clipboard.writeText(u); } catch { const t = document.createElement('textarea'); t.value = u; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); } b.textContent = 'COPIED'; setTimeout(() => { b.textContent = 'COPY'; }, 1500); }

  // ---------------------------------------------------------------- agent select
  r_pick() { return `<div class="pk"><div class="info" data-r="info"></div><div class="mates" data-r="mates"></div><div class="tmr"><b data-r="tmr"></b></div><div class="grid" data-r="grid"></div><button class="btn" data-a="lock" data-r="lock">LOCK IN</button></div>`; }
  setPick(m) { this.picks = m.picks; this.pickEnd = performance.now() + m.left * 1000; const p = m.picks[this.app.net.id]; if (this.screen !== 'pick') { this.sel = p ? p.agent : (Math.random() * 8) | 0; this.show('pick'); this.app.stage(this.sel); if (!p) this.app.net.send({ t: 'pick', a: this.sel }); } this.drawPick(); }
  drawPick() {
    const id = this.app.net.id, a = AGENTS[this.sel], me = this.picks[id], lk = me && me.lock, L = this.lobby, mine = L && L.seats.find((s) => s.id === id), taken = new Set(); if (L) for (const s of L.seats) if (s.id !== id && s.team === mine.team && this.picks[s.id] && this.picks[s.id].lock) taken.add(this.picks[s.id].agent);
    this.part('info', `<small style="color:${hex(a.color)}">${ROLES[a.role].name}</small><h1>${a.name}</h1><p>${a.bio}</p>${a.ab.map((b, k) => `<div class="abl ${k === 3 ? 'u' : ''}">${icon(b.id)}<div><b>${b.name}</b> <kbd>${keyFor('ab' + k)}</kbd><p>${b.desc.replace('ULTIMATE. ', '')}</p></div></div>`).join('')}`);
    this.part('grid', AGENTS.map((g, i) => `<button data-a="agent" data-v="${i}" class="${i === this.sel ? 'on' : ''}" ${taken.has(i) || lk ? 'disabled' : ''} style="--c:${hex(g.color)}"><img src="${PIC.agent[i]}" alt=""><span>${g.name}</span></button>`).join('')); this.part('mates', L ? L.seats.filter((s) => s.team === mine.team).map((s) => { const p = this.picks[s.id]; return `<div>${p ? `<img src="${PIC.agent[p.agent]}" alt="">` : '<i></i>'}<b>${esc(s.name)}</b><span>${p ? AGENTS[p.agent].name + (p.lock ? '' : ' ...') : 'Choosing'}</span></div>`; }).join('') : ''); const b = this.el.querySelector('[data-a="lock"]'); if (b) { b.disabled = !!lk; b.textContent = lk ? 'LOCKED IN' : 'LOCK IN'; }
  }
  a_agent(v) { const p = this.picks[this.app.net.id]; if (p && p.lock) return; this.sel = +v; this.app.stage(this.sel); this.app.net.send({ t: 'pick', a: this.sel }); this.drawPick(); }
  a_lock() { if (S.fullscreen) goFullscreen(); this.app.audio.ui_('lock'); this.app.net.send({ t: 'pick', a: this.sel, lock: true }); }
  tick() { if (this.screen === 'pick') { const s = Math.max(0, Math.ceil((this.pickEnd - performance.now()) / 1000)); this.part('tmr', String(s)); } }

  // ---------------------------------------------------------------- loading, pause, end
  r_loading() { return `<div class="ld"><h1>${MAP.name}</h1><p>${TIPS[(Math.random() * TIPS.length) | 0]}</p><div class="line"><i data-r="bar"></i></div></div>`; }
  load(k) { const b = this.el.querySelector('[data-r="bar"]'); if (b) b.style.transform = `scaleX(${k})`; }
  r_click() { return `<button class="enter" data-a="resume"><b>CLICK TO PLAY</b><span>Your mouse will be captured. Press Esc to get it back.</span></button>`; }
  r_pause() { const h = this.lobby && this.lobby.host === this.app.net.id; return `<div class="pau"><h1>PAUSED</h1><p>The match keeps running.</p><button class="btn wide" data-a="resume">BACK TO THE GAME</button><button class="btn ghost wide" data-a="settings">SETTINGS AND CONTROLS</button>${h ? '<button class="btn ghost wide" data-a="endmatch">END MATCH FOR EVERYONE</button>' : ''}<button class="btn ghost wide" data-a="leave">LEAVE</button></div>`; }
  a_resume() { this.app.resume(); } a_endmatch(v, b) { if (b.dataset.sure) this.app.net.send({ t: 'end' }); else { b.dataset.sure = 1; b.textContent = 'CLICK AGAIN TO END IT'; } }
  over(g, win, me) { this.res = { g, win, me }; this.show('end'); }
  r_end() { const { g, win, me } = this.res, rows = [...g.rows.values()].sort((a, b) => b.k * 2 + b.a - b.d - (a.k * 2 + a.a - a.d)), s = g.team === 1 ? [g.st.s1, g.st.s2] : [g.st.s2, g.st.s1], best = rows[0]; const tb = (l) => l.map((r) => `<tr class="${r.id === g.id ? 'you' : ''}"><td><img src="${PIC.agent[r.agent]}" alt=""></td><td><b>${esc(r.name)}</b></td><td>${r.k} / ${r.d} / ${r.a}</td><td>${r.dmg} damage</td></tr>`).join(''); return `<div class="end ${me ? 'w' : 'l'}"><h1>${win === 0 ? 'DRAW' : me ? 'VICTORY' : 'DEFEAT'}</h1><div class="res">${s[0]} : ${s[1]}</div><p>Best player: <b>${esc(best.name)}</b></p><div class="cols"><table>${tb(rows.filter((r) => r.team === g.team))}</table><table>${tb(rows.filter((r) => r.team !== g.team))}</table></div><em>Back to the lobby in a few seconds</em></div>`; }

  // ---------------------------------------------------------------- settings
  fmt(k) { const v = S[k]; return k === 'sens' || k === 'scopeSens' ? v.toFixed(2) : k === 'fov' ? v + '°' : /master|sfx|music|bright|hudSize|scale/.test(k) ? v + '%' : String(v); }
  r_settings() {
    const r = (k, n, a, b, st) => `<label class="set"><span>${n}</span><input type="range" data-s="${k}" min="${a}" max="${b}" step="${st}" value="${S[k]}"><output>${this.fmt(k)}</output></label>`, c = (k, n) => `<label class="set"><span>${n}</span><input type="checkbox" data-s="${k}" ${S[k] ? 'checked' : ''}></label>`, sl = (k, n, o) => `<label class="set"><span>${n}</span><select data-s="${k}">${o.map(([v, t]) => `<option value="${v}" ${S[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    return `<div class="sett"><header><h2>SETTINGS</h2><button class="btn" data-a="done">DONE</button></header><div class="cols"><section><h3>MOUSE</h3>${r('sens', 'Sensitivity', 0.05, 2, 0.01)}${r('scopeSens', 'Scoped multiplier', 0.3, 1.5, 0.05)}${c('toggleCrouch', 'Tap to crouch')}${c('toggleAim', 'Tap to aim')}<h3>SOUND</h3>${r('master', 'Everything', 0, 100, 1)}${r('music', 'Menu music', 0, 100, 1)}</section><section><h3>PICTURE</h3>${sl('quality', 'Quality', [['auto', 'Automatic'], ...Object.entries(QUALITY).map(([k, v]) => [k, v.name])])}${c('dynamic', 'Lower sharpness when slow')}${r('fov', 'Field of view', 80, 110, 1)}${r('bright', 'Brightness', 70, 150, 1)}${c('showFps', 'Show FPS and ping')}${c('calm', 'Softer flashes')}${sl('enemy', 'Enemy colour', [['red', 'Red'], ['magenta', 'Magenta'], ['yellow', 'Yellow']])}<label class="set"><span>Crosshair colour</span><input type="color" data-s="chColor" value="${S.chColor}"></label><button class="link" data-a="reset">Reset everything</button></section><section><h3>CONTROLS</h3><dl>${CONTROLS().map(([k, n]) => `<div><dt><kbd>${k}</kbd></dt><dd>${n}</dd></div>`).join('')}</dl></section></div></div>`;
  }
  a_settings() { this.back = this.screen; this.show('settings'); } a_done() { this.show(this.back); if (this.back === 'lobby' && this.lobby) this.setLobby(this.lobby); } a_reset() { resetSettings(); this.show('settings'); }
}
