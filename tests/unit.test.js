'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const Module = require('node:module');
const childProcess = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MAIN_PATH = path.join(ROOT, 'main.js');
const LOCALE_SRC = fs.readFileSync(path.join(ROOT, 'mmt-locale.js'), 'utf8');
const AI_SRC = fs.readFileSync(path.join(ROOT, 'ai-extension.js'), 'utf8');
const VOICE_SRC = fs.readFileSync(path.join(ROOT, 'voice-extension.js'), 'utf8');
const FEATURES_SRC = fs.readFileSync(path.join(ROOT, 'mmt-features.js'), 'utf8');
const PKG_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const RUNNING_DATAS = JSON.parse(fs.readFileSync(path.join(ROOT, 'www', 'resources', 'running_datas.json'), 'utf8'));

// ── 轻量级 DOM 仿真器：支持常用选择器、属性/XSS 解析、MutationObserver、SpeechSynthesis ──
function decodeEntities(s) {
  return String(s).replace(/&(quot|#34|apos|#39|lt|gt|amp);/g, (_, e) => (
    { quot: '"', '#34': '"', apos: "'", '#39': "'", lt: '<', gt: '>', amp: '&' }[e] || _
  ));
}

function parseHtmlAttrs(rawAttrs) {
  const attrs = {};
  const re = /([A-Za-z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(rawAttrs))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function createDomSandbox(initialUrl = 'http://127.0.0.1:12345/tok123/index.html') {
  const storageMap = new Map();
  const localStorage = {
    get length() { return storageMap.size; },
    key(i) { return [...storageMap.keys()][i] ?? null; },
    getItem(k) { return storageMap.has(String(k)) ? storageMap.get(String(k)) : null; },
    setItem(k, v) { storageMap.set(String(k), String(v)); },
    removeItem(k) { storageMap.delete(String(k)); },
    clear() { storageMap.clear(); },
  };

  const observers = [];
  let notifyQueued = false;
  function notifyObservers() {
    if (notifyQueued) return;
    notifyQueued = true;
    queueMicrotask(() => {
      notifyQueued = false;
      for (const ob of observers) {
        if (ob._active) ob._cb([], ob);
      }
    });
  }

  class MockEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.bubbles = !!opts.bubbles;
      this.target = null;
      this.defaultPrevented = false;
      this._stopped = false;
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this._stopped = true; }
  }

  class MockElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this._attrs = {};
      this._children = [];
      this._listeners = {};
      this.parentElement = null;
      this.parentNode = null;
      this._textContent = '';
      this._value = '';
      this.checked = false;
      this.disabled = false;
      this.selected = false;
      this._src = '';
      this.dataset = new Proxy({}, {
        get: (_, prop) => this._attrs['data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())],
        set: (_, prop, val) => { this.setAttribute('data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), String(val)); return true; },
      });
      const styleMap = {};
      this.style = new Proxy(styleMap, {
        get: (t, k) => {
          if (k === 'setProperty') return (n, v) => { t[n] = String(v); };
          if (k === 'removeProperty') return (n) => { delete t[n]; };
          if (k === 'cssText') return t._cssText || '';
          return t[k] ?? '';
        },
        set: (t, k, v) => { t[k] = String(v); return true; },
      });
      this.classList = {
        _set: () => new Set(String(this._attrs.class || '').trim().split(/\s+/).filter(Boolean)),
        _save: (set) => {
          const s = [...set].join(' ');
          if (s) this._attrs.class = s;
          else delete this._attrs.class;
        },
        add: (...cls) => { const s = this.classList._set(); cls.forEach((c) => c && s.add(c)); this.classList._save(s); },
        remove: (...cls) => { const s = this.classList._set(); cls.forEach((c) => s.delete(c)); this.classList._save(s); },
        toggle: (c, force) => {
          const s = this.classList._set();
          const has = force === undefined ? !s.has(c) : !!force;
          if (has) s.add(c); else s.delete(c);
          this.classList._save(s);
          return has;
        },
        contains: (c) => this.classList._set().has(c),
      };
    }

    get id() { return this._attrs.id || ''; }
    set id(v) { this.setAttribute('id', v); }
    get className() { return this._attrs.class || ''; }
    set className(v) { this.setAttribute('class', v); }
    get title() { return this._attrs.title || ''; }
    set title(v) { this.setAttribute('title', v); }
    get href() { return this._attrs.href || ''; }
    set href(v) { this.setAttribute('href', v); }
    get src() { return this._src || this._attrs.src || ''; }
    set src(v) { this._src = String(v); this.setAttribute('src', String(v)); }
    get type() { return this._attrs.type || ''; }
    set type(v) { this.setAttribute('type', v); }
    get placeholder() { return this._attrs.placeholder || ''; }
    set placeholder(v) { this.setAttribute('placeholder', v); }
    get children() { return this._children; }
    get childNodes() { return this._children; }
    get firstChild() { return this._children[0] || null; }
    get firstElementChild() { return this._children[0] || null; }
    get attributes() {
      return Object.entries(this._attrs).map(([name, value]) => ({ name, value }));
    }

    get value() {
      if (this.tagName === 'SELECT' && !this._valueExplicit) {
        const opts = this.querySelectorAll('option');
        const sel = opts.find((o) => o.selected) || opts[0];
        return sel ? sel.value : '';
      }
      return this._value;
    }
    set value(v) {
      this._value = String(v ?? '');
      this._valueExplicit = true;
      if (this.tagName === 'SELECT') {
        const opts = this.querySelectorAll('option');
        opts.forEach((o) => { o.selected = (o.value === this._value); });
      }
    }

    get textContent() {
      if (!this._children.length) return this._textContent;
      return this._textContent + this._children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._children = [];
      this._textContent = String(v ?? '');
      notifyObservers();
    }

    get innerHTML() {
      return this._rawHtml !== undefined ? this._rawHtml : this.textContent;
    }
    set innerHTML(html) {
      this._rawHtml = String(html ?? '');
      this._children = [];
      this._textContent = '';
      parseInto(this, this._rawHtml);
      notifyObservers();
    }

    setAttribute(name, val) {
      const k = String(name).toLowerCase();
      this._attrs[k] = String(val);
      if (k === 'value') this._value = String(val);
      if (k === 'selected') this.selected = true;
      if (k === 'checked') this.checked = true;
      if (k === 'disabled') this.disabled = true;
    }
    getAttribute(name) {
      const k = String(name).toLowerCase();
      return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null;
    }
    removeAttribute(name) {
      delete this._attrs[String(name).toLowerCase()];
    }

    _adopt(child) {
      if (child instanceof MockDocumentFragment) {
        const arr = [...child._children];
        child._children = [];
        return arr;
      }
      if (child.parentElement) {
        const idx = child.parentElement._children.indexOf(child);
        if (idx >= 0) child.parentElement._children.splice(idx, 1);
      }
      child.parentElement = this;
      child.parentNode = this;
      return [child];
    }
    appendChild(child) {
      for (const c of this._adopt(child)) this._children.push(c);
      notifyObservers();
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    prepend(...nodes) {
      const list = [];
      for (const n of nodes) list.push(...this._adopt(n));
      this._children.unshift(...list);
      notifyObservers();
    }
    insertBefore(newNode, refNode) {
      const idx = refNode ? this._children.indexOf(refNode) : -1;
      const list = this._adopt(newNode);
      if (idx < 0) this._children.push(...list);
      else this._children.splice(idx, 0, ...list);
      notifyObservers();
      return newNode;
    }
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement._children.indexOf(this);
        if (idx >= 0) this.parentElement._children.splice(idx, 1);
        this.parentElement = null;
        this.parentNode = null;
        notifyObservers();
      }
    }

    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    }
    removeEventListener(type, fn) {
      if (!this._listeners[type]) return;
      this._listeners[type] = this._listeners[type].filter((f) => f !== fn);
    }
    dispatchEvent(ev) {
      if (!ev.target) ev.target = this;
      let cur = this;
      while (cur) {
        const h = cur['on' + ev.type];
        if (typeof h === 'function') h.call(cur, ev);
        const list = (cur._listeners[ev.type] || []).slice();
        for (const fn of list) fn.call(cur, ev);
        if (ev._stopped || ev.type === 'change' || ev.type === 'input') {
          if (ev.type === 'change' || ev.type === 'input') { /* bubbles too in DOM */ }
        }
        if (ev._stopped) break;
        cur = cur.parentElement;
      }
      return !ev.defaultPrevented;
    }
    click() {
      if (this.tagName === 'INPUT' && this.type === 'checkbox') this.checked = !this.checked;
      this.dispatchEvent(new MockEvent('click', { bubbles: true }));
    }
    focus() {}

    _matchesCompound(part, scopeEl) {
      let s = part.trim();
      if (!s) return false;
      if (s.startsWith(':scope')) {
        if (this !== scopeEl) return false;
        s = s.slice(6).trim();
        if (!s) return true;
      }
      let rest = s;
      // 处理 :not(...)
      const notMatches = [];
      rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => { notMatches.push(inner); return ''; });
      for (const nm of notMatches) {
        if (this._matchesCompound(nm, scopeEl)) return false;
      }
      // 处理属性 [attr] / [attr="val"] / [attr*='val']
      const attrRe = /\[([A-Za-z0-9_:-]+)(?:([*^]?)=["']?([^"'\]]*)["']?)?\]/g;
      let am;
      while ((am = attrRe.exec(rest))) {
        const val = this.getAttribute(am[1]);
        if (val === null) return false;
        if (am[2] !== undefined) {
          if (am[2] === '' && val !== am[3]) return false;
          if (am[2] === '*' && !val.includes(am[3])) return false;
          if (am[2] === '^' && !val.startsWith(am[3])) return false;
        }
      }
      rest = rest.replace(attrRe, '');
      const idM = rest.match(/#([A-Za-z0-9_-]+)/g);
      if (idM) {
        for (const t of idM) if (this.id !== t.slice(1)) return false;
        rest = rest.replace(/#[A-Za-z0-9_-]+/g, '');
      }
      const clsM = rest.match(/\.([A-Za-z0-9_-]+)/g);
      if (clsM) {
        for (const t of clsM) if (!this.classList.contains(t.slice(1))) return false;
        rest = rest.replace(/\.[A-Za-z0-9_-]+/g, '');
      }
      rest = rest.trim();
      if (rest && rest !== '*' && this.tagName !== rest.toUpperCase()) return false;
      return true;
    }

    _matchesSelector(sel, scopeEl) {
      const alts = sel.split(',').map((s) => s.trim()).filter(Boolean);
      return alts.some((alt) => {
        const tokens = [];
        let buf = '', inBracket = 0, inParen = 0;
        for (let i = 0; i < alt.length; i++) {
          const ch = alt[i];
          if (ch === '[') inBracket++;
          else if (ch === ']') inBracket = Math.max(0, inBracket - 1);
          else if (ch === '(') inParen++;
          else if (ch === ')') inParen = Math.max(0, inParen - 1);
          if (!inBracket && !inParen && ch === '>') {
            if (buf.trim()) tokens.push(buf.trim());
            tokens.push('>');
            buf = '';
          } else if (!inBracket && !inParen && /\s/.test(ch)) {
            if (buf.trim()) tokens.push(buf.trim());
            buf = '';
          } else {
            buf += ch;
          }
        }
        if (buf.trim()) tokens.push(buf.trim());
        if (!tokens.length) return false;
        const matchAt = (el, idx) => {
          if (idx < 0 || !el) return false;
          const part = tokens[idx];
          if (!el._matchesCompound(part, scopeEl)) return false;
          if (idx === 0) return true;
          if (tokens[idx - 1] === '>') {
            return matchAt(el.parentElement, idx - 2);
          }
          let p = el.parentElement;
          while (p) {
            if (matchAt(p, idx - 1)) return true;
            p = p.parentElement;
          }
          return false;
        };
        return matchAt(this, tokens.length - 1);
      });
    }

    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur._matchesSelector(sel, cur)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node._children) {
          if (c._matchesSelector(sel, this)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  class MockDocumentFragment {
    constructor() {
      this._children = [];
      this.nodeType = 11;
    }
    get firstElementChild() { return this._children[0] || null; }
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = null;
      this._children.push(child);
      return child;
    }
  }

  function parseInto(root, html) {
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link']);
    const stack = [root];
    const tokenRe = /<\/([A-Za-z0-9-]+)\s*>|<([A-Za-z0-9-]+)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(html))) {
      const top = stack[stack.length - 1];
      if (m[1]) {
        const closing = m[1].toLowerCase();
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName.toLowerCase() === closing) {
            stack.length = i;
            break;
          }
        }
      } else if (m[2]) {
        const tag = m[2].toLowerCase();
        const attrs = parseHtmlAttrs(m[3] || '');
        const el = new MockElement(tag);
        for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, val);
        el.parentElement = top;
        el.parentNode = top;
        top._children.push(el);
        if (!m[4] && !voidTags.has(tag)) stack.push(el);
      } else if (m[5]) {
        const txt = m[5];
        if (!top._children.length) top._textContent += txt;
      }
    }
  }

  const documentElement = new MockElement('html');
  const head = new MockElement('head');
  const body = new MockElement('body');
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  const doc = {
    documentElement,
    head,
    body,
    readyState: 'complete',
    title: 'MomoTalk',
    createElement: (tag) => new MockElement(tag),
    createDocumentFragment: () => new MockDocumentFragment(),
    addEventListener: () => {},
    getElementById: (id) => {
      const find = (node) => {
        for (const c of node._children) {
          if (c.id === id) return c;
          const hit = find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(documentElement);
    },
    querySelectorAll: (sel) => documentElement.querySelectorAll(sel),
    querySelector: (sel) => documentElement.querySelector(sel),
  };

  class MockMutationObserver {
    constructor(cb) { this._cb = cb; this._active = false; observers.push(this); }
    observe() { this._active = true; }
    disconnect() { this._active = false; }
  }

  const spokenUtterances = [];
  const createdUrls = [];
  const revokedUrls = [];
  let urlSeq = 0;

  class MockSpeechSynthesisUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.pitch = 1;
      this.voice = null;
      this.onend = null;
      this.onerror = null;
    }
  }
  class MockAudio {
    constructor(src) {
      this.src = src;
      this.playbackRate = 1;
      this.paused = false;
      this.onended = null;
      this.onerror = null;
    }
    pause() { this.paused = true; }
    async play() { return undefined; }
  }

  const voices = [
    { name: 'ZhVoiceA', lang: 'zh-CN', voiceURI: 'urn:zh:a' },
    { name: 'ZhVoiceB', lang: 'zh-CN', voiceURI: 'urn:zh:b' },
    { name: 'ZhVoiceC', lang: 'zh-TW', voiceURI: 'urn:zh:c' },
  ];

  const loc = new URL(initialUrl);
  const windowObj = {
    document: doc,
    location: {
      origin: loc.origin,
      pathname: loc.pathname,
      href: loc.href,
    },
    localStorage,
    navigator: { language: 'zh-CN' },
    MutationObserver: MockMutationObserver,
    SpeechSynthesisUtterance: MockSpeechSynthesisUtterance,
    speechSynthesis: {
      getVoices: () => voices,
      speak: (u) => spokenUtterances.push(u),
      cancel: () => {},
      onvoiceschanged: null,
    },
    Audio: MockAudio,
    Blob: class MockBlob { constructor(parts, opts) { this.parts = parts; this.type = opts?.type || ''; } },
    URL: {
      createObjectURL: () => { const u = `blob:mock-${++urlSeq}`; createdUrls.push(u); return u; },
      revokeObjectURL: (u) => { revokedUrls.push(u); },
    },
    Event: MockEvent,
    CustomEvent: MockEvent,
    TextEncoder,
    TextDecoder,
    atob: (b64) => Buffer.from(String(b64), 'base64').toString('binary'),
    btoa: (bin) => Buffer.from(String(bin), 'binary').toString('base64'),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    setTimeout,
    clearTimeout,
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); if (id.unref) id.unref(); return id; },
    clearInterval,
    fetch: async () => ({ ok: false, status: 404 }),
    __spokenUtterances: spokenUtterances,
    __createdUrls: createdUrls,
    __revokedUrls: revokedUrls,
    __flushObservers: async () => {
      for (const ob of observers) {
        if (ob._active) ob._cb([], ob);
      }
      await new Promise((r) => setTimeout(r, 15));
    },
  };
  windowObj.window = windowObj;
  windowObj.globalThis = windowObj;

  const ctx = vm.createContext(windowObj);
  return { ctx, doc, windowObj, localStorage, spokenUtterances, createdUrls, revokedUrls };
}

// ── Suite A: main.js 主进程逻辑测试（通过 Electron Stub + 真实 HTTP 服务）────────────
test('main.js: single-instance lock aborts when lock denied', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-lock-'));
  let quitCalled = false;
  let readyCalled = false;
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAppUserModelId: () => {},
          getPath: () => userData,
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          requestSingleInstanceLock: () => false,
          quit: () => { quitCalled = true; },
          on: () => {},
          whenReady: () => { readyCalled = true; return new Promise(() => {}); },
          setAboutPanelOptions: () => {},
        },
        BrowserWindow: { getAllWindows: () => [] },
        Menu: { setApplicationMenu: () => {}, buildFromTemplate: () => ({}) },
        dialog: {}, screen: {}, ipcMain: { handle: () => {} }, net: {}, shell: {},
        safeStorage: { isEncryptionAvailable: () => false },
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  delete require.cache[require.resolve(MAIN_PATH)];
  try {
    require(MAIN_PATH);
    assert.equal(quitCalled, true);
    assert.equal(readyCalled, false);
  } finally {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
    fs.rmSync(userData, { recursive: true, force: true });
  }
});

test('main.js: static server token gate, SSRF guard, SHELL localization, version, & Windows TTS env escaping', async (t) => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-main-'));
  const resDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-res-'));
  fs.mkdirSync(path.join(resDir, 'voice'), { recursive: true });
  fs.writeFileSync(path.join(resDir, 'voice', 'trump.pth'), Buffer.from('FAKEPTH'));
  const handlers = new Map();
  const capturedServers = [];
  const capturedTimers = [];
  let loadedUrl = '';
  let aboutOpts = null;
  let winClosedCb = null;
  let winOpts = null;
  let builtMenuTpl = null;

  // 本地无害 echo HTTP 服务，验证合法代理请求与超大响应拦截
  const echoSrv = http.createServer((req, res) => {
    if (req.url === '/big') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': String(33 * 1024 * 1024) });
      res.end('ok');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => echoSrv.listen(0, '127.0.0.1', r));
  const echoPort = echoSrv.address().port;

  const origLoad = Module._load;
  const origListen = http.Server.prototype.listen;
  const origSetTimeout = global.setTimeout;
  const origSetInterval = global.setInterval;
  const origResPath = process.resourcesPath;
  process.resourcesPath = resDir;

  http.Server.prototype.listen = function (...args) {
    capturedServers.push(this);
    return origListen.apply(this, args);
  };
  global.setTimeout = (fn, ms, ...a) => {
    const id = origSetTimeout(fn, ms, ...a);
    if (id && id.unref) id.unref();
    capturedTimers.push({ type: 'timeout', id });
    return id;
  };
  global.setInterval = (fn, ms, ...a) => {
    const id = origSetInterval(fn, ms, ...a);
    if (id && id.unref) id.unref();
    capturedTimers.push({ type: 'interval', id });
    return id;
  };

  let readyResolve;
  const readyDone = new Promise((r) => { readyResolve = r; });

  class FakeWin {
    constructor(opts) {
      winOpts = opts;
      this._destroyed = false;
      this.webContents = {
        on: () => {},
        setWindowOpenHandler: () => {},
        session: { on: () => {} },
        executeJavaScript: async () => '',
        insertCSS: async () => {},
        reload: () => {},
      };
    }
    loadURL(u) { loadedUrl = u; readyResolve(); }
    on(ev, fn) { if (ev === 'closed') winClosedCb = fn; }
    isDestroyed() { return this._destroyed; }
    isAlwaysOnTop() { return false; }
    getBounds() { return { width: 430, height: 880 }; }
    close() { this._destroyed = true; if (winClosedCb) winClosedCb(); }
  }
  FakeWin.getAllWindows = () => [];
  FakeWin.fromWebContents = () => null;

  const execCalls = [];
  const origExecFile = childProcess.execFile;
  childProcess.execFile = (cmd, args, optsOrCb, cbMaybe) => {
    const opts = typeof optsOrCb === 'function' ? {} : (optsOrCb || {});
    const cb = typeof optsOrCb === 'function' ? optsOrCb : cbMaybe;
    execCalls.push({ cmd, args, opts });
    if (opts.env && opts.env.MMT_TTS_WAV) {
      fs.writeFileSync(opts.env.MMT_TTS_WAV, Buffer.from('RIFFfakewav'));
    }
    if (cb) cb(null, '', '');
  };

  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAppUserModelId: () => {},
          getPath: () => userData,
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          requestSingleInstanceLock: () => true,
          quit: () => {},
          on: () => {},
          whenReady: () => Promise.resolve(),
          setAboutPanelOptions: (o) => { aboutOpts = o; },
          setBadgeCount: () => {},
        },
        BrowserWindow: FakeWin,
        Menu: { setApplicationMenu: () => {}, buildFromTemplate: (tpl) => { builtMenuTpl = tpl; return tpl; } },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }) },
        screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }] },
        ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
        net: {
          fetch: async (url, init) => {
            const res = await fetch(url, init);
            return {
              status: res.status,
              headers: { get: (k) => res.headers.get(k) },
              arrayBuffer: () => res.arrayBuffer(),
              text: () => res.text(),
            };
          },
        },
        shell: { openExternal: async () => {}, openPath: async () => '' },
        safeStorage: { isEncryptionAvailable: () => false },
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };

  t.after(() => {
    for (const tm of capturedTimers) {
      if (tm.type === 'timeout') clearTimeout(tm.id);
      else clearInterval(tm.id);
    }
    for (const s of capturedServers) { try { s.close(); } catch {} }
    try { echoSrv.close(); } catch {}
    http.Server.prototype.listen = origListen;
    global.setTimeout = origSetTimeout;
    global.setInterval = origSetInterval;
    childProcess.execFile = origExecFile;
    Module._load = origLoad;
    process.resourcesPath = origResPath;
    delete require.cache[require.resolve(MAIN_PATH)];
    fs.rmSync(userData, { recursive: true, force: true });
    fs.rmSync(resDir, { recursive: true, force: true });
  });

  delete require.cache[require.resolve(MAIN_PATH)];
  require(MAIN_PATH);
  await readyDone;

  // 1. 关于面板版本与 token 文件存在性
  assert.equal(aboutOpts.applicationVersion, PKG_JSON.version);
  assert.equal(fs.existsSync(path.join(userData, 'server-token')), true);

  // 2. 静态服务 Token 守卫、路径穿越防护、静态路由与 HTML 注入无 $& 破坏
  const u = new URL(loadedUrl);
  const tokenSeg = u.pathname.split('/')[1];
  const baseOrigin = u.origin;

  const getStatus = (reqPath) => new Promise((resolve, reject) => {
    http.get(baseOrigin + reqPath, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });

  assert.equal((await getStatus('/index.html')).status, 403);
  assert.equal((await getStatus(`/${tokenSeg}/%2e%2e/package.json`)).status, 403);
  assert.equal((await getStatus('/u/%2e%2e/secret.txt')).status, 403);
  assert.equal((await getStatus('/u/sub%2fname.png')).status, 403);

  const idx = await getStatus(`/${tokenSeg}/index.html`);
  assert.equal(idx.status, 200);
  const idxHtml = idx.body.toString('utf8');
  assert.match(idxHtml, /window\.__MMT_LOCALE="zh-CN"/);
  assert.match(idxHtml, /window\.__MMT_FJ=/);
  assert.match(idxHtml, /__mmtChatState/);
  assert.match(idxHtml, /<\/html>/i);

  const pdfRes = await getStatus(`/${tokenSeg}/docs/deploy-guide.pdf`);
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers['content-type'], 'application/pdf');

  const pthRes = await getStatus(`/${tokenSeg}/voice/trump.pth`);
  assert.equal(pthRes.status, 200);
  assert.equal(pthRes.body.toString('utf8'), 'FAKEPTH');

  for (const [assetPath, expectedMime] of [
    ['/__fj/avatar.jpg', 'image/jpeg'],
    ['/__fj/shiroya-avatar.jpg', 'image/jpeg'],
    ['/__fj/shiroya-wechat.jpg', 'image/jpeg'],
    ['/__fj/shiroya-donate-alipay.jpg', 'image/jpeg'],
    ['/__fj/shiroya-donate-wechat.png', 'image/png'],
  ]) {
    const fjRes = await getStatus(`/${tokenSeg}${assetPath}`);
    assert.equal(fjRes.status, 200, `Expected 200 for ${assetPath}`);
    assert.equal(fjRes.headers['content-type'], expectedMime);
    assert.ok(fjRes.body.length > 1000);
  }
  assert.equal((await getStatus(`/${tokenSeg}/__fj/unknown.png`)).status, 404);

  // 3. SSRF 守卫：拒绝非 HTTP/S、云元数据、0.0.0.0 与超大响应
  const reqHandler = handlers.get('mmt-voice:request');
  assert.equal((await reqHandler({}, { url: 'file:///etc/passwd' })).status, 0);
  assert.equal((await reqHandler({}, { url: 'http://169.254.169.254/latest/meta-data' })).status, 0);
  assert.equal((await reqHandler({}, { url: 'http://metadata.google.internal/' })).status, 0);
  assert.equal((await reqHandler({}, { url: 'http://0.0.0.0:11434/api/tags' })).status, 0);
  assert.equal((await reqHandler({}, { url: `http://127.0.0.1:${echoPort}/`, opts: { method: 'TRACE' } })).status, 0);

  const okProxy = await reqHandler({}, { url: `http://127.0.0.1:${echoPort}/test` });
  assert.equal(okProxy.status, 200);
  assert.deepEqual(JSON.parse(okProxy.text), { ok: true });

  const bigProxy = await reqHandler({}, { url: `http://127.0.0.1:${echoPort}/big` });
  assert.equal(bigProxy.status, 0);
  assert.match(bigProxy.error, /response too large/);

  // 4. Windows 平台特性与 TTS 参数经环境变量传递（防单引号 / 弯引号 / $() 注入 + windowsHide + 菜单合规）
  const ttsHandler = handlers.get('mmt-tts:base');
  if (process.platform === 'win32') {
    assert.equal(winOpts.autoHideMenuBar, true);
    assert.match(String(winOpts.icon || ''), /icon_1024\.png$/);
    assert.ok(Array.isArray(builtMenuTpl));
    assert.equal(builtMenuTpl.some((m) => m.label === 'MomoTalk'), false);
    const fileSub = builtMenuTpl[0].submenu;
    const helpSub = builtMenuTpl.find((m) => m.role === 'help').submenu;
    assert.ok(fileSub.some((item) => item.role === 'quit'));
    assert.ok(helpSub.some((item) => item.role === 'about'));

    const trapText = `Hello 'single' ’curly’ $(calc.exe)`;
    const ttsRes = await ttsHandler({}, { text: trapText, rate: 1.2 });
    assert.ok(ttsRes && ttsRes.b64);
    const pwCall = execCalls.find((c) => c.cmd === 'powershell.exe');
    assert.ok(pwCall);
    assert.equal(pwCall.opts.windowsHide, true);
    assert.equal(pwCall.opts.env.MMT_TTS_TEXT, trapText);
    assert.equal(fs.existsSync(pwCall.opts.env.MMT_TTS_WAV), false);
    assert.equal(pwCall.args.join(' ').includes('$(calc.exe)'), false);
  }
});

