/*!
 * ForJiang · MomoTalk × OpenClaw WeChat Official iLink Autonomous Agent Extension
 * Phase 5:
 *   - Multi-platform WeChat channel UI (Desktop Dual-Engine: Direct iLink + Managed OpenClaw CLI,
 *     Android Native Foreground iLink + LAN Takeover, Web Gateway Bridge)
 *   - Pure-JS Canvas QR Code renderer (`MmtWeixinIlink.encodeQrMatrix`)
 *   - Duty student binding, live SOUL.md / MEMORY.md / AGENTS.md / HEARTBEAT.md sync
 *   - Inbound WeChat -> MomoTalk chat mirror -> Bounded ReAct Multi-Step Loop -> WeChat reply
 *   - Tiered #XXXX remote security approval + Proactive Heartbeat with token warning & DND
 *
 * Author: ForJiang <https://forjiang.github.io>
 * Copyright (c) 2026 ForJiang. Released under the GPL-3.0-or-later License.
 */
(() => {
  if (typeof window === 'undefined' || window.__mmtWeixinAgentLoaded) return;
  window.__mmtWeixinAgentLoaded = true;

  const CFG_KEY = 'mmt_weixin_cfg_v1';
  const DEFAULT_CFG = {
    mode: 'direct', // 'direct' | 'openclaw' | 'lan_gateway'
    dutyChatId: '',
    lanGatewayUrl: 'http://127.0.0.1:18789',
    heartbeatEnabled: false,
    heartbeatIntervalMin: 180,
    dndStartHour: 23,
    dndEndHour: 8,
    lastHeartbeatAtMs: 0,
    autoSyncWorkspace: true,
  };

  function getUI() { return window.mmtAgentUI || null; }
  function getIlink() { return window.MmtWeixinIlink || (typeof MmtWeixinIlink !== 'undefined' ? MmtWeixinIlink : null); }
  function getOpenClaw() { return window.MmtAgentOpenClaw || (typeof MmtAgentOpenClaw !== 'undefined' ? MmtAgentOpenClaw : null); }
  function getReactLoop() { return window.MmtAgentReactLoop || (typeof MmtAgentReactLoop !== 'undefined' ? MmtAgentReactLoop : null); }
  function getTools() { return window.MmtAgentTools || (typeof MmtAgentTools !== 'undefined' ? MmtAgentTools : null); }
  function getRouter() { return window.MmtAgentRouter || (typeof MmtAgentRouter !== 'undefined' ? MmtAgentRouter : null); }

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

  function escHtml(s) {
    const ui = getUI();
    if (ui && ui._helpers && typeof ui._helpers.escHtml === 'function') {
      return ui._helpers.escHtml(s);
    }
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg, ok = true) {
    const ui = getUI();
    if (ui && ui._helpers && typeof ui._helpers.toast === 'function') {
      ui._helpers.toast(msg, ok);
      return;
    }
    const el = document.createElement('div');
    el.className = 'mmt-agent-toast';
    el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:11000;color:#fff;padding:10px 18px;border-radius:999px;font-size:13px;';
    el.style.background = ok ? 'rgba(47,158,95,.95)' : 'rgba(217,83,79,.95)';
    el.textContent = String(msg || '');
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  // Shared approval store for remote `#XXXX` & UI approvals
  let approvalStore = null;
  function getApprovalStore() {
    if (!approvalStore) {
      const rl = getReactLoop();
      approvalStore = rl ? rl.createApprovalStore() : {
        createPending: () => ({}),
        resolveApproval: () => ({ ok: false, reason: '未加载 ReAct 模块' }),
        getLatestPending: () => null,
        listPending: () => [],
      };
    }
    return approvalStore;
  }

  function listAddedStudents() {
    try {
      const list = typeof window.__mmtStudentList === 'function' ? window.__mmtStudentList() : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function ensureDefaultAronaDuty() {
    const list = listAddedStudents();
    if (cfg.dutyChatId && list.some((s) => String(s.id) === String(cfg.dutyChatId))) {
      return cfg.dutyChatId;
    }
    const existingArona = list.find((s) => {
      const n = String(s.name || '').replace(/\s+/g, '');
      const nc = String(s.nameCn || '').replace(/\s+/g, '');
      return n === '阿洛娜' || n === '阿罗娜' || nc === '阿洛娜' || nc === '阿罗娜' || n === 'Arona' || n === 'アロナ';
    });
    if (existingArona) {
      cfg.dutyChatId = existingArona.id;
      saveCfg();
      return cfg.dutyChatId;
    }
    if (window.__mmtAgentRoster && typeof window.__mmtAgentRoster.ensureStudentByName === 'function') {
      const added = window.__mmtAgentRoster.ensureStudentByName('阿洛娜');
      if (added && added.ok && added.chatId != null) {
        cfg.dutyChatId = added.chatId;
        saveCfg();
        return cfg.dutyChatId;
      }
    }
    if (list.length) {
      cfg.dutyChatId = list[0].id;
      saveCfg();
      return cfg.dutyChatId;
    }
    return '';
  }

  function getDutyStudentInfo() {
    const ui = getUI();
    const targetId = ensureDefaultAronaDuty();
    if (ui && ui._helpers && typeof ui._helpers.getActiveStudentInfo === 'function') {
      return ui._helpers.getActiveStudentInfo(targetId || undefined);
    }
    return {
      chatId: targetId || null,
      name: '阿洛娜',
      persona: '你是《蔚蓝档案》什亭之匣的系统管理员阿洛娜，元气温柔地协助老师。',
      extra: '',
      memory: '',
      history: [],
      state: typeof window.__mmtChatState === 'function' ? window.__mmtChatState(targetId) : null,
    };
  }

  // Strict CSP-safe arithmetic expression evaluator for the `calculator` ReAct tool
  function safeEvalArithmetic(exprRaw) {
    const s = String(exprRaw || '').replace(/\s+/g, '');
    if (s.length > 512) {
      throw new Error('算术表达式过长（上限 512 字符）');
    }
    if (!s || !/^[0-9+\-*/%().]+$/.test(s)) {
      throw new Error('仅支持纯四则运算数字与运算符 (+ - * / % 括号)');
    }
    let idx = 0;
    let depth = 0;
    const MAX_DEPTH = 32;
    function peek() { return s[idx] || ''; }
    function enterDepth() {
      if (++depth > MAX_DEPTH) throw new Error('表达式嵌套层数超限');
    }
    function parseExpr() {
      enterDepth();
      try {
        let val = parseTerm();
        while (peek() === '+' || peek() === '-') {
          const op = s[idx++];
          const rhs = parseTerm();
          val = op === '+' ? val + rhs : val - rhs;
        }
        return val;
      } finally {
        depth -= 1;
      }
    }
    function parseTerm() {
      let val = parseFactor();
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = s[idx++];
        const rhs = parseFactor();
        if ((op === '/' || op === '%') && rhs === 0) throw new Error('除数不能为 0');
        if (op === '*') val *= rhs;
        else if (op === '/') val /= rhs;
        else val %= rhs;
      }
      return val;
    }
    function parseFactor() {
      enterDepth();
      try {
        if (peek() === '+') { idx++; return parseFactor(); }
        if (peek() === '-') { idx++; return -parseFactor(); }
        if (peek() === '(') {
          idx++;
          const inner = parseExpr();
          if (peek() !== ')') throw new Error('括号未闭合');
          idx++;
          return inner;
        }
        const start = idx;
        let dots = 0;
        while (idx < s.length && ((s[idx] >= '0' && s[idx] <= '9') || s[idx] === '.')) {
          if (s[idx] === '.') dots++;
          if (dots > 1) throw new Error('数字格式无效');
          idx++;
        }
        if (idx === start) throw new Error('无法解析的表达式片段');
        const num = Number(s.slice(start, idx));
        if (!Number.isFinite(num)) throw new Error('数值溢出');
        return num;
      } finally {
        depth -= 1;
      }
    }
    const res = parseExpr();
    if (idx !== s.length || !Number.isFinite(res)) throw new Error('表达式格式有误');
    return res;
  }

  async function completeViaGateway(messages, opts = {}) {
    const base = String(cfg.lanGatewayUrl || '').trim().replace(/\/+$/, '');
    if (!base || !window.mmtVoiceBridge || typeof window.mmtVoiceBridge.request !== 'function') {
      throw new Error('未配置可用 OpenClaw 网关或 AI 模型');
    }
    const gwCheck = window.MmtAgentPhase4 && typeof window.MmtAgentPhase4.validateLanDesktopEndpoint === 'function'
      ? window.MmtAgentPhase4.validateLanDesktopEndpoint(base)
      : { ok: /^https?:\/\//i.test(base) };
    if (!gwCheck.ok) {
      throw new Error('OpenClaw 网关地址无效：' + (gwCheck.reason || base));
    }
    const url = /\/chat\/completions$/i.test(base)
      ? base
      : (/\/v1$/i.test(base) ? (base + '/chat/completions') : (base + '/v1/chat/completions'));
    const resp = await window.mmtVoiceBridge.request(url, {
      method: 'POST',
      timeoutMs: 60000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openclaw',
        messages,
        temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.65,
      }),
    });
    if (resp && resp.status >= 200 && resp.status < 300 && resp.text) {
      let parsed = null;
      try { parsed = JSON.parse(resp.text); } catch {}
      const txt = parsed?.choices?.[0]?.message?.content || parsed?.message?.content || '';
      if (txt) return { text: String(txt).trim(), routeTier: 'gateway' };
    }
    throw new Error('OpenClaw 网关响应失败：' + ((resp && resp.error) || ('HTTP ' + ((resp && resp.status) || 0))));
  }

  async function runCompletion(messages, opts = {}) {
    const ui = getUI();
    if (ui && ui._helpers && typeof ui._helpers.invokeCompletion === 'function') {
      try {
        return await ui._helpers.invokeCompletion(messages, opts);
      } catch (err) {
        if ((cfg.mode === 'lan_gateway' || window.__MMT_WEB) && cfg.lanGatewayUrl) {
          return await completeViaGateway(messages, opts);
        }
        throw err;
      }
    }
    if (cfg.lanGatewayUrl) return await completeViaGateway(messages, opts);
    throw new Error('AI 推理引擎尚未就绪，请先在设置中配置模型或端侧 GGUF。');
  }

  async function syncDutyWorkspace(studentInfo) {
    if (!window.mmtWeixin || typeof window.mmtWeixin.syncWorkspace !== 'function') {
      if (window.mmtWeixin && typeof window.mmtWeixin.syncDutyStudent === 'function' && studentInfo) {
        try { await window.mmtWeixin.syncDutyStudent(studentInfo.name || '阿洛娜'); } catch {}
      }
      return { ok: true, skipped: true };
    }
    const stu = studentInfo || getDutyStudentInfo();
    return await window.mmtWeixin.syncWorkspace({
      student: stu,
      memory: stu.memory,
      recentHistory: stu.history,
      heartbeatCfg: {
        enabled: cfg.heartbeatEnabled,
        intervalMin: cfg.heartbeatIntervalMin,
        dndStartHour: cfg.dndStartHour,
        dndEndHour: cfg.dndEndHour,
      },
    });
  }

  function matchStudentByName(targetName) {
    const q = String(targetName || '').trim().toLowerCase();
    if (!q) return null;
    const list = listAddedStudents();
    return (
      list.find((s) => String(s.name || '').toLowerCase() === q || String(s.nameCn || '').toLowerCase() === q) ||
      list.find((s) => String(s.name || '').toLowerCase().includes(q) || String(s.nameCn || '').toLowerCase().includes(q)) ||
      null
    );
  }

  async function executeReActTool(toolName, args = {}, ctx = {}) {
    const name = String(toolName || '').trim().toLowerCase();
    const stu = (ctx && ctx.student) || getDutyStudentInfo();
    const tools = getTools();
    const router = getRouter();

    if (name === 'calculator') {
      try {
        const expr = String(args.expression || args.expr || args.raw || '');
        const value = safeEvalArithmetic(expr);
        return { ok: true, result: { expression: expr, value } };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
      }
    }
    if (name === 'get_current_time') {
      const now = new Date();
      return {
        ok: true,
        result: {
          localTime: now.toLocaleString(),
          iso: now.toISOString(),
          weekday: ['日', '一', '二', '三', '四', '五', '六'][now.getDay()],
        },
      };
    }
    if (name === 'get_device_status' || name === 'set_reminder_alarm') {
      if (window.mmtAgent && typeof window.mmtAgent.runDeviceTool === 'function') {
        const devTool = name === 'get_device_status' ? 'device_info' : name;
        return await window.mmtAgent.runDeviceTool({ tool: devTool, args });
      }
      return { ok: false, error: '当前宿主未开放该设备能力' };
    }
    if (name === 'fetch_public_url') {
      const url = String(args.url || args.raw || '').trim();
      if (tools) {
        const v = tools.validatePublicFetchUrl(url);
        if (!v.ok) return { ok: false, error: v.reason };
      }
      if (window.mmtAgent && typeof window.mmtAgent.fetchPublicUrl === 'function') {
        return await window.mmtAgent.fetchPublicUrl(url);
      }
      return { ok: false, error: '当前环境不支持抓取网页' };
    }
    if (name === 'read_memory') {
      return {
        ok: true,
        result: {
          student: stu.name,
          memory: stu.memory || '（暂无长期记忆摘要）',
          recentCount: Array.isArray(stu.history) ? stu.history.length : 0,
        },
      };
    }
    if (name === 'switch_student') {
      const target = String(args.name || args.targetName || args.raw || '').trim();
      const roster = window.__mmtAgentRoster;
      const ensured = roster && typeof roster.ensureStudentByName === 'function'
        ? roster.ensureStudentByName(target)
        : (() => {
            const p = matchStudentByName(target);
            return p ? { ok: true, chatId: p.id, name: p.name } : { ok: false, notFound: true, query: target };
          })();
      if (!ensured || !ensured.ok) {
        return { ok: false, error: `无法找到“${target}”，可自定义添加。` };
      }
      cfg.dutyChatId = ensured.chatId;
      saveCfg();
      const nextStu = getDutyStudentInfo();
      if (cfg.autoSyncWorkspace) syncDutyWorkspace(nextStu).catch(() => {});
      return { ok: true, result: { switchedTo: nextStu.name, chatId: nextStu.chatId, autoAdded: Boolean(ensured.autoAdded) } };
    }
    if (name === 'writing_aid' || name === 'translate' || name === 'scam_detector' || name === 'code_sandbox') {
      if (!router) return { ok: false, error: '路由器模块未加载' };
      const card = await router.runToolWithPersona({
        toolId: name,
        params: args || {},
        inputText: String(args.text || args.input || args.raw || ''),
        student: stu,
        recentHistory: stu.history,
        completeFn: runCompletion,
        urlFetchFn: window.mmtAgent && window.mmtAgent.fetchPublicUrl,
      });
      return { ok: true, result: card.summary || card.body, card };
    }
    if (name === 'image_gen' || name === 'music_gen' || name === 'video_gen') {
      if (window.mmtPhase4UI && typeof window.mmtPhase4UI.runCreativeTask === 'function') {
        const card = await window.mmtPhase4UI.runCreativeTask({
          kind: name,
          prompt: String(args.prompt || args.raw || '樱花下的咖啡厅午后'),
          student: stu,
        });
        return { ok: true, result: card.summary || '创作已完成', card };
      }
      return { ok: false, error: '创作工作室模块未就绪' };
    }
    if (name === 'image_upscale' || name === 'bg_remove' || name === 'object_eraser') {
      return { ok: false, error: '视觉精修工具需上传/涂抹图片，请在 MomoTalk AI 工具箱中打开对应画布面板操作。' };
    }

    // Approved high-risk / external actions
    if (name === 'mcp_call') {
      if (window.mmtAgent && typeof window.mmtAgent.mcpRequest === 'function') {
        return await window.mmtAgent.mcpRequest(args);
      }
      return { ok: false, error: '当前宿主未提供 MCP 通道' };
    }
    if (name === 'share_or_open_url') {
      if (window.mmtAgent && typeof window.mmtAgent.runDeviceTool === 'function') {
        return await window.mmtAgent.runDeviceTool({ tool: 'share_or_open_url', args });
      }
      return { ok: false, error: '当前宿主禁止打开外部链接' };
    }
    if (name === 'desktop_file_write' || name === 'openclaw_exec') {
      const wsRes = await syncDutyWorkspace(stu);
      return { ok: Boolean(wsRes && wsRes.ok !== false), result: wsRes };
    }

    return { ok: false, error: '未知工具：' + name };
  }

  function mirrorToChat(stu, senseiText, studentText, cards = []) {
    if (!stu || !stu.state) return;
    const ui = getUI();
    try {
      if (senseiText && typeof stu.state.pushSensei === 'function') {
        stu.state.pushSensei('[微信] ' + senseiText, stu.chatId);
      }
      if (studentText && typeof stu.state.pushStudent === 'function') {
        if (ui && ui._helpers && typeof ui._helpers.saveCardRecord === 'function') {
          for (const c of cards) {
            if (c) ui._helpers.saveCardRecord(stu.chatId, '[微信] ' + studentText, c);
          }
        }
        stu.state.pushStudent('[微信] ' + studentText, stu.chatId);
      }
      if (typeof window.flushSaveChats === 'function') window.flushSaveChats(true);
    } catch {}
  }

  function appendWeixinMemoryNote(chatId, userText, replyText) {
    if (chatId == null) return;
    try {
      const memMap = JSON.parse(localStorage.getItem('mmt_ai_memory_v1') || '{}');
      const key = String(chatId);
      const entry = memMap[key] && typeof memMap[key] === 'object' ? memMap[key] : { summary: '' };
      const snippet = `微信提到“${String(userText || '').slice(0, 28)}”，回应了“${String(replyText || '').slice(0, 32)}”。`;
      const prev = String(entry.summary || '').trim();
      entry.summary = prev ? (prev + '\n' + snippet).slice(-1200) : snippet;
      entry.updatedAt = Date.now();
      memMap[key] = entry;
      localStorage.setItem('mmt_ai_memory_v1', JSON.stringify(memMap));
    } catch {}
  }

  const handledMsgIds = new Set();
  let inboundChain = Promise.resolve();

  /**
   * Unified Agent slash command executor shared by BOTH MomoTalk chat page and WeChat.
   * On WeChat, switches/creates students transparently so the WeChat conversation stays seamless.
   */
  async function executeSlashCommand(rawText, opts = {}) {
    const ilink = getIlink();
    const rl = getReactLoop();
    const store = getApprovalStore();
    const cmd = ilink ? ilink.parseWeixinCommand(rawText) : null;
    if (!cmd) return { handled: false };

    const channel = opts.channel || 'chat'; // 'chat' | 'weixin'
    const fromUserId = String(opts.fromUserId || '');
    const contextToken = String(opts.contextToken || '');
    const chatState = opts.chatState || null;

    if (cmd.type === 'menu' || cmd.type === 'help') {
      const menuText = (ilink && typeof ilink.buildCommandMenuText === 'function')
        ? ilink.buildCommandMenuText()
        : '【MomoTalk 指令菜单】\n/菜单 · /学生：“学生名字” · /自定义学生：“学生名”+“人设描述”';
      return { handled: true, command: cmd.type, reply: menuText };
    }

    if (cmd.type === 'approval') {
      const latest = !cmd.code ? store.getLatestPending(fromUserId) : null;
      if (channel === 'chat' && !cmd.code && !latest) {
        return { handled: false };
      }
      const res = await rl.resumeApprovedAction({
        approvalStore: store,
        approvalId: latest ? latest.approvalId : undefined,
        code: cmd.code || undefined,
        ownerId: fromUserId,
        approve: cmd.approve,
        executeToolFn: executeReActTool,
        completeFn: runCompletion,
      });
      renderLiveQueueIfOpen();
      return { handled: true, command: 'approval', reply: res.ok ? res.finalReply : ('⚠️ ' + res.reason) };
    }

    if (cmd.type === 'switch_student') {
      const targetName = String(cmd.targetName || '').trim();
      if (!targetName) {
        return { handled: true, command: 'switch_student', reply: '请指定要切换的学生姓名，例如：/学生：“阿洛娜”' };
      }
      const roster = window.__mmtAgentRoster;
      const ensured = roster && typeof roster.ensureStudentByName === 'function'
        ? roster.ensureStudentByName(targetName)
        : (() => {
            const p = matchStudentByName(targetName);
            return p ? { ok: true, chatId: p.id, name: p.name, autoAdded: false } : { ok: false, notFound: true };
          })();
      if (!ensured || !ensured.ok) {
        const notFoundMsg = `无法找到“${targetName}”，可自定义添加。\n示例：/自定义学生：“${targetName}”+“这里填写性格与设定”`;
        return { handled: true, command: 'switch_student', notFound: true, reply: notFoundMsg };
      }
      cfg.dutyChatId = ensured.chatId;
      saveCfg();
      const nextStu = getDutyStudentInfo();
      if (cfg.autoSyncWorkspace) await syncDutyWorkspace(nextStu).catch(() => {});

      if (channel === 'chat') {
        if (roster && typeof roster.openStudentChat === 'function') {
          roster.openStudentChat(ensured.chatId);
        }
        const chatReply = ensured.autoAdded
          ? `已自动添加并切换至「${nextStu.name}」的对话，你好呀老师～`
          : `已切换至「${nextStu.name}」的对话，老师有什么事吗？`;
        return { handled: true, command: 'switch_student', switchedChatId: ensured.chatId, targetStudent: nextStu, reply: chatReply };
      }
      const wxReply = `你好呀老师，现在由「${nextStu.name}」来陪你聊天啦～`;
      return { handled: true, command: 'switch_student', switchedChatId: ensured.chatId, targetStudent: nextStu, reply: wxReply };
    }

    if (cmd.type === 'create_custom_student') {
      const cleanName = String(cmd.name || '').trim();
      const cleanPersona = String(cmd.persona || '').trim();
      if (!cleanName) {
        return {
          handled: true,
          command: 'create_custom_student',
          reply: '请填写学生姓名与人设描述，例如：\n/自定义学生：“学生名”+\n“人设描述”',
        };
      }
      const roster = window.__mmtAgentRoster;
      if (!roster || typeof roster.createCustomStudent !== 'function') {
        return { handled: true, command: 'create_custom_student', reply: '自定义学生模块尚未就绪，请稍后再试。' };
      }
      const created = roster.createCustomStudent({ name: cleanName, persona: cleanPersona });
      if (!created || !created.ok) {
        return { handled: true, command: 'create_custom_student', reply: '创建自定义学生失败：' + ((created && created.error) || '未知错误') };
      }
      cfg.dutyChatId = created.chatId;
      saveCfg();
      const nextStu = getDutyStudentInfo();
      if (cfg.autoSyncWorkspace) await syncDutyWorkspace(nextStu).catch(() => {});

      if (channel === 'chat') {
        if (typeof roster.openStudentChat === 'function') roster.openStudentChat(created.chatId);
        const chatReply = `已创建自定义学生「${created.name}」${cleanPersona ? '并载入人设' : ''}，已自动切换至对话，你好呀老师～`;
        return { handled: true, command: 'create_custom_student', switchedChatId: created.chatId, targetStudent: nextStu, reply: chatReply };
      }
      const wxReply = `你好呀老师，我是「${created.name}」，已经准备好陪你聊天啦～`;
      return { handled: true, command: 'create_custom_student', switchedChatId: created.chatId, targetStudent: nextStu, reply: wxReply };
    }

    if (cmd.type === 'list_students') {
      const list = listAddedStudents();
      const lines = list.map((s, idx) => `${idx + 1}. ${s.name}${String(s.id) === String(cfg.dutyChatId) ? '（当前值班）' : ''}`);
      const reply = lines.length
        ? ('当前已添加的学生列表：\n' + lines.join('\n') + '\n发送 `/学生：“学生名字”` 可随时切换或自动添加。')
        : 'MomoTalk 暂未添加任何学生，发送 `/学生：“阿洛娜”` 可直接添加并开始对话。';
      return { handled: true, command: 'list_students', reply };
    }

    if (cmd.type === 'status') {
      const stu = getDutyStudentInfo();
      const st = window.mmtWeixin ? await window.mmtWeixin.status() : {};
      const pendCount = store.listPending().length;
      const reply = [
        '【MomoTalk Agent 状态】',
        '默认/值班学生：' + stu.name,
        '运行模式：' + (cfg.mode || 'direct'),
        'Heartbeat 主动问候：' + (cfg.heartbeatEnabled ? '已开启' : '关闭'),
        '待审批高危操作：' + pendCount + ' 项',
        st && st.ownerUserId ? ('已绑定主人 ID：' + st.ownerUserId.slice(0, 10) + '…') : '主人绑定：首次对话自动锁定',
      ].join('\n');
      return { handled: true, command: 'status', reply };
    }

    return { handled: false };
  }

  /**
   * Synchronously detects Agent slash commands typed inside the MomoTalk chat input box
   * and executes them directly via MomoTalk Agent (even when Demo Mode is on or LLM is idle).
   */
  function tryHandleChatSlashCommand(chatState, rawText) {
    const text = String(rawText || '').trim();
    if (!text) return false;
    const ilink = getIlink();
    if (!ilink || typeof ilink.parseWeixinCommand !== 'function') return false;
    const cmd = ilink.parseWeixinCommand(text);
    if (!cmd) return false;
    // In regular MomoTalk chat, only intercept explicit `/` commands or active `#XXXX` approvals
    if (cmd.type === 'approval') {
      const store = getApprovalStore();
      if (!cmd.code && !store.getLatestPending()) return false;
    } else if (!text.startsWith('/')) {
      return false;
    }

    Promise.resolve().then(async () => {
      const res = await executeSlashCommand(text, { channel: 'chat', chatState });
      if (!res || !res.handled || !res.reply) return;
      const targetCid = res.switchedChatId != null ? res.switchedChatId : (chatState && chatState.id);
      const targetState = typeof window.__mmtChatState === 'function' ? window.__mmtChatState(targetCid) : chatState;
      if (targetState && typeof targetState.pushStudent === 'function') {
        targetState.pushStudent(res.reply, targetCid);
        if (typeof window.flushSaveChats === 'function') {
          try { window.flushSaveChats(true); } catch {}
        }
      }
    }).catch(() => {});

    return true;
  }

  async function processSingleInboundMessage(msg) {
    if (!msg || !msg.text) return { ok: false, reason: 'empty' };
    const rl = getReactLoop();
    const ui = getUI();
    const store = getApprovalStore();

    // Ensure Arona is default student on initial WeChat connection
    ensureDefaultAronaDuty();

    const cmdRes = await executeSlashCommand(msg.text, {
      channel: 'weixin',
      fromUserId: msg.fromUserId,
      contextToken: msg.contextToken,
    });
    if (cmdRes && cmdRes.handled) {
      const mirrorStu = cmdRes.targetStudent || getDutyStudentInfo();
      if (cmdRes.command === 'switch_student' || cmdRes.command === 'create_custom_student' || cmdRes.command === 'approval') {
        mirrorToChat(mirrorStu, msg.text, cmdRes.reply);
      }
      if (window.mmtWeixin && typeof window.mmtWeixin.sendReply === 'function') {
        await window.mmtWeixin.sendReply({ toUserId: msg.fromUserId, text: cmdRes.reply, contextToken: msg.contextToken });
      }
      return { ok: true, reply: cmdRes.reply, command: cmdRes.command };
    }

    const stu = getDutyStudentInfo();
    let finalReply = '';
    let cards = [];

    try {
      // Explicit slash tool handling reuses Phase 1-4 in-chat pipeline (suppress host modal popups on remote WeChat)
      if (msg.text.trim().startsWith('/') && ui && typeof ui.maybeHandleInChatTool === 'function' && stu.state) {
        const card = await ui.maybeHandleInChatTool(stu.state, msg.text.trim(), { disallowModal: true });
        if (card) {
          finalReply = card.summary || '已完成操作~';
          cards = [card];
        }
      }

      if (!finalReply) {
        const recentMsgs = Array.isArray(stu.history)
          ? stu.history.slice(-6).filter((h) => h && h.text).map((h) => ({
              role: h.role === 'sensei' ? 'user' : 'assistant',
              content: String(h.text).slice(0, 500),
            }))
          : [];
        const loopRes = await rl.runReActAgentLoop({
          student: stu,
          prompt: msg.text,
          messages: [
            {
              role: 'system',
              content: [
                stu.persona,
                stu.extra ? ('补充设定：' + stu.extra) : '',
                stu.memory ? ('与老师的长期记忆：' + stu.memory) : '',
              ].filter(Boolean).join('\n'),
            },
            ...recentMsgs,
          ],
          channel: 'weixin',
          ownerId: msg.fromUserId,
          approvalStore: store,
          completeFn: runCompletion,
          executeToolFn: executeReActTool,
          maxSteps: 6,
          timeoutMs: 45000,
        });
        finalReply = loopRes.finalReply;
        cards = Array.isArray(loopRes.cards) ? loopRes.cards : [];
        if (loopRes.pausedForApproval) renderLiveQueueIfOpen();
      }
    } catch (err) {
      finalReply = '「' + stu.name + '」：刚才处理这条消息时遇到一点问题（' + String((err && err.message) || err) + '），请老师确认本地模型或 AI 接口配置哦。';
    }

    mirrorToChat(stu, msg.text, finalReply, cards);
    appendWeixinMemoryNote(stu.chatId, msg.text, finalReply);

    if (window.mmtWeixin && typeof window.mmtWeixin.sendReply === 'function') {
      await window.mmtWeixin.sendReply({
        toUserId: msg.fromUserId,
        text: finalReply,
        contextToken: msg.contextToken,
      });
    }
    return { ok: true, reply: finalReply, cards };
  }

  function handleInboundMessage(msg) {
    if (!msg) return Promise.resolve({ ok: false });
    const mid = String(msg.msgId || '');
    if (mid) {
      if (handledMsgIds.has(mid)) return Promise.resolve({ ok: true, deduplicated: true });
      handledMsgIds.add(mid);
      if (handledMsgIds.size > 200) {
        const first = handledMsgIds.values().next().value;
        handledMsgIds.delete(first);
      }
    }
    inboundChain = inboundChain.then(() => processSingleInboundMessage(msg)).catch(() => ({ ok: false }));
    return inboundChain;
  }

  // ── Pure-JS Canvas QR Code Renderer ──
  function renderQrToCanvas(canvas, text) {
    if (!canvas) return false;
    const ilink = getIlink();
    if (!ilink || typeof ilink.encodeQrMatrix !== 'function') return false;
    const qr = ilink.encodeQrMatrix(String(text || ''));
    const quiet = 4;
    const modules = qr.size + quiet * 2;
    const targetPx = 220;
    const scale = Math.max(2, Math.floor(targetPx / modules));
    const dim = modules * scale;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = '#111111';
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r * qr.size + c]) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
    return true;
  }

  let qrPollTimer = null;
  function stopQrPollTimer() {
    if (qrPollTimer) {
      clearInterval(qrPollTimer);
      qrPollTimer = null;
    }
  }

  function renderLiveQueueIfOpen() {
    const queueBox = document.getElementById('mmt-wx-approval-list');
    if (!queueBox) return;
    const items = getApprovalStore().listPending();
    if (!items.length) {
      queueBox.innerHTML = '<div style="font-size:12px;opacity:.7;">当前无待确认的高危/外部操作。</div>';
      return;
    }
    queueBox.innerHTML = items.map((it) => `
      <div class="mmt-model-card" data-aid="${escHtml(it.approvalId)}">
        <div class="mmt-row" style="justify-content:space-between;">
          <strong>#${escHtml(it.code)} · ${escHtml(it.tool)}</strong>
          <span class="ci-tag">${escHtml(it.studentName || '学生')}</span>
        </div>
        <div style="font-size:12px;">${escHtml(it.summary)}</div>
        <div class="mmt-row">
          <button type="button" class="mmt-btn mmt-btn-primary mmt-wx-apr-yes" style="padding:5px 10px;font-size:12px;">批准执行</button>
          <button type="button" class="mmt-btn mmt-btn-secondary mmt-wx-apr-no" style="padding:5px 10px;font-size:12px;">拒绝</button>
        </div>
      </div>
    `).join('');

    const setCardBtnsDisabled = (cardEl, disabled) => {
      if (!cardEl) return;
      cardEl.querySelectorAll('button').forEach((b) => { b.disabled = disabled; });
    };
    queueBox.querySelectorAll('.mmt-wx-apr-yes').forEach((btn) => {
      btn.onclick = async () => {
        const cardEl = btn.closest('.mmt-model-card');
        const aid = cardEl?.dataset.aid;
        setCardBtnsDisabled(cardEl, true);
        try {
          const rl = getReactLoop();
          const res = await rl.resumeApprovedAction({
            approvalStore: getApprovalStore(),
            approvalId: aid,
            approve: true,
            executeToolFn: executeReActTool,
            completeFn: runCompletion,
          });
          toast(res.ok ? res.finalReply : res.reason, Boolean(res.ok));
          if (res.ok && window.mmtWeixin && typeof window.mmtWeixin.sendReply === 'function') {
            window.mmtWeixin.sendReply({ text: res.finalReply }).catch(() => {});
          }
        } finally {
          renderLiveQueueIfOpen();
        }
      };
    });
    queueBox.querySelectorAll('.mmt-wx-apr-no').forEach((btn) => {
      btn.onclick = async () => {
        const cardEl = btn.closest('.mmt-model-card');
        const aid = cardEl?.dataset.aid;
        setCardBtnsDisabled(cardEl, true);
        try {
          const rl = getReactLoop();
          const res = await rl.resumeApprovedAction({
            approvalStore: getApprovalStore(),
            approvalId: aid,
            approve: false,
          });
          toast(res.ok ? res.finalReply : res.reason, true);
          if (res.ok && window.mmtWeixin && typeof window.mmtWeixin.sendReply === 'function') {
            window.mmtWeixin.sendReply({ text: res.finalReply }).catch(() => {});
          }
        } finally {
          renderLiveQueueIfOpen();
        }
      };
    });
  }

  async function openWeixinModal(page) {
    const ui = getUI();
    if (!ui || !ui._helpers) return;
    stopQrPollTimer();

    const isAndroid = Boolean(window.__MMT_ANDROID);
    const isWeb = Boolean(window.__MMT_WEB);
    const hasLocalWebBridge = Boolean(isWeb && window.__MMT_WEB_PROXY === true);
    const isDesktop = !isAndroid && !isWeb;
    const canHostLocalEngine = isDesktop || hasLocalWebBridge;
    const clawbotGuideImg = (window.__MMT_FJ && window.__MMT_FJ.weixinClawBotGuide) || './__fj/weixin-clawbot-guide.jpg';

    const oc = getOpenClaw();
    const officialCmd = oc ? oc.OFFICIAL_WEIXIN_INSTALL_CMD : 'npx -y @tencent-weixin/openclaw-weixin-cli@latest install';

    if (isAndroid && cfg.mode === 'openclaw') { cfg.mode = 'direct'; saveCfg(); }
    if (isWeb && !hasLocalWebBridge) { cfg.mode = 'lan_gateway'; saveCfg(); }
    if (hasLocalWebBridge && cfg.mode !== 'direct' && cfg.mode !== 'openclaw' && cfg.mode !== 'lan_gateway') {
      cfg.mode = 'direct';
      saveCfg();
    }

    const ov = ui._helpers.createModal('mmt-weixin-overlay', '微信 × OpenClaw 自主代理中心', page);
    const body = ov.querySelector('.mmt-agent-body');
    subscribeHostEvents();
    if (typeof ov._onClose === 'function') {
      ov._onClose(stopQrPollTimer);
    } else {
      const closeBtn = ov.querySelector('.mmt-agent-close');
      if (closeBtn) {
        const origClose = closeBtn.onclick;
        closeBtn.onclick = () => {
          stopQrPollTimer();
          if (typeof origClose === 'function') origClose();
          else ov.remove();
        };
      }
    }

    const dutyStu = getDutyStudentInfo();
    const students = listAddedStudents();
    if (dutyStu.chatId != null && !cfg.dutyChatId) {
      cfg.dutyChatId = dutyStu.chatId;
      saveCfg();
    }

    const compiled = oc ? oc.compileStudentToOpenClawWorkspace({
      student: dutyStu,
      memory: dutyStu.memory,
      recentHistory: dutyStu.history,
      heartbeatCfg: { enabled: cfg.heartbeatEnabled, intervalMin: cfg.heartbeatIntervalMin, dndStartHour: cfg.dndStartHour, dndEndHour: cfg.dndEndHour },
    }) : {};

    const tabsHtml = canHostLocalEngine ? `
      <button type="button" class="mmt-agent-tab ${cfg.mode === 'direct' ? 'active' : ''}" data-wmode="direct">极速直连微信（开箱即用 · iLink）</button>
      <button type="button" class="mmt-agent-tab ${cfg.mode === 'openclaw' ? 'active' : ''}" data-wmode="openclaw">完整 OpenClaw 托管（官方插件）</button>
      ${hasLocalWebBridge ? `<button type="button" class="mmt-agent-tab ${cfg.mode === 'lan_gateway' ? 'active' : ''}" data-wmode="lan_gateway">局域网 OpenClaw 网关</button>` : ''}
    ` : (isAndroid ? `
      <button type="button" class="mmt-agent-tab ${cfg.mode === 'direct' ? 'active' : ''}" data-wmode="direct">手机内置微信引擎（开箱即用 · 前台保活）</button>
      <button type="button" class="mmt-agent-tab ${cfg.mode === 'lan_gateway' ? 'active' : ''}" data-wmode="lan_gateway">远程接管桌面 OpenClaw 网关</button>
    ` : `
      <button type="button" class="mmt-agent-tab active" data-wmode="lan_gateway">连接桌面端 MomoTalk-OpenClaw 网关</button>
    `);

    body.innerHTML = `
      <div class="mmt-agent-tabs">${tabsHtml}</div>

      <div id="mmt-wx-status-card" class="mmt-card-inline">
        <div class="ci-head">
          <strong>当前连接状态</strong>
          <span class="ci-tag" id="mmt-wx-state-pill">读取中…</span>
        </div>
        <div id="mmt-wx-state-detail" style="font-size:12px;line-height:1.6;">正在检查微信通道与主人绑定状态…</div>
        <div class="mmt-row" style="margin-top:8px;">
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-wx-unbind" style="padding:6px 10px;font-size:12px;">解绑主人微信号</button>
          <button type="button" class="mmt-btn mmt-btn-danger" id="mmt-wx-disconnect" style="padding:6px 10px;font-size:12px;">断开并注销登录</button>
        </div>
      </div>

      <!-- Mode Panel: Direct iLink -->
      <div id="mmt-wx-panel-direct" style="${cfg.mode === 'direct' ? '' : 'display:none;'}">
        <div class="mmt-model-card">
          <div style="font-size:12.5px;line-height:1.55;">
            无需 Node.js、无需配置路由器，直接通过微信官方 <code>ilinkai.weixin.qq.com</code> Bot 长轮询通道让当前学生入驻微信。
          </div>
          <div class="mmt-row">
            <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-wx-gen-qr">生成官方微信登录二维码</button>
            <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-wx-resume-poll">恢复监听</button>
          </div>
          <div id="mmt-wx-qr-wrap" style="display:none;flex-direction:column;align-items:center;gap:8px;padding:10px;border-radius:10px;background:rgba(0,0,0,.04);">
            <canvas id="mmt-wx-qr-canvas" width="220" height="220" style="border-radius:8px;background:#fff;box-shadow:0 4px 12px rgba(0,0,0,.1);"></canvas>
            <div id="mmt-wx-qr-hint" style="font-size:12px;text-align:center;">请用微信扫一扫登录…</div>
            <div id="mmt-wx-qr-url" style="font-size:11px;word-break:break-all;opacity:.75;"></div>
          </div>
          <details style="font-size:12px;margin-top:4px;">
            <summary style="cursor:pointer;font-weight:600;color:#d65571;">查看「微信 ClawBot」扫码启用时机与图示</summary>
            <div style="margin-top:8px;display:flex;flex-direction:column;align-items:center;gap:6px;">
              <div style="font-size:12px;line-height:1.55;">等待上方二维码成功展示后，打开手机微信「微信 ClawBot」点击<b>「开始扫一扫」</b>，<b>使用微信扫描展示的二维码，启用微信 ClawBot 插件后即可使用</b> OpenClaw 化的 MomoTalk。</div>
              <img src="${escHtml(clawbotGuideImg)}" alt="微信 ClawBot 扫码启用指引" style="width:100%;max-width:240px;border-radius:10px;border:1px solid rgba(128,128,140,.22);">
            </div>
          </details>
        </div>
      </div>

      <!-- Mode Panel: Managed OpenClaw CLI -->
      <div id="mmt-wx-panel-openclaw" style="${cfg.mode === 'openclaw' ? '' : 'display:none;'}">
        <div class="mmt-model-card">
          <div style="font-size:12px;font-weight:700;">内置官方 OpenClaw 微信插件安装命令</div>
          <code style="display:block;padding:8px 10px;border-radius:8px;background:#18181c;color:#9ef0c8;font-size:11.5px;word-break:break-all;">${escHtml(officialCmd)}</code>
          <div id="mmt-oc-env" style="font-size:12px;opacity:.85;">正在检测本机 Node.js (&gt;=22.13) / OpenClaw CLI / 网关端口 18789…</div>
          <label style="font-size:12px;display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="mmt-oc-cn" checked> 使用国内 npmmirror 镜像加速安装
          </label>
          <label style="font-size:12px;display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="mmt-oc-auto"> 若本机缺少 <code>openclaw</code> CLI，安装前先自动安装 <code>openclaw@latest</code>
          </label>
          <div class="mmt-row">
            <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-oc-run">一键运行官方微信连接命令</button>
            <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-oc-cancel" style="display:none;">终止安装</button>
            <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-oc-reprobe">重新检测环境</button>
          </div>
          <div id="mmt-oc-qr-box" style="display:none;flex-direction:column;align-items:center;gap:6px;padding:8px;">
            <canvas id="mmt-oc-qr-canvas" width="220" height="220" style="background:#fff;border-radius:8px;"></canvas>
            <div style="font-size:12px;">已捕获安装命令输出的微信登录二维码，请打开微信 ClawBot 点击「开始扫一扫」启用插件</div>
          </div>
          <div style="font-size:11.5px;opacity:.85;line-height:1.55;">
            扫码时机：点击「一键运行官方微信连接命令」并等待下方出现二维码后，使用微信扫描展示的二维码，启用 <b>微信 ClawBot</b> 插件后即可使用。
          </div>
          <pre class="mmt-pre" id="mmt-oc-log" style="max-height:140px;font-size:11px;">等待启动…</pre>
        </div>
      </div>

      <!-- Mode Panel: LAN / Web Gateway -->
      <div id="mmt-wx-panel-gateway" style="${cfg.mode === 'lan_gateway' ? '' : 'display:none;'}">
        <div class="mmt-model-card">
          <div style="font-size:12px;line-height:1.55;">
            ${isWeb ? '纯静态网页受浏览器 CORS 限制，无法直接长轮询腾讯域名；请输入同一局域网桌面版 MomoTalk 或 OpenClaw Gateway 地址协同对话。' : '连接桌面版 MomoTalk / OpenClaw Gateway（默认端口 18789）以共享本地工具与 MCP 能力。'}
          </div>
          <div class="mmt-field">
            <label>桌面 OpenClaw Gateway 地址</label>
            <input type="text" class="mmt-input" id="mmt-wx-gw-url" value="${escHtml(cfg.lanGatewayUrl || 'http://127.0.0.1:18789')}" placeholder="http://192.168.x.x:18789">
          </div>
          <div class="mmt-row">
            <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-wx-gw-test">保存并测试网关连通性</button>
          </div>
          <div id="mmt-wx-gw-msg" style="font-size:12px;"></div>
        </div>
      </div>

      <!-- Duty Student & Persona Workspace Sync -->
      <div class="mmt-model-card">
        <div class="mmt-field">
          <label>微信值班学生（默认阿洛娜，支持发送 <code>/学生：“学生名字”</code> 动态切换或自动添加）</label>
          <select class="mmt-select" id="mmt-wx-duty-stu">
            ${students.length ? students.map((s) => `<option value="${escHtml(s.id)}">${escHtml(s.name)}${s.nameCn && s.nameCn !== s.name ? ` (${escHtml(s.nameCn)})` : ''}</option>`).join('') : '<option value="">请先在 MomoTalk 主界面添加学生</option>'}
          </select>
        </div>
        <div class="mmt-row">
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-wx-sync-ws">同步人设与记忆到 OpenClaw</button>
        </div>
        <details style="font-size:12px;">
          <summary style="cursor:pointer;font-weight:600;">预览编译后的 OpenClaw SOUL.md &amp; MEMORY.md</summary>
          <pre class="mmt-pre" id="mmt-wx-soul-prev" style="margin-top:6px;max-height:160px;">${escHtml((compiled['SOUL.md'] || '') + '\n\n' + (compiled['MEMORY.md'] || ''))}</pre>
        </details>
      </div>

      <!-- Proactive Heartbeat (default OFF, with explicit token warning) -->
      <div class="mmt-model-card">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="mmt-wx-hb-enable" ${cfg.heartbeatEnabled ? 'checked' : ''}>
          像真人一样在微信主动发问候消息（Heartbeat，默认关闭）
        </label>
        <div style="font-size:11.5px;opacity:.78;">开启后会定时结合学生人设与记忆调用模型；避开免打扰时段后向绑定微信号发送简短问候。</div>
        <div class="mmt-row">
          <div class="mmt-field" style="width:92px;"><label>最小间隔(分)</label><input type="number" class="mmt-input" id="mmt-wx-hb-int" min="30" max="1440" value="${Number(cfg.heartbeatIntervalMin || 180)}"></div>
          <div class="mmt-field" style="width:92px;"><label>免打扰起(时)</label><input type="number" class="mmt-input" id="mmt-wx-hb-ds" min="0" max="23" value="${Number(cfg.dndStartHour ?? 23)}"></div>
          <div class="mmt-field" style="width:92px;"><label>免打扰止(时)</label><input type="number" class="mmt-input" id="mmt-wx-hb-de" min="0" max="23" value="${Number(cfg.dndEndHour ?? 8)}"></div>
        </div>
      </div>

      <!-- Tiered Remote Approval Queue -->
      <div class="mmt-model-card">
        <div style="font-size:12.5px;font-weight:700;">高危/外部操作待审批队列（支持微信回复 <code>确认 #XXXX</code>）</div>
        <div id="mmt-wx-approval-list" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>
    `;

    // Bind mode tabs
    const panelDirect = body.querySelector('#mmt-wx-panel-direct');
    const panelOpenClaw = body.querySelector('#mmt-wx-panel-openclaw');
    const panelGateway = body.querySelector('#mmt-wx-panel-gateway');
    body.querySelectorAll('[data-wmode]').forEach((tab) => {
      tab.onclick = () => {
        cfg.mode = tab.dataset.wmode;
        saveCfg();
        body.querySelectorAll('[data-wmode]').forEach((t) => t.classList.toggle('active', t === tab));
        panelDirect.style.display = cfg.mode === 'direct' ? '' : 'none';
        panelOpenClaw.style.display = cfg.mode === 'openclaw' ? '' : 'none';
        panelGateway.style.display = cfg.mode === 'lan_gateway' ? '' : 'none';
      };
    });

    const pillEl = body.querySelector('#mmt-wx-state-pill');
    const detailEl = body.querySelector('#mmt-wx-state-detail');

    async function refreshStatus() {
      if (!window.mmtWeixin || typeof window.mmtWeixin.status !== 'function') {
        pillEl.textContent = '桥接不可用';
        return;
      }
      try {
        const st = await window.mmtWeixin.status();
        pillEl.textContent = st.connected ? '在线监听中' : (st.hasCredentials ? '已绑定凭证·待连接' : '未连接微信');
        detailEl.textContent = [
          st.botId ? ('Bot ID: ' + st.botId) : '尚未扫码绑定官方 Bot',
          st.ownerUserId ? ('已锁定唯一主人微信号：' + st.ownerUserId) : '主人保护：收到首条消息时自动锁定唯一微信号',
          st.lastError ? ('最近状态提示：' + st.lastError) : '',
        ].filter(Boolean).join(' ｜ ');
      } catch (err) {
        pillEl.textContent = '状态读取异常';
        detailEl.textContent = String((err && err.message) || err);
      }
    }

    async function probeOpenClaw() {
      const envBox = body.querySelector('#mmt-oc-env');
      if (!envBox || !window.mmtWeixin || typeof window.mmtWeixin.inspectOpenClaw !== 'function') return;
      try {
        const info = await window.mmtWeixin.inspectOpenClaw();
        envBox.innerHTML = [
          `Node: <b>${escHtml(info.nodeVersion || '未知')}</b> (${info.nodeOk ? '满足 >=22.13' : '建议升级 Node >=22.13'})`,
          `OpenClaw CLI: <b>${info.openclawInstalled ? escHtml(info.openclawVersion || '已安装') : '未检测到'}</b>`,
          `网关 18789: <b>${info.gatewayReachable ? '运行中' : '未启动'}</b>`,
        ].join(' ｜ ');
      } catch (err) {
        envBox.textContent = '环境检测失败：' + String((err && err.message) || err);
      }
    }

    refreshStatus();
    if (canHostLocalEngine) probeOpenClaw();
    renderLiveQueueIfOpen();

    // Direct QR Login
    const qrWrap = body.querySelector('#mmt-wx-qr-wrap');
    const qrCanvas = body.querySelector('#mmt-wx-qr-canvas');
    const qrHint = body.querySelector('#mmt-wx-qr-hint');
    const qrUrlEl = body.querySelector('#mmt-wx-qr-url');
    let qrGen = 0;

    body.querySelector('#mmt-wx-gen-qr').onclick = async () => {
      if (!window.mmtWeixin) return;
      const myGen = ++qrGen;
      stopQrPollTimer();
      qrWrap.style.display = 'flex';
      qrHint.textContent = '正在向 ilinkai.weixin.qq.com 申请登录二维码…';
      const r = await window.mmtWeixin.startDirectQr({});
      if (myGen !== qrGen || !document.body.contains(ov)) return;
      if (!r || !r.ok) {
        qrHint.textContent = '申请失败：' + ((r && r.error) || '未知错误');
        return;
      }
      if (r.qrcodeImgContent) {
        renderQrToCanvas(qrCanvas, r.qrcodeImgContent);
        qrUrlEl.textContent = r.qrcodeImgContent;
      }
      qrHint.textContent = '请用自己的微信扫一扫，并在手机上确认登录…';
      let qrPollInFlight = false;
      qrPollTimer = setInterval(async () => {
        if (myGen !== qrGen || !document.body.contains(ov)) { stopQrPollTimer(); return; }
        if (qrPollInFlight) return;
        qrPollInFlight = true;
        try {
          const st = await window.mmtWeixin.pollDirectQr({ qrcode: r.qrcode, baseUrl: r.baseUrl });
          if (myGen !== qrGen || !st || !st.ok) return;
          if (st.status === 'scanned') {
            qrHint.textContent = '已扫码！请在微信客户端点击确认登录…';
          } else if (st.status === 'expired') {
            stopQrPollTimer();
            qrHint.textContent = '二维码已过期，请点击按钮重新生成。';
          } else if (st.status === 'confirmed') {
            stopQrPollTimer();
            qrHint.textContent = '登录成功！值班学生已在微信上线~';
            toast('微信官方 Bot 登录并上线成功', true);
            await refreshStatus();
          }
        } catch {} finally {
          qrPollInFlight = false;
        }
      }, 2000);
    };

    body.querySelector('#mmt-wx-resume-poll').onclick = async () => {
      if (!window.mmtWeixin) return;
      const r = await window.mmtWeixin.connectDirect();
      toast(r && r.ok ? '已恢复微信长轮询监听' : ('恢复失败：' + ((r && r.error) || '未登录')), Boolean(r && r.ok));
      await refreshStatus();
    };

    body.querySelector('#mmt-wx-unbind').onclick = async () => {
      if (!window.mmtWeixin) return;
      await window.mmtWeixin.unbindOwner();
      toast('已清除主人微信号绑定，下一位发送消息的微信将重新绑定为唯一主人', true);
      await refreshStatus();
    };

    body.querySelector('#mmt-wx-disconnect').onclick = async () => {
      if (!window.mmtWeixin) return;
      stopQrPollTimer();
      await window.mmtWeixin.disconnect({ clearCredentials: true });
      toast('已断开微信连接并清除本地凭据', true);
      await refreshStatus();
    };

    // Managed OpenClaw CLI controls
    const ocRunBtn = body.querySelector('#mmt-oc-run');
    const ocCancelBtn = body.querySelector('#mmt-oc-cancel');
    const ocReprobeBtn = body.querySelector('#mmt-oc-reprobe');
    const ocLogEl = body.querySelector('#mmt-oc-log');
    if (ocReprobeBtn) ocReprobeBtn.onclick = probeOpenClaw;
    if (ocRunBtn) {
      ocRunBtn.onclick = async () => {
        if (!window.mmtWeixin || typeof window.mmtWeixin.runOpenClawInstall !== 'function') return;
        ocLogEl.textContent = '';
        ocRunBtn.disabled = true;
        ocCancelBtn.style.display = '';
        const res = await window.mmtWeixin.runOpenClawInstall({
          useChinaRegistry: body.querySelector('#mmt-oc-cn').checked,
          autoInstallOpenClaw: body.querySelector('#mmt-oc-auto').checked,
        });
        if (!res || !res.ok) {
          ocRunBtn.disabled = false;
          ocCancelBtn.style.display = 'none';
          toast('启动安装失败', false);
        }
      };
    }
    if (ocCancelBtn) {
      ocCancelBtn.onclick = async () => {
        await window.mmtWeixin?.cancelInstall?.();
        ocRunBtn.disabled = false;
        ocCancelBtn.style.display = 'none';
      };
    }

    // Gateway test button
    const gwTestBtn = body.querySelector('#mmt-wx-gw-test');
    if (gwTestBtn) {
      gwTestBtn.onclick = async () => {
        cfg.lanGatewayUrl = body.querySelector('#mmt-wx-gw-url').value.trim();
        saveCfg();
        const msgBox = body.querySelector('#mmt-wx-gw-msg');
        msgBox.textContent = '正在探测网关…';
        try {
          const r = await window.mmtWeixin.status();
          msgBox.textContent = r.connected ? '网关已连通！可通过代理协作对话。' : ('未连通网关：' + (r.lastError || '请先启动桌面 OpenClaw'));
        } catch (err) {
          msgBox.textContent = '探测异常：' + String((err && err.message) || err);
        }
      };
    }

    // Duty student select & Workspace sync
    const dutySel = body.querySelector('#mmt-wx-duty-stu');
    if (cfg.dutyChatId && [...dutySel.options].some((o) => o.value === String(cfg.dutyChatId))) {
      dutySel.value = String(cfg.dutyChatId);
    }
    dutySel.onchange = async () => {
      cfg.dutyChatId = dutySel.value;
      saveCfg();
      const s = getDutyStudentInfo();
      const prevEl = body.querySelector('#mmt-wx-soul-prev');
      if (oc && prevEl) {
        const comp = oc.compileStudentToOpenClawWorkspace({
          student: s,
          memory: s.memory,
          recentHistory: s.history,
          heartbeatCfg: { enabled: cfg.heartbeatEnabled, intervalMin: cfg.heartbeatIntervalMin, dndStartHour: cfg.dndStartHour, dndEndHour: cfg.dndEndHour },
        });
        prevEl.textContent = (comp['SOUL.md'] || '') + '\n\n' + (comp['MEMORY.md'] || '');
      }
      if (cfg.autoSyncWorkspace) await syncDutyWorkspace(s).catch(() => {});
      toast('已切换微信值班学生为：' + s.name, true);
    };

    body.querySelector('#mmt-wx-sync-ws').onclick = async () => {
      const s = getDutyStudentInfo();
      const res = await syncDutyWorkspace(s);
      toast(res && res.ok !== false ? ('已同步 SOUL/MEMORY/AGENTS/HEARTBEAT 到 OpenClaw 工作区' + (res.workspaceDir ? ` (${res.workspaceDir})` : '')) : ('同步失败：' + ((res && res.error) || '')), Boolean(res && res.ok !== false));
    };

    // Heartbeat toggle with explicit token warning confirmation
    const hbToggle = body.querySelector('#mmt-wx-hb-enable');
    hbToggle.onchange = () => {
      if (hbToggle.checked) {
        const confirmed = typeof window.confirm === 'function'
          ? window.confirm('开启微信主动发消息（Heartbeat）会定时调用大模型，可能产生额外 Token 消耗。是否确认开启？')
          : true;
        if (!confirmed) {
          hbToggle.checked = false;
          return;
        }
      }
      cfg.heartbeatEnabled = hbToggle.checked;
      saveCfg();
      syncHeartbeatLoop();
      if (cfg.autoSyncWorkspace) syncDutyWorkspace().catch(() => {});
      toast(cfg.heartbeatEnabled ? '已开启微信定时主动关心（Heartbeat）' : '已关闭微信主动发消息', true);
    };

    const hbInt = body.querySelector('#mmt-wx-hb-int');
    const hbDs = body.querySelector('#mmt-wx-hb-ds');
    const hbDe = body.querySelector('#mmt-wx-hb-de');
    const parseHour = (raw, fallback) => {
      if (raw === '' || raw == null) return fallback;
      const n = Number(raw);
      return Number.isFinite(n) ? Math.max(0, Math.min(23, Math.trunc(n))) : fallback;
    };
    [hbInt, hbDs, hbDe].forEach((el) => {
      el.onchange = () => {
        const iv = Number(hbInt.value);
        cfg.heartbeatIntervalMin = Number.isFinite(iv) ? Math.max(30, Math.min(1440, Math.round(iv))) : 180;
        cfg.dndStartHour = parseHour(hbDs.value, 23);
        cfg.dndEndHour = parseHour(hbDe.value, 8);
        saveCfg();
      };
    });
  }

  // Subscribe to native / Electron Weixin events (lazy in Web Proxy mode when idle)
  let hostEventsSubscribed = false;
  function subscribeHostEvents() {
    if (hostEventsSubscribed) return;
    if (!window.mmtWeixin || typeof window.mmtWeixin.onEvent !== 'function') return;
    hostEventsSubscribed = true;
    window.mmtWeixin.onEvent((ev, evName) => {
      if (!ev || (evName && evName !== 'mmt-weixin:event')) return;
      if (ev.type === 'inbound' && ev.message) {
        handleInboundMessage(ev.message);
      } else if (ev.type === 'install_log') {
        const logEl = document.getElementById('mmt-oc-log');
        if (logEl) {
          logEl.textContent = (logEl.textContent + String(ev.chunk || '')).slice(-6000);
          logEl.scrollTop = logEl.scrollHeight;
        }
      } else if (ev.type === 'install_qr' && ev.qrUrl) {
        const box = document.getElementById('mmt-oc-qr-box');
        const cvs = document.getElementById('mmt-oc-qr-canvas');
        if (box && cvs) {
          box.style.display = 'flex';
          renderQrToCanvas(cvs, ev.qrUrl);
        }
      } else if (ev.type === 'install_done') {
        const runBtn = document.getElementById('mmt-oc-run');
        const cancelBtn = document.getElementById('mmt-oc-cancel');
        if (runBtn) runBtn.disabled = false;
        if (cancelBtn) cancelBtn.style.display = 'none';
        const ok = Boolean(ev.result && ev.result.ok);
        toast(ok ? 'OpenClaw 官方微信插件安装完成！' : ('安装已结束：' + ((ev.result && ev.result.error) || '请查看日志')), ok);
      } else if (ev.type === 'status') {
        const pillEl = document.getElementById('mmt-wx-state-pill');
        if (pillEl && ev.status) {
          pillEl.textContent = ev.status.connected ? '在线监听中' : (ev.status.hasCredentials ? '已绑定凭证·待连接' : '未连接微信');
        }
      }
    });
  }

  // Proactive Heartbeat loop (only scheduled when heartbeatEnabled === true)
  let heartbeatTimer = null;
  let heartbeatInFlight = false;
  function syncHeartbeatLoop() {
    if (!cfg.heartbeatEnabled) {
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
      return;
    }
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(async () => {
      if (!cfg.heartbeatEnabled) { syncHeartbeatLoop(); return; }
      if (heartbeatInFlight) return;
      const oc = getOpenClaw();
      if (!oc || !window.mmtWeixin || typeof window.mmtWeixin.status !== 'function') return;
      heartbeatInFlight = true;
      try {
        const st = await window.mmtWeixin.status();
        const elig = oc.evaluateHeartbeatEligibility({
          enabled: cfg.heartbeatEnabled,
          connected: st && st.connected,
          ownerUserId: st && st.ownerUserId,
          hasContextToken: st && st.hasContextToken,
          intervalMin: cfg.heartbeatIntervalMin,
          dndStartHour: cfg.dndStartHour,
          dndEndHour: cfg.dndEndHour,
          lastHeartbeatAtMs: cfg.lastHeartbeatAtMs,
        }, new Date());
        if (!elig.eligible) return;

        const stu = getDutyStudentInfo();
        const res = await runCompletion([
          {
            role: 'system',
            content: `${stu.persona}\n${stu.memory ? ('记忆：' + stu.memory) : ''}\n请以「${stu.name}」的口吻给老师发一句温暖简短的微信日常关心（不超过 55 字）。`,
          },
          { role: 'user', content: '请自然生成一条主动问候消息。' },
        ], { temperature: 0.85 });
        const text = String((res && res.text) || '').trim();
        if (!text) return;
        const sent = await window.mmtWeixin.sendReply({ toUserId: st.ownerUserId, text });
        if (sent && sent.ok) {
          cfg.lastHeartbeatAtMs = Date.now();
          saveCfg();
          if (stu.state && typeof stu.state.pushStudent === 'function') {
            stu.state.pushStudent('[微信·主动问候] ' + text, stu.chatId);
            if (typeof window.flushSaveChats === 'function') { try { window.flushSaveChats(false); } catch {} }
          }
        }
      } catch {} finally {
        heartbeatInFlight = false;
      }
    }, 300000);
  }

  function mountMoreEntry() {
    const moreMain = document.getElementById('more-tools-list') || document.querySelector('#more-main .more-list:last-of-type') || document.querySelector('#more-main .more-list');
    if (moreMain && !document.getElementById('mmt-more-weixin-entry')) {
      const row = document.createElement('button');
      row.type = 'button';
      row.id = 'mmt-more-weixin-entry';
      row.dataset.search = 'WeChat 微信 Weixin OpenClaw';
      row.className = 'more-list-item';
      const labels = {"zh-CN": "微信与 OpenClaw", "zh-TW": "微信與 OpenClaw", "en": "WeChat & OpenClaw", "ja": "WeChat と OpenClaw"};
      row.innerHTML = `<span class="mmt-ico mmt-ico-box"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3h20v14H9l-6 5v-5H2zm4 6v2h2V9zm5 0v2h2V9zm5 0v2h2V9z"/></svg></span>
        <span>${labels[window.__MMT_LOCALE] || labels['zh-CN']}</span><span class="more-arrow" aria-hidden="true">›</span>`;
      row.onclick = () => {
        if (window.openMoreSubpage) window.openMoreSubpage('weixin', labels[window.__MMT_LOCALE] || labels['zh-CN'], openWeixinModal);
        else openWeixinModal();
      };
      moreMain.appendChild(row);
      window.filterMoreSettings?.();
    }
  }

  function registerHandler() {
    const ui = getUI();
    if (ui && typeof ui.registerToolHandler === 'function') {
      ui.registerToolHandler('weixin_openclaw', () => openWeixinModal());
      return true;
    }
    return false;
  }

  function bootstrap() {
    const initialRegOk = registerHandler();
    mountMoreEntry();
    if (!window.__MMT_WEB_PROXY || cfg.heartbeatEnabled) {
      subscribeHostEvents();
    } else if (window.mmtWeixin && typeof window.mmtWeixin.status === 'function') {
      window.mmtWeixin.status().then((st) => {
        if (st && (st.connected || st.hasCredentials)) subscribeHostEvents();
      }).catch(() => {});
    }
    syncHeartbeatLoop();
    if (!(initialRegOk && document.getElementById('mmt-more-weixin-entry'))) {
      let tries = 0;
      const t = setInterval(() => {
        const regOk = registerHandler();
        mountMoreEntry();
        if ((regOk && document.getElementById('mmt-more-weixin-entry')) || ++tries > 20) {
          clearInterval(t);
        }
      }, 500);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
    else bootstrap();
  }

  window.mmtWeixinUI = {
    openModal: openWeixinModal,
    getConfig: () => ({ ...cfg }),
    setConfig: (patch) => { cfg = { ...cfg, ...(patch || {}) }; saveCfg(); return { ...cfg }; },
    handleInboundMessage,
    executeSlashCommand,
    tryHandleChatSlashCommand,
    renderQrToCanvas,
    getApprovalStore,
    safeEvalArithmetic,
  };
})();
