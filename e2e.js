/*!
 * ForJiang · MomoTalk 桌面版
 * 端到端验证脚本：mock LLM 闭环、语音/AI 面板检查
 *
 * Author: ForJiang <https://forjiang.github.io>
 * Copyright (c) 2026 ForJiang. Released under the GPL-3.0-or-later.
 */

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { app, BrowserWindow, ipcMain, net, safeStorage } = require('electron');

const E2E_TOKEN = crypto.randomBytes(16).toString('hex');
const REAL_OLLAMA = process.argv.includes('--real-ollama');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makeTestPngBase64(w = 16, h = 16) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((1 + w * 4) * h, 0xff);
  for (let y = 0; y < h; y++) raw[y * (1 + w * 4)] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

const safeAvail = async () => (safeStorage.isAsyncEncryptionAvailable
  ? await safeStorage.isAsyncEncryptionAvailable()
  : safeStorage.isEncryptionAvailable());
const IMG_DIR = path.join(os.tmpdir(), 'mmt_e2e_images_' + process.pid);
fs.mkdirSync(IMG_DIR, { recursive: true });
function cleanupImgDir() {
  try { fs.rmSync(IMG_DIR, { recursive: true, force: true }); } catch {}
}
let e2ePort = 0;
ipcMain.handle('mmt-images:list', () => {
  try {
    return fs.readdirSync(IMG_DIR)
      .filter((f) => /^[A-Za-z0-9._-]+\.(png|jpe?g|gif|webp)$/i.test(f))
      .map((f) => {
        let mtime = 0;
        try { mtime = fs.statSync(path.join(IMG_DIR, f)).mtimeMs; } catch {}
        return { name: f, url: 'http://127.0.0.1:' + e2ePort + '/' + E2E_TOKEN + '/u/' + f, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 12);
  } catch { return []; }
});
ipcMain.handle('mmt-shell:is-always-on-top', () => {
  const w = BrowserWindow.getAllWindows()[0];
  return w ? w.isAlwaysOnTop() : false;
});
ipcMain.handle('mmt-shell:set-always-on-top', (e, flag) => {
  const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
  if (w) w.setAlwaysOnTop(!!flag, 'floating');
  return !!flag;
});
ipcMain.handle('mmt-shell:deploy-guide', () => ({ ok: true }));

ipcMain.handle('mmt-images:save', (_e, dataUrl) => {
  try {
    const m = /^data:image\/(png|jpeg|jpg|gif|webp);base64,(.+)$/.exec(String(dataUrl));
    if (!m) return null;
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const name = 'img-' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.' + ext;
    fs.writeFileSync(path.join(IMG_DIR, name), Buffer.from(m[2], 'base64'));
    return 'http://127.0.0.1:' + e2ePort + '/' + E2E_TOKEN + '/u/' + name;
  } catch { return null; }
});

ipcMain.handle('mmt-safe:encrypt', async (_e, plain) => {
  try {
    if (!(await safeAvail())) return '';
    const buf = safeStorage.encryptStringAsync
      ? await safeStorage.encryptStringAsync(String(plain))
      : safeStorage.encryptString(String(plain));
    return buf.toString('base64');
  } catch { return ''; }
});
ipcMain.handle('mmt-safe:decrypt', async (_e, b64) => {
  try {
    if (!(await safeAvail())) return '';
    const out = safeStorage.decryptStringAsync
      ? await safeStorage.decryptStringAsync(Buffer.from(String(b64), 'base64'))
      : safeStorage.decryptString(Buffer.from(String(b64), 'base64'));
    if (typeof out === 'string') return out;
    if (out && out.result != null) return String(out.result); // Electron 45+: { shouldReEncrypt, result }
    return String(out);
  } catch { return ''; }
});

// 与 main.js 相同的代理处理器：AI/语音请求经主进程转发
ipcMain.handle('mmt-voice:request', async (_e, { url, opts = {} }) => {
  try {
    const r = await net.fetch(url, {
      method: opts.method || 'GET',
      headers: opts.headers,
      body: opts.body,
      signal: opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined,
    });
    const mime = r.headers.get('content-type') || '';
    if (/audio|octet-stream/.test(mime)) {
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, mime, b64: buf.toString('base64') };
    }
    return { status: r.status, mime, text: await r.text() };
  } catch (e) {
    return { status: 0, error: String(e.message || e) };
  }
});

const WWW_ROOT = path.join(__dirname, 'www');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      const prefix = '/' + E2E_TOKEN;
      if (rawPath !== prefix && !rawPath.startsWith(prefix + '/')) {
        res.writeHead(403); res.end(); return;
      }
      const urlPath = rawPath.slice(prefix.length) || '/';
      if (urlPath.startsWith('/u/')) {
        const fname = urlPath.slice(3);
        if (!/^[A-Za-z0-9._-]+\.(png|jpe?g|gif|webp)$/i.test(fname)) { res.writeHead(403); res.end(); return; }
        const p = path.join(IMG_DIR, fname);
        if (fs.existsSync(p)) {
          res.writeHead(200, { 'Content-Type': MIME[path.extname(fname).toLowerCase()] || 'image/png' });
          fs.createReadStream(p).pipe(res); return;
        }
      }
      if (urlPath.startsWith('/__fj/')) {
        const fjMap = {
          '/__fj/avatar.jpg': { rel: ['build', 'forjiang-avatar.jpg'], mime: 'image/jpeg' },
          '/__fj/forjiang-donate-wechat.jpg': { rel: ['build', 'forjiang-donate-wechat.jpg'], mime: 'image/jpeg' },
          '/__fj/shiroya-avatar.jpg': { rel: ['build', 'contributors', 'shiroya', 'avatar.jpg'], mime: 'image/jpeg' },
          '/__fj/shiroya-wechat.jpg': { rel: ['build', 'contributors', 'shiroya', 'wechat-qr.jpg'], mime: 'image/jpeg' },
          '/__fj/shiroya-donate-alipay.jpg': { rel: ['build', 'contributors', 'shiroya', 'donate-alipay.jpg'], mime: 'image/jpeg' },
          '/__fj/shiroya-donate-wechat.png': { rel: ['build', 'contributors', 'shiroya', 'donate-wechat.png'], mime: 'image/png' },
        };
        const hit = Object.prototype.hasOwnProperty.call(fjMap, urlPath) ? fjMap[urlPath] : null;
        if (hit) {
          const p = path.join(__dirname, ...hit.rel);
          if (fs.existsSync(p)) { res.writeHead(200, { 'Content-Type': hit.mime }); fs.createReadStream(p).pipe(res); return; }
        }
        res.writeHead(404); res.end(); return;
      }
      let filePath = path.normalize(path.join(WWW_ROOT, urlPath));
      if (!filePath.startsWith(WWW_ROOT + path.sep) && filePath !== WWW_ROOT) { res.writeHead(403); res.end(); return; }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => { e2ePort = server.address().port; resolve(server); });
  });
}

