/**
 * MomoTalk WeChat Official iLink Bot Protocol Codec & Spec-Compliant Pure-JS QR Matrix Encoder
 * (UMD, zero external dependencies, Clean-Room GPL-3.0-or-later).
 *
 * Implements Tencent official OpenClaw Weixin iLink HTTP Long-Poll Bot protocol:
 *   - GET  /ilink/bot/get_bot_qrcode?bot_type=3
 *   - GET  /ilink/bot/get_qrcode_status?qrcode=...
 *   - POST /ilink/bot/getupdates
 *   - POST /ilink/bot/sendmessage
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtWeixinIlink = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ILINK_DEFAULT_BASE_URL = 'https://ilinkai.weixin.qq.com';
  var ILINK_CLIENT_VERSION = '1.0.2';

  function validateIlinkBaseUrl(rawUrl, opts) {
    var trimmed = String(rawUrl || ILINK_DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    var allowLocalTest = Boolean(opts && opts.allowLocalTest);
    var u;
    try {
      u = new URL(trimmed);
    } catch (_) {
      return { ok: false, reason: 'iLink 服务地址格式无效' };
    }
    if (u.username || u.password) {
      return { ok: false, reason: 'iLink 服务地址不得包含内嵌账号密码' };
    }
    var host = String(u.hostname || '').toLowerCase().replace(/\.$/, '');
    var origin = u.origin;
    if (allowLocalTest && u.protocol === 'http:' && (host === '127.0.0.1' || host === 'localhost')) {
      return { ok: true, url: origin, host: host };
    }
    if (u.protocol !== 'https:') {
      return { ok: false, reason: '微信 iLink 协议仅允许 HTTPS 官方接口' };
    }
    if (host === 'ilinkai.weixin.qq.com' || host.endsWith('.weixin.qq.com')) {
      return { ok: true, url: origin, host: host };
    }
    return { ok: false, reason: '仅允许官方 *.weixin.qq.com 域名，防止 bot_token 泄露' };
  }

  function toBase64Ascii(str) {
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return Buffer.from(str, 'utf8').toString('base64');
    }
    if (typeof btoa === 'function') return btoa(str);
    return str;
  }

  function encodeClientVersionNum(ver) {
    var parts = String(ver || ILINK_CLIENT_VERSION).split('.').map(function (n) { return parseInt(n, 10) || 0; });
    var num = ((parts[0] || 0) << 16) | ((parts[1] || 0) << 8) | (parts[2] || 0);
    return String(num);
  }

  function buildIlinkHeaders(botToken, clientVersion) {
    var randUin = String(Math.floor(100000000 + Math.random() * 4000000000));
    var hdr = {
      'Content-Type': 'application/json',
      'X-WECHAT-UIN': toBase64Ascii(randUin),
      'iLink-App-Id': 'bot',
      'iLink-App-ClientVersion': encodeClientVersionNum(clientVersion || ILINK_CLIENT_VERSION),
    };
    if (botToken) {
      hdr['AuthorizationType'] = 'ilink_bot_token';
      hdr['Authorization'] = 'Bearer ' + String(botToken);
    }
    return hdr;
  }

  function buildGetQrCodeUrl(baseUrl) {
    var clean = String(baseUrl || ILINK_DEFAULT_BASE_URL).replace(/\/+$/, '');
    return clean + '/ilink/bot/get_bot_qrcode?bot_type=3';
  }

  function buildQrStatusUrl(baseUrl, qrcode) {
    var clean = String(baseUrl || ILINK_DEFAULT_BASE_URL).replace(/\/+$/, '');
    return clean + '/ilink/bot/get_qrcode_status?qrcode=' + encodeURIComponent(String(qrcode || ''));
  }

  function buildGetUpdatesUrl(baseUrl) {
    var clean = String(baseUrl || ILINK_DEFAULT_BASE_URL).replace(/\/+$/, '');
    return clean + '/ilink/bot/getupdates';
  }

  function buildSendMessageUrl(baseUrl) {
    var clean = String(baseUrl || ILINK_DEFAULT_BASE_URL).replace(/\/+$/, '');
    return clean + '/ilink/bot/sendmessage';
  }

  function buildGetUpdatesBody(syncBuf) {
    return {
      get_updates_buf: String(syncBuf || ''),
      base_info: { channel_version: ILINK_CLIENT_VERSION },
    };
  }

  function buildSendTextBody(opts) {
    var o = opts || {};
    var clientId = String(o.clientId || ('mmt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)));
    return {
      msg: {
        from_user_id: '',
        to_user_id: String(o.toUserId || ''),
        client_id: clientId,
        message_type: 2,
        message_state: 2,
        context_token: String(o.contextToken || ''),
        item_list: [
          {
            type: 1,
            text_item: { text: String(o.text || '') },
          },
        ],
      },
      base_info: { channel_version: ILINK_CLIENT_VERSION },
    };
  }

  function createLruDedup(limit) {
    var cap = Math.max(50, Number(limit || 500));
    var map = new Map();
    return {
      seen: function (key) {
        var k = String(key || '');
        if (!k) return false;
        if (map.has(k)) {
          map.delete(k);
          map.set(k, true);
          return true;
        }
        map.set(k, true);
        if (map.size > cap) {
          var oldest = map.keys().next().value;
          map.delete(oldest);
        }
        return false;
      },
      size: function () { return map.size; },
    };
  }

  /**
   * Normalizes iLink `/ilink/bot/getupdates` response payload and skips duplicate message IDs.
   */
  function parseInboundMessages(respJson, dedupCache) {
    var data = respJson && typeof respJson === 'object' ? respJson : {};
    var rawList = Array.isArray(data.msgs)
      ? data.msgs
      : (Array.isArray(data.messages) ? data.messages : []);
    var messages = [];
    var nextSyncBuf = typeof data.get_updates_buf === 'string' ? data.get_updates_buf : null;

    for (var i = 0; i < rawList.length; i++) {
      var m = rawList[i];
      if (!m || typeof m !== 'object') continue;
      // Only handle user-originating messages (message_type 1 or missing); skip bot echoes (message_type 2)
      if (Number(m.message_type) === 2) continue;
      var rawMsgId = (m.msg_id != null && m.msg_id !== '')
        ? m.msg_id
        : ((m.client_id != null && m.client_id !== '') ? m.client_id : (m.from_user_id + '_' + m.create_time_ms + '_' + i));
      var msgId = String(rawMsgId);
      if (dedupCache && typeof dedupCache.seen === 'function' && dedupCache.seen(msgId)) continue;

      var items = Array.isArray(m.item_list) ? m.item_list : [];
      var textParts = [];
      var mediaItems = [];
      for (var j = 0; j < items.length; j++) {
        var it = items[j];
        if (!it || typeof it !== 'object') continue;
        if (it.text_item && typeof it.text_item.text === 'string') {
          textParts.push(it.text_item.text);
        } else if (it.image_item || it.voice_item || it.file_item || it.video_item) {
          mediaItems.push(it);
        }
      }

      messages.push({
        msgId: msgId,
        fromUserId: String(m.from_user_id || ''),
        toUserId: String(m.to_user_id || ''),
        contextToken: String(m.context_token || ''),
        createTimeMs: Number(m.create_time_ms || Date.now()),
        text: textParts.join('\n').trim() || String(m.text || '').trim(),
        mediaItems: mediaItems,
      });
    }

    return {
      nextSyncBuf: nextSyncBuf,
      messages: messages,
    };
  }

  /**
   * Single-owner WeChat whitelist guard: locks on first inbound WeChat user ID, rejects strangers.
   */
  function createOwnerGuard(initialOwnerId) {
    var ownerId = String(initialOwnerId || '').trim();
    return {
      getOwnerId: function () { return ownerId; },
      unbind: function () { ownerId = ''; },
      setOwnerId: function (id) { ownerId = String(id || '').trim(); },
      checkAndBind: function (fromUserId) {
        var uid = String(fromUserId || '').trim();
        if (!uid) return { allowed: false, reason: '缺少发送者 ID' };
        if (!ownerId) {
          ownerId = uid;
          return { allowed: true, newlyBound: true, ownerId: ownerId };
        }
        if (uid === ownerId) {
          return { allowed: true, newlyBound: false, ownerId: ownerId };
        }
        return { allowed: false, ownerId: ownerId, reason: '非已绑定主人微信号，已静默拦截' };
      },
    };
  }

  function stripMatchingQuotes(raw) {
    var s = String(raw || '').trim();
    var pairs = [['“', '”'], ['"', '"'], ['‘', '’'], ["'", "'"], ['「', '」'], ['『', '』']];
    for (var i = 0; i < pairs.length; i++) {
      var open = pairs[i][0];
      var close = pairs[i][1];
      if (s.length >= 2 && s.charAt(0) === open && s.charAt(s.length - 1) === close) {
        return s.slice(1, -1).trim();
      }
    }
    return s;
  }

  function buildCommandMenuText() {
    return [
      '【MomoTalk 指令菜单 / Command Menu】',
      '1. /菜单 | /menu — 查看全部可用指令 / Show all commands',
      '2. /学生：“学生名字” | /student:"Name" — 切换或自动从学生库添加学生 / Switch or auto-add student',
      '3. /自定义学生：“学生名”+“人设描述” | /custom:"Name"+"Persona" — 创建带人设的自定义学生并自动切换 / Create custom student with persona & switch',
      '4. /角色 | /students — 查看当前已添加的学生列表 / List added students',
      '5. /画图 | /draw · /音乐 | /music · /视频 | /video — 创作图片、音乐或短视频 / Create image, music, or video',
      '6. /翻译 | /translate · /写作 | /write · /防诈 | /scam · /代码 | /code — 翻译、写作、防诈或代码 / Translate, write, scam check, or code',
      '7. /状态 | /status · 确认 #XXXX | confirm #XXXX · 取消 | cancel — 状态与外部操作审批 / Status & remote approval',
    ].join('\n');
  }

  function parseWeixinCommand(rawText) {
    var text = String(rawText || '').trim();
    if (!text) return null;

    // 1. Remote approval confirmation or cancel (Bilingual): `确认 #1234`, `confirm #1234`, `取消`, `cancel`
    var aprMatch = text.match(/^(?:确认|同意|批准|confirm|approve)\s*#?(\d{4})$/i);
    if (aprMatch) {
      return { type: 'approval', approve: true, code: aprMatch[1] };
    }
    if (/^(?:取消|拒绝|deny|cancel|reject)$/i.test(text)) {
      return { type: 'approval', approve: false, code: '' };
    }

    // 2. Command menu (Bilingual): `/菜单` | `/menu`
    if (/^\/(?:菜单|menu)$/i.test(text)) {
      return { type: 'menu' };
    }

    // 3. Create custom student with persona (Bilingual, single-line & multiline +, quote-aware):
    //    `/自定义学生：“学生名”+“人设描述”` | `/custom:"Name"+"Persona"` | `/custom-student:"Name"+"Persona"`
    var customMatch = text.match(/^\/(?:自定义学生|custom(?:[-_]?student)?)(?:[:：\s]+)([\s\S]+)$/i);
    if (customMatch) {
      var body = customMatch[1].trim();
      var quoteClose = { '“': '”', '"': '"', '‘': '’', "'": "'", '「': '」', '『': '』' };
      var plusIdx = -1;
      var activeClose = '';
      for (var qi = 0; qi < body.length; qi++) {
        var ch = body.charAt(qi);
        if (activeClose) {
          if (ch === activeClose) activeClose = '';
          continue;
        }
        if (quoteClose[ch]) {
          activeClose = quoteClose[ch];
          continue;
        }
        if (ch === '+' || ch === '＋') {
          plusIdx = qi;
          break;
        }
      }
      if (plusIdx < 0 && activeClose) {
        plusIdx = body.search(/[+＋]/);
      }
      var namePart = plusIdx >= 0 ? body.slice(0, plusIdx) : body;
      var personaPart = plusIdx >= 0 ? body.slice(plusIdx + 1) : '';
      return {
        type: 'create_custom_student',
        name: stripMatchingQuotes(namePart),
        persona: stripMatchingQuotes(personaPart),
      };
    }

    // 4. Switch or auto-add student (Bilingual):
    //    `/学生：“学生名字”` | `/student:"Name"` | `/switch Name` | `/切换 名字`
    var stuMatch = text.match(/^\/(?:学生|student)(?:[:：\s]+)([\s\S]+)$/i);
    if (stuMatch) {
      return { type: 'switch_student', targetName: stripMatchingQuotes(stuMatch[1]) };
    }
    var swMatch = text.match(/^\/?(?:switch|切换|换人|角色)\s+([\s\S]+)$/i);
    if (swMatch) {
      return { type: 'switch_student', targetName: stripMatchingQuotes(swMatch[1]) };
    }
    if (/^\/?(?:角色|students|list)$/i.test(text)) {
      return { type: 'list_students' };
    }

    // 5. Status & help (Bilingual)
    if (/^\/(?:状态|status)$/i.test(text)) return { type: 'status' };
    if (/^\/(?:help|帮助)$/i.test(text)) return { type: 'help' };

    return null;
  }

  // ── Pure-JS ISO/IEC 18004 QR Code Byte-Mode Matrix Encoder (Versions 1..12, EC Level M) ──
  var GF_EXP = new Uint8Array(512);
  var GF_LOG = new Uint8Array(256);
  (function initGalois() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) {
      GF_EXP[j] = GF_EXP[j - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  var RS_GEN_CACHE = Object.create(null);

  function rsGeneratorPoly(ecLen) {
    if (RS_GEN_CACHE[ecLen]) return RS_GEN_CACHE[ecLen];
    var poly = [1];
    for (var i = 0; i < ecLen; i++) {
      var next = new Array(poly.length + 1).fill(0);
      var factor = GF_EXP[i];
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    RS_GEN_CACHE[ecLen] = poly;
    return poly;
  }

  function rsComputeEc(dataBytes, ecLen) {
    var gen = rsGeneratorPoly(ecLen);
    var res = new Uint8Array(dataBytes.length + ecLen);
    res.set(dataBytes, 0);
    for (var i = 0; i < dataBytes.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (var j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(dataBytes.length);
  }

  // ISO/IEC 18004 EC-M specifications: [version, dataCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCenters]
  var QR_M_SPECS = [
    null,
    [1, 16, 10, 1, 16, 0, 0, []],
    [2, 28, 16, 1, 28, 0, 0, [6, 18]],
    [3, 44, 26, 1, 44, 0, 0, [6, 22]],
    [4, 64, 18, 2, 32, 0, 0, [6, 26]],
    [5, 86, 24, 2, 43, 0, 0, [6, 30]],
    [6, 108, 16, 4, 27, 0, 0, [6, 34]],
    [7, 124, 18, 4, 31, 0, 0, [6, 22, 38]],
    [8, 154, 22, 2, 38, 2, 39, [6, 24, 42]],
    [9, 182, 22, 3, 36, 2, 37, [6, 26, 46]],
    [10, 216, 26, 4, 43, 1, 44, [6, 28, 50]],
    [11, 254, 30, 1, 50, 4, 51, [6, 30, 54]],
    [12, 290, 22, 6, 36, 2, 37, [6, 32, 58]],
  ];

  function utf8ToBytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(String(str || ''));
    }
    return new Uint8Array(Buffer.from(String(str || ''), 'utf8'));
  }

  function selectQrVersion(byteLen) {
    for (var v = 1; v < QR_M_SPECS.length; v++) {
      var spec = QR_M_SPECS[v];
      var countBits = v <= 9 ? 8 : 16;
      var maxBytes = Math.floor((spec[1] * 8 - 4 - countBits) / 8);
      if (byteLen <= maxBytes) return spec;
    }
    throw new Error('QR payload too long for Versions 1-12 (' + byteLen + ' bytes)');
  }

  function buildDataCodewords(payloadBytes, spec) {
    var ver = spec[0];
    var totalDataCw = spec[1];
    var bits = [];
    function pushBits(val, len) {
      for (var b = len - 1; b >= 0; b--) {
        bits.push((val >>> b) & 1);
      }
    }
    pushBits(4, 4); // Byte mode = 0100
    pushBits(payloadBytes.length, ver <= 9 ? 8 : 16);
    for (var i = 0; i < payloadBytes.length; i++) {
      pushBits(payloadBytes[i], 8);
    }
    var maxBits = totalDataCw * 8;
    var term = Math.min(4, maxBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    var cw = new Uint8Array(totalDataCw);
    for (var j = 0; j < bits.length / 8; j++) {
      var bval = 0;
      for (var k = 0; k < 8; k++) bval = (bval << 1) | bits[j * 8 + k];
      cw[j] = bval;
    }
    var padIdx = bits.length / 8;
    var toggle = false;
    while (padIdx < totalDataCw) {
      cw[padIdx++] = toggle ? 0x11 : 0xec;
      toggle = !toggle;
    }
    return cw;
  }

  function interleaveBlocks(dataCw, spec) {
    var ecLen = spec[2];
    var g1Count = spec[3];
    var g1Len = spec[4];
    var g2Count = spec[5];
    var g2Len = spec[6];

    var dataBlocks = [];
    var ecBlocks = [];
    var ptr = 0;
    for (var i = 0; i < g1Count; i++) {
      var blk1 = dataCw.slice(ptr, ptr + g1Len);
      ptr += g1Len;
      dataBlocks.push(blk1);
      ecBlocks.push(rsComputeEc(blk1, ecLen));
    }
    for (var j = 0; j < g2Count; j++) {
      var blk2 = dataCw.slice(ptr, ptr + g2Len);
      ptr += g2Len;
      dataBlocks.push(blk2);
      ecBlocks.push(rsComputeEc(blk2, ecLen));
    }

    var out = [];
    var maxDataLen = Math.max(g1Len, g2Len);
    for (var col = 0; col < maxDataLen; col++) {
      for (var b = 0; b < dataBlocks.length; b++) {
        if (col < dataBlocks[b].length) out.push(dataBlocks[b][col]);
      }
    }
    for (var ec = 0; ec < ecLen; ec++) {
      for (var b2 = 0; b2 < ecBlocks.length; b2++) {
        out.push(ecBlocks[b2][ec]);
      }
    }
    return new Uint8Array(out);
  }

  function bchFormatBits(maskId) {
    var data = (0 << 3) | (maskId & 7); // EC-M = 00
    var d = data << 10;
    for (var i = 4; i >= 0; i--) {
      if (d & (1 << (i + 10))) d ^= 0x537 << i;
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function bchVersionBits(ver) {
    var d = ver << 12;
    for (var i = 5; i >= 0; i--) {
      if (d & (1 << (i + 12))) d ^= 0x1f25 << i;
    }
    return (ver << 12) | d;
  }

  function applyMaskFn(maskId, r, c) {
    switch (maskId) {
      case 0: return ((r + c) & 1) === 0;
      case 1: return (r & 1) === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (((r >> 1) + Math.floor(c / 3)) & 1) === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return ((((r * c) % 2) + ((r * c) % 3)) & 1) === 0;
      default: return ((((r + c) & 1) + ((r * c) % 3)) & 1) === 0;
    }
  }

  function encodeQrMatrix(text) {
    var payload = utf8ToBytes(String(text || ''));
    var spec = selectQrVersion(payload.length);
    var ver = spec[0];
    var size = ver * 4 + 17;

    var dataCw = buildDataCodewords(payload, spec);
    var finalBytes = interleaveBlocks(dataCw, spec);

    var modules = new Uint8Array(size * size);
    var isFunc = new Uint8Array(size * size);

    function setFunc(r, c, dark) {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      var idx = r * size + c;
      modules[idx] = dark ? 1 : 0;
      isFunc[idx] = 1;
    }

    function placeFinder(topR, leftC) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var r = topR + dr;
          var c = leftC + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          var dark = false;
          if (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) {
            var ring = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
            dark = ring === 3 || ring <= 1;
          }
          setFunc(r, c, dark);
        }
      }
    }

    placeFinder(0, 0);
    placeFinder(0, size - 7);
    placeFinder(size - 7, 0);

    // Alignment patterns
    var centers = spec[7];
    for (var ai = 0; ai < centers.length; ai++) {
      for (var aj = 0; aj < centers.length; aj++) {
        var cr = centers[ai];
        var cc = centers[aj];
        if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8)) continue;
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            var d = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(cr + dr, cc + dc, d === 2 || d === 0);
          }
        }
      }
    }

    // Timing patterns
    for (var k = 8; k < size - 8; k++) {
      setFunc(6, k, (k & 1) === 0);
      setFunc(k, 6, (k & 1) === 0);
    }

    // Dark module + reserve format areas
    setFunc(size - 8, 8, true);
    for (var f = 0; f < 9; f++) {
      if (f !== 6) {
        setFunc(8, f, false);
        setFunc(f, 8, false);
      }
    }
    for (var f2 = 0; f2 < 8; f2++) {
      setFunc(8, size - 1 - f2, false);
      if (f2 < 7) setFunc(size - 1 - f2, 8, false);
    }

    // Version info for V >= 7
    if (ver >= 7) {
      var vBits = bchVersionBits(ver);
      for (var vb = 0; vb < 18; vb++) {
        var bit = ((vBits >> vb) & 1) === 1;
        var rowOffset = size - 11 + (vb % 3);
        var colIndex = Math.floor(vb / 3);
        setFunc(rowOffset, colIndex, bit);
        setFunc(colIndex, rowOffset, bit);
      }
    }

    // Place codeword bits in upward/downward zigzag
    var bitIdx = 0;
    var totalBits = finalBytes.length * 8;
    var upward = true;
    for (var rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
      if (rightCol === 6) rightCol = 5;
      for (var step = 0; step < size; step++) {
        var r = upward ? (size - 1 - step) : step;
        for (var dc = 0; dc < 2; dc++) {
          var c = rightCol - dc;
          var pos = r * size + c;
          if (!isFunc[pos]) {
            var darkBit = false;
            if (bitIdx < totalBits) {
              darkBit = ((finalBytes[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            modules[pos] = darkBit ? 1 : 0;
          }
        }
      }
      upward = !upward;
    }

    // Evaluate masks 0..7 and select lowest penalty
    var bestMask = 0;
    var bestPenalty = Infinity;
    var bestGrid = null;

    for (var maskId = 0; maskId < 8; maskId++) {
      var grid = new Uint8Array(modules);
      for (var r = 0; r < size; r++) {
        for (var c = 0; c < size; c++) {
          var idx = r * size + c;
          if (!isFunc[idx] && applyMaskFn(maskId, r, c)) {
            grid[idx] ^= 1;
          }
        }
      }
      var fmt = bchFormatBits(maskId);
      for (var i = 0; i <= 5; i++) grid[8 * size + i] = (fmt >> (14 - i)) & 1;
      grid[8 * size + 7] = (fmt >> 8) & 1;
      grid[8 * size + 8] = (fmt >> 7) & 1;
      grid[7 * size + 8] = (fmt >> 6) & 1;
      for (var j = 9; j < 15; j++) grid[(14 - j) * size + 8] = (fmt >> (14 - j)) & 1;

      for (var b = 0; b < 7; b++) grid[(size - 1 - b) * size + 8] = (fmt >> (14 - b)) & 1;
      for (var b2 = 0; b2 < 8; b2++) grid[8 * size + (size - 8 + b2)] = (fmt >> (7 - b2)) & 1;

      // Full ISO/IEC 18004 N1 (rows+cols) + N2 (2x2 blocks) + N3 (finder-like 10111010000 / 00001011101) + N4 (balance)
      var penalty = 0;
      var darkCount = 0;
      for (var pr = 0; pr < size; pr++) {
        var rowBase = pr * size;
        var runColor = -1;
        var runLen = 0;
        var rWin = 0;
        for (var pc = 0; pc < size; pc++) {
          var v = grid[rowBase + pc];
          if (v) darkCount++;
          if (v === runColor) {
            runLen++;
            if (runLen === 5) penalty += 3;
            else if (runLen > 5) penalty += 1;
          } else {
            runColor = v;
            runLen = 1;
          }
          rWin = ((rWin << 1) | v) & 0x7ff;
          if (pc >= 10 && (rWin === 0x5d0 || rWin === 0x05d)) {
            penalty += 40;
          }
          if (pr < size - 1 && pc < size - 1) {
            if (v === grid[rowBase + pc + 1] && v === grid[rowBase + size + pc] && v === grid[rowBase + size + pc + 1]) {
              penalty += 3;
            }
          }
        }
      }
      for (var pc2 = 0; pc2 < size; pc2++) {
        var cRunColor = -1;
        var cRunLen = 0;
        var cWin = 0;
        for (var pr2 = 0; pr2 < size; pr2++) {
          var vc = grid[pr2 * size + pc2];
          if (vc === cRunColor) {
            cRunLen++;
            if (cRunLen === 5) penalty += 3;
            else if (cRunLen > 5) penalty += 1;
          } else {
            cRunColor = vc;
            cRunLen = 1;
          }
          cWin = ((cWin << 1) | vc) & 0x7ff;
          if (pr2 >= 10 && (cWin === 0x5d0 || cWin === 0x05d)) {
            penalty += 40;
          }
        }
      }
      var darkPct = (darkCount * 100) / (size * size);
      penalty += Math.floor(Math.abs(darkPct - 50) / 5) * 10;
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = maskId;
        bestGrid = grid;
      }
    }

    return {
      version: ver,
      size: size,
      maskId: bestMask,
      modules: bestGrid,
    };
  }

  return {
    ILINK_DEFAULT_BASE_URL: ILINK_DEFAULT_BASE_URL,
    ILINK_CLIENT_VERSION: ILINK_CLIENT_VERSION,
    validateIlinkBaseUrl: validateIlinkBaseUrl,
    buildIlinkHeaders: buildIlinkHeaders,
    buildGetQrCodeUrl: buildGetQrCodeUrl,
    buildQrStatusUrl: buildQrStatusUrl,
    buildGetUpdatesUrl: buildGetUpdatesUrl,
    buildSendMessageUrl: buildSendMessageUrl,
    buildGetUpdatesBody: buildGetUpdatesBody,
    buildSendTextBody: buildSendTextBody,
    createLruDedup: createLruDedup,
    parseInboundMessages: parseInboundMessages,
    createOwnerGuard: createOwnerGuard,
    stripMatchingQuotes: stripMatchingQuotes,
    buildCommandMenuText: buildCommandMenuText,
    parseWeixinCommand: parseWeixinCommand,
    encodeQrMatrix: encodeQrMatrix,
  };
});
