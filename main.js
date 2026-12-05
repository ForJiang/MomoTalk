/*!
 * ForJiang · MomoTalk 桌面版
 * Electron 主进程：内置静态服务器、窗口与菜单管理、语音/AI 代理、ForJiang 品牌
 *
 * Author: ForJiang <https://forjiang.github.io>
 * Copyright (c) 2026 ForJiang. Released under the GPL-3.0-or-later.
 */

const { app, BrowserWindow, Menu, dialog, screen, ipcMain, net, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const WWW_ROOT = path.join(__dirname, 'www');
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const VOICE_STUDIO_DIR = process.env.MMT_VOICE_STUDIO_DIR || path.join(require('os').homedir(), '.zcode/workspace/default/voice-studio');
const VOICE_SRC = (() => {
  try { return fs.readFileSync(path.join(__dirname, 'voice-extension.js'), 'utf8'); } catch { return ''; }
})();
const AI_SRC = (() => {
  try { return fs.readFileSync(path.join(__dirname, 'ai-extension.js'), 'utf8'); } catch { return ''; }
})();
const FEATURES_SRC = (() => {
  try { return fs.readFileSync(path.join(__dirname, 'mmt-features.js'), 'utf8'); } catch { return ''; }
})();
const LOCALE_JS = (() => {
  try { return fs.readFileSync(path.join(__dirname, 'mmt-locale.js'), 'utf8'); } catch { return ''; }
})();
const SELF_TEST = process.argv.includes('--self-test');
const CLI_LOCALE = (process.argv.find((a) => a.startsWith('--locale=')) || '').split('=')[1];

const SUPPORTED_LOCALES = ['zh-CN', 'zh-TW', 'en', 'ja'];
let SHELL_LOCALE = 'zh-CN';
let servingPort = 43110; // 实际服务端口（图片 URL 用，须稳定）

// 本地服务随机令牌：所有页面资源走 /<token>/ 前缀，同机其它进程无法探测读取。
// 令牌持久化：聊天历史里存的是带 /<token>/ 前缀的图片 URL（如社团表情），
// 若每次启动重新生成，重启后历史里的旧链接全部 404；令牌只存 userData，不外泄。
let TOKEN = '';
try {
  const tokenFile = path.join(app.getPath('userData'), 'server-token');
  TOKEN = fs.readFileSync(tokenFile, 'utf8').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(TOKEN)) throw new Error('invalid token file');
} catch {
  TOKEN = require('crypto').randomBytes(18).toString('base64url');
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(path.join(app.getPath('userData'), 'server-token'), TOKEN, { mode: 0o600 });
  } catch {}
}
const BASE = '/' + TOKEN;

// 单实例锁：避免两个实例同时读写同一份聊天数据（自测模式豁免）
const GOT_LOCK = SELF_TEST || app.requestSingleInstanceLock();
if (!GOT_LOCK) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
}

// 桌面壳（菜单/对话框）四语文案
const SHELL = {
  'zh-CN': {
    about: '关于 MomoTalk', hide: '隐藏 MomoTalk', hideOthers: '隐藏其他', showAll: '全部显示',
    quit: '退出 MomoTalk', file: '文件', importData: '导入学生数据…', exportData: '导出学生数据',
    closeWin: '关闭窗口', edit: '编辑', undo: '撤销', redo: '重做', cut: '剪切', copy: '拷贝',
    paste: '粘贴', selectAll: '全选', view: '显示', reload: '重新加载', forceReload: '强制重新加载',
    devTools: '开发者工具', actualSize: '实际大小', zoomIn: '放大', zoomOut: '缩小', fullscreen: '全屏',
    window: '窗口', alwaysOnTop: '窗口置顶', minimize: '最小化', zoom: '缩放', data: '数据',
    clearData: '清空本地数据…', help: '帮助', github: 'ForJiang 主页（GitHub）',
    lang: '语言', confirmClear: '清空本地数据？',
    clearDetail: '将删除所有已添加学生与全部聊天记录，且无法恢复。', cancel: '取消', clear: '清空', ok: '好',
    exportImg: '导出聊天长图…', needChat: '请先打开一个聊天再导出', savedTo: '已保存到',
    backup: '备份数据（选择位置）', deployGuide: '新电脑部署指南', backupDone: '备份完成',
  },
  'zh-TW': {
    about: '關於 MomoTalk', hide: '隱藏 MomoTalk', hideOthers: '隱藏其他', showAll: '全部顯示',
    quit: '結束 MomoTalk', file: '檔案', importData: '匯入學生資料…', exportData: '匯出學生資料',
    closeWin: '關閉視窗', edit: '編輯', undo: '復原', redo: '重做', cut: '剪下', copy: '拷貝',
    paste: '貼上', selectAll: '全選', view: '顯示', reload: '重新載入', forceReload: '強制重新載入',
    devTools: '開發人員工具', actualSize: '實際大小', zoomIn: '放大', zoomOut: '縮小', fullscreen: '全螢幕',
    window: '視窗', alwaysOnTop: '視窗置頂', minimize: '縮到最小', zoom: '縮放', data: '資料',
    clearData: '清空本機資料…', help: '輔助說明', github: 'ForJiang 主頁（GitHub）',
    lang: '語言', confirmClear: '清空本機資料？',
    clearDetail: '將刪除所有已新增學生與全部聊天紀錄，且無法復原。', cancel: '取消', clear: '清空', ok: '好',
    exportImg: '匯出聊天長圖…', needChat: '請先開啟一個聊天再匯出', savedTo: '已儲存到',
    backup: '備份資料（選擇位置）', deployGuide: '新電腦部署指南', backupDone: '備份完成',
  },
  en: {
    about: 'About MomoTalk', hide: 'Hide MomoTalk', hideOthers: 'Hide Others', showAll: 'Show All',
    quit: 'Quit MomoTalk', file: 'File', importData: 'Import Student Data…', exportData: 'Export Student Data',
    closeWin: 'Close Window', edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy',
    paste: 'Paste', selectAll: 'Select All', view: 'View', reload: 'Reload', forceReload: 'Force Reload',
    devTools: 'Developer Tools', actualSize: 'Actual Size', zoomIn: 'Zoom In', zoomOut: 'Zoom Out',
    fullscreen: 'Full Screen', window: 'Window', alwaysOnTop: 'Always on Top', minimize: 'Minimize',
    zoom: 'Zoom', data: 'Data', clearData: 'Clear Local Data…', help: 'Help',
    github: "ForJiang's Page (GitHub)", lang: 'Language',
    confirmClear: 'Clear local data?',
    clearDetail: 'All added students and chat history will be deleted permanently.',
    cancel: 'Cancel', clear: 'Clear', ok: 'OK',
    exportImg: 'Export Chat as Image…', needChat: 'Open a chat first to export', savedTo: 'Saved to',
    backup: 'Back Up Data (Choose Location)', deployGuide: 'Deployment Guide', backupDone: 'Backup complete',
  },
  ja: {
    about: 'MomoTalkについて', hide: 'MomoTalkを隠す', hideOthers: 'ほかを隠す', showAll: 'すべてを表示',
    quit: 'MomoTalkを終了', file: 'ファイル', importData: '生徒データをインポート…',
    exportData: '生徒データをエクスポート', closeWin: 'ウインドウを閉じる', edit: '編集',
    undo: '元に戻す', redo: 'やり直す', cut: 'カット', copy: 'コピー', paste: 'ペースト',
    selectAll: 'すべて選択', view: '表示', reload: '再読み込み', forceReload: '強制再読み込み',
    devTools: '開発者ツール', actualSize: '実際のサイズ', zoomIn: '拡大', zoomOut: '縮小',
    fullscreen: 'フルスクリーン', window: 'ウインドウ', alwaysOnTop: '常に手前に表示', minimize: 'しまう',
    zoom: '拡大縮小', data: 'データ', clearData: 'ローカルデータを消去…', help: 'ヘルプ',
    github: 'ForJiang ホームページ（GitHub）', lang: '言語',
    confirmClear: 'ローカルデータを消去しますか？',
    clearDetail: '追加した生徒とすべてのチャット履歴が削除され、元に戻せません。',
    cancel: 'キャンセル', clear: '消去', ok: 'OK',
    exportImg: 'チャットを長画像で書き出す…', needChat: '先にチャットを開いてください', savedTo: '保存先：',
    backup: 'データをバックアップ（保存先を選択）', deployGuide: '新PCセットアップガイド', backupDone: 'バックアップ完了',
  },
};
const LANG_NAMES = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', en: 'English', ja: '日本語' };