test('main.js: SHELL dictionary has 4-locale parity and complete zh-CN values', () => {
  const src = fs.readFileSync(MAIN_PATH, 'utf8');
  const m = src.match(/const SHELL = (\{[\s\S]*?\n\});/);
  assert.ok(m);
  const SHELL = vm.runInNewContext('(' + m[1] + ')');
  const cnKeys = Object.keys(SHELL['zh-CN']).sort();
  for (const loc of ['zh-TW', 'en', 'ja']) {
    assert.deepEqual(Object.keys(SHELL[loc]).sort(), cnKeys, `SHELL locale ${loc} key mismatch`);
  }
  assert.equal(SHELL['zh-CN'].view, '显示');
  assert.equal(SHELL['zh-CN'].github, 'ForJiang 主页（GitHub）');
});

test('main.js: Windows hidden background spawn avoids DETACHED_PROCESS + CREATE_NO_WINDOW conflict & heals console-less ollama serve', () => {
  const src = fs.readFileSync(MAIN_PATH, 'utf8');
  // 静态源码防回退断言（剔除注释后）：严禁将 detached: true 与 windowsHide: true 直接混用
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  assert.equal(/detached\s*:\s*true[\s\S]{0,80}windowsHide\s*:\s*true/.test(codeOnly), false);

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-bg-'));
  const origLoad = Module._load;
  const origSpawn = childProcess.spawn;
  const spawnCalls = [];
  let unrefCalled = false;
  let errorListenerBound = false;

  childProcess.spawn = (cmd, args, opts) => {
    spawnCalls.push({ cmd, args, opts });
    return {
      pid: 99999,
      on: (ev) => { if (ev === 'error') errorListenerBound = true; },
      unref: () => { unrefCalled = true; },
    };
  };
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAppUserModelId: () => {},
          getPath: () => userData,
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          setAboutPanelOptions: () => {},
        },
        BrowserWindow: { getAllWindows: () => [] },
        Menu: { setApplicationMenu: () => {}, buildFromTemplate: () => ({}) },
        dialog: {}, screen: {}, ipcMain: { handle: () => {} }, net: {}, shell: {},
        safeStorage: { isEncryptionAvailable: () => false },
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };

  delete require.cache[require.resolve(MAIN_PATH)];
  try {
    const exported = require(MAIN_PATH);
    exported.spawnHiddenBackground('C:\\Ollama\\ollama.exe', ['serve'], { cwd: 'C:\\Ollama' });
    assert.equal(spawnCalls.length, 1);
    assert.equal(spawnCalls[0].opts.detached, process.platform !== 'win32');
    assert.equal(spawnCalls[0].opts.stdio, 'ignore');
    assert.equal(spawnCalls[0].opts.windowsHide, true);
    assert.equal(spawnCalls[0].opts.cwd, 'C:\\Ollama');
    assert.equal(unrefCalled, true);
    assert.equal(errorListenerBound, true);

    const { findConsolelessOllamaServePids } = exported;
    // 1) 旧版 MomoTalk detached:true 遗留的无控制台 ollama.exe serve（含其 runner 子进程）→ 精准命中
    assert.deepEqual(
      findConsolelessOllamaServePids([
        { ProcessId: 62556, ParentProcessId: 45612, Name: 'ollama.exe', CommandLine: 'C:\\Users\\u\\AppData\\Local\\Programs\\Ollama\\ollama.exe serve' },
        { ProcessId: 77777, ParentProcessId: 62556, Name: 'ollama.exe', CommandLine: 'C:\\Users\\u\\AppData\\Local\\Programs\\Ollama\\ollama.exe runner --model x' },
      ]),
      [77777, 62556]
    );
    // 2) PowerShell 5.1 单对象解包兼容
    assert.deepEqual(
      findConsolelessOllamaServePids({ ProcessId: 62556, ParentProcessId: 45612, Name: 'ollama.exe', CommandLine: '"C:\\Ollama\\ollama.exe" serve' }),
      [62556]
    );
    // 3) 已拥有隐藏伪控制台 conhost.exe 0x4 的健康实例 → 不干预
    assert.deepEqual(
      findConsolelessOllamaServePids([
        { ProcessId: 62556, ParentProcessId: 45612, Name: 'ollama.exe', CommandLine: 'C:\\Ollama\\ollama.exe serve' },
        { ProcessId: 63000, ParentProcessId: 62556, Name: 'conhost.exe', CommandLine: '\\??\\C:\\Windows\\system32\\conhost.exe 0x4' },
      ]),
      []
    );
    // 4) 官方托盘程序 ollama app.exe 正在托管 → 不干预
    assert.deepEqual(
      findConsolelessOllamaServePids([
        { ProcessId: 10000, ParentProcessId: 5000, Name: 'ollama app.exe', CommandLine: '"C:\\Ollama\\ollama app.exe"' },
        { ProcessId: 62556, ParentProcessId: 10000, Name: 'ollama.exe', CommandLine: 'C:\\Ollama\\ollama.exe serve' },
      ]),
      []
    );
    // 5) 用户自己在 PowerShell / CMD 交互终端内手动启动 ollama serve → 不干预
    assert.deepEqual(
      findConsolelessOllamaServePids([
        { ProcessId: 20000, ParentProcessId: 4000, Name: 'powershell.exe', CommandLine: 'powershell.exe' },
        { ProcessId: 62556, ParentProcessId: 20000, Name: 'ollama.exe', CommandLine: 'ollama serve' },
      ]),
      []
    );
  } finally {
    childProcess.spawn = origSpawn;
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
    fs.rmSync(userData, { recursive: true, force: true });
  }
});

// ── Suite B: HTML stripping never decodes angle-bracket entities into tags ──
test('www/index.html: stripHtml leaves encoded tags inert', () => {
  const indexSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  const match = indexSrc.match(/function stripHtml\(s\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'stripHtml should exist');
  const stripHtml = vm.runInNewContext('(' + match[0] + ')');

  assert.equal(stripHtml('&lt;script&gt;alert(1)&lt;/script&gt;'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(stripHtml('&amp;lt;script&amp;gt;'), '&lt;script&gt;');
  assert.equal(stripHtml('<span>Hello<br></span>'), 'Hello\n');
});

// ── Suite B: mmt-locale.js 四语完整性、v8 ID 映射与跨聊天隔离 ──────────────────
test('mmt-locale.js: dictionary matches all 223 running_datas keys & fixes v8 composite chatId + race', async () => {
  const env = createDomSandbox('http://127.0.0.1:9999/tok/index.html');
  const { windowObj, doc } = env;

  const hoshinoSwim = {
    id: 100,
    familyName: { cn: '小鸟游', tw: '小鳥遊', en: 'Takanashi', jp: '小鳥遊' },
    givenName: { cn: '星野', tw: '星野', en: 'Hoshino', jp: '星野' },
    skinName: '泳装',
    displayName: 'Takanashi Hoshino (Swimsuit)',
  };
  const shiroko = {
    id: 101,
    familyName: { cn: '砂狼', tw: '砂狼', en: 'Sunaookami', jp: '砂狼' },
    givenName: { cn: '白子', tw: '白子', en: 'Shiroko', jp: 'シロコ' },
    skinName: '',
    displayName: 'Sunaookami Shiroko',
  };

  windowObj.__MMT_LOCALE = 'en';
  windowObj.myStudents = [
    { id: '1700000_100', studentId: 100 },
    { id: '1700001_101', studentId: 101 },
  ];
  windowObj.libraryById = { 100: hoshinoSwim, 101: shiroko };
  windowObj.chats = {
    '1700000_100': [{ id: 'b1', role: 'sensei', time: 1, items: [{ id: 'i1', type: 'text', text: 'hi' }] }],
    '1700001_101': [],
  };
  windowObj.currentStudentId = '1700000_100';
  windowObj.currentRole = 'sensei';
  let renderCount = 0;
  windowObj.renderChat = () => { renderCount++; };
  windowObj.saveChats = () => {};
  windowObj.saveMyStudents = () => {};
  windowObj.renderContactList = () => {};
  const savedImages = [];
  windowObj.mmtImages = {
    save: async (dataUrl) => { savedImages.push(dataUrl); return 'http://127.0.0.1:9999/tok/u/pic1.png'; },
  };
  windowObj.compressImage = async (dataUrl) => dataUrl;
  windowObj.emptyBox = (role) => ({ id: 'b_img', role, time: Date.now(), items: [] });
  windowObj.newItem = (type, extra) => Object.assign({ id: 'i_img', type }, extra);
  windowObj.chatBoxes = () => windowObj.chats[windowObj.currentStudentId];
  windowObj.onLocalImage = () => {};

  // 提供 #modal-body 测试 openReplyEditor 监听器去重
  const modalBody = doc.createElement('div');
  modalBody.id = 'modal-body';
  const row = doc.createElement('div');
  row.className = 'reply-opt-row';
  const inp = doc.createElement('input');
  row.appendChild(inp);
  const delBtn = doc.createElement('button');
  delBtn.className = 'del-reply-opt';
  row.appendChild(delBtn);
  modalBody.appendChild(row);
  doc.body.appendChild(modalBody);
  let replyOpenCount = 0;
  let replyClickCalls = 0;
  windowObj.openReplyEditor = () => {
    replyOpenCount++;
    modalBody.addEventListener('click', (e) => {
      if (e.target.closest('.del-reply-opt')) {
        replyClickCalls++;
        row.remove();
      }
    });
  };

  vm.runInContext(LOCALE_SRC, env.ctx);

  // 1. 核对 223 个 running_datas 键在 zh-TW / en / ja 全部存在且非空
  const expectedKeys = Object.keys(RUNNING_DATAS.texts);
  assert.equal(expectedKeys.length, 223);
  const dictMatch = LOCALE_SRC.match(/const LOCALES = (\{[\s\S]*?\n  \});/);
  assert.ok(dictMatch);
  const dicts = vm.runInNewContext('(' + dictMatch[1] + ')');
  for (const loc of ['zh-TW', 'en', 'ja']) {
    for (const k of expectedKeys) {
      assert.equal(typeof dicts[loc][k], 'string', `Missing key ${k} in ${loc}`);
      assert.ok(dicts[loc][k].length > 0, `Empty key ${k} in ${loc}`);
    }
  }

  // 2. 验证 v8 复合会话 ID 解析 + 泳装 cnNameOf 保留
  const st = windowObj.__mmtChatState();
  assert.equal(st.id, '1700000_100');
  assert.equal(st.studentId, 100);
  assert.equal(st.name, 'Takanashi Hoshino (Swimsuit)');
  assert.equal(st.nameCn, '小鸟游星野（泳装）');
  assert.equal(st.baseNameCn, '小鸟游星野');

  const slist = windowObj.__mmtStudentList();
  assert.equal(slist.length, 2);
  assert.equal(slist[0].nameCn, '小鸟游星野（泳装）');

  // 3. 验证 pushStudent(text, targetChatId) 在用户切走会话后只写回原会话
  windowObj.currentStudentId = '1700001_101';
  const beforeRender = renderCount;
  st.pushStudent('delayed reply', '1700000_100');
  assert.equal(windowObj.chats['1700000_100'].slice(-1)[0].items[0].text, 'delayed reply');
  assert.equal(windowObj.chats['1700001_101'].length, 0);
  assert.equal(renderCount, beforeRender);

  // 4. openReplyEditor 多次调用不叠加重复 click 监听器
  windowObj.openReplyEditor();
  windowObj.openReplyEditor();
  windowObj.openReplyEditor();
  assert.equal(replyOpenCount, 3);
  delBtn.click();
  // 删除行一次移除成功，且监听器仅触发一次
  assert.equal(replyClickCalls, 1);
  assert.equal(modalBody.querySelectorAll('.reply-opt-row').length, 0);

  // 5. onLocalImage 经 mmtImages.save 转存到 /u/，避免 base64 入 localStorage
  env.windowObj.FileReader = class {
    readAsDataURL() {
      this.result = 'data:image/png;base64,AAA';
      this.onload && this.onload({ target: { result: this.result } });
    }
  };
  await windowObj.onLocalImage({ target: { value: '', files: [{ type: 'image/png', name: 'a.png' }] } });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedImages.length, 1);
  assert.equal(windowObj.chats['1700001_101'].slice(-1)[0].items[0].src, 'http://127.0.0.1:9999/tok/u/pic1.png');

  // 6. Windows 平台下简体中文使用指南展示 Ctrl+Shift+E / Ctrl+Shift+B 而非 macOS ⌘ 快捷键
  const winGuideEnv = createDomSandbox('http://127.0.0.1:9999/tok/index.html');
  winGuideEnv.windowObj.navigator.platform = 'Win32';
  winGuideEnv.windowObj.__MMT_LOCALE = 'zh-CN';
  const tutList = winGuideEnv.doc.createElement('div');
  tutList.id = 'tutorial-list';
  winGuideEnv.doc.body.appendChild(tutList);
  vm.runInContext(LOCALE_SRC, winGuideEnv.ctx);
  const guideEl = winGuideEnv.doc.getElementById('mmt-tutorial-guide');
  assert.ok(guideEl);
  assert.match(guideEl.innerHTML, /Ctrl\+Shift\+E/);
  assert.match(guideEl.innerHTML, /Ctrl\+Shift\+B/);
  assert.equal(guideEl.innerHTML.includes('⌘'), false);
});

// ── Suite C: ai-extension.js 人设/温度/动态视觉端点/UI 保留 ────────────────────
test('ai-extension.js: swimsuit personas reachable, temp=0 kept, dynamic vision endpoint & UI preservation', async () => {
  const env = createDomSandbox('http://127.0.0.1:18080/tok/index.html');
  const { windowObj, doc, localStorage } = env;

  // 构造 #more-general 与原有原生开关
  const moreGen = doc.createElement('div');
  moreGen.id = 'more-general';
  const origCard = doc.createElement('div');
  origCard.className = 'about-card';
  origCard.innerHTML = '<input type="checkbox" id="auto-backup-switch"><button id="btn-clear-local-data">clear</button>';
  moreGen.appendChild(origCard);
  const ph = doc.createElement('div');
  ph.id = 'general-placeholder';
  moreGen.appendChild(ph);
  doc.body.appendChild(moreGen);

  const reqLog = [];
  windowObj.mmtVoiceBridge = {
    request: async (url, opts) => {
      reqLog.push({ url, opts });
      if (url.endsWith('/chat/completions')) {
        return { status: 200, text: JSON.stringify({ choices: [{ message: { content: '测试回复内容' } }] }) };
      }
      if (url.endsWith('/api/chat')) {
        return { status: 200, text: JSON.stringify({ message: { content: '测试描述内容' } }) };
      }
      return { status: 200, text: JSON.stringify({ data: [{ id: 'gpt-4o-mini' }, { id: 'bad" onclick="alert(1)' }] }) };
    },
  };
  windowObj.mmtSafe = {
    encrypt: async (s) => 'enc:' + s,
    decrypt: async (s) => String(s).replace(/^enc:/, ''),
  };
  windowObj.mmtImages = { list: async () => [] };

  let currentSt = {
    id: 'chat_swim_100',
    name: 'Hoshino (Swimsuit)',
    nameCn: '小鸟游星野（泳装）',
    history: [{ role: 'sensei', text: '热不热？' }],
    pushStudent: (t) => currentSt.history.push({ role: 'student', text: t }),
  };
  windowObj.__mmtChatState = () => currentSt;

  vm.runInContext(AI_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 10));

  // 1. 原生组件未被 innerHTML 覆盖清除
  assert.ok(doc.getElementById('auto-backup-switch'));
  assert.ok(doc.getElementById('btn-clear-local-data'));
  assert.ok(doc.getElementById('mmta-url'));

  // 2. 泳装人设 + 考据人设可达性
  const hoshinoSwim = windowObj.mmtAi.resolvePersonaBase({ id: 'none_1', nameCn: '小鸟游星野（泳装）', name: 'Hoshino (Swimsuit)' });
  assert.equal(hoshinoSwim.source, 'builtin');
  assert.match(hoshinoSwim.text, /泳装/);
  const shirokoSwim = windowObj.mmtAi.resolvePersonaBase({ id: 'none_2', nameCn: '砂狼白子（泳装）', name: 'Shiroko (Swimsuit)' });
  assert.equal(shirokoSwim.source, 'builtin');
  assert.match(shirokoSwim.text, /泳装/);
  const terror = windowObj.mmtAi.resolvePersonaBase({ id: 'none_3', nameCn: '砂狼白子*恐怖', name: 'Shiroko*Terror' });
  assert.equal(terror.source, 'builtin');
  assert.match(terror.text, /色彩|成熟冷艳/);
  const kayoko = windowObj.mmtAi.resolvePersonaBase({ id: 'none_4', nameCn: '鬼方佳代子', name: 'Kayoko' });
  assert.match(kayoko.text, /便利屋68/);
  const tsurugi = windowObj.mmtAi.resolvePersonaBase({ id: 'none_5', nameCn: '剑先鹤城', name: 'Tsurugi' });
  assert.match(tsurugi.text, /正义实现委员会/);

  // 3. temperature = 0 保留，云端接口不发送 Ollama 私有 options.num_ctx
  Object.assign(windowObj.mmtAi.settings, {
    enabled: true,
    baseUrl: 'https://cloud.example.com/v1',
    apiKey: 'sk-test-xyz',
    model: 'gpt-4o-mini',
    temperature: 0,
    visOn: false,
  });
  reqLog.length = 0;
  await windowObj.mmtAi.generate();
  const chatCall = reqLog.find((c) => c.url === 'https://cloud.example.com/v1/chat/completions');
  assert.ok(chatCall);
  const chatBody = JSON.parse(chatCall.opts.body);
  assert.equal(chatBody.temperature, 0);
  assert.equal(chatBody.options, undefined);
  assert.equal(chatCall.opts.headers.Authorization, 'Bearer sk-test-xyz');

  // 4. describeImage 不硬编码 11434：配置了云端 visBaseUrl 时走 OpenAI 多模态协议
  Object.assign(windowObj.mmtAi.settings, {
    visOn: true,
    visBaseUrl: 'https://vision.example.com/v1',
    visModel: 'gpt-4o-mini',
  });
  windowObj.fetch = async () => ({
    ok: true,
    headers: { get: () => 'image/png' },
    arrayBuffer: async () => Uint8Array.from([137, 80, 78, 71]).buffer,
  });
  reqLog.length = 0;
  const desc = await windowObj.mmtAi.describeImage('http://127.0.0.1:18080/tok/u/pic.png');
  assert.equal(desc, '测试回复内容');
  const visCall = reqLog.find((c) => c.url === 'https://vision.example.com/v1/chat/completions');
  assert.ok(visCall, 'Expected vision request to hit configured cloud endpoint');
  assert.equal(reqLog.some((c) => c.url.includes('11434')), false);
  const visPayload = JSON.parse(visCall.opts.body);
  assert.equal(visPayload.messages[0].content[1].type, 'image_url');
  assert.match(visPayload.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);

  // 5. XSS 防护：触发拉取模型列表后，恶意模型名在下拉 option 与 datalist 中均不逃逸属性
  doc.getElementById('mmta-fetch').click();
  await new Promise((r) => setTimeout(r, 20));
  const sel = doc.getElementById('mmta-model-sel');
  assert.ok(sel);
  const badOpt = [...sel.querySelectorAll('option')].find((o) => o.value.includes('bad'));
  assert.ok(badOpt);
  assert.equal(badOpt.value, 'bad" onclick="alert(1)');
  assert.equal(badOpt.getAttribute('onclick'), null);
  const dlOpt = [...doc.getElementById('mmta-model-list').querySelectorAll('option')].find((o) => o.value.includes('bad'));
  assert.ok(dlOpt);
  assert.equal(dlOpt.getAttribute('onclick'), null);
});

test('ai-extension.js: Ollama URL normalization, /api/tags fallback, auto-switch on 404, <think> strip, & hookSend guards', async () => {
  const env = createDomSandbox('http://127.0.0.1:18083/tok/index.html');
  const { windowObj, doc, localStorage } = env;

  const moreGen = doc.createElement('div');
  moreGen.id = 'more-general';
  doc.body.appendChild(moreGen);

  let mode = 'tags-fallback'; // 'tags-fallback' | 'retry-404' | 'offline' | 'empty-models'
  const callUrls = [];
  const usedModels = [];
  windowObj.mmtVoiceBridge = {
    request: async (url, opts) => {
      callUrls.push(url);
      if (mode === 'offline') return { status: 0, error: 'connect ECONNREFUSED' };
      if (url.endsWith('/v1/models')) {
        if (mode === 'tags-fallback') return { status: 404, text: 'Not Found' };
        if (mode === 'empty-models') return { status: 200, text: JSON.stringify({ data: [] }) };
        return { status: 200, text: JSON.stringify({ data: [{ id: 'qwen2.5:1.5b' }, { id: 'bge-m3:latest' }] }) };
      }
      if (url.endsWith('/api/tags')) {
        if (mode === 'empty-models') return { status: 200, text: JSON.stringify({ models: [] }) };
        return { status: 200, text: JSON.stringify({ models: [{ name: 'bge-m3:latest' }, { name: 'qwen2.5vl:3b' }, { name: 'qwen2.5:1.5b' }] }) };
      }
      if (url.endsWith('/chat/completions')) {
        const body = JSON.parse(opts.body);
        usedModels.push(body.model);
        if (mode === 'retry-404' && body.model === 'qwen2.5:7b') {
          return { status: 404, text: JSON.stringify({ error: { message: "model 'qwen2.5:7b' not found" } }) };
        }
        return {
          status: 200,
          text: JSON.stringify({
            choices: [{ message: { content: '<think>reasoning trace</think>唔嘿～老师，今天也很有精神呐！' } }],
          }),
        };
      }
      return { status: 404, text: '' };
    },
  };
  windowObj.mmtSafe = { encrypt: async (s) => s, decrypt: async (s) => s };
  windowObj.mmtImages = { list: async () => [] };

  let fakeState = {
    id: 'chat_100',
    name: '小鸟游 星野',
    nameCn: '小鸟游星野',
    get count() { return this.history.length; },
    history: [{ role: 'sensei', text: '早上好！' }],
    pushStudent: (t) => fakeState.history.push({ role: 'student', text: t }),
  };
  windowObj.__mmtChatState = () => fakeState;
  let sendShouldAdd = false;
  windowObj.sendMessage = () => {
    if (sendShouldAdd) fakeState.history.push({ role: 'sensei', text: '新消息' });
  };

  // 默认配置未包含 /v1（用户输入 http://127.0.0.1:11434）且默认模型为缺失的 qwen2.5:7b
  localStorage.setItem('mmt_ai_settings_v1', JSON.stringify({
    enabled: true,
    baseUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:7b',
    visOn: false,
  }));

  vm.runInContext(AI_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 40));

  // 1. normalizeBaseUrl 自动补 /v1；启动静默拉取回退 /api/tags 并跳过 embedding/视觉模型选中 qwen2.5:1.5b
  assert.equal(windowObj.mmtAi.normalizeBaseUrl('http://127.0.0.1:11434'), 'http://127.0.0.1:11434/v1');
  assert.ok(callUrls.some((u) => u.endsWith('/api/tags')));
  assert.equal(windowObj.mmtAi.settings.model, 'qwen2.5:1.5b');
  const modelSel = doc.getElementById('mmta-model-sel');
  assert.equal(modelSel.classList.contains('mmt-hide'), false);

  // 2. 输入自定义/未下载模型后再点拉取，下拉框不应隐藏（避免无法选回已安装模型）
  doc.getElementById('mmta-model').value = 'missing-custom-model';
  windowObj.mmtAi.settings.model = 'missing-custom-model';
  mode = 'retry-404';
  doc.getElementById('mmta-fetch').click();
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(doc.getElementById('mmta-model-sel').classList.contains('mmt-hide'), false);

  // 3. 聊天时若仍停留在缺失的 qwen2.5:7b 收到 404，自动切换 qwen2.5:1.5b 重试并剥离 <think> 标签
  windowObj.mmtAi.settings.model = 'qwen2.5:7b';
  usedModels.length = 0;
  await windowObj.mmtAi.generate();
  assert.deepEqual(usedModels, ['qwen2.5:7b', 'qwen2.5:1.5b']);
  assert.equal(fakeState.history.slice(-1)[0].text, '唔嘿～老师，今天也很有精神呐！');

  // 4. 空发送（未增加消息数）和 Demo 模式下 hookSend 不应触发 AI 自动回复
  let genScheduledCalls = 0;
  const origGenerate = windowObj.mmtAi.generate;
  // 用真实 hookSend 验证 count 未变 / demo 模式不生成
  await new Promise((r) => setTimeout(r, 350)); // 等待 hookTimer 挂载
  const beforeLen = fakeState.history.length;
  sendShouldAdd = false;
  windowObj.sendMessage();
  await new Promise((r) => setTimeout(r, 650));
  assert.equal(fakeState.history.length, beforeLen);

  localStorage.setItem('mmt_demo_mode_v1', '1');
  sendShouldAdd = true;
  windowObj.sendMessage();
  await new Promise((r) => setTimeout(r, 650));
  assert.equal(fakeState.history.slice(-1)[0].role, 'sensei');
  localStorage.setItem('mmt_demo_mode_v1', '0');
  assert.equal(typeof origGenerate, 'function');

  // 5. 本地 Ollama 未启动时在测试连接给出清晰离线提示
  mode = 'offline';
  doc.getElementById('mmta-test').click();
  await new Promise((r) => setTimeout(r, 25));
  assert.match(doc.getElementById('mmta-status').textContent, /Ollama|11434/);

  // 6. 本地 Ollama 无任何模型时点击拉取弹出 Ollama 配置询问弹窗并支持安装/拉取
  mode = 'empty-models';
  doc.getElementById('mmta-fetch').click();
  await new Promise((r) => setTimeout(r, 40));
  const ollamaOv = doc.getElementById('mmt-ollama-overlay');
  assert.ok(ollamaOv);
  assert.match(ollamaOv.textContent, /Ollama/);
  assert.ok(doc.getElementById('mmto-model-input'));
  ollamaOv.remove();

  // 7. 当历史末尾为 student 消息（点击头像续写）时，发送给模型的最后一条消息必须为 user 角色（防 Ollama 返回空串）
  mode = 'retry-404';
  let capturedMsgs = null;
  const origReq = windowObj.mmtVoiceBridge.request;
  windowObj.mmtVoiceBridge.request = async (u, o) => {
    if (u.endsWith('/chat/completions')) capturedMsgs = JSON.parse(o.body).messages;
    return origReq(u, o);
  };
  fakeState.history.push({ role: 'student', text: '刚才说到哪里来着？' });
  await windowObj.mmtAi.generate();
  assert.ok(Array.isArray(capturedMsgs));
  assert.equal(capturedMsgs[capturedMsgs.length - 1].role, 'user');
});

