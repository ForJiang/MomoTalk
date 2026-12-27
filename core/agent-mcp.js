/*!
 * ForJiang · MomoTalk Agent Phase 2 MCP Client & Native Device Tools Core
 * - Recursive-Descent Math Evaluator (ZERO eval/Function)
 * - Explicit Per-Call Approval Policy for Native Device Tools & External MCP Calls
 * - JSON-RPC 2.0 Request / SSE Response Helpers
 * - Default-OFF Termux Safety Guard
 *
 * Browser + Node UMD pure module (GPL-3.0-or-later, clean-room implementation)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtAgentMcp = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const NATIVE_DEVICE_TOOLS = Object.freeze([
    {
      id: 'device_info',
      name: '设备时间与状态',
      risk: 'low',
      readOnly: true,
      description: '读取当前时间、时区、系统平台与剩余内存/电量状态。',
      schema: { type: 'object', properties: {} },
    },
    {
      id: 'calculator',
      name: '安全计算器',
      risk: 'low',
      readOnly: true,
      description: '精确计算数学表达式（支持四则、幂次与三角/对数函数）。',
      schema: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
    },
    {
      id: 'chat_memory_search',
      name: '检索桃信记录',
      risk: 'low',
      readOnly: true,
      description: '在本地已保存的当前学生聊天记录与长期记忆摘要中检索关键词。',
      schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
    {
      id: 'clipboard_read',
      name: '读取剪贴板',
      risk: 'medium',
      readOnly: true,
      description: '读取系统剪贴板文本（需老师明确批准）。',
      schema: { type: 'object', properties: {} },
    },
    {
      id: 'clipboard_write',
      name: '写入剪贴板',
      risk: 'medium',
      readOnly: false,
      description: '将指定文本复制到系统剪贴板（需老师明确批准）。',
      schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
    {
      id: 'set_reminder_alarm',
      name: '设置倒计时 / 提醒',
      risk: 'medium',
      readOnly: false,
      description: '设置本地倒计时提醒或唤醒系统时钟闹钟（需老师明确批准）。',
      schema: { type: 'object', properties: { seconds: { type: 'number' }, message: { type: 'string' } }, required: ['seconds'] },
    },
    {
      id: 'share_or_open_url',
      name: '打开公开网页',
      risk: 'medium',
      readOnly: false,
      description: '经公网安全校验后在浏览器中打开指定 HTTP/HTTPS 链接（需老师明确批准）。',
      schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
    },
    {
      id: 'termux_shell',
      name: 'Termux 命令（默认关闭）',
      risk: 'high',
      readOnly: false,
      androidOnly: true,
      defaultDisabled: true,
      description: '仅 Android 且手动开启选项时，经每条审批后交由外部 Termux 执行（严禁 App 内部直接 exec）。',
      schema: { type: 'object', properties: { command: { type: 'string' }, args: { type: 'array' } }, required: ['command'] },
    },
  ]);

  function getNativeToolMeta(toolId) {
    const key = String(toolId || '').trim();
    return NATIVE_DEVICE_TOOLS.find((t) => t.id === key) || null;
  }

  /**
   * Pure recursive-descent mathematical expression evaluator without eval/Function.
   */
  function safeEvaluateMath(rawExpr) {
    const expr = String(rawExpr || '').trim();
    if (!expr || expr.length > 200) {
      return { ok: false, error: '表达式为空或过长（上限 200 字符）' };
    }

    const tokens = [];
    let idx = 0;
    while (idx < expr.length) {
      const ch = expr[idx];
      if (/\s/.test(ch)) { idx++; continue; }
      if (/\d|\./.test(ch)) {
        const start = idx;
        let seenDot = false;
        while (idx < expr.length && (/\d/.test(expr[idx]) || (expr[idx] === '.' && !seenDot))) {
          if (expr[idx] === '.') seenDot = true;
          idx++;
        }
        const num = Number(expr.slice(start, idx));
        if (!Number.isFinite(num)) return { ok: false, error: '非法数字字面量' };
        tokens.push({ type: 'num', value: num });
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        const start = idx;
        while (idx < expr.length && /[a-zA-Z0-9_]/.test(expr[idx])) idx++;
        tokens.push({ type: 'id', value: expr.slice(start, idx).toLowerCase() });
        continue;
      }
      if ('+-*/%^(),'.includes(ch)) {
        tokens.push({ type: 'op', value: ch });
        idx++;
        continue;
      }
      return { ok: false, error: `不支持的字符: ${ch}` };
    }

    const FNS = {
      sqrt: (a) => Math.sqrt(a),
      abs: (a) => Math.abs(a),
      round: (a) => Math.round(a),
      floor: (a) => Math.floor(a),
      ceil: (a) => Math.ceil(a),
      sin: (a) => Math.sin(a),
      cos: (a) => Math.cos(a),
      tan: (a) => Math.tan(a),
      log: (a) => Math.log(a),
      log10: (a) => Math.log10(a),
      max: (...xs) => Math.max(...xs),
      min: (...xs) => Math.min(...xs),
    };
    const CONSTS = { pi: Math.PI, e: Math.E };

    let pos = 0;
    const peek = () => tokens[pos] || null;
    const consume = () => tokens[pos++] || null;

    function parseExpr() {
      let left = parseTerm();
      while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parsePower();
      while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
        const op = consume().value;
        const right = parsePower();
        if ((op === '/' || op === '%') && right === 0) throw new Error('除数不能为 0');
        left = op === '*' ? left * right : (op === '/' ? left / right : left % right);
      }
      return left;
    }

    function parsePower() {
      const base = parseUnary();
      if (peek() && peek().type === 'op' && peek().value === '^') {
        consume();
        return Math.pow(base, parsePower());
      }
      return base;
    }

    function parseUnary() {
      if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const val = parseUnary();
        return op === '-' ? -val : val;
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = consume();
      if (!tok) throw new Error('意外的表达式结尾');
      if (tok.type === 'num') return tok.value;
      if (tok.type === 'id') {
        if (Object.prototype.hasOwnProperty.call(CONSTS, tok.value) && (!peek() || peek().value !== '(')) {
          return CONSTS[tok.value];
        }
        if (Object.prototype.hasOwnProperty.call(FNS, tok.value) && peek() && peek().value === '(') {
          consume(); // '('
          const args = [parseExpr()];
          while (peek() && peek().value === ',') {
            consume();
            args.push(parseExpr());
          }
          const close = consume();
          if (!close || close.value !== ')') throw new Error('函数调用缺少右括号');
          return FNS[tok.value](...args);
        }
        throw new Error(`未允许的标识符: ${tok.value}`);
      }
      if (tok.type === 'op' && tok.value === '(') {
        const val = parseExpr();
        const close = consume();
        if (!close || close.value !== ')') throw new Error('括号不匹配');
        return val;
      }
      throw new Error(`无效语法记号: ${tok.value}`);
    }

    try {
      const result = parseExpr();
      if (pos !== tokens.length) return { ok: false, error: '表达式存在多余尾部记号' };
      if (!Number.isFinite(result)) return { ok: false, error: '计算结果溢出或非数值' };
      return { ok: true, result };
    } catch (err) {
      return { ok: false, error: String(err && err.message || err) };
    }
  }

  function parseMcpIpv4(ip) {
    const parts = String(ip || '').split('.');
    if (parts.length !== 4) return null;
    const out = [];
    for (const p of parts) {
      if (!/^\d{1,3}$/.test(p)) return null;
      const n = Number(p);
      if (n < 0 || n > 255) return null;
      out.push(n);
    }
    return out;
  }

  function isBlockedMcpIpv4(oct) {
    if (!oct) return false;
    const [a, b, c, d] = oct;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b === 100 && c === 100 && d === 200) return true;
    if (a === 192 && b === 0 && c === 0 && d === 192) return true;
    return false;
  }

  function parseMcpIpv6Groups(raw) {
    let addr = String(raw || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
    if (!addr || !addr.includes(':')) return null;
    if (addr.includes('.')) {
      const lastColon = addr.lastIndexOf(':');
      const oct = parseMcpIpv4(addr.slice(lastColon + 1));
      if (!oct) return null;
      addr = addr.slice(0, lastColon + 1) + ((oct[0] << 8) | oct[1]).toString(16) + ':' + ((oct[2] << 8) | oct[3]).toString(16);
    }
    const dbl = addr.indexOf('::');
    let groups;
    if (dbl >= 0) {
      if (addr.indexOf('::', dbl + 2) >= 0) return null;
      const left = addr.slice(0, dbl) ? addr.slice(0, dbl).split(':') : [];
      const right = addr.slice(dbl + 2) ? addr.slice(dbl + 2).split(':') : [];
      const missing = 8 - (left.length + right.length);
      if (missing < 1) return null;
      groups = [...left, ...Array(missing).fill('0'), ...right];
    } else {
      groups = addr.split(':');
      if (groups.length !== 8) return null;
    }
    const nums = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      nums.push(parseInt(g, 16));
    }
    return nums.length === 8 ? nums : null;
  }

  /**
   * Validates user-configured MCP server URL: allows local loopback / LAN HTTP(S) endpoints
   * while strictly blocking cloud metadata, URL credentials, 0.0.0.0/8, link-local, IPv6 mapped/NAT64 metadata, and non-HTTP schemes.
   */
  function validateMcpServerUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return { ok: false, reason: 'MCP 地址为空' };
    let u;
    try {
      u = new URL(s);
    } catch {
      return { ok: false, reason: 'MCP URL 格式无效' };
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { ok: false, reason: `禁止非 HTTP(S) 协议: ${u.protocol}` };
    }
    if (u.username || u.password) {
      return { ok: false, reason: '禁止在 MCP URL 中内嵌账号密码' };
    }
    const host = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0];
    if (
      !host ||
      host === 'metadata.goog' ||
      host === 'metadata.google.internal' ||
      host === 'metadata.azure.internal' ||
      host.endsWith('.metadata.google.internal')
    ) {
      return { ok: false, reason: `禁止访问云元数据或未指定主机: ${host || '(empty)'}` };
    }
    const v4 = parseMcpIpv4(host);
    if (v4 && isBlockedMcpIpv4(v4)) {
      return { ok: false, reason: `禁止访问云元数据或未指定主机: ${host}` };
    }
    const g = parseMcpIpv6Groups(host);
    if (g) {
      if (g.every((v) => v === 0)) return { ok: false, reason: `禁止访问未指定 IPv6 地址: ${host}` };
      if ((g[0] & 0xffc0) === 0xfe80) return { ok: false, reason: `禁止访问 IPv6 链路本地地址: ${host}` };
      if (g[0] === 0xfd00 && g[1] === 0x0ec2 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 && g[7] === 0x0254) {
        return { ok: false, reason: `禁止访问云元数据地址: ${host}` };
      }
      const isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
      const isTranslated = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0;
      const isCompat = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && !(g[6] === 0 && g[7] === 1);
      const isNat64 = g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
      if (isMapped || isTranslated || isCompat || isNat64) {
        const emb = [(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff];
        if (isBlockedMcpIpv4(emb)) {
          return { ok: false, reason: `禁止访问内嵌云元数据或未指定地址: ${host}` };
        }
      }
    }
    return { ok: true, url: u.toString() };
  }

  function buildInitializeRequest(id = 1) {
    return {
      jsonrpc: '2.0',
      id,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'MomoTalk-Agent', version: '2.0.0' },
      },
    };
  }

  function buildInitializedNotification() {
    return { jsonrpc: '2.0', method: 'notifications/initialized' };
  }

  function buildToolsListRequest(id = 2) {
    return { jsonrpc: '2.0', id, method: 'tools/list', params: {} };
  }

  function buildToolsCallRequest(id, toolName, args = {}) {
    return {
      jsonrpc: '2.0',
      id: id ?? Date.now(),
      method: 'tools/call',
      params: { name: String(toolName || ''), arguments: args && typeof args === 'object' ? args : {} },
    };
  }

  /**
   * Parses MCP response either as plain JSON-RPC object or SSE `data: {...}` event stream.
   */
  function parseJsonRpcResponse(rawText, contentType = '') {
    const raw = String(rawText || '').trim();
    if (!raw) return { ok: false, error: 'MCP 响应体为空' };

    const tryParseObj = (str) => {
      try {
        const obj = JSON.parse(str);
        if (obj && typeof obj === 'object') {
          if (obj.error) {
            return {
              ok: false,
              id: obj.id ?? null,
              error: String(obj.error.message || JSON.stringify(obj.error)),
              code: obj.error.code,
            };
          }
          return { ok: true, id: obj.id ?? null, result: obj.result };
        }
      } catch {}
      return null;
    };

    if (/event-stream/i.test(String(contentType)) || raw.includes('\ndata:') || raw.startsWith('data:') || raw.startsWith('event:')) {
      const eventBlocks = raw.split(/\r?\n\r?\n/);
      const payloads = [];
      for (const blk of eventBlocks) {
        const lines = [];
        for (const line of blk.split(/\r?\n/)) {
          if (line.startsWith('data:')) {
            lines.push(line.slice(5).replace(/^ /, ''));
          }
        }
        if (lines.length) {
          const joined = lines.join('\n').trim();
          if (joined && joined !== '[DONE]') payloads.push(joined);
        }
      }
      for (let i = payloads.length - 1; i >= 0; i--) {
        const parsed = tryParseObj(payloads[i]);
        if (parsed) return parsed;
      }
      // Fallback: try individual data lines if server omitted blank-line event delimiters
      for (const line of raw.split(/\r?\n/).reverse()) {
        if (line.startsWith('data:')) {
          const p = line.slice(5).trim();
          if (p && p !== '[DONE]') {
            const parsed = tryParseObj(p);
            if (parsed) return parsed;
          }
        }
      }
    }

    const direct = tryParseObj(raw);
    if (direct) return direct;
    return { ok: false, error: '无法解析 MCP JSON-RPC 响应' };
  }

  /**
   * Mandatory approval policy:
   * - External MCP tools ALWAYS require explicit per-call approval.
   * - Medium/high-risk native tools & termux_shell ALWAYS require explicit per-call approval.
   * - Low-risk read-only native tools require approval by default unless session trust toggle is ON.
   */
  function requiresUserApproval(proposal = {}, sessionPrefs = {}) {
    const source = String(proposal.source || 'native').toLowerCase();
    if (source !== 'native') return true;

    const meta = getNativeToolMeta(proposal.tool);
    if (!meta) return true;
    if (meta.id === 'termux_shell' || meta.risk === 'high' || meta.risk === 'medium') {
      return true;
    }
    if (meta.risk === 'low' && meta.readOnly === true) {
      return !Boolean(sessionPrefs && sessionPrefs.trustLowRiskReadOnlyInSession);
    }
    return true;
  }

  function buildAgentSystemPrompt({ studentName, persona, nativeTools, mcpTools } = {}) {
    const sName = String(studentName || '学生').trim();
    const base = String(persona || `你是「${sName}」，正在与老师协作完成任务。`).trim();
    const nativeDesc = (Array.isArray(nativeTools) && nativeTools.length ? nativeTools : NATIVE_DEVICE_TOOLS)
      .map((t) => `- native:${t.id} (${t.risk}) : ${t.description}`)
      .join('\n');
    const mcpDesc = Array.isArray(mcpTools) && mcpTools.length
      ? mcpTools.map((t) => `- mcp:${t.serverId}/${t.name} : ${String(t.description || '').slice(0, 120)}`).join('\n')
      : '（当前未接入启用的外部 MCP 工具）';

    return `${base}
【智能代理规则（必须遵守）】
1. 始终以「${sName}」自身人设和口吻称呼用户为“老师”。
2. 如需调用设备工具或 MCP 工具，必须在回复中使用一次如下格式声明调用提案（每次均需经过老师卡片审批后才会实际执行，切勿编造工具结果）：
[AGENT_TOOL]{"source":"native","tool":"工具id","args":{},"reason":"给老师看的简短人设化说明"}[/AGENT_TOOL]
若是外部 MCP 工具，填 "source":"mcp","serverId":"服务器ID","tool":"工具名"。
3. 可用工具目录：
${nativeDesc}
${mcpDesc}`;
  }

  function parseAgentProposal(rawText) {
    const raw = String(rawText || '').trim();
    const m = raw.match(/\[AGENT_TOOL\]([\s\S]*?)\[\/AGENT_TOOL\]/i);
    if (!m) return { hasTool: false, proposal: null, preambleText: raw };
    const preambleText = raw.replace(m[0], '').trim();
    try {
      const parsed = JSON.parse(String(m[1] || '').trim());
      if (parsed && typeof parsed === 'object' && parsed.tool) {
        return {
          hasTool: true,
          preambleText,
          proposal: {
            source: parsed.source === 'mcp' ? 'mcp' : 'native',
            serverId: String(parsed.serverId || ''),
            tool: String(parsed.tool || '').trim(),
            args: parsed.args && typeof parsed.args === 'object' ? parsed.args : {},
            reason: String(parsed.reason || '').trim(),
          },
        };
      }
    } catch {}
    return { hasTool: false, proposal: null, preambleText: raw };
  }

  return {
    NATIVE_DEVICE_TOOLS,
    getNativeToolMeta,
    safeEvaluateMath,
    validateMcpServerUrl,
    buildInitializeRequest,
    buildInitializedNotification,
    buildToolsListRequest,
    buildToolsCallRequest,
    parseJsonRpcResponse,
    requiresUserApproval,
    buildAgentSystemPrompt,
    parseAgentProposal,
  };
});