const FJ_BRAND = {
  name: 'ForJiang',
  avatar: BASE + '/__fj/avatar.jpg',
  url: 'https://forjiang.github.io',
  version: 'ForJiang · v' + app.getVersion(),
  contact: {
    email: 'jianghaoda.1@outlook.com',
    site: 'https://forjiang.github.io',
    bilibili: 'https://b23.tv/edD6tm9',
  },
  contributors: [
    {
      id: 'shiroya',
      name: '星野白夜',
      avatar: BASE + '/__fj/shiroya-avatar.jpg',
      contact: {
        site: 'https://hoshinoshiroya.uk',
        github: 'https://github.com/hoshinohatsuka',
        wechatQr: BASE + '/__fj/shiroya-wechat.jpg',
      },
    },
  ],
};

const FJ_ASSETS = {
  '/__fj/avatar.jpg': { rel: ['build', 'forjiang-avatar.jpg'], mime: 'image/jpeg' },
  '/__fj/forjiang-donate-wechat.jpg': { rel: ['build', 'forjiang-donate-wechat.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-avatar.jpg': { rel: ['build', 'contributors', 'shiroya', 'avatar.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-wechat.jpg': { rel: ['build', 'contributors', 'shiroya', 'wechat-qr.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-donate-alipay.jpg': { rel: ['build', 'contributors', 'shiroya', 'donate-alipay.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-donate-wechat.png': { rel: ['build', 'contributors', 'shiroya', 'donate-wechat.png'], mime: 'image/png' },
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

// 页面顶栏拖拽移动窗口 + 给 macOS 红绿灯让位
const FRAME_CSS = `
  .header, .chat-header, .more-header { -webkit-app-region: drag; }
  .header a, .header button, .chat-header .back-btn,
  .more-header .back-btn, #more-back-btn,
  #mmt-persona-btn, #btn-play, #btn-screenshot, #btn-playback-stop, #mmt-clear-chat,
  #chat-header-avatar { -webkit-app-region: no-drag; }
` + (IS_WIN ? `
  .header, .chat-header, .more-header { padding-right: 140px !important; padding-left: 12px !important; }
  .chat-header-tools { gap: 4px !important; }
  .chat-tool-btn { width: 32px !important; }
` : `
  .header, .chat-header, .more-header { padding-left: 80px !important; }
`);

function startStaticServer() {
  let cachedHtmlMtime = 0;
  let cachedHtmlRaw = null;
  const userImgRe = /^[A-Za-z0-9._-]+\.(png|jpe?g|gif|webp)$/i;
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const rawPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
        // 用户发送的图片：/u/<文件名>（URL 需跨重启稳定；严格校验 basename 防路径穿越）
        if (rawPath.startsWith('/u/')) {
          const safeName = rawPath.slice(3);
          if (!userImgRe.test(safeName)) { res.writeHead(403); res.end('Forbidden'); return; }
          const imgDir = path.join(app.getPath('userData'), 'images');
          const imgPath = path.join(imgDir, safeName);
          try {
            const data = await fsp.readFile(imgPath);
            const ext = path.extname(safeName).toLowerCase();
            const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
            res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
            res.end(data);
          } catch {
            res.writeHead(404); res.end('Not Found');
          }
          return;
        }
        if (!rawPath.startsWith(BASE + '/')) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const urlPath = rawPath.slice(BASE.length) || '/';
        if (urlPath === '/docs/deploy-guide.pdf') {
          const pd = path.join(process.resourcesPath || path.join(__dirname, 'build', 'docs'), 'docs', 'MomoTalk-部署指南.pdf');
          const fallback = path.join(__dirname, 'build', 'docs', 'MomoTalk-部署指南.pdf');
          for (const fp of [pd, fallback]) {
            try {
              const st = await fsp.stat(fp);
              if (st.isFile()) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); fs.createReadStream(fp).pipe(res); return; }
            } catch {}
          }
          res.writeHead(404); res.end('Not Found'); return;
        }
        if (urlPath === '/voice/trump.pth') {
          const p = path.join(process.resourcesPath || path.join(__dirname, 'build', 'voice'), 'voice', 'trump.pth');
          const fallback = path.join(__dirname, 'build', 'voice', 'trump.pth');
          for (const fp of [p, fallback]) {
            try {
              const st = await fsp.stat(fp);
              if (st.isFile()) { res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); fs.createReadStream(fp).pipe(res); return; }
            } catch {}
          }
          res.writeHead(404); res.end('Not Found'); return;
        }
        if (urlPath.startsWith('/__fj/')) {
          const hit = Object.prototype.hasOwnProperty.call(FJ_ASSETS, urlPath) ? FJ_ASSETS[urlPath] : null;
          if (!hit) { res.writeHead(404); res.end('Not Found'); return; }
          try {
            const data = await fsp.readFile(path.join(__dirname, ...hit.rel));
            res.writeHead(200, { 'Content-Type': hit.mime });
            res.end(data);
          } catch {
            res.writeHead(404); res.end('Not Found');
          }
          return;
        }
        let filePath = path.normalize(path.join(WWW_ROOT, urlPath));
        if (!filePath.startsWith(WWW_ROOT + path.sep) && filePath !== WWW_ROOT) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        try {
          const st = await fsp.stat(filePath);
          if (st.isDirectory()) filePath = path.join(filePath, 'index.html');
        } catch {}
        if (filePath.endsWith('index.html')) {
          try {
            const st = await fsp.stat(filePath);
            if (!cachedHtmlRaw || st.mtimeMs !== cachedHtmlMtime) {
              cachedHtmlRaw = await fsp.readFile(filePath, 'utf8');
              cachedHtmlMtime = st.mtimeMs;
            }
            // 用函数替换避免 LOCALE_JS 中若含 $& / $' 触发正则反向引用破坏脚本；同时彻底移除弃用的底部 + 按钮避免闪烁
            const inject = `<meta charset="UTF-8"><script>window.__MMT_LOCALE=${JSON.stringify(SHELL_LOCALE)};window.__MMT_FJ=${JSON.stringify(FJ_BRAND)};</script><script>${LOCALE_JS}</script>`;
            const html = cachedHtmlRaw
              .replace('<meta charset="UTF-8">', () => inject)
              .replace(/<div\s+class="nav-add"[\s\S]*?<\/div>\s*/i, '');
            res.writeHead(200, { 'Content-Type': MIME['.html'] });
            res.end(html);
            return;
          } catch {}
        }
        try {
          const data = await fsp.readFile(filePath);
          const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
          res.writeHead(200, { 'Content-Type': type });
          res.end(data);
        } catch {
          res.writeHead(404);
          res.end('Not Found');
        }
      } catch {
        res.writeHead(500);
        res.end('Internal Error');
      }
    });
    // 固定端口（被占则递增）：localStorage 按源隔离，端口必须稳定；单次监听事件避免 EADDRINUSE 重试累加回调导致返回旧端口
    let attempt = 0;
    const onError = (e) => {
      if (e && e.code === 'EADDRINUSE') tryListen();
      else reject(e);
    };
    server.on('error', onError);
    server.once('listening', () => {
      server.removeListener('error', onError);
      servingPort = server.address().port;
      resolve(servingPort);
    });
    const tryListen = () => {
      const fixedPort = 43110 + attempt++;
      if (attempt > 40) {
        server.removeListener('error', onError);
        reject(new Error('no free port'));
        return;
      }
      server.listen(fixedPort, '127.0.0.1');
    };
    tryListen();
  });
}

function boundsFile() {
  return path.join(app.getPath('userData'), 'window-bounds.json');
}

function loadWindowBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    if (!Number.isInteger(b.x) || !Number.isInteger(b.y) || !b.width || !b.height) return {};
    if (b.width > 2400 || b.height > 2400 || b.width < 200 || b.height < 300) return {}; // 异常尺寸兜底
    const onScreen = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x + b.width > a.x + 40 && b.x < a.x + a.width - 40
        && b.y + b.height > a.y + 20 && b.y < a.y + a.height - 20;
    });
    return onScreen ? { x: b.x, y: b.y, width: b.width, height: b.height } : { width: b.width, height: b.height };
  } catch {
    return {};
  }
}