test('mmt-locale.js: all 4 tutorial locales include built-in Ollama commands & Android notice, and local image triggers AI', async () => {
  for (const loc of ['zh-CN', 'zh-TW', 'en', 'ja']) {
    const env = createDomSandbox('http://127.0.0.1:9999/tok/index.html');
    env.windowObj.__MMT_LOCALE = loc;
    const tutList = env.doc.createElement('div');
    tutList.id = 'tutorial-list';
    env.doc.body.appendChild(tutList);
    vm.runInContext(LOCALE_SRC, env.ctx);
    const guideEl = env.doc.getElementById('mmt-tutorial-guide');
    assert.ok(guideEl, `Tutorial guide missing for ${loc}`);
    assert.match(guideEl.innerHTML, /irm https:\/\/ollama\.com\/install\.ps1 \| iex/);
    assert.match(guideEl.innerHTML, /curl -fsSL https:\/\/ollama\.com\/install\.sh \| sh/);
    assert.match(guideEl.innerHTML, /qwen2\.5:7b/);
    assert.match(guideEl.innerHTML, /安卓版本暂时无法使用|安卓版本暫時無法使用|unavailable on Android|Android 版では現在ご利用いただけません/);
  }

  // 验证通过瓷贴选中本地图片保存后会自动触发 mmtAi.generate()
  const imgEnv = createDomSandbox('http://127.0.0.1:9999/tok/index.html');
  const { windowObj } = imgEnv;
  windowObj.currentStudentId = '1700000_100';
  windowObj.currentRole = 'sensei';
  windowObj.chats = { '1700000_100': [] };
  windowObj.saveChats = () => {};
  windowObj.renderChat = () => {};
  windowObj.mmtImages = { save: async () => 'http://127.0.0.1:9999/tok/u/img1.png' };
  windowObj.compressImage = async (u) => u;
  windowObj.emptyBox = (role) => ({ id: 'b1', role, time: Date.now(), items: [] });
  windowObj.newItem = (type, extra) => Object.assign({ id: 'i1', type }, extra);
  windowObj.chatBoxes = () => windowObj.chats[windowObj.currentStudentId];
  windowObj.onLocalImage = () => {};
  let aiTriggered = 0;
  windowObj.mmtAi = { settings: { enabled: true }, generate: () => { aiTriggered++; } };
  windowObj.FileReader = class {
    readAsDataURL() {
      this.result = 'data:image/png;base64,AAA';
      this.onload && this.onload({ target: { result: this.result } });
    }
  };
  vm.runInContext(LOCALE_SRC, imgEnv.ctx);
  await windowObj.onLocalImage({ target: { value: '', files: [{ type: 'image/png', name: 'x.png' }] } });
  await new Promise((r) => setTimeout(r, 650));
  assert.equal(aiTriggered, 1);
});

// ── Suite D: voice-extension.js wait/RVC修复/撤销URL/自动朗读/UI 保留 ──────────
test('voice-extension.js: RVC flow fixed, sysVoice honored, ObjectURL revoked, auto-TTS survives innerHTML & UI kept', async () => {
  const env = createDomSandbox('http://127.0.0.1:18081/tok/index.html');
  const { windowObj, doc, localStorage, spokenUtterances, createdUrls, revokedUrls } = env;
  windowObj.__MMT_LOCALE = 'en';
  windowObj.__mmtStudentList = () => [{ id: 'c1', studentId: 100, name: 'Takanashi Hoshino', nameCn: '小鸟游星野' }];

  let curChat = 'c1';
  windowObj.__mmtChatState = () => ({ id: curChat });

  // 构造 #more-students 及上游自建表单 + #chat-content
  const moreSt = doc.createElement('div');
  moreSt.id = 'more-students';
  moreSt.innerHTML = '<div id="students-placeholder">old</div><input id="custom-student-name"><input id="anim-time-range">';
  doc.body.appendChild(moreSt);

  const chatContent = doc.createElement('div');
  chatContent.id = 'chat-content';
  chatContent.innerHTML = '<div class="msg-box student"><div class="box-name">Takanashi Hoshino</div><div class="msg-item" data-item-id="i1"><div class="msg-bubble">First</div></div></div>';
  doc.body.appendChild(chatContent);

  const fetchCalls = [];
  windowObj.fetch = async (u) => {
    fetchCalls.push(u);
    if (String(u) === './voice/trump.pth') {
      return { ok: true, arrayBuffer: async () => Uint8Array.from([1, 2, 3, 4]).buffer };
    }
    return { ok: false, status: 404 };
  };
  windowObj.mmtTTSBase = { synth: async () => ({ b64: Buffer.from('BASEWAV').toString('base64'), mime: 'audio/wav' }) };

  const bridgeCalls = [];
  let speechAttempts = 0;
  windowObj.mmtVoiceBridge = {
    request: async (url, opts) => {
      bridgeCalls.push({ url, opts });
      if (url.endsWith('/api/v1/health')) return { status: 200, text: '{"ok":true}' };
      if (url.endsWith('/api/v1/characters') && (!opts.method || opts.method === 'GET')) {
        return { status: 200, text: JSON.stringify([{ id: '1', name: 'Alice' }]) };
      }
      if (url.endsWith('/api/v1/characters') && opts.method === 'POST') return { status: 200, text: '{"ok":true}' };
      if (url.endsWith('/v1/audio/speech')) {
        speechAttempts++;
        if (speechAttempts === 1) return { status: 404, text: 'not found' };
        return { status: 200, b64: Buffer.from('VSWAV').toString('base64'), mime: 'audio/wav' };
      }
      if (url.endsWith('/api/v1/rvc/convert')) {
        return { status: 404, text: 'no model' };
      }
      if (url.endsWith('/api/v1/rvc/import')) {
        return { status: 200, text: '{"ok":true}' };
      }
      if (url.endsWith('/api/convert')) {
        return { status: 200, text: JSON.stringify({ audio: Buffer.from('RVCWAV').toString('base64') }) };
      }
      if (url.endsWith('/api/health')) {
        return { status: 200, text: JSON.stringify({ ok: true, models: ['modelA" onclick="alert(1)'] }) };
      }
      return { status: 404, text: '' };
    },
  };

  // 配置 RVC 与 index_rate = 0、sysVoice 偏好
  localStorage.setItem('mmt_voice_settings_v1', JSON.stringify({
    auto: true,
    engine: 'rvc',
    vsUrl: 'http://127.0.0.1:8000',
    rvcUrl: 'http://127.0.0.1:7865',
    rvcOn: true,
    rvcKey: 0,
    rvcIndex: 0,
    sysVoice: 'urn:zh:b',
  }));

  vm.runInContext(VOICE_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 25));

  // 1. 原生控件保留，且 RVC 模式下学生音色映射卡片保持可见
  assert.ok(doc.getElementById('custom-student-name'));
  assert.ok(doc.getElementById('anim-time-range'));
  assert.equal(doc.getElementById('students-placeholder'), null);
  assert.notEqual(doc.getElementById('mmtv-voicemap-card').style.display, 'none');

  // 2. 模型下拉选项不会注入 XSS 属性
  const rvcSel = doc.getElementById('mmtv-rvc-model-sel');
  const injectedOpt = [...rvcSel.querySelectorAll('option')].find((o) => o.value.includes('modelA'));
  assert.ok(injectedOpt);
  assert.equal(injectedOpt.getAttribute('onclick'), null);

  // 3. S.sysVoice 与统一规范键生效
  const vRes = windowObj.mmtVoice.resolveVoice('Takanashi Hoshino');
  assert.equal(vRes.voice.voiceURI, 'urn:zh:b');

  // 4. RVC + VS 404 自动建角（用规范简体名 小鸟游星野）并重试 + ./voice/trump.pth + index_rate=0 保留
  await windowObj.mmtVoice.speak('Hello Sensei', 'Takanashi Hoshino', null);
  const charPost = bridgeCalls.find((c) => c.url.endsWith('/api/v1/characters') && c.opts.method === 'POST');
  assert.ok(charPost);
  assert.match(Buffer.from(charPost.opts.body).toString('utf8'), /name="name"\r\n\r\n小鸟游星野/);
  assert.equal(speechAttempts, 2);
  assert.ok(fetchCalls.includes('./voice/trump.pth'), 'Must fetch relative ./voice/trump.pth');
  const rvcBridgeCall = bridgeCalls.find((c) => c.url.endsWith('/api/convert'));
  assert.ok(rvcBridgeCall);
  assert.equal(JSON.parse(rvcBridgeCall.opts.body).params.index_rate, 0);

  // 5. stopAll / 二次播放正确回收 ObjectURL
  windowObj.mmtVoice.stopAll();
  assert.equal(revokedUrls.length, createdUrls.length);
  assert.ok(createdUrls.length >= 1);

  // 6. 自动朗读在 v8 innerHTML 整段重渲染后仅对新增学生 data-item-id 触发
  windowObj.mmtVoice.settings.engine = 'system';
  windowObj.mmtVoice.settings.auto = true;
  spokenUtterances.length = 0;
  // 历史记录已于初始加载时记录过 i1；整段替换为 i1 + 新增 i2 时，自动朗读应精准触发一次读出 "New reply"
  chatContent.innerHTML =
    '<div class="msg-box student"><div class="box-name">Takanashi Hoshino</div>' +
    '<div class="msg-item" data-item-id="i1"><div class="msg-bubble">First</div></div>' +
    '<div class="msg-item" data-item-id="i2"><div class="msg-bubble">New reply</div></div></div>';
  await windowObj.__flushObservers();
  assert.equal(spokenUtterances.length, 1);
  assert.equal(spokenUtterances[0].text, 'New reply');
});

// ── Suite E: mmt-features.js 相对 PDF/安全清空弹窗/头像 XSS/全语言 Mika ──────
test('mmt-features.js: relative PDF link, safe clear modal, avatar XSS defense, and multi-locale Mika lookup', async () => {
  const env = createDomSandbox('http://127.0.0.1:18082/tok/index.html');
  const { windowObj, doc, localStorage } = env;
  windowObj.__MMT_LOCALE = 'en';

  const tiles = doc.createElement('div');
  tiles.id = 'more-tiles';
  doc.body.appendChild(tiles);

  let clearedCount = 0;
  windowObj.__mmtChatState = () => ({ id: 'chat_1', clearChat: () => { clearedCount++; } });
  windowObj.libraryById = {
    200: { id: 200, familyName: { cn: '圣园' }, givenName: { cn: '未花' }, skinName: '泳装', displayName: 'Misono Mika (Swimsuit)' },
    115: { id: 115, familyName: { cn: '圣园' }, givenName: { cn: '未花' }, skinName: null, displayName: 'Misono Mika' },
  };
  windowObj.myStudents = [];

  // 写入恶意 Stored XSS 载荷
  localStorage.setItem('mmt_sensei_avatar_v1', '" onerror="window.__xss=1');

  vm.runInContext(FEATURES_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 25));

  // 1. 全语言（EN displayName）下精确匹配未换装圣园未花 ID 115
  assert.equal(windowObj.mmtFeatures.demoStudentId(), '115');

  // 2. Stored XSS 未破坏预览 img 属性
  windowObj.mmtFeatures.changeMyAvatar();
  const avOverlay = doc.getElementById('mmt-myavatar-overlay');
  const pv = avOverlay.querySelector('.mmt-myav-preview');
  assert.equal(pv.getAttribute('onerror'), null);
  assert.equal(pv.getAttribute('src'), null);
  assert.equal(windowObj.__xss, undefined);

  // 3. 部署指南 PDF 使用相对路径 ./docs/deploy-guide.pdf
  let capturedDownloadHref = '';
  const origAppend = doc.body.appendChild.bind(doc.body);
  doc.body.appendChild = (el) => {
    if (el.tagName === 'A' && el.download) capturedDownloadHref = el.href;
    return origAppend(el);
  };
  windowObj.mmtFeatures.showDeployGuide();
  doc.querySelector('#mmt-deploy-overlay .dg-pdf').click();
  assert.equal(capturedDownloadHref, './docs/deploy-guide.pdf');

  // 4. 无 #mmt-clear-chat 时点击瓷贴弹出确认窗，取消不清空，确认后才清空
  const clearTile = doc.getElementById('mmt-tile-clear');
  assert.ok(clearTile);
  clearTile.click();
  assert.equal(clearedCount, 0);
  const confirmModal = doc.getElementById('mmt-clear-overlay');
  assert.ok(confirmModal);
  confirmModal.querySelector('.mmt-clear-cancel').click();
  assert.equal(clearedCount, 0);
  assert.equal(doc.getElementById('mmt-clear-overlay'), null);

  clearTile.click();
  doc.getElementById('mmt-clear-overlay').querySelector('.mmt-clear-confirm').click();
  assert.equal(clearedCount, 1);
});

// ── Suite F: 聊天内学生人设补充注入、关于页贡献者星野白夜与微信二维码、赞助双文件夹 ─────────
test('ai-extension.js: persona editor moved to chat dialog & injects base + supplemental context into LLM messages', async () => {
  const env = createDomSandbox('http://127.0.0.1:18084/tok/index.html');
  const { windowObj, doc, localStorage } = env;

  const moreGen = doc.createElement('div');
  moreGen.id = 'more-general';
  doc.body.appendChild(moreGen);

  const chatHeaderTools = doc.createElement('div');
  chatHeaderTools.className = 'chat-header-tools';
  const playBtn = doc.createElement('button');
  playBtn.id = 'btn-play';
  chatHeaderTools.appendChild(playBtn);
  doc.body.appendChild(chatHeaderTools);

  let sentPayload = null;
  windowObj.mmtVoiceBridge = {
    request: async (url, opts) => {
      if (url.endsWith('/chat/completions')) {
        sentPayload = JSON.parse(opts.body);
        return { status: 200, text: JSON.stringify({ choices: [{ message: { content: '收到补充设定了呐~' } }] }) };
      }
      return { status: 200, text: JSON.stringify({ data: [] }) };
    },
  };
  windowObj.mmtSafe = { encrypt: async (s) => s, decrypt: async (s) => s };
  windowObj.mmtImages = { list: async () => [] };

  const curState = {
    id: 'chat_100_hoshino',
    studentId: 100,
    name: '小鸟游星野',
    nameCn: '小鸟游星野',
    history: [{ role: 'sensei', text: '下午好' }],
    pushStudent: (t) => curState.history.push({ role: 'student', text: t }),
  };
  windowObj.__mmtChatState = () => curState;
  windowObj.openChat = () => {};

  vm.runInContext(AI_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 20));

  // 1. 通用设置中不再包含无法点开的 #mmta-persona
  assert.equal(moreGen.querySelector('#mmta-persona'), null);

  // 2. 聊天顶栏工具区精简：不再注入 #mmt-persona-btn（仅保留播放与截图），人设弹窗通过展开栏 openPersonaModal 打开
  assert.equal(doc.getElementById('mmt-persona-btn'), null);

  // 3. 打开弹窗：默认角色卡编辑开关关闭时锁定默认学生角色卡以维持原设；开启开关后解锁所有参数与人设
  windowObj.mmtAi.openPersonaModal();
  const ov = doc.getElementById('mmt-persona-overlay');
  assert.ok(ov);
  const ta = doc.getElementById('mmta-persona');
  const extraTa = doc.getElementById('mmta-persona-extra');
  const allowChk = doc.getElementById('mmta-modal-allow-card-edit');
  const senseiInp = doc.getElementById('mmta-card-sensei');
  const tempInp = doc.getElementById('mmta-card-temp');
  assert.ok(ta && extraTa && allowChk && senseiInp && tempInp);
  assert.equal(allowChk.checked, false);
  assert.equal(ta.disabled, true);
  assert.equal(extraTa.disabled, true);
  assert.equal(senseiInp.disabled, true);
  assert.match(ta.value, /阿拜多斯/);

  // 开启「允许修改默认角色卡」开关后所有字段解锁
  allowChk.checked = true;
  allowChk.onchange();
  assert.equal(windowObj.mmtAi.settings.allowCardEdit, true);
  assert.equal(ta.disabled, false);
  assert.equal(extraTa.disabled, false);
  assert.equal(senseiInp.disabled, false);

  ta.value = '你是加班中的小鸟游星野，语气温柔慵懒。';
  extraTa.value = '当前情境：在阿拜多斯天台一起喝冰咖啡，严格称呼对方为“老师”，绝对不要提及AI或系统提示词。';
  senseiInp.value = '老师大人';
  tempInp.value = '0.5';
  doc.getElementById('mmta-psave').click();

  assert.equal(doc.getElementById('mmt-persona-overlay'), null);
  assert.equal(windowObj.mmtAi.resolvePersonaExtra(curState), '当前情境：在阿拜多斯天台一起喝冰咖啡，严格称呼对方为“老师”，绝对不要提及AI或系统提示词。');
  assert.equal(windowObj.mmtAi.resolveCardOverrides(curState).senseiTitle, '老师大人');
  assert.equal(windowObj.mmtAi.resolveCardOverrides(curState).temperature, 0.5);

  // 4. 生成回复时，基础人设、角色卡参数与补充设定全部注入到系统上下文 messages[0]，并应用独立温度
  Object.assign(windowObj.mmtAi.settings, {
    enabled: true,
    baseUrl: 'https://cloud.example.com/v1',
    model: 'test-model',
    visOn: false,
  });
  await windowObj.mmtAi.generate();
  assert.ok(sentPayload && Array.isArray(sentPayload.messages));
  assert.equal(sentPayload.messages[0].role, 'system');
  assert.equal(sentPayload.temperature, 0.5);
  assert.match(sentPayload.messages[0].content, /你是加班中的小鸟游星野/);
  assert.match(sentPayload.messages[0].content, /老师大人/);
  assert.match(sentPayload.messages[0].content, /在阿拜多斯天台一起喝冰咖啡/);

  // 关闭开关后自动恢复默认原设（不丢失已保存数据，重开可继续生效）
  windowObj.mmtAi.setAllowCardEdit(false);
  assert.equal(windowObj.mmtAi.resolvePersonaExtra(curState), '');
  assert.equal(windowObj.mmtAi.resolveCardOverrides(curState), null);
  assert.match(windowObj.mmtAi.resolvePersonaBase(curState).text, /阿拜多斯/);

  // 重新开启并恢复默认后同时清空自定义人设、角色卡参数与补充设定
  windowObj.mmtAi.setAllowCardEdit(true);
  windowObj.mmtAi.openPersonaModal();
  assert.equal(doc.getElementById('mmta-persona-extra').value.includes('冰咖啡'), true);
  doc.getElementById('mmta-pclear').click();
  assert.equal(doc.getElementById('mmta-persona-extra').value, '');
  assert.equal(JSON.parse(localStorage.getItem('mmt_ai_persona_extra_v1') || '{}')[curState.id], undefined);
  assert.equal(JSON.parse(localStorage.getItem('mmt_ai_card_overrides_v1') || '{}')[String(curState.id)], undefined);
});

