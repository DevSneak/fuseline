// Fuseline server: serves the game files and hosts rooms over WebSocket.
// Usage: node server/index.js [--port 7777] [--open] [--local]

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from './room.js';
import { tunnel, startTunnel, stopTunnel, onTunnel } from './tunnel.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true; };
const PORT = +arg('port', process.env.PORT || 7777), OPEN = arg('open', false), LOCAL = arg('local', false);
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// ---------------------------------------------------------------- static files
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const cache = new Map();
function load(file) {
  const st = fs.statSync(file, { throwIfNoEntry: false }); if (!st || !st.isFile()) return null;
  const c = cache.get(file); if (c && c.m === st.mtimeMs) return c;
  const raw = fs.readFileSync(file), ext = path.extname(file), zip = ['.js', '.css', '.html', '.bin', '.svg', '.json'].includes(ext);
  const o = { m: st.mtimeMs, raw, gz: zip ? zlib.gzipSync(raw, { level: 7 }) : null, type: TYPES[ext] || 'application/octet-stream', tag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 16) + '"' };
  cache.set(file, o); return o;
}
const server = http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (p === '/info') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ game: 'fuseline', v: VERSION })); return; }
  const base = p.startsWith('/shared/') ? path.join(ROOT, 'shared') : path.join(ROOT, 'client');
  const rel = p.startsWith('/shared/') ? p.slice(8) : p === '/' ? 'index.html' : p.slice(1);
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base + path.sep) || rel.includes('\0')) { res.writeHead(403).end(); return; }
  const f = load(file); if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
  const h = { 'Content-Type': f.type, ETag: f.tag, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
  if (req.headers['if-none-match'] === f.tag) { res.writeHead(304, h).end(); return; }
  const gz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); if (gz) h['Content-Encoding'] = 'gzip';
  const body = gz ? f.gz : f.raw; h['Content-Length'] = body.length; if (f.gz) h.Vary = 'Accept-Encoding';
  res.writeHead(200, h).end(req.method === 'HEAD' ? undefined : body);
});

// ---------------------------------------------------------------- addresses
function lan() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
    if (/vethernet|virtualbox|vmware|wsl|docker|loopback/i.test(name)) continue;
    const vpn = /radmin|hamachi|tailscale|zerotier|wireguard/i.test(name);
    out.push({ url: `http://${a.address}:${PORT}`, kind: vpn ? 'vpn' : 'lan' });
  }
  return out.sort((a, b) => (a.kind > b.kind ? 1 : -1));
}
const net = () => ({ port: PORT, lan: LOCAL ? [] : lan() });

// ---------------------------------------------------------------- rooms
const rooms = new Map(), now = () => performance.now() / 1000;
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newRoom() { let c; do c = Array.from({ length: 4 }, () => ABC[crypto.randomInt(ABC.length)]).join(''); while (rooms.has(c)); const r = new Room(c, now()); r.net = net; rooms.set(c, r); return r; }
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16) || 'Player';
const isLocal = (req) => /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '') && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');

const wss = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });
server.on('upgrade', (req, sock, head) => {
  // only pages served by this server, or a friend's own copy of the game, may open a game connection
  let ok = req.url === '/ws'; try { const o = new URL(req.headers.origin || ''); ok = ok && (o.host === req.headers.host || /^http:\/\/localhost:77[789]\d$/.test(o.origin)); } catch { ok = false; }
  if (!ok || wss.clients.size > 60) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); sock.destroy(); return; }
  wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws, req));
});
wss.on('connection', (ws, req) => {
  const c = { ws, room: null, seat: null, local: isLocal(req), send: (s) => { if (ws.readyState === 1 && ws.bufferedAmount < 1 << 20) ws.send(s); }, n: 0, nt: now(), up: true };
  ws.on('pong', () => { c.up = true; });
  ws.isUp = () => c.up; ws.mark = () => { c.up = false; };
  ws.on('message', (d) => {
    const t = now(); if (t - c.nt > 1) { c.nt = t; c.n = 0; } if (++c.n > 400) return; // flood guard
    let m; try { m = JSON.parse(d); } catch { return; } if (!m) return;
    try { handle(c, m); } catch (e) { console.error('message error:', e); }
  });
  ws.on('close', () => { if (c.room) c.room.leave(c, now(), false); });
  ws.on('error', () => {});
  c.send(JSON.stringify({ t: 'hi', v: VERSION, local: c.local }));
});

