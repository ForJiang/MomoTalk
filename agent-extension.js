/*!
 * ForJiang · MomoTalk Agent & On-Device LocalAI Extension
 * Capabilities (Phase 1):
 *   1. On-Device AI Chat (local:// GGUF / Desktop Ollama / Cloud / LAN 3-tier router)
 *   2. Quick Chat (立即聊天)
 *   3. Unified Tool Drawer & Model Hub (ModelScope / HF-Mirror / HuggingFace)
 *   4. Writing Aid (写作助手)
 *   5. Multi-Language Translator (多语翻译)
 *   6. Scam Detector (诈骗检测器)
 *   7. CodeCanvas Sandbox (HTML/CSS/JS isolated iframe + Python Pyodide WASM)
 *   8. Custom AI PCTF Workshop (自定义AI工坊)
 *
 * Author: ForJiang <https://forjiang.github.io>
 * Copyright (c) 2026 ForJiang. Released under the GPL-3.0-or-later License.
 */
(() => {
  if (typeof window === 'undefined' || window.__mmtAgentLoaded) return;
  window.__mmtAgentLoaded = true;

  const CFG_KEY = 'mmt_agent_cfg_v1';
  const CARDS_KEY = 'mmt_agent_cards_v1';
  const PCTF_KEY = 'mmt_agent_pctf_v1';
  const MAX_CARDS_CACHE = 180;

  const DEFAULT_CFG = {
    autoToolInChat: true,
    routeMode: 'auto', // 'auto' | 'local' | 'lan' | 'cloud'
    mirror: 'modelscope', // 'modelscope' | 'hf-mirror' | 'huggingface'
    lanUrl: '',
    activeLocalModelId: '',
    pyodideCdn: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
  };

  function getCatalog() {
    return window.MmtAgentCatalog || (typeof MmtAgentCatalog !== 'undefined' ? MmtAgentCatalog : null);
  }
  function getTools() {
    return window.MmtAgentTools || (typeof MmtAgentTools !== 'undefined' ? MmtAgentTools : null);
  }
  function getRouter() {
    return window.MmtAgentRouter || (typeof MmtAgentRouter !== 'undefined' ? MmtAgentRouter : null);
  }

  function loadCfg() {
    try {
      const raw = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      return { ...DEFAULT_CFG, ...(raw && typeof raw === 'object' ? raw : {}) };
    } catch {
      return { ...DEFAULT_CFG };
    }
  }
  let cfg = loadCfg();
  function saveCfg() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch {}
  }

  let cardsCache = null;
  let cardsSortedCache = null;
  const sessionMediaCards = new Map();
  const MAX_SESSION_MEDIA = 16;
  const MAX_PERSIST_URL_LEN = 200000;

  function loadCardStore() {
    if (cardsCache) return cardsCache;
    try {
      const raw = JSON.parse(localStorage.getItem(CARDS_KEY) || '{}');
      cardsCache = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch {
      cardsCache = {};
    }
    return cardsCache;
  }
  function hasAnyCards() {
    if (sessionMediaCards.size > 0) return true;
    const store = loadCardStore();
    for (const _ in store) return true;
    return false;
  }
  function stripHeavyMediaForStorage(card) {
    const copy = { ...card };
    for (const field of ['mediaUrl', 'audioUrl', 'posterUrl', 'afterUrl', 'beforeUrl']) {
      if (typeof copy[field] === 'string' && copy[field].length > MAX_PERSIST_URL_LEN && /^data:/i.test(copy[field])) {
        copy[field] = '';
      }
    }
    return copy;
  }
  let cardsIndexCache = null;
  function getCardsIndex() {
    if (cardsIndexCache) return cardsIndexCache;
    const store = loadCardStore();
    const sorted = Object.values(store).sort((a, b) => (b?.createdAt || 0) - (a?.createdAt || 0));
    const byPrefix48 = new Map();
    const shortList = [];
    for (const c of sorted) {
      if (!c || !c.anchor) continue;
      if (c.anchor.length >= 48) {
        const key = c.anchor.slice(0, 48);
        let bucket = byPrefix48.get(key);
        if (!bucket) { bucket = []; byPrefix48.set(key, bucket); }
        bucket.push(c);
      } else {
        shortList.push(c);
      }
    }
    cardsIndexCache = { byPrefix48, shortList };
    return cardsIndexCache;
  }
  function saveCardRecord(chatId, textAnchor, card) {
    if (!card) return;
    try {
      const fullRec = {
        ...card,
        chatId: chatId != null ? String(chatId) : '',
        anchor: String(textAnchor || '').slice(0, 120),
      };
      if (fullRec.id) {
        if (sessionMediaCards.has(fullRec.id)) sessionMediaCards.delete(fullRec.id);
        sessionMediaCards.set(fullRec.id, fullRec);
        if (sessionMediaCards.size > MAX_SESSION_MEDIA) {
          const oldest = sessionMediaCards.keys().next().value;
          if (oldest !== undefined) sessionMediaCards.delete(oldest);
        }
      }
      const store = loadCardStore();
      store[fullRec.id] = stripHeavyMediaForStorage(fullRec);
      const keys = Object.keys(store);
      if (keys.length > MAX_CARDS_CACHE) {
        keys.sort((a, b) => (store[a]?.createdAt || 0) - (store[b]?.createdAt || 0));
        for (const k of keys.slice(0, keys.length - MAX_CARDS_CACHE)) delete store[k];
      }
      cardsSortedCache = null;
      cardsIndexCache = null;
      localStorage.setItem(CARDS_KEY, JSON.stringify(store));
    } catch {}
  }
  function findCardByAnchor(chatId, bubbleText) {
    const clean = String(bubbleText || '').trim();
    if (!clean) return null;
    const cid = chatId != null ? String(chatId) : '';
    const matchCard = (c) => c && c.anchor && (!cid || !c.chatId || c.chatId === cid) && clean.startsWith(c.anchor.slice(0, 48));
    if (sessionMediaCards.size > 0) {
      const memList = [...sessionMediaCards.values()].reverse();
      const memHit = memList.find(matchCard);
      if (memHit) return memHit;
    }
    const idx = getCardsIndex();
    if (clean.length >= 48) {
      const bucket = idx.byPrefix48.get(clean.slice(0, 48));
      if (bucket) {
        const hit = bucket.find(matchCard);
        if (hit) return hit;
      }
    }
    return idx.shortList.find(matchCard) || null;
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function toast(msg, ok = true) {
    document.querySelectorAll('.mmt-agent-toast').forEach((el) => el.remove());
    const el = document.createElement('div');
    el.className = 'mmt-agent-toast';
    el.style.background = ok ? 'rgba(47,158,95,.95)' : 'rgba(217,83,79,.95)';
    el.textContent = String(msg || '');
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function getActiveStudentInfo(overrideChatId) {
    const st = typeof window.__mmtChatState === 'function' ? window.__mmtChatState(overrideChatId) : null;
    const ai = window.mmtAi;
    const personaRaw = (ai && typeof ai.resolvePersonaBase === 'function' && st) ? ai.resolvePersonaBase(st) : '';
    const persona = (personaRaw && typeof personaRaw === 'object') ? String(personaRaw.text || '') : String(personaRaw || '');
    const extra = (ai && typeof ai.resolvePersonaExtra === 'function' && st) ? ai.resolvePersonaExtra(st) : '';
    let memory = '';
    try {
      if (st && st.id != null) {
        const memMap = JSON.parse(localStorage.getItem('mmt_ai_memory_v1') || '{}');
        memory = String((memMap[String(st.id)] && memMap[String(st.id)].summary) || '');
      }
    } catch {}
    return {
      chatId: st && st.id != null ? st.id : null,
      name: (st && (st.name || st.nameCn)) || '阿洛娜',
      persona: persona || '你是友善聪慧的蓝档案助教伙伴，称呼用户为“老师”，说话自然简短。',
      extra,
      memory,
      history: (st && Array.isArray(st.history)) ? st.history : [],
      state: st,
    };
  }

  // Unified completion adapter using configured AI / 3-tier compute router
  async function invokeCompletion(messages, opts = {}) {
    const ai = window.mmtAi;
    const localAI = window.mmtLocalAI;
    const router = getRouter();
    const s = (ai && ai.settings) || {};

    let localInstalled = [];
    let localActiveSlot = null;
    if (localAI && typeof localAI.listInstalled === 'function') {
      try { localInstalled = (await localAI.listInstalled()) || []; } catch {}
    }
    if (localAI && typeof localAI.activeSlot === 'function') {
      try { localActiveSlot = await localAI.activeSlot(); } catch {}
    }

    const isLocalUrl = /^local:\/\//i.test(String(s.baseUrl || ''));
    const isOllamaUrl = /^https?:\/\/(127\.0\.0\.1|localhost):11434(\/|$)/i.test(String(s.baseUrl || ''));
    const localReady = Boolean(
      (localActiveSlot && localActiveSlot.loaded) ||
      (Array.isArray(localInstalled) && localInstalled.length > 0) ||
      isLocalUrl ||
      isOllamaUrl
    );
    const lanReady = Boolean(String(cfg.lanUrl || '').trim());
    const cloudReady = Boolean(!isLocalUrl && !isOllamaUrl && s.baseUrl && (s.apiKey || s.model));

    const route = router
      ? router.resolveComputeRoute(cfg, { localReady, lanReady, cloudReady })
      : { tier: localReady ? 'local' : 'cloud' };

    if (route.tier === 'none') {
      throw new Error(route.reason || '尚未就绪推理模型，请先在「端侧模型」或「AI 设置」中配置。');
    }

    if (route.tier === 'lan' && cfg.lanUrl && window.mmtVoiceBridge && typeof window.mmtVoiceBridge.request === 'function') {
      const base = String(cfg.lanUrl).trim().replace(/\/+$/, '');
      const lanCheck = window.MmtAgentPhase4 && typeof window.MmtAgentPhase4.validateLanDesktopEndpoint === 'function'
        ? window.MmtAgentPhase4.validateLanDesktopEndpoint(base)
        : { ok: /^https?:\/\//i.test(base) };
      if (!lanCheck.ok) {
        if (cfg.routeMode === 'lan' || !cloudReady) {
          throw new Error('局域网桌面节点地址无效：' + (lanCheck.reason || base));
        }
      } else {
        const url = /\/chat\/completions$/i.test(base)
          ? base
          : (/\/v1$/i.test(base) ? (base + '/chat/completions') : (base + '/v1/chat/completions'));
        const r = await window.mmtVoiceBridge.request(url, {
          method: 'POST',
          timeoutMs: 90000,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: s.model || 'qwen2.5:7b',
            messages,
            temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.65,
          }),
        });
        if (r && r.status >= 200 && r.status < 300 && r.text) {
          let d = null;
          try { d = JSON.parse(r.text); } catch {}
          const txt = d?.choices?.[0]?.message?.content || d?.message?.content || '';
          if (txt) return { text: String(txt).trim(), routeTier: 'lan' };
        }
        if (cfg.routeMode === 'lan' || !cloudReady) {
          throw new Error('局域网桌面节点请求失败：' + (r?.error || ('HTTP ' + (r?.status || 0))));
        }
      }
    }

    if (route.tier === 'local' && localAI && typeof localAI.chat === 'function') {
      const targetModelId = cfg.activeLocalModelId || (localActiveSlot && localActiveSlot.modelId) || (localInstalled[0] && localInstalled[0].id) || s.model;
      if (localActiveSlot?.loaded || localInstalled.some((m) => m.id === targetModelId || m.path === targetModelId)) {
        const res = await localAI.chat({
          modelId: targetModelId,
          messages,
          temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.65,
          maxTokens: opts.maxTokens || 1024,
        });
        if (res && res.ok === false) throw new Error(res.error || '端侧模型生成失败');
        if (res && res.text) return { text: String(res.text).trim(), thinking: res.thinking || '', routeTier: 'local' };
      }
      if (cfg.routeMode === 'local' && !isOllamaUrl) {
        throw new Error('当前已锁定「仅端侧离线模型」，但尚未加载可用的本地模型。');
      }
    }

    if (ai && typeof ai.chatCompletionRich === 'function') {
      const res = await ai.chatCompletionRich(messages, opts.temperature, opts.overrideSettings);
      return { text: res.text, thinking: res.thinking || '', routeTier: isOllamaUrl ? 'local' : 'cloud' };
    }
    throw new Error('AI 扩展尚未初始化或未配置模型接口');
  }

  async function safeFetchPublicUrl(url) {
    const tools = getTools();
    if (tools) {
      const v = tools.validatePublicFetchUrl(url);
      if (!v.ok) return { ok: false, error: v.reason };
    }
    if (window.mmtAgent && typeof window.mmtAgent.fetchPublicUrl === 'function') {
      return await window.mmtAgent.fetchPublicUrl(url);
    }
    return { ok: false, error: '当前宿主未启用服务端公开链接抓取' };
  }

  // ── Styles (light + dark harmonious) ──
  function injectStyles() {
    if (document.getElementById('mmt-agent-css')) return;
    const st = document.createElement('style');
    st.id = 'mmt-agent-css';
    st.textContent = `
      .mmt-agent-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:11000;
        color:#fff;padding:10px 18px;border-radius:999px;font-size:13px;font-weight:500;
        box-shadow:0 8px 24px rgba(0,0,0,.22);max-width:88vw;text-align:center;}
      #mmt-agent-pill{height:34px;min-width:34px;padding:0 9px;border-radius:17px;border:1px solid #f0cfd8;
        background:#fff5f7;color:#d65571;font-size:13px;font-weight:700;cursor:pointer;flex:none;
        display:inline-flex;align-items:center;justify-content:center;gap:4px;transition:transform .12s,background .15s;}
      #mmt-agent-pill:active{transform:scale(.94);}
      .more-tile[data-action="agent_tools"] .more-tile-icon{background:#fdf0f6;}
      .more-tile[data-action="agent_tools"] .more-tile-icon svg{fill:#e56d84;}
      .mmt-agent-overlay{position:fixed;inset:0;background:rgba(26,20,28,.58);z-index:10050;
        display:flex;align-items:center;justify-content:center;padding:14px;backdrop-filter:blur(3px);}
      .mmt-agent-win{width:min(680px,100%);max-height:90vh;background:#fff;color:#2b2230;border-radius:16px;
        display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.28);}
      .mmt-agent-head{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;
        background:#e56d84;color:#fff;font-weight:700;font-size:15px;gap:10px;}
      .mmt-agent-close{width:28px;height:28px;border:none;border-radius:8px;background:rgba(255,255,255,.22);
        color:#fff;cursor:pointer;font-size:14px;}
      .mmt-agent-body{flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px;}
      .mmt-agent-tabs{display:flex;flex-wrap:wrap;gap:6px;}
      .mmt-agent-tab{border:1px solid #ead8df;background:#faf5f7;color:#4a3943;padding:6px 12px;border-radius:999px;
        font-size:12.5px;font-weight:600;cursor:pointer;}
      .mmt-agent-tab.active{background:#e56d84;border-color:#e56d84;color:#fff;}
      .mmt-agent-tab.roadmap{opacity:.68;background:#f4f4f6;}
      .mmt-agent-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:10px;}
      .mmt-tool-tile{border:1px solid #efe0e6;border-radius:12px;padding:12px;background:#fffafb;cursor:pointer;
        text-align:left;transition:transform .12s,border-color .15s;}
      .mmt-tool-tile:hover{border-color:#e56d84;transform:translateY(-1px);}
      .mmt-tool-tile .tt-badge{display:inline-block;font-size:10.5px;padding:2px 7px;border-radius:6px;
        background:#fde7ec;color:#c94f66;font-weight:600;margin-bottom:6px;}
      .mmt-tool-tile .tt-name{font-size:14px;font-weight:700;margin-bottom:4px;}
      .mmt-tool-tile .tt-desc{font-size:11.5px;color:#72646d;line-height:1.45;}
      .mmt-field{display:flex;flex-direction:column;gap:5px;}
      .mmt-field label{font-size:12px;font-weight:600;color:#624f5a;}
      .mmt-input,.mmt-select,.mmt-textarea{width:100%;box-sizing:border-box;border:1px solid #e4d2da;
        border-radius:10px;padding:8px 10px;font-size:13px;font-family:inherit;background:#fff;color:#2b2230;}
      .mmt-textarea{min-height:92px;resize:vertical;line-height:1.5;}
      .mmt-btn{border:none;border-radius:10px;padding:9px 14px;font-size:13px;font-weight:600;cursor:pointer;}
      .mmt-btn-primary{background:#e56d84;color:#fff;}
      .mmt-btn-secondary{background:#f5ecef;color:#4a3943;border:1px solid #e4d2da;}
      .mmt-btn-danger{background:#dc3545;color:#fff;}
      .mmt-btn:disabled{opacity:.55;cursor:not-allowed;}
      .mmt-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
      .mmt-card-inline{margin-top:8px;border:1px solid #ecd9e0;border-radius:12px;padding:10px 12px;
        background:#fffafb;font-size:12.5px;color:#2b2230;}
      .mmt-card-inline .ci-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;}
      .mmt-card-inline .ci-tag{font-size:11px;font-weight:700;color:#c94f66;background:#fde7ec;padding:2px 8px;border-radius:999px;}
      .mmt-risk-bar{height:8px;border-radius:999px;background:#ece7ea;overflow:hidden;margin:6px 0;}
      .mmt-risk-fill{height:100%;transition:width .25s ease;}
      .mmt-canvas-frame{width:100%;height:340px;border:1px solid #e4d2da;border-radius:10px;background:#fff;}
      .mmt-pre{background:#18181c;color:#f1f2f6;border-radius:10px;padding:10px;font-size:12px;overflow:auto;
        max-height:220px;margin:0;white-space:pre-wrap;word-break:break-word;}
      .mmt-model-card{border:1px solid #ece0e5;border-radius:12px;padding:11px 12px;display:flex;
        flex-direction:column;gap:7px;background:#fff;}
      .mmt-prog-track{height:6px;border-radius:999px;background:#f0e4e9;overflow:hidden;}
      .mmt-prog-fill{height:100%;background:#e56d84;width:0%;transition:width .15s linear;}

      html.mmt-dark #mmt-agent-pill{background:#2a252a;border-color:#443742;color:#f28aa0;}
      html.mmt-dark .mmt-agent-win{background:#1e1e24;color:#ececf2;}
      html.mmt-dark .mmt-agent-tab{background:#292932;border-color:#3a3a46;color:#d8d8e4;}
      html.mmt-dark .mmt-agent-tab.active{background:#c65d75;border-color:#c65d75;color:#fff;}
      html.mmt-dark .mmt-tool-tile{background:#25252d;border-color:#353542;color:#ececf2;}
      html.mmt-dark .mmt-tool-tile .tt-desc{color:#a8a8b8;}
      html.mmt-dark .mmt-input,html.mmt-dark .mmt-select,html.mmt-dark .mmt-textarea{background:#282832;border-color:#3f3f4e;color:#f0f0f6;}
      html.mmt-dark .mmt-btn-secondary{background:#2c2c36;border-color:#3f3f4e;color:#e5e5ef;}
      html.mmt-dark .mmt-card-inline{background:#262630;border-color:#3b3b49;color:#ececf2;}
      html.mmt-dark .mmt-model-card{background:#25252d;border-color:#383846;}
      html.mmt-dark .mmt-field label{color:#c9bac2;}
      .mmt-checkerboard{
        background-image:linear-gradient(45deg,#eee 25%,transparent 25%),
          linear-gradient(-45deg,#eee 25%,transparent 25%),
          linear-gradient(45deg,transparent 75%,#eee 75%),
          linear-gradient(-45deg,transparent 75%,#eee 75%);
        background-size:16px 16px;
        background-position:0 0,0 8px,8px -8px,-8px 0;
        background-color:#fff;
      }
      html.mmt-dark .mmt-checkerboard{
        background-image:linear-gradient(45deg,#2e2e38 25%,transparent 25%),
          linear-gradient(-45deg,#2e2e38 25%,transparent 25%),
          linear-gradient(45deg,transparent 75%,#2e2e38 75%),
          linear-gradient(-45deg,transparent 75%,#2e2e38 75%);
        background-color:#23232b;
      }
      .mmt-compare-stage{position:relative;width:100%;max-height:280px;border-radius:10px;overflow:hidden;
        border:1px solid #e4d2da;margin:6px 0;user-select:none;--pos:50%;}
      .mmt-compare-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;display:block;}
      .mmt-compare-before-layer{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--pos, 50%)) 0 0);}
      .mmt-compare-divider{position:absolute;top:0;bottom:0;left:var(--pos, 50%);width:2px;background:#e56d84;
        box-shadow:0 0 6px rgba(0,0,0,.45);transform:translateX(-1px);pointer-events:none;}
      .mmt-compare-divider::after{content:'⇄';position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);
        width:24px;height:24px;border-radius:999px;background:#e56d84;color:#fff;font-size:12px;
        display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.3);}
      .mmt-compare-label{position:absolute;top:6px;padding:2px 7px;border-radius:6px;font-size:10.5px;
        background:rgba(20,16,24,.68);color:#fff;pointer-events:none;z-index:2;}
      .mmt-compare-label.before{left:6px;}
      .mmt-compare-label.after{right:6px;}
      .mmt-compare-range{width:100%;accent-color:#e56d84;cursor:ew-resize;margin:2px 0 4px;}
      .mmt-brush-wrap{position:relative;border:1px solid #e4d2da;border-radius:10px;overflow:hidden;
        background:#141318;display:flex;align-items:center;justify-content:center;min-height:180px;max-height:360px;}
      .mmt-brush-wrap canvas{max-width:100%;max-height:360px;display:block;touch-action:none;cursor:crosshair;}
      .mmt-media-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:8px;}
      .mmt-media-tile{border:1px solid #ead8df;border-radius:10px;padding:6px;background:#fff;
        display:flex;flex-direction:column;gap:4px;font-size:11.5px;}
      html.mmt-dark .mmt-media-tile{background:#262630;border-color:#3b3b49;}
      .mmt-media-tile img{width:100%;height:90px;object-fit:cover;border-radius:7px;}
      .mmt-wave-bars{display:flex;align-items:flex-end;gap:2px;height:38px;padding:4px 6px;border-radius:8px;background:#fdf0f4;margin:6px 0;}
      html.mmt-dark .mmt-wave-bars{background:#1f1e26;}
      .mmt-wave-bar{flex:1;min-width:2px;background:#e56d84;border-radius:2px;opacity:.85;}
      .mmt-route-pill{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;padding:2px 7px;border-radius:6px;background:#eef5ff;color:#275dad;font-weight:600;}
      html.mmt-dark .mmt-route-pill{background:#243044;color:#93beff;}
      .mmt-gen-media{width:100%;max-height:290px;border-radius:10px;border:1px solid #e4d2da;margin:6px 0;display:block;object-fit:contain;background:#121118;}
      .mmt-sb-list{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:6px 0;}
      .mmt-sb-item{font-size:10.5px;padding:6px;border-radius:8px;border:1px solid #ead8df;background:#fff;line-height:1.35;}
      html.mmt-dark .mmt-sb-item{background:#202029;border-color:#3a3a48;}
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  // ── Overlay Helpers ──
  function createModal(id, title, page) {
    if (page) {
      const body = document.createElement('div');
      body.className = 'mmt-agent-body';
      page.appendChild(body);
      const hooks = [];
      page._onClose = fn => hooks.push(fn);
      page.onMoreLeave = () => {
        delete page._onClose;
        for (const fn of hooks) fn();
      };
      return page;
    }
    const prev = document.getElementById(id);
    if (prev) {
      if (typeof prev._close === 'function') prev._close();
      else prev.remove();
    }
    const ov = document.createElement('div');
    ov.id = id;
    ov.className = 'mmt-agent-overlay';
    ov.innerHTML = `
      <div class="mmt-agent-win" role="dialog" aria-modal="true">
        <div class="mmt-agent-head">
          <span>${escHtml(title)}</span>
          <button type="button" class="mmt-agent-close" aria-label="关闭">✕</button>
        </div>
        <div class="mmt-agent-body"></div>
      </div>`;
    const closeHooks = [];
    ov._onClose = (fn) => {
      if (typeof fn === 'function') closeHooks.push(fn);
    };
    ov._close = () => {
      if (ov._closed) return;
      ov._closed = true;
      while (closeHooks.length) {
        const fn = closeHooks.pop();
        try { fn(); } catch {}
      }
      ov.remove();
    };
    ov.querySelector('.mmt-agent-close').onclick = () => ov._close();
    ov.addEventListener('click', (e) => { if (e.target === ov) ov._close(); });
    if (!window.mmtSettings?.mountTool(ov, title)) document.body.appendChild(ov);
    return ov;
  }

  // ── 1. Model Hub & Compute Router Modal ──
  async function openModelHub() {
    const ov = createModal('mmt-modelhub-overlay', '端侧本地模型与算力路由');
    const body = ov.querySelector('.mmt-agent-body');
    const catalog = getCatalog();
    const localAI = window.mmtLocalAI;

    let caps = { platform: window.__MMT_ANDROID ? 'android' : (window.__MMT_IOS ? 'ios' : (window.__MMT_WEB ? 'web' : 'electron')), nativeRuntime: false, totalRamGB: 6, supportsDownload: false };
    let installed = [];
    let activeSlot = null;

    if (localAI && typeof localAI.capabilities === 'function') {
      try { caps = { ...caps, ...(await localAI.capabilities()) }; } catch {}
    }
    if (localAI && typeof localAI.listInstalled === 'function') {
      try { installed = (await localAI.listInstalled()) || []; } catch {}
    }
    if (localAI && typeof localAI.activeSlot === 'function') {
      try { activeSlot = await localAI.activeSlot(); } catch {}
    }

    const totalRam = Number(caps.totalRamGB) || 6;
    const models = catalog ? catalog.recommendModelsForRam(totalRam, null, { includeFuture: true }) : [];

    body.innerHTML = `
      <div class="mmt-card-inline">
        <div class="ci-head">
          <strong>当前宿主机推理能力：${escHtml(String(caps.platform || 'unknown').toUpperCase())}</strong>
          <span class="ci-tag">${caps.nativeRuntime ? '原生端侧引擎就绪' : '端侧回退/局域网模式'}</span>
        </div>
        <div style="font-size:12px;opacity:.85;">
          估算内存：约 ${totalRam.toFixed(1)} GB · 单槽并发保护：${activeSlot && activeSlot.loaded ? `已加载 <b>${escHtml(activeSlot.modelId)}</b>` : '空闲（未占用重型模型内存）'}
          ${caps.backendNote ? `<br>${escHtml(caps.backendNote)}` : ''}
        </div>
        ${activeSlot && activeSlot.loaded ? `<div class="mmt-row" style="margin-top:8px;"><button type="button" class="mmt-btn mmt-btn-danger" id="mmt-mh-unload">卸载模型释放内存</button></div>` : ''}
      </div>

      <div class="mmt-card-inline">
        <div class="ci-head"><strong>3 级算力路由与下载镜像</strong></div>
        <div class="mmt-row">
          <div class="mmt-field" style="flex:1;min-width:170px;">
            <label>算力优先级</label>
            <select class="mmt-select" id="mmt-mh-route">
              <option value="auto">自动（端侧优先 → 局域网 → 云端）</option>
              <option value="local">仅端侧离线模型</option>
              <option value="lan">局域网桌面算力节点</option>
              <option value="cloud">云端 API</option>
            </select>
          </div>
          <div class="mmt-field" style="flex:1;min-width:170px;">
            <label>下载镜像源（推荐国内魔搭）</label>
            <select class="mmt-select" id="mmt-mh-mirror">
              ${(catalog ? catalog.MIRROR_SOURCES : []).map((m) => `<option value="${escHtml(m.id)}">${escHtml(m.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="mmt-field" style="margin-top:8px;">
          <label>局域网桌面 ComfyUI / SD-WebUI / Ollama / OpenAI 地址（可选，如 http://192.168.1.10:8188）</label>
          <input type="text" class="mmt-input" id="mmt-mh-lan" placeholder="http://192.168.x.x:8188" value="${escHtml(cfg.lanUrl || '')}">
        </div>
        <div class="mmt-row" style="margin-top:8px;">
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-mh-save-route">保存路由配置</button>
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-mh-test-lan">测试局域网连通性</button>
          ${localAI && typeof localAI.importGguf === 'function' ? `<button type="button" class="mmt-btn mmt-btn-primary" id="mmt-mh-import">导入本地 .gguf 文件</button>` : ''}
        </div>
        <div id="mmt-mh-lan-status" style="font-size:11.5px;margin-top:6px;opacity:.8;"></div>
      </div>

      <div class="mmt-field">
        <label>精选开源模型库（按 ${totalRam.toFixed(0)}GB 内存适配排序）</label>
      </div>
      <div id="mmt-mh-list" style="display:flex;flex-direction:column;gap:8px;"></div>
    `;

    const routeSel = body.querySelector('#mmt-mh-route');
    const mirrorSel = body.querySelector('#mmt-mh-mirror');
    const lanInput = body.querySelector('#mmt-mh-lan');
    routeSel.value = cfg.routeMode || 'auto';
    mirrorSel.value = cfg.mirror || 'modelscope';

    body.querySelector('#mmt-mh-save-route').onclick = () => {
      cfg.routeMode = routeSel.value;
      cfg.mirror = mirrorSel.value;
      cfg.lanUrl = lanInput.value.trim();
      saveCfg();
      toast('已保存算力路由与镜像配置', true);
    };

    const lanStatusEl = body.querySelector('#mmt-mh-lan-status');
    const testLanBtn = body.querySelector('#mmt-mh-test-lan');
    if (testLanBtn) {
      testLanBtn.onclick = async () => {
        const raw = lanInput.value.trim();
        const p4 = window.MmtAgentPhase4;
        const v = p4 && typeof p4.validateLanDesktopEndpoint === 'function'
          ? p4.validateLanDesktopEndpoint(raw)
          : { ok: /^https?:\/\//i.test(raw), url: raw };
        if (!v.ok) {
          lanStatusEl.textContent = `拦截无效地址：${v.reason || '格式错误'}`;
          lanStatusEl.style.color = '#dc3545';
          return;
        }
        if (!window.mmtAgent || typeof window.mmtAgent.lanCreativeRequest !== 'function') {
          lanStatusEl.textContent = '地址格式合法，当前桥接未提供探测通道。';
          return;
        }
        testLanBtn.disabled = true;
        lanStatusEl.style.color = '';
        lanStatusEl.textContent = `正在探测 ${v.url} …`;
        try {
          const probe = await window.mmtAgent.lanCreativeRequest({ url: `${v.url}/v1/models`, method: 'GET' });
          if (probe && (probe.ok || probe.status === 404)) {
            lanStatusEl.textContent = `连通成功 (${v.url} · HTTP ${probe.status})，可用于局域网创作协同`;
            lanStatusEl.style.color = '#12b76a';
          } else {
            lanStatusEl.textContent = `未连通 (${(probe && probe.error) || ('HTTP ' + (probe && probe.status || 0))})，自动模式下将无缝回退手机端侧引擎`;
            lanStatusEl.style.color = '#f79009';
          }
        } catch (err) {
          lanStatusEl.textContent = `探测失败：${(err && err.message) || err}`;
          lanStatusEl.style.color = '#f79009';
        } finally {
          testLanBtn.disabled = false;
        }
      };
    }

    const unloadBtn = body.querySelector('#mmt-mh-unload');
    if (unloadBtn && localAI) {
      unloadBtn.onclick = async () => {
        await localAI.unload();
        toast('已卸载端侧模型并释放内存', true);
        openModelHub();
      };
    }

    const importBtn = body.querySelector('#mmt-mh-import');
    if (importBtn && localAI) {
      importBtn.onclick = async () => {
        try {
          const r = await localAI.importGguf();
          if (r && r.ok) {
            toast('已导入本地模型：' + (r.modelId || r.name || 'GGUF'), true);
            openModelHub();
          } else if (r && !r.canceled) {
            toast('导入失败：' + (r.error || '请确认选择有效的 .gguf 文件'), false);
          }
        } catch (err) {
          toast('导入异常：' + String(err && err.message || err), false);
        }
      };
    }

    const listEl = body.querySelector('#mmt-mh-list');
    const instMap = new Map((installed || []).map((m) => [String(m.id), m]));

    // Render custom imported models not in curated catalog
    for (const inst of (installed || [])) {
      if (!models.some((m) => m.id === inst.id)) {
        models.unshift({
          id: inst.id,
          name: inst.name || inst.id,
          family: 'Local Import',
          category: 'llm',
          phase: 1,
          quant: 'GGUF',
          sizeMB: Math.round((inst.sizeBytes || 0) / (1024 * 1024)),
          minRamGB: 4,
          license: 'Local',
          description: '用户从本机存储导入的 GGUF 模型。',
          fitsRam: true,
        });
      }
    }

    listEl.innerHTML = models.map((m) => {
      const hit = instMap.get(m.id);
      const isFuture = m.phase > 1 && m.phase < 5 && !hit;
      const isActive = activeSlot && activeSlot.modelId === m.id;
      const badge = m.phase >= 2
        ? `Phase ${m.phase} 专项权重`
        : (hit ? (isActive ? '已加载 · 使用中' : '已下载就绪') : (m.fitsRam ? '适配本机内存' : `需 ${m.minRamGB}GB+ 内存`));
      return `
        <div class="mmt-model-card" data-mid="${escHtml(m.id)}">
          <div class="mmt-row" style="justify-content:space-between;">
            <strong>${escHtml(m.name)}</strong>
            <span class="ci-tag">${escHtml(badge)} · ${m.sizeMB}MB · ${escHtml(m.license)}</span>
          </div>
          <div style="font-size:12px;opacity:.85;">${escHtml(m.description)}</div>
          <div class="mmt-prog-track mmt-mh-prog" style="display:none;"><div class="mmt-prog-fill"></div></div>
          <div class="mmt-row mmt-mh-actions">
            ${isFuture ? `<span style="font-size:11.5px;opacity:.75;">已支持端侧合成算法及局域网桌面协同；可选用同类开放权重加速</span>` : (
              hit ? `
                ${localAI && typeof localAI.load === 'function' ? `<button type="button" class="mmt-btn mmt-btn-primary mmt-mh-load">${isActive ? '重新加载' : '加载并设为对话模型'}</button>` : ''}
                ${localAI && typeof localAI.deleteModel === 'function' ? `<button type="button" class="mmt-btn mmt-btn-secondary mmt-mh-del">删除文件</button>` : ''}
              ` : `
                ${(localAI && typeof localAI.download === 'function' && caps.supportsDownload)
                  ? `<button type="button" class="mmt-btn mmt-btn-primary mmt-mh-dl">从 ${escHtml(cfg.mirror || 'modelscope')} 下载</button>`
                  : `<span style="font-size:11.5px;opacity:.75;">当前宿主机请使用 Ollama 拉取或在 Android/iOS 原生壳内下载 GGUF</span>`
                }
              `
            )}
          </div>
        </div>
      `;
    }).join('');

    const offEvent = localAI && typeof localAI.onEvent === 'function'
      ? localAI.onEvent((ev) => {
          if (!ev || !ev.modelId) return;
          const card = listEl.querySelector(`.mmt-model-card[data-mid="${CSS.escape(ev.modelId)}"]`);
          if (!card) return;
          const track = card.querySelector('.mmt-mh-prog');
          const fill = card.querySelector('.mmt-prog-fill');
          if (ev.type === 'download_progress' && track && fill) {
            track.style.display = 'block';
            fill.style.width = `${Math.max(0, Math.min(100, Number(ev.percent) || 0))}%`;
          }
        })
      : null;

    if (offEvent) {
      ov._onClose(offEvent);
    }

    listEl.querySelectorAll('.mmt-mh-dl').forEach((btn) => {
      btn.onclick = async () => {
        const card = btn.closest('.mmt-model-card');
        const mid = card && card.dataset.mid;
        const m = catalog && catalog.getModelById(mid);
        if (!m || !localAI) return;
        const urls = catalog.resolveDownloadUrls(m, mirrorSel.value || cfg.mirror);
        btn.disabled = true;
        btn.textContent = '下载中…';
        try {
          const res = await localAI.download({ modelId: m.id, name: m.name, urls, sha256: m.sha256 || '' });
          if (res && res.ok) {
            toast(`下载完成并通过校验：${m.name}`, true);
            openModelHub();
          } else {
            btn.disabled = false;
            btn.textContent = '重试下载';
            toast('下载未完成：' + ((res && res.error) || '未知错误'), false);
          }
        } catch (err) {
          btn.disabled = false;
          btn.textContent = '重试下载';
          toast('下载出错：' + String(err && err.message || err), false);
        }
      };
    });

    listEl.querySelectorAll('.mmt-mh-load').forEach((btn) => {
      btn.onclick = async () => {
        const mid = btn.closest('.mmt-model-card')?.dataset.mid;
        if (!mid || !localAI) return;
        btn.disabled = true;
        btn.textContent = '加载中…';
        try {
          const r = await localAI.load(mid);
          if (r && r.ok) {
            cfg.activeLocalModelId = mid;
            saveCfg();
            if (window.mmtAi && typeof window.mmtAi.useLocalDeviceModel === 'function') {
              window.mmtAi.useLocalDeviceModel(mid);
            }
            toast(`已加载端侧模型：${mid}`, true);
            openModelHub();
          } else {
            btn.disabled = false;
            btn.textContent = '加载失败';
            toast('加载失败：' + ((r && r.error) || '未内置 native engine'), false);
          }
        } catch (err) {
          btn.disabled = false;
          btn.textContent = '加载并设为对话模型';
          toast('加载异常：' + String(err && err.message || err), false);
        }
      };
    });

    listEl.querySelectorAll('.mmt-mh-del').forEach((btn) => {
      btn.onclick = async () => {
        const mid = btn.closest('.mmt-model-card')?.dataset.mid;
        if (!mid || !localAI) return;
        await localAI.deleteModel(mid);
        if (cfg.activeLocalModelId === mid) {
          cfg.activeLocalModelId = '';
          saveCfg();
        }
        toast(`已删除模型：${mid}`, true);
        openModelHub();
      };
    });
  }

  // ── 2. Quick Chat (立即聊天) Modal ──
  function openQuickChat() {
    const ov = createModal('mmt-quickchat-overlay', '立即聊天（随身快捷对话）');
    const body = ov.querySelector('.mmt-agent-body');
    const stuList = (typeof window.__mmtStudentList === 'function' ? window.__mmtStudentList() : []) || [];
    const curStu = getActiveStudentInfo();
    const ephemHistory = [];

    body.innerHTML = `
      <div class="mmt-row">
        <div class="mmt-field" style="flex:1;">
          <label>选择对话角色（保留人设）</label>
          <select class="mmt-select" id="mmt-qc-stu">
            ${stuList.map((s) => `<option value="${escHtml(s.id)}">${escHtml(s.name || s.nameCn || ('#' + s.id))}</option>`).join('')}
            <option value="__ephem__">✨ 临时通用助理（未添加学生也可用）</option>
          </select>
        </div>
      </div>
      <div id="mmt-qc-log" style="flex:1;min-height:220px;max-height:42vh;overflow-y:auto;border:1px solid #ead8df;border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:12px;opacity:.7;text-align:center;">可直接发起端侧/云端对话，也可一键写入对应学生的 MomoTalk 会话中。</div>
      </div>
      <div class="mmt-row">
        <textarea class="mmt-textarea" id="mmt-qc-input" style="min-height:56px;flex:1;" placeholder="输入消息或 /translate /scam /code 指令…"></textarea>
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-qc-send">发送</button>
      </div>
      <div class="mmt-row" style="justify-content:space-between;">
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-qc-sync">同步到正式学生聊天记录</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-qc-clear">清空本页</button>
      </div>
    `;

    const sel = body.querySelector('#mmt-qc-stu');
    const log = body.querySelector('#mmt-qc-log');
    const inp = body.querySelector('#mmt-qc-input');
    const sendBtn = body.querySelector('#mmt-qc-send');
    if (curStu.chatId != null && [...sel.options].some((o) => o.value === String(curStu.chatId))) {
      sel.value = String(curStu.chatId);
    }

    function appendBubble(role, text) {
      const div = document.createElement('div');
      div.style.cssText = `padding:8px 11px;border-radius:10px;max-width:86%;white-space:pre-wrap;font-size:13px;line-height:1.5;align-self:${role === 'user' ? 'flex-end' : 'flex-start'};background:${role === 'user' ? '#e56d84' : 'rgba(128,128,140,.14)'};color:${role === 'user' ? '#fff' : 'inherit'};`;
      div.textContent = text;
      log.appendChild(div);
      log.scrollTop = log.scrollHeight;
    }

    async function doSend() {
      const txt = inp.value.trim();
      if (!txt) return;
      inp.value = '';
      appendBubble('user', txt);
      ephemHistory.push({ role: 'user', text: txt });
      sendBtn.disabled = true;
      try {
        const chosen = sel.value === '__ephem__'
          ? { name: 'MomoTalk 助理', persona: '你是温柔高效的智能助手，称呼用户为“老师”，回答简洁实用。', extra: '', memory: '' }
          : getActiveStudentInfo(sel.value);
        const tools = getTools();
        const intent = tools ? tools.detectNaturalToolIntent(txt) : null;
        let replyText = '';
        if (intent && getRouter()) {
          const card = await getRouter().runToolWithPersona({
            toolId: intent.toolId,
            params: intent.params,
            inputText: intent.inputText,
            student: chosen,
            completeFn: invokeCompletion,
            urlFetchFn: safeFetchPublicUrl,
          });
          replyText = card.summary;
          if (chosen.chatId != null) saveCardRecord(chosen.chatId, replyText, card);
        } else {
          const msgs = [
            { role: 'system', content: chosen.persona + (chosen.extra ? ('\n' + chosen.extra) : '') },
            ...ephemHistory.slice(-12).map((h) => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.text })),
          ];
          const res = await invokeCompletion(msgs, { temperature: 0.75 });
          replyText = res.text;
        }
        ephemHistory.push({ role: 'assistant', text: replyText });
        appendBubble('assistant', replyText);
      } catch (err) {
        appendBubble('assistant', '⚠️ ' + String(err && err.message || err));
      } finally {
        sendBtn.disabled = false;
      }
    }

    sendBtn.onclick = doSend;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); }
    });
    body.querySelector('#mmt-qc-clear').onclick = () => {
      ephemHistory.length = 0;
      log.innerHTML = '';
    };
    body.querySelector('#mmt-qc-sync').onclick = () => {
      if (sel.value === '__ephem__' || !ephemHistory.length) {
        toast('请先选择已添加的学生并发起对话后再同步', false);
        return;
      }
      const st = window.__mmtChatState && window.__mmtChatState(sel.value);
      if (!st || typeof st.pushStudent !== 'function') {
        toast('无法获取该学生会话对象', false);
        return;
      }
      const assistantMsgs = ephemHistory.filter((h) => h.role === 'assistant');
      for (const m of assistantMsgs) st.pushStudent(m.text, sel.value);
      toast(`已将 ${assistantMsgs.length} 条回复同步至 ${st.name || '学生'} 会话`, true);
    };
  }

  // ── 3. CodeCanvas Sandbox Modal (iframe sandbox="allow-scripts" + Pyodide Worker) ──
  let pyWorker = null;
  let pyWorkerReady = false;
  function resetPyWorker() {
    if (pyWorker) {
      try { pyWorker.terminate(); } catch {}
      pyWorker = null;
      pyWorkerReady = false;
    }
  }

  function buildSandboxedHtmlDoc(rawHtml) {
    const captureBridge = `<script>
      (function(){
        var post=function(kind,args){try{parent.postMessage({__mmtCodeCanvas:true,kind:kind,text:[].slice.call(args).map(function(x){try{return typeof x==='object'?JSON.stringify(x):String(x);}catch(e){return String(x);}}).join(' ')},'*');}catch(e){}};
        var ol=console.log,oe=console.error;
        console.log=function(){post('log',arguments);if(ol)ol.apply(console,arguments);};
        console.error=function(){post('error',arguments);if(oe)oe.apply(console,arguments);};
        window.onerror=function(m,s,l){post('error',[m+' (line '+l+')']);};
      })();
    <\/script>`;
    const doc = String(rawHtml || '');
    if (/<head[\s>]/i.test(doc)) return doc.replace(/<head([^>]*)>/i, `<head$1>${captureBridge}`);
    if (/<html[\s>]/i.test(doc)) return doc.replace(/<html([^>]*)>/i, `<html$1><head>${captureBridge}</head>`);
    return `<!DOCTYPE html><html><head><meta charset="utf-8">${captureBridge}</head><body>${doc}</body></html>`;
  }

  function openCodeCanvas(initialSpec = {}) {
    const ov = createModal('mmt-codecanvas-overlay', 'CodeCanvas 安全代码沙盒');
    const body = ov.querySelector('.mmt-agent-body');
    const initLang = initialSpec.language === 'python' || (initialSpec.pythonCode && !initialSpec.runnableHtml) ? 'python' : 'html';
    const initCode = initLang === 'python'
      ? (initialSpec.pythonCode || 'import math\nfor i in range(1, 6):\n    print(f"Sensei step {i}: sqrt={math.sqrt(i):.3f}")')
      : (initialSpec.runnableHtml || '<!DOCTYPE html><html><body style="font-family:sans-serif;padding:24px;text-align:center;">\n  <h2 style="color:#e56d84;">MomoTalk CodeCanvas</h2>\n  <button onclick="this.nextElementSibling.textContent=\'计数器：\'+(++window.n||(window.n=1))">点我测试交互</button>\n  <p>点击按钮测试安全沙盒</p>\n</body></html>');

    body.innerHTML = `
      <div class="mmt-row" style="justify-content:space-between;">
        <div class="mmt-agent-tabs">
          <button type="button" class="mmt-agent-tab ${initLang === 'html' ? 'active' : ''}" data-lang="html">HTML / CSS / JS 预览</button>
          <button type="button" class="mmt-agent-tab ${initLang === 'python' ? 'active' : ''}" data-lang="python">Python (Pyodide WASM)</button>
        </div>
        <div class="mmt-row">
          <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-cc-run">▶ 运行</button>
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-cc-stop">重置沙盒</button>
        </div>
      </div>
      <div class="mmt-field">
        <label>AI 生成代码或源码编辑区（如需由学生生成，请在聊天或下方输入需求）</label>
        <div class="mmt-row">
          <input type="text" class="mmt-input" id="mmt-cc-prompt" style="flex:1;" placeholder="让当前学生写一个可运行的小工具或 Python 脚本…">
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-cc-gen">AI 生成</button>
        </div>
        <textarea class="mmt-textarea" id="mmt-cc-code" style="min-height:150px;font-family:monospace;">${escHtml(initCode)}</textarea>
      </div>
      <div id="mmt-cc-stage"></div>
      <pre class="mmt-pre" id="mmt-cc-console">沙盒日志已就绪（iframe strictly sandbox="allow-scripts"，已隔离本地存储与宿主权限）。</pre>
    `;

    let curLang = initLang;
    const codeTa = body.querySelector('#mmt-cc-code');
    const stage = body.querySelector('#mmt-cc-stage');
    const conEl = body.querySelector('#mmt-cc-console');
    let savedHtml = initLang === 'html' ? initCode : '';
    let savedPy = initLang === 'python' ? initCode : 'print("Hello Sensei from Pyodide!")';
    let activeIframe = null;
    const appendConsoleLine = (line) => {
      const next = `${conEl.textContent}\n${line}`;
      conEl.textContent = next.length > 32768 ? next.slice(-32768) : next;
      conEl.scrollTop = conEl.scrollHeight;
    };

    const logListener = (ev) => {
      if (!ev || !ev.data || ev.data.__mmtCodeCanvas !== true) return;
      if (!activeIframe || ev.source !== activeIframe.contentWindow) return;
      appendConsoleLine(`[${ev.data.kind}] ${ev.data.text}`);
    };
    window.addEventListener('message', logListener);
    ov._onClose(() => {
      window.removeEventListener('message', logListener);
      activeIframe = null;
      resetPyWorker();
    });

    body.querySelectorAll('.mmt-agent-tab[data-lang]').forEach((tab) => {
      tab.onclick = () => {
        if (curLang === 'html') savedHtml = codeTa.value;
        else savedPy = codeTa.value;
        curLang = tab.dataset.lang;
        body.querySelectorAll('.mmt-agent-tab[data-lang]').forEach((t) => t.classList.toggle('active', t === tab));
        codeTa.value = curLang === 'html' ? savedHtml : savedPy;
        if (curLang === 'html') runCurrent();
        else stage.innerHTML = '<div style="font-size:12px;opacity:.75;">点击「▶ 运行」将在独立 Web Worker 中加载 Pyodide WASM 并执行 Python。</div>';
      };
    });

    function safePyodideCdn(rawCdn) {
      const fallback = String(DEFAULT_CFG.pyodideCdn).replace(/\/+$/, '');
      try {
        const u = new URL(String(rawCdn || fallback).trim());
        if (u.protocol !== 'https:') return fallback;
        return u.href.replace(/\/+$/, '');
      } catch {
        return fallback;
      }
    }

    function runPyodide(pyCode) {
      stage.innerHTML = '';
      activeIframe = null;
      conEl.textContent = '正在启动 Python (Pyodide WASM) 沙盒 Worker…';
      if (!pyWorker) {
        const cdn = safePyodideCdn(cfg.pyodideCdn);
        const pyodideScriptUrl = JSON.stringify(cdn + '/pyodide.js');
        const pyodideIndexUrl = JSON.stringify(cdn + '/');
        const workerSrc = `
          let pyodideReadyPromise = null;
          self.onmessage = async (e) => {
            const msg = e.data || {};
            try {
              if (!pyodideReadyPromise) {
                importScripts(${pyodideScriptUrl});
                pyodideReadyPromise = loadPyodide({ indexURL: ${pyodideIndexUrl} });
              }
              const pyodide = await pyodideReadyPromise;
              pyodide.setStdout({ batched: (s) => self.postMessage({ type: 'stdout', text: s }) });
              pyodide.setStderr({ batched: (s) => self.postMessage({ type: 'stderr', text: s }) });
              const result = await pyodide.runPythonAsync(String(msg.code || ''));
              self.postMessage({ type: 'done', result: result == null ? '' : String(result) });
            } catch (err) {
              self.postMessage({ type: 'error', text: String(err && err.message || err) });
            }
          };
        `;
        const blobUrl = URL.createObjectURL(new Blob([workerSrc], { type: 'application/javascript' }));
        pyWorker = new Worker(blobUrl);
        URL.revokeObjectURL(blobUrl);
      }
      pyWorker.onerror = (err) => {
        appendConsoleLine(`[worker error] ${String((err && err.message) || 'Worker 异常终止')}`);
        resetPyWorker();
      };
      pyWorker.onmessage = (e) => {
        const d = e.data || {};
        if (d.type === 'stdout' || d.type === 'stderr') {
          appendConsoleLine(`[${d.type}] ${d.text}`);
        } else if (d.type === 'done') {
          pyWorkerReady = true;
          if (d.result) appendConsoleLine(`=> ${d.result}`);
          appendConsoleLine('[完成]');
        } else if (d.type === 'error') {
          appendConsoleLine(`[error] ${d.text}\n提示：若当前离线且未缓存 Pyodide，可联网后重试或更换 Pyodide 镜像路径。`);
        }
      };
      pyWorker.postMessage({ code: pyCode });
    }

    function runCurrent() {
      if (curLang === 'html') {
        conEl.textContent = '正在渲染 HTML/CSS/JS（sandbox="allow-scripts" 已隔离）…';
        stage.innerHTML = '';
        const iframe = document.createElement('iframe');
        iframe.className = 'mmt-canvas-frame';
        // Strict origin isolation via allow-scripts only (never share same-origin with host)
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.setAttribute('referrerpolicy', 'no-referrer');
        iframe.srcdoc = buildSandboxedHtmlDoc(codeTa.value);
        activeIframe = iframe;
        stage.appendChild(iframe);
      } else {
        runPyodide(codeTa.value);
      }
    }

    body.querySelector('#mmt-cc-run').onclick = runCurrent;
    body.querySelector('#mmt-cc-stop').onclick = () => {
      resetPyWorker();
      stage.innerHTML = '';
      conEl.textContent = '沙盒已重置并终止后台 Worker。';
    };

    body.querySelector('#mmt-cc-gen').onclick = async () => {
      const promptTxt = body.querySelector('#mmt-cc-prompt').value.trim();
      if (!promptTxt) { toast('请先输入想生成的代码需求', false); return; }
      const genBtn = body.querySelector('#mmt-cc-gen');
      genBtn.disabled = true;
      genBtn.textContent = '生成中…';
      try {
        const stu = getActiveStudentInfo();
        const card = await getRouter().runToolWithPersona({
          toolId: 'code_sandbox',
          params: { language: curLang },
          inputText: promptTxt,
          student: stu,
          completeFn: invokeCompletion,
        });
        if (curLang === 'python' && card.codeArtifacts?.pythonCode) {
          codeTa.value = card.codeArtifacts.pythonCode;
        } else if (card.codeArtifacts?.runnableHtml) {
          codeTa.value = card.codeArtifacts.runnableHtml;
        } else if (card.codeArtifacts?.blocks?.[0]?.code) {
          codeTa.value = card.codeArtifacts.blocks[0].code;
        }
        runCurrent();
        if (card.studentNote) toast(`${stu.name}：${card.studentNote.slice(0, 48)}`, true);
      } catch (err) {
        toast('生成失败：' + String(err && err.message || err), false);
      } finally {
        genBtn.disabled = false;
        genBtn.textContent = 'AI 生成';
      }
    };

    if (initLang === 'html') runCurrent();
  }

  // ── 4. Custom AI (PCTF Workshop) Modal ──
  function openPctfWorkshop(prefill = {}) {
    const ov = createModal('mmt-pctf-overlay', '自定义 AI 学生工坊（PCTF 结构化构建）');
    const body = ov.querySelector('.mmt-agent-body');
    const tools = getTools();

    const PRESETS = {
      tutor: {
        name: '数理小助教',
        persona: '你是温柔细致、擅长启发式教学的学院技术部学姐，从不直接抛答案。',
        context: '在 MomoTalk 中协助老师整理学习笔记、推导数学与编程逻辑，称呼用户为“老师”。',
        task: '将复杂概念拆成 3 个清晰步骤讲解，并主动追问老师是否需要实战示例。',
        format: '每段不超过 3 句话，关键术语用重点标注。',
      },
      translator: {
        name: '三语译官·小栞',
        persona: '你是严谨又带点书卷气的图书委员，精通中日英三语地道表达。',
        context: '专注信达雅翻译与语义差异解析。',
        task: '收到外文或中文句子后先给出准确译文，再用一句话提示语境注意事项。',
        format: '译文分段清晰，附简短双语注释。',
      },
      guardian: {
        name: '风纪防诈顾问',
        persona: '你是警觉性极强、认真守护老师财产安全的风纪干部。',
        context: '擅长识别电信诈骗、冒充客服、钓鱼链接与验证码套取话术。',
        task: '收到可疑消息后立即按风险等级研判并指出话术破绽。',
        format: '先给结论与风险分，再分点列出防骗行动清单。',
      },
    };

    body.innerHTML = `
      <div class="mmt-row">
        <span style="font-size:12px;font-weight:600;">快速模板：</span>
        <button type="button" class="mmt-btn mmt-btn-secondary" data-preset="tutor">技术助教</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" data-preset="translator">三语译官</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" data-preset="guardian">防诈顾问</button>
      </div>
      <div class="mmt-field"><label>学生显示名 (Name)</label><input type="text" class="mmt-input" id="pctf-name" maxlength="20" value="${escHtml(prefill.name || '')}" placeholder="例如：小栞 / 技术助教"></div>
      <div class="mmt-field"><label>P · 角色身份与性格 (Persona)</label><textarea class="mmt-textarea" id="pctf-p" style="min-height:60px;" placeholder="性格、口癖、背景、与老师的关系…">${escHtml(prefill.persona || '')}</textarea></div>
      <div class="mmt-field"><label>C · 背景与边界条件 (Context)</label><textarea class="mmt-textarea" id="pctf-c" style="min-height:54px;" placeholder="所处场景、禁止出戏规则、安全边界…">${escHtml(prefill.context || '')}</textarea></div>
      <div class="mmt-field"><label>T · 核心任务与专长 (Task)</label><textarea class="mmt-textarea" id="pctf-t" style="min-height:54px;" placeholder="擅长帮你写作、翻译、编程、陪伴还是日程整理…">${escHtml(prefill.task || '')}</textarea></div>
      <div class="mmt-field"><label>F · 回复格式与口吻 (Format)</label><textarea class="mmt-textarea" id="pctf-f" style="min-height:54px;" placeholder="字数长度、称呼方式、输出结构…">${escHtml(prefill.format || '')}</textarea></div>
      <div class="mmt-field"><label>编译后的系统提示词预览</label><pre class="mmt-pre" id="pctf-preview" style="max-height:110px;"></pre></div>
      <div class="mmt-row" style="justify-content:flex-end;">
        <button type="button" class="mmt-btn mmt-btn-secondary" id="pctf-ai-fill">✨ AI 帮我补全润色</button>
        <button type="button" class="mmt-btn mmt-btn-primary" id="pctf-create">创建为自定义学生并立即绑定人设</button>
      </div>
    `;

    const fName = body.querySelector('#pctf-name');
    const fP = body.querySelector('#pctf-p');
    const fC = body.querySelector('#pctf-c');
    const fT = body.querySelector('#pctf-t');
    const fF = body.querySelector('#pctf-f');
    const prev = body.querySelector('#pctf-preview');

    function updatePreview() {
      const prompt = tools
        ? tools.buildPctfPrompt({ name: fName.value, persona: fP.value, context: fC.value, task: fT.value, format: fF.value })
        : `${fName.value}: ${fP.value}\n${fC.value}\n${fT.value}\n${fF.value}`;
      prev.textContent = prompt;
      return prompt;
    }
    [fName, fP, fC, fT, fF].forEach((el) => el.addEventListener('input', updatePreview));
    updatePreview();

    body.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.onclick = () => {
        const p = PRESETS[btn.dataset.preset];
        if (!p) return;
        fName.value = p.name; fP.value = p.persona; fC.value = p.context; fT.value = p.task; fF.value = p.format;
        updatePreview();
      };
    });

    body.querySelector('#pctf-ai-fill').onclick = async () => {
      const btn = body.querySelector('#pctf-ai-fill');
      btn.disabled = true;
      btn.textContent = '补全中…';
      try {
        const stu = getActiveStudentInfo();
        const card = await getRouter().runToolWithPersona({
          toolId: 'custom_ai_persona',
          inputText: `角色名：${fName.value || '未命名'}\nP:${fP.value}\nC:${fC.value}\nT:${fT.value}\nF:${fF.value}`,
          student: stu,
          completeFn: invokeCompletion,
        });
        if (card.pctf) {
          if (card.pctf.name && !fName.value.trim()) fName.value = card.pctf.name;
          if (card.pctf.persona) fP.value = card.pctf.persona;
          if (card.pctf.context) fC.value = card.pctf.context;
          if (card.pctf.task) fT.value = card.pctf.task;
          if (card.pctf.format) fF.value = card.pctf.format;
          updatePreview();
          toast('已完成 PCTF 结构润色', true);
        } else {
          toast('AI 返回非标准结构，请手动微调预览', false);
        }
      } catch (err) {
        toast('AI 补全失败：' + String(err && err.message || err), false);
      } finally {
        btn.disabled = false;
        btn.textContent = '✨ AI 帮我补全润色';
      }
    };

    body.querySelector('#pctf-create').onclick = () => {
      const name = fName.value.trim();
      if (!name) { toast('请填写学生显示名', false); return; }
      const compiled = updatePreview();
      try {
        const pctfList = JSON.parse(localStorage.getItem(PCTF_KEY) || '[]');
        pctfList.push({ name, persona: fP.value, context: fC.value, task: fT.value, format: fF.value, compiled, createdAt: Date.now() });
        localStorage.setItem(PCTF_KEY, JSON.stringify(pctfList.slice(-50)));
      } catch {}

      let createdChatId = null;
      const beforeIds = new Set((typeof window.__mmtStudentList === 'function' ? window.__mmtStudentList() : []).map((s) => String(s.id)));
      const nameInput = document.getElementById('custom-student-name');
      if (nameInput && typeof window.addCustomStudent === 'function') {
        nameInput.value = name;
        window.addCustomStudent();
        const after = (typeof window.__mmtStudentList === 'function' ? window.__mmtStudentList() : []);
        const added = after.find((s) => !beforeIds.has(String(s.id))) || after.find((s) => s.name === name);
        if (added) createdChatId = added.id;
      }

      if (createdChatId != null && window.mmtAi && typeof window.mmtAi.setCustomPersona === 'function') {
        window.mmtAi.setCustomPersona(createdChatId, compiled);
      } else {
        try {
          const map = JSON.parse(localStorage.getItem('mmt_ai_persona_v1') || '{}');
          map[String(createdChatId != null ? createdChatId : name)] = compiled;
          localStorage.setItem('mmt_ai_persona_v1', JSON.stringify(map));
        } catch {}
      }

      toast(`已创建自定义 AI 学生「${name}」并注入 PCTF 人设！`, true);
      ov.remove();
      if (createdChatId != null && typeof window.openChat === 'function') {
        try { window.openChat(createdChatId); } catch {}
      }
    };
  }

  // ── 5. Tool Modal (Writing Aid / Translator / Scam Detector + Registered Phase 2/3 Tools) ──
  const externalToolHandlers = new Map();
  const inChatToolHandlers = new Map();
  function registerToolHandler(toolId, openFn) {
    if (toolId && typeof openFn === 'function') externalToolHandlers.set(String(toolId), openFn);
  }
  function registerInChatToolHandler(toolId, asyncFn) {
    if (toolId && typeof asyncFn === 'function') inChatToolHandlers.set(String(toolId), asyncFn);
  }

  function openToolModal(toolId, initialSpec) {
    if (externalToolHandlers.has(toolId)) {
      externalToolHandlers.get(toolId)(initialSpec);
      return;
    }
    if (toolId === 'code_sandbox') { openCodeCanvas(initialSpec); return; }
    if (toolId === 'custom_ai_persona') { openPctfWorkshop(initialSpec); return; }
    if (toolId === 'quick_chat') { openQuickChat(); return; }
    if (toolId === 'model_hub') { openModelHub(); return; }

    const tools = getTools();
    const meta = (tools?.PHASE1_TOOLS || []).find((t) => t.id === toolId) || { id: toolId, name: toolId };
    const ov = createModal(`mmt-tool-${toolId}`, `${meta.name} · 学生人设协同`);
    const body = ov.querySelector('.mmt-agent-body');
    const stu = getActiveStudentInfo();

    let paramsHtml = '';
    if (toolId === 'writing_aid') {
      paramsHtml = `
        <div class="mmt-row">
          <div class="mmt-field" style="flex:1;"><label>处理方式</label>
            <select class="mmt-select" id="mmt-tp-action">
              ${meta.actions.map((x) => `<option value="${escHtml(x.id)}">${escHtml(x.label)}</option>`).join('')}
            </select>
          </div>
          <div class="mmt-field" style="flex:1;"><label>目标语气</label>
            <select class="mmt-select" id="mmt-tp-tone">
              ${meta.tones.map((x) => `<option value="${escHtml(x.id)}">${escHtml(x.label)}</option>`).join('')}
            </select>
          </div>
        </div>`;
    } else if (toolId === 'translate') {
      paramsHtml = `
        <div class="mmt-row">
          <div class="mmt-field" style="flex:1;"><label>目标语言</label>
            <select class="mmt-select" id="mmt-tp-tgt">
              ${meta.languages.map((x) => `<option value="${escHtml(x.id)}">${escHtml(x.label)}</option>`).join('')}
            </select>
          </div>
        </div>`;
    } else if (toolId === 'scam_detector') {
      paramsHtml = `
        <div class="mmt-field"><label>可疑链接 URL（可选，经过公开公网 SSRF 校验后尝试提取摘要）</label>
          <input type="url" class="mmt-input" id="mmt-tp-url" placeholder="https://example.com/...">
        </div>`;
    }

    body.innerHTML = `
      <div style="font-size:12px;opacity:.8;">当前协同学生：<strong>${escHtml(stu.name)}</strong>（保持原作/自定义人设响应）</div>
      ${paramsHtml}
      <div class="mmt-field">
        <label>${toolId === 'scam_detector' ? '粘贴可疑短信 / 聊天话术 / 邮件正文' : '输入待处理文本'}</label>
        <textarea class="mmt-textarea" id="mmt-tp-input" placeholder="在这里粘贴或输入内容…"></textarea>
      </div>
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-tp-run">开始处理</button>
        ${stu.chatId != null ? `<button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-tp-push" style="display:none;">发送到当前学生聊天框</button>` : ''}
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-tp-copy" style="display:none;">复制结果</button>
      </div>
      <div id="mmt-tp-out"></div>
    `;

    let lastCard = null;
    const runBtn = body.querySelector('#mmt-tp-run');
    const outEl = body.querySelector('#mmt-tp-out');
    const pushBtn = body.querySelector('#mmt-tp-push');
    const copyBtn = body.querySelector('#mmt-tp-copy');

    runBtn.onclick = async () => {
      const inputText = body.querySelector('#mmt-tp-input').value.trim();
      const urlVal = body.querySelector('#mmt-tp-url')?.value.trim() || '';
      if (!inputText && !urlVal) { toast('请先输入待处理内容', false); return; }
      const params = {
        action: body.querySelector('#mmt-tp-action')?.value,
        tone: body.querySelector('#mmt-tp-tone')?.value,
        targetLang: body.querySelector('#mmt-tp-tgt')?.value,
        url: urlVal,
      };
      runBtn.disabled = true;
      runBtn.textContent = '分析生成中…';
      outEl.innerHTML = '';
      try {
        lastCard = await getRouter().runToolWithPersona({
          toolId,
          params,
          inputText,
          student: stu,
          recentHistory: stu.history,
          completeFn: invokeCompletion,
          urlFetchFn: safeFetchPublicUrl,
        });
        outEl.innerHTML = renderRichCardHtml(lastCard);
        bindCardInteractions(outEl, lastCard);
        if (pushBtn) pushBtn.style.display = '';
        if (copyBtn) copyBtn.style.display = '';
      } catch (err) {
        outEl.innerHTML = `<div class="mmt-card-inline" style="color:#dc3545;">处理失败：${escHtml(err && err.message || err)}</div>`;
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = '开始处理';
      }
    };

    if (copyBtn) {
      copyBtn.onclick = () => {
        if (!lastCard) return;
        const text = lastCard.body || lastCard.summary;
        navigator.clipboard?.writeText(text).then(() => toast('已复制到剪贴板', true)).catch(() => {});
      };
    }
    if (pushBtn) {
      pushBtn.onclick = () => {
        if (!lastCard || !stu.state) return;
        saveCardRecord(stu.chatId, lastCard.summary, lastCard);
        stu.state.pushStudent(lastCard.summary, stu.chatId);
        if (typeof window.flushSaveChats === 'function') { try { window.flushSaveChats(true); } catch {} }
        toast('已写入学生对话并附带富媒体卡片', true);
        ov.remove();
      };
    }
  }

  // ── 6. Toolbox Drawer ──
  function openToolbox(page) {
    const tools = getTools();
    const ov = createModal('mmt-toolbox-overlay', 'MomoTalk AI 工具箱', page);
    const body = ov.querySelector('.mmt-agent-body');
    const stu = getActiveStudentInfo();

    const activeTiles = [
      { id: 'weixin_openclaw', name: '微信 / OpenClaw 自主代理', badge: '官方 iLink · ReAct', description: '扫码直连官方微信 Bot 或一键托管 OpenClaw，让值班学生在微信陪聊与多步协同执行任务。' },
      ...(tools?.PHASE1_TOOLS || []),
      ...(tools?.PHASE2_TOOLS || []),
      ...(tools?.PHASE3_TOOLS || []),
      ...(tools?.PHASE4_TOOLS || []),
      { id: 'quick_chat', name: '立即聊天', badge: '快捷抽屉', description: '随时打开任意学生或临时对话，免跳转立即提问。' },
      { id: 'model_hub', name: '端侧模型与路由', badge: 'ModelScope / GGUF', description: '下载/导入本地 GGUF 模型、一键卸载防 OOM、配置 3 级算力路由。' },
    ].filter(t => !page || !['weixin_openclaw', 'model_hub'].includes(t.id));
    const roadmap = tools?.ROADMAP_TOOLS || [];

    body.innerHTML = `
      <div class="mmt-row" style="justify-content:space-between;">
        <span style="font-size:12px;">当前协作角色：<strong>${escHtml(stu.name)}</strong></span>
        <label style="font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="mmt-tb-autotool" ${cfg.autoToolInChat ? 'checked' : ''}> 对话中自动识别工具指令
        </label>
      </div>
      <div class="mmt-agent-grid">
        ${activeTiles.map((t) => `
          <button type="button" class="mmt-tool-tile" data-tid="${escHtml(t.id)}">
            <span class="tt-badge">${escHtml(t.badge || 'Agent')}</span>
            <div class="tt-name">${escHtml(t.name)}</div>
            <div class="tt-desc">${escHtml(t.description)}</div>
          </button>`).join('')}
      </div>
      ${roadmap.length ? `
        <div class="mmt-field" style="margin-top:4px;">
          <label>后续扩展能力路线图</label>
          <div class="mmt-agent-tabs">
            ${roadmap.map((r) => `<span class="mmt-agent-tab roadmap">${escHtml(r.name)} · ${escHtml(r.badge)}</span>`).join('')}
          </div>
        </div>` : ''}
    `;

    body.querySelector('#mmt-tb-autotool').onchange = (e) => {
      cfg.autoToolInChat = !!e.target.checked;
      saveCfg();
    };
    body.querySelectorAll('.mmt-tool-tile').forEach((btn) => {
      btn.onclick = () => {
        if (!page) ov._close();
        openToolModal(btn.dataset.tid);
      };
    });
  }

  // ── 7. Rich Card Renderer (inside Tool Modal & Chat Bubbles) ──
  function riskColor(level) {
    if (level === 'critical') return '#d92d20';
    if (level === 'high') return '#f04438';
    if (level === 'caution') return '#f79009';
    return '#12b76a';
  }

  function safeMediaUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^(https?:\/\/|momotalk:\/\/|\/u\/|\/agent-media\/|data:image\/(?:png|jpeg|jpg|webp|gif);base64,|data:audio\/(?:wav|mpeg|mp3|ogg)(?:;[^;,]{1,40})*;base64,|data:video\/(?:mp4|webm)(?:;[^;,]{1,40})*;base64,|blob:)/i.test(s)) {
      return s;
    }
    return '';
  }

  function renderRichCardHtml(card) {
    if (!card) return '';
    if (card.kind === 'generated_image' && card.mediaUrl) {
      const urlSafe = safeMediaUrl(card.mediaUrl);
      const oomTag = card.unloadedLlmBeforeGen ? ' · 已先卸载大模型防 OOM' : '';
      const mw = Number(card.meta?.width);
      const mh = Number(card.meta?.height);
      const dimTxt = Number.isFinite(mw) && mw > 0 && Number.isFinite(mh) && mh > 0 ? `${mw}×${mh}` : '';
      return `
        <div class="mmt-card-inline mmt-gen-card">
          <div class="ci-head">
            <span class="ci-tag">${escHtml(card.badge || card.title)}</span>
            <span class="mmt-route-pill">${escHtml((card.routeLabel || '端侧生成') + oomTag)}</span>
          </div>
          ${card.studentNote ? `<div style="font-size:12px;margin-bottom:4px;"><b>${escHtml(card.studentName || '学生')}：</b>${escHtml(card.studentNote)}</div>` : ''}
          <img src="${escHtml(urlSafe)}" alt="AI 创作图像" class="mmt-gen-media">
          <div class="mmt-row" style="justify-content:space-between;">
            <span style="font-size:11px;opacity:.75;">${escHtml(dimTxt)}</span>
            <div class="mmt-row">
              <button type="button" class="mmt-btn mmt-btn-primary mmt-gen-save-img" style="padding:5px 10px;font-size:11.5px;">保存至相册</button>
              <button type="button" class="mmt-btn mmt-btn-secondary mmt-gen-upscale" style="padding:5px 10px;font-size:11.5px;">2x 超分</button>
              <button type="button" class="mmt-btn mmt-btn-secondary mmt-gen-rembg" style="padding:5px 10px;font-size:11.5px;">去背景</button>
            </div>
          </div>
        </div>`;
    }
    if (card.kind === 'generated_audio' && card.audioUrl) {
      const aSafe = safeMediaUrl(card.audioUrl);
      const peaks = Array.isArray(card.peaks) && card.peaks.length ? card.peaks : new Array(32).fill(0.45);
      const oomTag = card.unloadedLlmBeforeGen ? ' · 已先卸载大模型防 OOM' : '';
      const durTxt = card.meta?.durationSec ? `${Number(card.meta.durationSec) || 0}s` : '';
      const bpmTxt = card.meta?.bpm ? ` · ${Number(card.meta.bpm) || 0} BPM` : '';
      return `
        <div class="mmt-card-inline mmt-gen-card">
          <div class="ci-head">
            <span class="ci-tag">${escHtml(card.badge || card.title)}</span>
            <span class="mmt-route-pill">${escHtml((card.routeLabel || '端侧配乐') + oomTag)}</span>
          </div>
          ${card.studentNote ? `<div style="font-size:12px;margin-bottom:4px;"><b>${escHtml(card.studentName || '学生')}：</b>${escHtml(card.studentNote)}</div>` : ''}
          <div class="mmt-wave-bars">
            ${peaks.map((p) => `<div class="mmt-wave-bar" style="height:${Math.max(12, Math.min(100, Math.round(Number(p) * 100)))}%;"></div>`).join('')}
          </div>
          <audio controls src="${escHtml(aSafe)}" style="width:100%;height:34px;"></audio>
          <div class="mmt-row" style="justify-content:space-between;margin-top:6px;">
            <span style="font-size:11px;opacity:.75;">${escHtml(durTxt + bpmTxt)}</span>
            <button type="button" class="mmt-btn mmt-btn-primary mmt-gen-save-media" data-ext="wav" style="padding:5px 10px;font-size:11.5px;">保存 WAV 音乐</button>
          </div>
        </div>`;
    }
    if (card.kind === 'generated_video' && (card.mediaUrl || card.posterUrl || card.storyboard)) {
      const vSafe = safeMediaUrl(card.mediaUrl);
      const pSafe = safeMediaUrl(card.posterUrl);
      const aSafe = safeMediaUrl(card.audioUrl);
      const scenes = (card.storyboard && Array.isArray(card.storyboard.scenes)) ? card.storyboard.scenes : [];
      const oomTag = card.unloadedLlmBeforeGen ? ' · 已先卸载大模型防 OOM' : '';
      const durTxt = card.meta?.durationSec ? `${Number(card.meta.durationSec) || 0}s` : '';
      const fpsTxt = card.meta?.fps ? ` · ${Number(card.meta.fps) || 0}fps` : '';
      return `
        <div class="mmt-card-inline mmt-gen-card">
          <div class="ci-head">
            <span class="ci-tag">${escHtml(card.badge || card.title)}</span>
            <span class="mmt-route-pill">${escHtml((card.routeLabel || '短视频创作') + oomTag)}</span>
          </div>
          ${card.studentNote ? `<div style="font-size:12px;margin-bottom:4px;"><b>${escHtml(card.studentName || '学生')}：</b>${escHtml(card.studentNote)}</div>` : ''}
          ${vSafe
            ? `<video controls loop playsinline src="${escHtml(vSafe)}" ${pSafe ? `poster="${escHtml(pSafe)}"` : ''} class="mmt-gen-media"></video>${aSafe ? `<audio controls src="${escHtml(aSafe)}" style="width:100%;height:32px;margin-top:4px;"></audio>` : ''}`
            : `<canvas class="mmt-gen-media mmt-sb-canvas" width="480" height="270"></canvas>${aSafe ? `<audio controls src="${escHtml(aSafe)}" style="width:100%;height:32px;margin-top:4px;"></audio>` : ''}`
          }
          ${scenes.length ? `
            <div class="mmt-sb-list">
              ${scenes.map((sc) => `<div class="mmt-sb-item"><b>${escHtml(sc.title)}</b><br>${escHtml(sc.caption)}</div>`).join('')}
            </div>` : ''}
          <div class="mmt-row" style="justify-content:space-between;margin-top:6px;">
            <span style="font-size:11px;opacity:.75;">${escHtml(durTxt + fpsTxt)}</span>
            <div class="mmt-row">
              ${!vSafe && card.storyboard ? `<button type="button" class="mmt-btn mmt-btn-secondary mmt-sb-play" style="padding:5px 10px;font-size:11.5px;">▶ 预览分镜动态</button>` : ''}
              ${vSafe ? `<button type="button" class="mmt-btn mmt-btn-primary mmt-gen-save-media" data-ext="webm" style="padding:5px 10px;font-size:11.5px;">保存视频至相册</button>` : ''}
            </div>
          </div>
        </div>`;
    }
    if (card.kind === 'image_compare' && card.afterUrl) {
      const beforeSafe = safeMediaUrl(card.beforeUrl);
      const afterSafe = safeMediaUrl(card.afterUrl);
      const dims = card.afterDims && card.afterDims.width && card.afterDims.height
        ? `${Number(card.afterDims.width)}/${Number(card.afterDims.height)}`
        : '4/3';
      const dimLabel = card.beforeDims && card.afterDims
        ? `${card.beforeDims.width}×${card.beforeDims.height} → ${card.afterDims.width}×${card.afterDims.height}`
        : '';
      return `
        <div class="mmt-card-inline mmt-compare-card">
          <div class="ci-head">
            <span class="ci-tag">${escHtml(card.badge || card.title || '图像对比')}</span>
            <span style="font-size:11px;opacity:.75;">${escHtml(dimLabel || card.studentName || '')}</span>
          </div>
          ${card.studentNote ? `<div style="font-size:12px;margin-bottom:4px;"><b>${escHtml(card.studentName || '学生')}：</b>${escHtml(card.studentNote)}</div>` : ''}
          <div class="mmt-compare-stage ${card.toolId === 'bg_remove' ? 'mmt-checkerboard' : ''}" style="aspect-ratio:${escHtml(dims)};--pos:50%;">
            <img src="${escHtml(afterSafe)}" alt="处理后" class="mmt-compare-after">
            ${beforeSafe ? `<div class="mmt-compare-before-layer"><img src="${escHtml(beforeSafe)}" alt="原图" class="mmt-compare-before"></div>` : ''}
            <span class="mmt-compare-label before">原图 Before</span>
            <span class="mmt-compare-label after">处理后 After</span>
            <div class="mmt-compare-divider"></div>
          </div>
          <input type="range" class="mmt-compare-range" min="0" max="100" value="50" aria-label="对比滑块">
          <div class="mmt-row" style="justify-content:space-between;font-size:11.5px;">
            <span class="mmt-cmp-pos" style="opacity:.75;">对比位置 50%</span>
            <div class="mmt-row">
              <button type="button" class="mmt-btn mmt-btn-primary mmt-cmp-save" style="padding:5px 10px;font-size:11.5px;">保存至系统相册</button>
              <button type="button" class="mmt-btn mmt-btn-secondary mmt-cmp-send" style="padding:5px 10px;font-size:11.5px;">发原图级大图</button>
            </div>
          </div>
        </div>`;
    }
    if (card.toolId === 'scam_detector' && card.risk) {
      const r = card.risk;
      const color = riskColor(r.riskLevel);
      const scoreNum = Math.max(0, Math.min(100, Math.round(Number(r.score) || 0)));
      return `
        <div class="mmt-card-inline">
          <div class="ci-head">
            <span class="ci-tag" style="background:${color}22;color:${color};">诈骗风险：${escHtml(String(r.riskLevel || 'low').toUpperCase())} · ${scoreNum}/100</span>
            <span style="font-size:11px;opacity:.75;">${escHtml(card.studentName)}</span>
          </div>
          <div class="mmt-risk-bar"><div class="mmt-risk-fill" style="width:${scoreNum}%;background:${color};"></div></div>
          ${r.studentComment ? `<div style="margin:6px 0;font-weight:600;">“${escHtml(r.studentComment)}”</div>` : ''}
          <div>${escHtml(r.summary)}</div>
          ${r.redFlags?.length ? `<ul style="margin:6px 0 0 18px;padding:0;">${r.redFlags.map((f) => `<li>${escHtml(f)}</li>`).join('')}</ul>` : ''}
          ${r.advice?.length ? `<div style="margin-top:6px;font-size:11.5px;opacity:.85;"><b>建议：</b>${escHtml(r.advice.join('；'))}</div>` : ''}
        </div>`;
    }
    if (card.toolId === 'code_sandbox' && card.codeArtifacts) {
      return `
        <div class="mmt-card-inline">
          <div class="ci-head">
            <span class="ci-tag">CodeCanvas · 可运行代码</span>
            <button type="button" class="mmt-btn mmt-btn-primary mmt-open-cc" style="padding:5px 10px;font-size:11.5px;">▶ 在安全沙盒中运行</button>
          </div>
          <div>${escHtml(card.studentNote || '代码已就绪，点击按钮即可在隔离 iframe / Pyodide 沙盒运行。')}</div>
        </div>`;
    }
    return `
      <div class="mmt-card-inline">
        <div class="ci-head">
          <span class="ci-tag">${escHtml(card.title || card.toolId)}</span>
          <span style="font-size:11px;opacity:.7;">${escHtml(card.studentName || '')}</span>
        </div>
        ${card.studentNote ? `<div style="font-size:12px;margin-bottom:6px;opacity:.9;"><b>${escHtml(card.studentName)}：</b>${escHtml(card.studentNote)}</div>` : ''}
        <div style="white-space:pre-wrap;line-height:1.55;">${escHtml(card.body || card.summary)}</div>
      </div>`;
  }

  function bindCardInteractions(container, card) {
    if (!container || !card) return;
    const ccBtn = container.querySelector('.mmt-open-cc');
    if (ccBtn) {
      ccBtn.onclick = () => openCodeCanvas(card.codeArtifacts || {});
    }
    const range = container.querySelector('.mmt-compare-range');
    const stage = container.querySelector('.mmt-compare-stage');
    const posEl = container.querySelector('.mmt-cmp-pos');
    if (range && stage) {
      range.oninput = () => {
        const val = Math.max(0, Math.min(100, Number(range.value) || 0));
        stage.style.setProperty('--pos', `${val}%`);
        if (posEl) posEl.textContent = `对比位置 ${val}%`;
      };
    }
    const saveBtn = container.querySelector('.mmt-cmp-save');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        if (window.mmtPhase3UI && typeof window.mmtPhase3UI.saveImageResultToGallery === 'function') {
          await window.mmtPhase3UI.saveImageResultToGallery(card.afterUrl, `${card.toolId || 'edit'}_${Date.now()}.png`);
        } else if (window.mmtAgent && typeof window.mmtAgent.saveImageToGallery === 'function') {
          const res = await window.mmtAgent.saveImageToGallery({ dataUrl: card.afterUrl, filename: `${card.toolId || 'edit'}.png` });
          toast(res && res.ok ? `已保存至相册${res.path ? `：${res.path}` : ''}` : `保存失败：${(res && res.error) || '未知错误'}`, Boolean(res && res.ok));
        }
      };
    }
    const sendImgBtn = container.querySelector('.mmt-cmp-send');
    if (sendImgBtn) {
      sendImgBtn.onclick = () => {
        const stu = getActiveStudentInfo();
        if (stu.state && card.afterUrl) {
          stu.state.pushStudent(card.afterUrl, stu.chatId);
          if (typeof window.flushSaveChats === 'function') { try { window.flushSaveChats(true); } catch {} }
          toast('已将处理后成片发送至聊天窗口', true);
        }
      };
    }
    const saveGenImg = container.querySelector('.mmt-gen-save-img');
    if (saveGenImg && card.mediaUrl) {
      saveGenImg.onclick = async () => {
        if (window.mmtPhase3UI && typeof window.mmtPhase3UI.saveImageResultToGallery === 'function') {
          await window.mmtPhase3UI.saveImageResultToGallery(card.mediaUrl, `ai_art_${Date.now()}.png`);
        }
      };
    }
    const genUpBtn = container.querySelector('.mmt-gen-upscale');
    if (genUpBtn && card.mediaUrl) {
      genUpBtn.onclick = () => openToolModal('image_upscale', { imageUrl: card.mediaUrl });
    }
    const genBgBtn = container.querySelector('.mmt-gen-rembg');
    if (genBgBtn && card.mediaUrl) {
      genBgBtn.onclick = () => openToolModal('bg_remove', { imageUrl: card.mediaUrl });
    }
    const saveMediaBtn = container.querySelector('.mmt-gen-save-media');
    if (saveMediaBtn) {
      saveMediaBtn.onclick = async () => {
        const url = card.audioUrl && card.kind === 'generated_audio' ? card.audioUrl : (card.mediaUrl || card.audioUrl);
        if (window.mmtPhase4UI && typeof window.mmtPhase4UI.saveCreativeMedia === 'function') {
          await window.mmtPhase4UI.saveCreativeMedia(url, `momotalk_${card.toolId || 'media'}_${Date.now()}.${saveMediaBtn.dataset.ext || 'bin'}`);
        }
      };
    }
    const sbCanvas = container.querySelector('.mmt-sb-canvas');
    if (sbCanvas && card.storyboard && window.MmtAgentMediaSynth) {
      const ctx = sbCanvas.getContext('2d');
      const total = 48;
      const buf = new Uint8ClampedArray(480 * 270 * 4);
      const drawAt = (idx) => {
        const f = window.MmtAgentMediaSynth.renderVideoFrameRgba(card.storyboard, idx, total, 480, 270, buf);
        ctx.putImageData(new ImageData(f.rgba, 480, 270), 0, 0);
      };
      drawAt(0);
      const playBtn = container.querySelector('.mmt-sb-play');
      if (playBtn) {
        let timer = null;
        playBtn.onclick = () => {
          if (timer) { clearInterval(timer); timer = null; playBtn.textContent = '▶ 预览分镜动态'; return; }
          let idx = 0;
          playBtn.textContent = '⏸ 停止预览';
          const aud = container.querySelector('audio');
          if (aud) { try { aud.currentTime = 0; aud.play(); } catch {} }
          timer = setInterval(() => {
            if (!document.body.contains(sbCanvas)) { clearInterval(timer); timer = null; return; }
            if (document.hidden) return;
            drawAt(idx);
            idx = (idx + 1) % total;
          }, 90);
        };
      }
    }
  }

  function decorateRenderedChatCards(ev) {
    if (!hasAnyCards()) return;
    const chatEl = document.getElementById('chat-content');
    if (!chatEl) return;
    const detail = (ev && ev.detail && typeof ev.detail === 'object') ? ev.detail : null;
    const rawCid = detail && detail.chatId != null
      ? detail.chatId
      : (typeof window.__mmtActiveChatId === 'function'
        ? window.__mmtActiveChatId()
        : (typeof window.__mmtChatState === 'function' ? window.__mmtChatState()?.id : null));
    const cid = rawCid != null ? String(rawCid) : '';

    const processBubble = (bubble) => {
      if (!bubble || bubble.dataset.mmtCardChecked === '1') return;
      bubble.dataset.mmtCardChecked = '1';
      const card = findCardByAnchor(cid, bubble.textContent);
      if (!card) return;
      const boxBody = bubble.closest('.box-body') || bubble.parentElement;
      if (!boxBody || boxBody.querySelector('.mmt-card-inline')) return;
      const holder = document.createElement('div');
      holder.innerHTML = renderRichCardHtml(card);
      bindCardInteractions(holder, card);
      if (holder.firstElementChild) boxBody.appendChild(holder.firstElementChild);
    };

    if (detail && detail.mode === 'incremental' && Array.isArray(detail.changedBoxes)) {
      for (const box of detail.changedBoxes) {
        if (!box || !box.classList || !box.classList.contains('student')) continue;
        box.querySelectorAll('.msg-bubble').forEach(processBubble);
      }
      return;
    }
    chatEl.querySelectorAll('.msg-box.student .msg-bubble').forEach(processBubble);
  }

  // ── 8. Host UI Injection & Chat Agent Hook ──
  function mountUiEntries() {
    injectStyles();

    // A. Chat Composer Agent Pill (`✦`) & `#more-tiles` tile
    const inputRow = document.querySelector('#chat-input-area .input-row');
    const moreBtn = document.getElementById('btn-more');
    if (inputRow && moreBtn && !document.getElementById('mmt-agent-pill')) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.id = 'mmt-agent-pill';
      pill.title = 'AI 工具箱 / 写译防诈代码';
      pill.textContent = '✦';
      pill.onclick = () => openToolbox();
      inputRow.insertBefore(pill, moreBtn);
    }

    const tiles = document.getElementById('more-tiles');
    if (tiles && !tiles.querySelector('[data-action="agent_tools"]')) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'more-tile';
      tile.dataset.action = 'agent_tools';
      tile.innerHTML = `
        <span class="more-tile-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.2L21 10.6l-6.6 2.4L12 19.2l-2.4-6.2L3 10.6l6.6-2.4L12 2Z"/></svg>
        </span>
        <span class="more-tile-label">AI 工具</span>
      `;
      tile.onclick = () => openToolbox();
      tiles.appendChild(tile);
    }

    // B. "More" Page Settings Row (`AI 工具与端侧模型`)
    const moreMain = document.getElementById('more-tools-list') || document.querySelector('#more-main .more-list:last-of-type') || document.querySelector('#more-main .more-list');
    if (moreMain && !document.getElementById('mmt-more-agent-entry')) {
      const row = document.createElement('button');
      row.type = 'button';
      row.id = 'mmt-more-agent-entry';
      row.className = 'more-list-item';
      const labels = {"zh-CN": "AI 工具箱", "zh-TW": "AI 工具箱", "en": "AI tools", "ja": "AI ツール"};
      row.innerHTML = `<span class="mmt-ico mmt-ico-box"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z"/></svg></span>
        <span>${labels[window.__MMT_LOCALE] || labels['zh-CN']}</span><span class="more-arrow" aria-hidden="true">›</span>`;
      row.onclick = () => {
        if (window.openMoreSubpage) window.openMoreSubpage('toolbox', labels[window.__MMT_LOCALE] || labels['zh-CN'], openToolbox);
        else openToolbox();
      };
      moreMain.appendChild(row);
      window.filterMoreSettings?.();
    }
  }

  /**
   * Intercepts explicit slash commands or unambiguous tool intents inside normal student chat,
   * executes them while preserving student persona & memory, and pushes a card-backed student reply.
   */
  async function maybeHandleInChatTool(chatState, rawUserText, opts = {}) {
    if (!cfg.autoToolInChat) return null;
    const tools = getTools();
    const router = getRouter();
    if (!tools || !router) return null;
    const intent = tools.detectNaturalToolIntent(rawUserText);
    if (!intent) return null;
    if (intent.params && intent.params.openModal) {
      if (opts && opts.disallowModal) return null;
      openToolModal(intent.toolId, { initialInput: intent.inputText, chatState });
      return {
        id: 'modal_' + Date.now().toString(36),
        toolId: intent.toolId,
        summary: `已为老师打开「${intent.toolId}」交互面板。`,
      };
    }
    const stu = getActiveStudentInfo(chatState && chatState.id);
    if (inChatToolHandlers.has(intent.toolId)) {
      const card = await inChatToolHandlers.get(intent.toolId)({ intent, student: stu, chatState });
      if (card && card.summary) saveCardRecord(stu.chatId, card.summary, card);
      return card;
    }
    const card = await router.runToolWithPersona({
      toolId: intent.toolId,
      params: intent.params,
      inputText: intent.inputText,
      student: stu,
      recentHistory: stu.history,
      completeFn: invokeCompletion,
      urlFetchFn: safeFetchPublicUrl,
    });
    saveCardRecord(stu.chatId, card.summary, card);
    return card;
  }

  function bootstrap() {
    mountUiEntries();
    decorateRenderedChatCards();
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('mmt:chat-rendered', decorateRenderedChatCards);
      window.addEventListener('mmt:chat-opened', decorateRenderedChatCards);
    }
    if (!(document.getElementById('mmt-agent-pill') && document.getElementById('mmt-more-agent-entry'))) {
      let tries = 0;
      const timer = setInterval(() => {
        mountUiEntries();
        if ((document.getElementById('mmt-agent-pill') && document.getElementById('mmt-more-agent-entry')) || ++tries > 20) {
          clearInterval(timer);
        }
      }, 500);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
    else bootstrap();
  }

  window.mmtAgentUI = {
    openToolbox,
    openQuickChat,
    openModelHub,
    openToolModal,
    openCodeCanvas,
    openPctfWorkshop,
    registerToolHandler,
    registerInChatToolHandler,
    maybeHandleInChatTool,
    decorateRenderedChatCards,
    getConfig: () => ({ ...cfg }),
    setConfig: (patch) => { cfg = { ...cfg, ...(patch || {}) }; saveCfg(); return { ...cfg }; },
    _helpers: {
      createModal,
      toast,
      escHtml,
      safeMediaUrl,
      getActiveStudentInfo,
      invokeCompletion,
      saveCardRecord,
      renderRichCardHtml,
      bindCardInteractions,
    },
    _test: { buildSandboxedHtmlDoc, renderRichCardHtml, safeFetchPublicUrl, safeMediaUrl },
  };
})();
