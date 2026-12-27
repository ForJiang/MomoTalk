/**
 * MomoTalk Desktop OpenClaw Companion & Direct WeChat iLink Bot Runtime
 * (Electron / Node.js CommonJS, Clean-Room GPL-3.0-or-later).
 *
 * Dual-engine support on Desktop (Windows / macOS / Linux):
 *   1. Managed OpenClaw companion: env probe, built-in execution of
 *      `npx -y @tencent-weixin/openclaw-weixin-cli@latest install`,
 *      live stdout QR extraction, atomic ~/.openclaw/workspace markdown sync.
 *   2. Zero-dependency Direct iLink Bot HTTP long-poll service with OS-encrypted
 *      credentials, LRU deduplication, and single-owner WeChat binding.
 */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const weixinIlink = require('./weixin-ilink');
const agentOpenClaw = require('./agent-openclaw');

const CMD_INSTALL_OPENCLAW = 'npm install -g openclaw@latest';
const CMD_OFFICIAL_WEIXIN = agentOpenClaw.OFFICIAL_WEIXIN_INSTALL_CMD;
const CHINA_NPM_REGISTRY = 'https://registry.npmmirror.com';

function compareSemverTuple(verStr, minMajor, minMinor, minPatch) {
  const m = String(verStr || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return false;
  const maj = Number(m[1]);
  const min = Number(m[2]);
  const pat = Number(m[3]);
  if (maj !== minMajor) return maj > minMajor;
  if (min !== minMinor) return min > minMinor;
  return pat >= minPatch;
}

function runShellCheck(cmdStr, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const file = isWin ? 'cmd.exe' : '/bin/sh';
    const args = isWin ? ['/d', '/s', '/c', cmdStr] : ['-c', cmdStr];
    try {
      execFile(file, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
        } else {
          resolve({ ok: true, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
        }
      });
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: String((err && err.message) || err) });
    }
  });
}

async function inspectOpenClawEnv(fetchFn) {
  const fn = typeof fetchFn === 'function' ? fetchFn : globalThis.fetch;
  const openclawDir = path.join(os.homedir(), '.openclaw');
  const workspaceDir = path.join(openclawDir, 'workspace');
  const configPath = path.join(openclawDir, 'openclaw.json');

  let nodeVersion = String(process.versions && process.versions.node ? ('v' + process.versions.node) : '');
  const nodeCheck = await runShellCheck('node -v', 3500);
  if (nodeCheck.ok && nodeCheck.stdout) {
    nodeVersion = nodeCheck.stdout.split(/\r?\n/)[0].trim();
  }
  const nodeOk = compareSemverTuple(nodeVersion, 22, 13, 0);

  const [npxCheck, openclawCheck] = await Promise.all([
    runShellCheck('npx --version', 4000),
    runShellCheck('openclaw --version', 4000),
  ]);

  let configExists = false;
  try {
    await fsp.access(configPath);
    configExists = true;
  } catch {}

  let gatewayReachable = false;
  if (typeof fn === 'function') {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, 1500) : null;
    try {
      const resp = await fn(agentOpenClaw.OPENCLAW_GATEWAY_URL + '/v1/models', {
        method: 'GET',
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (resp && (resp.ok || (Number(resp.status) > 0 && Number(resp.status) < 500))) {
        gatewayReachable = true;
      }
    } catch {} finally {
      if (timer) clearTimeout(timer);
    }
  }

  return {
    platform: process.platform,
    nodeVersion,
    nodeOk,
    npxOk: Boolean(npxCheck.ok),
    openclawInstalled: Boolean(openclawCheck.ok),
    openclawVersion: openclawCheck.ok ? openclawCheck.stdout.split(/\r?\n/)[0].trim() : '',
    configExists,
    configPath,
    workspaceDir,
    gatewayUrl: agentOpenClaw.OPENCLAW_GATEWAY_URL,
    gatewayReachable,
    officialInstallCmd: CMD_OFFICIAL_WEIXIN,
  };
}

function killChildTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true, timeout: 4000 }, () => {});
    } else {
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    }
  } catch {}
  try {
    child.kill('SIGTERM');
  } catch {}
}

/**
 * Runs the official WeChat OpenClaw plugin install command (and optionally installs `openclaw`)
 * using fixed hardcoded commands (no shell interpolation) and streams logs + detected QR URLs.
 */