function createWindow(url) {
  const bounds = loadWindowBounds();
  const winIcon = path.join(__dirname, 'build', 'icon_1024.png');
  const win = new BrowserWindow({
    width: bounds.width || 430,
    height: bounds.height || 880,
    x: bounds.x,
    y: bounds.y,
    minWidth: 360,
    minHeight: 600,
    title: 'MomoTalk',
    backgroundColor: '#fdf3f5',
    ...(fs.existsSync(winIcon) ? { icon: winIcon } : {}),
    titleBarStyle: IS_MAC ? 'hiddenInset' : 'hidden',
    ...(IS_WIN ? { autoHideMenuBar: true, titleBarOverlay: { color: '#e56d84', symbolColor: '#ffffff', height: 36 } } : {}),
    // 页面触发的下载（导出学生数据等）弹系统保存框，让用户选位置
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.loadURL(url);

  // 导航与弹窗安全隔离：阻止渲染进程跳转到外部站点或非令牌路径，外部链接交由系统浏览器
  const allowedBaseUrl = `http://127.0.0.1:${servingPort}${BASE}/`;
  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    try {
      const u = new URL(targetUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:') {
        if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
          shell.openExternal(targetUrl).catch(() => {});
        }
      }
    } catch {}
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, navUrl) => {
    if (String(navUrl || '').startsWith(allowedBaseUrl)) return;
    e.preventDefault();
    try {
      const u = new URL(navUrl);
      if (u.protocol === 'mailto:' || ((u.protocol === 'https:' || u.protocol === 'http:') && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost')) {
        shell.openExternal(navUrl).catch(() => {});
      }
    } catch {}
  });

  // 页面触发的下载（导出学生数据等）弹系统保存框，让用户选择保存位置
  win.webContents.session.on('will-download', (_e, item) => {
    const dest = dialog.showSaveDialogSync(win, { defaultPath: item.getFilename() });
    if (dest) item.setSavePath(dest);
    else item.cancel(); // 用户取消 → 不落盘
  });

  win.webContents.on('dom-ready', async () => {
    await win.webContents.insertCSS(FRAME_CSS);
    if (VOICE_SRC) await win.webContents.executeJavaScript(VOICE_SRC);
    if (AI_SRC) await win.webContents.executeJavaScript(AI_SRC);
    if (FEATURES_SRC) await win.webContents.executeJavaScript(FEATURES_SRC);
    // 拖入 .json 文件直接走页面自身的导入管线
    await win.webContents.executeJavaScript(`
      (() => {
        if (window.__momotalkDropReady) return;
        window.__momotalkDropReady = true;
        const input = document.getElementById('file-import');
        if (!input) return;
        document.addEventListener('dragover', (e) => e.preventDefault());
        document.addEventListener('drop', (e) => {
          e.preventDefault();
          const file = [...((e.dataTransfer && e.dataTransfer.files) || [])]
            .find((f) => f.name.toLowerCase().endsWith('.json'));
          if (!file) return;
          const dt = new DataTransfer();
          dt.items.add(file);
          input.files = dt.files;
          input.dispatchEvent(new Event('change'));
        });
      })()
    `);
  });

  win.on('close', () => {
    try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds())); } catch {}
  });
  return win;
}

function sendToPage(win, code) {
  if (win && !win.isDestroyed()) win.webContents.executeJavaScript(code).catch(() => {});
}

async function exportChatImage(win) {
  try {
    const info = await win.webContents.executeJavaScript(`(() => {
      const chat = document.getElementById('chat-page');
      if (!chat || !chat.classList.contains('slide-in')) return null;
      const c = document.getElementById('chat-content');
      return { h: Math.ceil(c.scrollHeight) + 150, w: window.innerWidth };
    })()`);
    if (!info) {
      dialog.showMessageBox(win, { type: 'info', message: SHELL[SHELL_LOCALE].needChat, buttons: [SHELL[SHELL_LOCALE].ok] });
      return;
    }
    const [w, h] = win.getSize();
    const wasMax = typeof win.isMaximized === 'function' && win.isMaximized();
    const H = Math.min(Math.max(info.h, 700), 8000);
    let png = null;
    try {
      if (wasMax && typeof win.unmaximize === 'function') win.unmaximize();
      win.setResizable(true);
      win.setSize(info.w || w, H);
      await new Promise((r) => setTimeout(r, 450));
      const img = await win.webContents.capturePage();
      png = img.toPNG();
    } finally {
      if (!win.isDestroyed()) {
        win.setSize(w, h);
        if (wasMax && typeof win.maximize === 'function') win.maximize();
      }
    }
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: 'MomoTalk-' + new Date().toISOString().slice(0, 10) + '.png',
      filters: [{ name: 'PNG', extensions: ['png'] }],
    });
    if (!canceled && filePath && png) {
      await fsp.writeFile(filePath, png);
      dialog.showMessageBox(win, {
        type: 'info', message: SHELL[SHELL_LOCALE].savedTo,
        detail: filePath, buttons: [SHELL[SHELL_LOCALE].ok],
      });
    }
  } catch (e) {
    dialog.showMessageBox(win, { type: 'error', message: String(e.message || e), buttons: ['OK'] });
  }
}

async function backupAllData(win) {
  try {
    const data = await win.webContents.executeJavaScript('JSON.stringify(localStorage)');
    const dir = app.getPath('desktop');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(dir, 'MomoTalk-backup-' + stamp + '.json'),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return; // 用户取消：不写入、不提示
    await fsp.writeFile(filePath, data, 'utf8');
    dialog.showMessageBox(win, {
      type: 'info', message: SHELL[SHELL_LOCALE].backupDone,
      detail: filePath, buttons: [SHELL[SHELL_LOCALE].ok],
    });
  } catch (e) {
    dialog.showMessageBox(win, { type: 'error', message: String(e.message || e), buttons: ['OK'] });
  }
}

