'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const ROOT = path.resolve(__dirname, '..');
const MAIN_PATH = path.join(ROOT, 'main.js');
const WEB_SERVER_PATH = path.resolve(ROOT, '..', 'Web', 'server.js');
const PKG_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

function rawHttpRequest({ port, method = 'GET', reqPath = '/', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, text: buf.toString('utf8') });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('Phase 1.1: main.js mmt-ollama:install-and-pull CLI fallback succeeds without ReferenceError: spawn is not defined', async (t) => {
  const Module = require('module');
  const childProcess = require('child_process');
  const origLoad = Module._load;
  const origSpawn = childProcess.spawn;
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_p1_ud_'));
  const fakeOllamaBin = path.join(tmpUserData, process.platform === 'win32' ? 'ollama.exe' : 'ollama');
  fs.writeFileSync(fakeOllamaBin, 'bin');

  const handlers = new Map();
  const appListeners = new Map();
  let tagsCount = 0;

  // Mock spawn so CLI `ollama pull` succeeds cleanly if spawn is properly imported/called
  childProcess.spawn = function (cmd, args) {
    const ee = new EventEmitter();
    ee.stdout = new EventEmitter();
    ee.stderr = new EventEmitter();
    ee.kill = () => {};
    ee.unref = () => {};
    setImmediate(() => {
      ee.stdout.emit('data', Buffer.from(`pulling ${args.join(' ')}\n`));
      ee.emit('close', 0);
    });
    return ee;
  };

  const origPathEnv = process.env.PATH;
  process.env.PATH = tmpUserData + path.delimiter + (origPathEnv || '');

  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAppUserModelId: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => tmpUserData,
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: (ev, fn) => appListeners.set(ev, fn),
          whenReady: () => new Promise(() => {}),
          isPackaged: false,
          setBadgeCount: () => {},
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: async () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), on: () => {} },
        net: {
          fetch: async (url) => {
            if (String(url).endsWith('/api/tags')) {
              tagsCount++;
              // 1st check: reachable, model absent; final check after CLI pull: model present
              return {
                ok: true,
                status: 200,
                json: async () => ({ models: tagsCount >= 2 ? [{ name: 'qwen2.5:0.5b' }] : [] }),
              };
            }
            if (String(url).endsWith('/api/pull')) {
              // Force fallback to runCommandStreaming(bin, ['pull', ...])
              throw new Error('simulated HTTP /api/pull stream failure');
            }
            return { ok: true, status: 200, json: async () => ({}) };
          },
        },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };

  t.after(() => {
    Module._load = origLoad;
    childProcess.spawn = origSpawn;
    process.env.PATH = origPathEnv;
    delete require.cache[require.resolve(MAIN_PATH)];
    fs.rmSync(tmpUserData, { recursive: true, force: true });
  });

  delete require.cache[require.resolve(MAIN_PATH)];
  require(MAIN_PATH);

  const installAndPull = handlers.get('mmt-ollama:install-and-pull');
  assert.equal(typeof installAndPull, 'function', 'mmt-ollama:install-and-pull registered');
  const fakeEvent = { sender: { isDestroyed: () => false, send: () => {} } };
  const res = await installAndPull(fakeEvent, {
    model: 'qwen2.5:0.5b',
    baseUrl: 'http://127.0.0.1:11434/v1',
    useMirror: false,
  });
  assert.equal(res.ok, true, `CLI pull fallback failed: ${JSON.stringify(res)}`);
});

