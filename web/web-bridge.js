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
  const ALLOWED_METHODS = { GET: 1, POST: 1, PUT: 1, PATCH: 1, DELETE: 1, HEAD: 1, OPTIONS: 1 };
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

  function parseIpv4Octets(ip) {
    const parts = String(ip || '').split('.');
    if (parts.length !== 4) return null;
    const nums = [];
    for (let i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i])) return null;
      const n = Number(parts[i]);
      if (n < 0 || n > 255) return null;
      nums.push(n);
    }
    return nums;
  }

  function isBlockedIpv4(ip) {
    const oct = parseIpv4Octets(ip);
    if (!oct) return false;
    const [a, b, c, d] = oct;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b === 100 && c === 100 && d === 200) return true;
    if (a === 192 && b === 0 && c === 0 && d === 192) return true;
    return false;
  }

  function parseIpv6Groups(raw) {
    let addr = String(raw || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
    if (!addr || addr.indexOf(':') === -1) return null;
    if (addr.indexOf('.') !== -1) {
      const lastColon = addr.lastIndexOf(':');
      const oct = parseIpv4Octets(addr.slice(lastColon + 1));
      if (!oct) return null;
      addr = addr.slice(0, lastColon + 1) + (((oct[0] << 8) | oct[1]).toString(16)) + ':' + (((oct[2] << 8) | oct[3]).toString(16));
    }
    const dbl = addr.indexOf('::');
    let groups = [];
    if (dbl >= 0) {
      if (addr.indexOf('::', dbl + 2) >= 0) return null;
      const left = addr.slice(0, dbl) ? addr.slice(0, dbl).split(':') : [];
      const right = addr.slice(dbl + 2) ? addr.slice(dbl + 2).split(':') : [];
      const missing = 8 - (left.length + right.length);
      if (missing < 1) return null;
      groups = left.concat(new Array(missing).fill('0'), right);
    } else {
      groups = addr.split(':');
      if (groups.length !== 8) return null;
    }
    const out = [];
    for (let i = 0; i < groups.length; i++) {
      if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
      out.push(parseInt(groups[i], 16));
    }
    return out.length === 8 ? out : null;
  }

  function isBlockedSsrfHostWeb(rawHost) {
    const h = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0];
    if (!h) return true;
    if (
      h === 'metadata.google.internal' ||
      h === 'metadata.goog' ||
      h === 'metadata.azure.internal' ||
      h.endsWith('.metadata.google.internal')
    ) {
      return true;
    }
    if (isBlockedIpv4(h)) return true;
    const g = parseIpv6Groups(h);
    if (g) {
      if (g.every((v) => v === 0)) return true;
      if ((g[0] & 0xffc0) === 0xfe80) return true;
      if (g[0] === 0xfd00 && g[1] === 0x0ec2 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 && g[7] === 0x0254) return true;
      const isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
      const isTranslated = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0;
      const isCompat = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && !(g[6] === 0 && g[7] === 1);
      const isNat64 = g[0] === 0x0064 && g[1] === 0xff9b && ((g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) || g[2] === 1);
      if (isMapped || isTranslated || isCompat || isNat64) {
        const v4 = `${(g[6] >> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >> 8) & 0xff}.${g[7] & 0xff}`;
        if (isBlockedIpv4(v4)) return true;
      }
    }
    return false;
  }

  function validateTargetUrl(rawUrl, method) {
    let u;
    try { u = new URL(String(rawUrl || '').trim()); } catch { return 'invalid URL'; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'blocked protocol: ' + u.protocol;
    if (isBlockedSsrfHostWeb(u.hostname)) {
      return 'blocked host: ' + String(u.hostname || '').toLowerCase();
    }
    const m = String(method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS[m]) return 'blocked method: ' + m;
    return '';
  }
  window.__mmtValidateTargetUrl = validateTargetUrl;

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
      backupInternalDir: '浏览器内部备份空间 (IndexedDB)',
    },
    'zh-TW': {
      confirmClear: '清空本機資料？',
      clearDetail: '將刪除所有已新增學生、聊天紀錄、自訂人設與瀏覽器本機設定，且無法復原。',
      cancel: '取消',
      clear: '清空',
      backupDone: '全部資料已匯出為 JSON 備份',
      backupInternalDir: '瀏覽器內部備份空間 (IndexedDB)',
    },
    en: {
      confirmClear: 'Clear all local data?',
      clearDetail: 'All added students, chat history, custom personas, and local browser settings will be deleted permanently.',
      cancel: 'Cancel',
      clear: 'Clear',
      backupDone: 'Full backup exported as JSON',
      backupInternalDir: 'Browser Internal Storage (IndexedDB)',
    },
    ja: {
      confirmClear: 'ローカルデータを消去しますか？',
      clearDetail: '追加した生徒・チャット履歴・カスタム設定・ブラウザ保存データがすべて削除され、元に戻せません。',
      cancel: 'キャンセル',
      clear: '消去',
      backupDone: '全データを JSON バックアップとして保存しました',
      backupInternalDir: 'ブラウザ内部バックアップ (IndexedDB)',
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
          if (!pr.ok) return { status: pr.status, error: 'proxy HTTP ' + pr.status };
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
        const isBin = /^(audio\/|image\/|video\/|font\/|model\/|application\/(octet-stream|pdf|zip|gzip|wasm))/i.test(mime);
        const maxBytes = 32 * 1024 * 1024;
        const lenHdr = Number((r.headers && r.headers.get('content-length')) || 0);
        if (lenHdr > maxBytes) {
          try { if (r.body && typeof r.body.cancel === 'function') await r.body.cancel(); } catch {}
          return { status: 0, error: 'response too large' };
        }
        const readCappedBytes = async (resp) => {
          if (resp && resp.body && typeof resp.body.getReader === 'function') {
            const reader = resp.body.getReader();
            const chunks = [];
            let total = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                total += value.byteLength;
                if (total > maxBytes) {
                  try { await reader.cancel(); } catch {}
                  return null;
                }
                chunks.push(value);
              }
            }
            const out = new Uint8Array(total);
            let off = 0;
            for (const c of chunks) { out.set(c, off); off += c.byteLength; }
            return out;
          }
          const ab = await resp.arrayBuffer();
          if (ab.byteLength > maxBytes) return null;
          return new Uint8Array(ab);
        };
        const bytes = await readCappedBytes(r);
        if (!bytes) return { status: 0, error: 'response too large' };
        if (isBin) {
          return { status: r.status, mime, b64: bytesToBase64(bytes) };
        }
        const txt = new TextDecoder().decode(bytes);
        return { status: r.status, mime, text: txt };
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
      const doClear = async () => {
        try { localStorage.clear(); } catch {}
        try {
          if (safeDbPromise) {
            const db = await safeDbPromise;
            db.close();
            safeDbPromise = null;
            cachedAesKeyPromise = null;
          }
        } catch {}
        try {
          if (cafeDbPromise) {
            const cdb = await cafeDbPromise;
            cdb.close();
            cafeDbPromise = null;
          }
        } catch {}
        try {
          if (backupDbPromise) {
            const bdb = await backupDbPromise;
            bdb.close();
            backupDbPromise = null;
          }
        } catch {}
        try { cachedDirHandle = null; } catch {}
        try { cachedBackupDirHandle = null; } catch {}
        if (window.indexedDB) {
          const deleteDb = (name) => new Promise((resolve) => {
            let done = false;
            const fin = () => { if (!done) { done = true; resolve(); } };
            const t = setTimeout(fin, 1200);
            try {
              const req = window.indexedDB.deleteDatabase(name);
              req.onsuccess = () => { clearTimeout(t); fin(); };
              req.onerror = () => { clearTimeout(t); fin(); };
              req.onblocked = () => { clearTimeout(t); fin(); };
            } catch {
              clearTimeout(t);
              fin();
            }
          });
          await Promise.all([
            deleteDb('mmt_web_safe_v1'),
            deleteDb('mmt_web_cafe_v1'),
            deleteDb('mmt_web_backup_v1'),
            deleteDb('mmt_wallpaper_db_v1'),
          ]);
        }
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
    setUnread: function () {},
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
  let safeDbPromise = null;
  function getSafeDb() {
    if (safeDbPromise) return safeDbPromise;
    safeDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        safeDbPromise = null;
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = window.indexedDB.open('mmt_web_safe_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys');
      };
      req.onerror = () => { safeDbPromise = null; reject(req.error || new Error('idb open error')); };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { safeDbPromise = null; cachedAesKeyPromise = null; };
        db.onversionchange = () => { db.close(); safeDbPromise = null; cachedAesKeyPromise = null; };
        resolve(db);
      };
    });
    return safeDbPromise;
  }

  let cachedAesKeyPromise = null;
  function getDbKey() {
    if (cachedAesKeyPromise) return cachedAesKeyPromise;
    cachedAesKeyPromise = (async () => {
      if (!window.indexedDB || !window.crypto || !window.crypto.subtle) {
        throw new Error('WebCrypto unavailable');
      }
      const db = await getSafeDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('keys', 'readonly');
        const getReq = tx.objectStore('keys').get('api_aes_v1');
        getReq.onsuccess = async () => {
          if (getReq.result) { resolve(getReq.result); return; }
          try {
            const key = await window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            const wtx = db.transaction('keys', 'readwrite');
            wtx.objectStore('keys').put(key, 'api_aes_v1');
            wtx.oncomplete = () => resolve(key);
            wtx.onerror = () => reject(wtx.error || new Error('idb key persist error'));
          } catch (err) {
            reject(err);
          }
        };
        getReq.onerror = () => reject(getReq.error || new Error('idb get error'));
      });
    })().catch((err) => {
      cachedAesKeyPromise = null;
      throw err;
    });
    return cachedAesKeyPromise;
  }

  async function idbKeyOp(mode, fn) {
    const db = await getSafeDb();
    return await new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('keys', mode);
        const store = tx.objectStore('keys');
        const r = fn(store);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error || new Error('idb op error'));
      } catch (err) {
        reject(err);
      }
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

  let cafeDbPromise = null;
  function getCafeDb() {
    if (cafeDbPromise) return cafeDbPromise;
    cafeDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { cafeDbPromise = null; reject(new Error('IndexedDB unavailable')); return; }
      const req = window.indexedDB.open('mmt_web_cafe_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
      };
      req.onerror = () => { cafeDbPromise = null; reject(req.error || new Error('idb error')); };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { cafeDbPromise = null; };
        db.onversionchange = () => { db.close(); cafeDbPromise = null; };
        resolve(db);
      };
    });
    return cafeDbPromise;
  }

  async function cafeIdbOp(mode, fn) {
    const db = await getCafeDb();
    return await new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('handles', mode);
        const r = fn(tx.objectStore('handles'));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error || new Error('idb op error'));
      } catch (err) { reject(err); }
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
      for (const subName of ['models-v2', 'models']) {
        try {
          return await ba.getDirectoryHandle(subName);
        } catch {}
      }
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

  // ── 7. 网页端自动备份桥：优先写入用户选定目录 (DirectoryHandle)，未选定则存入 IndexedDB 内部空间 ─
  let backupDbPromise = null;
  function getBackupDb() {
    if (backupDbPromise) return backupDbPromise;
    backupDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { backupDbPromise = null; reject(new Error('IndexedDB unavailable')); return; }
      const req = window.indexedDB.open('mmt_web_backup_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'name' });
      };
      req.onerror = () => { backupDbPromise = null; reject(req.error || new Error('idb error')); };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { backupDbPromise = null; };
        db.onversionchange = () => { db.close(); backupDbPromise = null; };
        resolve(db);
      };
    });
    return backupDbPromise;
  }

  async function backupIdbOp(storeName, mode, fn) {
    const db = await getBackupDb();
    return await new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, mode);
        const r = fn(tx.objectStore(storeName));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error || new Error('idb op error'));
      } catch (err) { reject(err); }
    });
  }

  function sanitizeWebBackupName(raw) {
    const parts = String(raw || '').trim().split(/[\\/]/);
    const base = parts[parts.length - 1] || '';
    let cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
    if (!cleaned) cleaned = 'momotalk_autobackup.json';
    if (!/\.json$/i.test(cleaned)) cleaned += '.json';
    if (cleaned.length > 120) cleaned = cleaned.slice(0, 115) + '.json';
    return cleaned;
  }

  let cachedBackupDirHandle;
  async function loadBackupDirHandle() {
    if (cachedBackupDirHandle !== undefined) return cachedBackupDirHandle;
    try {
      const h = await backupIdbOp('kv', 'readonly', (s) => s.get('dir_handle'));
      cachedBackupDirHandle = h || null;
      return cachedBackupDirHandle;
    } catch {
      return null;
    }
  }
  async function saveBackupDirHandle(h) {
    cachedBackupDirHandle = h || null;
    try {
      await backupIdbOp('kv', 'readwrite', (s) => (h ? s.put(h, 'dir_handle') : s.delete('dir_handle')));
    } catch {}
  }

  window.mmtBackup = {
    getConfig: async function () {
      const internalLabel = shellText('backupInternalDir');
      const canChooseDir = typeof window.showDirectoryPicker === 'function';
      const h = await loadBackupDirHandle();
      if (h) {
        return {
          canChooseDir,
          dirPath: h.name || internalLabel,
          defaultDirPath: internalLabel,
          isCustom: true,
          storageMode: 'fs-handle',
        };
      }
      return {
        canChooseDir,
        dirPath: internalLabel,
        defaultDirPath: internalLabel,
        isCustom: false,
        storageMode: 'idb',
      };
    },
    selectDir: async function () {
      const canChooseDir = typeof window.showDirectoryPicker === 'function';
      if (!canChooseDir) {
        return Object.assign({ ok: false, unsupported: true }, await window.mmtBackup.getConfig());
      }
      try {
        const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
        await saveBackupDirHandle(handle);
        return Object.assign({ ok: true }, await window.mmtBackup.getConfig());
      } catch {
        return Object.assign({ ok: false, canceled: true }, await window.mmtBackup.getConfig());
      }
    },
    resetDir: async function () {
      await saveBackupDirHandle(null);
      return Object.assign({ ok: true }, await window.mmtBackup.getConfig());
    },
    openDir: function () {
      return Promise.resolve({ ok: false });
    },
    writeAutoBackup: async function (filename, jsonText) {
      const text = String(jsonText || '');
      const safeName = sanitizeWebBackupName(filename);
      const internalLabel = shellText('backupInternalDir');
      const h = await loadBackupDirHandle();
      if (h) {
        try {
          let perm = typeof h.queryPermission === 'function' ? await h.queryPermission({ mode: 'readwrite' }) : 'granted';
          if (perm === 'granted') {
            const fh = await h.getFileHandle(safeName, { create: true });
            const w = await fh.createWritable();
            await w.write(text);
            await w.close();
            const dirName = h.name || internalLabel;
            const loc = `${dirName}/${safeName}`;
            return { ok: true, filePath: loc, dirPath: dirName, location: loc, storageMode: 'fs-handle' };
          }
        } catch {}
      }
      if (!window.indexedDB) {
        return { ok: false, error: 'indexedDB unavailable' };
      }
      try {
        await backupIdbOp('snapshots', 'readwrite', (s) => s.put({ name: safeName, savedAt: Date.now(), json: text }));
        try {
          // 使用单事务游标按 savedAt 淘汰超额备份，避免一次性将 30+ 份完整 JSON 加载进内存
          const db = await openBackupDb();
          if (db) {
            await new Promise((resolve) => {
              const tx = db.transaction('snapshots', 'readwrite');
              const store = tx.objectStore('snapshots');
              const meta = [];
              const curReq = store.openCursor();
              curReq.onsuccess = () => {
                const cur = curReq.result;
                if (cur) {
                  const v = cur.value;
                  meta.push({ key: cur.key, savedAt: Number((v && v.savedAt) || 0) });
                  cur.continue();
                } else if (meta.length > 30) {
                  meta.sort((a, b) => a.savedAt - b.savedAt);
                  const excess = meta.length - 30;
                  for (let i = 0; i < excess; i++) {
                    try { store.delete(meta[i].key); } catch {}
                  }
                }
              };
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
              tx.onabort = () => resolve();
            });
          }
        } catch {}
        const loc = `${internalLabel}/${safeName}`;
        return { ok: true, filePath: loc, dirPath: internalLabel, location: loc, storageMode: 'idb' };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    },
  };

  // ── 8. Web 端 Agent / LocalAI 垫片（支持局域网桌面或云端 API，并复用 SSRF 校验）─
  window.mmtLocalAI = {
    capabilities: async () => ({
      platform: 'web',
      nativeRuntime: false,
      supportsDownload: false,
      totalRamGB: (navigator && navigator.deviceMemory) || 6,
      backendNote: '网页版请通过「局域网桌面节点」或「云端 API」推理；移动端 GGUF 离线推理请使用 Android / iOS 客户端。',
    }),
    listInstalled: async () => [],
    activeSlot: async () => null,
    load: async () => ({ ok: false, error: '网页版不支持直接加载本地 GGUF，请使用局域网桌面或云端 API。' }),
    unload: async () => ({ ok: true }),
    acquireCreativeSlot: async () => ({ ok: true, unloadedPrevious: false }),
    releaseCreativeSlot: async () => ({ ok: true }),
    deleteModel: async () => ({ ok: false }),
    chat: async () => ({ ok: false, error: '网页版未内置 GGUF 原生运行时' }),
    onEvent: () => () => {},
  };

  window.mmtAgent = {
    fetchPublicUrl: async (rawUrl) => {
      const tools = window.MmtAgentTools;
      if (tools) {
        const v = tools.validatePublicFetchUrl(rawUrl);
        if (!v.ok) return { ok: false, error: v.reason };
      }
      if (!window.mmtVoiceBridge || typeof window.mmtVoiceBridge.request !== 'function') {
        return { ok: false, error: '网页桥尚未初始化' };
      }
      const res = await window.mmtVoiceBridge.request(rawUrl, { method: 'GET', timeoutMs: 12000 });
      if (!res || res.error || res.status < 200 || res.status >= 400) {
        return { ok: false, error: (res && res.error) || `HTTP ${(res && res.status) || 0}` };
      }
      const snippet = String(res.text || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 1500);
      return { ok: true, url: rawUrl, status: res.status, snippet };
    },
    mcpRequest: async (opts = {}) => {
      const mcp = window.MmtAgentMcp;
      if (mcp) {
        const v = mcp.validateMcpServerUrl(opts.url);
        if (!v.ok) return { ok: false, error: v.reason };
      }
      if (!window.mmtVoiceBridge || typeof window.mmtVoiceBridge.request !== 'function') {
        return { ok: false, error: '网页版需本地代理或允许 CORS 的 MCP 端点' };
      }
      const res = await window.mmtVoiceBridge.request(opts.url, {
        method: 'POST',
        timeoutMs: 25000,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(opts.headers || {}),
        },
        body: typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body || {}),
      });
      if (!res || res.error || res.status < 200 || res.status >= 400) {
        return { ok: false, status: (res && res.status) || 0, error: (res && res.error) || `HTTP ${(res && res.status) || 0}` };
      }
      return { ok: true, status: res.status, contentType: res.mime || '', text: res.text || '' };
    },
    runDeviceTool: async ({ tool, args = {} } = {}) => {
      if (tool === 'termux_shell') return { ok: false, error: '网页版不支持 Termux 命令执行' };
      if (tool === 'device_info' || tool === 'get_device_status') {
        return {
          ok: true,
          result: {
            platform: 'web',
            localTime: new Date().toLocaleString(),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            userAgent: navigator.userAgent,
          },
        };
      }
      if (tool === 'clipboard_read') {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          return { ok: false, error: '浏览器未授予读取剪贴板权限' };
        }
        return { ok: true, result: await navigator.clipboard.readText() };
      }
      if (tool === 'clipboard_write') {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
          return { ok: false, error: '浏览器不支持写入剪贴板' };
        }
        await navigator.clipboard.writeText(String(args.text || ''));
        return { ok: true, result: '已写入剪贴板' };
      }
      if (tool === 'set_reminder_alarm') {
        const sec = Math.max(1, Math.min(86400, Number(args.seconds) || 60));
        const msg = String(args.message || 'MomoTalk 提醒时间到了！').slice(0, 120);
        if (!window.__mmtWebReminders) window.__mmtWebReminders = new Set();
        if (window.__mmtWebReminders.size >= 32) {
          return { ok: false, error: '当前待触发提醒已达上限（32 个）' };
        }
        const tid = setTimeout(() => {
          window.__mmtWebReminders.delete(tid);
          try { showWebToast(`⏰ ${msg}`, true); } catch {}
        }, sec * 1000);
        window.__mmtWebReminders.add(tid);
        return { ok: true, result: `已设置网页倒计时提醒 (${sec} 秒)：${msg}` };
      }
      if (tool === 'share_or_open_url') {
        const tools = window.MmtAgentTools;
        if (tools) {
          const v = tools.validatePublicFetchUrl(args.url);
          if (!v.ok) return { ok: false, error: v.reason };
          window.open(v.url, '_blank', 'noopener,noreferrer');
          return { ok: true, result: `已打开公开链接：${v.url}` };
        }
      }
      return { ok: false, error: `网页端暂不支持设备工具：${tool}` };
    },
    speechStatus: async () => ({
      ok: true,
      platform: 'web',
      speechRecognition: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
      systemTts: Boolean(window.speechSynthesis),
    }),
    setVoiceCallMode: async () => ({ ok: true }),
    saveImageToGallery: async ({ dataUrl, filename } = {}) => {
      const s = String(dataUrl || '');
      if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(s)) {
        return { ok: false, error: '无效的图片数据' };
      }
      const safeName = String(filename || 'momotalk.png').replace(/[\\/:*?"<>|]/g, '_');
      const a = document.createElement('a');
      a.href = s;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: true, filename: safeName };
    },
    trimAndExportVideo: async () => ({ ok: false, fallbackBrowserRecorder: true }),
    lanCreativeRequest: async ({ url, method = 'GET', headers = {}, body } = {}) => {
      const p4 = window.MmtAgentPhase4;
      const check = p4 && typeof p4.validateLanDesktopEndpoint === 'function'
        ? p4.validateLanDesktopEndpoint(url)
        : { ok: /^https?:\/\//i.test(String(url || '')), url };
      if (!check.ok) return { ok: false, status: 0, error: check.reason || '局域网地址无效' };
      const cleanMethod = String(method || 'GET').toUpperCase();
      if (window.__MMT_WEB_PROXY === true && window.mmtVoiceBridge && typeof window.mmtVoiceBridge.request === 'function') {
        const pr = await window.mmtVoiceBridge.request(check.url, {
          method: cleanMethod,
          headers: headers && typeof headers === 'object' ? headers : {},
          body: (body !== undefined && cleanMethod !== 'GET' && cleanMethod !== 'HEAD')
            ? (typeof body === 'string' ? body : JSON.stringify(body))
            : undefined,
          timeoutMs: 60000,
        });
        if (!pr || pr.error) return { ok: false, status: (pr && pr.status) || 0, error: (pr && pr.error) || 'proxy error' };
        const ok = pr.status >= 200 && pr.status < 300;
        const mime = String(pr.mime || 'application/octet-stream').split(';')[0].trim();
        return { ok, status: pr.status, mime, b64: pr.b64 || undefined, text: pr.text || undefined, error: ok ? undefined : `HTTP ${pr.status}` };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 60000);
      try {
        const opts = {
          method: cleanMethod,
          headers: headers && typeof headers === 'object' ? headers : {},
          redirect: 'manual',
          signal: ctrl.signal,
        };
        if (body !== undefined && cleanMethod !== 'GET' && cleanMethod !== 'HEAD') {
          opts.body = typeof body === 'string' ? body : JSON.stringify(body);
        }
        const resp = await fetch(check.url, opts);
        const maxBytes = 32 * 1024 * 1024;
        const lenHdr = Number((resp.headers && resp.headers.get('content-length')) || 0);
        if (lenHdr > maxBytes) {
          try { if (resp.body && typeof resp.body.cancel === 'function') await resp.body.cancel(); } catch {}
          return { ok: false, status: resp.status, error: '响应体积超过 32 MiB 上限' };
        }
        let bytes;
        if (resp.body && typeof resp.body.getReader === 'function') {
          const reader = resp.body.getReader();
          const chunks = [];
          let total = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              total += value.byteLength;
              if (total > maxBytes) {
                try { await reader.cancel(); } catch {}
                return { ok: false, status: resp.status, error: '响应体积超过 32 MiB 上限' };
              }
              chunks.push(value);
            }
          }
          bytes = new Uint8Array(total);
          let off = 0;
          for (const c of chunks) { bytes.set(c, off); off += c.byteLength; }
        } else {
          const ab = await resp.arrayBuffer();
          if (ab.byteLength > maxBytes) {
            return { ok: false, status: resp.status, error: '响应体积超过 32 MiB 上限' };
          }
          bytes = new Uint8Array(ab);
        }
        const mime = String(resp.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
        const isBinary = mime.startsWith('image/') || mime.startsWith('audio/') || mime.startsWith('video/');
        let b64;
        let text;
        if (isBinary) {
          b64 = bytesToBase64(bytes);
        } else {
          text = new TextDecoder().decode(bytes);
        }
        return { ok: resp.ok, status: resp.status, mime, b64, text, error: resp.ok ? undefined : `HTTP ${resp.status}` };
      } catch (err) {
        return { ok: false, status: 0, error: String((err && err.message) || err) };
      } finally {
        clearTimeout(timer);
      }
    },
    saveMediaFile: async ({ dataUrl, filename } = {}) => {
      const s = String(dataUrl || '');
      if (!/^data:(?:audio|video)\//i.test(s)) return { ok: false, error: '无效的音视频数据' };
      const safeName = String(filename || `momotalk_${Date.now()}.bin`).replace(/[\\/:*?"<>|]/g, '_');
      const a = document.createElement('a');
      a.href = s;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: true, filename: safeName };
    },
  };

  // ── 8. Phase 5: 网页版连接桌面 MomoTalk / OpenClaw Gateway 桥（本地 Web 测试服支持完整双引擎）──
  const webWeixinSubs = new Set();
  let webWeixinLastSeq = 0;
  let webWeixinPollTimer = null;

  let webWeixinPollInFlight = false;

  async function callLocalWeixinEndpoint(action, payload) {
    const hdrs = { 'Content-Type': 'application/json' };
    if (window.__MMT_PROXY_TOKEN) hdrs['X-MMT-Token'] = String(window.__MMT_PROXY_TOKEN);
    const resp = await fetch('./mmt-weixin/' + action, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify(payload || {}),
    });
    if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
    return await resp.json();
  }

  function ensureLocalWeixinEventPoller() {
    if (window.__MMT_WEB_PROXY !== true || webWeixinPollTimer || webWeixinSubs.size === 0) return;
    webWeixinPollTimer = setInterval(async () => {
      if (webWeixinSubs.size === 0) {
        clearInterval(webWeixinPollTimer);
        webWeixinPollTimer = null;
        return;
      }
      if (webWeixinPollInFlight) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      webWeixinPollInFlight = true;
      try {
        const res = await callLocalWeixinEndpoint('poll-events', { sinceSeq: webWeixinLastSeq });
        if (res && res.ok) {
          if (typeof res.lastSeq === 'number') webWeixinLastSeq = res.lastSeq;
          const list = Array.isArray(res.events) ? res.events : [];
          for (const ev of list) {
            for (const cb of webWeixinSubs) {
              try { cb(ev, 'mmt-weixin:event'); } catch {}
            }
          }
        }
      } catch {} finally {
        webWeixinPollInFlight = false;
      }
    }, 1200);
  }

  function getGatewayUrlFromStorage() {
    try {
      const raw = JSON.parse(localStorage.getItem('mmt_weixin_cfg_v1') || '{}');
      return String((raw && raw.lanGatewayUrl) || 'http://127.0.0.1:18789').trim().replace(/\/+$/, '');
    } catch {
      return 'http://127.0.0.1:18789';
    }
  }
  window.mmtWeixin = {
    status: async function () {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('status', {});
      }
      const gw = getGatewayUrlFromStorage();
      const bad = gw ? validateTargetUrl(gw + '/v1/models', 'GET') : '网关地址为空';
      if (bad) {
        return { connected: false, hasCredentials: false, polling: false, lastError: bad };
      }
      const res = await window.mmtVoiceBridge.request(gw + '/v1/models', { method: 'GET', timeoutMs: 3500 });
      const ok = Boolean(res && res.status >= 200 && res.status < 500);
      return {
        connected: ok,
        hasCredentials: ok,
        polling: false,
        baseUrl: gw,
        lastError: ok ? '' : ((res && res.error) || '桌面 OpenClaw 网关未响应'),
      };
    },
    inspectOpenClaw: async function () {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('inspect-openclaw', {});
      }
      const st = await window.mmtWeixin.status();
      return { platform: 'web', gatewayReachable: st.connected, gatewayUrl: st.baseUrl || '' };
    },
    runOpenClawInstall: async function (opts) {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('run-openclaw-install', opts || {});
      }
      return { ok: false, error: '网页版无法在本机运行 CLI，请在桌面版或本地 Web 测试服执行 npx -y @tencent-weixin/openclaw-weixin-cli@latest install' };
    },
    cancelInstall: async function () {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('cancel-install', {});
      }
      return { ok: true };
    },
    syncWorkspace: async function (opts) {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('sync-workspace', opts || {});
      }
      return { ok: true, webPreviewOnly: true };
    },
    startDirectQr: async function (opts) {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('start-direct-qr', opts || {});
      }
      return { ok: false, error: '纯静态网页受浏览器 CORS 限制，无法直连微信 iLink 服务器；请使用本地 Web 测试服、桌面版或安卓版。' };
    },
    pollDirectQr: async function (opts) {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('poll-direct-qr', opts || {});
      }
      return { ok: false, error: '网页端请使用本地 Web 测试服或桌面版完成扫码' };
    },
    connectDirect: async function () {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('connect-direct', {});
      }
      return { ok: false, error: '网页端请通过桌面 OpenClaw 网关协同' };
    },
    disconnect: async function (opts) {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('disconnect', opts || {});
      }
      return { ok: true };
    },
    unbindOwner: async function () {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('unbind-owner', {});
      }
      return { ok: true };
    },
    sendReply: async function (opts) {
      if (window.__MMT_WEB_PROXY === true) {
        return await callLocalWeixinEndpoint('send-reply', opts || {});
      }
      return { ok: false, error: '纯静态网页仅作桌面网关控制台' };
    },
    onEvent: function (cb) {
      if (typeof cb !== 'function') return function () {};
      webWeixinSubs.add(cb);
      ensureLocalWeixinEventPoller();
      return function () {
        webWeixinSubs.delete(cb);
        if (webWeixinSubs.size === 0 && webWeixinPollTimer) {
          clearInterval(webWeixinPollTimer);
          webWeixinPollTimer = null;
        }
      };
    },
  };
})();