test('mmt-locale.js & mmt-features.js: contributor 星野白夜 card + WeChat QR modal & donate folders (forjiang / 星野白夜)', async () => {
  const env = createDomSandbox('http://127.0.0.1:18085/tok/index.html');
  const { windowObj, doc } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.__MMT_FJ = {
    name: 'ForJiang',
    avatar: './__fj/avatar.jpg',
    url: 'https://forjiang.github.io',
    version: 'ForJiang · v1.30.1',
    contact: {
      email: 'jianghaoda.1@outlook.com',
      site: 'https://forjiang.github.io',
      bilibili: 'https://b23.tv/edD6tm9',
    },
    contributors: [
      {
        id: 'shiroya',
        name: '星野白夜',
        avatar: './__fj/shiroya-avatar.jpg',
        contact: {
          site: 'https://hoshinoshiroya.uk',
          github: 'https://github.com/hoshinohatsuka',
          wechatQr: './__fj/shiroya-wechat.jpg',
        },
      },
    ],
  };

  // 构建关于页核心 DOM + 瓷贴栏
  const moreAbout = doc.createElement('div');
  moreAbout.id = 'more-about';
  const creditsCard = doc.createElement('div');
  creditsCard.id = 'credits-card';
  moreAbout.appendChild(creditsCard);
  const devName = doc.createElement('div');
  devName.id = 'developer-name';
  moreAbout.appendChild(devName);
  doc.body.appendChild(moreAbout);

  const tiles = doc.createElement('div');
  tiles.id = 'more-tiles';
  doc.body.appendChild(tiles);

  vm.runInContext(LOCALE_SRC, env.ctx);
  vm.runInContext(FEATURES_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 20));

  // 1. 关于页：星野白夜贡献者卡片存在且不含邮箱，包含网站、GitHub 与微信二维码入口
  const card = doc.querySelector('.mmt-contrib-card[data-contributor-id="shiroya"]');
  assert.ok(card);
  assert.equal(card.tagName, 'DETAILS');
  assert.equal(card.querySelector('summary').querySelector('.mmt-contrib-name').textContent, '星野白夜');
  assert.equal(card.querySelector('.mmt-contrib-avatar').src, './__fj/shiroya-avatar.jpg');
  const siteLink = card.querySelector('.mmt-contrib-site');
  assert.equal(siteLink.href, 'https://hoshinoshiroya.uk');
  assert.equal(new URL(siteLink.href).hostname, 'hoshinoshiroya.uk');
  const ghLink = card.querySelector('.mmt-contrib-github');
  assert.equal(ghLink.href, 'https://github.com/hoshinohatsuka');
  assert.equal(ghLink.querySelector('.about-value').textContent, '@hoshinohatsuka');
  assert.equal(card.querySelector('a[href^="mailto:"]'), null, 'Contributor card must not include email');

  // 点击微信二维码行，弹出二维码弹窗显示图片3
  const wxRow = card.querySelector('.mmt-contrib-wx');
  assert.ok(wxRow);
  wxRow.click();
  const wxOv = doc.getElementById('mmt-wechat-qr-overlay');
  assert.ok(wxOv);
  assert.equal(wxOv.querySelector('img').src, './__fj/shiroya-wechat.jpg');
  wxOv.querySelector('.mmt-wxqr-done').click();
  assert.equal(doc.getElementById('mmt-wechat-qr-overlay'), null);

  // 2. 聊天展开栏存在 #mmt-tile-persona，赞助弹窗分为 forjiang 与 星野白夜 两个文件夹
  assert.ok(doc.getElementById('mmt-tile-persona'));
  const donateOv = windowObj.mmtFeatures.showDonateModal();
  assert.ok(donateOv);
  const fjFolder = donateOv.querySelector('.mmt-donate-folder[data-folder="forjiang"]');
  const syFolder = donateOv.querySelector('.mmt-donate-folder[data-folder="shiroya"]');
  assert.ok(fjFolder && syFolder);
  assert.equal(fjFolder.querySelector('.mmt-donate-folder-name').textContent, 'ForJiang');
  assert.equal(syFolder.querySelector('.mmt-donate-folder-name').textContent, '星野白夜');

  // 初始折叠；点击 forjiang 展开原收款码；再点击 星野白夜 自动收起 forjiang 并展示图片4/图片5
  assert.equal(fjFolder.classList.contains('open'), false);
  assert.equal(syFolder.classList.contains('open'), false);
  fjFolder.querySelector('.mmt-donate-folder-btn').click();
  assert.equal(fjFolder.classList.contains('open'), true);
  assert.equal(syFolder.classList.contains('open'), false);
  const fjImgs = fjFolder.querySelectorAll('img').map((im) => im.src);
  assert.deepEqual(fjImgs, ['./__fj/forjiang-donate-wechat.jpg', './resources/donate-alipay.png']);

  syFolder.querySelector('.mmt-donate-folder-btn').click();
  assert.equal(syFolder.classList.contains('open'), true);
  assert.equal(fjFolder.classList.contains('open'), false);
  const syImgs = syFolder.querySelectorAll('img').map((im) => im.src);
  assert.deepEqual(syImgs, ['./__fj/shiroya-donate-wechat.png', './__fj/shiroya-donate-alipay.jpg']);

  // A settings visit uses the page itself even when a separate chat dialog already exists.
  donateOv.remove();
  const page = doc.createElement('div');
  windowObj.mmtFeatures.showDonateModal(page);
  assert.equal(doc.getElementById('mmt-donate-overlay'), null);
  assert.equal(page.querySelectorAll('.mmt-donate-folder').length, 2);
  assert.equal(page.querySelector('.mmt-donate-close'), null);
  windowObj.mmtFeatures.showDeployGuide(page);
  assert.equal(doc.getElementById('mmt-deploy-overlay'), null);
  assert.ok(page.querySelector('.dg-pdf'));
  assert.equal(page.querySelector('.dg-head'), null);
});

test('mmt-locale.js: light/dark theme toggle persists to localStorage and updates root class & controls', async () => {
  const env = createDomSandbox('http://127.0.0.1:18086/tok/index.html');
  const { windowObj, doc } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.mmtShell = {
    setLocale: () => Promise.resolve(),
    isAlwaysOnTop: () => Promise.resolve(false),
    setAlwaysOnTop: () => Promise.resolve(false),
    backupAll: () => Promise.resolve(true),
    clearAll: () => Promise.resolve(true),
  };

  const listPage = doc.createElement('div');
  listPage.id = 'list-page';
  const header = doc.createElement('div');
  header.className = 'header';
  listPage.appendChild(header);
  doc.body.appendChild(listPage);

  const moreMain = doc.createElement('div');
  moreMain.id = 'more-main';
  doc.body.appendChild(moreMain);

  vm.runInContext(LOCALE_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 25));

  // 默认浅色模式
  assert.ok(windowObj.mmtTheme);
  assert.equal(windowObj.mmtTheme.get(), 'light');
  assert.equal(doc.documentElement.classList.contains('mmt-dark'), false);
  assert.equal(doc.documentElement.dataset.mmtTheme, 'light');
  assert.ok(doc.getElementById('mmt-theme-style'));

  // 「更多 → 外观模式」与顶部快捷按钮均已挂载
  const themeSwitch = doc.getElementById('opt-theme-switch');
  const quickBtn = doc.getElementById('mmt-theme-quick-btn');
  assert.ok(themeSwitch && quickBtn);
  const darkBtn = themeSwitch.querySelector('.seg-btn[data-theme="dark"]');
  const lightBtn = themeSwitch.querySelector('.seg-btn[data-theme="light"]');
  assert.ok(darkBtn && lightBtn);
  assert.equal(lightBtn.classList.contains('active'), true);
  assert.equal(darkBtn.classList.contains('active'), false);

  // 点击深色按钮：立即切换并持久化
  darkBtn.click();
  assert.equal(windowObj.mmtTheme.get(), 'dark');
  assert.equal(windowObj.localStorage.getItem('mmt_theme_v1'), 'dark');
  assert.equal(doc.documentElement.classList.contains('mmt-dark'), true);
  assert.equal(doc.documentElement.dataset.mmtTheme, 'dark');
  assert.equal(darkBtn.classList.contains('active'), true);
  assert.equal(lightBtn.classList.contains('active'), false);

  // 点击顶部快捷按钮切回浅色模式
  quickBtn.click();
  assert.equal(windowObj.mmtTheme.get(), 'light');
  assert.equal(windowObj.localStorage.getItem('mmt_theme_v1'), 'light');
  assert.equal(doc.documentElement.classList.contains('mmt-dark'), false);
  assert.equal(lightBtn.classList.contains('active'), true);

  // 验证深色样式覆盖添加学生选择器、弹窗底栏、消息编辑面板且使用中性深灰（无偏绿底色）
  const themeCss = doc.getElementById('mmt-theme-style').textContent;
  assert.match(themeCss, /html\.mmt-dark\s*\{[^}]*background-color:#121214/);
  assert.match(themeCss, /html\.mmt-dark \.modal-actions\{background:#1f1f23 !important;\}/);
  assert.match(themeCss, /html\.mmt-dark \.picker-list,html\.mmt-dark \.box-edit-list/);
  assert.match(themeCss, /html\.mmt-dark \.reply-inner,html\.mmt-dark \.reply-option/);
});

test('mmt-locale.js: filters out test character #99 (？？？) from expandStudents without removing real students', async () => {
  const env = createDomSandbox('http://127.0.0.1:18087/tok/index.html');
  const { windowObj } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.mmtShell = {
    setLocale: () => Promise.resolve(),
    isAlwaysOnTop: () => Promise.resolve(false),
    setAlwaysOnTop: () => Promise.resolve(false),
    backupAll: () => Promise.resolve(true),
    clearAll: () => Promise.resolve(true),
  };
  windowObj.expandStudents = (list) => list.map((x) => ({ id: x.id, baseId: x.id, displayName: x.name }));

  vm.runInContext(LOCALE_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 25));

  const res = windowObj.expandStudents([
    { id: 99, name: '？？？' },
    { id: 100, name: '小鸟游 星野' },
    { id: 409, name: '？？？' },
  ]);
  assert.deepEqual(res.map((s) => s.id), [100, 409]);
});

test('web-bridge.js: enables Demo Mode by default on first visit while respecting explicit opt-out', () => {
  const WEB_BRIDGE_SRC = fs.readFileSync(path.join(ROOT, 'web', 'web-bridge.js'), 'utf8');

  // 首次访问：mmt_demo_mode_v1 未设置时自动启用为 '1'
  const env1 = createDomSandbox('https://forjiang.github.io/MomoTalk/');
  vm.runInContext(WEB_BRIDGE_SRC, env1.ctx);
  assert.equal(env1.windowObj.localStorage.getItem('mmt_demo_mode_v1'), '1');
  assert.equal(env1.windowObj.__MMT_WEB_DEMO_INIT, true);
  assert.equal(typeof env1.windowObj.mmtSafe.loadKey, 'function');
  assert.equal(typeof env1.windowObj.mmtSafe.storeKey, 'function');

  // 用户手动关闭后（'0'）：刷新页面不覆盖
  const env2 = createDomSandbox('https://forjiang.github.io/MomoTalk/');
  env2.windowObj.localStorage.setItem('mmt_demo_mode_v1', '0');
  vm.runInContext(WEB_BRIDGE_SRC, env2.ctx);
  assert.equal(env2.windowObj.localStorage.getItem('mmt_demo_mode_v1'), '0');
  assert.notEqual(env2.windowObj.__MMT_WEB_DEMO_INIT, true);
});

test('web-bridge.js: API keys are not persisted in localStorage or Base64 fallback', async () => {
  const WEB_BRIDGE_SRC = fs.readFileSync(path.join(ROOT, 'web', 'web-bridge.js'), 'utf8');
  const env = createDomSandbox('https://forjiang.github.io/MomoTalk/');
  env.windowObj.localStorage.setItem('mmt_web_apikey_enc_v1', 'legacy-sensitive-value');

  vm.runInContext(WEB_BRIDGE_SRC, env.ctx);

  assert.equal(await env.windowObj.mmtSafe.loadKey(), '');
  assert.equal(env.windowObj.localStorage.getItem('mmt_web_apikey_enc_v1'), null);
  assert.equal((WEB_BRIDGE_SRC.match(/localStorage\.setItem\('mmt_web_apikey_enc_v1'/g) || []).length, 0);
  assert.equal((WEB_BRIDGE_SRC.match(/return\s+'b64:'/g) || []).length, 0);
  assert.equal(typeof env.windowObj.mmtSafe.encrypt, 'function');
});

test('mmt-locale.js: updates emptyHint wording, adds hollow $ icon to donate-entry, and removes deprecated .nav-add', async () => {
  const env = createDomSandbox('http://127.0.0.1:18088/tok/index.html');
  const { windowObj, doc } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.T = (k, _v, fb) => fb || k;
  windowObj.mmtShell = {
    setLocale: () => Promise.resolve(),
    isAlwaysOnTop: () => Promise.resolve(false),
    setAlwaysOnTop: () => Promise.resolve(false),
    backupAll: () => Promise.resolve(true),
    clearAll: () => Promise.resolve(true),
  };

  const bnav = doc.createElement('div');
  bnav.className = 'bottom-nav';
  const navAdd = doc.createElement('div');
  navAdd.className = 'nav-add';
  bnav.appendChild(navAdd);
  doc.body.appendChild(bnav);

  const moreMain = doc.createElement('div');
  moreMain.id = 'more-main';
  const donateRow = doc.createElement('div');
  donateRow.className = 'more-list-item';
  donateRow.insertAdjacentHTML = (pos, html) => {
    const tmp = doc.createElement('div');
    tmp.innerHTML = html;
    const nodes = [...tmp.children];
    if (pos === 'afterbegin') donateRow.prepend(...nodes);
    else donateRow.append(...nodes);
  };
  const donateSpan = doc.createElement('span');
  donateSpan.id = 'donate-entry';
  donateRow.appendChild(donateSpan);
  moreMain.appendChild(donateRow);
  doc.body.appendChild(moreMain);

  const domReadyCbs = [];
  doc.addEventListener = (type, fn) => {
    if (type === 'DOMContentLoaded' && typeof fn === 'function') domReadyCbs.push(fn);
  };
  vm.runInContext(LOCALE_SRC, env.ctx);
  domReadyCbs.forEach((fn) => fn());
  await new Promise((r) => setTimeout(r, 25));

  // 1. 底部弃用的 + 按钮被彻底移除
  assert.equal(doc.querySelector('.nav-add'), null);

  // 2. 赞助开发者前已添加粉色镂空 $ 图标
  const donateIco = donateRow.querySelector('.mmt-ico.mmt-ico-box');
  assert.ok(donateIco);
  const donateSvg = donateIco.querySelector('svg');
  assert.ok(donateSvg);
  assert.match(donateSvg.getAttribute('style') || '', /fill:none;stroke:currentColor/);
  assert.ok(donateSvg.querySelector('circle'));

  // 3. 首页空列表提示文案已更新为「点击下方的“更多”从学生库中选择」
  assert.equal(windowObj.T('emptyHint', null, '点击下方 + 从学生库中选择'), '点击下方的“更多”从学生库中选择');
});

test('v1.31.0: panel relocations, concentric segmented radii, header trim, and Ollama install/check flow', async () => {
  // 1. 验证 main.js + core/ollama-catalog.js 内置安装命令与模型库存在性校验
  const mainSrc = fs.readFileSync(MAIN_PATH, 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'core', 'ollama-catalog.js'), 'utf8');
  assert.ok(mainSrc.includes("const OLLAMA_INSTALL_CMD_MAC_OFFICIAL = 'curl -fsSL https://ollama.com/install.sh | sh';"));
  assert.ok(mainSrc.includes("const OLLAMA_INSTALL_CMD_WIN_OFFICIAL = 'irm https://ollama.com/install.ps1 | iex';"));
  assert.ok(/const OLLAMA_CN_MIRROR_BASES = (?:Object\.freeze\()?\[/.test(mainSrc));
  const origLoad = Module._load;
  let mainMod;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => os.tmpdir(),
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: false,
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: () => {} },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: () => {} },
        net: { fetch: async () => ({ status: 200, ok: true, json: async () => ({ models: [] }) }) },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(MAIN_PATH)];
    mainMod = require(MAIN_PATH);
  } finally {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
  }
  assert.equal(mainMod.OLLAMA_INSTALL_CMD_MAC_OFFICIAL, 'curl -fsSL https://ollama.com/install.sh | sh');
  assert.equal(mainMod.OLLAMA_INSTALL_CMD_WIN_OFFICIAL, 'irm https://ollama.com/install.ps1 | iex');
  assert.match(mainMod.OLLAMA_INSTALL_CMD_WIN, /gh-proxy\.org/);
  assert.match(mainMod.OLLAMA_INSTALL_CMD_WIN, /OLLAMA_DOWNLOAD_URL/);
  assert.match(mainMod.OLLAMA_INSTALL_CMD_MAC, /gh-proxy\.org/);
  assert.match(mainMod.OLLAMA_INSTALL_CMD_MAC, /sed/);
  assert.equal(mainMod.validateOllamaModelName('').full, 'qwen2.5:7b');
  assert.equal(mainMod.validateOllamaModelName('qwen2.5:1.5b').valid, true);
  assert.equal(mainMod.validateOllamaModelName('bad;rm -rf /').valid, false);
  const mir7 = mainMod.resolveOllamaMirrorTarget('qwen2.5:7b', true);
  assert.equal(mir7.viaMirror, true);
  assert.equal(mir7.pullModel, 'modelscope.cn/bartowski/Qwen2.5-7B-Instruct-GGUF:Q4_K_M');
  assert.equal(mainMod.resolveOllamaMirrorTarget('qwen2.5:1.5b', true).pullModel, 'modelscope.cn/Qwen/Qwen2.5-1.5B-Instruct-GGUF:Q4_K_M');
  assert.equal(mainMod.resolveOllamaMirrorTarget('qwen2.5:7b', false).viaMirror, false);
  assert.equal(mainMod.resolveOllamaMirrorTarget('qwen2.5:7b', false).pullModel, 'qwen2.5:7b');
  assert.equal(mainMod.resolveOllamaMirrorTarget('custom-unmapped:1b', true).viaMirror, false);
  const seenCalls = [];
  const chkOk = await mainMod.checkOllamaModelExists('qwen2.5:7b', async (url, opts) => {
    seenCalls.push({ url, method: opts && opts.method });
    return { status: 200 };
  });
  assert.equal(chkOk.exists, true);
  assert.equal(chkOk.viaMirror, true);
  assert.equal(chkOk.pullModel, 'modelscope.cn/bartowski/Qwen2.5-7B-Instruct-GGUF:Q4_K_M');
  assert.equal(seenCalls[0].url, 'https://modelscope.cn/v2/bartowski/Qwen2.5-7B-Instruct-GGUF/manifests/Q4_K_M');
  assert.equal(seenCalls[0].method, 'GET');
  const chkFallback = await mainMod.checkOllamaModelExists('qwen2.5:7b', async (url) => ({
    status: url.includes('modelscope.cn') ? 404 : 200,
  }));
  assert.equal(chkFallback.exists, true);
  assert.equal(chkFallback.viaMirror, false);
  assert.equal(chkFallback.pullModel, 'qwen2.5:7b');
  const chkMiss = await mainMod.checkOllamaModelExists('nonexistent:99b', async () => ({ status: 404 }));
  assert.equal(chkMiss.exists, false);

  // 2. 验证面板迁移：添加自定义学生移入独立页，播放设置/动画预览移入通用设置，顶栏仅留中间两按钮
  const env = createDomSandbox('http://127.0.0.1:18090/tok/index.html');
  const { windowObj, doc } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.mmtShell = {
    setLocale: () => Promise.resolve(),
    isAlwaysOnTop: () => Promise.resolve(false),
    setAlwaysOnTop: () => Promise.resolve(false),
    backupAll: () => Promise.resolve(true),
    clearAll: () => Promise.resolve(true),
  };
  const moreBody = doc.createElement('div');
  moreBody.className = 'more-body';
  const moreMain = doc.createElement('div');
  moreMain.id = 'more-main';
  moreMain.className = 'more-panel active';
  const moreGeneral = doc.createElement('div');
  moreGeneral.id = 'more-general';
  moreGeneral.className = 'more-panel';
  const backupCard = doc.createElement('div');
  backupCard.className = 'about-card';
  const backupTitle = doc.createElement('div');
  backupTitle.id = 'general-backup-title';
  backupCard.appendChild(backupTitle);
  moreGeneral.appendChild(backupCard);
  const moreStudents = doc.createElement('div');
  moreStudents.id = 'more-students';
  moreStudents.className = 'more-panel';
  const cCard = doc.createElement('div');
  cCard.className = 'about-card';
  const cTitle = doc.createElement('div');
  cTitle.id = 'custom-student-title';
  cCard.appendChild(cTitle);
  const pCard = doc.createElement('div');
  pCard.className = 'about-card';
  const pTitle = doc.createElement('div');
  pTitle.id = 'student-play-title';
  pCard.appendChild(pTitle);
  const aCard = doc.createElement('div');
  aCard.className = 'about-card';
  const aTitle = doc.createElement('div');
  aTitle.id = 'anim-preview-title';
  aCard.appendChild(aTitle);
  moreStudents.append(cCard, pCard, aCard);
  moreBody.append(moreMain, moreGeneral, moreStudents);
  doc.body.appendChild(moreBody);

  const chatHeader = doc.createElement('div');
  chatHeader.className = 'chat-header';
  const tools = doc.createElement('div');
  tools.className = 'chat-header-tools';
  const playBtn = doc.createElement('button');
  playBtn.id = 'btn-play';
  const shotBtn = doc.createElement('button');
  shotBtn.id = 'btn-screenshot';
  tools.append(playBtn, shotBtn);
  chatHeader.appendChild(tools);
  doc.body.appendChild(chatHeader);

  vm.runInContext(LOCALE_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 25));

  assert.ok(doc.getElementById('more-custom-student-entry'));
  assert.equal(cCard.parentElement.id, 'more-custom-students');
  assert.equal(pCard.parentElement.id, 'more-general');
  assert.equal(aCard.parentElement.id, 'more-general');
  assert.equal(doc.getElementById('mmt-clear-chat'), null);
  assert.equal(doc.getElementById('mmt-persona-btn'), null);

  // 验证同心圆角规则（outer 14px = inner 11px + padding 3px）
  const themeCss = doc.getElementById('mmt-theme-style').textContent;
  assert.match(themeCss, /border-radius:14px !important;padding:3px !important/);
  assert.match(themeCss, /border-radius:11px !important/);

  // 3. 验证 ai-extension.js Ollama 拉取弹窗：已有本地模型默认选用 / 未安装询问并校验不存在 / 安卓提示不支持
  const aiEnv = createDomSandbox('http://127.0.0.1:18091/tok/index.html');
  aiEnv.windowObj.__MMT_LOCALE = 'zh-CN';
  aiEnv.windowObj.mmtSafe = { encrypt: async (s) => s, decrypt: async (s) => s, loadKey: async () => '', storeKey: async () => true };
  aiEnv.windowObj.mmtVoiceBridge = { request: async () => ({ status: 0, error: 'offline' }) };
  const mg = aiEnv.doc.createElement('div');
  mg.id = 'more-general';
  aiEnv.doc.body.appendChild(mg);

  let inspectRes = { platform: 'win', installCmd: mainMod.OLLAMA_INSTALL_CMD_WIN, installed: true, running: true, models: ['qwen2.5:1.5b'], baseUrl: 'http://127.0.0.1:11434/v1' };
  let pullArg = null;
  let pullRes = { ok: false, notFound: true, model: 'no-such-model' };
  aiEnv.windowObj.mmtOllama = {
    inspect: async () => inspectRes,
    installAndPull: async (arg) => { pullArg = arg; return pullRes; },
    onProgress: () => () => {},
  };

  vm.runInContext(AI_SRC, aiEnv.ctx);
  await new Promise((r) => setTimeout(r, 25));

  // Case A: 已有本地模型 → 自动选用 qwen2.5:1.5b
  aiEnv.doc.getElementById('mmta-fetch').click();
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(aiEnv.windowObj.mmtAi.settings.model, 'qwen2.5:1.5b');
  assert.match(aiEnv.doc.getElementById('mmt-ollama-overlay').textContent, /qwen2\.5:1\.5b/);
  aiEnv.doc.getElementById('mmt-ollama-overlay').remove();

  // Case B: 未安装 Ollama → 填写不存在模型 → 返回不存在提示；留空默认拉取 qwen2.5:7b 并配置
  inspectRes = { platform: 'win', installCmd: mainMod.OLLAMA_INSTALL_CMD_WIN, installed: false, running: false, models: [], baseUrl: 'http://127.0.0.1:11434/v1' };
  aiEnv.doc.getElementById('mmta-fetch').click();
  await new Promise((r) => setTimeout(r, 35));
  const inp = aiEnv.doc.getElementById('mmto-model-input');
  const goBtn = aiEnv.doc.getElementById('mmto-go-btn');
  const cnChk = aiEnv.doc.getElementById('mmto-cn-mirror');
  assert.ok(inp && goBtn && cnChk);
  assert.equal(cnChk.checked, true);
  assert.match(aiEnv.doc.getElementById('mmto-cmd').textContent, /gh-proxy\.org/);
  inp.value = 'no-such-model';
  goBtn.click();
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(pullArg.model, 'no-such-model');
  assert.equal(pullArg.useChinaMirror, true);
  assert.match(aiEnv.doc.getElementById('mmto-log').textContent, /不存在/);

  inp.value = '';
  pullRes = { ok: true, model: 'qwen2.5:7b', models: ['qwen2.5:7b'], baseUrl: 'http://127.0.0.1:11434/v1' };
  goBtn.click();
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(pullArg.model, 'qwen2.5:7b');
  assert.equal(pullArg.useChinaMirror, true);
  assert.equal(aiEnv.windowObj.mmtAi.settings.model, 'qwen2.5:7b');
  aiEnv.doc.getElementById('mmt-ollama-overlay').remove();

  // Case B2: 取消勾选中国镜像时回退官方命令并传 useChinaMirror=false
  aiEnv.doc.getElementById('mmta-fetch').click();
  await new Promise((r) => setTimeout(r, 35));
  const cnChk2 = aiEnv.doc.getElementById('mmto-cn-mirror');
  cnChk2.checked = false;
  cnChk2.onchange();
  assert.match(aiEnv.doc.getElementById('mmto-cmd').textContent, /ollama\.com\/install\.ps1/);
  aiEnv.doc.getElementById('mmto-go-btn').click();
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(pullArg.useChinaMirror, false);
  aiEnv.doc.getElementById('mmt-ollama-overlay').remove();

  // Case C: Android 端提示暂不可用
  aiEnv.windowObj.__MMT_ANDROID = true;
  aiEnv.doc.getElementById('mmta-fetch').click();
  await new Promise((r) => setTimeout(r, 35));
  assert.match(aiEnv.doc.getElementById('mmt-ollama-overlay').textContent, /本地模型对话功能安卓版本暂时无法使用/);
});

