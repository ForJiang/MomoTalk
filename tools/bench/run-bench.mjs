import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { launchHeadlessBrowser, startLocalWebServer, sleep } from './cdp-helper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..', '..');
const WORKSPACE_DIR = path.resolve(PROJECT_DIR, '..');
const WEB_DIR = path.join(WORKSPACE_DIR, 'Web');
const PACK_V2_DIR = path.join(WORKSPACE_DIR, 'BA', 'models-v2');
const DEFAULT_PACK_DIR = fs.existsSync(PACK_V2_DIR) ? PACK_V2_DIR : path.join(WORKSPACE_DIR, 'BA', 'models');

const ARGV = process.argv.slice(2);
const SAVE_BASELINE = ARGV.includes('--save-baseline');
const GATE = ARGV.includes('--gate');
const SOFTWARE_GL = ARGV.includes('--software-gl');
const packArgIdx = ARGV.indexOf('--cafe-pack');
const PACK_DIR = packArgIdx >= 0 && ARGV[packArgIdx + 1]
  ? path.resolve(ARGV[packArgIdx + 1])
  : (fs.existsSync(DEFAULT_PACK_DIR) ? DEFAULT_PACK_DIR : '');

const INSTRUMENT_INIT = `(() => {
  const prof = {
    intervalTicks: 0,
    texImage2D: 0,
    drawCalls: 0,
    frames: 0,
    liveTextures: 0,
    liveBuffers: 0,
  };
  window.__MMT_BENCH = prof;

  const origSI = window.setInterval;
  window.setInterval = function(fn, ms, ...rest) {
    return origSI.call(this, function(...a) {
      prof.intervalTicks++;
      return typeof fn === 'function' ? fn.apply(this, a) : undefined;
    }, ms, ...rest);
  };

  const origRaf = window.requestAnimationFrame;
  window.requestAnimationFrame = function(cb) {
    return origRaf.call(this, function(ts) {
      prof.frames++;
      return cb(ts);
    });
  };

  const origGetCtx = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, attrs) {
    const ctx = origGetCtx.call(this, type, attrs);
    if (ctx && /webgl/i.test(type) && !ctx.__mmtBenchHooked) {
      ctx.__mmtBenchHooked = true;
      const wrap = (name, before) => {
        if (typeof ctx[name] !== 'function') return;
        const orig = ctx[name].bind(ctx);
        ctx[name] = function(...a) { before(a); return orig(...a); };
      };
      wrap('texImage2D', () => { prof.texImage2D++; });
      wrap('texSubImage2D', () => { prof.texImage2D++; });
      wrap('generateMipmap', () => { prof.generateMipmap = (prof.generateMipmap || 0) + 1; });
      wrap('drawElements', () => { prof.drawCalls++; });
      wrap('drawArrays', () => { prof.drawCalls++; });
      const origCreateTex = ctx.createTexture.bind(ctx);
      ctx.createTexture = function(...a) { prof.liveTextures++; return origCreateTex(...a); };
      const origDeleteTex = ctx.deleteTexture.bind(ctx);
      ctx.deleteTexture = function(t) { if (t) prof.liveTextures--; return origDeleteTex(t); };
      const origCreateBuf = ctx.createBuffer.bind(ctx);
      ctx.createBuffer = function(...a) { prof.liveBuffers++; return origCreateBuf(...a); };
      const origDeleteBuf = ctx.deleteBuffer.bind(ctx);
      ctx.deleteBuffer = function(b) { if (b) prof.liveBuffers--; return origDeleteBuf(b); };
    }
    return ctx;
  };
})();`;

async function measurePackHttp(origin) {
  const out = {};
  for (const [key, url] of [
    ['metaColdMs', '/mmt-cafe-meta'],
    ['metaWarmMs', '/mmt-cafe-meta'],
    ['scanColdMs', '/ba-pack/__scan.json'],
    ['scanWarmMs', '/ba-pack/__scan.json'],
  ]) {
    const t0 = performance.now();
    const r = await fetch(origin + url);
    await r.arrayBuffer();
    out[key] = r.status === 200 ? +(performance.now() - t0).toFixed(2) : null;
  }
  return out;
}