function buildMenu(win) {
  const L = SHELL[SHELL_LOCALE] || SHELL['zh-CN'];
  const template = [
    ...(IS_MAC ? [{
      label: 'MomoTalk',
      submenu: [
        { role: 'about', label: L.about },
        { type: 'separator' },
        { role: 'hide', label: L.hide },
        { role: 'hideOthers', label: L.hideOthers },
        { role: 'unhide', label: L.showAll },
        { type: 'separator' },
        { role: 'quit', label: L.quit },
      ],
    }] : []),
    {
      label: L.file,
      submenu: [
        {
          label: L.importData,
          accelerator: 'CmdOrCtrl+O',
          click: () => sendToPage(win, `document.getElementById('file-import').click()`),
        },
        {
          label: L.exportData,
          accelerator: 'CmdOrCtrl+E',
          click: () => sendToPage(win, `typeof exportData === 'function' && exportData()`),
        },
        { type: 'separator' },
        {
          label: L.exportImg,
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => exportChatImage(win),
        },
        {
          label: L.backup,
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => backupAllData(win),
        },
        {
          label: L.deployGuide,
          click: () => sendToPage(win, `window.mmtFeatures && window.mmtFeatures.showDeployGuide && window.mmtFeatures.showDeployGuide()`),
        },
        { type: 'separator' },
        { role: 'close', label: L.closeWin },
        ...(IS_MAC ? [] : [{ role: 'quit', label: L.quit }]),
      ],
    },
    {
      label: L.edit,
      submenu: [
        { role: 'undo', label: L.undo },
        { role: 'redo', label: L.redo },
        { type: 'separator' },
        { role: 'cut', label: L.cut },
        { role: 'copy', label: L.copy },
        { role: 'paste', label: L.paste },
        { role: 'selectAll', label: L.selectAll },
      ],
    },
    {
      label: L.view,
      submenu: [
        { role: 'reload', label: L.reload },
        { role: 'forceReload', label: L.forceReload },
        { type: 'separator' },
        { role: 'toggleDevTools', label: L.devTools },
        { type: 'separator' },
        { role: 'resetZoom', label: L.actualSize },
        { role: 'zoomIn', label: L.zoomIn },
        { role: 'zoomOut', label: L.zoomOut },
        { type: 'separator' },
        { role: 'togglefullscreen', label: L.fullscreen },
      ],
    },
    {
      label: L.window,
      submenu: [
        {
          label: L.alwaysOnTop,
          accelerator: 'CmdOrCtrl+T',
          type: 'checkbox',
          checked: win.isAlwaysOnTop(),
          click: (item) => win.setAlwaysOnTop(item.checked, IS_MAC ? 'floating' : 'normal'),
        },
        { type: 'separator' },
        { role: 'minimize', label: L.minimize },
        ...(IS_MAC ? [{ role: 'zoom', label: L.zoom }] : []),
      ],
    },
    {
      label: L.data,
      submenu: [
        {
          label: L.clearData,
          click: async () => {
            const { response } = await dialog.showMessageBox(win, {
              type: 'warning',
              message: L.confirmClear,
              detail: L.clearDetail,
              buttons: [L.cancel, L.clear],
              defaultId: 0,
              cancelId: 0,
            });
            if (response === 1) {
              sendToPage(win, `localStorage.clear(); location.reload()`);
            }
          },
        },
      ],
    },
    {
      label: L.help,
      role: 'help',
      submenu: [
        {
          label: L.github,
          click: () => require('electron').shell.openExternal('https://github.com/ForJiang'),
        },
        ...(IS_MAC ? [] : [{ type: 'separator' }, { role: 'about', label: L.about }]),
      ],
    },
    {
      label: L.lang,
      submenu: SUPPORTED_LOCALES.map((loc) => ({
        label: LANG_NAMES[loc],
        type: 'radio',
        checked: loc === SHELL_LOCALE,
        click: () => switchLocale(loc),
      })),
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function shellLocaleFile() {
  return path.join(app.getPath('userData'), 'shell.json');
}

function loadShellLocale() {
  if (CLI_LOCALE && SUPPORTED_LOCALES.includes(CLI_LOCALE)) return CLI_LOCALE; // 自测用，不持久化
  try {
    const j = JSON.parse(fs.readFileSync(shellLocaleFile(), 'utf8'));
    if (SUPPORTED_LOCALES.includes(j.locale)) return j.locale;
  } catch {}
  return 'zh-CN';
}

function saveShellLocale() {
  try { fs.writeFileSync(shellLocaleFile(), JSON.stringify({ locale: SHELL_LOCALE })); } catch {}
}

function switchLocale(loc) {
  if (!SUPPORTED_LOCALES.includes(loc) || loc === SHELL_LOCALE) return;
  SHELL_LOCALE = loc;
  saveShellLocale();
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      buildMenu(win);
      win.webContents.reload();
    }
  }
}

function startUnreadBadge(win) {
  const tick = async () => {
    try {
      if (!win || win.isDestroyed()) return;
      const unread = await win.webContents.executeJavaScript(`
        (() => {
          try {
            const arr = JSON.parse(localStorage.getItem('momotalk_my_students_v7') || '[]');
            return Array.isArray(arr) ? arr.reduce((n, s) => n + (s.unread || 0), 0) : 0;
          } catch { return 0; }
        })()
      `);
      app.setBadgeCount(Number(unread) || 0);
    } catch {}
  };
  const timer = setInterval(tick, 5000);
  win.on('closed', () => clearInterval(timer));
  win.webContents.on('did-finish-load', tick);
}

// 语音桥：主进程代理对本机 VoiceStudio 的请求（渲染进程 sandbox 无跨域限制地使用）
// 发送图片：渲染进程传 dataURL，解码存入 userData/images，返回稳定 URL
ipcMain.handle('mmt-images:save', async (_e, dataUrl) => {
  try {
    const m = /^data:image\/(png|jpeg|jpg|gif|webp);base64,(.+)$/.exec(String(dataUrl));
    if (!m) return null;
    const rawBuf = Buffer.from(m[2], 'base64');
    if (rawBuf.length === 0 || rawBuf.length > 32 * 1024 * 1024) return null;
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const dir = path.join(app.getPath('userData'), 'images');
    await fsp.mkdir(dir, { recursive: true });
    const name = 'img-' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.' + ext;
    await fsp.writeFile(path.join(dir, name), rawBuf);
    return 'http://127.0.0.1:' + servingPort + '/u/' + name;
  } catch { return null; }
});

// 图源列表：用户发送过的图片（供 AI 回复引用，最新的在前，异步 I/O）
ipcMain.handle('mmt-images:list', async () => {
  try {
    const dir = path.join(app.getPath('userData'), 'images');
    const files = (await fsp.readdir(dir)).filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f));
    const entries = await Promise.all(files.map(async (f) => {
      try {
        const p = path.join(dir, f);
        const st = await fsp.stat(p);
        if (st.size < 300) return null; // 1x1 测试图约 70~120B
        if (/\.png$/i.test(f)) {
          const fh = await fsp.open(p, 'r');
          try {
            const buf = Buffer.alloc(24);
            await fh.read(buf, 0, 24, 0);
            if (buf.slice(12, 16).toString('ascii') === 'IHDR') {
              if (buf.readUInt32BE(16) < 16 || buf.readUInt32BE(20) < 16) return null; // 尺寸过小
            }
          } finally {
            await fh.close();
          }
        }
        return { name: f, url: 'http://127.0.0.1:' + servingPort + '/u/' + f, mtime: st.mtimeMs };
      } catch { return null; }
    }));
    return entries
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 12);
  } catch { return []; }
});

// 「更多 → 其它选项」：语言切换 / 窗口置顶 / 备份 / 清空（渲染进程经桥调用）
ipcMain.handle('mmt-shell:set-locale', (_e, loc) => { switchLocale(String(loc)); return true; });
ipcMain.handle('mmt-shell:deploy-guide', (e) => {
  const { shell } = require('electron');
  let p = path.join(process.resourcesPath || '', 'docs', 'MomoTalk-部署指南.pdf');
  if (!fs.existsSync(p)) p = path.join(__dirname, 'build', 'docs', 'MomoTalk-部署指南.pdf');
  if (fs.existsSync(p)) shell.openPath(p);
  return fs.existsSync(p);
});
ipcMain.handle('mmt-shell:is-always-on-top', (_e) => {
  const w = BrowserWindow.getAllWindows()[0];
  return w ? w.isAlwaysOnTop() : false;
});
ipcMain.handle('mmt-shell:set-always-on-top', (e, flag) => {
  const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
  if (w) { w.setAlwaysOnTop(!!flag, IS_MAC ? 'floating' : 'normal'); buildMenu(w); }
  return !!flag;
});
ipcMain.handle('mmt-data:backup', (e) => { backupAllData(BrowserWindow.fromWebContents(e.sender)); return true; });
ipcMain.handle('mmt-data:clear-all', async (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return false;
  const L = SHELL[SHELL_LOCALE] || SHELL['zh-CN'];
  const { response } = await dialog.showMessageBox(w, {
    type: 'warning', message: L.confirmClear, detail: L.clearDetail,
    buttons: [L.cancel, L.clear], defaultId: 0, cancelId: 0,
  });
  if (response === 1) sendToPage(w, `localStorage.clear(); location.reload()`);
  return true;
});

