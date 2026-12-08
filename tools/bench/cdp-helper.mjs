import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';

const CANDIDATE_BROWSERS = [
  process.env.CHROME_BIN,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
].filter(Boolean);

export function findBrowserBinary() {
  for (const p of CANDIDATE_BROWSERS) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

export function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else p.resolve(msg.result);
      } else if (msg.method && this.events.has(msg.method)) {
        for (const fn of this.events.get(msg.method)) fn(msg.params);
      }
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    ws.addEventListener('error', () => {});
    return new CDP(ws);
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, []);
    this.events.get(method).push(fn);
  }

  async evalJson(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      const desc = r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Runtime.evaluate error';
      throw new Error(desc);
    }
    return r.result?.value;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

export async function launchHeadlessBrowser(opts = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await _launchHeadlessBrowserOnce(opts);
    } catch (e) {
      lastErr = e;
      await sleep(300);
    }
  }
  throw lastErr;
}

async function _launchHeadlessBrowserOnce({ softwareGl = false, width = 1440, height = 900 } = {}) {
  const bin = findBrowserBinary();
  if (!bin) return null;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-cdp-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-gpu-sandbox',
    `--window-size=${width},${height}`,
    `--user-data-dir=${userDataDir}`,
  ];
  if (softwareGl) {
    args.push('--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader');
  }
  args.push('about:blank');

  const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Browser CDP startup timeout')), 20000);
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timeout);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Browser exited (${code}): ${stderr.slice(0, 400)}`));
    });
  });

  const baseHttp = wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*$/, '');

  async function openPage(initScript = '') {
    const browserCdp = await CDP.connect(wsUrl);
    const { targetId } = await browserCdp.send('Target.createTarget', { url: 'about:blank' });
    const list = await (await fetch(`${baseHttp}/json/list`)).json();
    const tgt = list.find((t) => t.id === targetId);
    const pageCdp = await CDP.connect(tgt.webSocketDebuggerUrl);
    await pageCdp.send('Page.enable');
    await pageCdp.send('Network.enable');
    await pageCdp.send('Performance.enable');
    await pageCdp.send('Runtime.enable');
    if (initScript) {
      await pageCdp.send('Page.addScriptToEvaluateOnNewDocument', { source: initScript });
    }
    return {
      cdp: pageCdp,
      async close() {
        pageCdp.close();
        try { await browserCdp.send('Target.closeTarget', { targetId }); } catch {}
        browserCdp.close();
      },
    };
  }

  async function close() {
    try {
      const c = await CDP.connect(wsUrl);
      c.send('Browser.close').catch(() => {});
      await new Promise((res) => {
        if (proc.exitCode !== null) return res();
        const t = setTimeout(res, 700);
        proc.once('exit', () => { clearTimeout(t); res(); });
      });
      c.close();
    } catch {}
    if (proc.exitCode === null) {
      if (process.platform === 'win32' && proc.pid) {
        try { spawnSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch {}
      }
      try { proc.kill(); } catch {}
    }
    await sleep(250);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }

  return { bin, wsUrl, baseHttp, openPage, close };
}

export async function startLocalWebServer({ webDir, cafePackDir = '' } = {}) {
  const port = await getFreePort();
  const args = [path.join(webDir, 'server.js')];
  if (cafePackDir) args.push('--cafe-pack', cafePackDir);
  else args.push('--no-auto-cafe-pack');

  const proc = spawn(process.execPath, args, {
    cwd: webDir,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Web/server.js startup timeout')), 15000);
    let out = '';
    const check = (chunk) => {
      out += chunk.toString();
      if (out.includes(String(port))) {
        clearTimeout(t);
        resolve();
      }
    };
    proc.stdout.on('data', check);
    proc.stderr.on('data', check);
    proc.on('exit', (code) => {
      clearTimeout(t);
      reject(new Error(`Web/server.js exited (${code}): ${out.slice(0, 400)}`));
    });
  });

  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    async close() {
      try { proc.kill(); } catch {}
      await sleep(100);
    },
  };
}
