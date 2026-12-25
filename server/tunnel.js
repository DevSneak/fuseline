// Optional internet link through Cloudflare's free quick tunnels, so a friend anywhere can join
// without router setup. Nothing here runs until the host presses "Get online link".

import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXE = process.env.FUSELINE_TUNNEL_EXE || path.join(ROOT, 'runtime', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
const SRC = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

export const tunnel = { state: 'off', url: '', msg: '', pct: 0, have: () => fs.existsSync(EXE) };
let proc = null, notify = () => {};
export function onTunnel(fn) { notify = fn; }
const set = (o) => { Object.assign(tunnel, o); notify(); };

async function download() {
  if (process.platform !== 'win32') throw new Error('Install cloudflared yourself on this system, then try again.');
  const tmp = EXE + '.part';
  const res = await fetch(SRC, { redirect: 'follow', headers: { 'User-Agent': 'fuseline-game' } });
  if (!res.ok || !res.body) throw new Error('Download failed (' + res.status + '). Check your internet connection.');
  const total = +res.headers.get('content-length') || 0; let got = 0, last = 0;
  const out = fs.createWriteStream(tmp);
  for await (const chunk of res.body) { got += chunk.length; if (!out.write(chunk)) await new Promise((r) => out.once('drain', r)); const pct = total ? Math.round((got / total) * 100) : 0; if (pct !== last) { last = pct; set({ pct }); } }
  await new Promise((r, j) => { out.end(r); out.on('error', j); });
  // only keep the file if Windows confirms Cloudflare signed it
  const sig = await new Promise((r) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$s = Get-AuthenticodeSignature -LiteralPath $env:FL_FILE; "$($s.Status)|$($s.SignerCertificate.Subject)"'], { env: { ...process.env, FL_FILE: tmp }, windowsHide: true }, (e, so) => r(e ? '' : String(so).trim())));
  if (!/^Valid\|.*Cloudflare/i.test(sig)) { fs.rmSync(tmp, { force: true }); throw new Error('The downloaded file was not signed by Cloudflare, so it was deleted.'); }
  fs.renameSync(tmp, EXE);
}

export async function startTunnel(port) {
  if (tunnel.state === 'on' || tunnel.state === 'busy' || tunnel.state === 'download') return;
  try {
    if (!fs.existsSync(EXE)) { set({ state: 'download', msg: 'Downloading the tunnel tool...', pct: 0, url: '' }); await download(); }
    set({ state: 'busy', msg: 'Opening your online link...' });
    proc = spawn(EXE, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + port], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const seen = (b) => { const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(String(b)); if (m && tunnel.state !== 'on' && !/api\.trycloudflare/.test(m[0])) set({ state: 'on', url: m[0], msg: '' }); };
    proc.stdout.on('data', seen); proc.stderr.on('data', seen);
    proc.on('error', (e) => { proc = null; set({ state: 'error', url: '', msg: e.message }); });
    proc.on('exit', () => { const was = tunnel.state; proc = null; if (was !== 'off' && was !== 'error') set({ state: 'error', url: '', msg: 'The online link closed. Press the button to open a new one.' }); });
    setTimeout(() => { if (tunnel.state === 'busy') { stopTunnel(); set({ state: 'error', msg: 'No answer from Cloudflare. Check your internet connection and try again.' }); } }, 30000).unref();
  } catch (e) { set({ state: 'error', url: '', msg: e.message }); }
}
export function stopTunnel() { const p = proc; proc = null; set({ state: 'off', url: '', msg: '' }); if (p) p.kill(); }
process.on('exit', () => { if (proc) proc.kill(); });