// 基础 TTS：macOS say+afconvert / Windows PowerShell System.Speech 转 WAV（经环境变量传参防注入，全程本地）
ipcMain.handle('mmt-tts:base', async (_e, { text, rate }) => {
  const { execFile } = require('child_process');
  const run = (cmd, args, opts) => new Promise((res, rej) => execFile(cmd, args, opts || {}, (e) => (e ? rej(e) : res())));
  const cleanText = String(text || '').trim().slice(0, 500);
  if (!cleanText) return null;
  const tmp = require('os').tmpdir();
  const stamp = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const aiff = path.join(tmp, 'mmt_tts_' + stamp + '.aiff');
  const wav = path.join(tmp, 'mmt_tts_' + stamp + '.wav');
  const wpm = Math.round(180 * (Number(rate) || 1));
  try {
    if (process.platform === 'win32') {
      // Windows: 加载 System.Speech 并通过环境变量传参，彻底杜绝引号/弯引号命令注入
      const winRate = Math.max(-3, Math.min(3, Math.round((wpm - 180) / 60)));
      const ps = [
        'Add-Type -AssemblyName System.Speech',
        '$S = New-Object System.Speech.Synthesis.SpeechSynthesizer',
        '$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
        '$S.SetOutputToWaveFile($env:MMT_TTS_WAV, $fmt)',
        '$S.Rate = [int]$env:MMT_TTS_RATE',
        '$S.Speak($env:MMT_TTS_TEXT)',
        '$S.Dispose()',
      ].join('; ');
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        timeout: 30000,
        windowsHide: true,
        env: { ...process.env, MMT_TTS_TEXT: cleanText, MMT_TTS_WAV: wav, MMT_TTS_RATE: String(winRate) },
      });
      const buf = await fsp.readFile(wav);
      return { b64: buf.toString('base64'), mime: 'audio/wav' };
    }
    await run('say', ['-o', aiff, '-r', String(wpm), '--', cleanText], { timeout: 30000 });
    await run('afconvert', ['-f', 'WAVE', '-d', 'LEI16@44100', '-c', '1', aiff, wav], { timeout: 30000 });
    const buf = await fsp.readFile(wav);
    return { b64: buf.toString('base64'), mime: 'audio/wav' };
  } catch {
    return null;
  } finally {
    await Promise.allSettled([fsp.unlink(aiff), fsp.unlink(wav)]);
  }
});

// API Key 等敏感串用 OS 级密钥加密（safeStorage），避免明文落盘
const { safeStorage } = require('electron');
const safeAvail = async () => (safeStorage.isAsyncEncryptionAvailable
  ? await safeStorage.isAsyncEncryptionAvailable()
  : safeStorage.isEncryptionAvailable());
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
const safeKeyPath = () => path.join(app.getPath('userData'), 'mmt-ai-api-key.enc');
ipcMain.handle('mmt-safe:load-key', async () => {
  try {
    return (await fsp.readFile(safeKeyPath(), 'utf8')).trim();
  } catch { return ''; }
});
ipcMain.handle('mmt-safe:store-key', async (_e, b64) => {
  try {
    await fsp.writeFile(safeKeyPath(), b64 ? String(b64).trim() : '', { mode: 0o600 });
    return true;
  } catch { return false; }
});

const OLLAMA_INSTALL_CMD_MAC = 'curl -fsSL https://ollama.com/install.sh | sh';
const OLLAMA_INSTALL_CMD_WIN = 'irm https://ollama.com/install.ps1 | iex';
const DEFAULT_OLLAMA_MODEL = 'qwen2.5:7b';
const OLLAMA_MODEL_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}(:[a-zA-Z0-9][a-zA-Z0-9._-]{0,63})?$/;

function validateOllamaModelName(raw) {
  const trimmed = String(raw == null ? '' : raw).trim();
  const full = trimmed || DEFAULT_OLLAMA_MODEL;
  if (!OLLAMA_MODEL_RE.test(full) || full.includes('..') || full.startsWith('/') || full.endsWith('/')) {
    return { valid: false, full, repo: '', tag: '' };
  }
  const colonIdx = full.indexOf(':');
  const repo = colonIdx >= 0 ? full.slice(0, colonIdx) : full;
  const tag = colonIdx >= 0 ? full.slice(colonIdx + 1) : 'latest';
  if (!repo || !tag) return { valid: false, full, repo: '', tag: '' };
  return { valid: true, full, repo, tag };
}

async function checkOllamaModelExists(rawModel, fetchImpl) {
  const parsed = validateOllamaModelName(rawModel);
  if (!parsed.valid) {
    return { ok: false, exists: false, model: parsed.full, reason: 'invalid' };
  }
  const doFetch = fetchImpl || (net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch);
  const regRepo = parsed.repo.includes('/') ? parsed.repo : ('library/' + parsed.repo);
  const manifestUrl = `https://registry.ollama.ai/v2/${regRepo}/manifests/${encodeURIComponent(parsed.tag)}`;
  try {
    const r = await doFetch(manifestUrl, {
      method: 'HEAD',
      headers: { Accept: 'application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json' },
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 200) return { ok: true, exists: true, model: parsed.full };
    if (r.status === 404) return { ok: true, exists: false, model: parsed.full };
  } catch {}
  try {
    const pageUrl = parsed.repo.includes('/')
      ? `https://ollama.com/${parsed.repo}`
      : `https://ollama.com/library/${encodeURIComponent(parsed.repo)}`;
    const r2 = await doFetch(pageUrl, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
    if (r2.status === 200) return { ok: true, exists: true, model: parsed.full };
    if (r2.status === 404) return { ok: true, exists: false, model: parsed.full };
    return { ok: false, exists: false, model: parsed.full, networkError: true, error: 'HTTP ' + r2.status };
  } catch (e) {
    return { ok: false, exists: false, model: parsed.full, networkError: true, error: String((e && e.message) || e) };
  }
}

function resolveLocalOllamaOrigin(baseUrl) {
  try {
    const u = new URL(String(baseUrl || 'http://127.0.0.1:11434/v1').trim());
    if ((u.protocol === 'http:' || u.protocol === 'https:') && /^(127\.0\.0\.1|localhost)$/i.test(u.hostname)) {
      return u.origin;
    }
  } catch {}
  return 'http://127.0.0.1:11434';
}

async function fetchLocalOllamaTags(origin, timeoutMs = 2500) {
  try {
    const r = await net.fetch(origin + '/api/tags', { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return { reachable: false, models: [] };
    const d = await r.json();
    const models = (d.models || []).map((m) => m && m.name).filter(Boolean);
    return { reachable: true, models };
  } catch {
    return { reachable: false, models: [] };
  }
}

async function inspectLocalOllama(baseUrl) {
  const origin = resolveLocalOllamaOrigin(baseUrl);
  const platform = IS_MAC ? 'mac' : (IS_WIN ? 'win' : process.platform);
  const installCmd = IS_MAC ? OLLAMA_INSTALL_CMD_MAC : OLLAMA_INSTALL_CMD_WIN;
  let bin = findOllamaBin();
  let tagInfo = await fetchLocalOllamaTags(origin, 2500);
  if (!tagInfo.reachable && bin) {
    try {
      if (!(await isProcessRunning('ollama'))) spawnHiddenBackground(bin, ['serve']);
      for (let i = 0; i < 8; i++) {
        await new Promise((r) => setTimeout(r, 500));
        tagInfo = await fetchLocalOllamaTags(origin, 1500);
        if (tagInfo.reachable) break;
      }
    } catch {}
  }
  return {
    platform,
    installCmd,
    installed: !!bin || tagInfo.reachable,
    running: tagInfo.reachable,
    binPath: bin || '',
    origin,
    baseUrl: origin + '/v1',
    models: tagInfo.models,
  };
}

function runCommandStreaming(cmd, args, onLine, timeoutMs = 15 * 60 * 1000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => { if (!settled) { settled = true; clearTimeout(timer); resolve(res); } };
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return done({ code: -1, error: String((e && e.message) || e) });
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      done({ code: -1, error: 'timeout' });
    }, timeoutMs);
    let lastLine = '';
    const handleChunk = (buf) => {
      const text = String(buf || '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
      const lines = text.split(/[\r\n]+/).map((s) => s.trim()).filter(Boolean);
      for (const ln of lines) {
        lastLine = ln.slice(0, 180);
        if (onLine) onLine(lastLine);
      }
    };
    if (child.stdout) child.stdout.on('data', handleChunk);
    if (child.stderr) child.stderr.on('data', handleChunk);
    child.on('error', (e) => done({ code: -1, error: String((e && e.message) || e), lastLine }));
    child.on('close', (code) => done({ code: code == null ? -1 : code, lastLine }));
  });
}

async function pullOllamaModelViaApi(origin, modelName, emit) {
  const r = await net.fetch(origin + '/api/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: modelName, stream: true }),
  });
  if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let lastEmit = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const obj = JSON.parse(line);
        if (obj.error) throw new Error(String(obj.error));
        const nowTs = Date.now();
        if (obj.status && (nowTs - lastEmit > 250 || obj.status === 'success')) {
          lastEmit = nowTs;
          const pct = (obj.total && obj.completed) ? ` ${Math.min(100, Math.round((obj.completed / obj.total) * 100))}%` : '';
          emit('pull', `${obj.status}${pct}`);
        }
      } catch (e) {
        if (e && e.message && !/JSON/i.test(e.message)) throw e;
      }
    }
  }
}

