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
const crypto = require('crypto');

const brandManifest = require('./core/brand-manifest');
const cafePack = require('./core/cafe-pack');
const ollamaCatalog = require('./core/ollama-catalog');
const proxyCore = require('./core/proxy');
const agentCatalog = require('./core/agent-catalog');
const agentTools = require('./core/agent-tools');
const agentMcp = require('./core/agent-mcp');
const agentPhase4 = require('./core/agent-phase4');
const openclawDesktop = require('./core/openclaw-desktop');

const WWW_ROOT = path.join(__dirname, 'www');
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const IS_LINUX = process.platform === 'linux';
const SELF_TEST = process.argv.includes('--self-test');
const CLI_LOCALE = (process.argv.find((a) => a.startsWith('--locale=')) || '').split('=')[1];

// 单实例锁前置：若已有实例在运行则直接退出，避免重复实例同步读取 ~1.1MB 扩展源码
const GOT_LOCK = SELF_TEST || app.requestSingleInstanceLock();
if (!GOT_LOCK) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
}

const readExtSrc = (filePath) => {
  if (!GOT_LOCK) return '';
  try { return fs.readFileSync(filePath, 'utf8'); } catch { return ''; }
};
const VOICE_STUDIO_DIR = process.env.MMT_VOICE_STUDIO_DIR || '';
const VOICE_SRC = readExtSrc(path.join(__dirname, 'voice-extension.js'));
const AI_SRC = readExtSrc(path.join(__dirname, 'ai-extension.js'));
const FEATURES_SRC = readExtSrc(path.join(__dirname, 'mmt-features.js'));
const CAFE_SRC = readExtSrc(path.join(__dirname, 'cafe-extension.js'));
const WALLPAPER_SRC = readExtSrc(path.join(__dirname, 'wallpaper-extension.js'));
const AGENT_CORE_SRCS = [
  'agent-catalog.js',
  'agent-tools.js',
  'agent-router.js',
  'agent-phase2.js',
  'agent-mcp.js',
  'agent-phase3.js',
  'agent-media-index.js',
  'agent-media-synth.js',
  'agent-phase4.js',
  'agent-react-loop.js',
  'weixin-ilink.js',
  'agent-openclaw.js',
].map((f) => readExtSrc(path.join(__dirname, 'core', f))).filter(Boolean);
const AGENT_SRC = readExtSrc(path.join(__dirname, 'agent-extension.js'));
const AGENT_P2_SRC = readExtSrc(path.join(__dirname, 'agent-phase2-extension.js'));
const AGENT_P3_SRC = readExtSrc(path.join(__dirname, 'agent-phase3-extension.js'));
const AGENT_P4_SRC = readExtSrc(path.join(__dirname, 'agent-phase4-extension.js'));
const AGENT_P5_WEIXIN_SRC = readExtSrc(path.join(__dirname, 'weixin-agent-extension.js'));
const LOCALE_JS = readExtSrc(path.join(__dirname, 'mmt-locale.js'));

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
  TOKEN = crypto.randomBytes(18).toString('base64url');
  if (GOT_LOCK) {
    try {
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      fs.writeFileSync(path.join(app.getPath('userData'), 'server-token'), TOKEN, { mode: 0o600 });
    } catch {}
  }
}
const BASE = '/' + TOKEN;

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
    backup: '备份数据（选择位置）', backupSelectDir: '选择自动备份保存目录', deployGuide: '新电脑部署指南', backupDone: '备份完成',
    cafeSelectPack: '选择 3D 咖啡厅外置资源包目录', cafeSelectBase: '选择创建 BA/models 的父目录',
    cafeImportStudents: '选择要导入的学生模型 (.glb)', cafeImportFurniture: '选择要导入的家具模型 (.glb)',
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
    backup: '備份資料（選擇位置）', backupSelectDir: '選擇自動備份儲存目錄', deployGuide: '新電腦部署指南', backupDone: '備份完成',
    cafeSelectPack: '選擇 3D 咖啡廳外置資源包目錄', cafeSelectBase: '選擇建立 BA/models 的上層目錄',
    cafeImportStudents: '選擇要匯入的學生模型 (.glb)', cafeImportFurniture: '選擇要匯入的家具模型 (.glb)',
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
    backup: 'Back Up Data (Choose Location)', backupSelectDir: 'Select Auto-Backup Folder', deployGuide: 'Deployment Guide', backupDone: 'Backup complete',
    cafeSelectPack: 'Select 3D Cafe Resource Pack Folder', cafeSelectBase: 'Select Parent Folder to Create BA/models',
    cafeImportStudents: 'Select Student Models to Import (.glb)', cafeImportFurniture: 'Select Furniture Models to Import (.glb)',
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
    backup: 'データをバックアップ（保存先を選択）', backupSelectDir: '自動バックアップ保存先フォルダを選択', deployGuide: '新PCセットアップガイド', backupDone: 'バックアップ完了',
    cafeSelectPack: '3D カフェ外部リソースフォルダを選択', cafeSelectBase: 'BA/models を作成する親フォルダを選択',
    cafeImportStudents: 'インポートする生徒モデル (.glb) を選択', cafeImportFurniture: 'インポートする家具モデル (.glb) を選択',
  },
};
const LANG_NAMES = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', en: 'English', ja: '日本語' };

const FJ_BRAND = brandManifest.createFjBrand(BASE, 'v' + app.getVersion());
const FJ_ASSETS = brandManifest.FJ_ASSETS;
const MIME = brandManifest.MIME_TYPES;

const {
  CAFE_PACK_EXTS,
  isDirSync,
  isFileSync,
  hasStructuredPackMarkers,
  hasAnyGlbRecursive,
  isValidCafePackDir,
  resolveCandidatePackRoot,
  initPackDirectory,
  safeResolvePackFile,
  safeResolvePackFileAsync,
  makeSafeModelSlug,
  looksLikeFurnitureEntry,
  scanCafePack,
  scanCafePackAsync,
  invalidateCafePackCache,
} = cafePack;

let cachedCafeConfig = null;
let cachedCafeConfigPath = '';

function cafeConfigFile() {
  return path.join(app.getPath('userData'), 'cafe-config.json');
}

function loadCafeConfig() {
  const fp = cafeConfigFile();
  if (cachedCafeConfig && cachedCafeConfigPath === fp) return { ...cachedCafeConfig };
  try {
    const raw = JSON.parse(fs.readFileSync(fp, 'utf8'));
    cachedCafeConfig = raw && typeof raw === 'object' ? raw : {};
    cachedCafeConfigPath = fp;
    return { ...cachedCafeConfig };
  } catch {
    return {};
  }
}

function saveCafeConfig(patch) {
  const cur = loadCafeConfig();
  const next = { ...cur, ...(patch || {}) };
  const fp = cafeConfigFile();
  cachedCafeConfig = next;
  cachedCafeConfigPath = fp;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), 'utf8');
  } catch {}
  return next;
}

function defaultNewModelsDir() {
  const candidates = [
    path.join(app.getPath('documents'), 'MomoTalk'),
    path.dirname(app.getPath('exe')),
  ];
  for (const base of candidates) {
    try {
      const target = path.join(base, 'BA', 'models');
      if (isDirSync(target)) return target;
      fs.accessSync(base, fs.constants.W_OK);
      return target;
    } catch {}
  }
  return path.join(app.getPath('documents'), 'MomoTalk', 'BA', 'models');
}

function prepareModelsDir(customBaseDir, persist = true) {
  let target = String(customBaseDir || '').trim();
  if (!target) {
    target = defaultNewModelsDir();
  } else {
    target = path.resolve(target);
    const b1 = path.basename(target).toLowerCase();
    const b2 = path.basename(path.dirname(target)).toLowerCase();
    if (b1 === 'models' && b2 === 'ba') {
      // already .../BA/models
    } else if (b1 === 'ba') {
      target = path.join(target, 'models');
    } else if (!isFileSync(path.join(target, 'pack.json')) && !isDirSync(path.join(target, 'all-animation'))) {
      target = path.join(target, 'BA', 'models');
    }
  }
  const out = initPackDirectory(target);
  if (persist) saveCafeConfig({ packDir: out.packDir });
  return out;
}

function resolveActiveCafePack() {
  const cfg = loadCafeConfig();
  const envDir = process.env.MMT_CAFE_PACK_DIR ? resolveCandidatePackRoot(process.env.MMT_CAFE_PACK_DIR) : '';
  if (envDir) {
    return { state: 'external-ready', packDir: envDir, configuredDir: envDir, dismissedGuide: !!cfg.dismissedGuide };
  }
  if (cfg.packDir) {
    const resolved = resolveCandidatePackRoot(cfg.packDir);
    if (resolved) {
      return { state: 'external-ready', packDir: resolved, configuredDir: cfg.packDir, dismissedGuide: !!cfg.dismissedGuide };
    }
    return { state: 'missing', packDir: '', configuredDir: cfg.packDir, dismissedGuide: !!cfg.dismissedGuide };
  }
  return { state: 'starter-only', packDir: '', configuredDir: '', dismissedGuide: !!cfg.dismissedGuide };
}

async function getCafeStatusPayloadAsync() {
  const act = resolveActiveCafePack();
  const scan = act.packDir ? await scanCafePackAsync(act.packDir) : { counts: { students: 0, furniture: 0 } };
  return {
    isDesktop: true,
    state: act.state,
    packDir: act.packDir,
    configuredDir: act.configuredDir,
    packBaseUrl: act.packDir ? (BASE + '/ba-pack') : '',
    defaultModelsDir: defaultNewModelsDir(),
    dismissedGuide: !!act.dismissedGuide,
    counts: scan.counts,
  };
}

// 页面顶栏拖拽移动窗口 + 各平台标题栏留白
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
` : (IS_MAC ? `
  .header, .chat-header, .more-header { padding-left: 80px !important; }
` : `
  .header, .chat-header, .more-header { padding-left: 12px !important; padding-right: 12px !important; }