function runOfficialWeixinInstall(opts = {}) {
  const onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {};
  const onQrUrl = typeof opts.onQrUrl === 'function' ? opts.onQrUrl : () => {};
  const onDone = typeof opts.onDone === 'function' ? opts.onDone : () => {};
  const autoInstallOpenClaw = Boolean(opts.autoInstallOpenClaw);
  const useChinaRegistry = opts.useChinaRegistry !== false;

  const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
  if (useChinaRegistry) {
    env.NPM_CONFIG_REGISTRY = CHINA_NPM_REGISTRY;
  }

  let canceled = false;
  let finished = false;
  let activeChild = null;
  let lastQr = '';

  function finish(result) {
    if (finished) return;
    finished = true;
    activeChild = null;
    onDone(result);
  }

  function spawnStep(constantCmd) {
    return new Promise((resolve) => {
      if (canceled) {
        resolve({ ok: false, canceled: true, exitCode: -1, error: '用户已取消安装' });
        return;
      }
      onLog('> ' + constantCmd + '\n', 'info');
      const isWin = process.platform === 'win32';
      const exe = isWin ? 'cmd.exe' : '/bin/sh';
      const args = isWin ? ['/d', '/s', '/c', constantCmd] : ['-c', constantCmd];
      let child;
      try {
        child = spawn(exe, args, {
          env,
          detached: !isWin,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (err) {
        const msg = String((err && err.message) || err);
        onLog('[error] ' + msg + '\n', 'stderr');
        resolve({ ok: false, exitCode: -1, error: msg });
        return;
      }
      activeChild = child;

      let qrTail = '';
      const handleChunk = (streamName) => (buf) => {
        const text = String(buf || '');
        if (!text) return;
        onLog(text, streamName);
        const clean = text.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
        qrTail = (qrTail + clean).slice(-1024);
        const qr = agentOpenClaw.extractQrFromCliOutput(qrTail);
        if (qr && qr.found && qr.value && qr.value !== lastQr) {
          lastQr = qr.value;
          onQrUrl(qr.value);
        }
      };

      if (child.stdout) child.stdout.on('data', handleChunk('stdout'));
      if (child.stderr) child.stderr.on('data', handleChunk('stderr'));

      let stepSettled = false;
      const stepTimeout = setTimeout(() => {
        if (stepSettled) return;
        stepSettled = true;
        onLog('\n[MomoTalk] 安装步骤超时（10分钟），已自动终止。\n', 'stderr');
        killChildTree(child);
        resolve({ ok: false, exitCode: -1, error: '安装步骤超时' });
      }, 10 * 60 * 1000);
      child.on('error', (err) => {
        if (stepSettled) return;
        stepSettled = true;
        clearTimeout(stepTimeout);
        resolve({ ok: false, exitCode: -1, error: String((err && err.message) || err) });
      });
      child.on('close', (code) => {
        if (stepSettled) return;
        stepSettled = true;
        clearTimeout(stepTimeout);
        if (canceled) {
          resolve({ ok: false, canceled: true, exitCode: Number(code == null ? -1 : code), error: '用户已取消安装' });
        } else {
          resolve({ ok: code === 0, exitCode: Number(code == null ? -1 : code), error: code === 0 ? '' : ('Exit code ' + code) });
        }
      });
    });
  }

  (async () => {
    try {
      if (autoInstallOpenClaw) {
        const step1 = await spawnStep(CMD_INSTALL_OPENCLAW);
        if (!step1.ok) {
          finish(step1);
          return;
        }
      }
      const step2 = await spawnStep(CMD_OFFICIAL_WEIXIN);
      finish(step2);
    } catch (err) {
      finish({ ok: false, exitCode: -1, error: String((err && err.message) || err) });
    }
  })();

  return {
    cancel() {
      if (finished || canceled) return;
      canceled = true;
      onLog('\n[MomoTalk] 正在终止安装进程...\n', 'info');
      killChildTree(activeChild);
      finish({ ok: false, canceled: true, exitCode: -1, error: '用户已取消安装' });
    },
  };
}

function writeFileAtomicSync(targetPath, content) {
  const dir = path.dirname(targetPath);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmp = path.join(dir, `.tmp_${path.basename(targetPath)}_${process.pid}_${rand}`);
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, targetPath);
  } catch {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
    fs.writeFileSync(targetPath, content, { encoding: 'utf8', mode: 0o600 });
  }
}

async function writeFileAtomicAsync(targetPath, content) {
  const dir = path.dirname(targetPath);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmp = path.join(dir, `.tmp_${path.basename(targetPath)}_${process.pid}_${rand}`);
  try {
    await fsp.writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 });
    await fsp.rename(tmp, targetPath);
  } catch {
    try { await fsp.unlink(tmp); } catch {}
    await fsp.writeFile(targetPath, content, { encoding: 'utf8', mode: 0o600 });
  }
}