ipcMain.handle('mmt-ollama:inspect', async (_e, { baseUrl } = {}) => {
  return inspectLocalOllama(baseUrl);
});

ipcMain.handle('mmt-ollama:check-model', async (_e, { model } = {}) => {
  return checkOllamaModelExists(model);
});

ipcMain.handle('mmt-ollama:install-and-pull', async (e, { model, baseUrl } = {}) => {
  const sender = e && e.sender;
  const emit = (stage, text) => {
    try { if (sender && !sender.isDestroyed()) sender.send('mmt-ollama:progress', { stage, text }); } catch {}
  };
  const parsed = validateOllamaModelName(model);
  if (!parsed.valid) {
    return { ok: false, notFound: true, invalid: true, model: String(model || '') };
  }
  const targetModel = parsed.full;
  const origin = resolveLocalOllamaOrigin(baseUrl);

  emit('check', `正在校验 Ollama 模型库：${targetModel}`);
  const chk = await checkOllamaModelExists(targetModel);
  if (chk.ok && !chk.exists) {
    return { ok: false, notFound: true, model: targetModel };
  }
  if (!chk.ok && chk.reason === 'invalid') {
    return { ok: false, notFound: true, invalid: true, model: targetModel };
  }

  let bin = findOllamaBin();
  let tagInfo = await fetchLocalOllamaTags(origin, 2000);

  if (!bin && !tagInfo.reachable) {
    const installCmd = IS_MAC ? OLLAMA_INSTALL_CMD_MAC : OLLAMA_INSTALL_CMD_WIN;
    emit('install', `正在安装 Ollama（${installCmd}）…`);
    const res = IS_WIN
      ? await runCommandStreaming('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', OLLAMA_INSTALL_CMD_WIN], (ln) => emit('install', ln))
      : await runCommandStreaming('/bin/sh', ['-c', OLLAMA_INSTALL_CMD_MAC], (ln) => emit('install', ln));
    if (res.code !== 0) {
      return { ok: false, stage: 'install', error: res.error || res.lastLine || ('退出码 ' + res.code) };
    }
    for (let i = 0; i < 10; i++) {
      bin = findOllamaBin();
      if (bin) break;
      await new Promise((r) => setTimeout(r, 600));
    }
    if (!bin) {
      tagInfo = await fetchLocalOllamaTags(origin, 2000);
      if (!tagInfo.reachable) {
        return { ok: false, stage: 'install', error: 'Ollama 安装完成但未找到可执行文件，请重启应用后重试' };
      }
    }
  }

  if (!tagInfo.reachable && bin) {
    emit('serve', '正在启动本机 Ollama 服务…');
    try { spawnHiddenBackground(bin, ['serve']); } catch {}
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 800));
      tagInfo = await fetchLocalOllamaTags(origin, 1500);
      if (tagInfo.reachable) break;
    }
  }
  if (!tagInfo.reachable) {
    return { ok: false, stage: 'serve', error: '本机 Ollama 服务未能启动，请手动打开 Ollama 后重试' };
  }

  if (!tagInfo.models.includes(targetModel)) {
    emit('pull', `正在拉取模型 ${targetModel}…`);
    try {
      await pullOllamaModelViaApi(origin, targetModel, emit);
    } catch (apiErr) {
      if (bin) {
        const pullRes = await runCommandStreaming(bin, ['pull', targetModel], (ln) => emit('pull', ln), 30 * 60 * 1000);
        if (pullRes.code !== 0) {
          return { ok: false, stage: 'pull', error: pullRes.error || pullRes.lastLine || String((apiErr && apiErr.message) || apiErr) };
        }
      } else {
        return { ok: false, stage: 'pull', error: String((apiErr && apiErr.message) || apiErr) };
      }
    }
  }

  const finalTags = await fetchLocalOllamaTags(origin, 3000);
  const models = finalTags.models.length ? finalTags.models : [targetModel];
  const resolvedModel = models.includes(targetModel)
    ? targetModel
    : (models.find((m) => m === targetModel + ':latest' || m.startsWith(targetModel + ':')) || models[0] || targetModel);
  emit('done', `已完成配置：${resolvedModel}`);
  return { ok: true, model: resolvedModel, models, baseUrl: origin + '/v1' };
});