`));

const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'SAMEORIGIN',
});
const HTML_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http://127.0.0.1:* https: http:; media-src 'self' data: blob: http://127.0.0.1:*; connect-src 'self' data: blob: http://127.0.0.1:* http://localhost:* https: http:; frame-src 'self' blob: data:; frame-ancestors 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'";

const rootRealCache = new Map();
const pickedVideoRegistry = new Map();

async function safeRealFileInside(rootDir, targetPath) {
  let rootReal = rootRealCache.get(rootDir);
  if (!rootReal) {
    try {
      rootReal = await fsp.realpath(rootDir);
      if (rootRealCache.size > 16) rootRealCache.clear();
      rootRealCache.set(rootDir, rootReal);
    } catch {
      return { ok: false, reason: 'not_found' };
    }
  }
  const rootPrefix = rootReal.endsWith(path.sep) ? rootReal : (rootReal + path.sep);
  let candReal;
  try {
    candReal = await fsp.realpath(targetPath);
  } catch (e) {
    return { ok: false, reason: e && e.code === 'ENOENT' ? 'not_found' : 'forbidden' };
  }
  if (!candReal.startsWith(rootPrefix)) {
    return { ok: false, reason: 'symlink_escape' };
  }
  try {
    const st = await fsp.stat(candReal);
    if (!st.isFile()) return { ok: false, reason: 'not_file' };
    return { ok: true, filePath: candReal, size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { ok: false, reason: 'not_found' };
  }
}

function streamFileResponse(req, res, filePath, size, contentType, extraHeaders = {}, mtimeMs = 0) {
  const etag = mtimeMs ? `W/"${size}-${Math.trunc(mtimeMs)}"` : '';
  const baseHeaders = {
    ...SECURITY_HEADERS,
    'Content-Type': contentType || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    ...(etag ? { ETag: etag } : {}),
    ...extraHeaders,
  };
  if (etag && req && req.headers && req.headers['if-none-match'] === etag && !req.headers.range) {
    res.writeHead(304, baseHeaders);
    res.end();
    return;
  }

  const isHead = req && req.method === 'HEAD';
  const rangeHdr = req && req.headers && req.headers.range;
  if (rangeHdr && size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHdr).trim());
    if (m) {
      let start = m[1] === '' ? 0 : parseInt(m[1], 10);
      let end = m[2] === '' ? (size - 1) : parseInt(m[2], 10);
      if (m[1] === '' && m[2] !== '') {
        start = Math.max(0, size - end);
        end = size - 1;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
        res.writeHead(416, { ...SECURITY_HEADERS, 'Content-Range': `bytes */${size}` });
        res.end();
        return;
      }
      end = Math.min(size - 1, end);
      const chunkLen = (end - start) + 1;
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(chunkLen),
      });
      if (isHead) { res.end(); return; }
      const s = fs.createReadStream(filePath, { start, end });
      const cleanup = () => { if (!s.destroyed) s.destroy(); };
      res.on('close', () => { if (!res.writableEnded) cleanup(); });
      s.on('error', () => { try { res.destroy(); } catch {} });
      s.pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': String(size),
  });
  if (isHead) { res.end(); return; }
  const s = fs.createReadStream(filePath);
  res.on('close', () => { if (!res.writableEnded && !s.destroyed) s.destroy(); });
  s.on('error', () => { try { res.destroy(); } catch {} });
  s.pipe(res);
}

function startStaticServer() {
  let cachedHtmlMtime = 0;
  let cachedHtmlRaw = null;
  let cachedRenderedKey = '';
  let cachedRenderedBuf = null;
  const rootIndexHtml = path.join(WWW_ROOT, 'index.html');
  const userImgRe = /^[A-Za-z0-9._-]+\.(png|jpe?g|gif|webp)$/i;
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        let rawPath = '';
        try {
          rawPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
        } catch {
          res.writeHead(400, SECURITY_HEADERS);
          res.end('Bad Request');
          return;
        }
        // 用户发送的图片：/u/<文件名>（URL 需跨重启稳定；严格校验 basename 与 realpath 防路径/符号链接穿越）
        if (rawPath.startsWith('/u/')) {
          const safeName = rawPath.slice(3);
          if (!userImgRe.test(safeName)) { res.writeHead(403, SECURITY_HEADERS); res.end('Forbidden'); return; }
          const imgDir = path.join(app.getPath('userData'), 'images');
          const imgPath = path.join(imgDir, safeName);
          const resolved = await safeRealFileInside(imgDir, imgPath);
          if (!resolved.ok) {
            const isNotFound = resolved.reason === 'not_found' || resolved.reason === 'not_file';
            res.writeHead(isNotFound ? 404 : 403, SECURITY_HEADERS);
            res.end(isNotFound ? 'Not Found' : 'Forbidden');
            return;
          }
          const ext = path.extname(safeName).toLowerCase();
          const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
          streamFileResponse(req, res, resolved.filePath, resolved.size, types[ext] || 'application/octet-stream', { 'Cache-Control': 'public, max-age=3600' }, resolved.mtimeMs);
          return;
        }
        if (!rawPath.startsWith(BASE + '/')) {
          res.writeHead(403, SECURITY_HEADERS);
          res.end('Forbidden');
          return;
        }
        const urlPath = rawPath.slice(BASE.length) || '/';
        if (urlPath.startsWith('/picked-video/')) {
          const vidId = urlPath.slice('/picked-video/'.length);
          const vPath = pickedVideoRegistry.get(vidId);
          if (!vPath) { res.writeHead(404, SECURITY_HEADERS); res.end('Not Found'); return; }
          try {
            const st = await fsp.stat(vPath);
            if (!st.isFile()) { res.writeHead(404, SECURITY_HEADERS); res.end('Not Found'); return; }
            const vExt = path.extname(vPath).toLowerCase();
            const vTypes = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska' };
            streamFileResponse(req, res, vPath, st.size, vTypes[vExt] || 'application/octet-stream', { 'Cache-Control': 'no-store' }, st.mtimeMs);
          } catch {
            res.writeHead(404, SECURITY_HEADERS); res.end('Not Found');
          }
          return;
        }
        if (urlPath === '/docs/deploy-guide.pdf') {
          const pd = path.join(process.resourcesPath || path.join(__dirname, 'build', 'docs'), 'docs', 'MomoTalk-部署指南.pdf');
          const fallback = path.join(__dirname, 'build', 'docs', 'MomoTalk-部署指南.pdf');
          for (const fp of [pd, fallback]) {
            try {
              const st = await fsp.stat(fp);
              if (st.isFile()) {
                streamFileResponse(req, res, fp, st.size, 'application/pdf', { 'Cache-Control': 'public, max-age=3600' }, st.mtimeMs);
                return;
              }
            } catch {}
          }
          res.writeHead(404, SECURITY_HEADERS); res.end('Not Found'); return;
        }
        if (urlPath === '/voice/trump.pth') {
          const p = path.join(process.resourcesPath || path.join(__dirname, 'build', 'voice'), 'voice', 'trump.pth');
          const fallback = path.join(__dirname, 'build', 'voice', 'trump.pth');
          for (const fp of [p, fallback]) {
            try {
              const st = await fsp.stat(fp);
              if (st.isFile()) {
                streamFileResponse(req, res, fp, st.size, 'application/octet-stream', { 'Cache-Control': 'public, max-age=3600' }, st.mtimeMs);
                return;
              }
            } catch {}
          }
          res.writeHead(404, SECURITY_HEADERS); res.end('Not Found'); return;
        }
        if (urlPath.startsWith('/ba-pack/')) {
          const act = resolveActiveCafePack();
          if (!act.packDir) {
            res.writeHead(404, SECURITY_HEADERS); res.end('External Cafe Pack Not Mounted'); return;
          }
          const relPackPath = urlPath.slice('/ba-pack/'.length);
          if (relPackPath === '__scan.json') {
            const scan = await scanCafePackAsync(act.packDir);
            const buf = Buffer.from(JSON.stringify({
              version: 2,
              state: act.state,
              counts: scan.counts,
              pack: scan.pack || null,
              students: scan.students,
              furniture: scan.furniture,
              byMmtId: (scan.studentMap && scan.studentMap.byMmtId) || {},
              byNameCn: (scan.studentMap && scan.studentMap.byNameCn) || {},
              interactions: scan.interactions || null,
            }), 'utf8');
            res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': MIME['.json'], 'Content-Length': String(buf.length), 'Cache-Control': 'no-store' });
            res.end(buf);
            return;
          }
          const resolved = await safeResolvePackFileAsync(act.packDir, relPackPath, { alreadyDecoded: true });
          if (!resolved.ok) {
            res.writeHead(resolved.reason === 'not_found' ? 404 : 403, SECURITY_HEADERS);
            res.end(resolved.reason === 'not_found' ? 'Not Found' : 'Forbidden');
            return;
          }
          streamFileResponse(req, res, resolved.filePath, resolved.size, MIME[resolved.ext] || 'application/octet-stream', { 'Cache-Control': 'public, max-age=3600' }, resolved.mtimeMs);
          return;
        }
        if (urlPath.startsWith('/__fj/')) {
          const hit = Object.prototype.hasOwnProperty.call(FJ_ASSETS, urlPath) ? FJ_ASSETS[urlPath] : null;
          if (!hit) { res.writeHead(404, SECURITY_HEADERS); res.end('Not Found'); return; }
          const resolved = await safeRealFileInside(__dirname, path.join(__dirname, ...hit.rel));
          if (!resolved.ok) {
            res.writeHead(resolved.reason === 'not_found' ? 404 : 403, SECURITY_HEADERS);
            res.end(resolved.reason === 'not_found' ? 'Not Found' : 'Forbidden');
            return;
          }
          streamFileResponse(req, res, resolved.filePath, resolved.size, hit.mime, { 'Cache-Control': 'public, max-age=3600' }, resolved.mtimeMs);
          return;
        }
        let filePath = path.normalize(path.join(WWW_ROOT, urlPath));
        if (!filePath.startsWith(WWW_ROOT + path.sep) && filePath !== WWW_ROOT) {
          res.writeHead(403, SECURITY_HEADERS);
          res.end('Forbidden');
          return;
        }
        let resolvedWww = await safeRealFileInside(WWW_ROOT, filePath);
        if (!resolvedWww.ok && resolvedWww.reason === 'not_file') {
          filePath = path.join(filePath, 'index.html');
          resolvedWww = await safeRealFileInside(WWW_ROOT, filePath);
        }
        if (!resolvedWww.ok) {
          const isNotFound = resolvedWww.reason === 'not_found' || resolvedWww.reason === 'not_file';
          res.writeHead(isNotFound ? 404 : 403, SECURITY_HEADERS);
          res.end(isNotFound ? 'Not Found' : 'Forbidden');
          return;
        }
        const rootIndexReal = path.join(rootRealCache.get(WWW_ROOT) || WWW_ROOT, 'index.html');
        const isRootIndex = (IS_MAC || IS_WIN)
          ? resolvedWww.filePath.toLowerCase() === rootIndexReal.toLowerCase()
          : resolvedWww.filePath === rootIndexReal;
        if (isRootIndex) {
          try {
            if (!cachedHtmlRaw || resolvedWww.mtimeMs !== cachedHtmlMtime) {
              cachedHtmlRaw = await fsp.readFile(resolvedWww.filePath, 'utf8');
              cachedHtmlMtime = resolvedWww.mtimeMs;
              cachedRenderedKey = '';
              cachedRenderedBuf = null;
            }
            const renderKey = `${cachedHtmlMtime}:${SHELL_LOCALE}`;
            if (!cachedRenderedBuf || cachedRenderedKey !== renderKey) {
              // 用函数替换避免 LOCALE_JS 中若含 $& / $' 触发正则反向引用破坏脚本；同时内联 FRAME_CSS 消除首帧顶栏跳动并移除弃用 + 按钮
              const localeJsSrc = LOCALE_JS || (() => { try { return fs.readFileSync(path.join(__dirname, 'mmt-locale.js'), 'utf8'); } catch { return ''; } })();
              const inject = `<meta charset="UTF-8"><style id="mmt-frame-css">${FRAME_CSS}</style><script>window.__MMT_LOCALE=${JSON.stringify(SHELL_LOCALE)};window.__MMT_FJ=${JSON.stringify(FJ_BRAND)};</script><script>${localeJsSrc}</script>`;
              const html = cachedHtmlRaw
                .replace('<meta charset="UTF-8">', () => inject)
                .replace(/<div\s+class="nav-add"[\s\S]*?<\/div>\s*/i, '');
              cachedRenderedBuf = Buffer.from(html, 'utf8');
              cachedRenderedKey = renderKey;
            }
            res.writeHead(200, {
              ...SECURITY_HEADERS,
              'Content-Security-Policy': HTML_CSP,
              'Content-Type': MIME['.html'],
              'Content-Length': String(cachedRenderedBuf.length),
              'Cache-Control': 'no-store',
            });
            res.end(req.method === 'HEAD' ? undefined : cachedRenderedBuf);
            return;
          } catch {
            if (!res.headersSent) {
              res.writeHead(500, SECURITY_HEADERS);
              res.end('Internal Error');
            }
            return;
          }
        }
        const ext = path.extname(resolvedWww.filePath).toLowerCase();
        const type = MIME[ext] || 'application/octet-stream';
        const isStaticImmutable = urlPath.startsWith('/resources/emoji/') || urlPath.startsWith('/cafe/vendor/');
        const extra = ext === '.html'
          ? { 'Content-Security-Policy': HTML_CSP, 'Cache-Control': 'no-cache' }
          : { 'Cache-Control': isStaticImmutable ? 'public, max-age=86400' : 'no-cache' };
        streamFileResponse(req, res, resolvedWww.filePath, resolvedWww.size, type, extra, resolvedWww.mtimeMs);
      } catch {
        if (!res.headersSent) {
          res.writeHead(500, SECURITY_HEADERS);
          res.end('Internal Error');
        } else {
          try { res.destroy(); } catch {}
        }
      }
    });
    // 固定端口 43110：localStorage 按源隔离，端口必须稳定；正式运行时若被占用则拒绝静默漂移，测试/自测允许递增
    const allowFallback = !GOT_LOCK || SELF_TEST || Boolean(arguments[0] && arguments[0].allowPortFallback);
    let attempt = 0;
    const onError = (e) => {
      if (e && e.code === 'EADDRINUSE' && allowFallback) tryListen();
      else {
        server.removeListener('error', onError);
        reject(e);
      }
    };
    server.on('error', onError);
    server.once('listening', () => {
      server.removeListener('error', onError);
      server.on('error', () => {});
      activeHttpServer = server;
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

let activeHttpServer = null;
function stopStaticServer() {
  return new Promise((resolve) => {
    if (activeHttpServer) {
      const s = activeHttpServer;
      activeHttpServer = null;
      if (typeof s.closeAllConnections === 'function') {
        try { s.closeAllConnections(); } catch {}
      }
      s.close(() => resolve());
    } else {
      resolve();
    }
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
    titleBarStyle: IS_MAC ? 'hiddenInset' : (IS_WIN ? 'hidden' : 'default'),
    ...(IS_WIN ? { autoHideMenuBar: true, titleBarOverlay: { color: '#e56d84', symbolColor: '#ffffff', height: 36 } } : {}),
    ...(IS_LINUX ? { autoHideMenuBar: true } : {}),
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
  if (win.webContents && win.webContents.session && typeof win.webContents.session.setPermissionRequestHandler === 'function') {
    win.webContents.session.setPermissionRequestHandler((wc, permission, callback, details) => {
      const reqUrl = String((details && details.requestingUrl) || (wc && typeof wc.getURL === 'function' ? wc.getURL() : '') || '');
      if (permission === 'media' && reqUrl.startsWith(allowedBaseUrl)) {
        callback(true);
        return;
      }
      callback(false);
    });
  }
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

  // 页面触发的下载（导出学生数据等）使用 Chromium 原生非阻塞保存对话框，不阻塞主进程与静态服
  win.webContents.session.on('will-download', (_e, item) => {
    if (typeof item.setSaveDialogOptions === 'function') {
      item.setSaveDialogOptions({ defaultPath: item.getFilename() });
    }
  });

  win.webContents.on('dom-ready', async () => {
    const safeExec = async (src, label) => {
      if (!src || win.isDestroyed()) return;
      try {
        await win.webContents.executeJavaScript(src);
      } catch (err) {
        console.warn(`[ext-inject] ${label} failed:`, String((err && err.message) || err));
      }
    };
    if (win.isDestroyed()) return;
    // FRAME_CSS 已在静态服务首屏内联，此处仅做兜底（例如外部导航或重载）
    try { await win.webContents.insertCSS(FRAME_CSS); } catch {}
    for (let i = 0; i < AGENT_CORE_SRCS.length; i++) {
      if (win.isDestroyed()) return;
      await safeExec(AGENT_CORE_SRCS[i], `core[${i}]`);
    }
    await safeExec(VOICE_SRC, 'voice-extension');
    await safeExec(AI_SRC, 'ai-extension');
    await safeExec(FEATURES_SRC, 'mmt-features');
    await safeExec(CAFE_SRC, 'cafe-extension');
    if (WALLPAPER_SRC && !win.isDestroyed()) {
      try { await win.webContents.executeJavaScript(WALLPAPER_SRC); } catch (e) { console.warn('[ext-inject] wallpaper failed:', String((e && e.message) || e)); }
    }
    if (AGENT_SRC && !win.isDestroyed()) {
      try { await win.webContents.executeJavaScript(AGENT_SRC); } catch (e) { console.warn('[ext-inject] agent failed:', String((e && e.message) || e)); }
    }
    await safeExec(AGENT_P2_SRC, 'agent-phase2');
    await safeExec(AGENT_P3_SRC, 'agent-phase3');
    await safeExec(AGENT_P4_SRC, 'agent-phase4');
    await safeExec(AGENT_P5_WEIXIN_SRC, 'weixin-agent');
    // 拖入 .json 文件直接走页面自身的导入管线
    await safeExec(`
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
    `, 'json-drop');
  });

  win.on('close', () => {
    try {
      if (win._mmtCafeMode && win._mmtCafeMode !== 'chat') {
        saveCafeConfig({ lastCafeBounds: win.getBounds() });
        if (win._mmtChatBounds) {
          fs.writeFileSync(boundsFile(), JSON.stringify(win._mmtChatBounds));
          return;
        }
      }
      fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds()));
    } catch {}
  });
  return win;
}

function setCafeLayoutMode(win, mode) {
  if (!win || win.isDestroyed()) return { ok: false };
  const targetMode = (mode === 'cafe' || mode === 'split') ? mode : 'chat';
  const curMode = win._mmtCafeMode || 'chat';
  if (targetMode === curMode) return { ok: true, mode: targetMode };
  try {
    const curBounds = win.getBounds();
    if (targetMode === 'cafe' || targetMode === 'split') {
      if (curMode === 'chat') {
        win._mmtChatBounds = curBounds;
      }
      if (curBounds.width < 920) {
        const cfg = loadCafeConfig();
        const wa = screen.getDisplayMatching(curBounds).workArea;
        const savedCafe = cfg.lastCafeBounds || {};
        const desiredW = Math.min(wa.width - 40, Math.max(960, Number(savedCafe.width) || 1120));
        const desiredH = Math.min(wa.height - 40, Math.max(660, Number(savedCafe.height) || 740));
        const nextX = Math.max(wa.x, Math.min(wa.x + wa.width - desiredW, Math.round(curBounds.x - (desiredW - curBounds.width) / 2)));
        const nextY = Math.max(wa.y, Math.min(wa.y + wa.height - desiredH, Math.round(curBounds.y - (desiredH - curBounds.height) / 2)));
        win.setBounds({ x: nextX, y: nextY, width: desiredW, height: desiredH });
      }
    } else {
      saveCafeConfig({ lastCafeBounds: curBounds });
      if (win._mmtChatBounds) {
        if (typeof win.isMaximized === 'function' && win.isMaximized()) win.unmaximize();
        win.setBounds(win._mmtChatBounds);
      }
    }
    win._mmtCafeMode = targetMode;
    return { ok: true, mode: targetMode };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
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
    const rawJson = await win.webContents.executeJavaScript('JSON.stringify(localStorage)');
    const snapshot = JSON.parse(rawJson || '{}');
    let baseExport = { version: 5, exportedAt: new Date().toISOString() };
    try {
      baseExport = Object.assign(baseExport, {
        myStudents: JSON.parse(snapshot.momotalk_my_students_v7 || '[]'),
        customStudents: JSON.parse(snapshot.momotalk_custom_students_v1 || '[]'),
        chats: JSON.parse(snapshot.momotalk_chats_v8 || '{}'),
      });
    } catch {}
    baseExport.mmtWebStorage = snapshot;
    const data = JSON.stringify(baseExport, null, 2);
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

function getDefaultAutoBackupDir() {
  return path.join(app.getPath('userData'), 'backups');
}

function getAutoBackupConfigPath() {
  return path.join(app.getPath('userData'), 'mmt-backup-config.json');
}

function readAutoBackupConfig() {
  try {
    const raw = fs.readFileSync(getAutoBackupConfigPath(), 'utf8');
    const obj = JSON.parse(raw);
    return (obj && typeof obj === 'object') ? obj : {};
  } catch {
    return {};
  }
}

function saveAutoBackupConfig(cfg) {
  const dir = path.dirname(getAutoBackupConfigPath());
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  fs.writeFileSync(getAutoBackupConfigPath(), JSON.stringify(cfg || {}, null, 2), 'utf8');
}

function sanitizeAutoBackupFilename(raw) {
  const base = path.basename(String(raw || '').trim());
  let cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!cleaned) cleaned = 'momotalk_autobackup.json';
  if (!/\.json$/i.test(cleaned)) cleaned += '.json';
  if (cleaned.length > 120) cleaned = cleaned.slice(0, 115) + '.json';
  return cleaned;
}

function getAutoBackupConfigPayload() {
  const defaultDirPath = getDefaultAutoBackupDir();
  const cfg = readAutoBackupConfig();
  const rawCustom = typeof cfg.dirPath === 'string' ? cfg.dirPath.trim() : '';
  const isCustom = Boolean(rawCustom && path.isAbsolute(rawCustom));
  const dirPath = isCustom ? path.resolve(rawCustom) : defaultDirPath;
  return {
    canChooseDir: true,
    dirPath,
    defaultDirPath,
    isCustom,
    storageMode: 'fs',
  };
}

async function writeAutoBackupFile(filename, jsonText) {
  if (typeof jsonText !== 'string') {
    return { ok: false, error: 'invalid backup payload' };
  }
  if (Buffer.byteLength(jsonText, 'utf8') > 64 * 1024 * 1024) {
    return { ok: false, error: 'backup payload too large' };
  }
  try {
    const cfg = getAutoBackupConfigPayload();
    const activeDir = cfg.dirPath;
    await fsp.mkdir(activeDir, { recursive: true });
    const safeName = sanitizeAutoBackupFilename(filename);
    const fullPath = path.join(activeDir, safeName);
    if (path.dirname(path.resolve(fullPath)) !== path.resolve(activeDir)) {
      return { ok: false, error: 'invalid backup path' };
    }
    await fsp.writeFile(fullPath, jsonText, 'utf8');
    return {
      ok: true,
      filePath: fullPath,
      dirPath: activeDir,
      location: fullPath,
      storageMode: 'fs',
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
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
  if (IS_WIN) return; // Windows 下 app.setBadgeCount 为空操作，彻底省去后台 IPC 轮询
  const syncOnce = async () => {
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
  // 首次载入同步一次；后续未读变更由渲染进程通过 mmtShell.setUnread 实时推送，避免 focus/blur 反复执行脚本
  win.webContents.on('did-finish-load', syncOnce);
}
if (typeof ipcMain.on === 'function') {
  ipcMain.on('mmt-shell:unread', (_e, count) => {
    if (!IS_WIN) {
      try { app.setBadgeCount(Math.max(0, Number(count) || 0)); } catch {}
    }
  });
}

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
    const name = 'img-' + Date.now() + '-' + crypto.randomBytes(12).toString('hex') + '.' + ext;
    await fsp.writeFile(path.join(dir, name), rawBuf);
    return 'http://127.0.0.1:' + servingPort + '/u/' + name;
  } catch { return null; }
});

// 图源列表：用户发送过的图片（供 AI 回复引用，最新的在前，限制并发防 FD 耗尽）
ipcMain.handle('mmt-images:list', async () => {
  try {
    const dir = path.join(app.getPath('userData'), 'images');
    const files = (await fsp.readdir(dir)).filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f));
    const statList = [];
    const BATCH = 16;
    for (let i = 0; i < files.length; i += BATCH) {
      const slice = files.slice(i, i + BATCH);
      const res = await Promise.all(slice.map(async (f) => {
        try {
          const p = path.join(dir, f);
          const st = await fsp.stat(p);
          if (st.size < 300) return null; // 1x1 测试图约 70~120B
          return { name: f, p, mtime: st.mtimeMs };
        } catch { return null; }
      }));
      for (const it of res) if (it) statList.push(it);
    }
    statList.sort((a, b) => b.mtime - a.mtime);
    const out = [];
    for (const item of statList) {
      if (out.length >= 12) break;
      try {
        if (/\.png$/i.test(item.name)) {
          const fh = await fsp.open(item.p, 'r');
          try {
            const buf = Buffer.alloc(24);
            await fh.read(buf, 0, 24, 0);
            if (buf.slice(12, 16).toString('ascii') === 'IHDR') {
              if (buf.readUInt32BE(16) < 16 || buf.readUInt32BE(20) < 16) continue;
            }
          } finally {
            await fh.close();
          }
        }
        out.push({ name: item.name, url: 'http://127.0.0.1:' + servingPort + '/u/' + item.name, mtime: item.mtime });
      } catch {}
    }
    return out;
  } catch { return []; }
});

// 「更多 → 其它选项」：语言切换 / 窗口置顶 / 备份 / 清空（渲染进程经桥调用）
ipcMain.handle('mmt-shell:set-locale', (_e, loc) => { switchLocale(String(loc)); return true; });
ipcMain.handle('mmt-shell:deploy-guide', async () => {
  const candidates = [
    path.join(process.resourcesPath || '', 'docs', 'MomoTalk-部署指南.pdf'),
    path.join(__dirname, 'build', 'docs', 'MomoTalk-部署指南.pdf'),
  ];
  for (const p of candidates) {
    try {
      const st = await fsp.stat(p);
      if (st.isFile()) {
        const err = await shell.openPath(p);
        return !err;
      }
    } catch {}
  }
  return false;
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
ipcMain.handle('mmt-data:backup', async (e) => { await backupAllData(BrowserWindow.fromWebContents(e.sender)); return true; });
ipcMain.handle('mmt-backup:get-config', () => getAutoBackupConfigPayload());
ipcMain.handle('mmt-backup:select-dir', async (e) => {
  const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
  const L = SHELL[SHELL_LOCALE] || SHELL['zh-CN'];
  const cur = getAutoBackupConfigPayload();
  const { canceled, filePaths } = await dialog.showOpenDialog(w, {
    title: L.backupSelectDir,
    defaultPath: cur.dirPath,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths || !filePaths[0]) {
    return { ok: false, canceled: true, ...getAutoBackupConfigPayload() };
  }
  const chosen = path.resolve(filePaths[0]);
  saveAutoBackupConfig({ dirPath: chosen });
  return { ok: true, ...getAutoBackupConfigPayload() };
});
ipcMain.handle('mmt-backup:reset-dir', () => {
  saveAutoBackupConfig({ dirPath: '' });
  return { ok: true, ...getAutoBackupConfigPayload() };
});
ipcMain.handle('mmt-backup:open-dir', async () => {
  const cfg = getAutoBackupConfigPayload();
  try {
    await fsp.mkdir(cfg.dirPath, { recursive: true });
    const err = await shell.openPath(cfg.dirPath);
    if (err) return { ok: false, error: err, dirPath: cfg.dirPath };
    return { ok: true, dirPath: cfg.dirPath };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});
ipcMain.handle('mmt-backup:write', async (_e, { filename, jsonText } = {}) => writeAutoBackupFile(filename, jsonText));
ipcMain.handle('mmt-cafe:get-status', () => getCafeStatusPayloadAsync());
ipcMain.handle('mmt-cafe:select-pack-dir', async (e) => {
  const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
  const L = SHELL[SHELL_LOCALE] || SHELL['zh-CN'];
  const { canceled, filePaths } = await dialog.showOpenDialog(w, {
    title: L.cafeSelectPack,
    properties: ['openDirectory'],
  });
  if (canceled || !filePaths || !filePaths[0]) return { canceled: true, ...(await getCafeStatusPayloadAsync()) };
  const chosen = filePaths[0];
  const resolved = resolveCandidatePackRoot(chosen);
  if (!resolved || !isValidCafePackDir(resolved)) {
    return { ok: false, invalid: true, chosen, ...(await getCafeStatusPayloadAsync()) };
  }
  invalidateCafePackCache(resolved);
  saveCafeConfig({ packDir: resolved });
  return { ok: true, ...(await getCafeStatusPayloadAsync()) };
});
ipcMain.handle('mmt-cafe:prepare-models-dir', async (e, { pickParent } = {}) => {
  // 安全边界：禁止渲染进程传入任意文件系统路径，仅允许默认目录或经原生系统目录选择器选定的目录
  let chosenBase = '';
  if (pickParent) {
    const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
    const L = SHELL[SHELL_LOCALE] || SHELL['zh-CN'];
    const { canceled, filePaths } = await dialog.showOpenDialog(w, {
      title: L.cafeSelectBase,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths || !filePaths[0]) return { canceled: true, ...(await getCafeStatusPayloadAsync()) };
    chosenBase = filePaths[0];
  }
  const res = prepareModelsDir(chosenBase, true);
  return { ...res, ...(await getCafeStatusPayloadAsync()) };
});
ipcMain.handle('mmt-cafe:open-pack-dir', async () => {
  const act = resolveActiveCafePack();
  const target = act.packDir || prepareModelsDir('', true).packDir;
  if (target && isDirSync(target)) {
    const err = await shell.openPath(target);
    if (err) return { ok: false, error: err, packDir: target };
    return { ok: true, packDir: target };
  }
  return { ok: false };
});
ipcMain.handle('mmt-cafe:import-model-files', async (e, { kind } = {}) => {
  const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
  const L = SHELL[SHELL_LOCALE] || SHELL['zh-CN'];
  const targetKind = kind === 'furniture' ? 'furniture' : 'student';
  const act = resolveActiveCafePack();
  let packDir = act.packDir;
  if (!packDir) {
    const dirPick = await dialog.showOpenDialog(w, {
      title: L.cafeSelectBase,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (dirPick.canceled || !dirPick.filePaths || !dirPick.filePaths[0]) {
      return { canceled: true, ...(await getCafeStatusPayloadAsync()) };
    }
    const pickedDir = dirPick.filePaths[0];
    const cand = resolveCandidatePackRoot(pickedDir);
    if (cand && cafePack.isValidCafePackDir(cand)) {
      packDir = cand;
    } else {
      packDir = prepareModelsDir(pickedDir, true).packDir;
    }
    saveCafeConfig({ packDir });
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(w, {
    title: targetKind === 'furniture' ? L.cafeImportFurniture : L.cafeImportStudents,
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '3D glTF Binary (*.glb)', extensions: ['glb'] }],
  });
  if (canceled || !filePaths || !filePaths.length) return { canceled: true, ...(await getCafeStatusPayloadAsync()) };
  const subRoot = path.join(packDir, targetKind === 'furniture' ? 'cafe' : 'all-animation');
  await fsp.mkdir(subRoot, { recursive: true });
  const customFile = path.join(packDir, 'custom-models.json');
  let customMeta = { students: [], furniture: [] };
  try {
    const parsed = JSON.parse(await fsp.readFile(customFile, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      customMeta = {
        students: Array.isArray(parsed.students) ? parsed.students : [],
        furniture: Array.isArray(parsed.furniture) ? parsed.furniture : [],
      };
    }
  } catch {}
  const imported = [];
  for (const srcFile of filePaths) {
    try {
      const rawStem = path.basename(srcFile, path.extname(srcFile));
      const stem = makeSafeModelSlug(rawStem);
      const dstDir = path.join(subRoot, stem);
      await fsp.mkdir(dstDir, { recursive: true });
      const dstFile = path.join(dstDir, stem + '.glb');
      if (path.resolve(srcFile).toLowerCase() !== path.resolve(dstFile).toLowerCase()) {
        await fsp.copyFile(srcFile, dstFile);
      }
      const bytes = (await fsp.stat(dstFile)).size;
      const displayLabel = rawStem.replace(/_/g, ' ');
      if (targetKind === 'furniture') {
        const entry = {
          id: stem,
          file: `cafe/${stem}/${stem}.glb`,
          bytes,
          theme: 'custom',
          themeCn: '自定义导入',
          category: 'decor',
          categoryCn: '自定义家具',
          name: displayLabel,
          size: [1.0, 0.9, 1.0],
          gridW: 2,
          gridD: 2,
          walkable: false,
          interactSlots: [{ id: 'admire_0', type: 'admire', offset: [0, 0, 0.8], yaw: Math.PI, socialPair: false, emotes: ['✨', '♪'] }],
        };
        const exIdx = customMeta.furniture.findIndex((x) => x.id === stem);
        if (exIdx >= 0) customMeta.furniture[exIdx] = entry;
        else customMeta.furniture.push(entry);
      } else {
        const entry = {
          modelId: stem,
          glb: `all-animation/${stem}/${stem}.glb`,
          glbMb: Number((bytes / 1048576).toFixed(3)),
          animationsCount: 0,
          hasMouthAtlas: true,
          matched: false,
          nameCn: displayLabel,
          nameEn: stem.replace(/_/g, ' '),
        };
        const exIdx = customMeta.students.findIndex((x) => x.modelId === stem);
        if (exIdx >= 0) customMeta.students[exIdx] = entry;
        else customMeta.students.push(entry);
      }
      imported.push(stem);
    } catch {}
  }
  if (imported.length) {
    try { await fsp.writeFile(customFile, JSON.stringify(customMeta, null, 2), 'utf8'); } catch {}
    invalidateCafePackCache(packDir);
    saveCafeConfig({ packDir });
  }
  return { ok: imported.length > 0, imported, importedKind: targetKind, ...(await getCafeStatusPayloadAsync()) };
});
ipcMain.handle('mmt-cafe:clear-pack-dir', async () => {
  saveCafeConfig({ packDir: '' });
  return { ok: true, ...(await getCafeStatusPayloadAsync()) };
});
ipcMain.handle('mmt-cafe:set-dismissed-guide', (_e, flag) => {
  saveCafeConfig({ dismissedGuide: !!flag });
  return { ok: true, dismissedGuide: !!flag };
});
ipcMain.handle('mmt-cafe:set-layout-mode', (e, mode) => {
  const w = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
  return setCafeLayoutMode(w, mode);
});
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

// 基础 TTS：macOS say+afconvert / Windows PowerShell System.Speech / Linux espeak-ng|espeak 转 WAV（全程本地）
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
    if (IS_LINUX) {
      const rateArg = String(Math.max(80, Math.min(360, wpm)));
      let synthesized = false;
      for (const bin of ['espeak-ng', 'espeak']) {
        try {
          await run(bin, ['-w', wav, '-v', 'zh', '-s', rateArg, '--', cleanText], { timeout: 30000 });
          synthesized = true;
          break;
        } catch {}
      }
      if (!synthesized) return null;
      const buf = await fsp.readFile(wav);
      return { b64: buf.toString('base64'), mime: 'audio/wav' };
    }
    const macWpm = String(Math.max(80, Math.min(360, wpm)));
    await run('say', ['-o', aiff, '-r', macWpm, '--', cleanText], { timeout: 30000 });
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

const {
  OLLAMA_INSTALL_CMD_MAC_OFFICIAL,
  OLLAMA_INSTALL_CMD_WIN_OFFICIAL,
  OLLAMA_CN_MIRROR_BASES,
  OLLAMA_CN_SH_MIRRORS,
  buildOllamaWinInstallCmd,
  buildOllamaMacInstallCmd,
  OLLAMA_INSTALL_CMD_WIN,
  OLLAMA_INSTALL_CMD_MAC,
  CHINA_OLLAMA_MIRROR_MAP,
  validateOllamaModelName,
  resolveOllamaMirrorTarget,
} = ollamaCatalog;

function checkOllamaModelExists(rawModel, fetchImpl, opts = {}) {
  const fn = fetchImpl || (net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch);
  return ollamaCatalog.checkOllamaModelExists(rawModel, fn, opts);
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

async function scanLocalOllamaManifestsAsync() {
  const out = new Set();
  try {
    const modelsRoot = process.env.OLLAMA_MODELS || path.join(require('os').homedir(), '.ollama', 'models');
    const manifestsDir = path.join(modelsRoot, 'manifests');
    const registries = (await fsp.readdir(manifestsDir, { withFileTypes: true })).filter((d) => d.isDirectory());
    for (const reg of registries) {
      const regPath = path.join(manifestsDir, reg.name);
      let namespaces = [];
      try { namespaces = (await fsp.readdir(regPath, { withFileTypes: true })).filter((d) => d.isDirectory()); } catch { continue; }
      for (const ns of namespaces) {
        const nsPath = path.join(regPath, ns.name);
        let repos = [];
        try { repos = (await fsp.readdir(nsPath, { withFileTypes: true })).filter((d) => d.isDirectory()); } catch { continue; }
        for (const repo of repos) {
          const repoPath = path.join(nsPath, repo.name);
          let tags = [];
          try { tags = (await fsp.readdir(repoPath, { withFileTypes: true })).filter((f) => f.isFile()); } catch { continue; }
          for (const tag of tags) {
            if (reg.name === 'registry.ollama.ai' && ns.name === 'library') {
              out.add(`${repo.name}:${tag.name}`);
            } else if (reg.name === 'registry.ollama.ai') {
              out.add(`${ns.name}/${repo.name}:${tag.name}`);
            } else {
              out.add(`${reg.name}/${ns.name}/${repo.name}:${tag.name}`);
            }
          }
        }
      }
    }
  } catch {}
  return [...out];
}

async function inspectLocalOllama(baseUrl) {
  const origin = resolveLocalOllamaOrigin(baseUrl);
  const platform = IS_MAC ? 'mac' : (IS_WIN ? 'win' : process.platform);
  const installCmd = IS_WIN ? OLLAMA_INSTALL_CMD_WIN : OLLAMA_INSTALL_CMD_MAC;
  const installCmdOfficial = IS_WIN ? OLLAMA_INSTALL_CMD_WIN_OFFICIAL : OLLAMA_INSTALL_CMD_MAC_OFFICIAL;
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
  const diskModels = tagInfo.models.length ? [] : (await scanLocalOllamaManifestsAsync());
  const mergedModels = [...new Set([...(tagInfo.models || []), ...diskModels])];
  return {
    platform,
    installCmd,
    installCmdCn: installCmd,
    installCmdOfficial,
    installed: !!bin || tagInfo.reachable || diskModels.length > 0,
    running: tagInfo.reachable,
    binPath: bin || '',
    origin,
    baseUrl: origin + '/v1',
    models: mergedModels,
  };
}

function runCommandStreaming(cmd, args, onLine, timeoutMs = 15 * 60 * 1000) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = (res) => {
      if (!settled) {
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(res);
      }
    };
    let child;
    try {
      child = require('child_process').spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return done({ code: -1, error: String((e && e.message) || e) });
    }
    timer = setTimeout(() => {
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
  const ctrl = new AbortController();
  let stallTimer = setTimeout(() => ctrl.abort(), 120000);
  const bumpStall = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => ctrl.abort(), 120000);
  };
  try {
    const r = await net.fetch(origin + '/api/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: modelName, stream: true }),
      signal: ctrl.signal,
    });
    if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let lastEmit = 0;
    while (true) {
      bumpStall();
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
  } finally {
    clearTimeout(stallTimer);
  }
}

ipcMain.handle('mmt-ollama:inspect', async (_e, { baseUrl } = {}) => {
  return inspectLocalOllama(baseUrl);
});

ipcMain.handle('mmt-ollama:check-model', async (_e, { model, useChinaMirror } = {}) => {
  return checkOllamaModelExists(model, null, { useChinaMirror: useChinaMirror !== false });
});

ipcMain.handle('mmt-ollama:install-and-pull', async (e, { model, baseUrl, useChinaMirror = true } = {}) => {
  const sender = e && e.sender;
  const emit = (stage, text) => {
    try { if (sender && !sender.isDestroyed()) sender.send('mmt-ollama:progress', { stage, text }); } catch {}
  };
  const preferCn = useChinaMirror !== false;
  const target = resolveOllamaMirrorTarget(model, preferCn);
  if (!target.valid) {
    return { ok: false, notFound: true, invalid: true, model: String(model || '') };
  }
  const targetModel = target.requested;
  const origin = resolveLocalOllamaOrigin(baseUrl);

  emit('check', preferCn
    ? `正在校验中国镜像（ModelScope）模型：${target.pullModel}`
    : `正在校验 Ollama 模型库：${targetModel}`);
  const chk = await checkOllamaModelExists(targetModel, null, { useChinaMirror: preferCn });
  if (chk.ok && !chk.exists) {
    return { ok: false, notFound: true, model: targetModel };
  }
  if (!chk.ok && chk.reason === 'invalid') {
    return { ok: false, notFound: true, invalid: true, model: targetModel };
  }

  let activePullModel = (chk.ok && chk.exists && chk.pullModel) ? chk.pullModel : target.pullModel;
  let activeViaMirror = !!(chk.viaMirror || (target.viaMirror && activePullModel === target.pullModel));

  let bin = findOllamaBin();
  let tagInfo = await fetchLocalOllamaTags(origin, 2000);

  if (!bin && !tagInfo.reachable) {
    const candidates = preferCn
      ? (IS_WIN
        ? [...OLLAMA_CN_MIRROR_BASES.map((b) => buildOllamaWinInstallCmd(b)), OLLAMA_INSTALL_CMD_WIN_OFFICIAL]
        : [...OLLAMA_CN_SH_MIRRORS.map((s, idx) => buildOllamaMacInstallCmd(s, OLLAMA_CN_MIRROR_BASES[idx] || OLLAMA_CN_MIRROR_BASES[1])), OLLAMA_INSTALL_CMD_MAC_OFFICIAL])
      : [IS_WIN ? OLLAMA_INSTALL_CMD_WIN_OFFICIAL : OLLAMA_INSTALL_CMD_MAC_OFFICIAL];

    let lastRes = { code: -1, error: 'unknown' };
    for (let i = 0; i < candidates.length; i++) {
      const cmdStr = candidates[i];
      const tagLabel = (preferCn && i < candidates.length - 1)
        ? `正在通过中国镜像 ${i + 1}/${candidates.length - 1} 安装 Ollama…`
        : '正在通过官方源安装 Ollama…';
      emit('install', tagLabel);
      const execCmdStr = (!IS_WIN && cmdStr === OLLAMA_INSTALL_CMD_MAC_OFFICIAL)
        ? `tmp="$(mktemp)" && curl -fsSL https://ollama.com/install.sh -o "$tmp" && [ -s "$tmp" ] && sh "$tmp"; rc=$?; rm -f "$tmp"; exit $rc`
        : cmdStr;
      lastRes = IS_WIN
        ? await runCommandStreaming('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', execCmdStr], (ln) => emit('install', ln))
        : await runCommandStreaming('/bin/sh', ['-c', execCmdStr], (ln) => emit('install', ln));
      if (lastRes.code === 0) break;
    }
    if (lastRes.code !== 0) {
      return { ok: false, stage: 'install', error: lastRes.error || lastRes.lastLine || ('退出码 ' + lastRes.code) };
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

  const runPull = async (pullName) => {
    try {
      await pullOllamaModelViaApi(origin, pullName, emit);
      return { ok: true };
    } catch (apiErr) {
      if (bin) {
        const pullRes = await runCommandStreaming(bin, ['pull', pullName], (ln) => emit('pull', ln), 30 * 60 * 1000);
        if (pullRes.code === 0) return { ok: true };
        return { ok: false, error: pullRes.error || pullRes.lastLine || String((apiErr && apiErr.message) || apiErr) };
      }
      return { ok: false, error: String((apiErr && apiErr.message) || apiErr) };
    }
  };

  if (!tagInfo.models.includes(targetModel) && !tagInfo.models.includes(activePullModel)) {
    emit('pull', activeViaMirror
      ? `正在通过中国镜像（ModelScope）拉取 ${activePullModel}…`
      : `正在拉取模型 ${activePullModel}…`);
    let pullOut = await runPull(activePullModel);
    if (!pullOut.ok && activeViaMirror && activePullModel !== targetModel) {
      emit('pull', `中国镜像拉取失败，正在回退官方源 ${targetModel}…`);
      activePullModel = targetModel;
      activeViaMirror = false;
      pullOut = await runPull(targetModel);
    }
    if (!pullOut.ok) {
      return { ok: false, stage: 'pull', error: pullOut.error };
    }
  }

  if (activePullModel !== targetModel) {
    try {
      await net.fetch(origin + '/api/copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: activePullModel, destination: targetModel }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {}
  }

  const finalTags = await fetchLocalOllamaTags(origin, 3000);
  const models = finalTags.models.length ? finalTags.models : [activePullModel];
  const resolvedModel = models.includes(targetModel)
    ? targetModel
    : (models.includes(activePullModel)
      ? activePullModel
      : (models.find((m) => m === targetModel + ':latest' || m.startsWith(targetModel + ':')) || models[0] || activePullModel));
  emit('done', `已完成配置：${resolvedModel}`);
  return { ok: true, model: resolvedModel, pullModel: activePullModel, viaMirror: activeViaMirror, models, baseUrl: origin + '/v1' };
});

ipcMain.handle('mmt-ollama:start-and-run', async (e, { model, baseUrl } = {}) => {
  const sender = e && e.sender;
  const emit = (stage, text) => {
    try { if (sender && !sender.isDestroyed()) sender.send('mmt-ollama:progress', { stage, text }); } catch {}
  };
  const targetModel = String(model || '').trim();
  if (!targetModel) return { ok: false, error: '请先选择或填写要启动的模型名称' };
  const origin = resolveLocalOllamaOrigin(baseUrl);
  const bin = findOllamaBin();

  let tagInfo = await fetchLocalOllamaTags(origin, 2000);
  if (!tagInfo.reachable) {
    if (!bin) {
      return { ok: false, stage: 'serve', error: '未在本机找到 Ollama 可执行文件，请先安装 Ollama' };
    }
    emit('serve', '正在后台唤起 Ollama 服务…');
    try { spawnHiddenBackground(bin, ['serve']); } catch {}
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 700));
      tagInfo = await fetchLocalOllamaTags(origin, 1500);
      if (tagInfo.reachable) break;
    }
  }
  if (!tagInfo.reachable) {
    return { ok: false, stage: 'serve', error: '无法启动本机 Ollama 服务，请手动运行 ollama serve 后重试' };
  }

  const matchedModel = tagInfo.models.includes(targetModel)
    ? targetModel
    : (tagInfo.models.find((m) => m === targetModel + ':latest' || m.startsWith(targetModel + ':')) || targetModel);

  emit('run', `正在加载并启动本地模型：${matchedModel}…`);
  try {
    const r = await net.fetch(origin + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: matchedModel, prompt: '', keep_alive: '15m', stream: false }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) {
      let detail = '';
      try { detail = String((await r.json())?.error || ''); } catch {}
      return { ok: false, stage: 'run', error: detail || `模型启动失败（HTTP ${r.status}）` };
    }
  } catch (err) {
    return { ok: false, stage: 'run', error: String((err && err.message) || err) };
  }

  emit('done', `Ollama 已在后台运行并成功加载模型：${matchedModel}`);
  return {
    ok: true,
    running: true,
    model: matchedModel,
    models: tagInfo.models,
    baseUrl: origin + '/v1',
  };
});

