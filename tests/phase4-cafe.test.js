'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const WORKSPACE_DIR = path.resolve(PROJECT_DIR, '..');
const WEB_DIR = path.join(WORKSPACE_DIR, 'Web');
const PACK_DIR = path.join(WORKSPACE_DIR, 'BA', 'models');

const GL_LEAK_HOOK = `(() => {
  const stats = {
    rafTicks: 0,
    renderedFrames: 0,
    drawCalls: 0,
    liveTextures: 0,
    liveBuffers: 0,
    livePrograms: 0,
  };
  window.__CAFE_GL = stats;
  let drewInThisTick = false;
  const origRaf = window.requestAnimationFrame;
  window.requestAnimationFrame = function(cb) {
    return origRaf.call(this, function(ts) {
      stats.rafTicks++;
      drewInThisTick = false;
      const ret = cb(ts);
      if (drewInThisTick) stats.renderedFrames++;
      return ret;
    });
  };
  const origGetCtx = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, attrs) {
    const ctx = origGetCtx.call(this, type, attrs);
    if (ctx && /webgl/i.test(type) && !ctx.__leakHooked) {
      ctx.__leakHooked = true;
      const cTex = ctx.createTexture.bind(ctx), dTex = ctx.deleteTexture.bind(ctx);
      ctx.createTexture = (...a) => { stats.liveTextures++; return cTex(...a); };
      ctx.deleteTexture = (t) => { if (t) stats.liveTextures--; return dTex(t); };
      const cBuf = ctx.createBuffer.bind(ctx), dBuf = ctx.deleteBuffer.bind(ctx);
      ctx.createBuffer = (...a) => { stats.liveBuffers++; return cBuf(...a); };
      ctx.deleteBuffer = (b) => { if (b) stats.liveBuffers--; return dBuf(b); };
      const cProg = ctx.createProgram.bind(ctx), dProg = ctx.deleteProgram.bind(ctx);
      ctx.createProgram = (...a) => { stats.livePrograms++; return cProg(...a); };
      ctx.deleteProgram = (p) => { if (p) stats.livePrograms--; return dProg(p); };
      for (const fn of ['drawElements', 'drawArrays']) {
        if (typeof ctx[fn] === 'function') {
          const origDraw = ctx[fn].bind(ctx);
          ctx[fn] = (...a) => { drewInThisTick = true; stats.drawCalls++; return origDraw(...a); };
        }
      }
    }
    return ctx;
  };
})();`;