test('Phase 1.2: Web/server.js blocks DNS rebinding Host, cross-origin simple-request CSRF, and /server.js disclosure', async (t) => {
  if (!fs.existsSync(WEB_SERVER_PATH)) {
    t.skip('Optional local Web/server.js not present in standalone repo checkout');
    return;
  }
  const port = await getFreePort();
  const echoPort = await getFreePort();
  const echoSrv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ echoed: true }));
  });
  await new Promise((r) => echoSrv.listen(echoPort, '127.0.0.1', r));

  const proc = spawn(process.execPath, [WEB_SERVER_PATH, '--no-auto-cafe-pack'], {
    cwd: path.dirname(WEB_SERVER_PATH),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Web/server.js startup timeout')), 10000);
    let out = '';
    const check = (d) => { out += d.toString(); if (out.includes(String(port))) { clearTimeout(timer); resolve(); } };
    proc.stdout.on('data', check);
    proc.stderr.on('data', check);
  });

  t.after(() => {
    try { proc.kill(); } catch {}
    try { echoSrv.close(); } catch {}
  });

  // 1. Static source / batch script must NOT be served
  const srvSrcRes = await rawHttpRequest({ port, reqPath: '/server.js' });
  assert.ok(srvSrcRes.status === 403 || srvSrcRes.status === 404, `expected /server.js blocked, got ${srvSrcRes.status}`);
  const batRes = await rawHttpRequest({ port, reqPath: '/start-web.bat' });
  assert.ok(batRes.status === 403 || batRes.status === 404, `expected /start-web.bat blocked, got ${batRes.status}`);

  // 2. DNS Rebinding Host header must be rejected
  const rebindRes = await rawHttpRequest({
    port,
    reqPath: '/',
    headers: { Host: 'evil-rebind.attacker.example' },
  });
  assert.ok(rebindRes.status === 400 || rebindRes.status === 403, `expected foreign Host blocked, got ${rebindRes.status}`);

  // 3. Cross-origin simple POST (text/plain, foreign Origin, no token) to /mmt-proxy & /mmt-cafe-init must be 403
  const csrfProxy = await rawHttpRequest({
    port,
    method: 'POST',
    reqPath: '/mmt-proxy',
    headers: {
      Host: `127.0.0.1:${port}`,
      Origin: 'https://evil.example',
      'Content-Type': 'text/plain',
    },
    body: JSON.stringify({ url: `http://127.0.0.1:${echoPort}/` }),
  });
  assert.equal(csrfProxy.status, 403, `expected cross-origin /mmt-proxy 403, got ${csrfProxy.status}`);

  const csrfInit = await rawHttpRequest({
    port,
    method: 'POST',
    reqPath: '/mmt-cafe-init',
    headers: {
      Host: `127.0.0.1:${port}`,
      Origin: 'https://evil.example',
    },
  });
  assert.equal(csrfInit.status, 403, `expected cross-origin /mmt-cafe-init 403, got ${csrfInit.status}`);

  // 4. Legitimate same-origin client using injected token must succeed
  const home = await rawHttpRequest({ port, reqPath: '/', headers: { Host: `127.0.0.1:${port}` } });
  assert.equal(home.status, 200);
  const tokMatch = home.text.match(/__MMT_PROXY_TOKEN\s*=\s*"([^"]+)"/);
  assert.ok(tokMatch && tokMatch[1], 'index.html injects per-boot __MMT_PROXY_TOKEN');

  const legitProxy = await rawHttpRequest({
    port,
    method: 'POST',
    reqPath: '/mmt-proxy',
    headers: {
      Host: `127.0.0.1:${port}`,
      Origin: `http://127.0.0.1:${port}`,
      'Content-Type': 'application/json',
      'X-MMT-Token': tokMatch[1],
    },
    body: JSON.stringify({ url: `http://127.0.0.1:${echoPort}/` }),
  });
  assert.equal(legitProxy.status, 200);
  assert.deepEqual(JSON.parse(JSON.parse(legitProxy.text).text), { echoed: true });
});