function handle(c, m) {
  const r = c.room, seat = c.seat;
  if (Array.isArray(m)) {
    if (m[0] === 'c') { const p = r && r.match && r.started && r.match.players.get(seat.id); if (p && !p.bot) for (let i = 1; i < m.length && i < 12; i++) if (Array.isArray(m[i])) r.match.input(p, m[i]); } else if (m[0] === 'p') {
      const ms = Math.max(0, Math.round(performance.now() - m[1])); if (seat && Number.isFinite(ms)) { seat.ping = seat.ping ? Math.round(seat.ping * 0.7 + ms * 0.3) : ms; const p = r.match && r.match.players.get(seat.id); if (p) p.ping = seat.ping; }
    }
    return;
  }
  const p = r && r.match ? r.match.players.get(seat.id) : null;
  switch (m.t) {
    case 'create': { if (r) r.leave(c, now(), true); if (rooms.size > 40) { c.send(JSON.stringify({ t: 'err', m: 'Too many rooms are open on this server.' })); return; } const n = newRoom(); n.join(c, cleanName(m.name), String(m.token || '').slice(0, 40), now()); c.send(JSON.stringify({ t: 'joined', code: n.code, id: c.seat.id })); if (m.set) n.configure(c.seat, { set: m.set }); if (m.go) n.start(c.seat, now()); break; }
    case 'join': {
      const n = rooms.get(String(m.code || '').toUpperCase().trim()); if (!n) { c.send(JSON.stringify({ t: 'err', m: 'No room with that code. Ask your friend to check it.' })); return; }
      if (r) r.leave(c, now(), true);
      if (!n.join(c, cleanName(m.name), String(m.token || '').slice(0, 40), now())) { c.send(JSON.stringify({ t: 'err', m: 'That room is full.' })); return; }
      c.send(JSON.stringify({ t: 'joined', code: n.code, id: c.seat.id })); break;
    }
    case 'leave': if (r) { r.leave(c, now(), true); c.send(JSON.stringify({ t: 'left' })); } break;
    case 'cfg': if (r) r.configure(seat, m); break;
    case 'start': if (r) r.start(seat, now()); break;
    case 'pick': if (r) r.pick(seat, m.a | 0, m.lock, now()); break;
    case 'loaded': if (r) r.ready(seat); break;
    case 'buy': if (p) r.match.buy(p, m.i); break;
    case 'sell': if (p) r.match.sell(p, m.i); break;
    case 'ready': if (p) { p.ready = !p.ready; r.match.sbDirty = true; } break;
    case 'end': if (r && r.match && seat.id === r.host) r.endMatch(); break;
    case 'radio': if (p && ['A', 'B', 'follow', 'hold', 'free'].includes(m.c)) { r.match.brains[p.tm].radio(m.c, p); r.match.ev(['radio', p.id, m.c, p.s.team]); } break;
    case 'mark': if (p && [m.x, m.y, m.z].every(Number.isFinite) && !(p.markT > r.match.time)) { p.markT = r.match.time + 0.5; r.match.ev(['mark', p.id, Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10, Math.round(m.z * 10) / 10, p.s.team]); } break;
    case 'chat': if (r) { const x = String(m.m || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120), t = now(); if (!x || t - (c.ct || 0) < 0.4) return; c.ct = t; const o = { t: 'chat', n: seat.name, id: seat.id, m: x, team: m.team ? seat.team : 0 }; for (const s of r.seats) if (!m.team || s.team === seat.team) r.send(s, o); } break;
    case 'online': if (c.local) { if (m.on) startTunnel(PORT); else stopTunnel(); } break;
    default:
  }
}
onTunnel(() => { for (const r of rooms.values()) if (r.state === 'lobby') r.pushLobby(); if (tunnel.state === 'on') console.log('  Online link:   ' + tunnel.url); });

// ---------------------------------------------------------------- main loop
let last = now(), acc = 0;
const TICK = 1 / 60;
function loop() {
  const t = now(); acc += Math.min(0.25, t - last); last = t;
  let n = 0; while (acc >= TICK) { acc -= TICK; n++; }
  if (n) for (const [code, r] of rooms) {
    try { r.update(n, t); } catch (e) { console.error(`room ${code} crashed:`, e); r.all({ t: 'toast', m: 'The match hit an error and was closed.' }); r.endMatch(); }
    if (!r.humans.length && t - r.touched > (r.state === 'game' ? 90 : 20)) { r.match = null; rooms.delete(code); }
  }
  setTimeout(loop, Math.max(1, (TICK - acc) * 1000 - 1));
}
setInterval(() => { const s = JSON.stringify(['p', performance.now()]); for (const w of wss.clients) if (w.readyState === 1) w.send(s); }, 1000);
setInterval(() => { for (const w of wss.clients) { if (!w.isUp()) { w.terminate(); continue; } w.mark(); w.ping(); } }, 15000);

function openBrowser(url) { if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); }
server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE') {
    const j = await fetch(`http://127.0.0.1:${PORT}/info`).then((r) => r.json()).catch(() => null);
    if (j && j.game === 'fuseline') { console.log('Fuseline is already running. Opening it.'); if (OPEN) openBrowser(`http://localhost:${PORT}`); setTimeout(() => process.exit(0), 600); return; }
    console.error(`Port ${PORT} is used by another program. Try: node server/index.js --port ${PORT + 1}`); process.exit(1);
  }
  console.error(e); process.exit(1);
});
server.listen(PORT, LOCAL ? '127.0.0.1' : undefined, () => {
  console.log('\n  FUSELINE is running\n');
  console.log('  Play here:     http://localhost:' + PORT);
  for (const a of net().lan) console.log((a.kind === 'vpn' ? '  VPN friends:   ' : '  Same Wi-Fi:    ') + a.url);
  console.log('\n  Keep this window open while you play. Close it to stop the server.\n');
  loop(); if (OPEN) openBrowser('http://localhost:' + PORT);
});