async function measureShellAndChat(browser, origin) {
  const page = await browser.openPage(INSTRUMENT_INIT);
  try {
    await page.cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    let transferBytes = 0;
    page.cdp.on('Network.loadingFinished', (p) => { transferBytes += p.encodedDataLength || 0; });

    const navDone = new Promise((res) => {
      const t = setTimeout(res, 15000);
      page.cdp.on('Page.loadEventFired', () => { clearTimeout(t); res(); });
    });
    await page.cdp.send('Page.navigate', { url: `${origin}/` });
    await navDone;
    await sleep(1500);

    const tIdle0 = await page.cdp.evalJson(`window.__MMT_BENCH.intervalTicks`);
    await sleep(2000);
    const tIdle1 = await page.cdp.evalJson(`window.__MMT_BENCH.intervalTicks`);

    const metrics = Object.fromEntries((await page.cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const shell = await page.cdp.evalJson(`(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return {
        dclMs: nav ? +nav.domContentLoadedEventEnd.toFixed(1) : null,
        loadMs: nav ? +nav.loadEventEnd.toFixed(1) : null,
        fcpMs: fcp ? +fcp.startTime.toFixed(1) : null,
        domNodes: document.querySelectorAll('*').length,
      };
    })()`);
    shell.transferKB = +(transferBytes / 1024).toFixed(1);
    shell.jsHeapUsedMB = +((metrics.JSHeapUsedSize || 0) / 1048576).toFixed(2);
    shell.idleTicks2s = tIdle1 - tIdle0;

    // Chat scale curve: N = 100, 300, 1000, 3000 boxes across 10 chats (keeps under 5MB localStorage quota even at N=1000)
    const chatCurve = await page.cdp.evalJson(`(async () => {
      const waitLibrary = async () => {
        for (let i = 0; i < 40; i++) {
          if (typeof library !== 'undefined' && Array.isArray(library) && library.length > 10) return;
          await new Promise(r => setTimeout(r, 50));
        }
      };
      await waitLibrary();
      const chatIds = [];
      for (let k = 0; k < 10; k++) {
        const cid = addStudentToMyList(library[5 + k].id);
        if (cid) chatIds.push(cid);
      }
      const activeId = chatIds[0];
      const mkBoxes = (n, pfx) => Array.from({ length: n }, (_, i) => ({
        id: pfx + '_' + i,
        role: i % 2 ? 'student' : 'sensei',
        items: [{ id: pfx + '_i_' + i, type: 'text', text: '性能基准测试消息文本样本 ' + i }],
      }));
      const settle = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
      const curve = {};
      for (const N of [100, 300, 1000, 3000]) {
        currentStudentId = activeId;
        chats[activeId] = mkBoxes(N, 'act' + N);
        const bgCount = N <= 1000 ? Math.min(N, 300) : 200;
        for (let k = 1; k < chatIds.length; k++) {
          chats[chatIds[k]] = mkBoxes(bgCount, 'bg' + k);
        }
        // Full initial render of this chat
        renderChat();
        document.getElementById('chat-content').offsetHeight;
        await settle();

        // Measure appending ONE new message box (real user send path: push box + renderChat + layout + observer settle)
        const newBox = {
          id: 'append_' + N,
          role: 'sensei',
          items: [{ id: 'append_i_' + N, type: 'text', text: '新增的一条即时发送消息 ' + N }],
        };
        chats[activeId].push(newBox);
        const t0 = performance.now();
        if (typeof renderChatIncremental === 'function') {
          renderChatIncremental({ type: 'append-box', box: newBox });
        } else {
          renderChat();
        }
        document.getElementById('chat-content').offsetHeight;
        const syncMs = performance.now() - t0;
        const tObs = performance.now();
        await settle();
        const settleMs = performance.now() - tObs;

        // Measure saveChats immediate / debounced call cost
        const tSave = performance.now();
        saveChats();
        const saveCallMs = performance.now() - tSave;

        // Measure __mmtChatState
        let stateMs = null;
        if (typeof window.__mmtChatState === 'function') {
          const ts = performance.now();
          for (let q = 0; q < 10; q++) window.__mmtChatState();
          stateMs = +((performance.now() - ts) / 10).toFixed(3);
        }

        curve['N=' + N] = {
          appendSyncMs: +syncMs.toFixed(2),
          observersSettleMs: +settleMs.toFixed(2),
          appendTotalMs: +(syncMs + settleMs).toFixed(2),
          saveCallMs: +saveCallMs.toFixed(2),
          chatStateMs: stateMs,
          domNodes: document.querySelectorAll('#chat-content *').length,
        };
      }
      return curve;
    })()`);

    return { shell, chatCurve };
  } finally {
    await page.close();
  }
}

async function measureCafe3D(browser, origin, hasExternalPack) {
  const page = await browser.openPage(INSTRUMENT_INIT);
  try {
    await page.cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    let glbBytes = 0;
    let glbCount = 0;
    page.cdp.on('Network.loadingFinished', (p) => {
      // tracked via responseReceived url map
    });
    const reqUrls = new Map();
    page.cdp.on('Network.requestWillBeSent', (p) => reqUrls.set(p.requestId, p.request.url));
    page.cdp.on('Network.loadingFinished', (p) => {
      const u = reqUrls.get(p.requestId) || '';
      if (/\.glb(\?|$)/i.test(u)) {
        glbCount++;
        glbBytes += p.encodedDataLength || 0;
      }
    });

    const navDone = new Promise((res) => {
      const t = setTimeout(res, 15000);
      page.cdp.on('Page.loadEventFired', () => { clearTimeout(t); res(); });
    });
    await page.cdp.send('Page.navigate', { url: `${origin}/` });
    await navDone;
    await sleep(1200);

    const gpuRenderer = await page.cdp.evalJson(`(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return 'NO_WEBGL';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
      return renderer;
    })()`);

    // Pre-seed up to 6 dynamically discovered students when external pack is mounted
    if (hasExternalPack) {
      await page.cdp.evalJson(`(async () => {
        try {
          const sr = await fetch('/ba-pack/__scan.json');
          if (sr.ok) {
            const sd = await sr.json();
            const ids = (sd.students || []).slice(0, 6).map(s => s.modelId).filter(Boolean);
            if (ids.length) {
              localStorage.setItem('mmt_cafe_state_v1', JSON.stringify({ activeRosterIds: ids, rosterCap: 6 }));
            }
          }
        } catch {}
      })()`);
    }

    await page.cdp.evalJson(`document.querySelector('#mmtc-enabled:not(:checked)')?.click()`);
    const tOpen0 = performance.now();
    await page.cdp.evalJson(`window.mmtCafeHost.openCafe('cafe')`);

    // Wait until state.initialized === true inside cafe iframe
    const initInfo = await page.cdp.evalJson(`(async () => {
      const deadline = performance.now() + 25000;
      while (performance.now() < deadline) {
        const ifr = document.querySelector('iframe[src*="cafe"]');
        const w = ifr && ifr.contentWindow;
        const st = w && w.__mmtCafeDebug && w.__mmtCafeDebug.getState && w.__mmtCafeDebug.getState();
        if (st && st.initialized) {
          return { ok: true, students: st.students.size, furniture: st.placedFurniture.length };
        }
        await new Promise(r => setTimeout(r, 60));
      }
      return { ok: false, students: 0, furniture: 0 };
    })()`);
    const ttrMs = +(performance.now() - tOpen0).toFixed(1);

    // Steady-state 3s frame & script/task cost
    const m0 = Object.fromEntries((await page.cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const f0 = await page.cdp.evalJson(`document.querySelector('iframe[src*="cafe"]').contentWindow.__MMT_BENCH.frames`);
    const dc0 = await page.cdp.evalJson(`document.querySelector('iframe[src*="cafe"]').contentWindow.__MMT_BENCH.drawCalls`);
    await sleep(3000);
    const f1 = await page.cdp.evalJson(`document.querySelector('iframe[src*="cafe"]').contentWindow.__MMT_BENCH.frames`);
    const dc1 = await page.cdp.evalJson(`document.querySelector('iframe[src*="cafe"]').contentWindow.__MMT_BENCH.drawCalls`);
    const m1 = Object.fromEntries((await page.cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const frames3s = Math.max(1, f1 - f0);
    const scriptMsPerFrame = +(((m1.ScriptDuration - m0.ScriptDuration) * 1000) / frames3s).toFixed(3);
    const taskMsPerFrame = +(((m1.TaskDuration - m0.TaskDuration) * 1000) / frames3s).toFixed(3);
    const drawCallsPerFrame = +((dc1 - dc0) / frames3s).toFixed(1);

    // Lip-sync texImage2D upload count over 1.5s + picking raycast cost + furniture clear/place memory delta
    const internals = await page.cdp.evalJson(`(async () => {
      const w = document.querySelector('iframe[src*="cafe"]').contentWindow;
      const dbg = w.__mmtCafeDebug;
      const st = dbg.getState();
      const bench = w.__MMT_BENCH;
      const stuList = [...st.students.values()];

      // 1. Lip-sync texImage2D delta over 1.5s
      let lipSyncTexUploads = null;
      if (stuList.length) {
        const s0 = stuList[0];
        const texBefore = bench.texImage2D;
        s0.setExternalTalking(true, '基准测试语音口型同步');
        await new Promise(r => setTimeout(r, 1500));
        s0.setExternalTalking(false, '');
        lipSyncTexUploads = bench.texImage2D - texBefore;
      }

      // 2. Real pointerup click-picking benchmark (synthetic click on first student's projected position)
      let pickMs = null;
      if (stuList.length) {
        const p = stuList[0].container.position;
        const pt = dbg.projectWorldToClient(p.x, 0.55, p.z);
        const cv = w.document.querySelector('canvas');
        const N = 15;
        const t0 = performance.now();
        for (let i = 0; i < N; i++) {
          cv.dispatchEvent(new w.PointerEvent('pointerdown', { clientX: pt.x, clientY: pt.y, button: 0, bubbles: true }));
          cv.dispatchEvent(new w.PointerEvent('pointerup', { clientX: pt.x, clientY: pt.y, button: 0, bubbles: true }));
        }
        pickMs = +((performance.now() - t0) / N).toFixed(3);
      }

      // 3. Furniture clear + re-place 8 cycles live GPU buffer delta
      const savedLayout = st.placedFurniture.map(f => ({ id: f.furnId, gx: f.gx, gz: f.gz, rotSteps: f.rotSteps }));
      // Warm 1 cycle first so template caches settle
      if (savedLayout.length) {
        dbg.clearPlacedFurniture();
        for (const item of savedLayout) await dbg.placeFurnitureEntry(item);
      }
      const bufBefore = bench.liveBuffers;
      const texMemBefore = bench.liveTextures;
      for (let c = 0; c < 8; c++) {
        dbg.clearPlacedFurniture();
        for (const item of savedLayout) await dbg.placeFurnitureEntry(item);
      }
      const furn8xBufferDelta = bench.liveBuffers - bufBefore;
      const furn8xTextureDelta = bench.liveTextures - texMemBefore;

      return { lipSyncTexUploads, pickMs, furn8xBufferDelta, furn8xTextureDelta };
    })()`);

    // Close Cafe and verify 0 hidden frames
    await page.cdp.evalJson(`window.mmtCafeHost.closeCafe()`);
    await sleep(400);
    const hiddenCheck = await page.cdp.evalJson(`(async () => {
      const ifr = document.querySelector('iframe[src*="cafe"]');
      if (!ifr || !ifr.contentWindow) return { iframeDestroyed: true, hiddenFrames1s: 0 };
      const fA = ifr.contentWindow.__MMT_BENCH.frames;
      await new Promise(r => setTimeout(r, 1000));
      const fB = ifr.contentWindow.__MMT_BENCH.frames;
      return { iframeDestroyed: false, hiddenFrames1s: fB - fA };
    })()`);

    return {
      gpuRenderer,
      packMounted: hasExternalPack,
      initOk: initInfo.ok,
      spawnedStudents: initInfo.students,
      placedFurniture: initInfo.furniture,
      ttrMs,
      glbCount,
      glbTransferMB: +(glbBytes / 1048576).toFixed(2),
      frames3s,
      scriptMsPerFrame,
      taskMsPerFrame,
      drawCallsPerFrame,
      ...internals,
      ...hiddenCheck,
    };
  } finally {
    await page.close();
  }
}

function formatComparison(baseline, current) {
  if (!baseline) return '';
  const rows = [
    ['Shell Load (ms)', baseline.shell?.loadMs, current.shell?.loadMs],
    ['Shell Idle Ticks / 2s', baseline.shell?.idleTicks2s, current.shell?.idleTicks2s],
    ['Chat N=300 Append Total (ms)', baseline.chatCurve?.['N=300']?.appendTotalMs, current.chatCurve?.['N=300']?.appendTotalMs],
    ['Chat N=1000 Append Total (ms)', baseline.chatCurve?.['N=1000']?.appendTotalMs, current.chatCurve?.['N=1000']?.appendTotalMs],
    ['Chat N=3000 Append Total (ms)', baseline.chatCurve?.['N=3000']?.appendTotalMs, current.chatCurve?.['N=3000']?.appendTotalMs],
    ['Chat N=1000 saveChats Call (ms)', baseline.chatCurve?.['N=1000']?.saveCallMs, current.chatCurve?.['N=1000']?.saveCallMs],
    ['Pack Meta Warm (ms)', baseline.packHttp?.metaWarmMs, current.packHttp?.metaWarmMs],
    ['Pack Scan Warm (ms)', baseline.packHttp?.scanWarmMs, current.packHttp?.scanWarmMs],
    ['Cafe 6-Student TTR (ms)', baseline.cafe3d?.ttrMs, current.cafe3d?.ttrMs],
    ['Cafe GLB Transfer (MB)', baseline.cafe3d?.glbTransferMB, current.cafe3d?.glbTransferMB],
    ['Cafe Script / Frame (ms)', baseline.cafe3d?.scriptMsPerFrame, current.cafe3d?.scriptMsPerFrame],
    ['Cafe Pick Click (ms)', baseline.cafe3d?.pickMs, current.cafe3d?.pickMs],
    ['Cafe LipSync texImage2D / 1.5s', baseline.cafe3d?.lipSyncTexUploads, current.cafe3d?.lipSyncTexUploads],
    ['Cafe Furn 8x Buffer Leak Delta', baseline.cafe3d?.furn8xBufferDelta, current.cafe3d?.furn8xBufferDelta],
  ];
  const lines = [
    '| Metric | Baseline | Current | Change |',
    '|---|---:|---:|---:|',
  ];
  for (const [name, b, c] of rows) {
    if (b == null || c == null) continue;
    const ratio = b > 0 && c > 0 ? `${(b / c).toFixed(2)}x` : (c - b === 0 ? '0' : `${c - b}`);
    lines.push(`| ${name} | ${b} | ${c} | ${ratio} |`);
  }
  return lines.join('\n');
}

async function main() {
  const browser = await launchHeadlessBrowser({ softwareGl: SOFTWARE_GL });
  if (!browser) {
    console.log(JSON.stringify({ skipped: true, reason: 'No Chrome/Edge binary found' }));
    return;
  }
  const hasPack = Boolean(PACK_DIR && fs.existsSync(PACK_DIR));
  const srv = await startLocalWebServer({ webDir: WEB_DIR, cafePackDir: hasPack ? PACK_DIR : '' });

  try {
    const packHttp = hasPack ? await measurePackHttp(srv.origin) : null;
    const { shell, chatCurve } = await measureShellAndChat(browser, srv.origin);
    const cafe3d = await measureCafe3D(browser, srv.origin, hasPack);

    const report = {
      timestamp: new Date().toISOString(),
      softwareGl: SOFTWARE_GL,
      packDir: hasPack ? PACK_DIR : null,
      packHttp,
      shell,
      chatCurve,
      cafe3d,
    };

    const baselinePath = path.join(__dirname, 'baseline.json');
    const latestPath = path.join(__dirname, 'latest.json');
    fs.writeFileSync(latestPath, JSON.stringify(report, null, 2), 'utf8');
    if (SAVE_BASELINE || !fs.existsSync(baselinePath)) {
      fs.writeFileSync(baselinePath, JSON.stringify(report, null, 2), 'utf8');
    }

    const baseline = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : null;
    console.log(JSON.stringify(report, null, 2));
    if (baseline && !SAVE_BASELINE) {
      console.log('\n=== Benchmark Comparison vs Baseline ===\n' + formatComparison(baseline, report));
    }

    if (GATE && baseline && !SAVE_BASELINE) {
      const checks = [
        ['Chat N=1000 Append', baseline.chatCurve?.['N=1000']?.appendTotalMs, report.chatCurve?.['N=1000']?.appendTotalMs, 5],
        ['Cafe TTR', baseline.cafe3d?.ttrMs, report.cafe3d?.ttrMs, 250],
      ];
      for (const [label, b, c, minAbs] of checks) {
        if (b != null && c != null && b > minAbs && c > b * 1.15) {
          console.error(`[GATE FAILED] ${label} regressed >15%: baseline=${b}, current=${c}`);
          process.exitCode = 1;
        }
      }
    }
  } finally {
    await browser.close();
    await srv.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