ipcMain.handle('mmt-voice:request', async (_e, { url, opts = {} }) => {
  const out = await proxyCore.executeProxiedFetch(net.fetch.bind(net), url, opts);
  if (out.error) return { status: 0, error: out.error };
  if (out.b64) return { status: out.status, mime: out.mime, b64: out.b64 };
  return { status: out.status, mime: out.mime, text: out.text };
});

// ── Desktop LocalAI & Safe Agent Fetch IPC (Phase 1) ──────────────────────────────────
function getLocalModelsDir() {
  const d = path.join(app.getPath('userData'), 'local_models');
  try { fs.mkdirSync(d, { recursive: true }); } catch {}
  return d;
}

const activeDesktopDownloads = new Map();
let activeDesktopSlot = null;

ipcMain.handle('mmt-localai:capabilities', async () => {
  const totalRamGB = Math.round((require('os').totalmem() / (1024 ** 3)) * 10) / 10;
  return {
    platform: 'electron',
    nativeRuntime: true,
    supportsDownload: true,
    totalRamGB,
    backendNote: '桌面端支持本地 GGUF 导入/下载与 Ollama (127.0.0.1:11434) 协同。',
  };
});

ipcMain.handle('mmt-localai:list-installed', async () => {
  const dir = getLocalModelsDir();
  const out = [];
  try {
    for (const ent of await fsp.readdir(dir, { withFileTypes: true })) {
      if (ent.isFile() && /\.gguf$/i.test(ent.name)) {
        const fp = path.join(dir, ent.name);
        const st = await fsp.stat(fp);
        out.push({
          id: ent.name.replace(/\.gguf$/i, ''),
          name: ent.name,
          path: fp,
          sizeBytes: st.size,
          format: 'gguf',
          source: 'local_file',
        });
      }
    }
  } catch {}
  // Also include local Ollama models if daemon is reachable
  try {
    const tags = await fetchLocalOllamaTags('http://127.0.0.1:11434', 1800);
    if (tags && Array.isArray(tags.models)) {
      for (const m of tags.models) {
        if (!out.some((x) => x.id === m)) {
          out.push({ id: m, name: m, path: `ollama://${m}`, sizeBytes: 0, format: 'ollama', source: 'ollama' });
        }
      }
    }
  } catch {}
  return out;
});