function validateProxyRequest(rawUrl, opts = {}) {
  let u;
  try { u = new URL(String(rawUrl || '')); } catch { return 'invalid URL'; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'blocked protocol: ' + u.protocol;
  const host = (u.hostname || '').toLowerCase();
  // 拦截云元数据地址与链路本地地址（SSRF 防护）
  if (host === '169.254.169.254' || host.startsWith('169.254.') || host === 'metadata.google.internal' || host === '0.0.0.0' || host === '[fd00:ec2::254]') {
    return 'blocked host: ' + host;
  }
  const method = String(opts.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'].includes(method)) {
    return 'blocked method: ' + method;
  }
  return null;
}

ipcMain.handle('mmt-voice:request', async (_e, { url, opts = {} }) => {
  const errMsg = validateProxyRequest(url, opts);
  if (errMsg) return { status: 0, error: errMsg };
  try {
    const timeoutMs = Math.max(500, Math.min(300000, Number(opts.timeoutMs) || 30000));
    const r = await net.fetch(url, {
      method: String(opts.method || 'GET').toUpperCase(),
      headers: opts.headers,
      body: opts.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const mime = r.headers.get('content-type') || '';
    const maxBytes = 32 * 1024 * 1024;
    const lenHdr = Number(r.headers.get('content-length') || 0);
    if (lenHdr > maxBytes) return { status: 0, error: 'response too large' };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > maxBytes) return { status: 0, error: 'response too large' };
    if (/audio|octet-stream/.test(mime)) {
      return { status: r.status, mime, b64: buf.toString('base64') };
    }
    return { status: r.status, mime, text: buf.toString('utf8') };
  } catch (e) {
    return { status: 0, error: String(e.message || e) };
  }
});

app.setName('MomoTalk');
if (IS_WIN && typeof app.setAppUserModelId === 'function') {
  app.setAppUserModelId('io.github.zakosensei.momotalk');
}
app.setAboutPanelOptions({
  applicationName: 'MomoTalk',
  applicationVersion: app.getVersion(),
  version: '',
  copyright: 'ForJiang · MomoTalk 桌面版',
});

function spawnHiddenBackground(cmd, args, extraOpts = {}) {
  const child = require('child_process').spawn(cmd, args, {
    ...extraOpts,
    // Windows 下严禁同时传 detached: true 与 windowsHide: true：
    // Win32 CreateProcessW 中 DETACHED_PROCESS 会使 CREATE_NO_WINDOW 失效，导致子进程无隐藏伪控制台（conhost.exe 0x4），
    // 进而令其派生的所有控制台孙进程（如 Ollama GPU/VRAM 探测与模型加载进程、ffmpeg 等）不断弹出瞬时 CMD 窗口。
    detached: !IS_WIN,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.on('error', () => {});
  if (typeof child.unref === 'function') child.unref();
  return child;
}

function findOllamaBin() {
  const home = require('os').homedir();
  const candidates = IS_WIN ? [...new Set([
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'),
    path.join(home, 'AppData', 'Local', 'Programs', 'Ollama', 'ollama.exe'),
    'C:\\Program Files\\Ollama\\ollama.exe',
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, 'ollama.exe')),
  ])] : [
    path.join(home, '.local', 'opt', 'ollama', 'ollama'),
    '/opt/homebrew/bin/ollama',
    '/usr/local/bin/ollama',
    '/Applications/Ollama.app/Contents/Resources/ollama',
  ];
  return candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || '';
}

function isProcessRunning(target) {
  const { execFile } = require('child_process');
  return new Promise((resolve) => {
    if (IS_WIN) {
      if (target === 'ollama') {
        execFile('tasklist.exe', ['/FI', 'IMAGENAME eq ollama.exe', '/FO', 'CSV', '/NH'], { timeout: 3000, windowsHide: true }, (err, stdout) => {
          resolve(!err && /ollama\.exe/i.test(String(stdout || '')));
        });
        return;
      }
      const ps = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*services.main*' } | Select-Object -First 1 -ExpandProperty ProcessId";
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 4000, windowsHide: true }, (err, stdout) => {
        resolve(!err && /^\d+/.test(String(stdout || '').trim()));
      });
    } else {
      const args = target === 'ollama' ? ['-x', 'ollama'] : ['-f', 'services.main'];
      execFile('pgrep', args, { timeout: 3000 }, (err, stdout) => {
        resolve(!err && !!String(stdout || '').trim());
      });
    }
  });
}

// 识别旧版 detached:true 遗留的无控制台 ollama.exe serve 进程（无 conhost/OpenConsole 子进程、非终端手动启动、且无 ollama app.exe 托管）
function findConsolelessOllamaServePids(rows) {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : (rows ? [rows] : []);
  if (!list.length) return [];
  if (list.some((r) => String(r.Name || '').toLowerCase() === 'ollama app.exe')) return [];
  const hasConhost = new Set(
    list
      .filter((r) => /^(conhost|openconsole)\.exe$/i.test(String(r.Name || '')))
      .map((r) => Number(r.ParentProcessId))
      .filter((n) => Number.isInteger(n) && n > 0)
  );
  const shellPids = new Set(
    list
      .filter((r) => /^(cmd|powershell|pwsh|bash)\.exe$/i.test(String(r.Name || '')))
      .map((r) => Number(r.ProcessId))
      .filter((n) => Number.isInteger(n) && n > 0)
  );
  const servePids = list
    .filter((r) => String(r.Name || '').toLowerCase() === 'ollama.exe'
      && /(?:^|[\s"\\/])ollama(?:\.exe)?"?\s+serve(?:\s|$)/i.test(String(r.CommandLine || '')))
    .filter((r) => {
      const pid = Number(r.ProcessId);
      const ppid = Number(r.ParentProcessId);
      return Number.isInteger(pid) && pid > 0 && !hasConhost.has(pid) && !shellPids.has(ppid);
    })
    .map((r) => Number(r.ProcessId));
  if (!servePids.length) return [];
  const serveSet = new Set(servePids);
  const childPids = list
    .filter((r) => String(r.Name || '').toLowerCase() === 'ollama.exe' && serveSet.has(Number(r.ParentProcessId)))
    .map((r) => Number(r.ProcessId))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
  return [...new Set([...childPids, ...servePids])];
}

async function healConsolelessWindowsOllama(bin, ollamaOrigin) {
  if (!IS_WIN || !bin) return false;
  const { execFile } = require('child_process');
  const ps = "@(Get-CimInstance Win32_Process -Filter \"Name='ollama.exe' OR Name='ollama app.exe' OR Name='conhost.exe' OR Name='OpenConsole.exe' OR Name='cmd.exe' OR Name='powershell.exe' OR Name='pwsh.exe' OR Name='bash.exe'\" | Select-Object ProcessId,ParentProcessId,Name,CommandLine) | ConvertTo-Json -Compress";
  const raw = await new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 5000, windowsHide: true }, (err, stdout) => {
      resolve(err ? '' : String(stdout || '').trim());
    });
  });
  if (!raw) return false;
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { return false; }
  const stalePids = findConsolelessOllamaServePids(parsed);
  if (!stalePids.length) return false;
  for (const pid of stalePids) {
    try { process.kill(pid); } catch {}
  }
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 200));
    try {
      await net.fetch(ollamaOrigin + '/api/version', { signal: AbortSignal.timeout(400) });
    } catch {
      break;
    }
  }
  spawnHiddenBackground(bin, ['serve']);
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 300));
    try {
      const r = await net.fetch(ollamaOrigin + '/api/version', { signal: AbortSignal.timeout(1000) });
      if (r.ok) break;
    } catch {}
  }
  console.log('[ollama] 已重建带隐藏伪控制台的 ollama serve');
  return true;
}

