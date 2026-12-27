/**
 * MomoTalk Agent Phase 5 Bounded Multi-Step ReAct Loop & Remote Approval Store (UMD, zero external dependencies).
 * Upgrades MomoTalk from single-turn routing to autonomous multi-step reasoning, tool chaining,
 * self-correction on tool error, and strict permission boundaries (#XXXX WeChat / in-app approval).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtAgentReactLoop = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_MAX_STEPS = 6;
  var DEFAULT_TIMEOUT_MS = 45000;
  var DEFAULT_APPROVAL_TTL_MS = 180000;

  var TOOL_RISK_LEVEL = Object.freeze({
    calculator: 'safe',
    get_current_time: 'safe',
    get_device_status: 'safe',
    fetch_public_url: 'safe',
    writing_aid: 'safe',
    translate: 'safe',
    scam_detector: 'safe',
    code_sandbox: 'safe',
    image_upscale: 'safe',
    bg_remove: 'safe',
    object_eraser: 'safe',
    media_search: 'safe',
    video_moment: 'safe',
    image_gen: 'safe',
    music_gen: 'safe',
    video_gen: 'safe',
    switch_student: 'safe',
    read_memory: 'safe',
    set_reminder_alarm: 'safe',
    mcp_call: 'approval_required',
    openclaw_exec: 'approval_required',
    desktop_file_write: 'approval_required',
    share_or_open_url: 'approval_required',
    shell_command: 'approval_required',
  });

  function getToolRiskLevel(toolName) {
    var k = String(toolName || '').trim().toLowerCase();
    return TOOL_RISK_LEVEL[k] || 'approval_required';
  }

  /**
   * Parses `[TOOL:name]{...}[/TOOL]` directives from LLM output.
   */
  function parseToolCallsFromText(text) {
    var raw = String(text || '');
    var out = [];
    var re = /\[TOOL:([a-z0-9_]+)\]([\s\S]*?)\[\/TOOL\]/gi;
    var m;
    while ((m = re.exec(raw)) !== null) {
      var tool = String(m[1] || '').trim().toLowerCase();
      var argStr = String(m[2] || '').trim();
      var args = {};
      if (argStr) {
        try {
          args = JSON.parse(argStr);
        } catch (_) {
          args = { raw: argStr };
        }
      }
      out.push({ tool: tool, args: args, rawTag: m[0] });
    }
    return out;
  }

  function stripToolTags(text) {
    return String(text || '').replace(/\[TOOL:[a-z0-9_]+\][\s\S]*?\[\/TOOL\]/gi, '').trim();
  }

  function extractCompletionText(raw) {
    if (typeof raw === 'string') return raw;
    if (raw && typeof raw === 'object') return String(raw.text || raw.content || '');
    return '';
  }

  /**
   * Persistent / in-memory store for 4-digit remote & local tool confirmation codes (`#XXXX`).
   */
  function createApprovalStore(initialEntries) {
    var map = Object.create(null);
    var MAX_STORE_ENTRIES = 50;
    var RESOLVED_TTL_MS = 600000;
    if (Array.isArray(initialEntries)) {
      for (var i = 0; i < initialEntries.length; i++) {
        var e = initialEntries[i];
        if (e && e.approvalId) map[e.approvalId] = Object.assign({}, e);
      }
    }

    function pruneExpired(nowMs) {
      var t = nowMs || Date.now();
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var item = map[k];
        if (!item) continue;
        if (item.status === 'pending' && item.expiresAt <= t) {
          item.status = 'expired';
          item.resolvedAt = item.expiresAt;
        }
        if (item.status !== 'pending') {
          var refTime = Number(item.resolvedAt || item.expiresAt || item.createdAt || 0);
          if (refTime > 0 && (t - refTime) > RESOLVED_TTL_MS) {
            delete map[k];
          }
        }
      }
      var remKeys = Object.keys(map);
      if (remKeys.length > MAX_STORE_ENTRIES) {
        remKeys.sort(function (a, b) {
          var ia = map[a];
          var ib = map[b];
          var pa = ia && ia.status === 'pending' ? 1 : 0;
          var pb = ib && ib.status === 'pending' ? 1 : 0;
          if (pa !== pb) return pa - pb;
          return ((ia && ia.createdAt) || 0) - ((ib && ib.createdAt) || 0);
        });
        for (var j = 0; j < remKeys.length - MAX_STORE_ENTRIES; j++) {
          delete map[remKeys[j]];
        }
      }
    }

    function generateUniqueCode() {
      for (var attempt = 0; attempt < 20; attempt++) {
        var code = String(1000 + Math.floor(Math.random() * 9000));
        var collision = false;
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i++) {
          var it = map[keys[i]];
          if (it && it.status === 'pending' && it.code === code) {
            collision = true;
            break;
          }
        }
        if (!collision) return code;
      }
      return String(1000 + (Date.now() % 9000));
    }

    function createPending(spec) {
      var s = spec || {};
      var now = Number(s.nowMs || Date.now());
      pruneExpired(now);
      var ttlMs = Math.max(15000, Math.min(600000, Number(s.ttlMs || DEFAULT_APPROVAL_TTL_MS)));
      var code = String(s.forcedCode || generateUniqueCode());
      var id = String(s.approvalId || ('apr_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 6)));
      var rec = {
        approvalId: id,
        code: code,
        tool: String(s.tool || ''),
        args: s.args || {},
        summary: String(s.summary || ('请求执行受保护工具：' + String(s.tool || ''))),
        channel: String(s.channel || 'chat'),
        ownerId: String(s.ownerId || ''),
        studentName: String(s.studentName || ''),
        resumeContext: s.resumeContext || null,
        createdAt: now,
        expiresAt: now + ttlMs,
        status: 'pending',
      };
      map[id] = rec;
      return Object.assign({}, rec);
    }

    function findPendingByCode(codeRaw, nowMs) {
      var code = String(codeRaw || '').replace(/^#/, '').trim();
      pruneExpired(nowMs);
      var keys = Object.keys(map);
      for (var i = keys.length - 1; i >= 0; i--) {
        var rec = map[keys[i]];
        if (rec && rec.status === 'pending' && rec.code === code) return rec;
      }
      return null;
    }

    function resolveApproval(opts) {
      var o = opts || {};
      var now = Number(o.nowMs || Date.now());
      pruneExpired(now);
      var rec = o.approvalId ? map[o.approvalId] : findPendingByCode(o.code, now);
      if (!rec) {
        return { ok: false, reason: '未找到对应的待审批请求或确认码已失效' };
      }
      if (rec.status === 'expired' || rec.expiresAt <= now) {
        rec.status = 'expired';
        return { ok: false, reason: '确认码已超时自动失效，请重新发起请求', record: Object.assign({}, rec) };
      }
      if (rec.status !== 'pending') {
        return { ok: false, reason: '该请求已处理（状态：' + rec.status + '）', record: Object.assign({}, rec) };
      }
      if (rec.ownerId && o.ownerId && rec.ownerId !== o.ownerId) {
        return { ok: false, reason: '身份校验未通过：仅绑定主人微信号有权审批该操作' };
      }
      if (o.code && String(o.code).replace(/^#/, '').trim() !== rec.code) {
        return { ok: false, reason: '确认码不匹配' };
      }
      rec.status = o.approve ? 'approved' : 'rejected';
      rec.resolvedAt = now;
      return { ok: true, approved: Boolean(o.approve), record: Object.assign({}, rec) };
    }

    function getLatestPending(ownerId) {
      pruneExpired(Date.now());
      var keys = Object.keys(map);
      for (var i = keys.length - 1; i >= 0; i--) {
        var r = map[keys[i]];
        if (r && r.status === 'pending' && (!ownerId || !r.ownerId || r.ownerId === ownerId)) {
          return Object.assign({}, r);
        }
      }
      return null;
    }

    function listPending() {
      pruneExpired(Date.now());
      var out = [];
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) {
        var r = map[keys[i]];
        if (r && r.status === 'pending') out.push(Object.assign({}, r));
      }
      return out;
    }

    return {
      createPending: createPending,
      resolveApproval: resolveApproval,
      findPendingByCode: findPendingByCode,
      getLatestPending: getLatestPending,
      listPending: listPending,
      pruneExpired: pruneExpired,
    };
  }

  function buildReActSystemGuidance(studentName) {
    return (
      '你正在作为「' + (studentName || '学生') + '」运行在 MomoTalk 多步自主代理模式下。' +
      '若需要借助工具完成多步任务，请在回复中按需输出 `[TOOL:工具名]{"arg":"val"}[/TOOL]`；' +
      '系统执行后会通过 `[OBSERVATION]...[/OBSERVATION]` 返回结果给你，你最多可连续规划多步直至给出最终亲切回复。' +
      '可用安全工具：calculator, get_current_time, get_device_status, fetch_public_url, writing_aid, translate, scam_detector, image_gen, music_gen, video_gen, set_reminder_alarm, switch_student。' +
      '外部/高危工具（mcp_call, openclaw_exec, desktop_file_write, share_or_open_url）会触发用户确认码审批。' +
      '如果已得到足够信息，请直接用角色口吻回答老师，不要再输出 `[TOOL:...]`。'
    );
  }

  /**
   * Executes bounded ReAct agent reasoning loop (maxSteps, timeout, error retry, approval pause).
   */
  async function runReActAgentLoop(opts) {
    var o = opts || {};
    var completeFn = o.completeFn;
    var executeToolFn = o.executeToolFn;
    if (typeof completeFn !== 'function') throw new Error('runReActAgentLoop requires completeFn');

    var student = o.student && typeof o.student === 'object' ? o.student : { name: '学生' };
    var studentName = String(student.name || '学生');
    var maxSteps = Math.max(1, Math.min(10, Number(o.maxSteps || DEFAULT_MAX_STEPS)));
    var timeoutMs = Math.max(3000, Number(o.timeoutMs || DEFAULT_TIMEOUT_MS));
    var startMs = Date.now();
    var store = o.approvalStore || createApprovalStore();

    var messages = Array.isArray(o.messages) ? o.messages.map(function (m) { return Object.assign({}, m); }) : [];
    if (messages.length === 0 || messages[0].role !== 'system') {
      var personaLines = [];
      if (student.persona) personaLines.push(student.persona);
      if (student.extra) personaLines.push('补充设定：' + student.extra);
      if (student.memory) personaLines.push('长期记忆：' + student.memory);
      personaLines.push(buildReActSystemGuidance(studentName));
      messages.unshift({ role: 'system', content: personaLines.join('\n') });
    } else if (messages[0].content.indexOf('[OBSERVATION]') === -1) {
      messages[0].content = messages[0].content + '\n\n' + buildReActSystemGuidance(studentName);
    }

    if (o.prompt) {
      messages.push({ role: 'user', content: String(o.prompt) });
    }

    var stepsTrace = [];
    var collectedCards = [];
    var finalReply = '';
    var errorRetries = 0;

    for (var step = 0; step < maxSteps; step++) {
      if (Date.now() - startMs > timeoutMs) {
        finalReply = finalReply || ('「' + studentName + '」：思考超时了，我先把目前已拿到的结果汇报给老师哦。');
        break;
      }

      var rawOut = await completeFn(messages, { step: step, maxSteps: maxSteps, student: student });
      var assistantText = '';
      var structuredCalls = [];

      if (typeof rawOut === 'string') {
        assistantText = rawOut;
        structuredCalls = parseToolCallsFromText(rawOut);
      } else if (rawOut && typeof rawOut === 'object') {
        assistantText = String(rawOut.text || rawOut.content || '');
        if (Array.isArray(rawOut.tool_calls) && rawOut.tool_calls.length) {
          structuredCalls = rawOut.tool_calls.map(function (tc) {
            return { tool: String(tc.tool || tc.name || '').toLowerCase(), args: tc.args || tc.arguments || {} };
          });
        } else {
          structuredCalls = parseToolCallsFromText(assistantText);
        }
      }

      if (structuredCalls.length === 0) {
        finalReply = stripToolTags(assistantText) || ('「' + studentName + '」：好哒，我已经处理完啦~');
        stepsTrace.push({ step: step + 1, type: 'final_answer', text: finalReply });
        break;
      }

      var call = structuredCalls[0];
      var risk = getToolRiskLevel(call.tool);
      messages.push({ role: 'assistant', content: assistantText || ('[TOOL:' + call.tool + ']' + JSON.stringify(call.args || {}) + '[/TOOL]') });

      if (risk !== 'safe') {
        var summaryText = '高危/外部工具「' + call.tool + '」，参数：' + JSON.stringify(call.args || {}).slice(0, 140);
        var pending = store.createPending({
          tool: call.tool,
          args: call.args || {},
          summary: summaryText,
          channel: o.channel || 'chat',
          ownerId: o.ownerId || '',
          studentName: studentName,
          resumeContext: { messages: messages, student: student, stepsTrace: stepsTrace.slice() },
        });
        stepsTrace.push({ step: step + 1, type: 'approval_paused', tool: call.tool, code: pending.code });
        var promptForUser =
          '【需要你的安全确认】\n' +
          studentName + ' 申请执行受保护操作：' + summaryText + '\n' +
          '请在 3 分钟内回复「确认 #' + pending.code + '」放行，或回复「取消」终止。';
        return {
          pausedForApproval: true,
          pendingApproval: pending,
          promptForUser: promptForUser,
          finalReply: promptForUser,
          stepsTrace: stepsTrace,
          cards: collectedCards,
        };
      }

      if (typeof executeToolFn !== 'function') {
        messages.push({ role: 'user', content: '[OBSERVATION]{"ok":false,"error":"工具执行器未注册"}[/OBSERVATION]' });
        stepsTrace.push({ step: step + 1, type: 'tool_error', tool: call.tool, error: 'no executor' });
        continue;
      }

      var toolRes;
      try {
        toolRes = await executeToolFn(call.tool, call.args || {}, { student: student, step: step });
        if (toolRes && toolRes.card) collectedCards.push(toolRes.card);
        if (toolRes && toolRes.ok === false) {
          errorRetries += 1;
          stepsTrace.push({ step: step + 1, type: 'tool_error', tool: call.tool, error: toolRes.error || 'failed' });
          messages.push({
            role: 'user',
            content: '[OBSERVATION]{"ok":false,"error":' + JSON.stringify(String(toolRes.error || '执行失败')) + '}[/OBSERVATION]\n' +
              (errorRetries <= 2 ? '请检查原因并尝试换种参数或修正一次后重试，或向老师说明。' : '重试已达上限，请直接用角色语气向老师解释原因。'),
          });
        } else {
          stepsTrace.push({ step: step + 1, type: 'tool_ok', tool: call.tool, result: toolRes });
          var obsPayload = typeof toolRes === 'string'
            ? toolRes
            : JSON.stringify(toolRes && toolRes.result !== undefined ? toolRes.result : (toolRes || { ok: true }));
          messages.push({
            role: 'user',
            content: '[OBSERVATION]' + obsPayload.slice(0, 2400) + '[/OBSERVATION]',
          });
        }
      } catch (err) {
        errorRetries += 1;
        var errMsg = String((err && err.message) || err);
        stepsTrace.push({ step: step + 1, type: 'tool_error', tool: call.tool, error: errMsg });
        messages.push({
          role: 'user',
          content: '[OBSERVATION]{"ok":false,"error":' + JSON.stringify(errMsg) + '}[/OBSERVATION]',
        });
      }
    }

    if (!finalReply) {
      var fallbackOut = await completeFn(
        messages.concat([{ role: 'user', content: '请停止继续调用工具，直接用角色语气汇总现有观察结果给老师。' }]),
        { finalFallback: true, student: student }
      );
      finalReply = stripToolTags(extractCompletionText(fallbackOut)) || ('「' + studentName + '」：我已经整理完所有步骤的结果啦，老师请看~');
      stepsTrace.push({ step: maxSteps, type: 'final_summary', text: finalReply });
    }

    return {
      pausedForApproval: false,
      pendingApproval: null,
      finalReply: finalReply,
      stepsTrace: stepsTrace,
      cards: collectedCards,
    };
  }

  /**
   * Resumes a paused approval request after owner submits `确认 #XXXX` or clicks Approve in UI.
   */
  async function resumeApprovedAction(opts) {
    var o = opts || {};
    var store = o.approvalStore;
    if (!store) throw new Error('approvalStore is required');

    var res = store.resolveApproval({
      approvalId: o.approvalId,
      code: o.code,
      ownerId: o.ownerId,
      approve: o.approve !== false,
      nowMs: o.nowMs,
    });
    if (!res.ok) return { ok: false, reason: res.reason, record: res.record || null };

    var rec = res.record;
    if (!res.approved) {
      return {
        ok: true,
        approved: false,
        record: rec,
        finalReply: '「' + (rec.studentName || '学生') + '」：好的老师，已取消操作「' + rec.tool + '」。',
      };
    }

    if (typeof o.executeToolFn !== 'function') {
      throw new Error('executeToolFn is required to run approved action');
    }
    var execOut = await o.executeToolFn(rec.tool, rec.args || {}, { approved: true, record: rec });
    var finalReply = '';
    if (typeof o.completeFn === 'function' && rec.resumeContext && Array.isArray(rec.resumeContext.messages)) {
      var msgs = rec.resumeContext.messages.concat([{
        role: 'user',
        content: '[OBSERVATION]' + JSON.stringify(execOut).slice(0, 2000) + '[/OBSERVATION]\n用户已批准该操作，请用角色语气简洁汇报完成结果。',
      }]);
      try {
        var resumeOut = await o.completeFn(msgs, { finalFallback: true, student: rec.resumeContext.student });
        finalReply = stripToolTags(extractCompletionText(resumeOut));
      } catch (_) {}
    }
    if (!finalReply) {
      var okText = execOut && execOut.ok === false
        ? ('执行失败：' + (execOut.error || '未知错误'))
        : ('已顺利执行「' + rec.tool + '」：' + JSON.stringify(execOut && execOut.result !== undefined ? execOut.result : execOut).slice(0, 240));
      finalReply = '「' + (rec.studentName || '学生') + '」：' + okText;
    }

    return {
      ok: true,
      approved: true,
      record: rec,
      toolResult: execOut,
      finalReply: finalReply,
    };
  }

  return {
    DEFAULT_MAX_STEPS: DEFAULT_MAX_STEPS,
    DEFAULT_TIMEOUT_MS: DEFAULT_TIMEOUT_MS,
    DEFAULT_APPROVAL_TTL_MS: DEFAULT_APPROVAL_TTL_MS,
    TOOL_RISK_LEVEL: TOOL_RISK_LEVEL,
    getToolRiskLevel: getToolRiskLevel,
    parseToolCallsFromText: parseToolCallsFromText,
    stripToolTags: stripToolTags,
    createApprovalStore: createApprovalStore,
    buildReActSystemGuidance: buildReActSystemGuidance,
    runReActAgentLoop: runReActAgentLoop,
    resumeApprovedAction: resumeApprovedAction,
  };
});
