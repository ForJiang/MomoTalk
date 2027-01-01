/*!
 * ForJiang · MomoTalk Agent Tool Registry, SSRF Public Guard & Parsers
 * Browser + Node UMD pure module (GPL-3.0-or-later, clean-room implementation)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtAgentTools = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PHASE1_TOOLS = Object.freeze([
    {
      id: 'writing_aid',
      name: '写作助手',
      nameEn: 'Writing Aid',
      badge: '文本工坊',
      phase: 1,
      description: '按学生语气润色、改写、扩写、提炼摘要或纠错。',
      actions: [
        { id: 'polish', label: '润色' },
        { id: 'rewrite', label: '改写' },
        { id: 'expand', label: '扩写' },
        { id: 'summarize', label: '摘要' },
        { id: 'proofread', label: '纠错' },
      ],
      tones: [
        { id: 'student_voice', label: '贴合角色口吻' },
        { id: 'friendly', label: '亲切自然' },
        { id: 'formal', label: '正式得体' },
        { id: 'concise', label: '精炼直接' },
        { id: 'vivid', label: '生动细腻' },
      ],
    },
    {
      id: 'translate',
      name: '多语翻译',
      nameEn: 'Translator',
      badge: '精准译文',
      phase: 1,
      description: '多语种互译，并在译文旁保留学生的简短批注。',
      languages: [
        { id: 'zh-CN', label: '简体中文' },
        { id: 'zh-TW', label: '繁體中文' },
        { id: 'en', label: 'English' },
        { id: 'ja', label: '日本語' },
        { id: 'ko', label: '한국어' },
        { id: 'fr', label: 'Français' },
        { id: 'de', label: 'Deutsch' },
        { id: 'es', label: 'Español' },
      ],
    },
    {
      id: 'scam_detector',
      name: '诈骗检测器',
      nameEn: 'Scam Detector',
      badge: '风险研判',
      phase: 1,
      description: '识别可疑短信、钓鱼链接、客服/公检法/杀猪盘与验证码话术。',
    },
    {
      id: 'code_sandbox',
      name: '代码画布',
      nameEn: 'CodeCanvas',
      badge: '沙盒运行',
      phase: 1,
      description: '编写并直接在安全沙盒中运行 HTML/CSS/JS 或 Python (Pyodide)。',
    },
    {
      id: 'custom_ai_persona',
      name: '自定义AI工坊',
      nameEn: 'Custom AI (PCTF)',
      badge: 'PCTF 构建',
      phase: 1,
      description: '通过 Persona / Context / Task / Format 四维模板快速创建专属学生角色。',
    },
  ]);

  const PHASE2_TOOLS = Object.freeze([
    {
      id: 'dictation',
      name: '语音听写',
      nameEn: 'Dictation',
      badge: 'Phase 2 · 语音转字',
      phase: 2,
      description: '实时语音转文字，并可由当前学生帮忙整理标点、润色或一键填入对话框。',
    },
    {
      id: 'voice_chat',
      name: '语音通话',
      nameEn: 'Voice Call',
      badge: 'Phase 2 · 全双工/插话',
      phase: 2,
      description: '与学生全双工实时通话，支持自适应 VAD 与说话中随时插话打断。',
    },
    {
      id: 'live_camera',
      name: '实时相机问答',
      nameEn: 'Live Camera',
      badge: 'Phase 2 · 防复读识图',
      phase: 2,
      description: '实时摄像头视觉问答与智能巡检，静止画面零调用且自动拦截重复播报。',
    },
    {
      id: 'smart_agent',
      name: '智能代理 / MCP',
      nameEn: 'Agent & MCP',
      badge: 'Phase 2 · 审批卡片',
      phase: 2,
      description: '学生协作调用原生设备工具与外部 MCP，敏感/外部操作强制弹出人工审批卡片。',
    },
    {
      id: 'tts_read',
      name: '文本朗读',
      nameEn: 'TTS Reader',
      badge: 'Phase 2 · 离线朗读',
      phase: 2,
      description: '分句高亮朗读长文本，支持角色音色/系统离线 TTS 与 WAV 音频导出。',
    },
  ]);

  const PHASE3_TOOLS = Object.freeze([
    {
      id: 'image_upscale',
      name: '图像超分辨率',
      nameEn: 'Image Upscale',
      badge: 'Phase 3 · 2x/4x 超分',
      phase: 3,
      description: 'Lanczos-3 与锐化超分重建（最高 2048px），支持聊天内发图后直接超分并返回对比卡。',
    },
    {
      id: 'bg_remove',
      name: '背景移除',
      nameEn: 'BG Remover',
      badge: 'Phase 3 · 透明抠图',
      phase: 3,
      description: '边缘聚类洪泛去背景并羽化边缘，输出透明 PNG 对比卡，支持直接发图或存至相册。',
    },
    {
      id: 'object_eraser',
      name: '物体消除',
      nameEn: 'Object Eraser',
      badge: 'Phase 3 · 涂抹消物',
      phase: 3,
      description: '涂抹选区后多轮各向异性扩散修复画面，保留原图其余区域并生成 Before/After 对比卡。',
    },
    {
      id: 'media_search',
      name: '即时媒体搜索',
      nameEn: 'Media Search',
      badge: 'Phase 3 · 中途暂停/续索',
      phase: 3,
      description: '对本地图库与聊天图片提取色彩情绪标签与增量索引，支持扫描中途暂停并断点续扫。',
    },
    {
      id: 'video_moment',
      name: '视频瞬间查找',
      nameEn: 'Video Moment',
      badge: 'Phase 3 · 续索与裁剪导出',
      phase: 3,
      description: '逐帧语义抽帧定位视频精彩瞬间，支持中途暂停续索，并真实无损/原生裁剪导出至系统相册。',
    },
  ]);

  const ROADMAP_TOOLS = Object.freeze([]);

  const PHASE4_TOOLS = Object.freeze([
    {
      id: 'image_gen',
      name: '图片创作',
      nameEn: 'Image Creator',
      badge: 'Phase 4 · 端侧/局域网生图',
      phase: 4,
      description: '由角色维持人设为你生成氛围感插画：优先支持局域网桌面算力，失败或离线自动切换手机端侧零 OOM 生图。',
    },
    {
      id: 'music_gen',
      name: '音乐生成器',
      nameEn: 'Music Studio',
      badge: 'Phase 4 · 端侧/局域网配乐',
      phase: 4,
      description: '依据你的主题与情绪合成原创伴奏 WAV（Lo-Fi/钢琴/8bit/爵士/空灵），自动释放大模型防 OOM 并支持存至系统音乐目录。',
    },
    {
      id: 'video_gen',
      name: '短视频创作',
      nameEn: 'Short Video Studio',
      badge: 'Phase 4 · 分镜动画/局域网',
      phase: 4,
      description: '三幕分镜逐帧动态渲染 + 配乐合成为可播放短视频，支持手机端侧与局域网桌面协同并导出至系统相册。',
    },
  ]);

  function parseIpv4Int(rawHost) {
    const h = String(rawHost || '').trim();
    if (/^\d+$/.test(h)) {
      const n = Number(h);
      if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return null;
      return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    }
    if (/^0x[0-9a-f]+$/i.test(h)) {
      const n = parseInt(h, 16);
      if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return null;
      return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    }
    const parts = h.split('.');
    if (parts.length !== 4) return null;
    const oct = [];
    for (const p of parts) {
      if (!p) return null;
      let val;
      if (/^0x[0-9a-f]+$/i.test(p)) val = parseInt(p, 16);
      else if (/^0[0-7]+$/.test(p) && p.length > 1) val = parseInt(p, 8);
      else if (/^\d+$/.test(p)) val = Number(p);
      else return null;
      if (!Number.isInteger(val) || val < 0 || val > 255) return null;
      oct.push(val);
    }
    return oct;
  }

  function isPrivateOrReservedIpv4(oct) {
    if (!oct) return false;
    const [a, b] = oct;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT + 100.100.100.200
    if (a === 192 && b === 0 && oct[2] === 0 && oct[3] === 192) return true; // Oracle metadata
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  function parseIpv6Groups(raw) {
    let addr = String(raw || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
    if (!addr || !addr.includes(':')) return null;
    if (addr.includes('.')) {
      const lastColon = addr.lastIndexOf(':');
      const oct = parseIpv4Int(addr.slice(lastColon + 1));
      if (!oct) return null;
      const hi = ((oct[0] << 8) | oct[1]).toString(16);
      const lo = ((oct[2] << 8) | oct[3]).toString(16);
      addr = addr.slice(0, lastColon + 1) + hi + ':' + lo;
    }
    const dbl = addr.indexOf('::');
    let groups = [];
    if (dbl >= 0) {
      if (addr.indexOf('::', dbl + 2) >= 0) return null;
      const leftStr = addr.slice(0, dbl);
      const rightStr = addr.slice(dbl + 2);
      const left = leftStr ? leftStr.split(':') : [];
      const right = rightStr ? rightStr.split(':') : [];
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
   * Validates that a URL points strictly to a public HTTP(S) target, blocking all loopback,
   * RFC1918 private networks, CGNAT, link-local, metadata endpoints, obfuscated IPs, and userinfo.
   */
  function stripHtmlToText(rawHtml) {
    const source = String(rawHtml || '');
    let text = '';
    let i = 0;
    const hiddenTagNames = new Set(['script', 'style', 'template', 'iframe', 'object', 'noscript']);

    const findTagEnd = (start) => {
      let quote = '';
      for (let j = start + 1; j < source.length; j++) {
        const ch = source[j];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          return j;
        }
      }
      return -1;
    };

    while (i < source.length) {
      if (source[i] !== '<') {
        text += source[i++];
        continue;
      }
      if (source.slice(i, i + 4).toLowerCase() === '<!--') {
        const commentEnd = source.indexOf('-->', i + 4);
        i = commentEnd >= 0 ? commentEnd + 3 : source.length;
        continue;
      }
      const tagEnd = findTagEnd(i);
      if (tagEnd < 0) {
        i++;
        continue;
      }
      const tagText = source.slice(i, tagEnd + 1);
      const tagMatch = /^<\s*\/?\s*([A-Za-z0-9:-]+)/.exec(tagText);
      const tagName = tagMatch ? tagMatch[1].toLowerCase() : '';
      const isClosing = /^<\s*\//.test(tagText);
      i = tagEnd + 1;

      if (!isClosing && hiddenTagNames.has(tagName)) {
        const lowerSource = source.toLowerCase();
        const closingMarker = `</${tagName}`;
        let closingStart = lowerSource.indexOf(closingMarker, i);
        while (closingStart >= 0) {
          const afterName = lowerSource[closingStart + closingMarker.length];
          if (!afterName || /\s|>/.test(afterName)) {
            const closingEnd = findTagEnd(closingStart);
            i = closingEnd >= 0 ? closingEnd + 1 : source.length;
            break;
          }
          closingStart = lowerSource.indexOf(closingMarker, closingStart + closingMarker.length);
        }
        if (closingStart < 0) i = source.length;
      } else if (tagName) {
        text += ' ';
      }
    }

    return text.replace(/\s+/g, ' ').trim();
  }

  function validatePublicFetchUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return { ok: false, reason: 'URL 为空' };
    let u;
    try {
      u = new URL(s);
    } catch {
      return { ok: false, reason: 'URL 格式无效' };
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { ok: false, reason: `禁止非 HTTP(S) 协议: ${u.protocol}` };
    }
    if (u.username || u.password) {
      return { ok: false, reason: '禁止 URL 中携带账号凭证' };
    }
    const host = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0];
    if (!host) return { ok: false, reason: '主机名为空' };
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.goog' ||
      host === 'metadata.google.internal' ||
      host === 'metadata.azure.internal'
    ) {
      return { ok: false, reason: `禁止访问本地/内网/元数据主机: ${host}` };
    }
    const oct = parseIpv4Int(host);
    if (oct && isPrivateOrReservedIpv4(oct)) {
      return { ok: false, reason: `禁止访问内网或保留 IPv4 地址: ${oct.join('.')}` };
    }
    const g = parseIpv6Groups(host);
    if (g) {
      if (g.every((v) => v === 0)) return { ok: false, reason: '禁止未指定 IPv6 (::)' };
      if (g.slice(0, 7).every((v) => v === 0) && g[7] === 1) return { ok: false, reason: '禁止 IPv6 回环 (::1)' };
      if ((g[0] & 0xfe00) === 0xfc00) return { ok: false, reason: '禁止 IPv6 唯一本地地址 (fc00::/7)' };
      if ((g[0] & 0xffc0) === 0xfe80) return { ok: false, reason: '禁止 IPv6 链路本地地址 (fe80::/10)' };
      if ((g[0] & 0xff00) === 0xff00) return { ok: false, reason: '禁止 IPv6 组播地址' };
      const isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
      const isTranslated = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0;
      const isCompat = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
      const isNat64 = g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
      if (isMapped || isTranslated || isCompat || isNat64) {
        const embedded = [(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff];
        if (isPrivateOrReservedIpv4(embedded)) {
          return { ok: false, reason: `禁止内嵌私有 IPv4 地址: ${embedded.join('.')}` };
        }
      }
    }
    return { ok: true, url: u.toString() };
  }

  /**
   * Local heuristic signals for scam/phishing text so even offline analysis or small models
   * do not miss obvious verification-code harvesting or remote-control scams.
   */
  function evaluateScamHeuristics(text, url) {
    const src = String(text || '') + '\n' + String(url || '');
    const flags = [];
    let score = 0;

    const rules = [
      { re: /(验证码|动态口令|OTP|verification code|security code).{0,24}(发我|告诉我|提供|填写|转发|核验)/i, w: 32, msg: '索取短信验证码 / 动态口令' },
      { re: /(安全账户|资金清查|洗钱|涉嫌违法|通缉|拘留|公安局|检察院|法院传票).{0,35}(转账|汇款|配合调查|保密)/i, w: 38, msg: '冒充公检法 / 安全账户转账施压' },
      { re: /(屏幕共享|共享屏幕|开启会议|AnyDesk|TeamViewer|向日葵|ToDesk|Zoomlink)/i, w: 35, msg: '诱导开启远程屏幕共享或远控软件' },
      { re: /(快递丢失|理赔|百万保障|关闭扣费|会员自动续费|客服退款|航班改签).{0,35}(点击|链接|下载|转账|输入密码)/i, w: 28, msg: '冒充客服理赔 / 关闭扣费话术' },
      { re: /(刷单|点赞返现|高额返利|稳赚不赔|内幕消息|带单老师|USDT|杀猪盘|airdrop.{0,20}claim)/i, w: 30, msg: '兼职刷单 / 虚假投资返利诱导' },
      { re: /(紧急|限时|仅剩|最后\s*\d+\s*(分钟|小时)|冻结|永久封号|urgent|immediately|suspended)/i, w: 14, msg: '刻意制造时间紧迫感与恐慌' },
      { re: /https?:\/\/[^\s/]*xn--/i, w: 24, msg: '包含国际化混淆域名 (Punycode xn--)' },
      { re: /https?:\/\/(\d{1,3}\.){3}\d{1,3}[:/]/i, w: 22, msg: '链接直接使用裸 IP 地址' },
      { re: /https?:\/\/(bit\.ly|t\.cn|tinyurl\.com|url\.cn|dwz\.cn|t\.co|rb\.gy)\//i, w: 12, msg: '包含跳转短链接，隐藏真实目的地' },
    ];

    for (const r of rules) {
      if (r.re.test(src)) {
        flags.push(r.msg);
        score += r.w;
      }
    }
    const clamped = Math.min(95, score);
    let riskLevel = 'safe';
    if (clamped >= 70) riskLevel = 'critical';
    else if (clamped >= 40) riskLevel = 'high';
    else if (clamped >= 15) riskLevel = 'caution';
    return { score: clamped, riskLevel, redFlags: flags };
  }

  function buildToolSystemPrompt(studentName, personaPrompt, toolId, params = {}) {
    const sName = String(studentName || '学生').trim();
    const basePersona = String(personaPrompt || `你是蔚蓝档案中的「${sName}」，正在 MomoTalk 中与老师对话。`).trim();
    const personaHeader = `${basePersona}\n【重要约束】无论执行什么工具任务，你的开场简短回应/批注都必须严格保持「${sName}」自身的人设性格、称呼（称呼用户为“老师”）与口癖，不要变成冷冰冰的系统机器人。`;

    switch (toolId) {
      case 'writing_aid': {
        const action = params.action || 'polish';
        const tone = params.tone || 'friendly';
        const extraInst = String(params.instruction || '').trim();
        return `${personaHeader}\n\n【当前任务：写作助手】\n动作：${action}；目标语气：${tone}${extraInst ? `；额外要求：${extraInst}` : ''}。\n请先用 1 句符合「${sName}」人设的话简短回应老师，然后给出清晰完整、可直接复制使用的处理后正文（使用 "---\\n" 分隔或明确标题）。`;
      }
      case 'translate': {
        const tgt = params.targetLang || 'zh-CN';
        const src = params.sourceLang || 'auto';
        const preserve = params.preserveTone !== false ? '尽量保留原文语气与细微语境' : '力求信达雅直译';
        return `${personaHeader}\n\n【当前任务：多语翻译】\n源语言：${src} -> 目标语言：${tgt}（${preserve}）。\n请先输出准确的译文正文，随后换行用「【${sName}的补充笔记】」附 1 句符合人设的贴心提示（如有文化梗或易错词可简短点出）。`;
      }
      case 'scam_detector': {
        return `${personaHeader}\n\n【当前任务：诈骗与安全风险检测器】\n请仔细核查用户提供的可疑文本/消息/网页摘要与启发式线索。\n你必须输出一个 JSON 代码块（仅包含以下字段）：\n\`\`\`json\n{"riskLevel":"safe|caution|high|critical","score":0,"summary":"一句话结论","redFlags":["疑点1"],"advice":["建议1"],"studentComment":"以${sName}口吻对老师说的一句提醒"}\n\`\`\`\n务必客观谨慎，若发现验证码索取、转账、远控或钓鱼特征，必须如实标高风险。`;
      }
      case 'code_sandbox': {
        const lang = params.language || 'html';
        const desc = lang === 'python'
          ? '请生成可直接在浏览器 Pyodide Python 沙盒运行的纯 Python 代码，放在 ```python ... ``` 代码块中（仅用标准库或常规算法，附简短清晰输出），并先用 1 句贴合人设的话回应老师。'
          : '请生成完整、可独立运行的单文件 HTML5/CSS/JS 代码（含内联 <style> 与 <script>，不要依赖外网 CDN），放在 ```html ... ``` 代码块中，并先用 1 句贴合人设的话回应老师。';
        return `${personaHeader}\n\n【当前任务：CodeCanvas 代码画布】\n${desc}`;
      }
      case 'custom_ai_persona': {
        return `${personaHeader}\n\n【当前任务：自定义 AI (PCTF 人设工坊)】\n请根据老师的描述，帮老师设计或优化一个适合 MomoTalk 对话的新角色设定，并输出以下 JSON：\n\`\`\`json\n{"name":"角色名","persona":"P-身份与性格","context":"C-所在背景与约束","task":"T-擅长协助的任务","format":"F-回复风格与口癖","greeting":"首句打招呼"}\n\`\`\``;
      }
      default:
        return personaHeader;
    }
  }

  /**
   * High-precision intent detector for natural-language requests inside ordinary student chat.
   * Only triggers on explicit tool commands or unambiguous user intent so roleplay chat is never hijacked.
   */
  function detectNaturalToolIntent(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return null;

    // 1. Explicit slash commands (Bilingual Chinese + English)
    const slashMatch = text.match(/^\/(write|polish|rewrite|写作|润色|translate|tr|翻译|scam|check|防诈|诈骗|code|html|python|py|代码|pctf|dictate|听写|call|语音通话|camera|相机|read|朗读|agent|mcp|代理|upscale|超分|rembg|去背景|erase|消除|media|搜图|moment|视频查找|draw|imagine|img|画图|绘画|music|bgm|song|音乐|作曲|video|clip|mv|视频)(?:[\s:：]+([\s\S]*)|$)/i);
    if (slashMatch) {
      const cmd = slashMatch[1].toLowerCase();
      const arg = (slashMatch[2] || '').trim();
      if (cmd === 'write' || cmd === 'polish' || cmd === 'rewrite' || cmd === '写作' || cmd === '润色') {
        return { toolId: 'writing_aid', params: { action: cmd === 'rewrite' ? 'rewrite' : 'polish' }, inputText: arg || text };
      }
      if (cmd === 'translate' || cmd === 'tr' || cmd === '翻译') {
        return { toolId: 'translate', params: { targetLang: /[\u4e00-\u9fa5]/.test(arg) ? 'en' : 'zh-CN' }, inputText: arg || text };
      }
      if (cmd === 'scam' || cmd === 'check' || cmd === '防诈' || cmd === '诈骗') {
        return { toolId: 'scam_detector', params: {}, inputText: arg || text };
      }
      if (cmd === 'code' || cmd === 'html' || cmd === 'python' || cmd === 'py' || cmd === '代码') {
        return { toolId: 'code_sandbox', params: { language: (cmd === 'python' || cmd === 'py') ? 'python' : 'html' }, inputText: arg || text };
      }
      if (cmd === 'pctf') {
        return { toolId: 'custom_ai_persona', params: {}, inputText: arg || text };
      }
      if (cmd === 'dictate' || cmd === '听写') return { toolId: 'dictation', params: { openModal: true }, inputText: arg };
      if (cmd === 'call' || cmd === '语音通话') return { toolId: 'voice_chat', params: { openModal: true }, inputText: arg };
      if (cmd === 'camera' || cmd === '相机') return { toolId: 'live_camera', params: { openModal: true }, inputText: arg };
      if (cmd === 'read' || cmd === '朗读') return { toolId: 'tts_read', params: { openModal: true }, inputText: arg };
      if (cmd === 'agent' || cmd === 'mcp' || cmd === '代理') return { toolId: 'smart_agent', params: { openModal: true }, inputText: arg };
      if (cmd === 'upscale' || cmd === '超分') {
        const scale = /4x|4倍/i.test(arg) ? 4 : 2;
        return { toolId: 'image_upscale', params: { inChat: true, scale }, inputText: arg };
      }
      if (cmd === 'rembg' || cmd === '去背景') return { toolId: 'bg_remove', params: { inChat: true }, inputText: arg };
      if (cmd === 'erase' || cmd === '消除') return { toolId: 'object_eraser', params: { inChat: true, openModal: true }, inputText: arg };
      if (cmd === 'media' || cmd === '搜图') return { toolId: 'media_search', params: { openModal: true, query: arg }, inputText: arg };
      if (cmd === 'moment' || cmd === '视频查找') return { toolId: 'video_moment', params: { openModal: true, query: arg }, inputText: arg };
      if (cmd === 'draw' || cmd === 'imagine' || cmd === 'img' || cmd === '画图' || cmd === '绘画') {
        return { toolId: 'image_gen', params: { inChat: true }, inputText: arg || '樱花黄昏的浪漫插画' };
      }
      if (cmd === 'music' || cmd === 'bgm' || cmd === 'song' || cmd === '音乐' || cmd === '作曲') {
        return { toolId: 'music_gen', params: { inChat: true }, inputText: arg || '温柔放松的 Lo-Fi 钢琴配乐' };
      }
      if (cmd === 'video' || cmd === 'clip' || cmd === 'mv' || cmd === '视频') {
        return { toolId: 'video_gen', params: { inChat: true }, inputText: arg || '海边晚霞与微风分镜短片' };
      }
    }

    // 2. Unambiguous explicit natural-language tool requests
    if (/(是不是诈骗|帮我(查|检|验|看)一下.{0,24}(诈骗|钓鱼|真的假的|短信|链接)|scam check|phishing)/i.test(text)) {
      const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i);
      return { toolId: 'scam_detector', params: { url: urlMatch ? urlMatch[0] : '' }, inputText: text };
    }
    if (/(帮我|请)?(把下面|把这段|将这段|将下面|帮我)?翻译(成|为|成一下)|translate\s+(this|the\s+following)\s+to\s+/i.test(text)) {
      let tgt = 'zh-CN';
      if (/(英文|英语|english)/i.test(text)) tgt = 'en';
      else if (/(日文|日语|japanese)/i.test(text)) tgt = 'ja';
      else if (/(韩文|韩语|korean)/i.test(text)) tgt = 'ko';
      else if (/(繁体|繁體)/i.test(text)) tgt = 'zh-TW';
      return { toolId: 'translate', params: { targetLang: tgt }, inputText: text };
    }
    if (/(帮我)?(润色|改写|扩写|纠错|修改错别字|写一份|起草一份|proofread|polish|rewrite).{0,20}(这段话|文章|邮件|周报|作文|文案|消息|公告)/i.test(text)) {
      const action = /改写|rewrite/i.test(text) ? 'rewrite' : (/扩写/.test(text) ? 'expand' : (/纠错|错别字|proofread/i.test(text) ? 'proofread' : 'polish'));
      return { toolId: 'writing_aid', params: { action }, inputText: text };
    }
    if (/(帮我|请)?(用\s*)?(html|css|js|javascript|python|pyodide|网页|前端).{0,24}(写一个|做一个|生成一个|编写|demo|小游戏|计算器|倒计时|页面|脚本)/i.test(text)) {
      const isPy = /\bpython\b/i.test(text) && !/\bhtml\b/i.test(text);
      return { toolId: 'code_sandbox', params: { language: isPy ? 'python' : 'html' }, inputText: text };
    }
    if (/(帮我|请|把.{0,10}(图|图片|照片)).{0,16}(超分辨率|超分|高清放大|放大[24]倍|变清晰|提高分辨率|upscale)|^(?:超分|高清放大|upscale)(?:这张图|\s*[24]x|\s*[24]倍)?$/i.test(text)) {
      const scale = /4\s*[x倍]/i.test(text) ? 4 : 2;
      return { toolId: 'image_upscale', params: { inChat: true, scale }, inputText: text };
    }
    if (/(帮我|请|把.{0,10}(图|图片|照片)).{0,16}(去背景|移除背景|去掉背景|抠图|透明底|remove\s*background|rembg)/i.test(text)) {
      return { toolId: 'bg_remove', params: { inChat: true }, inputText: text };
    }
    if (/(帮我|请|把.{0,10}(图|图片|照片)).{0,16}(消除|擦除|抹掉|涂抹).{0,12}(路人|杂物|水印|物体|东西|object)|^(物体消除|涂抹消除)$/i.test(text)) {
      return { toolId: 'object_eraser', params: { inChat: true, openModal: true }, inputText: text };
    }
    if (/(帮我|请).{0,10}(搜一下|找一下|检索).{0,10}(图库|媒体库|本地照片|本地图片)|打开即时媒体搜索/i.test(text)) {
      return { toolId: 'media_search', params: { openModal: true, query: text }, inputText: text };
    }
    if (/(帮我|请).{0,10}(在视频里|去视频里|视频中)(找|定位|搜|裁剪).{0,12}(瞬间|片段|画面)|打开视频瞬间查找/i.test(text)) {
      return { toolId: 'video_moment', params: { openModal: true, query: text }, inputText: text };
    }
    if (/(帮我|请|给我|来).{0,10}(画一[张幅]|绘制|生成一[张幅]|创作一[张幅]).{0,24}(图|插画|壁纸|画|风景|海报|头像)|^(?:画画|生图|AI画图)[:：]?\s*\S+/i.test(text)) {
      return { toolId: 'image_gen', params: { inChat: true }, inputText: text };
    }
    if (/(帮我|请|给我|来).{0,10}(写一[首段]|创作|生成|谱写).{0,24}(歌|音乐|配乐|BGM|纯音乐|曲子|钢琴曲)|^(?:写歌|编曲|写BGM)[:：]?\s*\S+/i.test(text)) {
      return { toolId: 'music_gen', params: { inChat: true }, inputText: text };
    }
    if (/(帮我|请|给我|来).{0,10}(做一[个条段]|生成一个|创作一[个条段]|拍一[个条段]).{0,24}(短视频|短片|动画视频|分镜视频|MV)|^(?:做视频|生成视频)[:：]?\s*\S+/i.test(text)) {
      return { toolId: 'video_gen', params: { inChat: true }, inputText: text };
    }
    return null;
  }

  function buildAutoToolDirective() {
    return '如果老师明确请求执行【写作润色(writing_aid) / 翻译(translate) / 反诈核查(scam_detector) / 可运行代码(code_sandbox)】，请在保持你的人设语气回答的同时，可直接附上对应代码块或结构化内容。';
  }

  function parseToolInvocations(text) {
    const out = [];
    const re = /\[TOOL:([a-z0-9_]+)\]([\s\S]*?)\[\/TOOL\]/gi;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
      const toolId = String(m[1] || '').toLowerCase();
      let payload = {};
      const rawJson = String(m[2] || '').trim();
      if (rawJson) {
        try { payload = JSON.parse(rawJson); } catch { payload = { raw: rawJson }; }
      }
      out.push({ toolId, payload, raw: m[0] });
    }
    return out;
  }

  /**
   * Extract fenced code blocks (`html`, `css`, `js`, `python`) and compile a runnable single-file
   * HTML document when web code is present, plus runnable Python snippets for Pyodide.
   */
  function extractCodeArtifacts(markdown) {
    const blocks = [];
    const re = /```([a-zA-Z0-9_+-]*)\s*\r?\n([\s\S]*?)```/g;
    let m;
    while ((m = re.exec(String(markdown || ''))) !== null) {
      blocks.push({
        lang: String(m[1] || '').trim().toLowerCase(),
        code: String(m[2] || '').trim(),
      });
    }
    const htmlBlocks = blocks.filter((b) => b.lang === 'html' || b.lang === 'htm');
    const cssBlocks = blocks.filter((b) => b.lang === 'css');
    const jsBlocks = blocks.filter((b) => b.lang === 'js' || b.lang === 'javascript');
    const pyBlocks = blocks.filter((b) => b.lang === 'python' || b.lang === 'py');

    let runnableHtml = '';
    if (htmlBlocks.length) {
      let base = htmlBlocks.map((b) => b.code).join('\n');
      const cssExtra = cssBlocks.length ? `<style>\n${cssBlocks.map((b) => b.code).join('\n')}\n</style>` : '';
      const jsExtra = jsBlocks.length ? `<script>\n${jsBlocks.map((b) => b.code).join('\n')}\n<\/script>` : '';
      if (!/<html[\s>]/i.test(base)) {
        runnableHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${cssExtra}</head><body>${base}\n${jsExtra}</body></html>`;
      } else {
        if (cssExtra && !base.includes(cssExtra)) base = base.replace(/<\/head>/i, () => `${cssExtra}\n</head>`);
        if (jsExtra && !base.includes(jsExtra)) base = base.replace(/<\/body>/i, () => `${jsExtra}\n</body>`);
        runnableHtml = base;
      }
    } else if (cssBlocks.length || jsBlocks.length) {
      runnableHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${cssBlocks.map((b) => b.code).join('\n')}</style></head><body><div id="app"></div><script>${jsBlocks.map((b) => b.code).join('\n')}<\/script></body></html>`;
    }

    return {
      blocks,
      hasHtml: Boolean(runnableHtml),
      runnableHtml,
      pythonCode: pyBlocks.map((b) => b.code).join('\n\n'),
      hasPython: pyBlocks.length > 0,
    };
  }

  function parseScamAnalysis(rawText, inputText, url) {
    const heur = evaluateScamHeuristics(inputText, url);
    let parsed = null;
    const raw = String(rawText || '').trim();
    const fenceMatch = raw.match(/```json\s*([\s\S]*?)```/i);
    if (fenceMatch) {
      try { parsed = JSON.parse(fenceMatch[1]); } catch {}
    }
    if (!parsed) {
      // Extract the balanced JSON object containing "riskLevel" rather than a greedy regex across multiple blocks
      const anchor = raw.indexOf('"riskLevel"');
      if (anchor >= 0) {
        for (let start = raw.lastIndexOf('{', anchor); start >= 0; start = raw.lastIndexOf('{', start - 1)) {
          let depth = 0;
          let inStr = false;
          let esc = false;
          for (let i = start; i < raw.length; i++) {
            const ch = raw[i];
            if (inStr) {
              if (esc) esc = false;
              else if (ch === '\\') esc = true;
              else if (ch === '"') inStr = false;
              continue;
            }
            if (ch === '"') inStr = true;
            else if (ch === '{') depth++;
            else if (ch === '}') {
              depth--;
              if (depth === 0) {
                try {
                  const cand = JSON.parse(raw.slice(start, i + 1));
                  if (cand && typeof cand === 'object' && Object.prototype.hasOwnProperty.call(cand, 'riskLevel')) {
                    parsed = cand;
                  }
                } catch {}
                break;
              }
            }
          }
          if (parsed) break;
        }
      }
    }

    if (parsed && typeof parsed === 'object') {
      const llmScore = Number(parsed.score);
      const score = Number.isFinite(llmScore) ? Math.max(heur.score, Math.min(100, Math.round(llmScore))) : heur.score;
      const levels = ['safe', 'caution', 'high', 'critical'];
      const heurIdx = levels.indexOf(heur.riskLevel);
      const llmIdx = levels.indexOf(String(parsed.riskLevel || '').toLowerCase());
      const finalLevel = levels[Math.max(heurIdx, llmIdx >= 0 ? llmIdx : 0)] || heur.riskLevel;
      const flags = [...new Set([...(Array.isArray(parsed.redFlags) ? parsed.redFlags : []), ...heur.redFlags])].filter(Boolean);
      const advice = (Array.isArray(parsed.advice) ? parsed.advice : []).filter(Boolean);
      return {
        riskLevel: finalLevel,
        score,
        summary: String(parsed.summary || '').trim() || raw.slice(0, 140),
        redFlags: flags,
        advice: advice.length ? advice : ['切勿泄露短信验证码或支付密码，核实对方身份请通过官方客服电话回拨确认。'],
        studentComment: String(parsed.studentComment || '').trim(),
      };
    }

    return {
      riskLevel: heur.riskLevel,
      score: heur.score,
      summary: raw.slice(0, 180) || (heur.redFlags.length ? `检测到 ${heur.redFlags.length} 项高危诈骗特征` : '未触发明显高危规则，仍请注意核验来源'),
      redFlags: heur.redFlags,
      advice: ['切勿向陌生链接填写个人证件号、银行卡密码或短信验证码。'],
      studentComment: '',
    };
  }

  /**
   * Compiles structured Persona / Context / Task / Format inputs into a MomoTalk persona prompt.
   */
  function buildPctfPrompt(spec = {}) {
    const name = String(spec.name || '自定义角色').trim();
    const p = String(spec.persona || '').trim();
    const c = String(spec.context || '').trim();
    const t = String(spec.task || '').trim();
    const f = String(spec.format || '').trim();
    const parts = [`你是「${name}」，正在 MomoTalk 中与老师对话。`];
    if (p) parts.push(`【角色身份与性格 (Persona)】${p}`);
    if (c) parts.push(`【背景与边界条件 (Context)】${c}`);
    if (t) parts.push(`【核心任务与专长 (Task)】${t}`);
    if (f) parts.push(`【回复风格与格式 (Format)】${f}`);
    return parts.join('\n');
  }

  return {
    PHASE1_TOOLS,
    PHASE2_TOOLS,
    PHASE3_TOOLS,
    PHASE4_TOOLS,
    ROADMAP_TOOLS,
    validatePublicFetchUrl,
    stripHtmlToText,
    evaluateScamHeuristics,
    buildToolSystemPrompt,
    detectNaturalToolIntent,
    buildAutoToolDirective,
    parseToolInvocations,
    extractCodeArtifacts,
    parseScamAnalysis,
    buildPctfPrompt,
  };
});