test('Phase 4: 3D Cafe WebGL buffer/texture leak verification across rendered cycles, lazy clipAction, 60fps cap, and fast picking', async (t) => {
  const helper = await import('../tools/bench/cdp-helper.mjs');
  const bin = helper.findBrowserBinary();
  if (!bin || !fs.existsSync(path.join(WEB_DIR, 'server.js'))) {
    t.skip('No local Chrome/Edge binary or sibling Web server available for Phase 4 WebGL verification');
    return;
  }

  const hasPack = fs.existsSync(PACK_DIR);
  const srv = await helper.startLocalWebServer({
    webDir: WEB_DIR,
    cafePackDir: hasPack ? PACK_DIR : '',
  });
  const browser = await helper.launchHeadlessBrowser({ softwareGl: false });

  try {
    const page = await browser.openPage(GL_LEAK_HOOK);
    const pageExceptions = [];
    page.cdp.on('Runtime.exceptionThrown', (p) => {
      pageExceptions.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'unknown');
    });
    page.cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'warning') {
        pageExceptions.push(`[console.${p.type}] ` + (p.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
    try {
      const navDone = new Promise((res) => {
        const timer = setTimeout(res, 15000);
        page.cdp.on('Page.loadEventFired', () => { clearTimeout(timer); res(); });
      });
      await page.cdp.send('Page.navigate', { url: `${srv.origin}/` });
      await navDone;

      const res = await page.cdp.evalJson(`(async () => {
        for (let i = 0; i < 60; i++) {
          if (window.mmtCafeHost) break;
          await new Promise(r => setTimeout(r, 80));
        }
        const hasExt = ${JSON.stringify(hasPack)};
        if (hasExt) {
          try {
            const sr = await fetch('/ba-pack/__scan.json');
            if (sr.ok) {
              const sd = await sr.json();
              const firstId = (sd.students || []).find(s => (s.animationsCount || 0) > 10)?.modelId
                || (sd.students || [])[0]?.modelId;
              if (firstId) {
                localStorage.setItem('mmt_cafe_state_v1', JSON.stringify({
                  activeRosterIds: [firstId],
                  rosterCap: 6,
                }));
              }
            }
          } catch {}
        }
        window.mmtCafeHost.openCafe('cafe');

        let w = null;
        const deadline = performance.now() + 20000;
        while (performance.now() < deadline) {
          const ifr = document.querySelector('iframe[src*="cafe"]');
          w = ifr && ifr.contentWindow;
          const st = w && w.__mmtCafeDebug && w.__mmtCafeDebug.getState && w.__mmtCafeDebug.getState();
          if (st && st.initialized) break;
          await new Promise(r => setTimeout(r, 60));
        }

        const dbg = w && w.__mmtCafeDebug;
        if (!dbg) {
          return { initFailed: true, hasIframe: !!document.querySelector('iframe[src*="cafe"]'), hasW: !!w };
        }
        const st = dbg.getState();
        const glStats = w.__CAFE_GL;
        const waitRenderedFrame = async () => {
          const target = glStats.renderedFrames + 2;
          const tEnd = performance.now() + 1000;
          while (glStats.renderedFrames < target && performance.now() < tEnd) {
            await new Promise(r => w.requestAnimationFrame(r));
          }
        };
        await waitRenderedFrame();

        // 1. Check lazy clipAction binding count on spawned animated student
        let initialActionCount = null;
        let totalClipCount = null;
        if (st.students.size > 0) {
          const s0 = [...st.students.values()][0];
          initialActionCount = s0.actionsByName.size;
          totalClipCount = s0.clipsByName.size;
        }

        // 2. Measure 1.5s rendered frame count (should obey ~60fps cap: <= 108 rendered frames in 1.5s instead of ~360 uncapped)
        const fStart = glStats.renderedFrames;
        await new Promise(r => setTimeout(r, 1500));
        const frames1500ms = glStats.renderedFrames - fStart;

        // 3. Leak Check A: Furniture clear + place across 10 RENDERED frames
        const savedLayout = st.placedFurniture.map(f => ({ id: f.furnId, gx: f.gx, gz: f.gz, rotSteps: f.rotSteps }));
        if (savedLayout.length) {
          dbg.clearPlacedFurniture();
          for (const it of savedLayout) await dbg.placeFurnitureEntry(it);
          await waitRenderedFrame();
        }
        const bufBeforeFurn = glStats.liveBuffers;
        for (let i = 0; i < 10; i++) {
          dbg.clearPlacedFurniture();
          for (const it of savedLayout) await dbg.placeFurnitureEntry(it);
          await waitRenderedFrame();
        }
        const furnBufferLeak = glStats.liveBuffers - bufBeforeFurn;

        // 4. Leak Check B: Ghost placement preview toggle across 8 RENDERED cycles
        let ghostMemLeak = 0;
        const editBtn = w.document.getElementById('btn-mode-edit');
        if (editBtn) editBtn.click();
        await waitRenderedFrame();
        const firstCard = w.document.querySelector('[data-fid]');
        if (firstCard) {
          const cv = w.document.getElementById('cafe-canvas');
          const rect = cv.getBoundingClientRect();
          const fireHover = () => cv.dispatchEvent(new w.PointerEvent('pointermove', {
            clientX: rect.left + rect.width * 0.5,
            clientY: rect.top + rect.height * 0.55,
            bubbles: true,
          }));
          // Warm 1 cycle
          firstCard.click();
          await new Promise(r => setTimeout(r, 60));
          fireHover();
          await waitRenderedFrame();
          firstCard.click();
          await waitRenderedFrame();

          const memBeforeGhost = dbg.getRendererMemory ? dbg.getRendererMemory() : null;
          const bufBeforeGhost = glStats.liveBuffers;
          for (let g = 0; g < 8; g++) {
            firstCard.click();
            await new Promise(r => setTimeout(r, 40));
            fireHover();
            await waitRenderedFrame();
            firstCard.click();
            await waitRenderedFrame();
          }
          const memAfterGhost = dbg.getRendererMemory ? dbg.getRendererMemory() : null;
          ghostMemLeak = (glStats.liveBuffers - bufBeforeGhost)
            + (memBeforeGhost && memAfterGhost ? (memAfterGhost.geometries - memBeforeGhost.geometries) : 0);
        }
        const browseBtn = w.document.getElementById('btn-mode-browse');
        if (browseBtn) browseBtn.click();
        await waitRenderedFrame();

        // 5. Leak Check C: Student invite + render + dismiss across 5 RENDERED cycles (testing BOTH animated + repaired static student)
        let stuTextureLeak = 0;
        let stuBufferLeak = 0;
        let staticStuTextureLeak = 0;
        let staticStuBufferLeak = 0;
        if (hasExt) {
          const rosterBtn = w.document.getElementById('btn-open-roster');
          if (rosterBtn) rosterBtn.click();
          await waitRenderedFrame();

          const searchEl = w.document.getElementById('roster-search-input');
          const setQuery = (q) => {
            if (!searchEl) return;
            searchEl.value = q;
            searchEl.dispatchEvent(new w.Event('input', { bubbles: true }));
          };
          const clickToggle = (mid) => {
            setQuery(mid);
            const btn = w.document.querySelector('[data-toggle-stu="' + mid + '"]');
            if (btn) btn.click();
            return !!btn;
          };

          // Animated student cycle: pick any available student not currently spawned
          const allAvail = dbg.getAssetMgr().getAllStudents();
          const candStu = allAvail.find(s => !st.students.has(s.modelId) && (s.animationsCount || 0) > 0)
            || allAvail.find(s => !st.students.has(s.modelId));
          const candId = candStu ? candStu.modelId : '';
          if (candId && clickToggle(candId)) {
            while (!st.students.has(candId)) await new Promise(r => setTimeout(r, 40));
            await waitRenderedFrame();
            clickToggle(candId);
            while (st.students.has(candId)) await new Promise(r => setTimeout(r, 20));
            await waitRenderedFrame();

            const texBeforeStu = glStats.liveTextures;
            const bufBeforeStu = glStats.liveBuffers;
            for (let c = 0; c < 5; c++) {
              clickToggle(candId);
              while (!st.students.has(candId)) await new Promise(r => setTimeout(r, 40));
              await waitRenderedFrame();
              clickToggle(candId);
              while (st.students.has(candId)) await new Promise(r => setTimeout(r, 20));
              await waitRenderedFrame();
            }
            stuTextureLeak = glStats.liveTextures - texBeforeStu;
            stuBufferLeak = glStats.liveBuffers - bufBeforeStu;
          }

          // Local-blob imported student cycle using first available external student GLB
          if (candStu && candStu.glb) {
            try {
              const resp = await w.fetch(dbg.getAssetMgr().packStatus.packBaseUrl.replace(/[/]+$/, '') + '/' + candStu.glb.replace(/^[/]+/, ''));
              if (resp.ok) {
                const ab = await resp.arrayBuffer();
                const file = new w.File([ab], 'local_import_leakcheck.glb', { type: 'model/gltf-binary' });
                const entry = dbg.getAssetMgr().registerLocalBlobModel('student', file);
                if (entry && entry.modelId) {
                  const sid = entry.modelId;
                  setQuery(sid);
                  if (clickToggle(sid)) {
                    while (!st.students.has(sid)) await new Promise(r => setTimeout(r, 40));
                    await waitRenderedFrame();
                    clickToggle(sid);
                    while (st.students.has(sid)) await new Promise(r => setTimeout(r, 20));
                    await waitRenderedFrame();

                    const texB = glStats.liveTextures;
                    const bufB = glStats.liveBuffers;
                    for (let c = 0; c < 4; c++) {
                      clickToggle(sid);
                      while (!st.students.has(sid)) await new Promise(r => setTimeout(r, 40));
                      await waitRenderedFrame();
                      clickToggle(sid);
                      while (st.students.has(sid)) await new Promise(r => setTimeout(r, 20));
                      await waitRenderedFrame();
                    }
                    staticStuTextureLeak = glStats.liveTextures - texB;
                    staticStuBufferLeak = glStats.liveBuffers - bufB;
                  }
                }
              }
            } catch {}
          }
          setQuery('');
        }

        // 6. Verify two-stage raycast picking accuracy on student headpat & furniture selection
        let studentPickOk = true;
        let furnPickOk = true;
        const cvEl = w.document.getElementById('cafe-canvas');
        if (st.students.size > 0) {
          const s0 = [...st.students.values()][0];
          const affBefore = s0.affection;
          const p = s0.container.position;
          dbg.focusView(p.x, 0.55, p.z, p.x + 2.2, 1.8, p.z + 2.2);
          await waitRenderedFrame();
          const pt = dbg.projectWorldToClient(p.x, 0.55, p.z);
          cvEl.dispatchEvent(new w.PointerEvent('pointerdown', { clientX: pt.x, clientY: pt.y, button: 0, bubbles: true }));
          cvEl.dispatchEvent(new w.PointerEvent('pointerup', { clientX: pt.x, clientY: pt.y, button: 0, bubbles: true }));
          studentPickOk = s0.affection === affBefore + 1 && st.selectedStudentId === s0.modelId;
        }
        if (st.placedFurniture.length > 0) {
          const f0 = st.placedFurniture.find(f => !f.meta?.walkable) || st.placedFurniture[0];
          const fp = f0.group.position;
          dbg.focusView(fp.x, 0.4, fp.z, fp.x + 2.4, 2.0, fp.z + 2.4);
          await waitRenderedFrame();
          const editB = w.document.getElementById('btn-mode-edit');
          if (editB) editB.click();
          const fpt = dbg.projectWorldToClient(fp.x, 0.35, fp.z);
          cvEl.dispatchEvent(new w.PointerEvent('pointerdown', { clientX: fpt.x, clientY: fpt.y, button: 0, bubbles: true }));
          cvEl.dispatchEvent(new w.PointerEvent('pointerup', { clientX: fpt.x, clientY: fpt.y, button: 0, bubbles: true }));
          furnPickOk = st.selectedFurnUid === f0.uid;
          const browseB = w.document.getElementById('btn-mode-browse');
          if (browseB) browseB.click();
        }

        return {
          hasExt,
          spawnedCount: st.students.size,
          initialActionCount,
          totalClipCount,
          frames1500ms,
          furnBufferLeak,
          ghostMemLeak,
          stuTextureLeak,
          stuBufferLeak,
          staticStuTextureLeak,
          staticStuBufferLeak,
          studentPickOk,
          furnPickOk,
        };
      })()`);

      console.log('[Phase 4 Diagnostics]', JSON.stringify(res));
      if (pageExceptions.length) console.log('[Phase 4 Page Exceptions]', pageExceptions);
      assert.ok(!res.initFailed, `Cafe iframe failed to initialize: ${JSON.stringify({ res, pageExceptions })}`);
      assert.ok(res.frames1500ms <= 108, `Expected ~60fps cap (<=108 rendered frames in 1.5s), got ${res.frames1500ms}`);
      assert.equal(res.furnBufferLeak, 0, `Furniture clear/place leaked ${res.furnBufferLeak} WebGL buffers across 10 rendered cycles`);
      assert.equal(res.ghostMemLeak, 0, `Ghost preview leaked ${res.ghostMemLeak} WebGL buffers/geometries across 8 rendered cycles`);
      assert.equal(res.studentPickOk, true, 'Two-stage raycast student click/headpat failed');
      assert.equal(res.furnPickOk, true, 'Two-stage raycast furniture selection failed');
      if (res.hasExt && res.spawnedCount >= 1) {
        assert.ok(res.initialActionCount <= 4, `Expected lazy clipAction (<=4 bound at spawn out of ${res.totalClipCount}), got ${res.initialActionCount}`);
        assert.equal(res.stuTextureLeak, 0, `Student invite/dismiss leaked ${res.stuTextureLeak} WebGL textures across 5 rendered cycles`);
        assert.equal(res.stuBufferLeak, 0, `Student invite/dismiss leaked ${res.stuBufferLeak} WebGL buffers across 5 rendered cycles`);
        assert.equal(res.staticStuTextureLeak, 0, `Static repaired student invite/dismiss leaked ${res.staticStuTextureLeak} WebGL textures`);
        assert.equal(res.staticStuBufferLeak, 0, `Static repaired student invite/dismiss leaked ${res.staticStuBufferLeak} WebGL buffers`);
      }
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
    await srv.close();
  }
});