test('Phase 1.3: SSRF guard blocks IPv4-mapped IPv6, [::], fe80::, metadata.goog, and 302 redirects to metadata', async (t) => {
  // Local server issuing 302 redirect to AWS/cloud metadata endpoint
  const redirPort = await getFreePort();
  const redirSrv = http.createServer((req, res) => {
    res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
    res.end();
  });
  await new Promise((r) => redirSrv.listen(redirPort, '127.0.0.1', r));

  // Start Web/server.js if available in local workspace
  const hasWebSrv = fs.existsSync(WEB_SERVER_PATH);
  let webPort = 0;
  let proc = null;
  if (hasWebSrv) {
    webPort = await getFreePort();
    proc = spawn(process.execPath, [WEB_SERVER_PATH, '--no-auto-cafe-pack'], {
      cwd: path.dirname(WEB_SERVER_PATH),
      env: { ...process.env, PORT: String(webPort), HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Web/server.js startup timeout')), 10000);
      let out = '';
      const check = (d) => { out += d.toString(); if (out.includes(String(webPort))) { clearTimeout(timer); resolve(); } };
      proc.stdout.on('data', check);
      proc.stderr.on('data', check);
    });
  }

  // Load main.js voice proxy handler
  const Module = require('module');
  const origLoad = Module._load;
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_p1_ssrf_'));
  const handlers = new Map();
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAppUserModelId: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => tmpUserData,
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: false,
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: async () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), on: () => {} },
        net: { fetch: (u, init) => fetch(u, init) },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };

  t.after(() => {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
    try { proc.kill(); } catch {}
    try { redirSrv.close(); } catch {}
    fs.rmSync(tmpUserData, { recursive: true, force: true });
  });

  delete require.cache[require.resolve(MAIN_PATH)];
  require(MAIN_PATH);
  const desktopProxy = handlers.get('mmt-voice:request');

  let tok = '';
  if (hasWebSrv) {
    const home = await rawHttpRequest({ port: webPort, reqPath: '/', headers: { Host: `127.0.0.1:${webPort}` } });
    tok = (home.text.match(/__MMT_PROXY_TOKEN\s*=\s*"([^"]+)"/) || [])[1] || '';
  }

  const blockedTargets = [
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::]/',
    'http://[fe80::1]/',
    'http://metadata.goog/computeMetadata/v1/',
    `http://127.0.0.1:${redirPort}/bounce`,
  ];

  for (const target of blockedTargets) {
    const dRes = await desktopProxy({}, { url: target, opts: { timeoutMs: 2000 } });
    assert.equal(dRes.status, 0, `Desktop SSRF must block ${target}, got ${JSON.stringify(dRes)}`);
    assert.match(String(dRes.error || ''), /blocked|redirect/i, `Desktop SSRF error reason for ${target}`);

    if (hasWebSrv) {
      const wRes = await rawHttpRequest({
        port: webPort,
        method: 'POST',
        reqPath: '/mmt-proxy',
        headers: {
          Host: `127.0.0.1:${webPort}`,
          Origin: `http://127.0.0.1:${webPort}`,
          'Content-Type': 'application/json',
          'X-MMT-Token': tok,
        },
        body: JSON.stringify({ url: target, opts: { timeoutMs: 2000 } }),
      });
      const parsed = JSON.parse(wRes.text);
      assert.equal(parsed.status, 0, `Web SSRF must block ${target}, got ${wRes.text}`);
      assert.match(String(parsed.error || ''), /blocked|redirect/i, `Web SSRF error reason for ${target}`);
    }
  }
});