function syncWorkspaceFiles({ workspaceDir, student, memory, recentHistory, heartbeatCfg } = {}) {
  const targetDir = path.resolve(workspaceDir || path.join(os.homedir(), '.openclaw', 'workspace'));
  const compiled = agentOpenClaw.compileStudentToOpenClawWorkspace({
    student,
    memory,
    recentHistory,
    heartbeatCfg,
  });
  fs.mkdirSync(targetDir, { recursive: true });
  const fileNames = ['SOUL.md', 'MEMORY.md', 'AGENTS.md', 'HEARTBEAT.md'];
  for (const name of fileNames) {
    writeFileAtomicSync(path.join(targetDir, name), compiled[name] || '');
  }
  return {
    ok: true,
    workspaceDir: targetDir,
    files: fileNames,
  };
}

/**
 * Creates a lazy-loaded, OS-encrypted WeChat Official iLink HTTP Long-Poll Bot service.
 * Never starts network timers at construction time so requiring main.js stays side-effect-free.
 */
function createDesktopWeixinIlinkService({
  stateFile,
  encryptFn,
  decryptFn,
  emitEvent,
  fetchFn,
  allowLocalTest = false,
} = {}) {
  const doFetch = (...args) => {
    const fn = typeof fetchFn === 'function' ? fetchFn : globalThis.fetch;
    if (typeof fn !== 'function') throw new Error('fetch API unavailable');
    return fn(...args);
  };
  const emit = typeof emitEvent === 'function' ? emitEvent : () => {};

  const dedup = weixinIlink.createLruDedup(500);
  const ownerGuard = weixinIlink.createOwnerGuard('');

  const state = {
    baseUrl: weixinIlink.ILINK_DEFAULT_BASE_URL,
    botToken: '',
    botId: '',
    syncBuf: '',
    ownerUserId: '',
    lastContextToken: '',
    lastInboundAt: 0,
    pendingQrCode: '',
    pendingQrUrl: '',
    lastError: '',
  };

  let loaded = false;
  let polling = false;
  let pollGeneration = 0;
  let activePollAbort = null;
  let activeBackoffTimer = null;
  let activeBackoffResolve = null;
  let persistChain = Promise.resolve();

  async function encodeSecret(plain) {
    const s = String(plain || '');
    if (!s) return '';
    if (typeof encryptFn === 'function') {
      try {
        const cipher = await Promise.resolve(encryptFn(s));
        if (cipher && typeof cipher === 'string') return 'enc:' + cipher;
      } catch {}
    }
    return 'plain:' + s;
  }

  async function decodeSecret(stored) {
    const raw = String(stored || '');
    if (!raw) return '';
    if (raw.startsWith('enc:')) {
      if (typeof decryptFn !== 'function') return '';
      try {
        const out = await Promise.resolve(decryptFn(raw.slice(4)));
        return String(out || '');
      } catch {
        return '';
      }
    }
    if (raw.startsWith('plain:')) return raw.slice(6);
    return raw;
  }

  async function ensureLoaded() {
    if (loaded) return;
    loaded = true;
    if (!stateFile) return;
    try {
      const raw = await fsp.readFile(stateFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.baseUrl) {
        const v = weixinIlink.validateIlinkBaseUrl(parsed.baseUrl, { allowLocalTest });
        if (v.ok) state.baseUrl = v.url;
      }
      state.botId = String(parsed.botId || '');
      state.syncBuf = String(parsed.syncBuf || '');
      state.ownerUserId = String(parsed.ownerUserId || '');
      state.lastContextToken = String(parsed.lastContextToken || '');
      state.lastInboundAt = Number(parsed.lastInboundAt || 0);
      state.botToken = await decodeSecret(parsed.botTokenEnc || '');
      ownerGuard.setOwnerId(state.ownerUserId);
    } catch {}
  }

  async function persistState() {
    if (!stateFile) return;
    persistChain = persistChain.then(async () => {
      try {
        await fsp.mkdir(path.dirname(stateFile), { recursive: true });
        const payload = {
          baseUrl: state.baseUrl,
          botId: state.botId,
          syncBuf: state.syncBuf,
          ownerUserId: ownerGuard.getOwnerId() || state.ownerUserId || '',
          lastContextToken: state.lastContextToken,
          lastInboundAt: state.lastInboundAt,
          botTokenEnc: await encodeSecret(state.botToken),
        };
        await writeFileAtomicAsync(stateFile, JSON.stringify(payload, null, 2));
      } catch {}
    });
    return persistChain;
  }

  function buildStatusSnapshot() {
    return {
      connected: Boolean(state.botToken && polling),
      hasCredentials: Boolean(state.botToken),
      polling,
      botId: state.botId,
      baseUrl: state.baseUrl,
      ownerUserId: ownerGuard.getOwnerId() || state.ownerUserId || '',
      hasContextToken: Boolean(state.lastContextToken),
      lastInboundAt: state.lastInboundAt,
      lastError: state.lastError,
    };
  }

  function emitStatus() {
    try {
      emit({ type: 'status', status: buildStatusSnapshot() });
    } catch {}
  }

  async function getStatus() {
    await ensureLoaded();
    return buildStatusSnapshot();
  }

  const MAX_ILINK_RESP_BYTES = 4 * 1024 * 1024;
  async function readTextCapped(resp) {
    if (resp && resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_ILINK_RESP_BYTES) {
            try { await reader.cancel(); } catch {}
            throw new Error('iLink response too large');
          }
          chunks.push(Buffer.from(value));
        }
      }
      return Buffer.concat(chunks, total).toString('utf8');
    }
    const text = await resp.text();
    if (text.length > MAX_ILINK_RESP_BYTES) throw new Error('iLink response too large');
    return text;
  }

  async function fetchJsonWithTimeout(url, init, timeoutMs) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, timeoutMs) : null;
    try {
      const merged = { redirect: 'manual', ...init };
      if (ctrl && !merged.signal) merged.signal = ctrl.signal;
      const resp = await doFetch(url, merged);
      const text = await readTextCapped(resp);
      let data = {};
      try { data = JSON.parse(text); } catch {}
      return { ok: resp.ok, status: resp.status, data, rawText: text };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function startQrLogin(opts = {}) {
    await ensureLoaded();
    const targetUrl = String(opts.baseUrl || weixinIlink.ILINK_DEFAULT_BASE_URL).trim();
    const v = weixinIlink.validateIlinkBaseUrl(targetUrl, { allowLocalTest });
    if (!v.ok) return { ok: false, error: v.reason };

    try {
      const res = await fetchJsonWithTimeout(
        weixinIlink.buildGetQrCodeUrl(v.url),
        { method: 'GET', headers: weixinIlink.buildIlinkHeaders() },
        15000
      );
      if (!res.ok || !res.data || !res.data.qrcode) {
        const err = (res.data && (res.data.errmsg || res.data.error)) || ('HTTP ' + res.status);
        return { ok: false, error: '获取微信登录二维码失败：' + err };
      }
      state.baseUrl = v.url;
      state.pendingQrCode = String(res.data.qrcode);
      state.pendingQrUrl = String(res.data.qrcode_img_content || res.data.qrcode_url || '');
      state.lastError = '';
      return {
        ok: true,
        qrcode: state.pendingQrCode,
        qrcodeImgContent: state.pendingQrUrl,
        baseUrl: state.baseUrl,
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  }

  async function pollQrStatus(opts = {}) {
    await ensureLoaded();
    const qr = String(opts.qrcode || state.pendingQrCode || '').trim();
    if (!qr) return { ok: false, error: '暂无待扫描的二维码会话' };
    const v = weixinIlink.validateIlinkBaseUrl(opts.baseUrl || state.baseUrl, { allowLocalTest });
    if (!v.ok) return { ok: false, error: v.reason };

    try {
      const res = await fetchJsonWithTimeout(
        weixinIlink.buildQrStatusUrl(v.url, qr),
        { method: 'GET', headers: weixinIlink.buildIlinkHeaders() },
        15000
      );
      if (!res.ok) {
        return { ok: false, error: '查询扫码状态失败：HTTP ' + res.status };
      }
      const d = res.data || {};
      const qrStatus = String(d.status || 'wait');
      if (qrStatus === 'confirmed' && d.bot_token) {
        let nextBase = v.url;
        if (d.baseurl) {
          const bv = weixinIlink.validateIlinkBaseUrl(d.baseurl, { allowLocalTest });
          if (!bv.ok) {
            return { ok: false, error: '服务端返回的 baseurl 未通过官方域名校验：' + bv.reason };
          }
          nextBase = bv.url;
        }
        state.baseUrl = nextBase;
        state.botToken = String(d.bot_token);
        state.botId = String(d.ilink_bot_id || '');
        state.syncBuf = '';
        state.pendingQrCode = '';
        state.pendingQrUrl = '';
        state.lastError = '';
        if (ownerGuard.getOwnerId()) state.ownerUserId = ownerGuard.getOwnerId();
        await persistState();
        emitStatus();
      }
      return {
        ok: true,
        status: qrStatus,
        botId: state.botId,
        baseUrl: state.baseUrl,
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  }

  async function pollOnce() {
    await ensureLoaded();
    if (!state.botToken) return { ok: false, error: '尚未扫码绑定微信 Bot Token' };
    const v = weixinIlink.validateIlinkBaseUrl(state.baseUrl, { allowLocalTest });
    if (!v.ok) return { ok: false, error: v.reason };

    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    activePollAbort = ctrl;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, 35000) : null;
    try {
      const resp = await doFetch(weixinIlink.buildGetUpdatesUrl(v.url), {
        method: 'POST',
        headers: weixinIlink.buildIlinkHeaders(state.botToken),
        body: JSON.stringify(weixinIlink.buildGetUpdatesBody(state.syncBuf)),
        redirect: 'manual',
        signal: ctrl ? ctrl.signal : undefined,
      });
      const text = await readTextCapped(resp);
      let data = {};
      try { data = JSON.parse(text); } catch {}
      if (!resp.ok) {
        state.lastError = 'HTTP ' + resp.status;
        return { ok: false, status: resp.status, error: state.lastError };
      }
      if (typeof data.ret === 'number' && data.ret !== 0) {
        state.lastError = String(data.errmsg || ('iLink ret=' + data.ret));
        return { ok: false, ret: data.ret, error: state.lastError };
      }

      const parsed = weixinIlink.parseInboundMessages(data, dedup);
      let dirty = false;
      if (parsed.nextSyncBuf !== null && parsed.nextSyncBuf !== state.syncBuf) {
        state.syncBuf = parsed.nextSyncBuf;
        dirty = true;
      }

      const allowedMessages = [];
      let blockedCount = 0;
      for (const msg of parsed.messages) {
        const chk = ownerGuard.checkAndBind(msg.fromUserId);
        if (!chk.allowed) {
          blockedCount += 1;
          continue;
        }
        if (chk.ownerId && state.ownerUserId !== chk.ownerId) {
          state.ownerUserId = chk.ownerId;
          dirty = true;
        }
        if (msg.contextToken && msg.contextToken !== state.lastContextToken) {
          state.lastContextToken = msg.contextToken;
          dirty = true;
        }
        state.lastInboundAt = Date.now();
        dirty = true;
        allowedMessages.push(msg);
        try {
          emit({
            type: 'inbound',
            message: msg,
            ownerBound: Boolean(chk.newlyBound),
            ownerUserId: chk.ownerId,
          });
        } catch {}
      }

      state.lastError = '';
      if (dirty) await persistState();
      return {
        ok: true,
        messages: allowedMessages,
        blockedCount,
        nextSyncBuf: state.syncBuf,
      };
    } catch (err) {
      const msg = String((err && err.message) || err);
      const isAbort = err && err.name === 'AbortError';
      if (!isAbort) state.lastError = msg;
      return { ok: false, aborted: isAbort, error: msg };
    } finally {
      if (timer) clearTimeout(timer);
      if (activePollAbort === ctrl) activePollAbort = null;
    }
  }

  async function startPolling() {
    await ensureLoaded();
    if (!state.botToken) return { ok: false, error: '尚未登录绑定微信 Bot' };
    if (polling) return { ok: true, alreadyRunning: true, status: buildStatusSnapshot() };

    polling = true;
    const myGen = ++pollGeneration;
    emitStatus();

    const sleepBackoff = (ms) => new Promise((res) => {
      activeBackoffResolve = res;
      activeBackoffTimer = setTimeout(() => {
        activeBackoffTimer = null;
        activeBackoffResolve = null;
        res();
      }, ms);
    });

    (async () => {
      let backoffMs = 1500;
      while (polling && myGen === pollGeneration) {
        const r = await pollOnce();
        if (!polling || myGen !== pollGeneration) break;
        if (r && r.ok) {
          backoffMs = 1500;
          await sleepBackoff(150);
        } else {
          if (r && (r.status === 401 || r.status === 403)) {
            polling = false;
            emitStatus();
            break;
          }
          const wait = r && r.aborted ? 300 : backoffMs;
          if (!r || !r.aborted) backoffMs = Math.min(30000, backoffMs * 2);
          emitStatus();
          await sleepBackoff(wait);
        }
      }
    })().catch(() => {
      polling = false;
      emitStatus();
    });

    return { ok: true, status: buildStatusSnapshot() };
  }

  function stopPolling() {
    polling = false;
    pollGeneration += 1;
    if (activeBackoffTimer) {
      clearTimeout(activeBackoffTimer);
      activeBackoffTimer = null;
    }
    if (activeBackoffResolve) {
      const resolveFn = activeBackoffResolve;
      activeBackoffResolve = null;
      try { resolveFn(); } catch {}
    }
    if (activePollAbort) {
      try { activePollAbort.abort(); } catch {}
      activePollAbort = null;
    }
    emitStatus();
    return { ok: true };
  }

  async function sendTextReply(opts = {}) {
    await ensureLoaded();
    if (!state.botToken) return { ok: false, error: '尚未绑定微信 Bot Token' };
    const v = weixinIlink.validateIlinkBaseUrl(state.baseUrl, { allowLocalTest });
    if (!v.ok) return { ok: false, error: v.reason };

    const toUserId = String(opts.toUserId || ownerGuard.getOwnerId() || state.ownerUserId || '').trim();
    if (!toUserId) return { ok: false, error: '尚未绑定主人微信号，无法主动发送回复' };
    const text = String(opts.text || '').trim();
    if (!text) return { ok: false, error: '发送内容不能为空' };
    const contextToken = String(opts.contextToken || state.lastContextToken || '');

    try {
      const payload = weixinIlink.buildSendTextBody({ toUserId, text, contextToken });
      const res = await fetchJsonWithTimeout(
        weixinIlink.buildSendMessageUrl(v.url),
        {
          method: 'POST',
          headers: weixinIlink.buildIlinkHeaders(state.botToken),
          body: JSON.stringify(payload),
        },
        15000
      );
      if (res.ok && (res.data.ret === undefined || res.data.ret === 0)) {
        return { ok: true, status: res.status, body: res.data };
      }
      return {
        ok: false,
        status: res.status,
        body: res.data,
        error: (res.data && res.data.errmsg) || ('HTTP ' + res.status),
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  }

  async function unbindOwner() {
    await ensureLoaded();
    ownerGuard.unbind();
    state.ownerUserId = '';
    state.lastContextToken = '';
    await persistState();
    emitStatus();
    return { ok: true, status: buildStatusSnapshot() };
  }

  async function disconnect(opts = {}) {
    await ensureLoaded();
    stopPolling();
    if (opts && opts.clearCredentials) {
      state.botToken = '';
      state.botId = '';
      state.syncBuf = '';
      state.lastContextToken = '';
      state.pendingQrCode = '';
      state.pendingQrUrl = '';
      state.lastError = '';
      await persistState();
    }
    emitStatus();
    return { ok: true, status: buildStatusSnapshot() };
  }

  return {
    getStatus,
    startQrLogin,
    pollQrStatus,
    pollOnce,
    startPolling,
    stopPolling,
    sendTextReply,
    unbindOwner,
    disconnect,
  };
}

module.exports = {
  inspectOpenClawEnv,
  runOfficialWeixinInstall,
  syncWorkspaceFiles,
  createDesktopWeixinIlinkService,
};