ipcMain.handle('mmt-localai:active-slot', async () => activeDesktopSlot);

ipcMain.handle('mmt-localai:load', async (_e, { modelId } = {}) => {
  const id = String(modelId || '').trim();
  if (!id) return { ok: false, error: 'modelId required' };
  activeDesktopSlot = { loaded: true, modelId: id, engineKind: 'desktop', loadedAt: Date.now() };
  return { ok: true, slot: activeDesktopSlot };
});

ipcMain.handle('mmt-localai:unload', async () => {
  activeDesktopSlot = null;
  return { ok: true };
});

ipcMain.handle('mmt-localai:acquire-creative-slot', async (_e, { kind, estimatedRamMB } = {}) => {
  const unloadedPrevious = Boolean(activeDesktopSlot && activeDesktopSlot.loaded);
  activeDesktopSlot = {
    loaded: true,
    modelId: String(kind || 'creative'),
    engineKind: 'creative',
    estimatedRamMB: Number(estimatedRamMB || 256),
    loadedAt: Date.now(),
  };
  return { ok: true, unloadedPrevious, slot: activeDesktopSlot };
});

ipcMain.handle('mmt-localai:release-creative-slot', async () => {
  if (activeDesktopSlot && activeDesktopSlot.engineKind === 'creative') {
    activeDesktopSlot = null;
  }
  return { ok: true };
});