test('Phase 1.4: frontend & desktop hygiene (voice play() rejection cleanup, json drop dragDepth reset, cafe bubble seed match & timer stop, mouthMap.needsUpdate removed, no .zcode path)', async () => {
  // 1. Static hygiene checks backed by empirical evidence
  const mainSrc = fs.readFileSync(MAIN_PATH, 'utf8');
  assert.doesNotMatch(mainSrc, /\.zcode\/workspace\/default\/voice-studio/, 'personal .zcode dev path removed from main.js');
  assert.doesNotMatch(mainSrc, /showSaveDialogSync/, 'blocking showSaveDialogSync removed from will-download');
  assert.match(mainSrc, /before-quit[\s\S]{0,200}stopStaticServer/, 'stopStaticServer wired to before-quit');

  const cafeAiSrc = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'cafe-ai.js'), 'utf8');
  const mouthBlock = cafeAiSrc.slice(cafeAiSrc.indexOf('applyMouthTile('), cafeAiSrc.indexOf('updateAutoMouth('));
  assert.doesNotMatch(mouthBlock, /mouthMap\.needsUpdate\s*=\s*true/, 'applyMouthTile must not trigger full GPU texture upload');
  assert.doesNotMatch(cafeAiSrc, /Math\.random\(/, 'cafe AI must not use cryptographically weak randomness');
  assert.match(cafeAiSrc, /globalThis\.crypto\.getRandomValues/, 'cafe AI randomness must use Web Crypto');

  // 2. voice-extension.js: Audio.play() rejection revokes ObjectURL and clears .mmt-speaking
  const voiceSrc = fs.readFileSync(path.join(ROOT, 'voice-extension.js'), 'utf8');
  const revoked = [];
  const docListeners = {};
  const btnClasses = new Set();
  const btnEl = {
    classList: {
      add: (c) => btnClasses.add(c),
      remove: (c) => btnClasses.delete(c),
      contains: (c) => btnClasses.has(c),
    },
  };
  const fakeDoc = {
    readyState: 'complete',
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} }, appendChild: () => {}, remove: () => {} }),
    head: { appendChild: () => {} },
    body: { appendChild: () => {} },
    addEventListener: (ev, fn) => { docListeners[ev] = fn; },
  };
  function FakeAudio(url) {
    this.src = url;
    this.playbackRate = 1;
    this.pause = () => {};
    this.play = () => Promise.reject(Object.assign(new Error('NotAllowedError'), { name: 'NotAllowedError' }));
  }
  const voiceWin = {
    __MMT_LOCALE: 'zh-CN',
    localStorage: {
      _m: new Map([['mmt_voice_settings_v1', JSON.stringify({ engine: 'vs', vsUrl: 'http://127.0.0.1:8000' })]]),
      getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
      setItem(k, v) { this._m.set(k, String(v)); },
    },
    document: fakeDoc,
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    Audio: FakeAudio,
    Blob: Blob,
    Uint8Array: Uint8Array,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    URL: {
      createObjectURL: () => 'blob:mmt-test-1',
      revokeObjectURL: (u) => revoked.push(u),
    },
    mmtVoiceBridge: {
      request: async (_url, opts) => {
        if (!opts || !opts.method || opts.method === 'GET') {
          return { status: 200, mime: 'application/json', text: '[{"id":"sp_1","name":"星野"}]' };
        }
        return { status: 200, mime: 'audio/wav', b64: Buffer.from('RIFF').toString('base64') };
      },
    },
    dispatchEvent: () => {},
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
  };
  voiceWin.window = voiceWin;
  vm.runInNewContext(voiceSrc, voiceWin);
  await voiceWin.mmtVoice.speak('老师早上好', '星野', btnEl);
  assert.ok(revoked.includes('blob:mmt-test-1'), 'play() rejection must immediately revoke created ObjectURL');
  assert.equal(btnClasses.has('mmt-speaking'), false, 'play() rejection must clear .mmt-speaking glow');

  // 3. web-post.js + mmt-locale.js: dropping a .json file resets dragDepth so body.mmt-dragging never sticks
  const webPostSrc = fs.readFileSync(path.join(ROOT, 'web', 'web-post.js'), 'utf8');
  const localeSrc = fs.readFileSync(path.join(ROOT, 'mmt-locale.js'), 'utf8');
  assert.match(webPostSrc, /dragleave|__mmtResetDrag/, 'web-post.js resets drag counter on .json drop interception');

  // 4. cafe-extension.js: boot timer clears immediately after mounting & bubble seed keys match observer keys
  const cafeExtSrc = fs.readFileSync(path.join(ROOT, 'cafe-extension.js'), 'utf8');
  let activeIntervals = new Set();
  let intervalTicks = 0;
  let nextTimerId = 1;
  const intervalFns = new Map();
  const postedToFrame = [];

  function makeEl(tag, id = '', cls = '') {
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: cls,
      dataset: {},
      style: {},
      textContent: '',
      _innerHTML: '',
      children,
      parentElement: null,
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      appendChild(c) { c.parentElement = el; children.push(c); return c; },
      insertBefore(c) { c.parentElement = el; children.unshift(c); return c; },
      remove() {},
      addEventListener() {},
      closest(sel) {
        if (sel === '.msg-box' && el._box) return el._box;
        return null;
      },
      querySelector(sel) {
        if (sel === '.box-name') return el._nameEl || null;
        if (sel.startsWith('#')) return findById(el, sel.slice(1)) || makeEl('button', sel.slice(1));
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '.msg-box.student .msg-bubble') return el._allBubbles || [];
        if (sel === '.msg-box.student') return el._studentBoxes || [];
        if (sel === '.msg-bubble') return el._bubbles || [];
        return [];
      },
    };
    return el;
  }
  const idMap = new Map();
  function reg(el) { if (el.id) idMap.set(el.id, el); return el; }
  function findById(_root, id) { return idMap.get(id) || null; }

  const nav = makeEl('div', '', 'bottom-nav');
  const moreBtn = reg(makeEl('div', 'nav-more-btn', 'nav-item'));
  nav.appendChild(moreBtn);
  const moreTiles = reg(makeEl('div', 'more-tiles'));
  const moreGen = reg(makeEl('div', 'more-general'));
  const chatContent = reg(makeEl('div', 'chat-content'));

  const bub1 = makeEl('div', '', 'msg-bubble');
  bub1.textContent = '历史消息气泡一';
  const box1 = makeEl('div', '', 'msg-box student');
  box1._nameEl = { textContent: '星野' };
  box1._bubbles = [bub1];
  bub1._box = box1;
  chatContent._studentBoxes = [box1];
  chatContent._allBubbles = [bub1];

  let lastObserverCb = null;
  const cafeDoc = {
    readyState: 'complete',
    documentElement: makeEl('html'),
    head: makeEl('head'),
    body: {
      appendChild(c) {
        reg(c);
        if (c.id === 'mmt-cafe-stage') {
          const shell = reg(makeEl('div', 'mmt-cafe-frame-shell'));
          Object.defineProperty(shell, 'innerHTML', { set() { idMap.delete('mmt-cafe-iframe'); } });
          const origAppend = shell.appendChild.bind(shell);
          shell.appendChild = (ch) => {
            reg(ch);
            if (ch.tagName === 'IFRAME') {
              ch.contentWindow = { postMessage: (m) => postedToFrame.push(m) };
            }
            return origAppend(ch);
          };
          c.appendChild(shell);
        }
        return c;
      },
    },
    createElement(tag) {
      const e = makeEl(tag);
      Object.defineProperty(e, 'id', {
        get() { return this._id || ''; },
        set(v) { this._id = v; if (v) idMap.set(v, this); },
      });
      return e;
    },
    getElementById(id) { return idMap.get(id) || null; },
    querySelector(sel) {
      if (sel === '.bottom-nav') return nav;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
  };

  const cafeWin = {
    __MMT_LOCALE: 'zh-CN',
    navigator: { userAgent: 'Windows NT 10.0', platform: 'Win32' },
    location: { origin: 'http://127.0.0.1:43120', href: 'http://127.0.0.1:43120/' },
    document: cafeDoc,
    localStorage: { getItem: () => null, setItem: () => {} },
    mmtCafe: {
      getStatus: async () => ({ isDesktop: true, state: 'starter-only', counts: { students: 0, furniture: 3 } }),
      setLayoutMode: async () => ({ ok: true }),
    },
    MutationObserver: function (cb) {
      lastObserverCb = cb;
      this.observe = () => {};
      this.disconnect = () => {};
    },
    addEventListener: () => {},
    setInterval(fn) {
      const id = nextTimerId++;
      activeIntervals.add(id);
      intervalFns.set(id, fn);
      return id;
    },
    clearInterval(id) { activeIntervals.delete(id); },
    setTimeout: () => 1,
    clearTimeout: () => {},
  };
  cafeWin.window = cafeWin;
  vm.runInNewContext(cafeExtSrc, cafeWin);

  // Tick any interval up to 5 times; it MUST self-clear on the very 1st tick since all 3 targets already exist
  for (let i = 0; i < 5; i++) {
    for (const [id, fn] of [...intervalFns.entries()]) {
      if (activeIntervals.has(id)) {
        intervalTicks++;
        fn();
      }
    }
  }
  assert.ok(intervalTicks <= 1, `cafe-extension boot interval should stop immediately when mounted, ticked ${intervalTicks} times`);

  // Open split cafe -> triggers startChatBubbleWatcher() -> simulate unrelated DOM mutation -> must NOT replay historical bub1
  await cafeWin.mmtCafeHost.openCafe('split');
  postedToFrame.length = 0;
  if (lastObserverCb) lastObserverCb([]);
  const replayed = postedToFrame.filter((m) => m && m.type === 'mmt-cafe:chat-bubble');
  assert.equal(replayed.length, 0, `historical chat bubbles must not replay on mutation, got ${JSON.stringify(replayed)}`);
});

