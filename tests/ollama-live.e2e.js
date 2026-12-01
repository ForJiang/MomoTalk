/*!
 * Live Electron E2E test against the REAL locally installed Ollama service.
 * Exercises tutorial rendering, auto-model detection, connection test,
 * multi-turn chat, and avatar regeneration with an isolated temp userData dir.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const TEMP_USER_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_ollama_e2e_'));
const { app, BrowserWindow, ipcMain, net, safeStorage } = require('electron');
app.setPath('userData', TEMP_USER_DATA);

const ROOT = path.resolve(__dirname, '..');
const WWW_ROOT = path.join(ROOT, 'www');
const TOKEN = crypto.randomBytes(16).toString('hex');
const BASE = '/' + TOKEN;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

let server = null;
let spawnedOllama = null;
function cleanup() {
  try { if (server) server.close(); } catch {}
  try { if (spawnedOllama) spawnedOllama.kill(); } catch {}
  try { fs.rmSync(TEMP_USER_DATA, { recursive: true, force: true }); } catch {}
}
function fail(msg) {
  console.error('OLLAMA_LIVE_E2E_FAIL ' + msg);
  cleanup();
  app.exit(1);
}

ipcMain.handle('mmt-images:list', () => []);
ipcMain.handle('mmt-images:save', () => null);
ipcMain.handle('mmt-shell:set-locale', () => true);
ipcMain.handle('mmt-shell:deploy-guide', () => true);
ipcMain.handle('mmt-shell:is-always-on-top', () => false);
ipcMain.handle('mmt-shell:set-always-on-top', (_e, flag) => !!flag);
ipcMain.handle('mmt-data:backup', () => true);
ipcMain.handle('mmt-data:clear-all', () => false);
ipcMain.handle('mmt-tts:base', () => null);
ipcMain.handle('mmt-safe:encrypt', (_e, s) => {
  try { return safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(String(s)).toString('base64') : ''; } catch { return ''; }
});
ipcMain.handle('mmt-safe:decrypt', (_e, b) => {
  try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(String(b), 'base64')) : ''; } catch { return ''; }
});
ipcMain.handle('mmt-voice:request', async (_e, { url, opts = {} }) => {
  try {
    const r = await net.fetch(url, {
      method: opts.method || 'GET',
      headers: opts.headers,
      body: opts.body,
      signal: opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined,
    });
    const mime = r.headers.get('content-type') || '';
    if (/audio|octet-stream/i.test(mime)) {
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, mime, b64: buf.toString('base64') };
    }
    return { status: r.status, mime, text: await r.text() };
  } catch (e) {
    return { status: 0, error: String(e && e.message || e) };
  }
});

function startServer() {
  const localeSrc = fs.readFileSync(path.join(ROOT, 'mmt-locale.js'), 'utf8');
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const rawPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (rawPath !== BASE && !rawPath.startsWith(BASE + '/')) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      const urlPath = rawPath.slice(BASE.length) || '/';
      if (urlPath === '/__fj/avatar.jpg') {
        const p = path.join(ROOT, 'build', 'forjiang-avatar.jpg');
        if (fs.existsSync(p)) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); fs.createReadStream(p).pipe(res); return; }
      }
      let filePath = path.normalize(path.join(WWW_ROOT, urlPath === '/' ? 'index.html' : urlPath));
      if (!filePath.startsWith(WWW_ROOT + path.sep) && filePath !== WWW_ROOT) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not Found'); return; }
        const ext = path.extname(filePath).toLowerCase();
        if (ext === '.html') {
          let html = data.toString('utf8');
          const fj = { name: 'ForJiang', avatar: BASE + '/__fj/avatar.jpg', url: 'https://forjiang.github.io', version: 'ForJiang · live-ollama' };
          const inject = `<script>window.__MMT_LOCALE="zh-CN";window.__MMT_FJ=${JSON.stringify(fj)};</script><script>${localeSrc}</script>`;
          html = html.replace(/<head([^>]*)>/i, () => `<head$1>${inject}`);
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(html);
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

app.whenReady().then(async () => {
  // 若本机 Ollama 未启动，按与 main.js 一致的隐藏伪控制台参数拉起，验证全程零 CMD 弹窗
  try {
    const vResp = await net.fetch('http://127.0.0.1:11434/api/version', { signal: AbortSignal.timeout(2000) });
    if (!vResp.ok) throw new Error('not up');
  } catch {
    const candidates = process.platform === 'win32' ? [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'),
      path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Ollama', 'ollama.exe'),
      'C:\\Program Files\\Ollama\\ollama.exe',
    ] : ['/opt/homebrew/bin/ollama', '/usr/local/bin/ollama'];
    const bin = candidates.find((p) => p && fs.existsSync(p));
    if (bin) {
      spawnedOllama = require('node:child_process').spawn(bin, ['serve'], {
        detached: process.platform !== 'win32',
        stdio: 'ignore',
        windowsHide: true,
      });
      spawnedOllama.on('error', () => {});
      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, 400));
        try {
          const r = await net.fetch('http://127.0.0.1:11434/api/version', { signal: AbortSignal.timeout(1000) });
          if (r.ok) break;
        } catch {}
      }
    }
  }

  // 先确认本机 Ollama 服务确实在线
  try {
    const tagsResp = await net.fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(4000) });
    if (!tagsResp.ok) throw new Error('HTTP ' + tagsResp.status);
    const tagsData = await tagsResp.json();
    const models = (tagsData.models || []).map((m) => m.name || m.model);
    if (!models.length) throw new Error('No Ollama models installed locally');
    console.log('OLLAMA_INSTALLED_MODELS=' + JSON.stringify(models));
  } catch (err) {
    fail('Ollama unreachable before test: ' + String(err));
    return;
  }

  server = await startServer();
  const port = server.address().port;
  const win = new BrowserWindow({
    width: 430,
    height: 880,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(ROOT, 'preload.js'),
    },
  });

  const voiceSrc = fs.readFileSync(path.join(ROOT, 'voice-extension.js'), 'utf8');
  const aiSrc = fs.readFileSync(path.join(ROOT, 'ai-extension.js'), 'utf8');
  const featSrc = fs.readFileSync(path.join(ROOT, 'mmt-features.js'), 'utf8');
  const pageErrors = [];
  win.webContents.on('console-message', (ev) => {
    const level = ev && typeof ev === 'object' && 'level' in ev ? ev.level : 0;
    const msg = ev && typeof ev === 'object' && 'message' in ev ? ev.message : '';
    if (level >= 3 && msg) pageErrors.push(msg);
  });
  win.webContents.on('render-process-gone', (_e, details) => fail('renderer gone: ' + JSON.stringify(details)));

  const timer = setTimeout(() => fail('timeout (240s)'), 240000);
  win.webContents.on('dom-ready', async () => {
    for (const s of [voiceSrc, aiSrc, featSrc]) {
      try { await win.webContents.executeJavaScript(s); } catch (e) { pageErrors.push(String(e)); }
    }
  });
  win.webContents.on('did-fail-load', (_e, c, d) => { clearTimeout(timer); fail(c + ' ' + d); });

  win.webContents.on('did-finish-load', async () => {
    try {
      // 出厂全新状态：清空本地存储后验证默认值 + 自动适配本机已安装模型
      const res = await win.webContents.executeJavaScript(`
        (async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          await wait(2500);

          // 1. 验证更多 -> 教程里的 Ollama 下载与远程拉取说明
          if (typeof switchToMore === 'function') switchToMore();
          await wait(300);
          if (typeof openMoreSection === 'function') openMoreSection('tutorial');
          await wait(500);
          const guide = document.getElementById('mmt-tutorial-guide');
          const guideHtml = guide ? guide.innerHTML : '';
          const tutorialOk = !!guide && guideHtml.includes('https://ollama.com/download') && guideHtml.includes('ollama pull qwen2.5:7b') && guideHtml.includes('ollama pull qwen2.5:1.5b');

          // 2. 验证更多 -> 通用设置 自动探测本地模型 + 下拉框不隐藏
          if (typeof openMoreSection === 'function') openMoreSection('general');
          let autoDetectedModel = '';
          let selVisible = false;
          for (let i = 0; i < 20; i++) {
            await wait(300);
            const sel = document.getElementById('mmta-model-sel');
            autoDetectedModel = window.mmtAi.settings.model;
            selVisible = !!sel && !sel.classList.contains('mmt-hide') && sel.value === autoDetectedModel;
            if (autoDetectedModel && autoDetectedModel !== 'qwen2.5:7b' && selVisible) break;
          }

          // 3. 点击「测试连接」按钮验证本地 Ollama 对话连通性
          document.getElementById('mmta-test').click();
          let testStatus = '';
          for (let i = 0; i < 120; i++) {
            await wait(500);
            const s = document.getElementById('mmta-status').textContent || '';
            if (s && s !== '…' && !s.startsWith('本机未安装')) { testStatus = s; break; }
          }
          const testOk = testStatus.startsWith('连接成功：') && testStatus.length > 5;

          // 4. 关闭「看图」仅针对无 qwen2.5vl:3b 时的纯文字聊天；若列表为空则通过 + 添加学生选中第一位学生（小鸟游星野）并进入对话
          Object.assign(window.mmtAi.settings, { enabled: true, visOn: false });
          if (typeof switchToList === 'function') switchToList();
          await wait(300);
          if (!document.querySelector('.contact-item')) {
            if (typeof switchToMore === 'function') switchToMore();
            await wait(300);
            document.getElementById('more-add-entry')?.click();
            await wait(600);
            const targetItem = [...document.querySelectorAll('.picker-item:not(.added)')]
              .find((el) => (el.querySelector('.picker-name')?.textContent || '').includes('星野'))
              || document.querySelector('.picker-item:not(.added)');
            if (targetItem) targetItem.click();
            await wait(300);
            document.querySelector('.modal-actions button, .modal-overlay .modal-actions button, .picker-done, [class*="done"]')?.click();
            document.querySelector('.modal-overlay')?.click();
            await wait(400);
            if (typeof switchToList === 'function') switchToList();
            await wait(300);
          }
          const firstContact = document.querySelector('.contact-item');
          if (!firstContact) return { ok: false, why: 'no contact' };
          firstContact.click();
          await wait(600);

          const sendAndWaitReply = async (msg) => {
            const st0 = window.__mmtChatState();
            const count0 = st0.count;
            const input = document.getElementById('chat-input');
            input.value = msg;
            window.sendMessage();
            for (let i = 0; i < 180; i++) {
              await wait(500);
              const st1 = window.__mmtChatState();
              const typing = document.querySelector('.mmt-typing-row');
              const errToast = document.querySelector('.mmt-ai-toast');
              if (errToast && errToast.style.background.includes('217, 83, 79')) {
                return { ok: false, error: errToast.textContent };
              }
              if (st1.count > count0 + 1 && !typing) {
                const last = st1.history[st1.history.length - 1];
                if (last && last.role === 'student' && last.text.trim()) {
                  return { ok: true, reply: last.text.trim(), count: st1.count };
                }
              }
            }
            return { ok: false, error: 'timeout waiting reply' };
          };

          const turn1 = await sendAndWaitReply('你好！请用一句话和我打个招呼吧。');
          const turn2 = turn1.ok ? await sendAndWaitReply('你现在困不困呀？') : { ok: false, error: 'skipped' };

          // 5. 点击顶部头像再次触发本地 Ollama 生成回复
          let regen = { ok: false };
          if (turn2.ok) {
            const cBefore = window.__mmtChatState().count;
            document.getElementById('chat-header-avatar').click();
            for (let i = 0; i < 180; i++) {
              await wait(500);
              const stNow = window.__mmtChatState();
              if (stNow.count > cBefore && !document.querySelector('.mmt-typing-row')) {
                regen = { ok: true, reply: stNow.history[stNow.history.length - 1].text.trim() };
                break;
              }
            }
          }

          return {
            ok: tutorialOk && selVisible && testOk && turn1.ok && turn2.ok && regen.ok,
            tutorialOk,
            autoDetectedModel,
            selVisible,
            testStatus,
            turn1,
            turn2,
            regen,
            studentName: window.__mmtChatState().name,
          };
        })()
      `);
      clearTimeout(timer);
      if (!res.ok || pageErrors.length) {
        fail(JSON.stringify({ res, pageErrors }));
        return;
      }
      console.log('OLLAMA_LIVE_E2E_OK ' + JSON.stringify(res));
      cleanup();
      app.exit(0);
    } catch (e) {
      clearTimeout(timer);
      fail(String(e));
    }
  });

  win.loadURL(`http://127.0.0.1:${port}${BASE}/index.html`);
});

app.on('will-quit', cleanup);
app.on('window-all-closed', () => app.exit(0));
