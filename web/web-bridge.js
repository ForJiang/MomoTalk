/*!
 * ForJiang · MomoTalk Web 版
 * 浏览器运行时桥接：直连/同源代理请求、多语言切换、全量备份、图库缓存与 WebCrypto 存储
 */
(function () {
  if (window.__mmtWebBridgeReady) return;
  window.__mmtWebBridgeReady = true;

  // 网页版首次访问默认启用 Demo 模式（用户手动关闭后持久化为 '0'，不再覆盖）
  try {
    if (localStorage.getItem('mmt_demo_mode_v1') === null) {
      localStorage.setItem('mmt_demo_mode_v1', '1');
      window.__MMT_WEB_DEMO_INIT = true;
    }
  } catch {}

  const SUPPORTED_LOCALES = { 'zh-CN': 1, 'zh-TW': 1, en: 1, ja: 1 };
  const ALLOWED_METHODS = { GET: 1, POST: 1, PUT: 1, DELETE: 1, HEAD: 1, OPTIONS: 1 };
  const WEB_IMAGES_KEY = 'mmt_web_images_v1';
  const DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,(.+)$/i;

  function normalizeLocale(raw) {
    const v = String(raw || '').trim();
    if (SUPPORTED_LOCALES[v]) return v;
    const low = v.replace('_', '-').toLowerCase();
    if (low.indexOf('zh-tw') === 0 || low.indexOf('zh-hk') === 0 || low.indexOf('zh-mo') === 0 || low.indexOf('hant') >= 0) return 'zh-TW';
    if (low.indexOf('zh') === 0) return 'zh-CN';
    if (low.indexOf('ja') === 0) return 'ja';
    if (low.indexOf('en') === 0) return 'en';
    return 'zh-CN';
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function validateTargetUrl(rawUrl, method) {
    let u;
    try { u = new URL(String(rawUrl || '').trim()); } catch { return 'invalid URL'; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'blocked protocol: ' + u.protocol;
    const h = (u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (
      !h ||
      h === '169.254.169.254' ||
      h.indexOf('169.254.') === 0 ||
      h === 'metadata.google.internal' ||
      h === 'metadata.goog' ||
      h.endsWith('.metadata.google.internal') ||
      h === '0.0.0.0' ||
      h === '::' ||
      h === '0:0:0:0:0:0:0:0' ||
      h === 'fd00:ec2::254' ||
      /^fe[89ab][0-9a-f]:/.test(h) ||
      (h.indexOf('::ffff:') === 0 && (h.slice(7) === '0.0.0.0' || h.slice(7) === '0:0' || h.slice(7).indexOf('169.254.') === 0 || h.slice(7).indexOf('a9fe:') === 0))
    ) {
      return 'blocked host: ' + h;
    }
    const m = String(method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS[m]) return 'blocked method: ' + m;
    return '';
  }

  function formatStamp(d) {
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  function showWebToast(msg, ok) {
    document.querySelectorAll('.mmt-voice-toast, .mmt-ai-toast, .mmt-img-toast').forEach((n) => n.remove());
    const el = document.createElement('div');
    el.className = 'mmt-voice-toast';
    el.style.cssText = 'position:fixed;top:56px;left:50%;transform:translateX(-50%);z-index:10000;color:#fff;font-size:12px;padding:8px 14px;border-radius:10px;max-width:80%;box-shadow:0 6px 18px rgba(0,0,0,.25);';
    el.style.background = ok ? 'rgba(47,158,95,.95)' : 'rgba(217,83,79,.95)';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  const SHELL_TEXTS = {
    'zh-CN': {
      confirmClear: '清空本地数据？',
      clearDetail: '将删除所有已添加学生、聊天记录、自定义人设与浏览器本地配置，且无法恢复。',
      cancel: '取消',
      clear: '清空',
      backupDone: '全部数据已导出为 JSON 备份',
    },
    'zh-TW': {
      confirmClear: '清空本機資料？',
      clearDetail: '將刪除所有已新增學生、聊天紀錄、自訂人設與瀏覽器本機設定，且無法復原。',
      cancel: '取消',
      clear: '清空',
      backupDone: '全部資料已匯出為 JSON 備份',
    },
    en: {
      confirmClear: 'Clear all local data?',
      clearDetail: 'All added students, chat history, custom personas, and local browser settings will be deleted permanently.',
      cancel: 'Cancel',
      clear: 'Clear',
      backupDone: 'Full backup exported as JSON',
    },
    ja: {
      confirmClear: 'ローカルデータを消去しますか？',
      clearDetail: '追加した生徒・チャット履歴・カスタム設定・ブラウザ保存データがすべて削除され、元に戻せません。',
      cancel: 'キャンセル',
      clear: '消去',
      backupDone: '全データを JSON バックアップとして保存しました',
    },
  };
  const shellText = (k) => (SHELL_TEXTS[normalizeLocale(window.__MMT_LOCALE)] || SHELL_TEXTS['zh-CN'])[k];

  // ── 1. HTTP 请求桥：本地托管 server.js 时优先走 /mmt-proxy 绕过 CORS；纯静态托管直连 fetch ──
  window.mmtVoiceBridge = {
    request: async function (url, opts) {
      const o = opts || {};
      const method = String(o.method || 'GET').toUpperCase();
      const blocked = validateTargetUrl(url, method);
      if (blocked) return { status: 0, error: blocked };

      const timeoutMs = Number(o.timeoutMs) > 0 ? Number(o.timeoutMs) : 60000;
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, timeoutMs) : null;

      try {
        if (window.__MMT_WEB_PROXY === true) {
          const proxyPayload = {
            url: String(url),
            opts: {
              method,
              headers: o.headers || undefined,
              timeoutMs,
            },
          };
          if (o.body instanceof Uint8Array) {
            proxyPayload.opts.bodyB64 = bytesToBase64(o.body);
          } else if (o.body instanceof ArrayBuffer) {
            proxyPayload.opts.bodyB64 = bytesToBase64(new Uint8Array(o.body));
          } else if (o.body != null) {
            proxyPayload.opts.body = String(o.body);
          }
          const proxyHeaders = { 'Content-Type': 'application/json' };
          if (window.__MMT_PROXY_TOKEN) proxyHeaders['X-MMT-Token'] = String(window.__MMT_PROXY_TOKEN);
          const pr = await fetch('./mmt-proxy', {
            method: 'POST',
            headers: proxyHeaders,
            body: JSON.stringify(proxyPayload),
            signal: ctrl ? ctrl.signal : undefined,
          });
          return await pr.json();
        }

        const init = {
          method,
          headers: o.headers || undefined,
          signal: ctrl ? ctrl.signal : undefined,
        };
        if (method !== 'GET' && method !== 'HEAD' && o.body != null) {
          init.body = o.body;
        }
        const r = await fetch(String(url), init);
        const mime = (r.headers && r.headers.get('content-type')) || '';
        if (/audio|octet-stream/i.test(mime)) {
          const buf = new Uint8Array(await r.arrayBuffer());
          return { status: r.status, mime, b64: bytesToBase64(buf) };
        }
        return { status: r.status, mime, text: await r.text() };
      } catch (e) {
        const rawErr = String((e && e.message) || e || 'network error');
        const isAbort = e && e.name === 'AbortError';
        return { status: 0, error: isAbort ? 'request timeout' : rawErr };
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };

  // ── 2. Shell 桥：语言切换 / 全量 JSON 备份 / 清空本地存储 / 部署指南 ───────────────
  window.mmtShell = {
    setLocale: function (loc) {
      const norm = normalizeLocale(loc);
      try { localStorage.setItem('mmt_locale', norm); } catch {}
      location.reload();
      return Promise.resolve(norm);
    },
    isAlwaysOnTop: function () { return Promise.resolve(false); },
    setAlwaysOnTop: function () { return Promise.resolve(false); },
    backupAll: function () {
      try {
        const snapshot = {};
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k != null) snapshot[k] = localStorage.getItem(k);
        }
        let baseExport = { version: 5, exportedAt: new Date().toISOString() };
        try {
          baseExport = Object.assign(baseExport, {
            myStudents: JSON.parse(snapshot.momotalk_my_students_v7 || '[]'),
            customStudents: JSON.parse(snapshot.momotalk_custom_students_v1 || '[]'),
            chats: JSON.parse(snapshot.momotalk_chats_v8 || '{}'),
          });
        } catch {}
        baseExport.mmtWebStorage = snapshot;

        const json = JSON.stringify(baseExport, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const fname = 'momotalk_full_backup_' + formatStamp(new Date()) + '.json';
        if (typeof window.downloadBlob === 'function') {
          window.downloadBlob(blob, fname);
        } else {
          const u = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = u;
          a.download = fname;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(u), 1500);
        }
        showWebToast(shellText('backupDone'), true);
        return Promise.resolve(true);
      } catch (e) {
        return Promise.resolve(false);
      }
    },
    clearAll: function () {
      const doClear = () => {
        try { localStorage.clear(); } catch {}
        try { if (window.indexedDB) window.indexedDB.deleteDatabase('mmt_web_safe_v1'); } catch {}
        location.reload();
      };
      if (typeof window.showModal === 'function') {
        const msgHtml = '<div style="font-size:13px;color:#666;line-height:1.8;text-align:center;">' + shellText('clearDetail') + '</div>';
        window.showModal(shellText('confirmClear'), msgHtml, [
          { text: shellText('cancel'), class: 'cancel', onClick: () => typeof window.closeModal === 'function' && window.closeModal() },
          { text: shellText('clear'), class: 'danger', onClick: () => { if (typeof window.closeModal === 'function') window.closeModal(); doClear(); } },
        ]);
      } else if (window.confirm(shellText('confirmClear') + '\n' + shellText('clearDetail'))) {
        doClear();
      }
      return Promise.resolve(true);
    },
    openDeployGuide: function () {
      if (window.mmtFeatures && typeof window.mmtFeatures.showDeployGuide === 'function') {
        window.mmtFeatures.showDeployGuide();
      }
      return Promise.resolve(true);
    },
  };

  // ── 3. 本地图片存储桥：压缩后转为持久化 Data URL 并登记到可用图库列表 ───────────
  function readWebImages() {
    try {
      const raw = JSON.parse(localStorage.getItem(WEB_IMAGES_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter((it) => it && typeof it.url === 'string' && /^(?:data:image\/|https?:\/\/)/i.test(it.url)).slice(0, 12);
    } catch { return []; }
  }
  function writeWebImages(list) {
    let arr = list.slice(0, 12);
    while (arr.length >= 0) {
      try {
        localStorage.setItem(WEB_IMAGES_KEY, JSON.stringify(arr));
        return true;
      } catch {
        if (!arr.length) return false;
        arr = arr.slice(0, arr.length - 1);
      }
    }
    return false;
  }

  window.mmtImages = {
    save: async function (dataUrl) {
      const raw = String(dataUrl || '').trim();
      const m = DATA_IMG_RE.exec(raw);
      if (!m) return null;
      let finalUrl = raw;
      if (raw.length > 120000 && typeof window.compressImage === 'function') {
        try {
          const small = await window.compressImage(raw, 800, 0.76);
          if (typeof small === 'string' && DATA_IMG_RE.test(small)) finalUrl = small;
        } catch {}
      }
      const extMatch = DATA_IMG_RE.exec(finalUrl);
      const ext = extMatch && extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : (extMatch ? extMatch[1].toLowerCase() : 'png');
      const entry = {
        name: 'img-' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.' + ext,
        url: finalUrl,
        mtime: Date.now(),
      };
      const cur = readWebImages().filter((x) => x.url !== finalUrl);
      cur.unshift(entry);
      writeWebImages(cur);
      return finalUrl;
    },
    list: async function () {
      return readWebImages();
    },
  };

  // ── 4. 基础 TTS 导出桥（浏览器环境使用原生 Web Speech API 直接朗读）───────────────
  window.mmtTTSBase = {
    synth: async function () {
      return { error: 'Browser cannot export raw WAV; use System TTS' };
    },
  };

  // ── 5. 安全密钥持久化桥：使用 WebCrypto AES-GCM 与 IndexedDB 密钥 ─
  let cachedAesKeyPromise = null;
  function getDbKey() {
    if (cachedAesKeyPromise) return cachedAesKeyPromise;
    cachedAesKeyPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB || !window.crypto || !window.crypto.subtle) {
        cachedAesKeyPromise = null;
        reject(new Error('WebCrypto unavailable'));
        return;
      }
      const req = window.indexedDB.open('mmt_web_safe_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys');
      };
      req.onerror = () => { cachedAesKeyPromise = null; reject(req.error || new Error('idb open error')); };
      req.onsuccess = async () => {
        const db = req.result;
        try {
          const tx = db.transaction('keys', 'readonly');
          const getReq = tx.objectStore('keys').get('api_aes_v1');
          getReq.onsuccess = async () => {
            if (getReq.result) { db.close(); resolve(getReq.result); return; }
            try {
              const key = await window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
              const wtx = db.transaction('keys', 'readwrite');
              wtx.objectStore('keys').put(key, 'api_aes_v1');
              wtx.oncomplete = () => { db.close(); resolve(key); };
              wtx.onerror = () => { cachedAesKeyPromise = null; db.close(); reject(wtx.error || new Error('idb key persist error')); };
            } catch (err) {
              cachedAesKeyPromise = null;
              db.close();
              reject(err);
            }
          };
          getReq.onerror = () => { cachedAesKeyPromise = null; db.close(); reject(getReq.error || new Error('idb get error')); };
        } catch (err) {
          cachedAesKeyPromise = null;
          db.close();
          reject(err);
        }
      };
    });
    return cachedAesKeyPromise;
  }

  function idbKeyOp(mode, fn) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = window.indexedDB.open('mmt_web_safe_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys');
      };
      req.onerror = () => reject(req.error || new Error('idb open error'));
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('keys', mode);
          const store = tx.objectStore('keys');
          const r = fn(store);
          r.onsuccess = () => { db.close(); resolve(r.result); };
          r.onerror = () => { db.close(); reject(r.error || new Error('idb op error')); };
        } catch (err) {
          db.close();
          reject(err);
        }
      };
    });
  }

  window.mmtSafe = {
    loadKey: async function () {
      try { localStorage.removeItem('mmt_web_apikey_enc_v1'); } catch {}
      try {
        const v = await idbKeyOp('readonly', (s) => s.get('api_key_enc_v1'));
        if (typeof v === 'string') return v.trim();
      } catch {}
      return '';
    },
    storeKey: async function (encoded) {
      const val = encoded ? String(encoded).trim() : '';
      try {
        await idbKeyOp('readwrite', (s) => (val ? s.put(val, 'api_key_enc_v1') : s.delete('api_key_enc_v1')));
        try { localStorage.removeItem('mmt_web_apikey_enc_v1'); } catch {}
        return true;
      } catch { return false; }
    },
    encrypt: async function (plain) {
      const s = String(plain || '');
      if (!s) return '';
      try {
        const key = await getDbKey();
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const enc = new TextEncoder().encode(s);
        const cipher = new Uint8Array(await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc));
        const combined = new Uint8Array(iv.length + cipher.length);
        combined.set(iv, 0);
        combined.set(cipher, iv.length);
        return 'aes:' + bytesToBase64(combined);
      } catch { return ''; }
    },
    decrypt: async function (encoded) {
      const raw = String(encoded || '');
      if (!raw) return '';
      if (raw.indexOf('aes:') === 0) {
        try {
          const key = await getDbKey();
          const combined = base64ToBytes(raw.slice(4));
          if (combined.length <= 12) return '';
          const iv = combined.subarray(0, 12);
          const data = combined.subarray(12);
          const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
          return new TextDecoder().decode(new Uint8Array(plainBuf));
        } catch { return ''; }
      }
      return '';
    },
  };

  // ── 6. 3D 咖啡厅资源包桥：优先本地 server.js /ba-pack，次选 IndexedDB DirectoryHandle，次选远程 URL ──
  const CAFE_GUIDE_KEY = 'mmt_cafe_guide_dismissed_v1';
  const CAFE_REMOTE_KEY = 'mmt_cafe_remote_url_v1';

  function cafeIdbOp(mode, fn) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      const req = window.indexedDB.open('mmt_web_cafe_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
      };
      req.onerror = () => reject(req.error || new Error('idb error'));
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('handles', mode);
          const r = fn(tx.objectStore('handles'));
          r.onsuccess = () => { db.close(); resolve(r.result); };
          r.onerror = () => { db.close(); reject(r.error || new Error('idb op error')); };
        } catch (err) { db.close(); reject(err); }
      };
    });
  }

  let cachedDirHandle = null;
  async function loadDirHandle() {
    if (cachedDirHandle) return cachedDirHandle;
    try {
      const h = await cafeIdbOp('readonly', (s) => s.get('pack_root'));
      if (h) cachedDirHandle = h;
      return h || null;
    } catch { return null; }
  }
  async function saveDirHandle(h) {
    cachedDirHandle = h || null;
    try {
      await cafeIdbOp('readwrite', (s) => (h ? s.put(h, 'pack_root') : s.delete('pack_root')));
    } catch {}
  }

  async function resolveHandleSubRoot(dirHandle) {
    if (!dirHandle) return null;
    const hasChild = async (h, nm, isFile) => {
      try {
        if (isFile) await h.getFileHandle(nm);
        else await h.getDirectoryHandle(nm);
        return true;
      } catch { return false; }
    };
    if (
      await hasChild(dirHandle, 'pack.json', true)
      || await hasChild(dirHandle, 'all-animation', false)
      || await hasChild(dirHandle, 'furniture-catalog.json', true)
    ) {
      return dirHandle;
    }
    try {
      const ba = await dirHandle.getDirectoryHandle('BA');
      const models = await ba.getDirectoryHandle('models');
      return models;
    } catch {}
    try {
      const models = await dirHandle.getDirectoryHandle('models');
      if (
        await hasChild(models, 'pack.json', true)
        || await hasChild(models, 'all-animation', false)
        || await hasChild(models, 'furniture-catalog.json', true)
      ) {
        return models;
      }
    } catch {}
    // Accept ANY user-chosen directory directly so arbitrary .glb folders work cleanly
    return dirHandle;
  }

  async function listHandleFilesRecursive(dirHandle, prefix = '', depth = 0, maxDepth = 3) {
    const out = [];
    if (!dirHandle || depth > maxDepth || typeof dirHandle.entries !== 'function') return out;
    try {
      for await (const [name, handle] of dirHandle.entries()) {
        if (!name || name.startsWith('.') || name === 'interactions' || name === 'node_modules') continue;
        const relPath = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === 'file') {
          if (/\.glb$/i.test(name)) {
            try {
              const f = await handle.getFile();
              out.push({ relPath, name, size: f.size });
            } catch {
              out.push({ relPath, name, size: 0 });
            }
          }
        } else if (handle.kind === 'directory' && depth < maxDepth) {
          out.push(...(await listHandleFilesRecursive(handle, relPath, depth + 1, maxDepth)));
        }
      }
    } catch {}
    return out;
  }

  async function readFileFromHandle(relPath, asText) {
    const root = await loadDirHandle();
    if (!root) throw new Error('No local folder selected');
    if (typeof root.queryPermission === 'function') {
      let perm = await root.queryPermission({ mode: 'read' });
      if (perm !== 'granted' && typeof root.requestPermission === 'function') {
        perm = await root.requestPermission({ mode: 'read' });
      }
      if (perm !== 'granted') throw new Error('Folder read permission denied');
    }
    const parts = String(relPath || '').replace(/^\/+/, '').split('/').filter(Boolean);
    if (!parts.length) throw new Error('Empty path');
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (parts[i] === '..' || parts[i] === '.') throw new Error('Invalid path');
      cur = await cur.getDirectoryHandle(parts[i]);
    }
    const fh = await cur.getFileHandle(parts[parts.length - 1]);
    const file = await fh.getFile();
    if (asText) return { text: await file.text() };
    return { buffer: await file.arrayBuffer() };
  }

  window.mmtCafe = {
    getStatus: async function () {
      let dismissedGuide = false;
      let remoteUrl = '';
      try {
        dismissedGuide = localStorage.getItem(CAFE_GUIDE_KEY) === '1';
        remoteUrl = String(localStorage.getItem(CAFE_REMOTE_KEY) || '').trim();
      } catch {}

      const h = await loadDirHandle();
      if (h) {
        try {
          const perm = typeof h.queryPermission === 'function' ? await h.queryPermission({ mode: 'read' }) : 'granted';
          if (perm === 'granted') {
            return {
              isDesktop: false,
              state: 'external-ready',
              transport: 'fs-handle',
              packDir: h.name || '本地资源包文件夹',
              defaultModelsDir: 'BA/models',
              dismissedGuide,
              counts: { students: 0, furniture: 0 },
            };
          }
        } catch {}
      }

      if (remoteUrl && !validateTargetUrl(remoteUrl + '/pack.json', 'GET')) {
        return {
          isDesktop: false,
          state: 'external-ready',
          packBaseUrl: remoteUrl.replace(/\/+$/, ''),
          remoteUrl,
          defaultModelsDir: 'BA/models',
          dismissedGuide,
          counts: { students: 0, furniture: 0 },
        };
      }

      if (window.__MMT_WEB_PROXY === true) {
        try {
          const r = await fetch('./mmt-cafe-meta', { cache: 'no-store' });
          if (r.ok) {
            const meta = await r.json();
            if (meta && meta.state === 'external-ready') {
              const absPackUrl = new URL('./ba-pack', window.location.href).href;
              return {
                isDesktop: false,
                state: 'external-ready',
                packBaseUrl: absPackUrl,
                packDir: meta.packDir || 'BA/models',
                defaultModelsDir: meta.defaultModelsDir || 'BA/models',
                dismissedGuide,
                counts: meta.counts || { students: 0, furniture: 0 },
              };
            }
          }
        } catch {}
      }

      return {
        isDesktop: false,
        state: 'starter-only',
        packBaseUrl: '',
        remoteUrl,
        defaultModelsDir: 'BA/models',
        dismissedGuide,
        counts: { students: 0, furniture: 3 },
      };
    },
    selectPackDir: async function () {
      if (typeof window.showDirectoryPicker !== 'function') {
        return Object.assign({ invalid: true }, await window.mmtCafe.getStatus());
      }
      try {
        const picked = await window.showDirectoryPicker({ mode: 'read' });
        const root = await resolveHandleSubRoot(picked);
        if (!root) return Object.assign({ invalid: true }, await window.mmtCafe.getStatus());
        await saveDirHandle(root);
        return await window.mmtCafe.getStatus();
      } catch {
        return Object.assign({ canceled: true }, await window.mmtCafe.getStatus());
      }
    },
    listPackFiles: async function () {
      const root = await loadDirHandle();
      if (!root) return [];
      if (typeof root.queryPermission === 'function') {
        let perm = await root.queryPermission({ mode: 'read' });
        if (perm !== 'granted' && typeof root.requestPermission === 'function') {
          perm = await root.requestPermission({ mode: 'read' });
        }
        if (perm !== 'granted') return [];
      }
      return await listHandleFilesRecursive(root, '', 0, 3);
    },
    clearPackDir: async function () {
      await saveDirHandle(null);
      try { localStorage.removeItem(CAFE_REMOTE_KEY); } catch {}
      return await window.mmtCafe.getStatus();
    },
    prepareModelsDir: async function () {
      if (window.__MMT_WEB_PROXY === true) {
        try {
          const initHeaders = {};
          if (window.__MMT_PROXY_TOKEN) initHeaders['X-MMT-Token'] = String(window.__MMT_PROXY_TOKEN);
          const r = await fetch('./mmt-cafe-init', { method: 'POST', headers: initHeaders });
          if (r.ok) {
            const d = await r.json();
            return Object.assign({ ok: true, packDir: d.packDir || 'BA/models' }, await window.mmtCafe.getStatus());
          }
        } catch {}
      }
      if (typeof window.showDirectoryPicker === 'function') {
        try {
          const base = await window.showDirectoryPicker({ mode: 'readwrite' });
          const ba = await base.getDirectoryHandle('BA', { create: true });
          const models = await ba.getDirectoryHandle('models', { create: true });
          await models.getDirectoryHandle('all-animation', { create: true });
          await models.getDirectoryHandle('cafe', { create: true });
          try {
            await models.getFileHandle('pack.json');
          } catch {
            const fh = await models.getFileHandle('pack.json', { create: true });
            const w = await fh.createWritable();
            await w.write(JSON.stringify({ version: 1, name: 'Blue Archive Cafe External Resource Pack', paths: { students: 'all-animation', furniture: 'cafe' } }, null, 2));
            await w.close();
          }
          await saveDirHandle(models);
          return Object.assign({ ok: true, packDir: (base.name || '') + '/BA/models' }, await window.mmtCafe.getStatus());
        } catch {}
      }
      return await window.mmtCafe.getStatus();
    },
    setRemoteUrl: async function (url) {
      const clean = String(url || '').trim().replace(/\/+$/, '');
      if (clean && validateTargetUrl(clean + '/pack.json', 'GET')) {
        return Object.assign({ invalid: true }, await window.mmtCafe.getStatus());
      }
      try {
        if (clean) localStorage.setItem(CAFE_REMOTE_KEY, clean);
        else localStorage.removeItem(CAFE_REMOTE_KEY);
      } catch {}
      return await window.mmtCafe.getStatus();
    },
    readPackFile: async function (relPath, asText) {
      return await readFileFromHandle(relPath, asText);
    },
    setDismissedGuide: async function (flag) {
      try { localStorage.setItem(CAFE_GUIDE_KEY, flag ? '1' : '0'); } catch {}
      return { ok: true, dismissedGuide: !!flag };
    },
    setLayoutMode: async function (mode) {
      return { ok: true, mode };
    },
  };
})();