test('Phase 1.5: main.js static server emits CSP/nosniff, returns 400 on bad URI, blocks /u/ symlink escape, and uses random image token', async (t) => {
  const Module = require('module');
  const origLoad = Module._load;
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_p1_srv_'));
  const handlers = new Map();
  const fakeWin = {
    webContents: {
      executeJavaScript: async () => JSON.stringify({
        momotalk_my_students_v7: '[{"id":"10000","studentId":10000}]',
        momotalk_custom_students_v1: '[]',
        momotalk_chats_v8: '{}',
        mmt_ai_persona_v1: '{"10000":"custom"}',
      }),
    },
  };
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAppUserModelId: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => tmpUserData,
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: false,
        },
        BrowserWindow: Object.assign(function () {}, { fromWebContents: () => fakeWin }),
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: async () => {}, openPath: async () => '' },
        dialog: {
          showMessageBox: async () => ({ response: 1 }),
          showSaveDialog: async () => ({ canceled: false, filePath: path.join(tmpUserData, 'out-backup.json') }),
          showOpenDialog: async () => ({ canceled: true }),
        },
        ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), on: () => {} },
        net: { fetch: (u, init) => fetch(u, init) },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };

  delete require.cache[require.resolve(MAIN_PATH)];
  const mainMod = require(MAIN_PATH);
  const port = await mainMod.startStaticServer({ allowPortFallback: true });
  t.after(async () => {
    await mainMod.stopStaticServer();
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
    fs.rmSync(tmpUserData, { recursive: true, force: true });
  });

  // 1. Malformed URI returns 400 (not 500) with nosniff
  const badUri = await rawHttpRequest({ port, reqPath: '/%E0%A4%A' });
  assert.equal(badUri.status, 400);
  assert.equal(badUri.headers['x-content-type-options'], 'nosniff');

  // 2. HTML response carries CSP + nosniff
  const idxRes = await rawHttpRequest({ port, reqPath: `${mainMod.BASE}/index.html` });
  assert.equal(idxRes.status, 200);
  assert.match(String(idxRes.headers['content-security-policy'] || ''), /default-src 'self'/);
  assert.equal(idxRes.headers['x-content-type-options'], 'nosniff');

  // 3. Symlink escape inside /u/ blocked with 403
  const imgDir = path.join(tmpUserData, 'images');
  const outsideFile = path.join(tmpUserData, 'secret.png');
  fs.mkdirSync(imgDir, { recursive: true });
  fs.writeFileSync(outsideFile, 'secret-bytes');
  const linkPath = path.join(imgDir, 'escape.png');
  let symlinkCreated = false;
  try {
    fs.symlinkSync(outsideFile, linkPath);
    symlinkCreated = true;
  } catch {}
  if (symlinkCreated) {
    const escRes = await rawHttpRequest({ port, reqPath: '/u/escape.png' });
    assert.equal(escRes.status, 403);
  }

  // 4. mmt-images:save produces 24-hex crypto random segment
  const saveImg = handlers.get('mmt-images:save');
  const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const imgUrl = await saveImg({}, `data:image/png;base64,${tinyPngB64}`);
  assert.match(String(imgUrl || ''), /\/u\/img-\d+-[0-9a-f]{24}\.png$/);

  // 5. preload exposes setUnread
  const preloadSrc = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
  assert.match(preloadSrc, /setUnread:\s*\(count\)\s*=>\s*ipcRenderer\.send\('mmt-shell:unread'/);

  // 6. backup handler emits v5 structured JSON with mmtWebStorage
  const backupFn = handlers.get('mmt-data:backup');
  assert.equal(await backupFn({ sender: {} }), true);
  const backupJson = JSON.parse(fs.readFileSync(path.join(tmpUserData, 'out-backup.json'), 'utf8'));
  assert.equal(backupJson.version, 5);
  assert.equal(backupJson.myStudents[0].studentId, 10000);
  assert.equal(backupJson.mmtWebStorage.mmt_ai_persona_v1, '{"10000":"custom"}');
});