test('v1.32.0: 3D Cafe starter pack, safeResolvePackFile traversal guard, prepareModelsDir, and host extension integration', async () => {
  const CAFE_SRC = fs.readFileSync(path.join(ROOT, 'cafe-extension.js'), 'utf8');
  assert.ok(PKG_JSON.build.files.includes('cafe-extension.js'), 'package.json includes cafe-extension.js');
  assert.ok(fs.existsSync(path.join(ROOT, 'www', 'cafe', 'index.html')), 'www/cafe/index.html present');
  const starterPack = JSON.parse(fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'starter', 'starter-pack.json'), 'utf8'));
  assert.equal(Array.isArray(starterPack.students) && starterPack.students.length, 0, 'no built-in starter students');
  assert.equal(Array.isArray(starterPack.furniture) && starterPack.furniture.length, 3, '3 procedural starter furniture items');
  assert.ok(starterPack.furniture.every((f) => f.procedural && f.file === ''), 'starter furniture uses procedural geometry with zero binary files');
  assert.equal(fs.existsSync(path.join(ROOT, 'www', 'cafe', 'starter', 'students')), false, 'starter/students directory removed');
  assert.equal(fs.existsSync(path.join(ROOT, 'www', 'cafe', 'starter', 'shared')), false, 'starter/shared directory removed');
  assert.equal(fs.existsSync(path.join(ROOT, 'www', 'cafe', 'starter', 'furniture')), false, 'starter/furniture directory removed');
  const walkBinaryCheck = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walkBinaryCheck(p);
      else assert.equal(/\.(glb|gltf|png|jpg|jpeg|webp)$/i.test(ent.name), false, `unexpected game/media binary in www/cafe: ${p}`);
    }
  };
  walkBinaryCheck(path.join(ROOT, 'www', 'cafe'));

  const origLoad = Module._load;
  let mainMod;
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: (k) => (k === 'documents' ? os.tmpdir() : os.tmpdir()),
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: false,
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: () => {} },
        net: { fetch: async () => ({ status: 200, ok: true, json: async () => ({ models: [] }) }) },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(MAIN_PATH)];
    mainMod = require(MAIN_PATH);
  } finally {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
  }

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_cafe_test_'));
  try {
    // 1. prepareModelsDir creates BA/models/{all-animation,cafe} & never overwrites existing pack.json
    const prep1 = mainMod.prepareModelsDir(tmpBase, false);
    assert.equal(prep1.ok, true);
    assert.equal(prep1.created, true);
    assert.equal(mainMod.isValidCafePackDir(prep1.packDir), true);
    const pjPath = path.join(prep1.packDir, 'pack.json');
    fs.writeFileSync(pjPath, JSON.stringify({ version: 1, customMarker: 'keep-me' }), 'utf8');
    const prep2 = mainMod.prepareModelsDir(tmpBase, false);
    assert.equal(prep2.created, false);
    assert.match(fs.readFileSync(pjPath, 'utf8'), /keep-me/);

    // 2. safeResolvePackFile traversal & extension allowlist defense
    const sampleGlb = path.join(prep1.packDir, 'all-animation', 'demo.glb');
    fs.writeFileSync(sampleGlb, 'glTF');
    const secretTxt = path.join(prep1.packDir, 'secret.txt');
    fs.writeFileSync(secretTxt, 'secret');
    assert.equal(mainMod.safeResolvePackFile(prep1.packDir, 'all-animation/demo.glb').ok, true);
    assert.equal(mainMod.safeResolvePackFile(prep1.packDir, 'pack.json').ok, true);
    assert.equal(mainMod.safeResolvePackFile(prep1.packDir, '../outside.glb').ok, false);
    assert.equal(mainMod.safeResolvePackFile(prep1.packDir, 'all-animation\\demo.glb').ok, false);
    assert.equal(mainMod.safeResolvePackFile(prep1.packDir, 'all-animation/demo.glb\0.png').ok, false);
    assert.equal(mainMod.safeResolvePackFile(prep1.packDir, 'secret.txt').ok, false);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }

  // 3. DOM sandbox test for cafe-extension.js across locales + voice lip-sync event
  const env = createDomSandbox('http://127.0.0.1:18099/tok/index.html');
  const { windowObj, doc } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.mmtCafe = {
    getStatus: async () => ({ isDesktop: true, state: 'starter-only', packBaseUrl: '', defaultModelsDir: path.join(os.tmpdir(), 'cafe-models'), counts: { students: 0, furniture: 3 } }),
    selectPackDir: async () => ({ isDesktop: true, state: 'external-ready', packBaseUrl: '/tok/ba-pack', counts: { students: 318, furniture: 288 } }),
    prepareModelsDir: async () => ({ ok: true, packDir: path.join(os.tmpdir(), 'cafe-models'), state: 'external-ready', counts: { students: 0, furniture: 0 } }),
    setLayoutMode: async () => ({ ok: true }),
    setDismissedGuide: async () => ({ ok: true }),
  };

  const bnav = doc.createElement('div');
  bnav.className = 'bottom-nav';
  const msgBtn = doc.createElement('div'); msgBtn.id = 'nav-messages-btn'; msgBtn.className = 'nav-item active';
  const moreBtn = doc.createElement('div'); moreBtn.id = 'nav-more-btn'; moreBtn.className = 'nav-item';
  bnav.append(msgBtn, moreBtn);
  const moreTiles = doc.createElement('div'); moreTiles.id = 'more-tiles';
  const moreGen = doc.createElement('div'); moreGen.id = 'more-general';
  doc.body.append(bnav, moreTiles, moreGen);

  vm.runInContext(CAFE_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 40));

  const toggle = doc.getElementById('mmtc-enabled');
  const pack = doc.getElementById('mmt-cafe-pack-card');
  assert.equal(toggle.checked, false);
  assert.ok(pack.hidden);
  assert.equal(doc.getElementById('nav-cafe-btn'), null);
  assert.equal(doc.getElementById('mmt-tile-cafe'), null);
  await windowObj.mmtCafeHost.openCafe();
  assert.equal(doc.getElementById('mmt-cafe-frame'), null);
  assert.equal(doc.getElementById('mmtc-status-text').textContent, '');
  const enable = async (value) => {
    toggle.checked = value;
    toggle.dispatchEvent({ type: 'change' });
    await new Promise(r => setTimeout(r, 0));
    assert.equal(env.localStorage.getItem('mmt_cafe_enabled_v1'), value ? '1' : '0');
    assert.equal(pack.hidden, !value);
  };
  await enable(true);
  assert.ok(doc.getElementById('nav-cafe-btn'), 'bottom nav cafe tab injected');
  assert.equal(doc.querySelector('.nav-add'), null, 'deprecated .nav-add must remain absent');
  assert.ok(doc.getElementById('mmt-tile-cafe'), 'more-tiles Meet in Cafe injected');
  assert.ok(doc.getElementById('mmt-cafe-pack-card'), 'more-general resource pack card injected');
  assert.match(doc.getElementById('mmtc-status-text').textContent, /无内置学生模型/);
  assert.match(doc.getElementById('mmtc-status-text').textContent, /3件家具/);

  env.localStorage.setItem('mmt_cafe_state_v1', '{"saved":true}');
  const pending = windowObj.mmtCafeHost.openCafe();
  await enable(false);
  await pending;
  assert.equal(doc.getElementById('mmt-cafe-frame'), null);
  assert.equal(doc.getElementById('nav-cafe-btn'), null);
  assert.equal(doc.getElementById('mmt-tile-cafe'), null);
  assert.equal(env.localStorage.getItem('mmt_cafe_state_v1'), '{"saved":true}');
  await enable(true);
  assert.equal(doc.querySelectorAll('#nav-cafe-btn').length, 1);
  assert.equal(doc.querySelectorAll('#mmt-tile-cafe').length, 1);

  // 4. MIME check for .glb/.gltf (core manifest + optional sibling local Web server when present)
  const brandManifest = require('../core/brand-manifest');
  assert.equal(brandManifest.MIME_TYPES['.glb'], 'model/gltf-binary');
  assert.equal(brandManifest.MIME_TYPES['.gltf'], 'model/gltf+json');
  const webServerPath = path.join(ROOT, '..', 'Web', 'server.js');
  if (fs.existsSync(webServerPath)) {
    const webServerSrc = fs.readFileSync(webServerPath, 'utf8');
    assert.match(webServerSrc, /'\.glb'\s*:\s*'model\/gltf-binary'/);
    assert.match(webServerSrc, /'\.gltf'\s*:\s*'model\/gltf\+json'/);
    assert.match(webServerSrc, /interactions/);
    assert.match(webServerSrc, /exclusivePairs/);
  }
});

test('Phase 2: scanCafePack & safeResolvePackFile support interactions sidecars and exclusivePairs', () => {
  const Module = require('module');
  const origLoad = Module._load;
  let mainMod = null;
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => os.tmpdir(),
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: false,
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: () => {} },
        net: { fetch: async () => ({ status: 200, ok: true, json: async () => ({ models: [] }) }) },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(MAIN_PATH)];
    mainMod = require(MAIN_PATH);
  } finally {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
  }

  const tmpPack = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_cafe_p2_'));
  try {
    fs.mkdirSync(path.join(tmpPack, 'all-animation'), { recursive: true });
    fs.mkdirSync(path.join(tmpPack, 'interactions', 'chars'), { recursive: true });
    fs.mkdirSync(path.join(tmpPack, 'interactions', 'furniture', 'demo-lounge-01'), { recursive: true });

    fs.writeFileSync(path.join(tmpPack, 'all-animation', 'manifest.json'), JSON.stringify({
      students: [{ id: 'student_alpha', status: 'ok', glb_file: 'student_alpha/student_alpha.glb', animations_count: 10, has_mouth_atlas: true }],
    }));
    fs.writeFileSync(path.join(tmpPack, 'furniture-catalog.json'), JSON.stringify({
      items: [{
        id: 'demo-lounge-01',
        file: 'interactions/furniture/demo-lounge-01/demo-lounge-01.glb',
        exclusiveInteractions: [{
          pairId: 'student_alpha__Student_Alpha_Cafe_Lounge_01',
          studentId: 'student_alpha',
          studentClip: 'Student_Alpha_Cafe_Lounge_01',
          furnitureId: 'demo-lounge-01',
          furnitureClip: 'lounge_01_Student_Alpha_01',
          duration: 17.7333,
        }],
      }],
    }));
    fs.writeFileSync(path.join(tmpPack, 'interactions', 'index.json'), JSON.stringify({
      charSidecars: { student_alpha: { studentId: 'student_alpha', file: 'interactions/chars/student_alpha.glb', bytes: 123 } },
      pairs: [{ studentId: 'student_alpha', furnitureId: 'demo-lounge-01', studentClip: 'Student_Alpha_Cafe_Lounge_01', furnitureClip: 'lounge_01_Student_Alpha_01', duration: 17.7333 }],
      counts: { charSidecars: 1, pairs: 1 },
    }));
    fs.writeFileSync(path.join(tmpPack, 'interactions', 'chars', 'student_alpha.glb'), 'glTF');
    fs.writeFileSync(path.join(tmpPack, 'interactions', 'furniture', 'demo-lounge-01', 'demo-lounge-01.glb'), 'glTF');

    const scan = mainMod.scanCafePack(tmpPack);
    assert.equal(scan.counts.students, 1);
    assert.equal(scan.counts.furniture, 1);
    assert.equal(scan.counts.exclusivePairs, 1);
    assert.ok(scan.interactions);
    assert.equal(scan.interactions.charSidecars.student_alpha.file, 'interactions/chars/student_alpha.glb');
    assert.equal(scan.interactions.pairs.length, 1);

    assert.equal(mainMod.safeResolvePackFile(tmpPack, 'interactions/index.json').ok, true);
    assert.equal(mainMod.safeResolvePackFile(tmpPack, 'interactions/chars/student_alpha.glb').ok, true);
    assert.equal(mainMod.safeResolvePackFile(tmpPack, 'interactions/furniture/demo-lounge-01/demo-lounge-01.glb').ok, true);
    assert.equal(mainMod.safeResolvePackFile(tmpPack, 'interactions/../secret.glb').ok, false);
    assert.equal(mainMod.safeResolvePackFile(tmpPack, 'interactions/chars/bad.exe').ok, false);
  } finally {
    fs.rmSync(tmpPack, { recursive: true, force: true });
  }
});

test('main.js: static server serves distinct cafe/index.html even after root index.html populates HTML cache', async () => {
  const http = require('http');
  const Module = require('module');
  const origLoad = Module._load;
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_srv_test_'));
  let mainMod = null;
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => tmpUserData,
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: true,
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: () => {} },
        net: { fetch: async () => ({ status: 200, ok: true, json: async () => ({ models: [] }) }) },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(MAIN_PATH)];
    mainMod = require(MAIN_PATH);
  } finally {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
  }

  const fetchText = (url) => new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    }).on('error', reject);
  });

  try {
    const port = await mainMod.startStaticServer();
    const base = `http://127.0.0.1:${port}${mainMod.BASE}`;
    const rootRes = await fetchText(`${base}/index.html`);
    assert.equal(rootRes.status, 200);
    assert.match(rootRes.body, /window\.__MMT_LOCALE/);

    const cafeRes = await fetchText(`${base}/cafe/index.html`);
    assert.equal(cafeRes.status, 200);
    assert.match(cafeRes.body, /cafe-engine\.js/);
    assert.match(cafeRes.body, /id="cafe-title"/);
    assert.doesNotMatch(cafeRes.body, /window\.__MMT_LOCALE/);
    assert.doesNotMatch(cafeRes.body, /running_datas\.json/);

    const cafeDirRes = await fetchText(`${base}/cafe/`);
    assert.equal(cafeDirRes.status, 200);
    assert.match(cafeDirRes.body, /cafe-engine\.js/);
    assert.doesNotMatch(cafeDirRes.body, /window\.__MMT_LOCALE/);
  } finally {
    await mainMod.stopStaticServer();
    fs.rmSync(tmpUserData, { recursive: true, force: true });
  }
});

test('3D Cafe UX: flexible folder/GLB scanning, parent-pack resolution, and clickable iframe top-bar isolation', () => {
  const cafeHtml = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'index.html'), 'utf8');
  assert.doesNotMatch(cafeHtml, /-webkit-app-region\s*:\s*drag/i, 'cafe iframe HTML must never set app-region: drag so top-bar buttons stay clickable');
  const cafeExtSrc = fs.readFileSync(path.join(ROOT, 'cafe-extension.js'), 'utf8');
  assert.match(cafeExtSrc, /#mmt-cafe-winbar/, 'host page supplies dedicated Windows drag bar outside iframe');

  const Module = require('module');
  const origLoad = Module._load;
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_flex_ud_'));
  let mainMod = null;
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
          setAboutPanelOptions: () => {},
          getVersion: () => PKG_JSON.version,
          getLocale: () => 'zh-CN',
          getPath: () => tmpUserData,
          requestSingleInstanceLock: () => false,
          quit: () => {},
          on: () => {},
          whenReady: () => new Promise(() => {}),
          isPackaged: true,
        },
        BrowserWindow: function () {},
        Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
        shell: { openExternal: () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: () => {} },
        net: { fetch: async () => ({ status: 200, ok: true, json: async () => ({ models: [] }) }) },
        safeStorage: { isEncryptionAvailable: () => false },
        nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(MAIN_PATH)];
    mainMod = require(MAIN_PATH);
  } finally {
    Module._load = origLoad;
    delete require.cache[require.resolve(MAIN_PATH)];
  }

  const tmpLoose = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_loose_glb_'));
  const tmpStructured = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_struct_'));
  try {
    // 1. Standalone arbitrary folder with loose Unicode student & furniture .glb files (no pack.json, no all-animation/)
    fs.writeFileSync(path.join(tmpLoose, '小鸟游星野.glb'), 'glTF');
    fs.writeFileSync(path.join(tmpLoose, 'cafe-new-sofa.glb'), 'glTF');
    assert.equal(mainMod.isValidCafePackDir(tmpLoose), true);
    assert.equal(mainMod.resolveCandidatePackRoot(tmpLoose), path.resolve(tmpLoose));

    const looseScan = mainMod.scanCafePack(tmpLoose);
    assert.equal(looseScan.students.length, 1);
    assert.equal(looseScan.students[0].nameCn, '小鸟游星野');
    assert.equal(looseScan.furniture.length, 1);
    assert.equal(looseScan.furniture[0].name, 'cafe-new-sofa');

    // 2. Selecting all-animation subfolder inside structured pack resolves parent pack;
    //    custom-models.json merges cleanly with furniture-catalog.json without pulling raw uncurated props
    fs.mkdirSync(path.join(tmpStructured, 'all-animation', 'alice_test'), { recursive: true });
    fs.mkdirSync(path.join(tmpStructured, 'cafe', 'extra-chair'), { recursive: true });
    fs.writeFileSync(path.join(tmpStructured, 'pack.json'), JSON.stringify({ version: 1 }));
    fs.writeFileSync(path.join(tmpStructured, 'furniture-catalog.json'), JSON.stringify({ items: [{ id: 'base-table', file: 'cafe/base-table/base-table.glb' }] }));
    fs.writeFileSync(path.join(tmpStructured, 'custom-models.json'), JSON.stringify({ students: [], furniture: [{ id: 'custom-chair', file: 'cafe/extra-chair/extra-chair.glb', name: '自制椅' }] }));
    fs.writeFileSync(path.join(tmpStructured, 'all-animation', 'alice_test', 'alice_test.glb'), 'glTF');
    fs.writeFileSync(path.join(tmpStructured, 'cafe', 'extra-chair', 'extra-chair.glb'), 'glTF');

    assert.equal(mainMod.resolveCandidatePackRoot(path.join(tmpStructured, 'all-animation')), path.resolve(tmpStructured));
    const structScan = mainMod.scanCafePack(tmpStructured);
    assert.ok(structScan.furniture.some((f) => f.id === 'base-table'));
    assert.ok(structScan.furniture.some((f) => f.id === 'custom-chair'));
  } finally {
    fs.rmSync(tmpLoose, { recursive: true, force: true });
    fs.rmSync(tmpStructured, { recursive: true, force: true });
    fs.rmSync(tmpUserData, { recursive: true, force: true });
  }
});