ipcMain.handle('mmt-localai:import-gguf', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const res = await dialog.showOpenDialog(win || undefined, {
    title: '选择本地 GGUF 模型文件',
    properties: ['openFile'],
    filters: [{ name: 'GGUF Model', extensions: ['gguf'] }],
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  const srcPath = res.filePaths[0];
  // Verify GGUF magic header ('GGUF' = 0x47 0x47 0x55 0x46)
  const fd = await fsp.open(srcPath, 'r');
  try {
    const hdr = Buffer.alloc(4);
    await fd.read(hdr, 0, 4, 0);
    if (hdr.toString('ascii') !== 'GGUF') {
      return { ok: false, error: '所选文件缺少有效的 GGUF 文件头标识' };
    }
  } finally {
    await fd.close();
  }
  const safeBase = path.basename(srcPath).replace(/[^A-Za-z0-9._-]/g, '_');
  const dstPath = path.join(getLocalModelsDir(), safeBase);
  await fsp.copyFile(srcPath, dstPath);
  const st = await fsp.stat(dstPath);
  return { ok: true, modelId: safeBase.replace(/\.gguf$/i, ''), name: safeBase, path: dstPath, sizeBytes: st.size };
});

function sanitizeLocalModelId(raw) {
  return String(raw || '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.{2,}/g, '_').replace(/^[._]+|[._]+$/g, '');
}

async function fetchPublicDownloadStream(initialUrl, signal) {
  let currentUrl = String(initialUrl || '');
  for (let hop = 0; hop <= 5; hop++) {
    const v = agentTools.validatePublicFetchUrl(currentUrl);
    if (!v.ok) return { ok: false, error: v.reason };
    const dnsErr = await proxyCore.checkResolvedSsrf(v.url, null, { publicOnly: true, signal });
    if (dnsErr) return { ok: false, error: dnsErr };
    const resp = await net.fetch(v.url, { redirect: 'manual', signal });
    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const loc = resp.headers && resp.headers.get('location');
      try { if (resp.body && typeof resp.body.cancel === 'function') await resp.body.cancel(); } catch {}
      if (!loc) return { ok: false, error: `HTTP ${resp.status}` };
      if (hop === 5) return { ok: false, error: 'blocked redirect: too many hops' };
      try { currentUrl = new URL(loc, v.url).href; } catch { return { ok: false, error: 'blocked redirect URL' }; }
      continue;
    }
    return { ok: resp.ok && Boolean(resp.body), status: resp.status, resp };
  }
  return { ok: false, error: 'blocked redirect: too many hops' };
}

ipcMain.handle('mmt-localai:download', async (e, opts = {}) => {
  const modelId = sanitizeLocalModelId(opts.modelId);
  if (!modelId) return { ok: false, error: 'invalid modelId' };
  const catalogEntry = agentCatalog.getModelById(modelId);
  const urls = Array.isArray(opts.urls) && opts.urls.length
    ? opts.urls
    : (catalogEntry ? agentCatalog.resolveDownloadUrls(catalogEntry, opts.mirror || 'modelscope') : []);
  if (!urls.length) return { ok: false, error: '没有可用的下载地址' };

  const existing = activeDesktopDownloads.get(modelId);
  if (existing) {
    try { existing.abort(); } catch {}
    activeDesktopDownloads.delete(modelId);
  }

  const targetDir = getLocalModelsDir();
  const finalPath = path.join(targetDir, `${modelId}.gguf`);
  const partPath = finalPath + '.part';
  const ctrl = new AbortController();
  activeDesktopDownloads.set(modelId, ctrl);
  let lastEmit = 0;
  const emitProg = (percent, downloaded, total) => {
    const nowTs = Date.now();
    if (nowTs - lastEmit < 100 && percent < 100) return;
    lastEmit = nowTs;
    try {
      if (!e.sender.isDestroyed()) {
        e.sender.send('mmt-localai:event', { type: 'download_progress', modelId, percent, downloaded, total });
      }
    } catch {}
  };

  try {
    let lastErr = 'download failed';
    for (const cand of urls) {
      const urlStr = typeof cand === 'string' ? cand : cand.url;
      let ws = null;
      let reader = null;
      try {
        const fetched = await fetchPublicDownloadStream(urlStr, ctrl.signal);
        if (!fetched.ok) { lastErr = fetched.error || `HTTP ${fetched.status || 0}`; continue; }
        const resp = fetched.resp;
        const total = Number(resp.headers.get('content-length') || 0);
        let downloaded = 0;
        const hash = crypto.createHash('sha256');
        ws = fs.createWriteStream(partPath);
        let writeErr = null;
        const wsErrorPromise = new Promise((_res, rej) => {
          ws.once('error', (err) => { writeErr = err; rej(err); });
        });
        wsErrorPromise.catch(() => {});
        reader = resp.body.getReader();
        while (true) {
          if (writeErr) throw writeErr;
          const { done, value } = await reader.read();
          if (done) break;
          downloaded += value.byteLength;
          hash.update(value);
          if (!ws.write(Buffer.from(value))) {
            await Promise.race([
              new Promise((resDrain) => ws.once('drain', resDrain)),
              wsErrorPromise,
            ]);
          }
          emitProg(total > 0 ? Math.min(99, Math.round((downloaded * 100) / total)) : 0, downloaded, total);
        }
        await Promise.race([
          new Promise((resWs) => { ws.once('finish', resWs); ws.end(); }),
          wsErrorPromise,
        ]);
        ws = null;
        reader = null;
        const digest = hash.digest('hex');
        const expectedSha = String(opts.sha256 || '').trim().toLowerCase();
        if (expectedSha && agentCatalog.isValidSha256Hex(expectedSha) && digest !== expectedSha) {
          try { await fsp.unlink(partPath); } catch {}
          return { ok: false, error: `SHA-256 校验失败: expected ${expectedSha}, got ${digest}` };
        }
        await fsp.rename(partPath, finalPath);
        emitProg(100, downloaded, total || downloaded);
        return { ok: true, modelId, path: finalPath, sizeBytes: downloaded, sha256: digest };
      } catch (err) {
        if (reader) { try { await reader.cancel(); } catch {} }
        if (ws) { try { ws.destroy(); } catch {} }
        lastErr = String(err && err.message || err);
        if (ctrl.signal.aborted) break;
      }
    }
    try { await fsp.unlink(partPath); } catch {}
    return { ok: false, error: lastErr };
  } finally {
    if (activeDesktopDownloads.get(modelId) === ctrl) {
      activeDesktopDownloads.delete(modelId);
    }
  }
});

ipcMain.handle('mmt-localai:cancel-download', async (_e, { modelId } = {}) => {
  const safeId = sanitizeLocalModelId(modelId);
  const ctrl = activeDesktopDownloads.get(safeId) || activeDesktopDownloads.get(String(modelId || ''));
  if (ctrl) { ctrl.abort(); return { ok: true }; }
  return { ok: false };
});

ipcMain.handle('mmt-localai:delete-model', async (_e, { modelId } = {}) => {
  const safeId = sanitizeLocalModelId(modelId);
  if (!safeId) return { ok: false };
  const ctrl = activeDesktopDownloads.get(safeId);
  if (ctrl) { try { ctrl.abort(); } catch {} }
  const fp = path.join(getLocalModelsDir(), `${safeId}.gguf`);
  try { await fsp.unlink(fp); } catch {}
  try { await fsp.unlink(fp + '.part'); } catch {}
  if (activeDesktopSlot && activeDesktopSlot.modelId === safeId) activeDesktopSlot = null;
  return { ok: true };
});

ipcMain.handle('mmt-localai:chat', async (_e, opts = {}) => {
  // Desktop forwards local:// chat seamlessly to local Ollama daemon when running
  const mdl = String(opts.modelId || (activeDesktopSlot && activeDesktopSlot.modelId) || 'qwen2.5:7b');
  const out = await proxyCore.executeProxiedFetch(net.fetch.bind(net), 'http://127.0.0.1:11434/v1/chat/completions', {
    method: 'POST',
    timeoutMs: 180000,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: mdl,
      messages: Array.isArray(opts.messages) ? opts.messages : [],
      temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.7,
    }),
  });
  if (out.error || out.status < 200 || out.status >= 300 || !out.text) {
    return { ok: false, error: out.error || `本地 Ollama 未就绪或缺少模型「${mdl}」` };
  }
  try {
    const d = JSON.parse(out.text);
    const txt = d?.choices?.[0]?.message?.content || d?.message?.content || '';
    return { ok: true, text: String(txt || '').trim() };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

const activeReminderTimers = new Set();

ipcMain.handle('mmt-agent:fetch-public-url', async (_e, { url } = {}) => {
  const v = agentTools.validatePublicFetchUrl(url);
  if (!v.ok) return { ok: false, error: v.reason };
  const out = await proxyCore.executeProxiedFetch(net.fetch.bind(net), v.url, {
    method: 'GET',
    timeoutMs: 12000,
    maxBytes: 2 * 1024 * 1024,
    publicOnly: true,
  });
  if (out.error || out.status < 200 || out.status >= 400) {
    return { ok: false, error: out.error || `HTTP ${out.status}` };
  }
  const stripped = agentTools.stripHtmlToText(out.text || '').slice(0, 1500);
  return { ok: true, url: v.url, status: out.status, snippet: stripped };
});

ipcMain.handle('mmt-agent:mcp-request', async (_e, { url, headers = {}, body = {} } = {}) => {
  const check = agentMcp.validateMcpServerUrl(url);
  if (!check.ok) return { ok: false, error: check.reason };
  const out = await proxyCore.executeProxiedFetch(net.fetch.bind(net), check.url, {
    method: 'POST',
    timeoutMs: 25000,
    maxBytes: 2 * 1024 * 1024,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(headers && typeof headers === 'object' ? headers : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body || {}),
  });
  if (out.error || out.status < 200 || out.status >= 400) {
    return { ok: false, status: out.status, error: out.error || `HTTP ${out.status}` };
  }
  return { ok: true, status: out.status, contentType: out.mime || '', text: out.text || '' };
});

ipcMain.handle('mmt-agent:device-tool', async (_e, { tool, args = {} } = {}) => {
  const name = String(tool || '').trim();
  const electron = require('electron');
  const os = require('os');
  if (name === 'termux_shell') {
    return { ok: false, error: '桌面端不支持 Termux 命令执行' };
  }
  if (name === 'device_info' || name === 'get_device_status') {
    return {
      ok: true,
      result: {
        platform: process.platform,
        arch: process.arch,
        localTime: new Date().toLocaleString(),
        isoTime: new Date().toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        freeMemMB: Math.round(os.freemem() / (1024 * 1024)),
        totalMemMB: Math.round(os.totalmem() / (1024 * 1024)),
      },
    };
  }
  if (name === 'clipboard_read') {
    const txt = electron.clipboard ? electron.clipboard.readText() : '';
    return { ok: true, result: txt };
  }
  if (name === 'clipboard_write') {
    if (!electron.clipboard) return { ok: false, error: 'Clipboard unavailable' };
    electron.clipboard.writeText(String(args.text || ''));
    return { ok: true, result: '已写入系统剪贴板' };
  }
  if (name === 'set_reminder_alarm') {
    if (activeReminderTimers.size >= 32) {
      return { ok: false, error: '当前活动提醒数量已达上限（32）' };
    }
    const sec = Math.max(1, Math.min(86400, Number(args.seconds) || 60));
    const msg = String(args.message || 'MomoTalk 提醒时间到了！').slice(0, 120);
    const tid = setTimeout(() => {
      activeReminderTimers.delete(tid);
      try {
        if (electron.Notification && electron.Notification.isSupported()) {
          new electron.Notification({ title: 'MomoTalk 提醒', body: msg }).show();
        }
      } catch {}
    }, sec * 1000);
    activeReminderTimers.add(tid);
    return { ok: true, result: `已设置 ${sec} 秒倒计时提醒：${msg}` };
  }
  if (name === 'share_or_open_url') {
    const v = agentTools.validatePublicFetchUrl(args.url);
    if (!v.ok) return { ok: false, error: v.reason };
    await shell.openExternal(v.url);
    return { ok: true, result: `已在浏览器打开：${v.url}` };
  }
  return { ok: false, error: `未知设备工具: ${name}` };
});

ipcMain.handle('mmt-agent:speech-status', async () => ({
  ok: true,
  platform: 'electron',
  speechRecognition: false,
  systemTts: true,
}));

ipcMain.handle('mmt-agent:save-image-gallery', async (_e, { dataUrl, filename } = {}) => {
  const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return { ok: false, error: '无效的图片 base64 数据' };
  if (m[2].length > 44 * 1024 * 1024) return { ok: false, error: '图片体积超过 32 MiB 上限' };
  const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 32 * 1024 * 1024) return { ok: false, error: '图片体积超过 32 MiB 上限' };
  const safeName = String(filename || `momotalk_${Date.now()}.${ext}`).replace(/[\\/:*?"<>|]/g, '_');
  let picDir = '';
  try { picDir = app.getPath('pictures'); } catch { picDir = app.getPath('desktop'); }
  const targetWin = BrowserWindow.getFocusedWindow() || null;
  const res = await dialog.showSaveDialog(targetWin, {
    title: '保存图片至系统相册 / 图片目录',
    defaultPath: path.join(picDir, safeName),
    filters: [{ name: 'Image', extensions: ['png', 'jpg', 'webp'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true, error: '已取消保存' };
  await fsp.writeFile(res.filePath, buf);
  return { ok: true, path: res.filePath };
});

ipcMain.handle('mmt-agent:pick-video-file', async () => {
  const targetWin = BrowserWindow.getFocusedWindow() || null;
  const res = await dialog.showOpenDialog(targetWin, {
    title: '选择待检索裁剪的视频文件',
    properties: ['openFile'],
    filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v'] }],
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  const p = res.filePaths[0];
  const vidId = crypto.randomBytes(10).toString('hex');
  if (pickedVideoRegistry.size >= 24) {
    const oldest = pickedVideoRegistry.keys().next().value;
    pickedVideoRegistry.delete(oldest);
  }
  pickedVideoRegistry.set(vidId, p);
  return {
    ok: true,
    path: p,
    name: path.basename(p),
    url: `http://127.0.0.1:${servingPort}${BASE}/picked-video/${vidId}`,
  };
});

ipcMain.handle('mmt-agent:trim-export-video', async (_e, { path: rawPath, startSec, endSec, outputName } = {}) => {
  const { execFile } = require('child_process');
  const srcPath = String(rawPath || '').trim();
  const s = Number(startSec);
  const e = Number(endSec);
  if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s || (e - s) > 3600) {
    return { ok: false, error: '裁剪时间区间不合法' };
  }
  const hasFfmpeg = await new Promise((resolve) => {
    execFile('ffmpeg', ['-version'], { timeout: 3000, windowsHide: true }, (err) => resolve(!err));
  });
  let srcStat = null;
  if (srcPath) {
    try { srcStat = await fsp.stat(srcPath); } catch {}
  }
  if (!hasFfmpeg || !srcPath || !srcStat || !srcStat.isFile()) {
    return {
      ok: false,
      fallbackBrowserRecorder: true,
      error: !hasFfmpeg ? '未检测到 ffmpeg，切换浏览器实时裁剪导出' : '未提供本地视频文件路径，切换浏览器导出',
    };
  }
  const ext = path.extname(srcPath).toLowerCase();
  if (!['.mp4', '.mov', '.webm', '.mkv', '.m4v'].includes(ext)) {
    return { ok: false, error: '不支持的视频扩展名' };
  }
  // 若通过 pick-video-file 注册过则直接放行；否则确认 realpath 为常规视频文件
  let resolvedSrc = srcPath;
  try { resolvedSrc = await fsp.realpath(srcPath); } catch {}
  const resolvedExt = path.extname(resolvedSrc).toLowerCase();
  if (!['.mp4', '.mov', '.webm', '.mkv', '.m4v'].includes(resolvedExt)) {
    return { ok: false, error: '不支持的视频扩展名' };
  }
  const safeOut = String(outputName || `clip_${Date.now()}.mp4`).replace(/[\\/:*?"<>|]/g, '_');
  let vidDir = '';
  try { vidDir = app.getPath('videos'); } catch { vidDir = app.getPath('pictures'); }
  const targetWin = BrowserWindow.getFocusedWindow() || null;
  const dlg = await dialog.showSaveDialog(targetWin, {
    title: '导出裁剪视频片段至系统目录',
    defaultPath: path.join(vidDir, safeOut.endsWith('.mp4') ? safeOut : `${safeOut}.mp4`),
    filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
  });
  if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true, error: '已取消导出' };

  const dur = (e - s).toFixed(3);
  try {
    await new Promise((resolve, reject) => {
      execFile(
        'ffmpeg',
        ['-y', '-ss', s.toFixed(3), '-i', resolvedSrc, '-t', dur, '-c', 'copy', '-movflags', '+faststart', dlg.filePath],
        { timeout: 120000, windowsHide: true },
        (err) => (err ? reject(err) : resolve())
      );
    }).catch(() => new Promise((resolve, reject) => {
      execFile(
        'ffmpeg',
        ['-y', '-ss', s.toFixed(3), '-i', resolvedSrc, '-t', dur, '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart', dlg.filePath],
        { timeout: 180000, windowsHide: true },
        (err2) => (err2 ? reject(err2) : resolve())
      );
    }));
    return { ok: true, path: dlg.filePath };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('mmt-agent:lan-creative-request', async (_e, { url, method = 'GET', headers = {}, body } = {}) => {
  const check = agentPhase4.validateLanDesktopEndpoint(url);
  if (!check.ok) return { ok: false, status: 0, error: check.reason };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  try {
    const dnsErr = await proxyCore.checkResolvedSsrf(check.url, null, { signal: ctrl.signal });
    if (dnsErr) return { ok: false, status: 0, error: dnsErr };
    const cleanMethod = String(method || 'GET').toUpperCase();
    const fetchOpts = {
      method: cleanMethod,
      headers: headers && typeof headers === 'object' ? headers : {},
      redirect: 'manual',
      signal: ctrl.signal,
    };
    if (body !== undefined && cleanMethod !== 'GET' && cleanMethod !== 'HEAD') {
      fetchOpts.body = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const resp = await net.fetch(check.url, fetchOpts);
    const lenHdr = Number((resp.headers && resp.headers.get('content-length')) || 0);
    if (lenHdr > 32 * 1024 * 1024) {
      try { if (resp.body && typeof resp.body.cancel === 'function') await resp.body.cancel(); } catch {}
      return { ok: false, status: resp.status, error: '响应体积超过 32 MiB 上限' };
    }
    const buf = await proxyCore.readResponseBufferCapped(resp, 32 * 1024 * 1024);
    const mime = String(resp.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
    const isBinary = mime.startsWith('image/') || mime.startsWith('audio/') || mime.startsWith('video/');
    return {
      ok: resp.ok,
      status: resp.status,
      mime,
      b64: isBinary ? buf.toString('base64') : undefined,
      text: isBinary ? undefined : buf.toString('utf8'),
      error: resp.ok ? undefined : `HTTP ${resp.status}`,
    };
  } catch (err) {
    const msg = String((err && err.message) || err);
    return { ok: false, status: 0, error: /response too large/i.test(msg) ? '响应体积超过 32 MiB 上限' : msg };
  } finally {
    clearTimeout(timer);
  }
});

ipcMain.handle('mmt-agent:save-media-file', async (_e, { dataUrl, filename } = {}) => {
  const m = String(dataUrl || '').match(/^data:(audio|video)\/(wav|mpeg|mp3|ogg|mp4|webm)(?:;[^;,]*)*;base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return { ok: false, error: '无效的音视频 base64 数据' };
  if (m[3].length > 44 * 1024 * 1024) return { ok: false, error: '媒体体积超过 32 MiB 上限' };
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 32 * 1024 * 1024) return { ok: false, error: '媒体体积超过 32 MiB 上限' };
  const ext = m[2].toLowerCase() === 'mpeg' ? 'mp3' : m[2].toLowerCase();
  const safeName = String(filename || `momotalk_${Date.now()}.${ext}`).replace(/[\\/:*?"<>|]/g, '_');
  let baseDir = '';
  try {
    baseDir = app.getPath(m[1].toLowerCase() === 'audio' ? 'music' : 'videos');
  } catch {
    baseDir = app.getPath('desktop');
  }
  const targetWin = BrowserWindow.getFocusedWindow() || null;
  const dlg = await dialog.showSaveDialog(targetWin, {
    title: m[1].toLowerCase() === 'audio' ? '保存生成音乐至系统目录' : '保存生成短视频至系统目录',
    defaultPath: path.join(baseDir, safeName),
  });
  if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true, error: '已取消保存' };
  await fsp.writeFile(dlg.filePath, buf);
  return { ok: true, path: dlg.filePath };
});

// ── Phase 5: Desktop OpenClaw Companion & Direct Official WeChat iLink Bot ──
async function weixinSafeEncrypt(plain) {
  try {
    if (!safeStorage || !(await safeAvail())) return '';
    const buf = safeStorage.encryptStringAsync
      ? await safeStorage.encryptStringAsync(String(plain))
      : safeStorage.encryptString(String(plain));
    return buf ? buf.toString('base64') : '';
  } catch {
    return '';
  }
}

async function weixinSafeDecrypt(b64) {
  try {
    if (!safeStorage || !(await safeAvail())) return '';
    const out = safeStorage.decryptStringAsync
      ? await safeStorage.decryptStringAsync(Buffer.from(String(b64), 'base64'))
      : safeStorage.decryptString(Buffer.from(String(b64), 'base64'));
    if (typeof out === 'string') return out;
    if (out && out.result != null) return String(out.result);
    return String(out || '');
  } catch {
    return '';
  }
}

function broadcastWeixinEvent(ev) {
  try {
    const wins = BrowserWindow && typeof BrowserWindow.getAllWindows === 'function'
      ? BrowserWindow.getAllWindows()
      : [];
    for (const w of wins) {
      if (w && !w.isDestroyed() && w.webContents) {
        w.webContents.send('mmt-weixin:event', ev);
      }
    }
  } catch {}
}

const desktopWeixinService = openclawDesktop.createDesktopWeixinIlinkService({
  stateFile: path.join(app.getPath('userData'), 'weixin-ilink-state.json'),
  encryptFn: weixinSafeEncrypt,
  decryptFn: weixinSafeDecrypt,
  emitEvent: broadcastWeixinEvent,
  fetchFn: (...args) => net.fetch(...args),
});
let activeOpenClawInstall = null;

ipcMain.handle('mmt-weixin:status', async () => desktopWeixinService.getStatus());
ipcMain.handle('mmt-weixin:inspect-openclaw', async () => openclawDesktop.inspectOpenClawEnv((...args) => net.fetch(...args)));
ipcMain.handle('mmt-weixin:run-openclaw-install', async (_e, opts = {}) => {
  if (activeOpenClawInstall) {
    try { activeOpenClawInstall.cancel(); } catch {}
    activeOpenClawInstall = null;
  }
  activeOpenClawInstall = openclawDesktop.runOfficialWeixinInstall({
    autoInstallOpenClaw: Boolean(opts && opts.autoInstallOpenClaw),
    useChinaRegistry: !opts || opts.useChinaRegistry !== false,
    onLog: (chunk, stream) => broadcastWeixinEvent({ type: 'install_log', chunk, stream }),
    onQrUrl: (qrUrl) => broadcastWeixinEvent({ type: 'install_qr', qrUrl }),
    onDone: (result) => {
      activeOpenClawInstall = null;
      broadcastWeixinEvent({ type: 'install_done', result });
    },
  });
  return { ok: true, started: true };
});
ipcMain.handle('mmt-weixin:cancel-install', async () => {
  if (activeOpenClawInstall) {
    try { activeOpenClawInstall.cancel(); } catch {}
    activeOpenClawInstall = null;
  }
  return { ok: true };
});
ipcMain.handle('mmt-weixin:sync-workspace', async (_e, opts = {}) => {
  try {
    const safeOpts = { ...(opts || {}) };
    const defaultRoot = path.resolve(require('os').homedir(), '.openclaw');
    if (safeOpts.workspaceDir) {
      const cand = path.resolve(String(safeOpts.workspaceDir));
      const rootPrefix = defaultRoot.endsWith(path.sep) ? defaultRoot : (defaultRoot + path.sep);
      if (cand !== defaultRoot && !cand.startsWith(rootPrefix)) {
        return { ok: false, error: '禁止同步到 ~/.openclaw 以外的目录' };
      }
      safeOpts.workspaceDir = cand;
    }
    return openclawDesktop.syncWorkspaceFiles(safeOpts);
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});
ipcMain.handle('mmt-weixin:start-direct-qr', async (_e, opts = {}) => desktopWeixinService.startQrLogin(opts || {}));
ipcMain.handle('mmt-weixin:poll-direct-qr', async (_e, opts = {}) => {
  const res = await desktopWeixinService.pollQrStatus(opts || {});
  if (res && res.ok && res.status === 'confirmed') {
    await desktopWeixinService.startPolling();
  }
  return res;
});
ipcMain.handle('mmt-weixin:connect-direct', async () => {
  const res = await desktopWeixinService.startPolling();
  return { ...res, status: await desktopWeixinService.getStatus() };
});
ipcMain.handle('mmt-weixin:disconnect', async (_e, opts = {}) => desktopWeixinService.disconnect(opts || {}));
ipcMain.handle('mmt-weixin:unbind-owner', async () => desktopWeixinService.unbindOwner());
ipcMain.handle('mmt-weixin:send-reply', async (_e, opts = {}) => desktopWeixinService.sendTextReply(opts || {}));

app.setName('MomoTalk');
if (IS_WIN && typeof app.setAppUserModelId === 'function') {
  app.setAppUserModelId('io.github.zakosensei.momotalk');
}
if (IS_LINUX && app.commandLine && typeof app.commandLine.appendSwitch === 'function') {
  const hasExplicitOzone = process.argv.some((a) => String(a).startsWith('--ozone-platform'));
  if (process.env.WAYLAND_DISPLAY && !hasExplicitOzone) {
    app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
    app.commandLine.appendSwitch('enable-wayland-ime');
    app.commandLine.appendSwitch('wayland-text-input-version', '3');
  }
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
    ...(process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe')] : []),
    path.join(home, 'AppData', 'Local', 'Programs', 'Ollama', 'ollama.exe'),
    'C:\\Program Files\\Ollama\\ollama.exe',
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, 'ollama.exe')),
  ])] : [...new Set([
    path.join(home, '.local', 'opt', 'ollama', 'ollama'),
    '/opt/homebrew/bin/ollama',
    '/usr/local/bin/ollama',
    '/usr/bin/ollama',
    '/Applications/Ollama.app/Contents/Resources/ollama',
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, 'ollama')),
  ])];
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
    if (app.dock && !app.isPackaged) {
      const iconPng = path.join(__dirname, 'build', 'icon_1024.png');
      if (fs.existsSync(iconPng)) app.dock.setIcon(iconPng);
    }
    let port;
    try {
      port = await startStaticServer();
    } catch (err) {
      if (err && err.code === 'EADDRINUSE') {
        const { response } = await dialog.showMessageBox({
          type: 'warning',
          buttons: ['退出应用（推荐）', '使用备用端口临时启动'],
          defaultId: 0,
          cancelId: 0,
          title: 'MomoTalk 本地端口被占用',
          message: '默认端口 43110 已被本机其它程序占用。',
          detail: '本地聊天记录绑定在 127.0.0.1:43110 源下；若切换备用端口启动，原有本地记录在备用端口下将暂时不可见（不会被删除）。建议关闭占用 43110 端口的程序后重试。',
        });
        if (response !== 1) {
          app.quit();
          return;
        }
        port = await startStaticServer({ allowPortFallback: true });
      } else {
        throw err;
      }
    }
    const win = createWindow(`http://127.0.0.1:${port}${BASE}/index.html`);
    buildMenu(win);
    startUnreadBadge(win);

    if (SELF_TEST) {
      const fail = (msg) => { console.error('SELFTEST_FAIL ' + msg); app.exit(1); };
      const timer = setTimeout(() => fail('timeout'), 35000);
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
          const cafeCheck = await win.webContents.executeJavaScript(`
            (async () => {
              const toggle = document.getElementById('mmtc-enabled');
              const restoreDisabled = toggle && !toggle.checked;
              if (restoreDisabled) toggle.click();
              try {
                const btn = document.getElementById('nav-cafe-btn');
                if (!btn) return { cafeReady: false, cafeReason: 'no nav-cafe-btn' };
                btn.click();
                const deadline = Date.now() + 12000;
                while (Date.now() < deadline) {
                  const fr = document.getElementById('mmt-cafe-frame');
                  if (fr && fr.contentDocument && fr.contentWindow) {
                    const titleEl = fr.contentDocument.getElementById('cafe-title');
                    const txt = (fr.contentDocument.body && fr.contentDocument.body.innerText) || '';
                    if (txt.includes('无法读取配置文件')) {
                      return { cafeReady: false, cafeReason: 'wrong index.html loaded into cafe iframe', bodyPreview: txt.slice(0, 160) };
                    }
                    const dbg = fr.contentWindow.__mmtCafeDebug;
                    if (titleEl && dbg && dbg.getState && dbg.getState().initialized) {
                      const snap = dbg.getSnapshot ? dbg.getSnapshot() : {};
                      const backBtn = fr.contentDocument.getElementById('btn-close-cafe');
                      if (backBtn) backBtn.click();
                      return {
                        cafeReady: true,
                        cafeTitle: titleEl.textContent || '',
                        cafePackState: snap.packState || '',
                      };
                    }
                  }
                  await new Promise((r) => setTimeout(r, 200));
                }
                const fr = document.getElementById('mmt-cafe-frame');
                const txt = fr && fr.contentDocument && fr.contentDocument.body ? fr.contentDocument.body.innerText.slice(0, 160) : '';
                return { cafeReady: false, cafeReason: 'timeout', bodyPreview: txt };
              } finally {
                if (restoreDisabled && toggle.checked) toggle.click();
              }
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
          // 无 GPU 的 CI 虚拟机（如 macOS runner）无法初始化 WebGL：仅在显式设置 MMT_SELFTEST_NO_WEBGL=1 时，
          // 接受「咖啡厅页面已正确载入但 3D 场景因缺少 WebGL 未就绪」，其余健康检查保持不变
          const cafeOk = cafeCheck.cafeReady
            || (process.env.MMT_SELFTEST_NO_WEBGL === '1'
              && cafeCheck.cafeReason === 'timeout'
              && /3D/.test(String(cafeCheck.bodyPreview || '')));
          const ok = result.studentsStatus === 200
            && result.dropReady
            && result.voiceReady
            && result.aiReady
            && cafeOk
            && localeOk
            && menuOK
            && !result.bodyText.includes('无法读取学生资料')
            && !result.bodyText.includes('无法读取配置文件');
          if (!ok) {
            fail('page not healthy ' + JSON.stringify({ ...result, ...cafeCheck, menuItems }));
          } else {
            console.log('SELFTEST_OK ' + JSON.stringify({ ...result, ...cafeCheck, menuOK, menuCount: menuItems.length }));
            app.exit(0);
          }
        } catch (err) {
          fail(String(err));
        }
      });
    } else {
      // 语音服务兜底：仅在显式配置 VOICE_STUDIO_DIR 且服务未运行且无实例时探测并拉起
      if (VOICE_STUDIO_DIR) {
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
      }

      // Ollama 服务自检：先检查用户 AI 配置，仅在使用本地 Ollama 且服务未就绪时拉起 ollama serve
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
            const healMarker = path.join(app.getPath('userData'), 'ollama-win-healed-v1');
            if (!fs.existsSync(healMarker)) {
              await healConsolelessWindowsOllama(bin, ollamaOrigin);
              try { fs.writeFileSync(healMarker, '1', 'utf8'); } catch {}
            }
          }
        } catch {
          if (bin && !(await isProcessRunning('ollama'))) {
            spawnHiddenBackground(bin, ['serve']);
            console.log('[ollama] 服务不可达,已拉起 ollama serve');
          }
        }
      }, 1500);
    }
  });
}

app.on('before-quit', () => {
  stopStaticServer();
  try { desktopWeixinService.stopPolling(); } catch {}
  try { if (activeOpenClawInstall) activeOpenClawInstall.cancel(); } catch {}
  for (const ctrl of activeDesktopDownloads.values()) {
    try { ctrl.abort(); } catch {}
  }
  activeDesktopDownloads.clear();
  for (const tid of activeReminderTimers) {
    clearTimeout(tid);
  }
  activeReminderTimers.clear();
});
app.on('window-all-closed', () => app.quit());

module.exports = {
  spawnHiddenBackground,
  findConsolelessOllamaServePids,
  findOllamaBin,
  OLLAMA_INSTALL_CMD_MAC,
  OLLAMA_INSTALL_CMD_WIN,
  OLLAMA_INSTALL_CMD_MAC_OFFICIAL,
  OLLAMA_INSTALL_CMD_WIN_OFFICIAL,
  OLLAMA_CN_MIRROR_BASES,
  CHINA_OLLAMA_MIRROR_MAP,
  resolveOllamaMirrorTarget,
  validateOllamaModelName,
  checkOllamaModelExists,
  safeResolvePackFile,
  prepareModelsDir,
  isValidCafePackDir,
  resolveCandidatePackRoot,
  scanCafePack,
  getAutoBackupConfigPayload,
  sanitizeAutoBackupFilename,
  writeAutoBackupFile,
  startStaticServer,
  stopStaticServer,
  BASE,
};