test('Phase 1.6: cafe-extension enforces origin/source on postMessage and web-post validates remoteUrl & orders FileReader restore', async () => {
  const cafeExtSrc = fs.readFileSync(path.join(ROOT, 'cafe-extension.js'), 'utf8');
  let onMessage = null;
  const winObj = {
    __MMT_LOCALE: 'zh-CN',
    location: { origin: 'http://127.0.0.1:43110', href: 'http://127.0.0.1:43110/index.html' },
    navigator: { userAgent: 'Mozilla/5.0' },
    localStorage: { getItem: () => null, setItem: () => {} },
    document: {
      readyState: 'loading',
      documentElement: { classList: { toggle() {}, add() {}, remove() {} } },
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    addEventListener(ev, fn) { if (ev === 'message') onMessage = fn; },
    setInterval: () => 1,
    clearInterval: () => {},
  };
  winObj.window = winObj;
  vm.runInNewContext(cafeExtSrc, winObj);
  assert.equal(typeof onMessage, 'function');

  let savedStateWritten = false;
  winObj.localStorage.setItem = () => { savedStateWritten = true; };
  // Spoofed origin / source must be ignored without writing localStorage
  await onMessage({ source: { spoof: true }, origin: 'https://evil.example', data: { type: 'mmt-cafe:save-state', data: { x: 1 } } });
  await onMessage({ source: null, origin: 'http://127.0.0.1:43110', data: { type: 'mmt-cafe:save-state', data: { x: 1 } } });
  assert.equal(savedStateWritten, false);

  // Verify web-bridge PATCH & 100.100.100.200 SSRF parity and web-post URL filtering + sequential importData
  const webBridgeSrc = fs.readFileSync(path.join(ROOT, 'web', 'web-bridge.js'), 'utf8');
  const webPostSrc = fs.readFileSync(path.join(ROOT, 'web', 'web-post.js'), 'utf8');
  const lsMap = new Map();
  const headChildren = [];
  const webWin = {
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    navigator: { language: 'zh-CN' },
    localStorage: {
      get length() { return lsMap.size; },
      key: (i) => [...lsMap.keys()][i] ?? null,
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v)),
      removeItem: (k) => lsMap.delete(k),
      clear: () => lsMap.clear(),
    },
    document: {
      readyState: 'complete',
      head: { appendChild: (el) => { headChildren.push(el); } },
      body: { appendChild: () => {} },
      createElement: () => ({ style: {}, textContent: '', setAttribute: () => {}, appendChild: () => {}, remove: () => {} }),
      addEventListener: () => {},
      getElementById: () => null,
    },
    addEventListener: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    URL,
    Blob: class {},
  };
  let origCalledWithFile = null;
  let personaAtOrigTime = null;
  webWin.importData = (ev) => {
    origCalledWithFile = ev && ev.target && ev.target.files && ev.target.files[0];
    personaAtOrigTime = lsMap.get('mmt_ai_persona_v1') || null;
  };
  webWin.FileReader = function () {
    this.readAsText = () => {
      const payload = JSON.stringify({
        version: 5,
        mmtWebStorage: {
          mmt_ai_persona_v1: '{"10000":"persona-restored"}',
          mmt_cafe_remote_url_v1: 'http://100.100.100.200/evil',
        },
      });
      this.onload && this.onload({ target: { result: payload } });
    };
  };
  webWin.window = webWin;
  vm.runInNewContext(webBridgeSrc, webWin);
  vm.runInNewContext(webPostSrc, webWin);

  const patchStatus = await webWin.mmtVoiceBridge.request('https://100.100.100.200/api', { method: 'PATCH' });
  assert.equal(patchStatus.status, 0);
  assert.match(String(patchStatus.error || ''), /blocked host/i);
  const validPatchErr = webWin.__mmtValidateTargetUrl('https://api.example.com/v1/item', 'PATCH');
  assert.equal(validPatchErr, '');

  const fakeInput = { files: [{ name: 'backup.json' }], value: 'C:\\fakepath\\backup.json' };
  webWin.importData({ target: fakeInput });
  assert.equal(origCalledWithFile.name, 'backup.json');
  assert.equal(personaAtOrigTime, '{"10000":"persona-restored"}', 'mmtWebStorage must be restored BEFORE orig importData runs');
  assert.equal(lsMap.has('mmt_cafe_remote_url_v1'), false, 'unsafe SSRF remoteUrl must not be persisted during restore');

  const webStyleEl = headChildren.find((el) => el && el.id === 'mmt-web-style');
  assert.ok(webStyleEl, 'web-post.js must inject #mmt-web-style');
  assert.doesNotMatch(webStyleEl.textContent, /\.header\s+\.header-logo\s+a/, 'web-post must not hide header refresh link');
});