test('v1.33.0: realistic random proactive messaging in General Settings (eligibility gate, token warning modal, persona+context prompt, and anti-spam cap)', async () => {
  const env = createDomSandbox('http://127.0.0.1:18099/tok/index.html');
  const { windowObj, doc, localStorage } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  localStorage.setItem('mmt_demo_mode_v1', '1');

  const moreGen = doc.createElement('div');
  moreGen.id = 'more-general';
  doc.body.appendChild(moreGen);

  let lastPayload = null;
  let replyCounter = 0;
  windowObj.mmtVoiceBridge = {
    request: async (url, opts) => {
      if (url.endsWith('/chat/completions')) {
        lastPayload = JSON.parse(opts.body);
        replyCounter++;
        return {
          status: 200,
          text: JSON.stringify({ choices: [{ message: { content: `老师，阿拜多斯天台的冰咖啡快化了哟～(${replyCounter})` } }] }),
        };
      }
      return { status: 200, text: JSON.stringify({ data: [] }) };
    },
  };
  windowObj.mmtSafe = { encrypt: async (s) => 'enc:' + s, decrypt: async (s) => String(s).replace(/^enc:/, '') };
  windowObj.mmtImages = { list: async () => [] };

  const students = [];
  const statesById = new Map();
  let activeChatId = null;

  windowObj.__mmtStudentList = () => students.slice();
  windowObj.__mmtChatState = (overrideId) => {
    const cid = overrideId != null ? overrideId : activeChatId;
    return cid != null ? (statesById.get(String(cid)) || null) : null;
  };
  windowObj.openChat = () => {};

  const freshAiSrc = fs.readFileSync(path.join(ROOT, 'ai-extension.js'), 'utf8');
  vm.runInContext(freshAiSrc, env.ctx);
  await new Promise((r) => setTimeout(r, 25));

  const randomCard = doc.getElementById('mmta-random-card');
  const randomChk = doc.getElementById('mmta-random-msg');
  const randomPaceWrap = doc.getElementById('mmta-random-pace-wrap');
  const keyInput = doc.getElementById('mmta-key');
  const urlInput = doc.getElementById('mmta-url');
  assert.ok(randomCard && randomChk && keyInput && urlInput);
  assert.match(randomCard.textContent, /像真人一样随机发消息/);

  // 1. 初始无学生且无 API / 本地模型：卡片隐藏
  assert.equal(windowObj.mmtAi.isRandomMsgEligible(), false);
  assert.equal(randomCard.classList.contains('mmt-hide'), true);

  // 2. 仅有 API Key 但尚未添加任何学生：仍然隐藏
  urlInput.value = 'https://api.deepseek.com/v1';
  urlInput.onchange();
  keyInput.value = 'sk-test-12345';
  await keyInput.onchange();
  assert.equal(windowObj.mmtAi.isRandomMsgEligible(), false);
  assert.equal(randomCard.classList.contains('mmt-hide'), true);

  // 3. 添加了学生，但清空 API Key 且本机 Ollama 未验证有模型：仍然隐藏
  keyInput.value = '';
  await keyInput.onchange();
  urlInput.value = 'http://127.0.0.1:11434/v1';
  urlInput.onchange();

  const chatIdA = 'chat_100_hoshino';
  const stateA = {
    id: chatIdA,
    studentId: 100,
    name: '小鸟游星野',
    nameCn: '小鸟游星野',
    unread: 0,
    history: [
      { role: 'sensei', text: '星野，下午一起在天台喝冰咖啡吧' },
      { role: 'student', text: '好呀老师，大叔去准备冰块~' },
    ],
    pushStudent: (line, tid) => {
      stateA.history.push({ role: 'student', text: line });
      if (String(activeChatId) !== String(tid)) stateA.unread++;
    },
  };
  students.push({ id: chatIdA, studentId: 100, name: '小鸟游星野', nameCn: '小鸟游星野' });
  statesById.set(chatIdA, stateA);
  windowObj.mmtAi.syncRandomMsgUI();
  assert.equal(windowObj.mmtAi.isRandomMsgEligible(), false);
  assert.equal(randomCard.classList.contains('mmt-hide'), true);

  // 4. 学生已添加 + API Key 配置就绪：卡片在「通用设置」显示
  urlInput.value = 'https://api.deepseek.com/v1';
  urlInput.onchange();
  keyInput.value = 'sk-test-ready';
  await keyInput.onchange();
  assert.equal(windowObj.mmtAi.isRandomMsgEligible(), true);
  assert.equal(randomCard.classList.contains('mmt-hide'), false);
  assert.equal(randomChk.checked, false);

  // 5. 开启前必须弹出「可能会造成额外的token消耗」提示，点取消保持关闭
  randomChk.checked = true;
  randomChk.onchange();
  assert.equal(randomChk.checked, false, 'switch must stay unchecked until warning is confirmed');
  assert.equal(windowObj.mmtAi.settings.randomMsgEnabled, false);
  let warnOv = doc.getElementById('mmt-random-confirm-overlay');
  assert.ok(warnOv, 'token consumption warning modal must appear');
  assert.match(warnOv.textContent, /可能会造成额外的token消耗/);
  doc.getElementById('mmt-random-cancel').click();
  assert.equal(doc.getElementById('mmt-random-confirm-overlay'), null);
  assert.equal(windowObj.mmtAi.settings.randomMsgEnabled, false);
  assert.equal(randomChk.checked, false);

  // 6. 再次点击并确定开启：开关生效、展开频率选项、自动退出 Demo 模式
  randomChk.checked = true;
  randomChk.onchange();
  warnOv = doc.getElementById('mmt-random-confirm-overlay');
  assert.ok(warnOv);
  assert.match(warnOv.textContent, /可能会造成额外的token消耗/);
  doc.getElementById('mmt-random-confirm').click();
  assert.equal(doc.getElementById('mmt-random-confirm-overlay'), null);
  assert.equal(windowObj.mmtAi.settings.randomMsgEnabled, true);
  assert.equal(randomChk.checked, true);
  assert.equal(randomPaceWrap.classList.contains('mmt-hide'), false);
  assert.equal(localStorage.getItem('mmt_demo_mode_v1'), '0');

  // 7. 开启默认角色卡编辑开关并为学生写入自定义补充设定后触发随机主动发信：必须同时携带人设 + 补充设定 + 历史上下文，且后台对话自动累加未读角标
  windowObj.mmtAi.setAllowCardEdit(true);
  localStorage.setItem('mmt_ai_persona_extra_v1', JSON.stringify({
    [chatIdA]: '补充情境：星野正靠在阿拜多斯天台栏杆旁吹风，语气慵懒亲切。',
  }));
  const ok1 = await windowObj.mmtAi.triggerRandomMessage();
  assert.equal(ok1, true);
  assert.ok(lastPayload && Array.isArray(lastPayload.messages));
  assert.equal(lastPayload.messages[0].role, 'system');
  assert.match(lastPayload.messages[0].content, /阿拜多斯/);
  assert.match(lastPayload.messages[0].content, /天台栏杆旁吹风/);
  const joinedMsgs = lastPayload.messages.map((m) => m.content).join('\n');
  assert.match(joinedMsgs, /下午一起在天台喝冰咖啡吧/, 'proactive prompt must include recent chat context');
  assert.match(joinedMsgs, /主动发信情境/, 'proactive prompt must include realistic proactive directive');
  assert.equal(stateA.history.length, 3);
  assert.equal(stateA.unread, 1);

  // 8. 防刷屏保护：老师未回复前最多连续主动发 2 次，第 3 次自动静默跳过；老师回复后恢复额度
  const ok2 = await windowObj.mmtAi.triggerRandomMessage();
  assert.equal(ok2, true);
  const ok3 = await windowObj.mmtAi.triggerRandomMessage();
  assert.equal(ok3, false, 'must cap unanswered proactive messages at 2 to protect tokens');

  stateA.history.push({ role: 'sensei', text: '抱歉刚才在批改文件，这就上天台来！' });
  const ok4 = await windowObj.mmtAi.triggerRandomMessage();
  assert.equal(ok4, true, 'must resume proactive capability once Sensei replies');

  // 测试收尾关闭定时器，避免阻塞 node:test 退出
  randomChk.checked = false;
  randomChk.onchange();
  assert.equal(windowObj.mmtAi.settings.randomMsgEnabled, false);
});

test('v1.33.1: collapsible model thinking (Gemma4 reasoning), exit-safe per-chat AI queue + typing-dot animation, About layout/version, and unified peach favicon', async () => {
  // 1. 验证网页与静态资产配置中的版本号、About 排版顺序、及标题栏图标统一为图1圆角桃子图标
  assert.ok(typeof PKG_JSON.version === 'string' && /^1\.(3[3-9]|[4-9]\d)\./.test(PKG_JSON.version));
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  const cafeHtmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'index.html'), 'utf8');
  assert.match(cafeHtmlSrc, /rel="icon"[^>]+href="\.\.\/resources\/MomoTalk_favicon\.png"/);
  assert.equal(RUNNING_DATAS.app.favicon, './resources/MomoTalk_favicon.png');
  assert.equal(RUNNING_DATAS.app.appleTouchIcon, './resources/MomoTalk_favicon.png');
  const favBuf = fs.readFileSync(path.join(ROOT, 'www', 'resources', 'MomoTalk_favicon.png'));
  assert.equal(favBuf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'MomoTalk_favicon.png must be a valid PNG');

  // 新版关于页把应用和版本固定在折叠联系人之前。
  const aboutStart = htmlSrc.indexOf('<div id="more-about"');
  const aboutEnd = htmlSrc.indexOf('<div id="more-general"', aboutStart);
  const aboutBlock = htmlSrc.slice(aboutStart, aboutEnd);
  assert.match(aboutBlock, /id="appinfo-card"[\s\S]*id="about-version"[\s\S]*id="contact-title"[\s\S]*<details class="about-person">[\s\S]*<summary>[\s\S]*id="developer-name"[\s\S]*<\/summary>[\s\S]*id="contact-email"/);
  assert.ok(aboutBlock.indexOf('id="appinfo-card"') < aboutBlock.indexOf('id="privacy-note"'), '#appinfo-card must precede privacy-note');

  // 验证 itemHtml 含 thinking 时输出折叠 details + .mmt-msg-text，并检查 main.js / build-pages.js 无 ForJiang · 版本前缀
  assert.match(htmlSrc, /details class="mmt-think-box"/);
  assert.match(htmlSrc, /<div class="mmt-msg-text">\$\{escapeHtml\(it\.text\)\}<\/div>/);
  const mainSrc = fs.readFileSync(MAIN_PATH, 'utf8');
  assert.doesNotMatch(mainSrc, /createFjBrand\([^)]*'ForJiang · /);
  const buildPagesSrc = fs.readFileSync(path.join(ROOT, 'web', 'build-pages.js'), 'utf8');
  assert.doesNotMatch(buildPagesSrc, /createFjBrand\([^)]*ForJiang · /);

  // 2. 运行态沙箱验证：Gemma4 message.reasoning 折叠字段透传 + 退出 A 后不阻塞 B + 重进 A 恢复三点轮流动画 + 完成后强刷落盘
  const env = createDomSandbox('http://127.0.0.1:18095/tok/index.html');
  const { windowObj, doc, localStorage } = env;
  const winListeners = new Map();
  windowObj.addEventListener = (ev, fn) => {
    const arr = winListeners.get(ev) || [];
    arr.push(fn);
    winListeners.set(ev, arr);
  };
  windowObj.dispatchEvent = (ev) => {
    const arr = winListeners.get(ev && ev.type) || [];
    for (const fn of arr) fn(ev);
    return true;
  };
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.__MMT_FJ = {
    name: 'ForJiang',
    avatar: './__fj/avatar.jpg',
    url: 'https://forjiang.github.io',
    version: 'ForJiang · v1.33.1',
    contact: { email: 'test@example.com', site: 'https://forjiang.github.io', bilibili: 'https://b23.tv/edD6tm9' },
    contributors: [{ id: 'shiroya', name: '星野白夜', avatar: './__fj/shiroya-avatar.jpg', contact: {} }],
  };

  // About DOM 验证 mmt-locale applyBrand() 去前缀及顺序保障
  const moreAbout = doc.createElement('div');
  moreAbout.id = 'more-about';
  const appInfoCard = doc.createElement('div');
  appInfoCard.className = 'about-card';
  appInfoCard.id = 'appinfo-card';
  const appInfoTitle = doc.createElement('div');
  appInfoTitle.id = 'appinfo-title';
  const aboutVer = doc.createElement('span');
  aboutVer.id = 'about-version';
  appInfoCard.append(appInfoTitle, aboutVer);
  const devCard = doc.createElement('div');
  devCard.className = 'more-dev-card';
  const devAv = doc.createElement('img');
  devAv.id = 'developer-avatar';
  const devName = doc.createElement('div');
  devName.id = 'developer-name';
  devCard.append(devAv, devName);
  const creditsCard = doc.createElement('div');
  creditsCard.id = 'credits-card';
  const privacyNote = doc.createElement('div');
  privacyNote.id = 'privacy-note';
  moreAbout.append(appInfoCard, creditsCard, privacyNote);
  doc.body.append(devCard, moreAbout);

  // Chat DOM + settings
  const chatContent = doc.createElement('div');
  chatContent.id = 'chat-content';
  const headerName = doc.createElement('div');
  headerName.id = 'chat-header-name';
  const headerAv = doc.createElement('img');
  headerAv.id = 'chat-header-avatar';
  const moreGen = doc.createElement('div');
  moreGen.id = 'more-general';
  doc.body.append(headerAv, headerName, chatContent, moreGen);

  localStorage.setItem('momotalk_settings_v1', JSON.stringify({ animationTime: 1350 }));
  localStorage.setItem('mmt_ai_settings_v1', JSON.stringify({
    enabled: true,
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'gemma4:12b',
    visOn: false,
  }));

  vm.runInContext(LOCALE_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(aboutVer.textContent, 'v1.33.1', 'ForJiang · prefix must be stripped from About version');
  assert.equal(devName.textContent, 'ForJiang', 'Developer name must still show ForJiang');
  const aboutChildren = moreAbout._children;
  assert.ok(aboutChildren.indexOf(devCard) < aboutChildren.indexOf(appInfoCard), 'Developer card precedes App Info');
  assert.ok(aboutChildren.indexOf(appInfoCard) < aboutChildren.indexOf(privacyNote), 'App Info precedes Privacy Note');

  let resolveChatA = null;
  let flushedCount = 0;
  windowObj.flushSaveChats = (force) => { if (force) flushedCount++; };
  windowObj.mmtSafe = { encrypt: async (s) => s, decrypt: async (s) => s };
  windowObj.mmtImages = { list: async () => [] };
  windowObj.mmtVoiceBridge = {
    request: async (url, opts) => {
      if (url.endsWith('/models')) return { status: 200, text: JSON.stringify({ data: [{ id: 'gemma4:12b' }] }) };
      if (url.endsWith('/chat/completions')) {
        const body = JSON.parse(opts.body);
        const content = body.messages.map((m) => m.content).join('\n');
        if (content.includes('给星野的问候')) {
          return await new Promise((res) => { resolveChatA = res; });
        }
        return {
          status: 200,
          text: JSON.stringify({
            choices: [{
              message: {
                content: '白子也收到老师的早安了！',
                reasoning: '先礼貌回应老师，再保持平静可靠的口吻。',
              },
            }],
          }),
        };
      }
      return { status: 404, text: '' };
    },
  };

  let currentId = 'chatA';
  const chatsMap = {
    chatA: {
      id: 'chatA',
      name: '小鸟游 星野',
      nameCn: '小鸟游星野',
      history: [{ role: 'sensei', text: '给星野的问候' }],
      get count() { return this.history.length; },
      pushStudent(text, _tid, meta) {
        this.history.push(Object.assign({ role: 'student', text }, meta && meta.thinking ? { thinking: meta.thinking } : {}));
      },
    },
    chatB: {
      id: 'chatB',
      name: '砂狼 白子',
      nameCn: '砂狼白子',
      history: [{ role: 'sensei', text: '早安白子' }],
      get count() { return this.history.length; },
      pushStudent(text, _tid, meta) {
        this.history.push(Object.assign({ role: 'student', text }, meta && meta.thinking ? { thinking: meta.thinking } : {}));
      },
    },
  };
  windowObj.__mmtChatState = (overrideId) => {
    const id = overrideId != null ? overrideId : currentId;
    return id ? (chatsMap[id] || null) : null;
  };

  vm.runInContext(AI_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 20));

  // A 启动请求后未返回：此时正在输入气泡必须使用系统三点轮流变化动画（.typing-box / .typing-bubble / .typing-dot + 1350ms）
  headerName.textContent = '小鸟游 星野';
  const genAPromise = windowObj.mmtAi.generate();
  await new Promise((r) => setTimeout(r, 30));
  const typingRowA = doc.querySelector('.typing-box');
  assert.ok(typingRowA, 'AI typing indicator should use .typing-box');
  assert.equal(typingRowA.style['--typing-dur'], '1350ms', 'AI typing speed must match animationTime setting');
  assert.equal(typingRowA.querySelectorAll('.typing-dot').length, 3, 'AI typing indicator must render 3 .typing-dot elements');

  // 用户在 A 未回完时退出对话（currentId = null），再切到 B 对话：必须立即成功，绝不被 A 锁死！
  currentId = null;
  chatContent.innerHTML = '';
  windowObj.dispatchEvent({ type: 'mmt:chat-rendered', detail: { chatId: null } });
  assert.equal(doc.querySelector('.typing-box'), null);

  currentId = 'chatB';
  headerName.textContent = '砂狼 白子';
  await windowObj.mmtAi.generate();
  const lastB = chatsMap.chatB.history[chatsMap.chatB.history.length - 1];
  assert.equal(lastB.role, 'student');
  assert.equal(lastB.text, '白子也收到老师的早安了！');
  assert.equal(lastB.thinking, '先礼貌回应老师，再保持平静可靠的口吻。');

  // 切回仍在等待中的 A：应立即恢复 .typing-box 三点动画！
  currentId = 'chatA';
  headerName.textContent = '小鸟游 星野';
  chatContent.innerHTML = '';
  windowObj.dispatchEvent({ type: 'mmt:chat-rendered', detail: { chatId: 'chatA' } });
  assert.ok(doc.querySelector('.typing-box'), 'Re-entering in-flight chat A must restore 3-dot typing indicator');

  // 再切回列表（退出 A），随后 A 的后端模型终于返回 Gemma4 reasoning + content：A 消息必须落盘而不丢失
  currentId = null;
  chatContent.innerHTML = '';
  assert.equal(typeof resolveChatA, 'function');
  resolveChatA({
    status: 200,
    text: JSON.stringify({
      choices: [{
        message: {
          content: '唔嘿～老师终于来找大叔聊天了呀。',
          reasoning: '1. 保持慵懒大叔口吻。\n2. 自然回应老师的问候。',
        },
      }],
    }),
  });
  await genAPromise;
  const lastA = chatsMap.chatA.history[chatsMap.chatA.history.length - 1];
  assert.equal(lastA.role, 'student');
  assert.equal(lastA.text, '唔嘿～老师终于来找大叔聊天了呀。');
  assert.equal(lastA.thinking, '1. 保持慵懒大叔口吻。\n2. 自然回应老师的问候。');
  assert.ok(flushedCount >= 2, 'flushSaveChats(true) must persist off-screen completed replies immediately');

  // 3. 验证 voice-extension.js 提取气泡正文时跳过折叠思考过程，只朗读 .mmt-msg-text
  const voiceSrc = fs.readFileSync(path.join(ROOT, 'voice-extension.js'), 'utf8');
  assert.match(voiceSrc, /querySelector\(['"]\.mmt-msg-text['"]\)/, 'voice-extension must read .mmt-msg-text instead of collapsed reasoning');
});

test('v1.33.2: centered clickable MomoTalk banner (no peach icon), B/W theme button beside search bar with unified radius, and localized cafe loading with bouncing dots', async () => {
  assert.ok(PKG_JSON.version);

  // 1. 全端横幅去除 #app-icon，MomoTalk 文字居中并由 <a> 包裹实现点击刷新；搜索框与主题开关圆角统一为 12px
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'www', 'resources', 'momotalk.css'), 'utf8');
  const headerBlock = htmlSrc.slice(htmlSrc.indexOf('<div class="header">'), htmlSrc.indexOf('<div class="search-bar">'));
  assert.equal(headerBlock.includes('id="app-icon"'), false, 'banner peach #app-icon must be removed');
  assert.match(headerBlock, /<a href="\.\/index\.html"[^>]*><span id="app-name">(?:MomoTalk)?<\/span><\/a>/, 'MomoTalk text must be wrapped in refresh link');
  assert.match(cssSrc, /\.header\s*\{[\s\S]*justify-content:\s*center;/);
  assert.match(cssSrc, /\.search-bar\s*\{[\s\S]*display:\s*flex;/);
  assert.match(cssSrc, /\.search-input\s*\{[\s\S]*height:\s*36px;[\s\S]*border-radius:\s*12px;/);

  // 2. 深浅模式切换按钮挂载到搜索框右侧（.search-bar），纯黑纯白配色，圆角 12px 与搜索框统一
  const env = createDomSandbox('http://127.0.0.1:18096/tok/index.html');
  const { windowObj, doc } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';
  const listPage = doc.createElement('div');
  listPage.id = 'list-page';
  const header = doc.createElement('div');
  header.className = 'header';
  const searchBar = doc.createElement('div');
  searchBar.className = 'search-bar';
  const searchInput = doc.createElement('input');
  searchInput.id = 'search-input';
  searchInput.className = 'search-input';
  searchBar.appendChild(searchInput);
  listPage.append(header, searchBar);
  doc.body.appendChild(listPage);

  vm.runInContext(LOCALE_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 20));
  const quickBtn = doc.getElementById('mmt-theme-quick-btn');
  assert.ok(quickBtn, 'theme quick toggle button must be created');
  assert.equal(quickBtn.parentElement, searchBar, 'theme quick button must move to .search-bar beside search input');
  assert.equal(searchBar._children[searchBar._children.length - 1], quickBtn);
  const themeCss = doc.getElementById('mmt-theme-style').textContent;
  assert.match(themeCss, /\.mmt-theme-quick-btn\{[^}]*border-radius:12px;border:none;\s*background:transparent;color:#1a1a1d;/);
  assert.match(themeCss, /html\.mmt-dark \.mmt-theme-quick-btn\{background:transparent !important;color:#f2f2f5 !important;border:none !important;box-shadow:none !important;outline:none !important;\}/);

  // 3. 3D 咖啡厅加载画面跟随语言切换且具备跳动三点动画
  const cafeHtml = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'index.html'), 'utf8');
  const cafeExt = fs.readFileSync(path.join(ROOT, 'cafe-extension.js'), 'utf8');
  assert.match(cafeExt, /cafe\/index\.html\?locale='\s*\+\s*encodeURIComponent\(locKey\(\)\)/);
  assert.match(cafeHtml, /@keyframes cafeDotBounce[\s\S]*class="cafe-loading-dots"/);

  const inlineMatch = cafeHtml.match(/<div id="loading-screen">[\s\S]*?<script>\s*([\s\S]*?)\s*<\/script>/);
  assert.ok(inlineMatch && inlineMatch[1], 'cafe/index.html must include immediate loading locale script');
  const loadingCases = [
    ['en', 'Preparing Cafe stage'],
    ['ja', 'カフェを読み込み中'],
    ['zh-TW', '正在佈置咖啡廳場景'],
    ['zh-CN', '正在布置咖啡厅场景'],
  ];
  for (const [loc, expectedText] of loadingCases) {
    const loadEl = { textContent: '' };
    const cafeCtx = {
      location: { search: `?locale=${loc}&theme=dark` },
      window: { parent: null },
      localStorage: { getItem: () => null },
      navigator: { language: loc },
      URLSearchParams,
      document: {
        getElementById: (id) => (id === 'loading-text' ? loadEl : null),
        documentElement: { classList: { add: () => {} } },
      },
    };
    vm.runInNewContext(inlineMatch[1], cafeCtx);
    assert.equal(loadEl.textContent, expectedText, `loading text must match locale ${loc}`);
  }
});

test('v1.33.3: no theme button glow, web preboot anti-FOUC & legacy cleanup, dark cafe pre-paint, and standardized release packaging', async () => {
  assert.match(PKG_JSON.version, /^\d+\.\d+\.\d+$/);

  // 1. 浅/深色切换按钮彻底无边框/阴影/focus 轮廓高光
  assert.match(LOCALE_SRC, /\.mmt-theme-quick-btn\{[^}]*border:none;[^}]*outline:none;box-shadow:none;/);
  assert.match(LOCALE_SRC, /\.mmt-theme-quick-btn:focus,\.mmt-theme-quick-btn:focus-visible\{outline:none !important;box-shadow:none !important;\}/);
  assert.doesNotMatch(LOCALE_SRC, /\.mmt-theme-quick-btn\{[^}]*border:1px solid/);

  // 2. 清理旧元素残留与首屏防闪烁保护
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'www', 'resources', 'momotalk.css'), 'utf8');
  assert.equal(htmlSrc.includes('class="nav-add"'), false, 'deprecated .nav-add markup must be removed');
  assert.equal(htmlSrc.includes('id="general-video-title"'), false, 'deprecated video settings card must be removed');
  assert.equal(htmlSrc.includes('id="tutorial-hint"'), false, 'deprecated tutorial hint must be removed');
  assert.equal(htmlSrc.includes('id="app-icon"'), false, 'dead #app-icon code must be removed');
  assert.match(htmlSrc, /<div class="header-tools" style="display:none;">/);
  assert.match(htmlSrc, /id="credits-card" style="display:none;"/);
  assert.match(htmlSrc, /id="privacy-note" style="display:none;"/);
  assert.match(htmlSrc, /mmt-booting[\s\S]*mmt-critical-style/);
  assert.match(htmlSrc, /window\.dispatchEvent\(new CustomEvent\('mmt:library-ready'\)\)/);
  assert.equal(cssSrc.includes('.logo-img'), false, 'dead .logo-img CSS must be removed');
  assert.match(cssSrc, /\.header-tools\s*\{[\s\S]*display:\s*none !important;/);

  assert.match(RUNNING_DATAS.about.version, /^v\d+\.\d+\.\d+$/);
  assert.equal(RUNNING_DATAS.about.developerAvatar, '');
  assert.equal(RUNNING_DATAS.app.icon, './resources/MomoTalk_favicon.png');
  assert.equal(RUNNING_DATAS.texts.emptyHint, '点击下方的“更多”从学生库中选择');
  for (const gone of ['MomoTalk_small.jpg', 'MomoTalk_big.jpg', 'MomoTalk.jpg', 'coffee.jpg', 'donate-wechat.png', 'head.jpg']) {
    assert.equal(fs.existsSync(path.join(ROOT, 'www', 'resources', gone)), false, `${gone} should be cleaned up`);
  }

  // 网页打包器在外部脚本前注入 mmt-web-preboot 与 mmt-booting/mmt-dark 预初始化
  const tmpWebOut = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-web-1333-'));
  try {
    childProcess.execFileSync(process.execPath, [path.join(ROOT, 'web', 'build-pages.js'), tmpWebOut], { cwd: ROOT });
    const builtHtml = fs.readFileSync(path.join(tmpWebOut, 'index.html'), 'utf8');
    const prebootIdx = builtHtml.indexOf('id="mmt-web-preboot"');
    const bridgeIdx = builtHtml.indexOf('./web/web-bridge.js');
    assert.ok(prebootIdx > 0 && prebootIdx < bridgeIdx, 'mmt-web-preboot must load before external JS');
    assert.match(builtHtml, /r\.classList\.add\('mmt-booting'\)/);
    assert.match(builtHtml, /r\.classList\.add\('mmt-dark'\)/);
  } finally {
    fs.rmSync(tmpWebOut, { recursive: true, force: true });
  }

  // 3. 3D 咖啡厅深色模式首帧无白屏闪烁
  const cafeHtml = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'index.html'), 'utf8');
  const cafeEngine = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'cafe-engine.js'), 'utf8');
  const cafeExt = fs.readFileSync(path.join(ROOT, 'cafe-extension.js'), 'utf8');
  const darkScriptIdx = cafeHtml.indexOf("r.classList.add('cafe-dark')");
  const styleIdx = cafeHtml.indexOf('<style>');
  assert.ok(darkScriptIdx > 0 && darkScriptIdx < styleIdx, 'cafe-dark script must run before <style>');
  assert.match(cafeHtml, /html\.cafe-dark,\s*html\.cafe-dark body\s*\{\s*background:\s*#181a24;/);
  assert.match(cafeHtml, /mmt-cafe:boot-painted/);
  assert.match(cafeEngine, /function detectInitialTheme\(\)/);
  assert.match(cafeEngine, /renderer\.setClearColor\(initBgColor,\s*1\)/);
  assert.match(cafeExt, /html\.mmt-dark #mmt-cafe-shell\s*\{[\s\S]*#181a24/);
  assert.match(cafeExt, /mmt-cafe-frame-loading/);

  // 4. 规范发行包命名、Web zip 工作流与结构化 Release 说明
  assert.equal(PKG_JSON.build.win.artifactName, '${productName}-${version}-windows-x64.${ext}');
  assert.equal(PKG_JSON.build.dmg.artifactName, '${productName}-${version}-${arch}.${ext}');
  assert.equal(PKG_JSON.build.linux.artifactName, '${productName}-${version}-linux-x64.${ext}');
  const winYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-win.yml'), 'utf8');
  const linuxYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-linux.yml'), 'utf8');
  const macYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-mac.yml'), 'utf8');
  const webYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-web.yml'), 'utf8');
  assert.match(winYml, /EXE_NAME="MomoTalk-\$\{APP_VERSION\}-windows-x64\.exe"/);
  assert.match(linuxYml, /APPIMAGE_NAME="MomoTalk-\$\{APP_VERSION\}-linux-x64\.AppImage"/);
  assert.match(webYml, /ZIP_NAME="MomoTalk-\$\{APP_VERSION\}-web\.zip"/);
  for (const yml of [winYml, linuxYml, macYml, webYml]) {
    assert.match(yml, /NOTES_FILE="docs\/releases\/\$\{TARGET_TAG\}\.md"/);
  }
  for (const tag of ['v1.33.1', 'v1.33.2', 'v1.33.3']) {
    const notes = fs.readFileSync(path.join(ROOT, 'docs', 'releases', `${tag}.md`), 'utf8');
    assert.match(notes, new RegExp(`^## MomoTalk ${tag.replace('.', '\\.')}`));
    assert.match(notes, /### 本次更新[\s\S]*### 在线体验（Web 版）[\s\S]*### 安装包说明/);
  }
});

test('wallpaper-extension.js: media classification, header button harmony, Wallpaper Engine config/slideshow math, drag guard, and host wiring', async () => {
  const WALLPAPER_SRC = fs.readFileSync(path.join(ROOT, 'wallpaper-extension.js'), 'utf8');
  const env = createDomSandbox('http://127.0.0.1:18100/tok/index.html');
  const { windowObj, doc } = env;
  windowObj.__MMT_LOCALE = 'zh-CN';

  // Wire event dispatchers on doc & window for studio drag/escape/openChat integration
  const docListeners = {};
  const winListeners = {};
  doc.addEventListener = (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); };
  windowObj.addEventListener = (t, fn) => { (winListeners[t] = winListeners[t] || []).push(fn); };
  let resetDragCalled = false;
  windowObj.__mmtResetDrag = () => { resetDragCalled = true; };
  windowObj.__mmtChatState = () => ({ id: 'stu_10000_0', name: '白子' });

  const chatPage = doc.createElement('div');
  chatPage.id = 'chat-page';
  const chatHeader = doc.createElement('div');
  chatHeader.className = 'chat-header';
  const tools = doc.createElement('div');
  tools.className = 'chat-header-tools';
  const playBtn = doc.createElement('button');
  playBtn.id = 'btn-play';
  playBtn.className = 'chat-tool-btn';
  const shotBtn = doc.createElement('button');
  shotBtn.id = 'btn-screenshot';
  shotBtn.className = 'chat-tool-btn';
  tools.append(playBtn, shotBtn);
  chatHeader.appendChild(tools);
  const chatContent = doc.createElement('div');
  chatContent.id = 'chat-content';
  chatContent.className = 'chat-content';
  chatPage.append(chatHeader, chatContent);
  doc.body.appendChild(chatPage);

  vm.runInContext(WALLPAPER_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 20));

  // 1. #btn-wallpaper 挂载到 .chat-header-tools 的 #btn-play 左侧，风格完全统一，且未恢复废弃按钮
  const wpBtn = doc.getElementById('btn-wallpaper');
  assert.ok(wpBtn, '#btn-wallpaper must mount inside .chat-header-tools');
  assert.equal(tools._children[0], wpBtn, '#btn-wallpaper should sit left of #btn-play');
  assert.equal(tools._children[1], playBtn);
  assert.equal(tools._children[2], shotBtn);
  assert.equal(wpBtn.classList.contains('chat-tool-btn'), true);
  assert.ok(wpBtn.querySelector('svg'));
  assert.equal(doc.getElementById('mmt-clear-chat'), null);
  assert.equal(doc.getElementById('mmt-persona-btn'), null);

  // 2. 格式白名单校验（允许 PNG/JPG/JPEG/WebP/GIF/AVIF/MP4/WebM，含空 MIME 回退与 codecs；拒绝 SVG/HTML/MOV/EXE）
  const { classifyMediaFile, clampConfig, pickNextIndex, pickPrevIndex, resolveEffectiveConfig } = windowObj.mmtWallpaper._util;
  const allowed = [
    { name: 'a.png', type: 'image/png', kind: 'image', badge: 'PNG' },
    { name: 'b.JPG', type: 'image/jpeg', kind: 'image', badge: 'JPG' },
    { name: 'c.jpeg', type: 'image/jpg', kind: 'image', badge: 'JPG' },
    { name: 'd.webp', type: 'image/webp', kind: 'image', badge: 'WEBP' },
    { name: 'e.gif', type: 'image/gif', kind: 'image', badge: 'GIF', isAnimated: true },
    { name: 'f.avif', type: '', kind: 'image', badge: 'AVIF' },
    { name: 'g.mp4', type: 'video/mp4', kind: 'video', badge: 'MP4' },
    { name: 'h.webm', type: 'video/webm; codecs="vp9"', kind: 'video', badge: 'WEBM' },
  ];
  for (const tc of allowed) {
    const res = classifyMediaFile({ name: tc.name, type: tc.type });
    assert.ok(res, `Expected ${tc.name} (${tc.type}) to be allowed`);
    assert.equal(res.kind, tc.kind);
    assert.equal(res.badge, tc.badge);
    if (tc.isAnimated) assert.equal(res.isAnimated, true);
  }
  for (const bad of [
    { name: 'evil.svg', type: 'image/svg+xml' },
    { name: 'page.html', type: 'text/html' },
    { name: 'clip.mov', type: 'video/quicktime' },
    { name: 'app.exe', type: 'application/x-msdownload' },
    { name: 'fake.png', type: 'image/svg+xml' },
  ]) {
    assert.equal(classifyMediaFile(bad), null, `Expected ${bad.name} to be rejected`);
  }

  // 3. 参数钳制 & 轮播顺序/随机不连续重复 & 会话独立作用域
  const clamped = clampConfig({
    intervalSec: 1,
    scale: 999,
    dim: 95,
    bubbleOpacity: 10,
    playbackRate: 9,
    transitionMs: 9999,
    playlist: ['a', 'a', ' b '],
  });
  assert.equal(clamped.intervalSec, 3);
  assert.equal(clamped.scale, 150);
  assert.equal(clamped.dim, 80);
  assert.equal(clamped.bubbleOpacity, 60);
  assert.equal(clamped.playbackRate, 2);
  assert.equal(clamped.transitionMs, 2000);
  assert.deepEqual([...clamped.playlist], ['a', 'b']);

  assert.equal(pickNextIndex(3, 2, 'sequential'), 0);
  assert.equal(pickPrevIndex(3, 0), 2);
  for (const r of [0, 0.25, 0.5, 0.99]) {
    const nextIdx = pickNextIndex(4, 1, 'shuffle', () => r);
    assert.notEqual(nextIdx, 1, 'shuffle must not repeat current index when playlist > 1');
    assert.ok(nextIdx >= 0 && nextIdx < 4);
  }

  const fakeStore = {
    version: 1,
    global: clampConfig({ enabled: true, activeId: 'global_1' }),
    byChat: {
      stu_10000_0: { useGlobal: false, ...clampConfig({ enabled: true, activeId: 'stu_a_1', dim: 42 }) },
      stu_10001_0: { useGlobal: true, ...clampConfig({}) },
    },
  };
  assert.equal(resolveEffectiveConfig(fakeStore, 'stu_10000_0').config.activeId, 'stu_a_1');
  assert.equal(resolveEffectiveConfig(fakeStore, 'stu_10000_0').config.dim, 42);
  assert.equal(resolveEffectiveConfig(fakeStore, 'stu_10001_0').config.activeId, 'global_1');

  // 4. Studio 弹窗打开、拖拽拦截 stopImmediatePropagation 与 Escape 关闭
  await windowObj.mmtWallpaper.open();
  const ov = doc.getElementById('mmt-wp-overlay');
  assert.ok(ov && ov.classList.contains('open'), 'studio overlay must open');

  let stopped = false;
  let prevented = false;
  for (const fn of (docListeners.drop || [])) {
    fn({
      preventDefault: () => { prevented = true; },
      stopImmediatePropagation: () => { stopped = true; },
      dataTransfer: { types: ['Files'], files: [] },
    });
  }
  assert.equal(prevented, true);
  assert.equal(stopped, true, 'studio drop handler must stopImmediatePropagation to prevent sending wallpaper into chat');
  assert.equal(resetDragCalled, true);

  for (const fn of (docListeners.keydown || [])) {
    fn({ key: 'Escape', preventDefault: () => {} });
  }
  assert.equal(ov.classList.contains('open'), false, 'Escape must close studio overlay');

  // 5. 宿主与打包清单接线核对
  const manifest = require('../core/brand-manifest');
  assert.equal(manifest.EXTENSION_FILES.includes('wallpaper-extension.js'), true);
  assert.equal(manifest.MIME_TYPES['.avif'], 'image/avif');
  assert.equal(PKG_JSON.build.files.includes('wallpaper-extension.js'), true);
  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const buildPagesSrc = fs.readFileSync(path.join(ROOT, 'web', 'build-pages.js'), 'utf8');
  const webPostSrc = fs.readFileSync(path.join(ROOT, 'web', 'web-post.js'), 'utf8');
  const indexHtmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  assert.match(mainSrc, /WALLPAPER_SRC[\s\S]*executeJavaScript\(WALLPAPER_SRC\)/);
  assert.match(buildPagesSrc, /\.\/ext\/wallpaper-extension\.js/);
  assert.match(webPostSrc, /mmt-wp-overlay/);
  assert.match(webPostSrc, /mmt_wallpaper_cfg_v1/);
  assert.match(FEATURES_SRC, /mmt_wallpaper_cfg_v1/);
  assert.match(indexHtmlSrc, /mmt:chat-opened[\s\S]*mmt:chat-closed/);
});

