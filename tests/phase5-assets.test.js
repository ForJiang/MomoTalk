'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const WORKSPACE_DIR = path.resolve(PROJECT_DIR, '..');
const WEB_DIR = path.join(WORKSPACE_DIR, 'Web');
const PACK_V1_DIR = path.join(WORKSPACE_DIR, 'BA', 'models');
const PACK_V2_DIR = path.join(WORKSPACE_DIR, 'BA', 'models-v2');

test('Phase 5 (M4/M5/M6): Meshopt v2 model pack parity, Dual-Mixer exclusive interaction, FK grounding, and v1 static GLB backward compatibility', async (t) => {
  if (!fs.existsSync(PACK_V2_DIR) || !fs.existsSync(path.join(WEB_DIR, 'server.js'))) {
    t.skip('External v2 model pack or local Web server not present on this machine');
    return;
  }

  // 1. Metadata & catalog parity between untouched v1 pack and optimized v2 pack (using dynamic manifest entries)
  const p2 = JSON.parse(fs.readFileSync(path.join(PACK_V2_DIR, 'pack.json'), 'utf8'));
  assert.equal(p2.version, 2);
  assert.equal(p2.compression, 'EXT_meshopt_compression');
  const man2 = JSON.parse(fs.readFileSync(path.join(PACK_V2_DIR, 'all-animation', 'manifest.json'), 'utf8'));
  const firstStuEntry = (man2.students || []).find((s) => s && s.status === 'ok' && s.glb_file);
  assert.ok(firstStuEntry, 'v2 manifest contains valid student entries');

  if (fs.existsSync(PACK_V1_DIR)) {
    const p1 = JSON.parse(fs.readFileSync(path.join(PACK_V1_DIR, 'pack.json'), 'utf8'));
    assert.equal(p2.counts.students, p1.counts.students, '100% student count parity');
    assert.equal(p2.counts.furniture, p1.counts.furniture, '100% textured furniture count parity');
    assert.equal(p2.counts.exclusivePairs, p1.counts.exclusivePairs, '100% Phase 2 exclusive pair parity');

    const v1SampleBytes = fs.statSync(path.join(PACK_V1_DIR, 'all-animation', firstStuEntry.glb_file)).size;
    const v2SampleBytes = fs.statSync(path.join(PACK_V2_DIR, 'all-animation', firstStuEntry.glb_file)).size;
    assert.ok(v1SampleBytes > v2SampleBytes * 1.8, `Expected >1.8x student compression, got ${v1SampleBytes} -> ${v2SampleBytes}`);
  }

  const helper = await import('../tools/bench/cdp-helper.mjs');
  const bin = helper.findBrowserBinary();
  if (!bin) {
    t.skip('No local Chrome/Edge binary available for Phase 5 WebGL verification');
    return;
  }

  // Dynamically pick one uncompressed static student GLB from v1 students/ if present to verify M6 backward compatibility
  let staticV1B64 = '';
  const staticStudentsRoot = path.join(PACK_V1_DIR, 'students');
  if (fs.existsSync(staticStudentsRoot)) {
    for (const ent of fs.readdirSync(staticStudentsRoot, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const candGlb = path.join(staticStudentsRoot, ent.name, `${ent.name}.glb`);
      if (fs.existsSync(candGlb)) {
        staticV1B64 = fs.readFileSync(candGlb).toString('base64');
        break;
      }
    }
  }

  // Pick a furniture item with an exclusive interaction pair dynamically from v2 furniture-catalog.json
  const cat2 = JSON.parse(fs.readFileSync(path.join(PACK_V2_DIR, 'furniture-catalog.json'), 'utf8'));
  const exFurn = (cat2.items || []).find((f) => Array.isArray(f.exclusiveInteractions) && f.exclusiveInteractions.length > 0);
  const exPair = exFurn ? exFurn.exclusiveInteractions[0] : null;
  const targetStuId = exPair ? exPair.studentId : firstStuEntry.id;

  const srv = await helper.startLocalWebServer({
    webDir: WEB_DIR,
    cafePackDir: PACK_V2_DIR,
  });
  const browser = await helper.launchHeadlessBrowser({ softwareGl: false });

  try {
    const page = await browser.openPage();
    const runtimeErrors = [];
    page.cdp.on('Runtime.exceptionThrown', (p) => {
      runtimeErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'unknown');
    });

    try {
      const navDone = new Promise((res) => {
        const timer = setTimeout(res, 15000);
        page.cdp.on('Page.loadEventFired', () => { clearTimeout(timer); res(); });
      });
      await page.cdp.send('Page.navigate', { url: `${srv.origin}/` });
      await navDone;

      const res = await page.cdp.evalJson(`(async () => {
        const stuId = ${JSON.stringify(targetStuId)};
        const furnId = ${JSON.stringify(exFurn ? exFurn.id : '')};
        for (let i = 0; i < 60; i++) {
          if (window.mmtCafeHost) break;
          await new Promise(r => setTimeout(r, 80));
        }
        localStorage.setItem('mmt_cafe_state_v1', JSON.stringify({
          activeRosterIds: [stuId],
          rosterCap: 6,
        }));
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
        if (!dbg) return { initFailed: true };
        const st = dbg.getState();
        const waitMs = (ms) => new Promise(r => setTimeout(r, ms));
        await waitMs(200);

        const headPos = dbg.getBoneWorldPos(stuId, 'Bip001_Head')
          || dbg.getBoneWorldPos(stuId, 'Bip001 Head');
        const snapBefore = dbg.getSnapshot();
        const stuSnap = snapBefore.students.find(s => s.modelId === stuId);

        let exclusiveOk = !furnId;
        let cleanExitOk = !furnId;
        if (furnId) {
          const placedFurn = await dbg.placeFurnitureEntry({ id: furnId, gx: 6, gz: 4, rotSteps: 0 });
          if (placedFurn) {
            const pair = (placedFurn.meta.exclusiveInteractions || []).find(p => p.studentId === stuId);
            if (pair) {
              await dbg.triggerExclusiveInteraction(placedFurn, pair, { instant: true });
              await waitMs(450);
              const snapMid = dbg.getSnapshot();
              const sMid = snapMid.students.find(s => s.modelId === stuId);
              const fMid = snapMid.placedFurniture.find(f => f.uid === placedFurn.uid);
              exclusiveOk = Boolean(
                sMid
                && sMid.stateName === 'exclusive_interact'
                && sMid.exclusiveTime > 0.1
                && fMid
                && (fMid.activeFurnClip ? fMid.activeFurnTime > 0.1 : true)
              );
              st.students.get(stuId).exitExclusiveInteraction();
              await waitMs(120);
              const sAfter = dbg.getSnapshot().students.find(s => s.modelId === stuId);
              cleanExitOk = Boolean(sAfter && sAfter.stateName === 'idle' && !sAfter.disableGrounding);
            }
          }
        }

        let v1Compat = null;
        const b64 = ${JSON.stringify(staticV1B64)};
        if (b64) {
          const binStr = atob(b64);
          const bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
          const file = new w.File([bytes], 'v1_static_sample.glb', { type: 'model/gltf-binary' });
          const entry = dbg.getAssetMgr().registerLocalBlobModel('student', file);
          const rosterBtn = w.document.getElementById('btn-open-roster');
          if (rosterBtn && st.rightDrawer !== 'roster') rosterBtn.click();
          await waitMs(60);
          const searchEl = w.document.getElementById('roster-search-input');
          if (searchEl) {
            searchEl.value = entry.modelId;
            searchEl.dispatchEvent(new w.Event('input', { bubbles: true }));
          }
          const invBtn = w.document.querySelector('[data-toggle-stu="' + entry.modelId + '"]');
          if (invBtn) invBtn.click();
          for (let k = 0; k < 50 && !st.students.has(entry.modelId); k++) await waitMs(40);
          const sSnap = dbg.getSnapshot().students.find(s => s.modelId === entry.modelId);
          v1Compat = sSnap ? {
            repairedMouth: sSnap.repairedMouth,
            usingFallbackClips: sSnap.usingFallbackClips,
            hasMouthMap: sSnap.hasMouthMap,
            clipCount: sSnap.clipCount,
          } : null;
        }

        return {
          initFailed: false,
          headPos,
          stuSnap,
          exclusiveOk,
          cleanExitOk,
          v1Compat,
        };
      })()`);

      assert.equal(res.initFailed, false, 'Cafe failed to initialize with v2 model pack');
      assert.equal(runtimeErrors.length, 0, `Unexpected runtime errors: ${JSON.stringify(runtimeErrors)}`);
      assert.ok(res.stuSnap && res.stuSnap.hasMouthMap, 'v2 student must preserve mouth atlas');
      assert.ok(res.stuSnap.clipCount >= 3, 'v2 student must preserve Cafe idle/walk/reaction clips');
      assert.ok(Array.isArray(res.headPos) && res.headPos[1] > 0.45 && res.headPos[1] < 1.25, `Unexpected FK head height: ${JSON.stringify(res.headPos)}`);
      assert.equal(res.exclusiveOk, true, 'v2 Phase 2 Dual-AnimationMixer exclusive interaction failed');
      assert.equal(res.cleanExitOk, true, 'v2 exclusive interaction clean exit failed');
      if (staticV1B64) {
        assert.deepEqual(res.v1Compat, {
          repairedMouth: true,
          usingFallbackClips: true,
          hasMouthMap: true,
          clipCount: 3,
        }, 'Uncompressed v1 static student GLB backward compatibility failed');
      }
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
    await srv.close();
  }
});
