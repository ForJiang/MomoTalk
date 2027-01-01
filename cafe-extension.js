/*!
 * ForJiang · MomoTalk
 * 3D 咖啡厅集成扩展：导航入口、桌面/网页分屏、外置资源包向导、语音 8Hz 嘴型与 AI 气泡联动
 */
(() => {
  if (window.__mmtCafeLoaded) return;
  window.__mmtCafeLoaded = true;

  const LS_STATE_KEY = 'mmt_cafe_state_v1';
  const LS_ENABLED_KEY = 'mmt_cafe_enabled_v1';
  let cafeEnabled = false;
  try { cafeEnabled = localStorage.getItem(LS_ENABLED_KEY) === '1'; } catch {}
  const LS_BIND_KEY = 'mmt_cafe_model_bind_v1';

  const CLOCALES = {
    'zh-CN': {
      navCafe: '咖啡厅',
      enableCafe: '启用咖啡厅',
      enableHint: '开启后，底部导航和聊天菜单会显示咖啡厅入口。关闭不会删除模型或布置。',
      tileMeetCafe: '去咖啡厅见TA',
      cardTitle: '3D 咖啡厅与外置资源包',
      statusStarter: '当前模式：内置基础版（3件家具，无内置学生模型）',
      statusExt: '已挂载外置资源包',
      statusMissing: '未找到原资源包目录（已回退试用版）',
      btnOpenCafe: '进入 3D 咖啡厅',
      btnSelectPack: '选择外置资源包目录',
      btnPrepareDir: '自动生成 BA/models 目录',
      btnOpenDir: '打开模型目录',
      btnImportStu: '导入学生 (.glb)',
      btnImportFurn: '导入家具 (.glb)',
      hint: '软件本体仅内置 3 件基础家具，不含学生模型；下载或导入角色时可选择任意本地文件夹或自动生成 BA/models 目录，换机后可一键重新关联。',
      toastPrepared: '已就绪模型目录：',
      toastInvalidDir: '无法读取所选目录，请重新选择有效文件夹',
      toastImported: '已导入模型数量：',
      toastCleared: '已清除外置资源包挂载（已切回内置试用版）',
      winBarTitle: 'Schale 3D 咖啡厅',
    },
    'zh-TW': {
      navCafe: '咖啡廳',
      enableCafe: '啟用咖啡廳',
      enableHint: '開啟後，底部導覽列和聊天選單會顯示咖啡廳入口。關閉不會刪除模型或佈置。',
      tileMeetCafe: '去咖啡廳見TA',
      cardTitle: '3D 咖啡廳與外置資源包',
      statusStarter: '目前模式：內建基礎版（3件家具，無內建學生模型）',
      statusExt: '已掛載外置資源包',
      statusMissing: '找不到原資源包目錄（已退回試用版）',
      btnOpenCafe: '進入 3D 咖啡廳',
      btnSelectPack: '選擇外置資源包目錄',
      btnPrepareDir: '自動建立 BA/models 目錄',
      btnOpenDir: '開啟模型目錄',
      btnImportStu: '匯入學生 (.glb)',
      btnImportFurn: '匯入家具 (.glb)',
      hint: '軟體本體僅內建 3 件基礎家具，不含學生模型；新增模型時可選擇任意本機資料夾或自動建立 BA/models 目錄，換機可一鍵重新匯入。',
      toastPrepared: '已就緒模型目錄：',
      toastInvalidDir: '無法讀取所選目錄，請重新選擇有效資料夾',
      toastImported: '已匯入模型數量：',
      toastCleared: '已清除外置資源包掛載（已切回內建試用版）',
      winBarTitle: 'Schale 3D 咖啡廳',
    },
    en: {
      navCafe: 'Cafe',
      enableCafe: 'Enable Cafe',
      enableHint: 'Show Cafe in the navigation bar and chat menu. Turning it off keeps your models and layout.',
      tileMeetCafe: 'Meet in Cafe',
      cardTitle: '3D Cafe & Resource Pack',
      statusStarter: 'Mode: Built-in Base (3 furniture, no bundled students)',
      statusExt: 'External Pack Linked',
      statusMissing: 'Previous pack folder missing (using Starter)',
      btnOpenCafe: 'Open 3D Cafe',
      btnSelectPack: 'Select Pack Folder',
      btnPrepareDir: 'Create BA/models Folder',
      btnOpenDir: 'Open Folder',
      btnImportStu: 'Import Students (.glb)',
      btnImportFurn: 'Import Furniture (.glb)',
      hint: 'MomoTalk bundles 3 base furniture items only (no bundled students). Import .glb models or link any local folder / BA/models pack.',
      toastPrepared: 'Models directory ready: ',
      toastInvalidDir: 'Could not read selected folder. Please pick a valid directory.',
      toastImported: 'Imported models: ',
      toastCleared: 'Disconnected external resource pack',
      winBarTitle: 'Schale 3D Cafe',
    },
    ja: {
      navCafe: 'カフェ',
      enableCafe: 'カフェを有効にする',
      enableHint: '下部のナビとチャットメニューにカフェを表示します。オフにしてもモデルや配置は残ります。',
      tileMeetCafe: 'カフェで会う',
      cardTitle: '3D カフェ & リソースパック',
      statusStarter: '現在：内蔵ベース版（家具3点・生徒モデル未内蔵）',
      statusExt: '外部リソースパック連携済み',
      statusMissing: '外部パックが見つかりません（体験版で動作中）',
      btnOpenCafe: '3D カフェを開く',
      btnSelectPack: '外部パックを選択',
      btnPrepareDir: 'BA/models を作成',
      btnOpenDir: 'フォルダを開く',
      btnImportStu: '生徒インポート (.glb)',
      btnImportFurn: '家具インポート (.glb)',
      hint: '本体には基礎家具3点のみ内蔵（生徒モデルなし）。任意のローカルフォルダや BA/models からモデルを読み込めます。',
      toastPrepared: 'モデルフォルダ準備完了：',
      toastInvalidDir: '選択したフォルダを読み込めませんでした',
      toastImported: 'インポート完了数：',
      toastCleared: '外部リソースパックの連携を解除しました',
      winBarTitle: 'シャーレ 3D カフェ',
    },
  };
  const locKey = () => (CLOCALES[window.__MMT_LOCALE] ? window.__MMT_LOCALE : 'zh-CN');
  const ct = (k) => (CLOCALES[locKey()] || CLOCALES['zh-CN'])[k] || k;

  function toast(msg, ok = true) {
    document.querySelectorAll('.mmt-cafe-toast').forEach((n) => n.remove());
    const el = document.createElement('div');
    el.className = 'mmt-cafe-toast';
    el.style.cssText = 'position:fixed;top:52px;left:50%;transform:translateX(-50%);z-index:10020;color:#fff;font-size:12px;padding:8px 14px;border-radius:10px;max-width:85%;box-shadow:0 6px 18px rgba(0,0,0,.25);';
    el.style.background = ok ? 'rgba(47,158,95,.95)' : 'rgba(217,83,79,.95)';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function loadSavedCafeState() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(LS_STATE_KEY) || '{}') || {}; } catch {}
    try {
      const binds = JSON.parse(localStorage.getItem(LS_BIND_KEY) || '{}');
      if (binds && typeof binds === 'object') saved.customBindings = binds;
    } catch {}
    return saved;
  }

  function saveCafeState(data) {
    if (!data || typeof data !== 'object') return;
    try {
      const { customBindings, ...rest } = data;
      localStorage.setItem(LS_STATE_KEY, JSON.stringify(rest));
      if (customBindings && typeof customBindings === 'object') {
        localStorage.setItem(LS_BIND_KEY, JSON.stringify(customBindings));
      }
    } catch {}
  }

  function readMyStudentsSummary() {
    try {
      const arr = JSON.parse(localStorage.getItem('momotalk_my_students_v7') || '[]');
      if (!Array.isArray(arr)) return [];
      const lib = (typeof window.__mmtStudentList === 'function') ? window.__mmtStudentList() : [];
      const libById = new Map(lib.map((x) => [String(x.id), x]));
      return arr.map((s) => {
        const info = libById.get(String(s.studentId ?? s.id)) || {};
        return {
          id: s.id,
          studentId: s.studentId ?? s.id,
          name: info.name || s.name || '',
          nameCn: info.nameCn || info.name || s.name || '',
        };
      });
    } catch {
      return [];
    }
  }

  function currentTheme() {
    const cl = document.documentElement && document.documentElement.classList;
    return (cl && typeof cl.contains === 'function' && cl.contains('mmt-dark')) ? 'dark' : 'light';
  }

  // ── 样式注入（导航、桌面/网页分屏、咖啡厅资源卡片）──────────────────────────────
  function ensureStyles() {
    if (document.getElementById('mmt-cafe-style')) return;
    const st = document.createElement('style');
    st.id = 'mmt-cafe-style';
    st.textContent = `
      .bottom-nav .nav-item { flex: 1; }
      #mmt-cafe-shell {
        position: fixed; inset: 0; z-index: 4000;
        background: linear-gradient(160deg, #dff1ff, #ffeef6);
        display: none; flex-direction: column;
      }
      html.mmt-dark #mmt-cafe-shell {
        background: linear-gradient(160deg, #181a24, #221b26);
        color-scheme: dark;
      }
      html.mmt-cafe-open #mmt-cafe-shell { display: flex; }
      html.mmt-cafe-split #mmt-cafe-shell { right: 395px; left: 0; top: 0; bottom: 0; }
      #mmt-cafe-winbar {
        display: none; height: 36px; flex-shrink: 0; align-items: center;
        padding: 0 148px 0 14px; background: #e56d84; color: #fff;
        font-size: 13px; font-weight: 700; letter-spacing: .2px;
        -webkit-app-region: drag; user-select: none;
      }
      html.mmt-dark #mmt-cafe-winbar { background: #1f1f27; border-bottom: 1px solid #32323d; }
      html.mmt-cafe-winbar:not(.mmt-cafe-split) #mmt-cafe-winbar { display: flex; }
      #mmt-cafe-frame {
        width: 100%; flex: 1; min-height: 0; border: none; display: block;
        background: transparent; color-scheme: light;
        transition: opacity 0.12s ease;
      }
      html.mmt-dark #mmt-cafe-frame {
        background: #181a24; color-scheme: dark;
      }
      #mmt-cafe-frame.mmt-cafe-frame-loading { opacity: 0; }
      html.mmt-cafe-split .app-container {
        position: fixed !important; top: 0 !important; right: 0 !important; bottom: 0 !important;
        left: auto !important; width: 395px !important; max-width: 395px !important;
        z-index: 4005 !important; box-shadow: -6px 0 24px rgba(0,0,0,.16) !important;
      }
      html.mmt-cafe-split .contact-list,
      html.mmt-cafe-split .more-body { padding-left: 0 !important; padding-right: 0 !important; }
      html.mmt-cafe-split .search-bar { padding-left: 15px !important; padding-right: 15px !important; }
      html.mmt-cafe-split .chat-content { padding-left: 14px !important; padding-right: 14px !important; }
      html.mmt-cafe-split .chat-input-area { padding-left: 12px !important; padding-right: 12px !important; }
      html.mmt-cafe-split .chat-header { padding-left: 12px !important; padding-right: 12px !important; }
      html.mmt-cafe-split .playback-bar { padding-left: 16px !important; padding-right: 16px !important; }
      html.mmt-cafe-split .more-header { padding-left: 12px !important; padding-right: 16px !important; }
      html.mmt-cafe-split #more-general.active,
      html.mmt-cafe-split #more-students.active { display: block !important; }
      @media (max-width: 820px) {
        html.mmt-cafe-split #mmt-cafe-shell { right: 0; bottom: 52vh; }
        html.mmt-cafe-split .app-container {
          top: 48vh !important; width: 100% !important; max-width: 100% !important; height: 52vh !important;
        }
      }
      .mmt-cafe-card-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .mmt-cafe-btn {
        padding: 6px 10px; border-radius: 8px; border: 1px solid #f0c9d4;
        background: #fff; color: #3a3040; font-size: 12px; font-weight: 600; cursor: pointer;
      }
      .mmt-cafe-btn.primary { background: #e56d84; color: #fff; border-color: #e56d84; }
      html.mmt-dark .mmt-cafe-btn { background: #26262c; color: #f2f2f5; border-color: #3a3a44; }
      html.mmt-dark .mmt-cafe-btn.primary { background: #d4526d; color: #fff; border-color: #d4526d; }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  let cafeMode = 'chat'; // 'chat' | 'cafe' | 'split'
  let cafeFrame = null;
  let cafeFrameReady = false;
  let lastPackStatus = null;
  let pendingFocusStudent = null;
  let chatObserver = null;
  let seenBubbleIds = new Set();

  function postToFrame(payload) {
    if (!cafeFrame || !cafeFrame.contentWindow) return;
    const origin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '*';
    try { cafeFrame.contentWindow.postMessage(payload, origin); } catch {}
  }

  async function refreshPackStatus() {
    if (!cafeEnabled) return null;
    if (window.mmtCafe && typeof window.mmtCafe.getStatus === 'function') {
      lastPackStatus = await window.mmtCafe.getStatus();
    } else {
      lastPackStatus = { isDesktop: false, state: 'starter-only', packBaseUrl: '', counts: { students: 0, furniture: 3 } };
    }
    updateSettingsCard();
    return lastPackStatus;
  }

  function makeBubbleDedupeKey(box, bub, bIdx, iIdx) {
    const itemEl = bub && typeof bub.closest === 'function' ? bub.closest('[data-item-id]') : null;
    const itemId = (bub && bub.dataset && (bub.dataset.id || bub.dataset.itemId)) || (itemEl && itemEl.dataset && itemEl.dataset.itemId);
    if (itemId) return 'item:' + itemId;
    const boxId = box && box.dataset && (box.dataset.id || box.dataset.boxId);
    const textNode = bub && typeof bub.querySelector === 'function' ? bub.querySelector('.mmt-msg-text') : null;
    const snippet = String(((textNode || bub) && (textNode || bub).textContent) || '').trim().slice(0, 24);
    return boxId ? `box:${boxId}:${iIdx}:${snippet}` : `idx:${bIdx}:${iIdx}:${snippet}`;
  }

  let chatBubbleWatcherActive = false;

  function scanBoxesForNewBubbles(boxes) {
    if (cafeMode === 'chat') return;
    for (let bIdx = 0; bIdx < boxes.length; bIdx++) {
      const box = boxes[bIdx];
      if (!box || (box.classList && !box.classList.contains('student'))) continue;
      const name = box.querySelector('.box-name')?.textContent || '';
      const bubs = box.querySelectorAll('.msg-bubble');
      for (let iIdx = 0; iIdx < bubs.length; iIdx++) {
        const bub = bubs[iIdx];
        const id = makeBubbleDedupeKey(box, bub, bIdx, iIdx);
        if (seenBubbleIds.has(id)) continue;
        seenBubbleIds.add(id);
        const tn = typeof bub.querySelector === 'function' ? bub.querySelector('.mmt-msg-text') : null;
        const txt = ((tn || bub).textContent || '').trim();
        if (txt && txt.length < 180) {
          postToFrame({ type: 'mmt-cafe:chat-bubble', studentName: name, text: txt });
        }
      }
    }
  }

  function seedSeenBubbles(content) {
    seenBubbleIds.clear();
    if (!content) return;
    content.querySelectorAll('.msg-box.student').forEach((box, bIdx) => {
      box.querySelectorAll('.msg-bubble').forEach((bub, iIdx) => {
        seenBubbleIds.add(makeBubbleDedupeKey(box, bub, bIdx, iIdx));
      });
    });
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('mmt:chat-opened', () => {
      if (!chatBubbleWatcherActive || cafeMode === 'chat') return;
      seedSeenBubbles(document.getElementById('chat-content'));
    });
    window.addEventListener('mmt:chat-rendered', (e) => {
      if (!chatBubbleWatcherActive || cafeMode === 'chat') return;
      if (chatObserver) {
        try { chatObserver.disconnect(); } catch {}
        chatObserver = null;
      }
      const d = e && e.detail;
      if (d && d.mode === 'incremental' && Array.isArray(d.changedBoxes)) {
        scanBoxesForNewBubbles(d.changedBoxes);
      } else {
        // 全量渲染（切换会话/首次打开聊天）仅静默建立已见集合，避免将千条历史消息刷屏到 3D 头顶气泡
        seedSeenBubbles(document.getElementById('chat-content'));
      }
    });
  }

  function startChatBubbleWatcher() {
    stopChatBubbleWatcher();
    const content = document.getElementById('chat-content');
    if (!content) return;
    seedSeenBubbles(content);
    chatBubbleWatcherActive = true;
    if (!window.__mmtChatRenderEvents) {
      chatObserver = new MutationObserver((mutations) => {
        if (cafeMode === 'chat') return;
        const added = new Set();
        if (Array.isArray(mutations)) {
          for (const m of mutations) {
            if (m && m.addedNodes) {
              for (const n of m.addedNodes) {
                if (!n || n.nodeType !== 1) continue;
                if (typeof n.matches === 'function' && n.matches('.msg-box.student')) added.add(n);
                else if (typeof n.querySelectorAll === 'function') {
                  n.querySelectorAll('.msg-box.student').forEach((b) => added.add(b));
                }
                const parentBox = typeof n.closest === 'function' ? n.closest('.msg-box.student') : null;
                if (parentBox) added.add(parentBox);
              }
            }
            const tBox = m && m.target && typeof m.target.closest === 'function' ? m.target.closest('.msg-box.student') : null;
            if (tBox) added.add(tBox);
          }
        }
        if (added.size) scanBoxesForNewBubbles([...added]);
      });
      chatObserver.observe(content, { childList: true, subtree: true });
    }
  }

  function stopChatBubbleWatcher() {
    chatBubbleWatcherActive = false;
    if (chatObserver) { chatObserver.disconnect(); chatObserver = null; }
  }

  let cafeFrameRevealTimer = null;

  function revealCafeFrame() {
    if (cafeFrameRevealTimer) {
      clearTimeout(cafeFrameRevealTimer);
      cafeFrameRevealTimer = null;
    }
    if (cafeFrame && cafeFrame.classList) {
      cafeFrame.classList.remove('mmt-cafe-frame-loading');
    }
  }

  let cafeOpenSeq = 0;

  async function openCafe(targetMode = 'cafe', focusStudent = null) {
    if (!cafeEnabled) return;
    const seq = ++cafeOpenSeq;
    ensureStyles();
    cafeMode = (targetMode === 'split') ? 'split' : 'cafe';
    pendingFocusStudent = focusStudent;

    const st = await refreshPackStatus();
    if (seq !== cafeOpenSeq) return;
    if (window.mmtCafe && typeof window.mmtCafe.setLayoutMode === 'function') {
      await window.mmtCafe.setLayoutMode(cafeMode);
      if (seq !== cafeOpenSeq) return;
    }

    const isWinElectron = /Electron/i.test(navigator.userAgent || '')
      && /Windows/i.test(navigator.userAgent || '')
      && !!(window.mmtCafe && typeof window.mmtCafe.openPackDir === 'function');
    document.documentElement.classList.toggle('mmt-cafe-winbar', isWinElectron);

    let shell = document.getElementById('mmt-cafe-shell');
    if (!shell) {
      shell = document.createElement('div');
      shell.id = 'mmt-cafe-shell';
      document.body.appendChild(shell);
    }
    if (isWinElectron && !document.getElementById('mmt-cafe-winbar')) {
      const winbar = document.createElement('div');
      winbar.id = 'mmt-cafe-winbar';
      winbar.textContent = ct('winBarTitle');
      shell.prepend(winbar);
    }
    if (!cafeFrame) {
      cafeFrameReady = false;
      cafeFrame = document.createElement('iframe');
      cafeFrame.id = 'mmt-cafe-frame';
      cafeFrame.className = 'mmt-cafe-frame-loading';
      if (typeof cafeFrame.addEventListener === 'function') {
        cafeFrame.addEventListener('load', revealCafeFrame, { once: true });
      }
      cafeFrameRevealTimer = setTimeout(revealCafeFrame, 1500);
      cafeFrame.src = './cafe/index.html?locale=' + encodeURIComponent(locKey()) + '&theme=' + encodeURIComponent(currentTheme());
      shell.appendChild(cafeFrame);
    } else if (cafeFrameReady) {
      revealCafeFrame();
      postToFrame({
        type: 'mmt-cafe:init',
        locale: locKey(),
        theme: currentTheme(),
        layoutMode: cafeMode,
        packStatus: st,
        savedState: loadSavedCafeState(),
        myStudents: readMyStudentsSummary(),
      });
      if (pendingFocusStudent) {
        postToFrame({ type: 'mmt-cafe:focus-student', ...pendingFocusStudent });
        pendingFocusStudent = null;
      }
    }

    document.documentElement.classList.add('mmt-cafe-open');
    document.documentElement.classList.toggle('mmt-cafe-split', cafeMode === 'split');
    const navBtn = document.getElementById('nav-cafe-btn');
    if (navBtn) {
      document.querySelectorAll('.bottom-nav .nav-item').forEach((n) => n.classList.remove('active'));
      navBtn.classList.add('active');
    }
    startChatBubbleWatcher();
  }

  async function closeCafe() {
    cafeOpenSeq += 1;
    cafeMode = 'chat';
    cafeFrameReady = false;
    pendingFocusStudent = null;
    stopChatBubbleWatcher();
    if (cafeFrameRevealTimer) {
      clearTimeout(cafeFrameRevealTimer);
      cafeFrameRevealTimer = null;
    }
    document.documentElement.classList.remove('mmt-cafe-open', 'mmt-cafe-split', 'mmt-cafe-winbar');
    const shell = document.getElementById('mmt-cafe-shell');
    if (shell) {
      shell.innerHTML = '';
    }
    cafeFrame = null;
    if (window.mmtCafe && typeof window.mmtCafe.setLayoutMode === 'function') {
      await window.mmtCafe.setLayoutMode('chat');
    }
    const navCafe = document.getElementById('nav-cafe-btn');
    if (navCafe) navCafe.classList.remove('active');
    const moreActive = document.getElementById('more-page')?.classList.contains('active');
    document.getElementById(moreActive ? 'nav-more-btn' : 'nav-messages-btn')?.classList.add('active');
  }

  // Forward voice playback start/end events -> 3D Cafe 8Hz lip-sync
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('mmt:voice-state', (e) => {
      if (cafeMode === 'chat' || !cafeFrame) return;
      const d = (e && e.detail) || {};
      postToFrame({
        type: 'mmt-cafe:voice-state',
        speaking: !!d.speaking,
        studentName: d.studentName || '',
      });
    });
  }

  // Sync theme toggle into Cafe iframe (only when light/dark theme actually changes)
  let lastSentCafeTheme = currentTheme();
  try {
    const themeObs = new MutationObserver(() => {
      const nextTheme = currentTheme();
      if (nextTheme === lastSentCafeTheme) return;
      lastSentCafeTheme = nextTheme;
      if (cafeFrame) postToFrame({ type: 'mmt-cafe:set-theme', theme: nextTheme });
    });
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  } catch {}

  // Handle messages from 3D Cafe iframe
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('message', async (e) => {
    try {
    if (!cafeFrame || !cafeFrame.contentWindow || e.source !== cafeFrame.contentWindow) return;
    const expectedOrigin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '';
    if (expectedOrigin && e.origin !== expectedOrigin) return;
    const msg = e.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'mmt-cafe:boot-painted') {
      revealCafeFrame();
      return;
    }

    if (msg.type === 'mmt-cafe:ready') {
      cafeFrameReady = true;
      revealCafeFrame();
      const st = lastPackStatus || await refreshPackStatus();
      lastSentCafeTheme = currentTheme();
      const focusPayload = pendingFocusStudent || null;
      pendingFocusStudent = null;
      postToFrame({
        type: 'mmt-cafe:init',
        locale: locKey(),
        theme: lastSentCafeTheme,
        layoutMode: cafeMode === 'split' ? 'split' : 'cafe',
        packStatus: st,
        savedState: loadSavedCafeState(),
        myStudents: readMyStudentsSummary(),
        focusStudent: focusPayload,
      });
      return;
    }
    if (msg.type === 'mmt-cafe:close-cafe') {
      await closeCafe();
      return;
    }
    if (msg.type === 'mmt-cafe:set-layout-mode') {
      cafeMode = msg.mode === 'split' ? 'split' : 'cafe';
      document.documentElement.classList.toggle('mmt-cafe-split', cafeMode === 'split');
      if (window.mmtCafe && typeof window.mmtCafe.setLayoutMode === 'function') {
        await window.mmtCafe.setLayoutMode(cafeMode);
      }
      return;
    }
    if (msg.type === 'mmt-cafe:save-state') {
      saveCafeState(msg.data);
      return;
    }
    if (msg.type === 'mmt-cafe:open-chat') {
      cafeMode = 'split';
      document.documentElement.classList.toggle('mmt-cafe-split', true);
      if (window.mmtCafe && typeof window.mmtCafe.setLayoutMode === 'function') {
        await window.mmtCafe.setLayoutMode('split');
      }
      try {
        const myArr = JSON.parse(localStorage.getItem('momotalk_my_students_v7') || '[]');
        let hit = myArr.find((s) => msg.mmtStudentId && Number(s.studentId) === Number(msg.mmtStudentId));
        if (!hit && msg.nameCn) {
          const lib = (typeof window.__mmtStudentList === 'function') ? window.__mmtStudentList() : [];
          const libHit = lib.find((x) => (x.nameCn || '').includes(msg.nameCn) || (msg.nameCn || '').includes(x.nameCn || ''));
          if (libHit) hit = myArr.find((s) => Number(s.studentId) === Number(libHit.id));
        }
        if (hit && typeof window.openChat === 'function') window.openChat(hit.id);
      } catch {}
      return;
    }
    if (msg.type === 'mmt-cafe:fs-file-request' && window.mmtCafe && typeof window.mmtCafe.readPackFile === 'function') {
      try {
        const data = await window.mmtCafe.readPackFile(msg.relPath, !!msg.asText);
        if (data && data.buffer && cafeFrame && cafeFrame.contentWindow) {
          const origin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '*';
          cafeFrame.contentWindow.postMessage({ type: 'mmt-cafe:fs-file-response', reqId: msg.reqId, buffer: data.buffer }, origin, [data.buffer]);
        } else {
          postToFrame({ type: 'mmt-cafe:fs-file-response', reqId: msg.reqId, text: data ? data.text : '' });
        }
      } catch (err) {
        postToFrame({ type: 'mmt-cafe:fs-file-response', reqId: msg.reqId, error: String((err && err.message) || err) });
      }
      return;
    }
    if (msg.type === 'mmt-cafe:fs-list-request' && window.mmtCafe && typeof window.mmtCafe.listPackFiles === 'function') {
      try {
        const files = await window.mmtCafe.listPackFiles();
        postToFrame({ type: 'mmt-cafe:fs-list-response', reqId: msg.reqId, files: Array.isArray(files) ? files : [] });
      } catch (err) {
        postToFrame({ type: 'mmt-cafe:fs-list-response', reqId: msg.reqId, error: String((err && err.message) || err) });
      }
      return;
    }
    if (msg.type === 'mmt-cafe:pack-action' && window.mmtCafe) {
      let res = null;
      let keepModalOpen = false;
      let importedIds = [];
      let importedKind = '';
      if (msg.action === 'select-dir' && window.mmtCafe.selectPackDir) {
        res = await window.mmtCafe.selectPackDir();
        if (res && res.invalid) toast(ct('toastInvalidDir'), false);
      } else if (msg.action === 'prepare-dir' && window.mmtCafe.prepareModelsDir) {
        res = await window.mmtCafe.prepareModelsDir({ pickParent: true });
        if (res && res.packDir && !res.canceled) {
          res.justPreparedDir = res.packDir;
          keepModalOpen = true;
          toast(ct('toastPrepared') + res.packDir, true);
        }
      } else if (msg.action === 'open-dir' && window.mmtCafe.openPackDir) {
        await window.mmtCafe.openPackDir();
        return;
      } else if (msg.action === 'import-files' && window.mmtCafe.importModelFiles) {
        res = await window.mmtCafe.importModelFiles({ kind: msg.kind });
        importedKind = res?.importedKind || (msg.kind === 'furniture' ? 'furniture' : 'student');
        importedIds = Array.isArray(res?.imported) ? res.imported : [];
        keepModalOpen = !importedIds.length && !res?.canceled;
        if (res && res.ok) toast(ct('toastImported') + importedIds.length, true);
      } else if (msg.action === 'clear-pack' && window.mmtCafe.clearPackDir) {
        res = await window.mmtCafe.clearPackDir();
        keepModalOpen = true;
        toast(ct('toastCleared'), true);
      } else if (msg.action === 'dismiss-guide' && window.mmtCafe.setDismissedGuide) {
        await window.mmtCafe.setDismissedGuide(!!msg.flag);
        res = await refreshPackStatus();
      } else if (msg.action === 'pick-web-dir' && window.mmtCafe.selectPackDir) {
        res = await window.mmtCafe.selectPackDir();
        if (res && res.invalid) toast(ct('toastInvalidDir'), false);
      } else if (msg.action === 'set-remote-url' && window.mmtCafe.setRemoteUrl) {
        res = await window.mmtCafe.setRemoteUrl(msg.url);
      }
      if (res) {
        lastPackStatus = res;
        updateSettingsCard();
        postToFrame({ type: 'mmt-cafe:pack-status', packStatus: res, keepModalOpen, importedIds, importedKind });
      }
    }
    } catch {}
    });
  }

  // ── DOM 注入：底部「咖啡厅」Tab + 「去咖啡厅见TA」瓷贴 + 咖啡厅资源卡片 ──
  function injectBottomNavTab() {
    const nav = document.querySelector('.bottom-nav');
    const moreBtn = document.getElementById('nav-more-btn');
    if (!nav || !moreBtn || document.getElementById('nav-cafe-btn')) return false;
    const item = document.createElement('div');
    item.className = 'nav-item';
    item.id = 'nav-cafe-btn';
    item.innerHTML = `
      <svg class="nav-icon-svg" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M18 8h1a3 3 0 0 1 0 6h-1v1a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8h15Zm0 4h1a1 1 0 0 0 0-2h-1v2ZM5 4h12v2H5V4Z"/>
      </svg>
      <span id="nav-cafe">${ct('navCafe')}</span>
    `;
    item.addEventListener('click', () => openCafe('cafe'));
    nav.insertBefore(item, moreBtn);
    return true;
  }

  function injectChatMoreTile() {
    const tiles = document.getElementById('more-tiles');
    if (!tiles || document.getElementById('mmt-tile-cafe')) return false;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'more-tile';
    b.id = 'mmt-tile-cafe';
    b.title = ct('tileMeetCafe');
    b.innerHTML = `
      <span class="more-tile-icon" style="background:#edf7ff">
        <svg viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M17 8h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Z"/><path d="M7 4v2M11 4v2M15 4v2"/>
        </svg>
      </span>
      <span class="more-tile-label">${ct('tileMeetCafe')}</span>
    `;
    b.addEventListener('click', () => {
      if (typeof window.closeMorePanel === 'function') window.closeMorePanel();
      const st = typeof window.__mmtChatState === 'function' ? window.__mmtChatState() : null;
      openCafe('split', st ? { mmtStudentId: st.studentId, studentName: st.name } : null);
    });
    tiles.appendChild(b);
    return true;
  }

  function updateSettingsCard() {
    const card = document.getElementById('mmt-cafe-pack-card');
    if (!card) return;
    const statusEl = card.querySelector('#mmtc-status-text');
    const pathEl = card.querySelector('#mmtc-path-text');
    const s = lastPackStatus;
    if (!s || s.state === 'starter-only') {
      if (statusEl) statusEl.textContent = ct('statusStarter');
      if (pathEl) pathEl.textContent = s?.defaultModelsDir ? `默认路径: ${s.defaultModelsDir}` : '';
    } else if (s.state === 'missing') {
      if (statusEl) statusEl.textContent = ct('statusMissing');
      if (pathEl) pathEl.textContent = s.configuredDir || '';
    } else {
      if (statusEl) statusEl.textContent = `${ct('statusExt')} · ${s.counts?.students || 0} 学生 / ${s.counts?.furniture || 0} 家具`;
      if (pathEl) pathEl.textContent = s.packDir || s.remoteUrl || '本地目录已授权';
    }
  }

  function syncCafeEntries() {
    const card = document.getElementById('mmt-cafe-pack-card');
    if (card) card.hidden = !cafeEnabled;
    if (cafeEnabled) {
      injectBottomNavTab();
      injectChatMoreTile();
    } else {
      if (cafeMode !== 'chat') closeCafe();
      document.getElementById('nav-cafe-btn')?.remove();
      document.getElementById('mmt-tile-cafe')?.remove();
    }
  }

  function injectGeneralSettingsCard() {
    const mg = document.getElementById('more-cafe') || document.getElementById('more-general');
    if (!mg || document.getElementById('mmt-cafe-pack-card')) return false;
    const options = document.createElement('div');
    options.className = 'about-card';
    options.innerHTML = `
      <label class="setting-row" for="mmtc-enabled">
        <span class="setting-label">${ct('enableCafe')}</span>
        <span class="switch">
          <input type="checkbox" role="switch" class="switch-input" id="mmtc-enabled"
            aria-describedby="mmtc-enable-hint" aria-controls="mmt-cafe-pack-card">
          <span class="switch-track"></span>
        </span>
      </label>
      <div class="setting-hint" id="mmtc-enable-hint">${ct('enableHint')}</div>
    `;
    const toggle = options.querySelector('#mmtc-enabled');
    toggle.checked = cafeEnabled;
    toggle.addEventListener('change', () => {
      cafeEnabled = toggle.checked;
      try { localStorage.setItem(LS_ENABLED_KEY, cafeEnabled ? '1' : '0'); } catch {}
      syncCafeEntries();
      if (cafeEnabled) refreshPackStatus();
    });
    mg.appendChild(options);

    const card = document.createElement('div');
    card.className = 'about-card';
    card.id = 'mmt-cafe-pack-card';
    card.innerHTML = `
      <div class="about-section-title">${ct('cardTitle')}</div>
      <div id="mmtc-status-text" style="font-size:12.5px;font-weight:600;margin-bottom:4px;"></div>
      <div id="mmtc-path-text" style="font-size:11px;color:#7a8aa0;word-break:break-all;"></div>
      <div class="mmt-cafe-card-row">
        <button type="button" class="mmt-cafe-btn primary" id="mmtc-open-cafe">${ct('btnOpenCafe')}</button>
        <button type="button" class="mmt-cafe-btn" id="mmtc-select-pack">${ct('btnSelectPack')}</button>
        <button type="button" class="mmt-cafe-btn" id="mmtc-prepare-dir">${ct('btnPrepareDir')}</button>
        <button type="button" class="mmt-cafe-btn" id="mmtc-open-dir" style="display:none">${ct('btnOpenDir')}</button>
        <button type="button" class="mmt-cafe-btn" id="mmtc-imp-stu" style="display:none">${ct('btnImportStu')}</button>
        <button type="button" class="mmt-cafe-btn" id="mmtc-imp-furn" style="display:none">${ct('btnImportFurn')}</button>
      </div>
      <div class="setting-hint">${ct('hint')}</div>
    `;
    const isDesktop = !!(window.mmtCafe && typeof window.mmtCafe.openPackDir === 'function');
    if (isDesktop) {
      card.querySelector('#mmtc-open-dir').style.display = '';
      card.querySelector('#mmtc-imp-stu').style.display = '';
      card.querySelector('#mmtc-imp-furn').style.display = '';
    }
    card.querySelector('#mmtc-open-cafe').onclick = () => openCafe('cafe');
    card.querySelector('#mmtc-select-pack').onclick = async () => {
      if (!window.mmtCafe?.selectPackDir) return;
      const res = await window.mmtCafe.selectPackDir();
      if (res?.invalid) toast(ct('toastInvalidDir'), false);
      await refreshPackStatus();
    };
    card.querySelector('#mmtc-prepare-dir').onclick = async () => {
      if (!window.mmtCafe?.prepareModelsDir) return;
      const res = await window.mmtCafe.prepareModelsDir({ pickParent: true });
      if (res?.packDir && !res?.canceled) toast(ct('toastPrepared') + res.packDir, true);
      await refreshPackStatus();
    };
    card.querySelector('#mmtc-open-dir').onclick = () => window.mmtCafe?.openPackDir?.();
    card.querySelector('#mmtc-imp-stu').onclick = async () => {
      if (!window.mmtCafe?.importModelFiles) return;
      const res = await window.mmtCafe.importModelFiles({ kind: 'student' });
      if (res?.ok) toast(ct('toastImported') + (res.imported || []).length, true);
      await refreshPackStatus();
    };
    card.querySelector('#mmtc-imp-furn').onclick = async () => {
      if (!window.mmtCafe?.importModelFiles) return;
      const res = await window.mmtCafe.importModelFiles({ kind: 'furniture' });
      if (res?.ok) toast(ct('toastImported') + (res.imported || []).length, true);
      await refreshPackStatus();
    };
    mg.appendChild(card);
    const entry = document.getElementById('more-cafe-entry');
    if (entry) entry.hidden = false;
    window.filterMoreSettings?.();
    return true;
  }

  window.mmtCafeHost = { openCafe, closeCafe, refreshPackStatus };

  function bootstrap() {
    ensureStyles();
    const isAllMounted = () => Boolean(
      (!cafeEnabled || (document.getElementById('nav-cafe-btn') && document.getElementById('mmt-tile-cafe'))) &&
      document.getElementById('mmt-cafe-pack-card')
    );
    const tick = () => {
      injectGeneralSettingsCard();
      syncCafeEntries();
      return isAllMounted();
    };
    if (tick()) return;
    let tries = 0;
    const timer = setInterval(() => {
      if (tick() || ++tries > 40) clearInterval(timer);
    }, 400);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
  else bootstrap();
})();