test('v1.33.4: wallpaper crop math, animated WebP skip, avatar HTTPS upgrade & backoff retry, and release 1.33.4 metadata', async () => {
  // 1. 壁纸裁切纯函数与动画 WebP 识别
  const WALLPAPER_SRC = fs.readFileSync(path.join(ROOT, 'wallpaper-extension.js'), 'utf8');
  const env = createDomSandbox('http://127.0.0.1:4173/index.html');
  vm.runInContext(WALLPAPER_SRC, env.ctx);
  await new Promise((r) => setTimeout(r, 20));

  const util = env.windowObj.mmtWallpaper._util;
  assert.equal(typeof util.isAnimatedWebpBytes, 'function');
  assert.equal(typeof util.computeInitialCropRect, 'function');
  assert.equal(typeof util.clampCropRect, 'function');
  assert.equal(typeof util.cropRectToPixels, 'function');

  // 9:16 竖图导入宽聊天框（16:9）时，应横满宽度且 y 偏向人物上半身，而非僵硬取正中间
  const tallDefault = util.computeInitialCropRect(1080, 1920, 16 / 9, 0.28);
  const tallCenter = util.computeInitialCropRect(1080, 1920, 16 / 9, 0.5);
  assert.ok(Math.abs(tallDefault.w - 1) < 1e-6);
  assert.ok(tallDefault.h < 0.4);
  assert.ok(tallDefault.y > 0 && tallDefault.y < tallCenter.y, 'default focus should favor upper portrait area over strict center');

  const pxOut = util.cropRectToPixels(tallDefault, 1080, 1920, 3840);
  assert.equal(pxOut.sx, 0);
  assert.equal(pxOut.sw, 1080);
  assert.ok(pxOut.sh >= 606 && pxOut.sh <= 609, `expected ~608px height for 16:9 crop of 1080px width, got ${pxOut.sh}`);
  const clamped = util.clampCropRect({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, 16 / 9, 1920, 1080, 'box', 0.08);
  assert.ok(clamped.x >= 0 && clamped.y >= 0 && clamped.x + clamped.w <= 1.0001 && clamped.y + clamped.h <= 1.0001);

  // RIFF....WEBP + VP8X animation flag(0x02) vs static VP8X(0x10)
  const makeWebpHeader = (flags) => new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x40, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58, 0x0a, 0x00, 0x00, 0x00,
    flags, 0x00, 0x00, 0x00, 0xff, 0x03, 0x00, 0xff, 0x03, 0x00,
  ]);
  assert.equal(util.isAnimatedWebpBytes(makeWebpHeader(0x02)), true);
  assert.equal(util.isAnimatedWebpBytes(makeWebpHeader(0x10)), false);
  assert.equal(util.isAnimatedWebpBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false);

  assert.match(WALLPAPER_SRC, /#mmt-wp-crop-overlay/);
  assert.match(WALLPAPER_SRC, /mmt-wp-mini-ico crop/);
  assert.match(WALLPAPER_SRC, /loadedAssetId === id\) loadedAssetId = null/);
  assert.match(WALLPAPER_SRC, /overlayOpen && !cropModalOpen/);

  // 2. www/index.html 头像 HTTPS 规范化与重试状态机（在 http://127.0.0.1 下实测）
  const indexHtmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  assert.match(indexHtmlSrc, /class="contact-avatar"[\s\S]*decoding="async"/);
  assert.match(indexHtmlSrc, /class="picker-avatar"[\s\S]*decoding="async"/);

  const normStart = indexHtmlSrc.indexOf('function normalizeAvatar(url)');
  const normEnd = indexHtmlSrc.indexOf('function stripHtml(s)');
  const errStart = indexHtmlSrc.indexOf('const AVATAR_IMG_CLASS_RE');
  const errEnd = indexHtmlSrc.indexOf('function isImageUrl(text)');
  assert.ok(normStart > 0 && normEnd > normStart && errStart > normEnd && errEnd > errStart);

  const avatarCode = indexHtmlSrc.slice(normStart, normEnd) + '\n' + indexHtmlSrc.slice(errStart, errEnd);
  const avEnv = createDomSandbox('http://127.0.0.1:4173/index.html');
  let errListener = null;
  let modalCalls = 0;
  avEnv.doc.addEventListener = (t, fn) => { if (t === 'error') errListener = fn; };
  avEnv.ctx.pickString = (v) => (typeof v === 'string' ? v.trim() : '');
  avEnv.ctx.studentsBaseUrl = 'http://127.0.0.1:4173/resources/';
  avEnv.ctx.reportedImageErrors = new Set();
  avEnv.ctx.once_wrong = false;
  avEnv.ctx.CONFIG = { screenshot: { imageProxy: 'https://images.weserv.nl/?url={url}' } };
  avEnv.ctx.screenshotImageProxy = () => avEnv.ctx.CONFIG.screenshot.imageProxy;
  avEnv.ctx.showModal = () => { modalCalls += 1; };
  avEnv.ctx.closeModal = () => {};
  avEnv.ctx.T = (_k, _v, fb) => fb;
  avEnv.ctx.escapeHtml = (s) => String(s);
  vm.runInContext(avatarCode, avEnv.ctx);

  assert.equal(
    avEnv.ctx.normalizeAvatar('//static.kivo.fun/students/mika.png'),
    'https://static.kivo.wiki/students/mika.png',
    'protocol-relative avatar URL under http://127.0.0.1 must resolve to https://'
  );
  assert.equal(
    avEnv.ctx.normalizeAvatar('//gitee.com/foo/bar/raw/master/a.png'),
    'https://gitee.com/foo/bar/raw/master/a.png'
  );
  assert.equal(
    avEnv.ctx.normalizeAvatar('http://gitee.com/foo/a.png'),
    'https://gitee.com/foo/a.png'
  );
  assert.equal(
    avEnv.ctx.normalizeAvatar('http://127.0.0.1:4173/resources/a.png'),
    'http://127.0.0.1:4173/resources/a.png'
  );

  // Public portraits use small, distinct images. A failed thumbnail falls back
  // to its exact original, not a different skin or another proxy request.
  const source = 'https://static.kivo.wiki/images/students/%E6%98%9F/avatar.png';
  const second = 'https://gitee.com/honoki/momotoki/raw/master/public/skin.webp';
  const thumb = avEnv.ctx.studentThumbnail;
  for (const original of [source, second]) {
    const uri = new URL(thumb(original));
    assert.equal(uri.hostname, 'images.weserv.nl');
    assert.equal(uri.searchParams.get('url'), original);
    assert.equal(uri.searchParams.get('w'), '96');
    const img = avEnv.doc.createElement('img');
    img.className = 'picker-avatar';
    img.setAttribute('src', uri.href);
    errListener({ target: img });
    assert.equal(img.getAttribute('src'), original);
    assert.equal(img.dataset.retries, undefined);
  }
  for (const url of ['data:image/png;base64,AA==', 'blob:local', 'http://localhost/avatar',
    'https://gitee.com/another/user/raw/master/a.png', source + '?private=1']) {
    assert.equal(thumb(url), url);
  }
  avEnv.ctx.CONFIG.screenshot.imageProxy = '';
  assert.equal(thumb(source), source);
  avEnv.ctx.CONFIG.screenshot.imageProxy = 'https://images.weserv.nl/?url={url}';

  // error listener：保留 no-referrer、执行退避重试、并在最终兜底时不弹阻断窗
  assert.equal(typeof errListener, 'function');
  const avImg = avEnv.doc.createElement('img');
  avImg.className = 'contact-avatar';
  avImg.setAttribute('referrerpolicy', 'no-referrer');
  avImg.setAttribute('data-fallback', 'data:image/svg+xml;utf8,<svg></svg>');
  avImg.setAttribute('src', 'https://gitee.com/raw/mika.png');
  errListener({ target: avImg });
  assert.equal(avImg.dataset.retries, '1');
  assert.equal(avImg.getAttribute('referrerpolicy'), 'no-referrer', 'must preserve no-referrer for gitee hotlinks');

  avImg.dataset.retries = '3';
  avImg.dataset.origSrc = 'https://gitee.com/raw/mika.png';
  errListener({ target: avImg });
  assert.equal(avImg.getAttribute('src'), 'data:image/svg+xml;utf8,<svg></svg>');
  assert.equal(avImg.dataset.failedSrc, 'https://gitee.com/raw/mika.png');
  assert.equal(modalCalls, 0, 'broken student avatar should degrade quietly without blocking modal');

  // 3. v1.33.4 历史版本与打包/Release 说明核对
  assert.match(PKG_JSON.version, /^1\.(3[3-9]|[4-9]\d)\.\d+$/);
  const pkgLock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  assert.match(pkgLock.version, /^1\.(3[3-9]|[4-9]\d)\.\d+$/);
  assert.match(RUNNING_DATAS.about.version, /^v1\.(3[3-9]|[4-9]\d)\.\d+$/);
  const v1334Notes = fs.readFileSync(path.join(ROOT, 'docs', 'releases', 'v1.33.4.md'), 'utf8');
  assert.match(v1334Notes, /^## MomoTalk v1\.33\.4/);
  assert.match(v1334Notes, /MomoTalk-1\.33\.4-windows-x64\.exe/);
  assert.match(v1334Notes, /MomoTalk-1\.33\.4-arm64\.dmg/);
  assert.match(v1334Notes, /MomoTalk-1\.33\.4-linux-x64\.AppImage/);
  assert.match(v1334Notes, /MomoTalk-1\.33\.4-web\.zip/);
});