test('Phase 1.7: main.js Linux Ollama inspect selects install.sh instead of PowerShell irm', async (t) => {
  if (process.platform !== 'linux') {
    t.skip('Linux-specific inspectLocalOllama check');
    return;
  }
  const Module = require('module');
  const origLoad = Module._load;
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_p1_linux_'));
  const handlers = new Map();

  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAppUserModelId: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => tmpUserData,
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: false,
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: async () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), on: () => {} },
        net: {
          fetch: async () => ({
            ok: true,
            status: 200,
            json: async () => ({ models: [] }),
          }),
        },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };

  t.after(() => {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
    fs.rmSync(tmpUserData, { recursive: true, force: true });
  });

  delete require.cache[require.resolve(MAIN_PATH)];
  require(MAIN_PATH);

  const inspectHandler = handlers.get('mmt-ollama:inspect');
  assert.equal(typeof inspectHandler, 'function', 'mmt-ollama:inspect registered');
  const res = await inspectHandler({}, 'http://127.0.0.1:11434/v1');
  assert.equal(res.platform, 'linux');
  assert.match(String(res.installCmd || ''), /install\.sh/);
  assert.match(String(res.installCmdOfficial || ''), /install\.sh/);
  assert.doesNotMatch(String(res.installCmd || ''), /irm\s|install\.ps1/i);
  assert.doesNotMatch(String(res.installCmdOfficial || ''), /irm\s|install\.ps1/i);
});
