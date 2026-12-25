// The desktop app: starts the game server in the background and shows the game in its own window.
import { app, BrowserWindow, Menu, dialog, powerSaveBlocker, session, utilityProcess } from 'electron';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
app.commandLine.appendSwitch('force_high_performance_gpu'); // laptops with two graphics chips use the faster one
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
Menu.setApplicationMenu(null); // no menu shortcuts: Ctrl+W must never close the game while crouch-walking

let win = null, server = null, quitting = false, log = '';
const free = (port) => new Promise((ok) => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(port, () => s.close(() => ok(true))); });
function fail(m) { if (quitting) return; quitting = true; dialog.showErrorBox('Fuseline', m); app.quit(); }

async function startServer() {
  let port = 7777; while (!(await free(port))) if (++port > 7797) throw new Error('No free network port was found.');
  server = utilityProcess.fork(path.join(ROOT, 'server', 'index.js'), ['--port', String(port)], { stdio: 'pipe', serviceName: 'Fuseline server' });
  await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('The game server did not start.')), 15000);
    server.stdout.on('data', (d) => { if (/is running/.test(d)) { clearTimeout(t); ok(); } }); server.stderr.on('data', (d) => { log = (log + d).slice(-1500); });
    server.once('exit', () => { clearTimeout(t); no(new Error('The game server stopped.\n\n' + log)); });
  });
  server.once('exit', () => fail('The game server stopped, so the game has to close.\n\n' + log));
  return 'http://localhost:' + port;
}

async function open() {
  const home = await startServer();
  const ok = new Set(['pointerLock', 'fullscreen', 'keyboardLock', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_, p, cb) => cb(ok.has(p))); session.defaultSession.setPermissionCheckHandler((_, p) => ok.has(p));
  win = new BrowserWindow({ width: 1280, height: 760, minWidth: 800, minHeight: 500, show: false, backgroundColor: '#0e1512', title: 'Fuseline', icon: path.join(ROOT, 'icon.ico'), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } });
  const w = win.webContents;
  w.setWindowOpenHandler(() => ({ action: 'deny' })); w.on('will-navigate', (e, url) => { if (new URL(url).origin !== home) e.preventDefault(); });
  w.on('will-prevent-unload', (e) => e.preventDefault()); // closing the window always works, also during a match
  w.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  w.on('render-process-gone', (_, d) => { if (d.reason !== 'clean-exit') w.reload(); });
  win.on('page-title-updated', (e) => e.preventDefault()); win.on('closed', () => { win = null; });
  win.once('ready-to-show', () => { win.maximize(); win.show(); }); powerSaveBlocker.start('prevent-display-sleep');
  await win.loadURL(home);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; if (server) server.kill(); });
  app.whenReady().then(open).catch((e) => fail(e.message));
}
