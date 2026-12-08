'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const WORKSPACE_DIR = path.resolve(PROJECT_DIR, '..');
const WEB_DIR = path.join(WORKSPACE_DIR, 'Web');
const PACK_DIR = path.join(WORKSPACE_DIR, 'BA', 'models');

test('Behavior E2E: MomoTalk chat lifecycle, decorations, persistence, and 3D Cafe workflows', async (t) => {
  const helper = await import('../tools/bench/cdp-helper.mjs');
  const bin = helper.findBrowserBinary();
  if (!bin || !fs.existsSync(path.join(WEB_DIR, 'server.js'))) {
    t.skip('No local Chrome/Edge binary or sibling Web server available for headless CDP E2E');
    return;
  }

  const hasPack = fs.existsSync(PACK_DIR);
  const srv = await helper.startLocalWebServer({
    webDir: WEB_DIR,
    cafePackDir: hasPack ? PACK_DIR : '',
  });
  const browser = await helper.launchHeadlessBrowser({ softwareGl: false });

  try {
    const page = await browser.openPage();
    try {
      const navDone = new Promise((res) => {
        const timer = setTimeout(res, 15000);
        page.cdp.on('Page.loadEventFired', () => { clearTimeout(timer); res(); });
      });
      await page.cdp.send('Page.navigate', { url: `${srv.origin}/` });
      await navDone;

      // 1. Wait for student library + extensions to finish booting
      const boot = await page.cdp.evalJson(`(async () => {
        for (let i = 0; i < 60; i++) {
          if (typeof library !== 'undefined' && Array.isArray(library) && library.length > 50 && window.mmtCafeHost && window.mmtVoice) {
            return { ok: true, libLen: library.length };
          }
          await new Promise(r => setTimeout(r, 100));
        }
        return { ok: false, libLen: 0 };
      })()`);
      assert.equal(boot.ok, true, 'student library and extensions loaded');

      // 2. Add student, open chat, send Sensei & Student messages (disable demo/AI auto-reply for deterministic test)
      const chatResult = await page.cdp.evalJson(`(async () => {
        if (window.mmtFeatures && typeof window.mmtFeatures.setDemoMode === 'function') {
          window.mmtFeatures.setDemoMode(false);
        } else {
          localStorage.setItem('mmt_demo_mode_v1', '0');
        }
        if (window.mmtAi && window.mmtAi.settings) {
          window.mmtAi.settings.enabled = false;
        }
        localStorage.setItem('mmt_sensei_avatar_show_v1', '1');
        localStorage.setItem('mmt_sensei_avatar_v1', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');

        const stu = library.find(s => s && s.id && Number(s.id) !== 99);
        const chatId = addStudentToMyList(stu.id);
        openChat(chatId);

        // Send a sensei message and a student message through real send path
        currentRole = 'sensei';
        commitSendText('老师发送的端到端测试消息 Alpha');
        currentRole = 'student';
        commitSendText('学生回复的端到端测试消息 Beta');

        // Allow rAF / observers / event listeners to decorate
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 80)));

        const content = document.getElementById('chat-content');
        const boxes = content.querySelectorAll('.msg-box');
        const sayBtns = content.querySelectorAll('.mmt-say');
        const senseiAvatars = content.querySelectorAll('.mmt-sensei-avatar');
        return {
          chatId,
          boxCount: boxes.length,
          text: content.textContent,
          sayBtnCount: sayBtns.length,
          senseiAvatarCount: senseiAvatars.length,
        };
      })()`);

      assert.ok(chatResult.boxCount >= 2, 'rendered both sensei and student message boxes');
      assert.match(chatResult.text, /老师发送的端到端测试消息 Alpha/);
      assert.match(chatResult.text, /学生回复的端到端测试消息 Beta/);
      assert.ok(chatResult.sayBtnCount >= 1, 'voice .mmt-say button decorated onto student message');
      assert.ok(chatResult.senseiAvatarCount >= 1, 'sensei avatar decorated onto sensei message');

      // 3. Reload page and verify chat persistence
      const reloadDone = new Promise((res) => {
        const timer = setTimeout(res, 15000);
        page.cdp.on('Page.loadEventFired', () => { clearTimeout(timer); res(); });
      });
      await page.cdp.send('Page.reload', {});
      await reloadDone;

      const persisted = await page.cdp.evalJson(`(async () => {
        for (let i = 0; i < 50; i++) {
          if (typeof library !== 'undefined' && library.length > 50) break;
          await new Promise(r => setTimeout(r, 100));
        }
        openChat(${JSON.stringify(chatResult.chatId)});
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 50)));
        return document.getElementById('chat-content').textContent;
      })()`);
      assert.match(persisted, /老师发送的端到端测试消息 Alpha/, 'sensei message persisted across reload');
      assert.match(persisted, /学生回复的端到端测试消息 Beta/, 'student message persisted across reload');

      // 4. Open 3D Cafe, verify initialization, furniture drag in Edit mode, student invite/recall, and clean close
      await page.cdp.evalJson(`window.mmtCafeHost.openCafe('cafe')`);
      const cafeFlow = await page.cdp.evalJson(`(async () => {
        const deadline = performance.now() + 20000;
        let w = null;
        while (performance.now() < deadline) {
          const ifr = document.querySelector('iframe[src*="cafe"]');
          w = ifr && ifr.contentWindow;
          const st = w && w.__mmtCafeDebug && w.__mmtCafeDebug.getState && w.__mmtCafeDebug.getState();
          if (st && st.initialized) break;
          await new Promise(r => setTimeout(r, 80));
        }
        if (!w || !w.__mmtCafeDebug) return { ok: false, reason: 'cafe debug unavailable' };
        const dbg = w.__mmtCafeDebug;
        const snap0 = dbg.getSnapshot();

        // Switch to edit mode & drag first furniture by 1 grid cell if any exists
        const editBtn = w.document.getElementById('btn-mode-edit');
        if (editBtn) editBtn.click();
        await new Promise(r => setTimeout(r, 60));

        let dragMoved = false;
        const st = dbg.getState();
        if (st.placedFurniture.length > 0) {
          const f0 = st.placedFurniture[0];
          const origGx = f0.gx, origGz = f0.gz;
          const p0 = dbg.projectWorldToClient(f0.group.position.x, 0.2, f0.group.position.z);
          const p1 = dbg.projectWorldToClient(f0.group.position.x + 0.65, 0.2, f0.group.position.z);
          const cv = w.document.querySelector('canvas');
          cv.dispatchEvent(new w.PointerEvent('pointerdown', { clientX: p0.x, clientY: p0.y, button: 0, pointerId: 1, bubbles: true }));
          cv.dispatchEvent(new w.PointerEvent('pointermove', { clientX: p1.x, clientY: p1.y, button: 0, pointerId: 1, bubbles: true }));
          cv.dispatchEvent(new w.PointerEvent('pointerup', { clientX: p1.x, clientY: p1.y, button: 0, pointerId: 1, bubbles: true }));
          dragMoved = (f0.gx !== origGx || f0.gz !== origGz) || Boolean(st.selectedFurnUid);
        }

        // Switch back to browse mode
        const browseBtn = w.document.getElementById('btn-mode-browse');
        if (browseBtn) browseBtn.click();

        // Close Cafe cleanly
        window.mmtCafeHost.closeCafe();
        await new Promise(r => setTimeout(r, 200));
        const afterCloseIframe = document.querySelector('iframe[src*="cafe"]');

        return {
          ok: true,
          furnitureCount: snap0.placedFurniture.length,
          dragMoved,
          iframeRemovedOnClose: !afterCloseIframe,
        };
      })()`);

      assert.equal(cafeFlow.ok, true, '3D Cafe initialized cleanly');
      assert.ok(cafeFlow.furnitureCount >= 1, 'Cafe placed starter or pack furniture');
      assert.equal(cafeFlow.dragMoved, true, 'Cafe edit-mode furniture pointer selection/drag succeeded');
      assert.equal(cafeFlow.iframeRemovedOnClose, true, 'Closing Cafe unmounted iframe cleanly');
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
    await srv.close();
  }
});