if (GOT_LOCK) {
  app.whenReady().then(async () => {
    SHELL_LOCALE = loadShellLocale();
    if (app.dock) {
      const iconPng = path.join(__dirname, 'build', 'icon_1024.png');
      if (fs.existsSync(iconPng)) app.dock.setIcon(iconPng);
    }
    const port = await startStaticServer();
    const win = createWindow(`http://127.0.0.1:${port}${BASE}/index.html`);
    buildMenu(win);
    startUnreadBadge(win);

    if (SELF_TEST) {
      const fail = (msg) => { console.error('SELFTEST_FAIL ' + msg); app.exit(1); };
      const timer = setTimeout(() => fail('timeout'), 25000);
      win.webContents.on('did-fail-load', (_e, code, desc) => {
        clearTimeout(timer);
        fail(`did-fail-load ${code} ${desc}`);
      });
      win.webContents.on('did-finish-load', async () => {
        try {
          const result = await win.webContents.executeJavaScript(`
            (async () => {
              await new Promise((r) => setTimeout(r, 4000));
              const resp = await fetch('./resources/students.json');
              return {
                studentsStatus: resp.status,
                dropReady: window.__momotalkDropReady === true,
                voiceReady: window.__mmtVoiceLoaded === true && !!document.getElementById('mmtv-engine') && !!document.getElementById('more-students'),
                aiReady: window.__mmtAiLoaded === true && !!document.getElementById('mmta-url') && !!document.getElementById('general-entry'),
                importLabel: document.getElementById('btn-import') ? document.getElementById('btn-import').textContent : '',
                bodyText: document.body.innerText,
                bodyChars: document.body.innerText.length,
              };
            })()
          `);
          const img = await win.webContents.capturePage();
          fs.writeFileSync(path.join(require('os').tmpdir(), 'momotalk_selftest.png'), img.toPNG());
          await win.webContents.executeJavaScript(`
            (async () => {
              if (typeof switchToMore === 'function') switchToMore();
              await new Promise((r) => setTimeout(r, 800));
            })()
          `);
          const imgMain = await win.webContents.capturePage();
          fs.writeFileSync(path.join(require('os').tmpdir(), 'momotalk_selftest_more.png'), imgMain.toPNG());
          await win.webContents.executeJavaScript(`
            (async () => {
              if (typeof openMoreSection === 'function') openMoreSection('about');
              await new Promise((r) => setTimeout(r, 800));
            })()
          `);
          const img2 = await win.webContents.capturePage();
          fs.writeFileSync(path.join(require('os').tmpdir(), 'momotalk_selftest_about.png'), img2.toPNG());
          clearTimeout(timer);
          // 菜单结构断言：按当前 SHELL_LOCALE 动态校验全部菜单项与快捷键绑定
          const L = SHELL[SHELL_LOCALE] || SHELL['zh-CN'];
          const menu = Menu.getApplicationMenu();
          const menuItems = [];
          menu.items.forEach((mi) => {
            if (mi.submenu) mi.submenu.items.forEach((si) => {
              menuItems.push([mi.label, si.label, si.accelerator ? String(si.accelerator) : '', si.type]);
            });
          });
          const has = (mLabel, iLabel, acc) => menuItems.some(([m, l, a]) =>
            m === mLabel && l === iLabel && (acc === undefined || (acc ? a !== '' : a === '')));
          const menuOK = has(L.file, L.importData, true) && has(L.file, L.exportData, true)
            && has(L.file, L.exportImg, true) && has(L.file, L.backup, true)
            && has(L.window, L.alwaysOnTop, true)
            && menuItems.some(([m, l]) => m === L.lang && l === LANG_NAMES['zh-CN'])
            && menuItems.some(([m, l]) => m === L.lang && l === LANG_NAMES['ja'])
            && menuItems.filter(([m]) => m === L.lang).length >= 4;
          const i18nMarkers = { 'zh-CN': '导入', 'zh-TW': '匯入', en: 'Import', ja: 'インポート' };
          const localeOk = (result.importLabel || '') === (i18nMarkers[SHELL_LOCALE] || '导入');
          const ok = result.studentsStatus === 200
            && result.dropReady
            && result.voiceReady
            && result.aiReady
            && localeOk
            && menuOK
            && !result.bodyText.includes('无法读取学生资料')
            && !result.bodyText.includes('无法读取配置文件');
          if (!ok) {
            fail('page not healthy ' + JSON.stringify({ ...result, menuItems }));
          } else {
            console.log('SELFTEST_OK ' + JSON.stringify({ ...result, menuOK, menuCount: menuItems.length }));
            app.exit(0);
          }
        } catch (err) {
          fail(String(err));
        }
      });
    } else {
      // 语音服务兜底：仅在非自测模式、服务未运行且无实例时拉起
      setTimeout(() => {
        try {
          net.fetch('http://127.0.0.1:8000/api/v1/health', { signal: AbortSignal.timeout(2500) })
            .then((r) => { if (!r.ok) return tryFallback(); })
            .catch(() => tryFallback());
        } catch { tryFallback(); }
        async function tryFallback() {
          try {
            const py = IS_WIN ? path.join(VOICE_STUDIO_DIR, '.venv', 'Scripts', 'python.exe')
                              : path.join(VOICE_STUDIO_DIR, '.venv', 'bin', 'python');
            if (!fs.existsSync(py)) return;
            if (await isProcessRunning('voice-studio')) return;
            spawnHiddenBackground(py, ['-m', 'services.main'], {
              cwd: path.join(VOICE_STUDIO_DIR, 'src'),
            });
            console.log('[voice] voice-studio 服务已拉起');
          } catch {}
        }
      }, 2500);

      // Ollama 兜底 & 按需条件预热：先检查用户 AI 配置，仅在使用本地 Ollama 时拉起并按需预热实际选用的模型
      setTimeout(async () => {
        let aiCfg = { enabled: true, baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', visOn: true, visModel: 'qwen2.5vl:3b', visBaseUrl: '' };
        try {
          if (!win.isDestroyed()) {
            const raw = await win.webContents.executeJavaScript("localStorage.getItem('mmt_ai_settings_v1')");
            if (raw) aiCfg = { ...aiCfg, ...JSON.parse(raw) };
          }
        } catch {}
        if (aiCfg.enabled === false) return;

        const isOllamaUrl = (u) => /^https?:\/\/(127\.0\.0\.1|localhost):11434(\/|$)/i.test(String(u || ''));
        const needChatOllama = isOllamaUrl(aiCfg.baseUrl);
        const visTarget = aiCfg.visBaseUrl || aiCfg.baseUrl;
        const needVisOllama = aiCfg.visOn !== false && isOllamaUrl(visTarget);
        if (!needChatOllama && !needVisOllama) return;

        let ollamaOrigin = 'http://127.0.0.1:11434';
        try {
          ollamaOrigin = new URL(needChatOllama ? aiCfg.baseUrl : visTarget).origin;
        } catch {}

        const bin = findOllamaBin();
        try {
          const ver = await net.fetch(ollamaOrigin + '/api/version', { signal: AbortSignal.timeout(2500) });
          if (!ver.ok) throw new Error('not ok');
          if (IS_WIN && bin) {
            await healConsolelessWindowsOllama(bin, ollamaOrigin);
          }
        } catch {
          if (bin && !(await isProcessRunning('ollama'))) {
            spawnHiddenBackground(bin, ['serve']);
            console.log('[ollama] 服务不可达,已拉起 ollama serve');
          }
        }

        // 等待 2.5s 后先查已安装模型列表，仅对本机真实存在的模型做轻量预热
        setTimeout(async () => {
          let installedList = [];
          try {
            const tagsRes = await net.fetch(ollamaOrigin + '/api/tags', { signal: AbortSignal.timeout(3000) });
            if (tagsRes.ok) {
              const td = await tagsRes.json();
              installedList = (td && Array.isArray(td.models) ? td.models : []).map((m) => m.name || m.model).filter(Boolean);
            }
          } catch {}
          if (!installedList.length) return;
          const installed = new Set(installedList);
          const isEmbed = (n) => /embed|bge-|nomic-embed|mxbai-embed|all-minilm|snowflake-arctic-embed/i.test(String(n || ''));
          const isVis = (n) => /vl|vision|llava|bakllava|moondream|minicpm|internvl|cogvlm/i.test(String(n || ''));
          if (needChatOllama) {
            const chatModel = installed.has(aiCfg.model)
              ? aiCfg.model
              : (installedList.find((n) => !isEmbed(n) && !isVis(n)) || installedList.find((n) => !isEmbed(n)) || '');
            if (chatModel) {
              try {
                const res = await net.fetch(ollamaOrigin + '/api/generate', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ model: chatModel, prompt: ' ', stream: false, keep_alive: '30m', options: { num_predict: 1 } }),
                });
                if (res.ok) console.log('[prewarm] local model ready: ' + chatModel);
              } catch {}
            }
          }
          if (needVisOllama) {
            const visM = aiCfg.visModel || 'qwen2.5vl:3b';
            if (installed.has(visM)) {
              try {
                const res = await net.fetch(ollamaOrigin + '/api/generate', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ model: visM, prompt: ' ', stream: false, keep_alive: '30m', options: { num_predict: 1 } }),
                });
                if (res.ok) console.log('[prewarm] vision model ready: ' + visM);
              } catch {}
            }
          }
        }, 2500);
      }, 1500);
    }
  });
}

app.on('window-all-closed', () => app.quit());

module.exports = {
  spawnHiddenBackground,
  findConsolelessOllamaServePids,
  findOllamaBin,
  OLLAMA_INSTALL_CMD_MAC,
  OLLAMA_INSTALL_CMD_WIN,
  validateOllamaModelName,
  checkOllamaModelExists,
};
