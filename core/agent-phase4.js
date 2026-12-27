/**
 * MomoTalk Agent Phase 4 Creative Orchestrator & Zero-OOM Slot Guard (UMD, zero external dependencies).
 * Coordinates both:
 *   1. Mobile Offline Edge Path (Single-Slot Zero-OOM: unloads resident LLM -> runs synth -> releases slot in finally)
 *   2. LAN Desktop Fallback Path (OpenAI-compatible / SD-WebUI / ComfyUI over validated LAN endpoint; preserves mobile LLM)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    var synth = null;
    try { synth = require('./agent-media-synth'); } catch (_) {}
    module.exports = factory(synth);
  } else {
    root.MmtAgentPhase4 = factory(root.MmtAgentMediaSynth || null);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Synth) {
  'use strict';

  function parseNumericIpv4(host) {
    var h = String(host || '').trim();
    if (/^\d+$/.test(h)) {
      var n = Number(h);
      if (Number.isInteger(n) && n >= 0 && n <= 0xffffffff) {
        return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
      }
      return null;
    }
    var parts = h.split('.');
    if (parts.length !== 4) return null;
    var out = [];
    for (var i = 0; i < 4; i++) {
      if (!/^\d+$/.test(parts[i])) return null;
      var v = Number(parts[i]);
      if (v < 0 || v > 255) return null;
      out.push(v);
    }
    return out;
  }

  function isLanIpv4(oct) {
    if (!oct) return false;
    if (oct[0] === 127) return true;
    if (oct[0] === 10) return true;
    if (oct[0] === 192 && oct[1] === 168) return true;
    if (oct[0] === 172 && oct[1] >= 16 && oct[1] <= 31) return true;
    return false;
  }

  function parseIpv6Groups(raw) {
    var addr = String(raw || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
    if (!addr || addr.indexOf(':') < 0) return null;
    if (addr.indexOf('.') >= 0) {
      var lastColon = addr.lastIndexOf(':');
      var oct = parseNumericIpv4(addr.slice(lastColon + 1));
      if (!oct) return null;
      addr = addr.slice(0, lastColon + 1) + ((oct[0] << 8) | oct[1]).toString(16) + ':' + ((oct[2] << 8) | oct[3]).toString(16);
    }
    var dbl = addr.indexOf('::');
    var groups;
    if (dbl >= 0) {
      if (addr.indexOf('::', dbl + 2) >= 0) return null;
      var left = addr.slice(0, dbl) ? addr.slice(0, dbl).split(':') : [];
      var right = addr.slice(dbl + 2) ? addr.slice(dbl + 2).split(':') : [];
      var missing = 8 - (left.length + right.length);
      if (missing < 1) return null;
      groups = left.concat(new Array(missing).fill('0'), right);
    } else {
      groups = addr.split(':');
      if (groups.length !== 8) return null;
    }
    var nums = [];
    for (var i = 0; i < groups.length; i++) {
      if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
      nums.push(parseInt(groups[i], 16));
    }
    return nums.length === 8 ? nums : null;
  }

  function isBlockedIpv4Octets(oct) {
    if (!oct) return false;
    if (oct[0] === 0) return true;
    if (oct[0] === 169 && oct[1] === 254) return true; // AWS/GCP/Azure metadata / link-local
    if (oct[0] === 100 && oct[1] === 100 && oct[2] === 100 && oct[3] === 200) return true; // Alibaba IMDS
    if (oct[0] === 192 && oct[1] === 0 && oct[2] === 0 && oct[3] === 192) return true; // Oracle IMDS
    return false;
  }

  function isBlockedMetadataOrUnspecified(host) {
    var clean = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0];
    if (!clean) return true;
    if (
      clean === 'metadata.google.internal' ||
      clean === 'metadata.goog' ||
      clean === 'metadata.azure.internal' ||
      clean.endsWith('.metadata.google.internal')
    ) {
      return true;
    }
    var oct = parseNumericIpv4(clean);
    if (oct && isBlockedIpv4Octets(oct)) return true;
    var g = parseIpv6Groups(clean);
    if (g) {
      if (g.every(function (v) { return v === 0; })) return true;
      if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;
      if (g[0] === 0xfd00 && g[1] === 0x0ec2 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 && g[7] === 0x0254) {
        return true; // AWS IMDSv2 IPv6
      }
      var isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
      var isTranslated = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0;
      var isCompat = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && !(g[6] === 0 && g[7] === 1);
      var isNat64 = g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
      if (isMapped || isTranslated || isCompat || isNat64) {
        var emb = [(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff];
        if (isBlockedIpv4Octets(emb)) return true;
      }
    }
    return false;
  }

  /**
   * Validates user-configured LAN Desktop / API creative endpoints.
   * Permits HTTP strictly for loopback/RFC1918 LAN nodes (plus .local mDNS),
   * enforces HTTPS for non-LAN hosts, and blocks cloud metadata / link-local / file schemes.
   */
  function validateLanDesktopEndpoint(rawUrl) {
    var trimmed = String(rawUrl || '').trim();
    if (!trimmed) return { ok: false, reason: '局域网节点地址不能为空' };
    var u;
    try {
      u = new URL(trimmed);
    } catch (_) {
      return { ok: false, reason: 'URL 格式无效' };
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { ok: false, reason: '仅支持 http:// 或 https:// 协议' };
    }
    if (u.username || u.password) {
      return { ok: false, reason: '地址不得包含内嵌用户名或密码' };
    }

    var host = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').split('%')[0];
    if (isBlockedMetadataOrUnspecified(host)) {
      return { ok: false, reason: '禁止访问云元数据 (169.254.x.x)、链路本地或未指定地址' };
    }

    var oct = parseNumericIpv4(host);
    var isLan = host === 'localhost' || host === '::1' || host.endsWith('.local') || isLanIpv4(oct);

    if (!isLan && u.protocol !== 'https:') {
      return { ok: false, reason: '非局域网公网节点必须使用 HTTPS 协议' };
    }

    return {
      ok: true,
      url: u.toString().replace(/\/+$/, ''),
      host: host,
      port: u.port || (u.protocol === 'https:' ? '443' : '80'),
      isLan: isLan,
    };
  }

  /**
   * Computes safe generation ceilings matched to device RAM so mobile never hits OOM.
   */
  function resolveMobileMemoryBudget(totalRamGB, kind) {
    var ram = Number(totalRamGB);
    if (!Number.isFinite(ram) || ram <= 0) ram = 6;
    var k = String(kind || 'image_gen');

    var tier;
    if (ram <= 4.5) {
      tier = {
        tier: '4gb',
        imageWidth: 512,
        imageHeight: 512,
        musicDurationSec: 10,
        sampleRate: 22050,
        videoWidth: 480,
        videoHeight: 270,
        fps: 12,
        videoDurationSec: 4,
      };
    } else if (ram <= 7.5) {
      tier = {
        tier: '6gb',
        imageWidth: 640,
        imageHeight: 640,
        musicDurationSec: 14,
        sampleRate: 22050,
        videoWidth: 640,
        videoHeight: 360,
        fps: 15,
        videoDurationSec: 6,
      };
    } else {
      tier = {
        tier: '8gb+',
        imageWidth: 768,
        imageHeight: 768,
        musicDurationSec: 18,
        sampleRate: 44100,
        videoWidth: 720,
        videoHeight: 404,
        fps: 20,
        videoDurationSec: 8,
      };
    }

    var ramMap = { image_gen: 280, music_gen: 190, video_gen: 360 };
    tier.estimatedRamMB = ramMap[k] || 280;
    return tier;
  }

  function resolveCreativeRoute(kind, prefs, capabilities) {
    var p = prefs || {};
    var mode = String(p.routeMode || 'auto').toLowerCase();
    var lanUrl = String(p.lanUrl || '').trim();
    var lanCheck = lanUrl ? validateLanDesktopEndpoint(lanUrl) : { ok: false, reason: '未填写局域网节点地址' };

    if (mode === 'local') {
      return { route: 'local_offline', canFallback: false, endpoint: '', label: '手机离线端侧' };
    }
    if (mode === 'lan') {
      if (!lanCheck.ok) {
        return { route: 'none', canFallback: false, reason: lanCheck.reason || '局域网节点地址无效' };
      }
      return { route: 'lan_desktop', canFallback: false, endpoint: lanCheck.url, label: '局域网桌面节点' };
    }
    if (mode === 'auto' && lanCheck.ok) {
      return { route: 'lan_desktop', canFallback: true, endpoint: lanCheck.url, label: '局域网桌面优先（失败自动端侧回退）' };
    }
    return {
      route: 'local_offline',
      canFallback: false,
      endpoint: '',
      label: capabilities && capabilities.nativeRuntime ? '手机离线端侧引擎' : '离线端侧合成引擎',
    };
  }

  /**
   * Coordinates atomic single-heavy-engine RAM slot switching on mobile devices.
   * Ensures any active LLM GGUF handle is unloaded BEFORE heavy creative synthesis runs,
   * and guarantees slot cleanup inside finally {}.
   */
  function createCreativeSlotCoordinator(localAiBridge) {
    var acquired = false;
    var activeKind = '';
    var unloadedLlmBeforeGen = false;

    async function acquire(kind, estimatedRamMB) {
      activeKind = String(kind || 'creative');
      unloadedLlmBeforeGen = false;

      if (!localAiBridge) {
        acquired = true;
        return { ok: true, unloadedLlmBeforeGen: false, activeKind: activeKind };
      }

      var prevSlot = null;
      if (typeof localAiBridge.activeSlot === 'function') {
        try {
          prevSlot = await localAiBridge.activeSlot();
        } catch (_) {}
      }

      if (typeof localAiBridge.acquireCreativeSlot === 'function') {
        var res = await localAiBridge.acquireCreativeSlot({
          kind: activeKind,
          estimatedRamMB: Number(estimatedRamMB || 256),
        });
        if (res && res.ok === false) {
          throw new Error(res.error || '无法申请创作内存槽位');
        }
        unloadedLlmBeforeGen = Boolean((prevSlot && prevSlot.loaded) || (res && res.unloadedPrevious));
        acquired = true;
        return { ok: true, unloadedLlmBeforeGen: unloadedLlmBeforeGen, activeKind: activeKind };
      }

      if (prevSlot && prevSlot.loaded && typeof localAiBridge.unload === 'function') {
        await localAiBridge.unload();
        unloadedLlmBeforeGen = true;
      }
      acquired = true;
      return { ok: true, unloadedLlmBeforeGen: unloadedLlmBeforeGen, activeKind: activeKind };
    }

    async function release() {
      if (!acquired) return { ok: true };
      acquired = false;
      if (localAiBridge && typeof localAiBridge.releaseCreativeSlot === 'function') {
        try {
          return await localAiBridge.releaseCreativeSlot();
        } catch (_) {}
      }
      return { ok: true };
    }

    return {
      acquire: acquire,
      release: release,
      isAcquired: function () { return acquired; },
      didUnloadLlm: function () { return unloadedLlmBeforeGen; },
    };
  }

  function buildCreativeCardDescriptor(opts) {
    var o = opts || {};
    var kindMap = {
      image_gen: 'generated_image',
      music_gen: 'generated_audio',
      video_gen: 'generated_video',
    };
    var cardKind = kindMap[o.kind] || String(o.cardKind || o.kind || 'generated_image');
    return {
      id: String(o.id || ('p4_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))),
      toolId: String(o.toolId || o.kind || 'image_gen'),
      kind: cardKind,
      title: String(o.title || 'AI 创作作品'),
      badge: String(o.badge || 'Phase 4 · 创作'),
      routeUsed: String(o.routeUsed || 'local_offline'),
      routeLabel: String(o.routeLabel || '手机离线端侧'),
      fallbackFromLan: Boolean(o.fallbackFromLan),
      lanFallbackReason: String(o.lanFallbackReason || ''),
      unloadedLlmBeforeGen: Boolean(o.unloadedLlmBeforeGen),
      budget: o.budget || null,
      studentName: String(o.studentName || ''),
      studentNote: String(o.studentNote || ''),
      prompt: String(o.prompt || ''),
      mediaUrl: String(o.mediaUrl || ''),
      audioUrl: String(o.audioUrl || ''),
      posterUrl: String(o.posterUrl || ''),
      peaks: Array.isArray(o.peaks) ? o.peaks : null,
      storyboard: o.storyboard || null,
      meta: o.meta || {},
      summary: String(o.summary || ''),
      createdAt: Number(o.createdAt || Date.now()),
    };
  }

  async function tryLanDesktopGeneration(endpoint, kind, prompt, student, lanRequestFn, budget) {
    if (typeof lanRequestFn !== 'function') {
      throw new Error('当前宿主未注入局域网请求代理');
    }

    if (kind === 'image_gen') {
      // 1. OpenAI-compatible (/v1/images/generations) -> local-ai / OneAPI / LiteLLM / ComfyUI-OpenAI
      var r1 = await lanRequestFn({
        url: endpoint + '/v1/images/generations',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt,
          n: 1,
          size: budget.imageWidth + 'x' + budget.imageHeight,
          response_format: 'b64_json',
        }),
      });
      if (r1 && r1.ok) {
        var j1 = typeof r1.json === 'object' ? r1.json : JSON.parse(r1.text || '{}');
        var item = j1 && Array.isArray(j1.data) ? j1.data[0] : null;
        if (item && (item.b64_json || item.url)) {
          var imgUrl = item.b64_json ? ('data:image/png;base64,' + item.b64_json) : String(item.url);
          return { mediaUrl: imgUrl, engine: 'lan-openai-images', width: budget.imageWidth, height: budget.imageHeight };
        }
      }

      // 2. Automatic1111 / SD-WebUI (/sdapi/v1/txt2img) if HTTP 404/405 from endpoint
      if (r1 && (r1.status === 404 || r1.status === 405)) {
        var r2 = await lanRequestFn({
          url: endpoint + '/sdapi/v1/txt2img',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: prompt,
            width: budget.imageWidth,
            height: budget.imageHeight,
            steps: 20,
          }),
        });
        if (r2 && r2.ok) {
          var j2 = typeof r2.json === 'object' ? r2.json : JSON.parse(r2.text || '{}');
          if (j2 && Array.isArray(j2.images) && j2.images[0]) {
            return {
              mediaUrl: 'data:image/png;base64,' + j2.images[0],
              engine: 'lan-sdwebui',
              width: budget.imageWidth,
              height: budget.imageHeight,
            };
          }
        }
      }

      throw new Error((r1 && r1.error) || ('局域网生图接口返回 HTTP ' + (r1 ? r1.status : 0)));
    }

    if (kind === 'music_gen') {
      var rm = await lanRequestFn({
        url: endpoint + '/v1/audio/generations',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt,
          duration: budget.musicDurationSec,
          response_format: 'wav',
        }),
      });
      if (rm && rm.ok) {
        if (rm.b64) {
          var mime = rm.mime || 'audio/wav';
          return {
            audioUrl: 'data:' + mime + ';base64,' + rm.b64,
            durationSec: budget.musicDurationSec,
            engine: 'lan-audio',
          };
        }
        var jm = typeof rm.json === 'object' ? rm.json : JSON.parse(rm.text || '{}');
        var aUrl = (jm && (jm.url || jm.audio_url || (jm.data && jm.data[0] && (jm.data[0].url || (jm.data[0].b64_json ? 'data:audio/wav;base64,' + jm.data[0].b64_json : ''))))) || '';
        if (aUrl) {
          return { audioUrl: aUrl, durationSec: budget.musicDurationSec, engine: 'lan-audio' };
        }
      }
      throw new Error((rm && rm.error) || ('局域网音乐接口不可用 (HTTP ' + (rm ? rm.status : 0) + ')'));
    }

    // video_gen
    var rv = await lanRequestFn({
      url: endpoint + '/v1/video/generations',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: prompt,
        duration: budget.videoDurationSec,
        width: budget.videoWidth,
        height: budget.videoHeight,
      }),
    });
    if (rv && rv.ok) {
      if (rv.b64) {
        return { mediaUrl: 'data:' + (rv.mime || 'video/mp4') + ';base64,' + rv.b64, engine: 'lan-video' };
      }
      var jv = typeof rv.json === 'object' ? rv.json : JSON.parse(rv.text || '{}');
      var vUrl = (jv && (jv.url || jv.video_url || (jv.data && jv.data[0] && jv.data[0].url))) || '';
      if (vUrl) {
        return { mediaUrl: vUrl, engine: 'lan-video' };
      }
    }
    throw new Error((rv && rv.error) || ('局域网视频接口不可用 (HTTP ' + (rv ? rv.status : 0) + ')'));
  }

  function defaultOfflineSynth(kind, prompt, student, budget) {
    if (!Synth) throw new Error('MmtAgentMediaSynth 未加载');
    var studentName = (student && student.name) || '学生';

    if (kind === 'image_gen') {
      var art = Synth.synthesizeProceduralArtworkRgba(prompt, budget.imageWidth, budget.imageHeight, {
        studentName: studentName,
      });
      return {
        rgba: art.rgba,
        width: art.width,
        height: art.height,
        theme: art.theme,
        engine: 'offline-procedural-art',
      };
    }

    if (kind === 'music_gen') {
      var wav = Synth.synthesizeMusicWav(prompt, {
        studentName: studentName,
        durationSec: budget.musicDurationSec,
        sampleRate: budget.sampleRate,
        maxDurationSec: budget.musicDurationSec,
      });
      return {
        audioUrl: wav.dataUrl,
        wavBytes: wav.wavBytes,
        durationSec: wav.durationSec,
        bpm: wav.bpm,
        mood: wav.mood,
        peaks: wav.peaks,
        engine: 'offline-dsp-wav',
      };
    }

    // video_gen
    var sb = Synth.buildVideoStoryboardPlan(prompt, {
      studentName: studentName,
      durationSec: budget.videoDurationSec,
    });
    var poster = Synth.renderVideoFrameRgba(sb, 0, Math.max(2, budget.fps * budget.videoDurationSec), budget.videoWidth, budget.videoHeight);
    var bgm = Synth.synthesizeMusicWav(prompt, {
      studentName: studentName,
      durationSec: budget.videoDurationSec,
      sampleRate: Math.min(22050, budget.sampleRate),
      maxDurationSec: budget.videoDurationSec,
    });
    return {
      storyboard: sb,
      posterFrame: poster,
      audioUrl: bgm.dataUrl,
      peaks: bgm.peaks,
      durationSec: sb.durationSec,
      width: budget.videoWidth,
      height: budget.videoHeight,
      fps: budget.fps,
      engine: 'offline-storyboard-video',
    };
  }

  /**
   * Executes image / music / video generation across:
   *   Path 1: Mobile Offline Edge (with Zero-OOM atomic slot acquisition & finally release)
   *   Path 2: LAN Desktop Node (preserving mobile LLM; auto-falls back to Mobile Offline Edge on failure)
   */
  async function executeCreativeGeneration(opts) {
    var o = opts || {};
    var kind = String(o.kind || 'image_gen');
    var prompt = String(o.prompt || '').trim() || '柔和樱花黄昏';
    var student = o.student && typeof o.student === 'object' ? o.student : { name: '学生' };
    var prefs = o.prefs || {};
    var caps = o.capabilities || { totalRamGB: 6 };
    var budget = resolveMobileMemoryBudget(caps.totalRamGB, kind);
    var route = resolveCreativeRoute(kind, prefs, caps);

    if (route.route === 'none') {
      throw new Error(route.reason || '当前算力路由不可用');
    }

    var fallbackFromLan = false;
    var lanErrMsg = '';
    var titleMap = {
      image_gen: '角色灵感绘卷',
      music_gen: '角色原创配乐',
      video_gen: '角色分镜短视频',
    };

    if (route.route === 'lan_desktop') {
      try {
        var lanRes = await tryLanDesktopGeneration(route.endpoint, kind, prompt, student, o.lanRequestFn, budget);
        var lanSummary = '「' + student.name + '」通过局域网桌面节点完成了创作：' + prompt.slice(0, 36);
        return buildCreativeCardDescriptor({
          kind: kind,
          title: titleMap[kind] || 'AI 创作',
          badge: '局域网桌面算力 · ' + (lanRes.engine || 'LAN'),
          routeUsed: 'lan_desktop',
          routeLabel: '局域网桌面节点',
          fallbackFromLan: false,
          unloadedLlmBeforeGen: false,
          budget: budget,
          studentName: student.name,
          studentNote: lanRes.studentNote || ('老师，已经借用局域网桌面显卡算力为你生成好了「' + prompt.slice(0, 28) + '」~'),
          prompt: prompt,
          mediaUrl: lanRes.mediaUrl || '',
          audioUrl: lanRes.audioUrl || '',
          posterUrl: lanRes.posterUrl || '',
          peaks: lanRes.peaks || null,
          storyboard: lanRes.storyboard || null,
          meta: lanRes,
          summary: lanSummary,
        });
      } catch (err) {
        lanErrMsg = String((err && err.message) || err);
        if (!route.canFallback) {
          throw new Error('局域网桌面节点调用失败（当前锁定仅局域网模式）：' + lanErrMsg);
        }
        fallbackFromLan = true;
      }
    }

    // Mobile Offline Edge Path (or LAN->Offline Automatic Fallback) with strict Zero-OOM Single-Slot discipline
    var coord = createCreativeSlotCoordinator(o.localAiBridge || null);
    var slotInfo = await coord.acquire(kind, budget.estimatedRamMB);
    var offRes;
    try {
      if (typeof o.offlineSynthFn === 'function') {
        offRes = await o.offlineSynthFn(budget, slotInfo, Synth);
      } else {
        offRes = defaultOfflineSynth(kind, prompt, student, budget);
      }
    } finally {
      await coord.release();
    }

    var routeUsed = fallbackFromLan ? 'local_offline_fallback' : 'local_offline';
    var routeLabel = fallbackFromLan
      ? ('局域网回退至手机离线端侧（原因：' + lanErrMsg.slice(0, 40) + '）')
      : ('手机离线端侧（' + budget.tier.toUpperCase() + ' 安全档）');
    var noteDefault = fallbackFromLan
      ? ('「' + student.name + '」：局域网节点暂未连通，我已自动切换为手机端侧离线引擎为你生成完成啦（全程已开启零 OOM 内存保护）~')
      : ('「' + student.name + '」：老师，这是我用本地离线引擎为你创作的「' + prompt.slice(0, 24) + '」，快看看/听听看吧~');

    return buildCreativeCardDescriptor({
      kind: kind,
      title: titleMap[kind] || 'AI 创作',
      badge: fallbackFromLan ? '局域网→端侧回退' : ('端侧离线 · ' + budget.tier.toUpperCase()),
      routeUsed: routeUsed,
      routeLabel: routeLabel,
      fallbackFromLan: fallbackFromLan,
      lanFallbackReason: lanErrMsg,
      unloadedLlmBeforeGen: Boolean(slotInfo.unloadedLlmBeforeGen),
      budget: budget,
      studentName: student.name,
      studentNote: (offRes && offRes.studentNote) || noteDefault,
      prompt: prompt,
      mediaUrl: (offRes && offRes.mediaUrl) || '',
      audioUrl: (offRes && offRes.audioUrl) || '',
      posterUrl: (offRes && offRes.posterUrl) || '',
      peaks: (offRes && offRes.peaks) || null,
      storyboard: (offRes && offRes.storyboard) || null,
      meta: offRes || {},
      summary: '「' + student.name + '」完成了「' + (titleMap[kind] || kind) + '」创作：' + prompt.slice(0, 36),
    });
  }

  return {
    validateLanDesktopEndpoint: validateLanDesktopEndpoint,
    resolveMobileMemoryBudget: resolveMobileMemoryBudget,
    resolveCreativeRoute: resolveCreativeRoute,
    createCreativeSlotCoordinator: createCreativeSlotCoordinator,
    buildCreativeCardDescriptor: buildCreativeCardDescriptor,
    executeCreativeGeneration: executeCreativeGeneration,
  };
});