// 本地 mock OpenAI 兼容服务：验证 AI 自动回信闭环
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.includes('/chat/completions')) {
      let sys = '';
      try { sys = JSON.parse(body).messages[0].content || ''; } catch {}
      const reply = sys.includes('发送图片')
        ? '给你看张有趣的图\n[图:1]'
        : 'MOCK:' + sys.slice(0, 90);
      res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
    } else {
      res.end(JSON.stringify({ data: [{ id: 'mock-1' }, { id: 'mock-2' }] }));
    }
  });
});

const tmp = os.tmpdir();
const fail = (msg) => { console.error('E2E_FAIL ' + msg); cleanupImgDir(); try { mock.close(); } catch {} app.exit(1); };

app.whenReady().then(async () => {
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockPort = mock.address().port;
  const server = await startStaticServer();
  const port = server.address().port;
  const win = new BrowserWindow({
    width: 430, height: 880, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  const localeSrc = fs.readFileSync(path.join(__dirname, 'mmt-locale.js'), 'utf8');
  const voiceSrc = fs.readFileSync(path.join(__dirname, 'voice-extension.js'), 'utf8');
  const aiSrc = fs.readFileSync(path.join(__dirname, 'ai-extension.js'), 'utf8');
  const featSrc = fs.readFileSync(path.join(__dirname, 'mmt-features.js'), 'utf8');
  win.webContents.on('dom-ready', async () => {
    const fj = { name: 'ForJiang', avatar: '/' + E2E_TOKEN + '/__fj/avatar.jpg', url: 'https://forjiang.github.io',
      version: 'ForJiang · v-test',
      contact: { email: 'jianghaoda.1@outlook.com', site: 'https://forjiang.github.io', bilibili: 'https://b23.tv/edD6tm9' },
      contributors: [{
        id: 'shiroya',
        name: '星野白夜',
        avatar: '/' + E2E_TOKEN + '/__fj/shiroya-avatar.jpg',
        contact: {
          site: 'https://hoshinoshiroya.uk',
          github: 'https://github.com/hoshinohatsuka',
          wechatQr: '/' + E2E_TOKEN + '/__fj/shiroya-wechat.jpg',
        },
      }] };
    const preBoot = `window.__MMT_LOCALE = 'zh-CN'; window.__MMT_FJ = ${JSON.stringify(fj)};`;
    for (const s of [preBoot, localeSrc, voiceSrc, aiSrc, featSrc]) {
      if (s) { try { await win.webContents.executeJavaScript(s); } catch {} }
    }
  });
  const timer = setTimeout(() => fail('timeout'), 300000);
  win.webContents.on('did-fail-load', (_e, c, d) => { clearTimeout(timer); fail(c + ' ' + d); });
  win.webContents.on('did-finish-load', async () => {
    try {
      const shot = async (name) => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(tmp, name), img.toPNG());
      };
      // Token 守卫断言：无 token 访问静态服务必须返回 403
      const unauthStatus = await new Promise((resolve) => {
        http.get(`http://127.0.0.1:${port}/index.html`, (r) => { r.resume(); resolve(r.statusCode); }).on('error', () => resolve(0));
      });
      console.error('MARK initial-wait'); await win.webContents.executeJavaScript(`new Promise((r) => setTimeout(r, 2000))`);
      const voiceBtn = await win.webContents.executeJavaScript(`window.__mmtVoiceLoaded === true && !!document.getElementById('mmtv-engine')`);

      console.error('MARK r1-add-student'); const r1 = await win.webContents.executeJavaScript(`
        (async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          if (typeof switchToMore === 'function') switchToMore();
          await wait(400);
          document.getElementById('more-add-entry').click();
          await wait(600);
          const first = document.querySelector('.picker-item:not(.added)');
          if (!first) return { added: false };
          const name = first.querySelector('.picker-name').textContent;
          first.click();
          await wait(400);
          document.querySelector('.modal-actions button, .modal-overlay .modal-actions button, .picker-done, [class*="done"]')?.click();
          document.querySelector('.modal-overlay')?.click();
          await wait(400);
          return { added: true, name };
        })()
      `);
      await shot('momotalk_e2e_list.png');

      console.error('MARK r2-chat-voice'); const r2 = await win.webContents.executeJavaScript(`
        (async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const item = document.querySelector('.contact-item');
          if (!item) return { opened: false };
          item.click();
          await wait(800);
          const input = document.getElementById('chat-input');
          input.value = '语音功能测试消息，你好呀！';
          Object.assign(window.mmtAi.settings, {
            enabled: true, baseUrl: 'http://127.0.0.1:${mockPort}/v1', model: 'mock-chat',
            temperature: 0,
            visOn: false,
          });
          const st = window.__mmtChatState();
          localStorage.setItem('mmt_ai_persona_v1', JSON.stringify({ [st.id]: 'PERSONA-MARKER. You are a mock student.' }));
          if (${REAL_OLLAMA ? 'true' : 'false'}) {
            for (let w = 0; w < 50; w++) {
              try {
                const res = await window.mmtVoiceBridge.request('http://127.0.0.1:11434/api/ps', { method: 'GET', timeoutMs: 3000 });
                if (res.text && res.text.includes('7b')) break;
              } catch {}
              await wait(1000);
            }
          }
          const resolvedHoshinoSwim = window.mmtAi.resolvePersonaBase ? window.mmtAi.resolvePersonaBase({ id: '__none__', nameCn: '小鸟游星野（泳装）', name: '小鸟游星野（泳装）' }) : null;
          sendMessage();
          let aiReply = null;
          let sayBtns = 0;
          for (let i = 0; i < 60; i++) {
            await wait(500);
            const rows = [...document.querySelectorAll('.msg-box.student .msg-bubble')];
            const hit = rows.find((b) => b.textContent.includes('MOCK:PERSONA-MARKER') || b.textContent.includes('给你看张有趣的图'));
            if (hit && aiReply === null) aiReply = hit.textContent.trim();
            sayBtns = document.querySelectorAll('.mmt-say').length;
            if (aiReply && sayBtns >= 1) break;
          }
          return {
            opened: document.getElementById('chat-page').style.display !== 'none',
            name: document.getElementById('chat-header-name').textContent,
            stateNameNonEmpty: !!(st && st.name),
            swimBuiltinMatched: !!(resolvedHoshinoSwim && resolvedHoshinoSwim.source === 'builtin' && resolvedHoshinoSwim.text.includes('阿拜多斯')),
            tempZeroPreserved: window.mmtAi.settings.temperature === 0,
            sayBtns,
            aiReply,
            toast: document.querySelector('.mmt-ai-toast') ? document.querySelector('.mmt-ai-toast').textContent : '',
            msgs: window.__mmtChatState() ? window.__mmtChatState().history.map(m => m.role + ':' + m.text.slice(0, 22)) : [],
          };
        })()
      `);
      await shot('momotalk_e2e_chat.png');

      console.error('MARK r3-more-page'); const r3 = await win.webContents.executeJavaScript(`
        (async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          if (typeof closeChat === 'function') closeChat();
          await wait(300);
          if (typeof switchToMore === 'function') switchToMore();
          await wait(500);
          const moreVisible = document.getElementById('more-page').classList.contains('active') ||
                              document.getElementById('more-page').style.display !== 'none';
          const hasEntries = !!document.getElementById('students-entry') && !!document.getElementById('general-entry');
          return { moreVisible, hasEntries };
        })()
      `);
      await shot('momotalk_e2e_more.png');

      console.error('MARK r4-voice-panel'); const r4 = await win.webContents.executeJavaScript(`
        (async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          openMoreSection('students');
          await wait(500);
          const voiceOpen = document.getElementById('more-students').classList.contains('active') && !!document.getElementById('mmtv-engine');
          const nativeCustomKept = !!document.getElementById('custom-student-name');
          return { voicePanelOpen: voiceOpen, nativeCustomKept };
        })()
      `);
      if (r4.voicePanelOpen) await shot('momotalk_e2e_students.png');
      console.error('MARK vm-voicemap'); const vm = await win.webContents.executeJavaScript(`(async () => {
        await new Promise((r) => setTimeout(r, 400));
        return {
          rows: document.querySelectorAll('#mmtv-voicemap .vmap-row').length,
          v1: window.mmtVoice.voiceFor('小明'),
          v2: window.mmtVoice.voiceFor('小花'),
        };
      })()`);
      console.error('MARK aiOpen'); const aiPanelRes = await win.webContents.executeJavaScript(`(async () => {
        openMoreSection('general');
        await new Promise((r) => setTimeout(r, 500));
        return {
          aiOpen: document.getElementById('more-general').classList.contains('active') && !!document.getElementById('mmta-url'),
          nativeBackupKept: !!document.getElementById('auto-backup-switch'),
        };
      })()`);
      const aiOpen = aiPanelRes.aiOpen;
      if (aiOpen) await shot('momotalk_e2e_ai.png');

      const samplePngB64 = makeTestPngBase64(16, 16);
      console.error('MARK imgReply');
      const imgReply = await win.webContents.executeJavaScript(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        Object.assign(window.mmtAi.settings, { enabled: true, baseUrl: 'http://127.0.0.1:${mockPort}/v1', model: 'mock-chat', visOn: false });
        const b64 = ${JSON.stringify(samplePngB64)};
        const url = await window.mmtImages.save('data:image/png;base64,' + b64);
        if (!url) return { ok: false, why: 'seed save failed' };
        switchToList(); await wait(300);
        const it = document.querySelector('.contact-item'); if (!it) return { ok: false, why: 'no contact' };
        it.click(); await wait(500);
        const i = document.getElementById('chat-input'); i.value = '发张图给我看看';
        window.sendMessage();
        let img = null, txt = null;
        for (let k = 0; k < 30; k++) {
          await wait(500);
          img = document.querySelector('.msg-image[src="' + url + '"]');
          const bubbles = [...document.querySelectorAll('.msg-box.student .msg-bubble')].filter(b => !b.classList.contains('mmt-typing'));
          txt = bubbles.some(b => b.textContent.includes('给你看张有趣的图'));
          if (img && txt) break;
        }
        const detail = {
          msgs: window.__mmtChatState().history.map(m => m.role + ':' + m.text.slice(0, 24)),
          toast: document.querySelector('.mmt-ai-toast') ? document.querySelector('.mmt-ai-toast').textContent : '',
          imgCount: document.querySelectorAll('.msg-image').length,
          listRaw: await window.mmtImages.list(),
          enabledNow: window.mmtAi.settings.enabled,
        };
        return { ok: !!img && txt, imgRendered: !!img, textPart: txt, detail };
      })()`);
      const avatarGen = await win.webContents.executeJavaScript(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        switchToList(); await wait(300);
        const it = document.querySelector('.contact-item'); if (!it) return { ok: false, why: 'no contact' };
        it.click(); await wait(600);
        const st0 = window.__mmtChatState(); const n0 = st0 ? st0.count : 0;
        document.getElementById('chat-header-avatar').click();
        let replied = null;
        for (let i = 0; i < 30; i++) {
          await wait(500);
          const st1 = window.__mmtChatState();
          if (st1 && st1.count > n0) {
            const hist = st1.history;
            replied = (hist[hist.length-1] || {}).text ? hist[hist.length-1].text.trim().slice(0, 40) : 'added';
            break;
          }
        }
        return { ok: !!replied, reply: replied };
      })()`);

      const r5 = await win.webContents.executeJavaScript(`
        (async () => {
          const enc = await window.mmtSafe.encrypt('secret-test-123');
          const dec = enc ? await window.mmtSafe.decrypt(enc) : '';
          return { hasEnc: !!enc, roundtrip: dec === 'secret-test-123' };
        })()
      `);
      clearTimeout(timer);
      cleanupImgDir();
      try { mock.close(); server.close(); } catch {}
      const ok = unauthStatus === 403 && voiceBtn && r1.added && r2.opened && r2.stateNameNonEmpty && r2.swimBuiltinMatched && r2.tempZeroPreserved && r2.sayBtns >= 1 && r3.moreVisible && r2.aiReply;
      const okAll = ok && r3.hasEntries && r4.voicePanelOpen && r4.nativeCustomKept && aiOpen && aiPanelRes.nativeBackupKept && r5.hasEnc && r5.roundtrip && vm.rows >= 1 && avatarGen.ok === true && imgReply.ok === true;
      if (okAll) { console.log('E2E_OK ' + JSON.stringify({ unauthStatus, entries: r3, voice: r4, aiPanel: aiPanelRes, safe: r5, voiceMap: vm, avatarGen, imgReply })); app.exit(0); }
      else fail(JSON.stringify({ unauthStatus, voiceBtn, add: r1, chat: r2, more: r3, voicePanel: r4, aiPanel: aiPanelRes, safe: r5, vm, avatarGen, imgReply }));
    } catch (err) { clearTimeout(timer); fail(String(err)); }
  });
  win.loadURL(`http://127.0.0.1:${port}/${E2E_TOKEN}/index.html`);
});

app.on('will-quit', cleanupImgDir);
app.on('window-all-closed', () => app.exit(0));
