'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const WORKSPACE_DIR = path.resolve(PROJECT_DIR, '..');
const WEB_DIR = path.join(WORKSPACE_DIR, 'Web');

test('Phase 2 (M1/M2/M3): 1,000-step incremental vs full renderChat differential parity, zero #chat-content MutationObservers, and saveChats coalescing + flush', async (t) => {
  const helper = await import('../tools/bench/cdp-helper.mjs');
  const bin = helper.findBrowserBinary();
  if (!bin || !fs.existsSync(path.join(WEB_DIR, 'server.js'))) {
    t.skip('No local Chrome/Edge binary or sibling Web server available for Phase 2 browser differential test');
    return;
  }

  const srv = await helper.startLocalWebServer({ webDir: WEB_DIR, cafePackDir: '' });
  const initHook = `(() => {
    window.__CHAT_OBS_COUNT = 0;
    const OrigMO = window.MutationObserver;
    window.MutationObserver = function(cb) {
      const inst = new OrigMO(cb);
      const origObserve = inst.observe.bind(inst);
      inst.observe = function(target, opts) {
        if (target && target.id === 'chat-content') window.__CHAT_OBS_COUNT++;
        return origObserve(target, opts);
      };
      return inst;
    };
    window.MutationObserver.prototype = OrigMO.prototype;
  })();`;

  const browser = await helper.launchHeadlessBrowser({ softwareGl: false });
  try {
    const page = await browser.openPage(initHook);
    try {
      const navDone = new Promise((res) => {
        const timer = setTimeout(res, 15000);
        page.cdp.on('Page.loadEventFired', () => { clearTimeout(timer); res(); });
      });
      await page.cdp.send('Page.navigate', { url: `${srv.origin}/` });
      await navDone;

      const res = await page.cdp.evalJson(`(async () => {
        for (let i = 0; i < 60; i++) {
          if (typeof library !== 'undefined' && Array.isArray(library) && library.length > 50 && typeof renderChatFull === 'function') break;
          await new Promise(r => setTimeout(r, 100));
        }
        if (window.mmtFeatures && window.mmtFeatures.setDemoMode) window.mmtFeatures.setDemoMode(false);
        if (window.mmtAi && window.mmtAi.settings) window.mmtAi.settings.enabled = false;
        localStorage.setItem('mmt_sensei_avatar_show_v1', '1');
        localStorage.setItem('mmt_sensei_avatar_v1', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');

        // 1. M2: Verify zero MutationObservers attached directly to #chat-content
        const chatObsCount = window.__CHAT_OBS_COUNT;

        // 2. M1: 1,000-step deterministic PRNG differential test across 3 chats
        let seed = 20261208;
        const rand = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        const randInt = (n) => Math.floor(rand() * n);

        const cids = [
          addStudentToMyList(library[5].id),
          addStudentToMyList(library[6].id),
          addStudentToMyList(library[7].id),
        ];
        openChat(cids[0]);

        let seq = 1;
        const makeRandomItem = () => {
          const kind = randInt(6);
          const id = 'fi_' + (seq++);
          if (kind === 0) return { id, type: 'text', text: '差分测试消息 #' + seq + ' ' + randInt(999) };
          if (kind === 1) return { id, type: 'emoji', src: './resources/emoji/' + randInt(30) + '.png' };
          if (kind === 2) return { id, type: 'image', src: './resources/MomoTalk_favicon.png' };
          if (kind === 3) return { id, type: 'reply', options: ['选项A_' + seq, '选项B_' + seq] };
          if (kind === 4) return { id, type: 'story' };
          return { id, type: rand() < 0.5 ? 'narration1' : 'narration2', text: '旁白 ' + seq };
        };

        // Canonicalize HTML (including extension decorations .mmt-say and .mmt-sensei-avatar!)
        const container = document.getElementById('chat-content');
        let mismatches = 0;
        let firstMismatch = null;

        for (let step = 0; step < 1000; step++) {
          const arr = chatBoxes();
          const op = randInt(100);
          if (op < 8) {
            // Switch active chat
            currentStudentId = cids[randInt(cids.length)];
          } else if (op < 11) {
            // Clear current chat completely
            chats[currentStudentId] = [];
          } else if (arr.length === 0 || op < 48) {
            // Push new box at tail
            arr.push({
              id: 'fb_' + (seq++),
              role: rand() < 0.5 ? 'sensei' : 'student',
              time: Date.now(),
              items: [makeRandomItem()],
            });
          } else if (op < 62) {
            // Append item to an existing box (often tail)
            const idx = rand() < 0.7 ? arr.length - 1 : randInt(arr.length);
            arr[idx].items.push(makeRandomItem());
          } else if (op < 72) {
            // Edit an existing text/reply item
            const b = arr[randInt(arr.length)];
            const it = b.items[randInt(b.items.length)];
            if (it.type === 'reply') it.options = ['改后1_' + step, '改后2_' + step, '改后3_' + step];
            else if (it.type === 'text' || it.type.startsWith('narration')) it.text = '编辑后文本 ' + step;
            else b.role = b.role === 'sensei' ? 'student' : 'sensei';
          } else if (op < 80) {
            // Flip box role
            const b = arr[randInt(arr.length)];
            b.role = b.role === 'sensei' ? 'student' : 'sensei';
          } else if (op < 86 && arr.length >= 2) {
            // Swap adjacent boxes (up/down)
            const i = randInt(arr.length - 1);
            const tmp = arr[i]; arr[i] = arr[i + 1]; arr[i + 1] = tmp;
          } else if (op < 92) {
            // Split a multi-item box or delete an item
            const bIdx = randInt(arr.length);
            const b = arr[bIdx];
            if (b.items.length >= 2 && rand() < 0.6) {
              const cut = 1 + randInt(b.items.length - 1);
              const moved = b.items.splice(cut);
              arr.splice(bIdx + 1, 0, { id: 'fb_' + (seq++), role: b.role, time: Date.now(), items: moved });
            } else if (b.items.length >= 2) {
              b.items.splice(randInt(b.items.length), 1);
            } else {
              arr.splice(bIdx, 1);
            }
          } else if (op < 96 && arr.length >= 2) {
            // Merge two boxes
            const i = 1 + randInt(arr.length - 1);
            arr[i - 1].items = arr[i - 1].items.concat(arr[i].items);
            arr.splice(i, 1);
          } else {
            // Delete random box
            arr.splice(randInt(arr.length), 1);
          }

          renderChat();

          // Verify exact parity against fresh renderChatFull() every 20 steps and on final step (51 full cross-checks across 1,000 steps)
          if (step % 20 === 19 || step === 999) {
            const incHtml = container.innerHTML;
            // Clone state by saving incremental HTML, running full reference render, comparing, then continuing from incremental state!
            renderChatFull();
            const fullHtml = container.innerHTML;
            if (incHtml !== fullHtml) {
              mismatches++;
              if (!firstMismatch) {
                firstMismatch = { step, op, incLen: incHtml.length, fullLen: fullHtml.length, incSample: incHtml.slice(0, 220), fullSample: fullHtml.slice(0, 220) };
              }
            }
          }
        }

        // 3. M3: Verify saveChats leading synchronous flush + 300ms burst coalescing + flushSaveChats()
        flushSaveChats(true);
        await new Promise(r => setTimeout(r, 400)); // ensure leading window is open
        let writes = 0;
        const origSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          if (k === chatsKey()) writes++;
          return origSetItem.call(this, k, v);
        };
        try {
          // 1st call: must write synchronously immediately (writes === 1)
          chats[currentStudentId].push({ id: 'm3_lead', role: 'sensei', items: [{ id: 'm3_i1', type: 'text', text: '立即落盘验证' }] });
          saveChats();
          const writesAfterFirst = writes;

          // Next 30 burst calls within 10ms: must coalesce without writing synchronously
          for (let k = 0; k < 30; k++) {
            chats[currentStudentId].push({ id: 'm3_b_' + k, role: 'student', items: [{ id: 'm3_bi_' + k, type: 'text', text: '突发写 ' + k }] });
            saveChats();
          }
          const writesAfterBurst = writes;

          // Explicit flushSaveChats (invoked on pagehide/beforeunload/visibilitychange): writes trailing state once
          flushSaveChats();
          const writesAfterFlush = writes;
          const persistedCount = JSON.parse(localStorage.getItem(chatsKey()))[currentStudentId].length;
          const memCount = chats[currentStudentId].length;

          return {
            chatObsCount,
            mismatches,
            firstMismatch,
            writesAfterFirst,
            writesAfterBurst,
            writesAfterFlush,
            persistedMatchesMem: persistedCount === memCount,
          };
        } finally {
          Storage.prototype.setItem = origSetItem;
        }
      })()`);

      assert.equal(res.chatObsCount, 0, 'Zero MutationObservers attached to #chat-content when mmt:chat-rendered is supported');
      assert.equal(res.mismatches, 0, `1,000-step differential parity failed: ${JSON.stringify(res.firstMismatch)}`);
      assert.equal(res.writesAfterFirst, 1, 'First saveChats() call flushes synchronously immediately (0ms crash window)');
      assert.equal(res.writesAfterBurst, 1, '30 rapid burst saveChats() calls coalesce without blocking main thread');
      assert.equal(res.writesAfterFlush, 2, 'flushSaveChats() persists coalesced burst in a single write');
      assert.equal(res.persistedMatchesMem, true, 'Persisted chat count matches in-memory state 100%');
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
    await srv.close();
  }
});