test('v1.33.5: ForJiang donate label, seamless theme btn, stacked vision model controls, zero idle slideshow interval, auto-backup dir/toast, and 1.33.5 metadata', async (t) => {
  // 1. 赞助开发者文件夹标签为 ForJiang（保留 data-folder="forjiang"）
  const featEnv = createDomSandbox('http://127.0.0.1:18135/tok/index.html');
  featEnv.windowObj.__MMT_LOCALE = 'zh-CN';
  featEnv.windowObj.__MMT_FJ = { name: 'ForJiang', avatar: './__fj/avatar.jpg', url: 'https://forjiang.github.io', version: 'v1.33.5', contributors: [] };
  vm.runInContext(FEATURES_SRC, featEnv.ctx);
  const donateOv = featEnv.windowObj.mmtFeatures.showDonateModal();
  const fjBtn = donateOv.querySelector('.mmt-donate-folder[data-folder="forjiang"] .mmt-donate-folder-name');
  assert.equal(fjBtn.textContent, 'ForJiang');

  // 2. 主题快捷按钮在浅色/深色模式下均透明融入背景，无纯黑底块或阴影框
  const themeEnv = createDomSandbox('http://127.0.0.1:18136/tok/index.html');
  const lp = themeEnv.doc.createElement('div'); lp.id = 'list-page';
  const sb = themeEnv.doc.createElement('div'); sb.className = 'search-bar';
  lp.appendChild(sb);
  themeEnv.doc.body.appendChild(lp);
  vm.runInContext(LOCALE_SRC, themeEnv.ctx);
  await new Promise((r) => setTimeout(r, 15));
  const themeStyle = themeEnv.doc.getElementById('mmt-theme-style').textContent;
  assert.match(themeStyle, /\.mmt-theme-quick-btn\{[^}]*border:none;\s*background:transparent;/);
  assert.match(themeStyle, /html\.mmt-dark \.mmt-theme-quick-btn\{background:transparent !important;[^}]*box-shadow:none !important;/);
  assert.doesNotMatch(themeStyle, /mmt-theme-quick-btn[^}]*#000000/);

  // 3. 通用设置视觉模型控件纵向堆叠不重叠（select 在 input 上方，gap:8px）
  const aiEnv = createDomSandbox('http://127.0.0.1:18137/tok/index.html');
  const mg = aiEnv.doc.createElement('div'); mg.id = 'more-general';
  aiEnv.doc.body.appendChild(mg);
  aiEnv.windowObj.mmtVoiceBridge = { request: async () => ({ status: 200, text: JSON.stringify({ data: [] }) }) };
  aiEnv.windowObj.mmtSafe = { encrypt: async (s) => s, decrypt: async (s) => s };
  aiEnv.windowObj.mmtImages = { list: async () => [] };
  vm.runInContext(AI_SRC, aiEnv.ctx);
  await new Promise((r) => setTimeout(r, 20));
  const visWrap = aiEnv.doc.getElementById('mmta-vis-model-wrap');
  assert.ok(visWrap && visWrap.classList.contains('mmta-model-stack'));
  assert.equal(visWrap.children[0].id, 'mmta-vis-model-sel');
  assert.equal(visWrap.children[1].id, 'mmta-vis-model');
  assert.match(AI_SRC, /\.mmta-model-stack\{display:flex;flex-direction:column;gap:8px;margin-top:4px;\}/);

  // 4. 空载壁纸未开启轮播时零 setInterval 常驻 + 隐藏打字点动画暂停 + 底部 toast 样式
  const wpSrc = fs.readFileSync(path.join(ROOT, 'wallpaper-extension.js'), 'utf8');
  const wpEnv = createDomSandbox('http://127.0.0.1:18138/tok/index.html');
  let activeIntervals = 0;
  wpEnv.ctx.setInterval = (fn) => { activeIntervals++; return activeIntervals; };
  wpEnv.ctx.clearInterval = () => { if (activeIntervals > 0) activeIntervals--; };
  wpEnv.windowObj.setInterval = wpEnv.ctx.setInterval;
  wpEnv.windowObj.clearInterval = wpEnv.ctx.clearInterval;
  const chatHdrTools = wpEnv.doc.createElement('div'); chatHdrTools.className = 'chat-header-tools';
  const playBtnWp = wpEnv.doc.createElement('button'); playBtnWp.id = 'btn-play';
  chatHdrTools.appendChild(playBtnWp);
  wpEnv.doc.body.appendChild(chatHdrTools);
  vm.runInContext(wpSrc, wpEnv.ctx);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(activeIntervals, 0, 'idle wallpaper engine must keep zero slideshow intervals when slideshow is off');

  const cssSrc = fs.readFileSync(path.join(ROOT, 'www', 'resources', 'momotalk.css'), 'utf8');
  assert.match(cssSrc, /#more-page:not\(\.active\) \.typing-dot,\s*#more-playback:not\(\.active\) \.typing-dot,\s*html\.mmt-doc-hidden \.typing-dot\s*\{\s*animation-play-state:\s*paused\s*!important;\s*\}/);
  assert.match(cssSrc, /\.toast\s*\{[^}]*bottom:\s*84px;/);

  // 5. main.js 自动备份默认内部目录、目录穿越防呆与写入验证
  const origLoad = Module._load;
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_v1335_ud_'));
  let mainMod = null;
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        app: {
          setName: () => {},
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
        shell: { openExternal: () => {}, openPath: async () => '' },
        dialog: { showMessageBox: async () => ({ response: 1 }), showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
        ipcMain: { handle: () => {} },
        net: { fetch: async () => ({ status: 200, ok: true, json: async () => ({ models: [] }) }) },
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
  mainMod = require(MAIN_PATH);

  const defCfg = mainMod.getAutoBackupConfigPayload();
  assert.equal(defCfg.isCustom, false);
  assert.equal(defCfg.dirPath, path.join(tmpUserData, 'backups'));
  assert.equal(mainMod.sanitizeAutoBackupFilename('../evil'), 'evil.json');
  assert.equal(mainMod.sanitizeAutoBackupFilename('..'), 'momotalk_autobackup.json');
  const wr = await mainMod.writeAutoBackupFile('../../../escape_test.json', JSON.stringify({ hello: 'world' }));
  assert.equal(wr.ok, true);
  assert.equal(path.dirname(path.resolve(wr.filePath)), path.resolve(path.join(tmpUserData, 'backups')));
  assert.equal(wr.location, wr.filePath);
  assert.deepEqual(JSON.parse(fs.readFileSync(wr.filePath, 'utf8')), { hello: 'world' });

  // 6. www/index.html & web/web-bridge.js 自动备份控件与底部提示文案
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  assert.match(htmlSrc, /id="auto-backup-dir-box"/);
  assert.match(htmlSrc, /function scheduleAutoBackup\(/);
  assert.ok(htmlSrc.includes('已将备份存至{path}。'));
  const webBridgeSrc = fs.readFileSync(path.join(ROOT, 'web', 'web-bridge.js'), 'utf8');
  assert.match(webBridgeSrc, /window\.mmtBackup\s*=/);

  // 7. v1.33.5 Release 文档规范校验（版本号升级至 v1.34.5 在下方独立用例中校验）
  const v1335Notes = fs.readFileSync(path.join(ROOT, 'docs', 'releases', 'v1.33.5.md'), 'utf8');
  assert.match(v1335Notes, /^## MomoTalk v1\.33\.5/);
  assert.match(v1335Notes, /MomoTalk-1\.33\.5-windows-x64\.exe/);
  assert.match(v1335Notes, /MomoTalk-1\.33\.5-arm64\.dmg/);
  assert.match(v1335Notes, /MomoTalk-1\.33\.5-linux-x64\.AppImage/);
  assert.match(v1335Notes, /MomoTalk-1\.33\.5-android\.apk/);
  assert.match(v1335Notes, /MomoTalk-1\.33\.5-web\.zip/);
  assert.equal(/逆向|解包|拆包|Blue Archive|\bBA\b/i.test(v1335Notes), false);
});

test('v1.34.5 fixes: card edit toggle, cafe EN badge, Gemma/DeepSeek thinking, Ollama start-and-run, remove append-btn, bilingual commands', async () => {
  // 1. 历史 v1.34.5 版本号与 Release Notes 校验（当前版本号已在下方 v1.35.0 独立用例中校验）
  assert.match(PKG_JSON.version, /^1\.(3[4-9]|[4-9]\d)\.\d+$/);
  const pkgLock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  assert.match(pkgLock.version, /^1\.(3[4-9]|[4-9]\d)\.\d+$/);
  assert.match(RUNNING_DATAS.about.version, /^v1\.(3[4-9]|[4-9]\d)\.\d+$/);
  const v1345Notes = fs.readFileSync(path.join(ROOT, 'docs', 'releases', 'v1.34.5.md'), 'utf8');
  assert.match(v1345Notes, /^## MomoTalk v1\.34\.5/);
  assert.match(v1345Notes, /MomoTalk-1\.34\.5-windows-x64\.exe/);
  assert.match(v1345Notes, /MomoTalk-1\.34\.5-web\.zip/);
  assert.equal(/逆向|解包|拆包|Blue Archive|\bBA\b/i.test(v1345Notes), false);

  // 2. 移除聊天输入区右下角「追加」按钮，且 normalizeItem 保留 thinking 字段
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  assert.equal(/<button[^>]*id="append-btn"/.test(htmlSrc), false);
  assert.match(htmlSrc, /const thinking = pickString\(raw\.thinking\);/);

  // 3. 咖啡厅英文模式无残留中文（0 students / 3 items）
  const cafeSrc = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'cafe-engine.js'), 'utf8');
  assert.match(cafeSrc, /unitStudents:\s*' students'/);
  assert.match(cafeSrc, /unitItems:\s*' items'/);

  // 4. 中英双语指令解析（weixin-ilink.js + agent-tools.js）
  const weixinCore = require(path.join(ROOT, 'core', 'weixin-ilink.js'));
  assert.equal(weixinCore.parseWeixinCommand('/menu').type, 'menu');
  assert.equal(weixinCore.parseWeixinCommand('/菜单').type, 'menu');
  assert.equal(weixinCore.parseWeixinCommand('/student:"Arona"').targetName, 'Arona');
  assert.equal(weixinCore.parseWeixinCommand('/学生：“小鸟游星野”').targetName, '小鸟游星野');
  const customEn = weixinCore.parseWeixinCommand('/custom:"Plana"+"Calm assistant of Shittim Chest"');
  assert.equal(customEn.type, 'create_custom_student');
  assert.equal(customEn.name, 'Plana');
  assert.match(customEn.persona, /Shittim Chest/);
  assert.equal(weixinCore.parseWeixinCommand('/students').type, 'list_students');
  assert.equal(weixinCore.parseWeixinCommand('/status').type, 'status');
  const menuTxt = weixinCore.buildCommandMenuText();
  assert.match(menuTxt, /\/menu/);
  assert.match(menuTxt, /\/student:/);
  assert.match(menuTxt, /\/custom:/);

  const agentTools = require(path.join(ROOT, 'core', 'agent-tools.js'));
  assert.equal(agentTools.detectNaturalToolIntent('/draw a blue sky').toolId, 'image_gen');
  assert.equal(agentTools.detectNaturalToolIntent('/画图 一片蔚蓝天空').toolId, 'image_gen');
  assert.equal(agentTools.detectNaturalToolIntent('/translate hello world').toolId, 'translate');
  assert.equal(agentTools.detectNaturalToolIntent('/music lo-fi chill').toolId, 'music_gen');
  assert.equal(agentTools.detectNaturalToolIntent('/音乐 治愈钢琴曲').toolId, 'music_gen');

  // 5. Gemma & DeepSeek 思考过程提取 + 请求参数 + Ollama 唤起并运行按钮
  const env = createDomSandbox('http://127.0.0.1:18086/tok/index.html');
  const { windowObj, doc } = env;
  const moreGen = doc.createElement('div');
  moreGen.id = 'more-general';
  doc.body.appendChild(moreGen);

  const calls = [];
  windowObj.mmtVoiceBridge = {
    request: async (url, opts) => {
      calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      if (url.endsWith('/api/chat')) {
        return {
          status: 200,
          text: JSON.stringify({
            message: {
              thinking: '先思考老师的问题，再保持阿洛娜的元气语气回复。',
              content: '老师早上好呀！今天的日程已经整理好啦～',
            },
          }),
        };
      }
      if (url.includes('api.deepseek.com')) {
        return {
          status: 200,
          text: JSON.stringify({
            choices: [{
              message: {
                reasoning_content: '分析老师提出的问题要点。',
                content: '明白，老师！我马上处理。',
              },
            }],
          }),
        };
      }
      return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'ok' } }] }) };
    },
  };
  let startAndRunArgs = null;
  windowObj.mmtOllama = {
    inspect: async () => ({
      platform: 'win',
      installed: true,
      running: false,
      models: ['gemma4:e4b', 'qwen2.5:7b'],
      baseUrl: 'http://127.0.0.1:11434/v1',
    }),
    startAndRun: async (arg) => {
      startAndRunArgs = arg;
      return { ok: true, model: arg.model, models: ['gemma4:e4b', 'qwen2.5:7b'], baseUrl: 'http://127.0.0.1:11434/v1' };
    },
    onProgress: () => () => {},
  };
  windowObj.mmtSafe = { encrypt: async (s) => 'enc:' + s, decrypt: async (s) => s, storeKey: () => {}, loadKey: async () => '' };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ai-extension.js'), 'utf8'), env.ctx);

  // 5a) Gemma 4 / Ollama thinking via native /api/chat + think:true
  calls.length = 0;
  const gemmaRes = await windowObj.mmtAi.chatCompletionRich(
    [{ role: 'user', content: '早安' }],
    0.7,
    { baseUrl: 'http://127.0.0.1:11434/v1', model: 'gemma4:e4b' }
  );
  assert.equal(gemmaRes.thinking, '先思考老师的问题，再保持阿洛娜的元气语气回复。');
  assert.equal(gemmaRes.text, '老师早上好呀！今天的日程已经整理好啦～');
  const gemmaCall = calls.find((c) => c.url === 'http://127.0.0.1:11434/api/chat');
  assert.ok(gemmaCall, 'Ollama Gemma4 应优先调用原生 /api/chat');
  assert.equal(gemmaCall.body.think, true);

  // 5b) DeepSeek API (deepseek-chat) sends thinking:{type:'enabled'} and parses reasoning_content
  const dsRes = await windowObj.mmtAi.chatCompletionRich(
    [{ role: 'user', content: '帮我安排日程' }],
    0.7,
    { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'sk-test' }
  );
  assert.equal(dsRes.thinking, '分析老师提出的问题要点。');
  assert.equal(dsRes.text, '明白，老师！我马上处理。');
  const dsCall = calls.find((c) => c.url.includes('api.deepseek.com'));
  assert.ok(dsCall);
  assert.deepEqual(dsCall.body.thinking, { type: 'enabled' });

  // 5c) Gemma 4 inline <|channel>thought...<channel|> and <|thought|>...<|thought|> extraction
  const chParsed = windowObj.mmtAi.extractThinkingAndText({
    choices: [{ message: { content: '<|channel>thought\nLet me plan the answer.<channel|>Hello Sensei!' } }],
  });
  assert.equal(chParsed.thinking, 'Let me plan the answer.');
  assert.equal(chParsed.text, 'Hello Sensei!');

  const tokParsed = windowObj.mmtAi.extractThinkingAndText({
    choices: [{ message: { content: '<|thought|>Check schedule first.<|thought|>All clear, Sensei!' } }],
  });
  assert.equal(tokParsed.thinking, 'Check schedule first.');
  assert.equal(tokParsed.text, 'All clear, Sensei!');

  // 5d) Ollama 弹窗检测到本机存在模型但未后台运行时，提供「唤起 Ollama 并运行此模型」按钮并可一键启动
  await windowObj.mmtAi.openOllamaFetchModal(() => {}, doc.createElement('div'));
  const startRunBtn = doc.getElementById('mmto-start-run');
  assert.ok(startRunBtn, '应渲染 #mmto-start-run 唤起并运行按钮');
  assert.match(doc.getElementById('mmto-daemon-state').textContent, /未在后台运行/);
  await startRunBtn.onclick();
  assert.ok(startAndRunArgs && startAndRunArgs.model);
  assert.match(doc.getElementById('mmto-daemon-state').textContent, /后台运行中/);
});

test('v1.35.0 release metadata: version sync, release notes hygiene, and regression suite wiring', () => {
  assert.equal(PKG_JSON.version, '1.35.0');
  const pkgLock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(pkgLock.version, '1.35.0');
  assert.equal(pkgLock.packages && pkgLock.packages[''] && pkgLock.packages[''].version, '1.35.0');
  assert.equal(RUNNING_DATAS.about.version, 'v1.35.0');
  assert.match(PKG_JSON.scripts.test, /optimization-regressions\.test\.js/);

  const v1350Notes = fs.readFileSync(path.join(ROOT, 'docs', 'releases', 'v1.35.0.md'), 'utf8');
  assert.match(v1350Notes, /^## MomoTalk v1\.35\.0/);
  assert.match(v1350Notes, /MomoTalk-1\.35\.0-windows-x64\.exe/);
  assert.match(v1350Notes, /MomoTalk-1\.35\.0-arm64\.dmg/);
  assert.match(v1350Notes, /MomoTalk-1\.35\.0-linux-x64\.AppImage/);
  assert.match(v1350Notes, /MomoTalk-1\.35\.0-web\.zip/);
  assert.equal(/逆向|解包|拆包|Blue Archive|\bBA\b/i.test(v1350Notes), false);
});

test('More keeps search and scroll position across panel changes and separates settings by purpose', () => {
  const { doc, ctx, windowObj } = createDomSandbox();
  const html = fs.readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
  doc.body.innerHTML = html.slice(html.indexOf('<div id="more-page"'), html.indexOf('<div class="modal-overlay"'));
  const get = (id) => doc.getElementById(id);
  const container = doc.querySelector('.more-body');
  const labels = vm.runInContext(LOCALE_SRC.slice(LOCALE_SRC.indexOf('const LOCALES ='), LOCALE_SRC.indexOf('const ADD_LABELS =')) + '\nLOCALES', ctx);
  const words = labels['zh-CN'];
  windowObj.T = (key, vars, fallback) => words[key] || fallback;
  windowObj.updateGeneralUI = windowObj.updateSettingsUI = windowObj.refreshAutoBackupDirUI = () => {};
  vm.runInContext(html.slice(html.indexOf('function filterMoreSettings()'), html.indexOf('function expandStudents(')), ctx);
  for (const locale of ['zh-CN', 'zh-TW', 'en', 'ja']) {
    for (const key of ['generalTitle', 'appearanceTitle', 'playbackTitle', 'cafeTitle', 'dataTitle', 'searchSettings', 'modelsTitle', 'interactionGroup', 'generalDataTitleHint']) {
      assert.ok(labels[locale][key], locale + ' ' + key);
    }
  }
  get('more-search').value = 'AI对话';
  windowObj.filterMoreSettings();
  assert.equal(get('general-entry').closest('section').hidden, false);
  get('more-search').value = 'oLlAmA';
  windowObj.filterMoreSettings();
  assert.equal(get('general-entry').closest('section').hidden, false);
  assert.equal(get('appearance-entry').closest('section').hidden, true);
  get('more-search').value = 'no-match-123';
  windowObj.filterMoreSettings();
  assert.equal(get('more-empty').hidden, false);
  get('more-search').value = '备份';
  windowObj.filterMoreSettings();
  assert.equal(get('more-empty').hidden, true);
  container.scrollTop = 222;
  windowObj.openMoreSection('data');
  assert.equal(container.scrollTop, 0);
  assert.ok(get('more-data').classList.contains('active'));
  assert.equal(get('auto-backup-switch').closest('.more-panel').id, 'more-data');
  assert.equal(get('btn-clear-local-data').closest('.more-panel').id, 'more-storage');
  assert.equal(get('anim-time-input').closest('.more-panel').id, 'more-playback');
  windowObj.openMoreSection('missing');
  assert.ok(get('more-data').classList.contains('active'));
  windowObj.backToMoreMain();
  assert.equal(get('more-search').value, '备份');
  assert.equal(container.scrollTop, 222);
  assert.ok(get('more-main').classList.contains('active'));
});

test('More subpages restore navigation and release transient content without closing the host', () => {
  const { doc, ctx, windowObj } = createDomSandbox();
  const html = fs.readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
  doc.body.innerHTML = html.slice(html.indexOf('<div id="more-page"'), html.indexOf('<div class="modal-overlay"'));
  windowObj.T = (key, vars, fallback) => fallback;
  vm.runInContext(html.slice(html.indexOf('function filterMoreSettings()'), html.indexOf('function expandStudents(')), ctx);
  const body = doc.querySelector('.more-body');
  const nav = doc.querySelector('.bottom-nav');
  const get = id => doc.getElementById(id);
  body.scrollTop = 198;
  get('more-search').value = 'AI';
  for (const name of ['picker', 'toolbox', 'weixin', 'deploy', 'donate']) {
    let releases = 0;
    const page = get('more-' + name);
    windowObj.openMoreSubpage(name, name, target => {
      assert.equal(target, page);
      target.textContent = 'Test';
      target.onMoreLeave = () => releases++;
    });
    assert.ok(page.classList.contains('active'));
    assert.equal(get('more-header-title').textContent, name);
    assert.ok(nav.classList.contains('hidden'));
    assert.equal(body.scrollTop, 0);
    windowObj.backToMoreMain();
    assert.equal(releases, 1);
    assert.equal(page.textContent, '');
    assert.ok(!nav.classList.contains('hidden'));
    assert.equal(body.scrollTop, 198);
    assert.equal(get('more-search').value, 'AI');
  }
});

test('More mounts extension actions once, without a quick chat button in the list header', () => {
  const { doc, ctx, windowObj } = createDomSandbox();
  const html = fs.readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
  doc.body.innerHTML = html.slice(html.indexOf('<div id="more-page"'), html.indexOf('<div class="modal-overlay"'));
  windowObj.__MMT_LOCALE = 'zh-CN';
  windowObj.mmtShell = { isAlwaysOnTop: async () => false };
  const get = (id) => doc.getElementById(id);
  for (const item of doc.querySelectorAll('.more-list-item')) {
    item.insertAdjacentHTML = () => {};
  }
  vm.runInContext(LOCALE_SRC, ctx);
  for (const [item, host] of Object.entries({
    'more-add-entry': 'more-chat-list', 'more-import-entry': 'more-data-actions',
    'opt-backup-item': 'more-data-actions', 'opt-guide-item': 'more-help-list',
    'opt-demo-item': 'more-playback-options', 'opt-clear-item': 'more-clear-all',
    'mmt-more-options': 'more-appearance',
  })) {
    assert.equal(doc.querySelectorAll('#' + item).length, 1);
    assert.equal(get(item).parentElement.id, host);
  }
  const agent = fs.readFileSync(path.join(ROOT, 'agent-extension.js'), 'utf8');
  assert.doesNotMatch(agent, /mmt-quickchat-btn/);
  assert.match(agent, /toolId === 'quick_chat'/);
});

test('Settings tools restore the calling page and release event handlers on nested back and reset', () => {
  const { doc, ctx, windowObj } = createDomSandbox();
  doc.body.innerHTML = `<div id="more-page" class="active">
    <button id="more-back-btn"></button><div id="more-header-title">Tools</div>
    <div class="more-body"><div id="more-toolbox" class="more-panel active"></div></div>
  </div>`;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'www/resources/settings.js'), 'utf8'), ctx);
  const settings = windowObj.mmtSettings;
  const body = doc.querySelector('.more-body');
  const title = doc.getElementById('more-header-title');
  const released = [];
  function open(name) {
    const tool = doc.createElement('div');
    tool._close = () => { released.push(name); tool.remove(); };
    assert.equal(settings.mountTool(tool, name), true);
    assert.equal(title.textContent, name);
    assert.equal(body.scrollTop, 0);
    return tool;
  }
  body.scrollTop = 230;
  const first = open('First');
  body.scrollTop = 52;
  open('Second');
  assert.equal(settings.back(), true);
  assert.equal(body.scrollTop, 52);
  assert.ok(first.classList.contains('settings-current'));
  assert.equal(title.textContent, 'First');
  settings.reset();
  assert.equal(body.scrollTop, 230);
  assert.equal(title.textContent, 'Tools');
  assert.deepEqual(released, ['Second', 'First']);
  assert.equal(settings.back(), false);
});
