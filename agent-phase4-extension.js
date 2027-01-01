/**
 * MomoTalk Agent Phase 4 Creative Studio & In-Chat Generation Extension:
 *   - Image Creator (image_gen)
 *   - Music Studio  (music_gen)
 *   - Short Video Studio (video_gen)
 * Routes seamlessly across LAN Desktop Nodes (ComfyUI / SD-WebUI / OpenAI) and Mobile Offline Edge
 * with strict Zero-OOM Single-Slot LLM unloading & release guarantees.
 */
(function () {
  'use strict';

  function getUI() { return window.mmtAgentUI || null; }
  function getPhase4() { return window.MmtAgentPhase4 || null; }
  function getSynth() { return window.MmtAgentMediaSynth || null; }

  function toast(msg, ok) {
    const ui = getUI();
    if (ui && ui._helpers && typeof ui._helpers.toast === 'function') {
      ui._helpers.toast(msg, ok);
    }
  }

  function escHtml(s) {
    const ui = getUI();
    if (ui && ui._helpers && typeof ui._helpers.escHtml === 'function') {
      return ui._helpers.escHtml(s);
    }
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function rgbaToPngDataUrl(rgba, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const ctx = canvas.getContext('2d');
      const clamped = rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba);
      ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
      return canvas.toDataURL('image/png');
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  async function saveCreativeMedia(urlOrDataUrl, filename) {
    const safeName = String(filename || ('momotalk_media_' + Date.now() + '.bin')).replace(/[\\/:*?"<>|]/g, '_');
    try {
      let dataUrl = String(urlOrDataUrl || '').trim();
      if (/^blob:/i.test(dataUrl)) {
        const resp = await fetch(dataUrl);
        const blob = await resp.blob();
        dataUrl = await new Promise((res, rej) => {
          const rd = new FileReader();
          rd.onload = () => res(String(rd.result || ''));
          rd.onerror = () => rej(new Error('读取媒体 Blob 失败'));
          rd.readAsDataURL(blob);
        });
      }
      if (/^data:(?:audio|video)\//i.test(dataUrl) && window.mmtAgent && typeof window.mmtAgent.saveMediaFile === 'function') {
        const res = await window.mmtAgent.saveMediaFile({ dataUrl, filename: safeName });
        if (res && res.ok) {
          toast(`已保存至系统目录${res.path ? `：${res.path}` : ''}`, true);
          return res;
        }
        if (res && !res.fallbackDownload) {
          toast(`保存失败：${res.error || '未知错误'}`, false);
          return res;
        }
      }
      const a = document.createElement('a');
      a.href = urlOrDataUrl;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast(`已导出文件：${safeName}`, true);
      return { ok: true, filename: safeName };
    } catch (err) {
      toast(`保存失败：${(err && err.message) || err}`, false);
      return { ok: false, error: (err && err.message) || String(err) };
    }
  }

  async function persistImageDataUrl(dataUrl) {
    if (window.mmtImages && typeof window.mmtImages.save === 'function') {
      try {
        const saved = await window.mmtImages.save(dataUrl);
        if (saved) return saved;
      } catch {}
    }
    return dataUrl;
  }

  async function optionalPersonaDraft(student, kind, prompt) {
    const ui = getUI();
    const invoke = ui && ui._helpers && ui._helpers.invokeCompletion;
    if (typeof invoke !== 'function') return { note: '', captions: null };
    let tid = null;
    try {
      const taskLabel = kind === 'image_gen'
        ? '给老师画一张插画'
        : (kind === 'music_gen' ? '给老师写一段原创配乐' : '给老师制作一个三幕分镜短视频');
      const timer = new Promise((_, rej) => { tid = setTimeout(() => rej(new Error('timeout')), 5500); });
      const msgs = [
        { role: 'system', content: (student && student.persona) || `你是「${(student && student.name) || '学生'}」，请维持你的性格与口癖。` },
        { role: 'user', content: `老师希望你${taskLabel}，主题是「${prompt}」。请用 1 句温馨简短的中文回应老师（不要超过 60 字）。` },
      ];
      const reply = await Promise.race([
        invoke(msgs, { temperature: 0.75, maxTokens: 120 }),
        timer,
      ]);
      const rawText = (reply && typeof reply === 'object') ? (reply.text || reply.content || '') : reply;
      const clean = String(rawText || '').trim().replace(/\s+/g, ' ').slice(0, 90);
      return { note: clean ? `「${student.name}」：${clean}` : '', captions: null };
    } catch {
      return { note: '', captions: null };
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function recordStoryboardClip({ plan, budget, synth, audioDataUrl, isCancelled }) {
    const totalFrames = Math.max(12, Math.min(120, Math.round(budget.fps * budget.videoDurationSec)));
    const canvas = document.createElement('canvas');
    canvas.width = budget.videoWidth;
    canvas.height = budget.videoHeight;
    const ctx = canvas.getContext('2d');
    const reusableRgba = new Uint8ClampedArray(budget.videoWidth * budget.videoHeight * 4);
    const frameImgData = new ImageData(reusableRgba, budget.videoWidth, budget.videoHeight);

    // Poster from middle frame so preview looks lively before play
    synth.renderVideoFrameRgba(plan, Math.floor(totalFrames / 3), totalFrames, budget.videoWidth, budget.videoHeight, reusableRgba);
    ctx.putImageData(frameImgData, 0, 0);
    const posterUrl = canvas.toDataURL('image/png');

    const mime = typeof MediaRecorder !== 'undefined'
      ? ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
      : null;

    const storyboardFallback = () => ({
      mediaUrl: '',
      posterUrl,
      audioUrl: audioDataUrl,
      storyboard: plan,
      durationSec: plan.durationSec,
      fps: budget.fps,
      width: budget.videoWidth,
      height: budget.videoHeight,
      engine: 'offline-storyboard-canvas',
    });

    if (!mime || typeof canvas.captureStream !== 'function' || (typeof isCancelled === 'function' && isCancelled())) {
      canvas.width = 0;
      canvas.height = 0;
      return storyboardFallback();
    }

    let stream = null;
    try {
      stream = canvas.captureStream(budget.fps);
      const chunks = [];
      const rec = new MediaRecorder(stream, { mimeType: mime });
      let recFailed = false;
      let stopTid = null;
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      const stopPromise = new Promise((res) => {
        let settled = false;
        const finish = (blob) => {
          if (settled) return;
          settled = true;
          if (stopTid) { clearTimeout(stopTid); stopTid = null; }
          res(blob);
        };
        rec.onstop = () => finish(chunks.length ? new Blob(chunks, { type: mime }) : null);
        rec.onerror = () => {
          recFailed = true;
          finish(null);
        };
        rec._armStopTimeout = () => {
          if (!stopTid) stopTid = setTimeout(() => finish(chunks.length ? new Blob(chunks, { type: mime }) : null), 5000);
        };
      });
      rec.start(120);

      const frameMs = Math.max(35, Math.round(1000 / budget.fps));
      let aborted = false;
      for (let i = 0; i < totalFrames; i++) {
        if (recFailed || (typeof isCancelled === 'function' && isCancelled())) {
          aborted = true;
          break;
        }
        const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
        synth.renderVideoFrameRgba(plan, i, totalFrames, budget.videoWidth, budget.videoHeight, reusableRgba);
        ctx.putImageData(frameImgData, 0, 0);
        const elapsed = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - t0;
        const waitMs = Math.max(4, Math.round(frameMs - elapsed));
        await new Promise((r) => setTimeout(r, waitMs));
      }

      rec._armStopTimeout();
      if (rec.state !== 'inactive') {
        try { rec.stop(); } catch {}
      }
      const blob = await stopPromise;
      if (aborted || recFailed || !blob || blob.size === 0) {
        return storyboardFallback();
      }
      const videoDataUrl = await new Promise((res, rej) => {
        const rd = new FileReader();
        rd.onload = () => res(String(rd.result || ''));
        rd.onerror = () => rej(new Error('编码视频失败'));
        rd.readAsDataURL(blob);
      });

      return {
        mediaUrl: videoDataUrl,
        posterUrl,
        audioUrl: audioDataUrl,
        storyboard: plan,
        durationSec: plan.durationSec,
        fps: budget.fps,
        width: budget.videoWidth,
        height: budget.videoHeight,
        engine: 'offline-canvas-recorder',
      };
    } catch {
      return storyboardFallback();
    } finally {
      if (stream) {
        try { stream.getTracks().forEach((tr) => tr.stop()); } catch {}
      }
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  async function runCreativeTask({ kind, prompt, student, overrideRouteMode, musicDurationSec, musicBpm, isCancelled }) {
    const ui = getUI();
    const p4 = getPhase4();
    const synth = getSynth();
    if (!p4 || !synth) throw new Error('Phase 4 创作引擎未加载');

    let caps = { totalRamGB: 6, nativeRuntime: false };
    if (window.mmtLocalAI && typeof window.mmtLocalAI.capabilities === 'function') {
      try { caps = { ...caps, ...(await window.mmtLocalAI.capabilities()) }; } catch {}
    }

    const baseCfg = (ui && typeof ui.getConfig === 'function') ? ui.getConfig() : {};
    const prefs = {
      routeMode: overrideRouteMode || baseCfg.routeMode || 'auto',
      lanUrl: baseCfg.lanUrl || '',
    };

    // Draft optional persona comment BEFORE acquiring creative slot on offline edge
    const draft = await optionalPersonaDraft(student, kind, prompt);

    const lanRequestFn = window.mmtAgent && typeof window.mmtAgent.lanCreativeRequest === 'function'
      ? (req) => window.mmtAgent.lanCreativeRequest(req)
      : null;

    const card = await p4.executeCreativeGeneration({
      kind,
      prompt,
      student,
      prefs,
      capabilities: caps,
      localAiBridge: window.mmtLocalAI || null,
      lanRequestFn,
      offlineSynthFn: async (budget) => {
        if (kind === 'image_gen') {
          const art = synth.synthesizeProceduralArtworkRgba(prompt, budget.imageWidth, budget.imageHeight, { studentName: student.name });
          const pngUrl = rgbaToPngDataUrl(art.rgba, art.width, art.height);
          const storedUrl = await persistImageDataUrl(pngUrl);
          return {
            mediaUrl: storedUrl,
            width: art.width,
            height: art.height,
            theme: art.theme,
            studentNote: draft.note,
            engine: 'offline-procedural-art',
          };
        }
        if (kind === 'music_gen') {
          const effectivePrompt = musicBpm ? `${prompt} ${musicBpm}bpm` : prompt;
          const wav = synth.synthesizeMusicWav(effectivePrompt, {
            studentName: student.name,
            durationSec: musicDurationSec || budget.musicDurationSec,
            sampleRate: budget.sampleRate,
            maxDurationSec: budget.musicDurationSec,
          });
          return {
            audioUrl: wav.dataUrl,
            durationSec: wav.durationSec,
            bpm: wav.bpm,
            mood: wav.mood,
            peaks: wav.peaks,
            studentNote: draft.note,
            engine: 'offline-dsp-wav',
          };
        }
        const plan = synth.buildVideoStoryboardPlan(prompt, {
          studentName: student.name,
          durationSec: budget.videoDurationSec,
        });
        const bgm = synth.synthesizeMusicWav(prompt, {
          studentName: student.name,
          durationSec: plan.durationSec,
          sampleRate: Math.min(22050, budget.sampleRate),
          maxDurationSec: plan.durationSec,
        });
        const clip = await recordStoryboardClip({
          plan,
          budget,
          synth,
          audioDataUrl: bgm.dataUrl,
          isCancelled,
        });
        return { ...clip, peaks: bgm.peaks, studentNote: draft.note };
      },
    });

    return card;
  }

  function registerInChatCreativeHandlers() {
    const ui = getUI();
    if (!ui || typeof ui.registerInChatToolHandler !== 'function') return;
    ['image_gen', 'music_gen', 'video_gen'].forEach((kind) => {
      ui.registerInChatToolHandler(kind, async ({ intent, student }) => {
        return runCreativeTask({
          kind,
          prompt: (intent && intent.inputText) || '樱花微风',
          student,
        });
      });
    });
  }

  function openCreativeStudioModal(kind, initialSpec) {
    const ui = getUI();
    const p4 = getPhase4();
    if (!ui || !ui._helpers || !p4) return;
    const stu = ui._helpers.getActiveStudentInfo(initialSpec?.chatState?.id);

    const metaMap = {
      image_gen: { id: 'mmt-imggen-overlay', title: '图片创作工作室 · 端侧 / 局域网协同', placeholder: '例：夕阳海边的咖啡厅露台，樱花飘落，温柔动画电影感' },
      music_gen: { id: 'mmt-musicgen-overlay', title: '音乐生成器 · 端侧合成 / 局域网协同', placeholder: '例：咖啡厅午后 Lo-Fi 钢琴伴奏 86bpm，轻柔雨声氛围' },
      video_gen: { id: 'mmt-videogen-overlay', title: '短视频创作 · 三幕分镜与动态配乐', placeholder: '例：星空下的城市天台回忆，三幕缓推镜头' },
    };
    const m = metaMap[kind] || metaMap.image_gen;
    const ov = ui._helpers.createModal(m.id, m.title);
    const body = ov.querySelector('.mmt-agent-body');
    let lastCard = null;
    let modalClosed = false;
    if (typeof ov._onClose === 'function') {
      ov._onClose(() => { modalClosed = true; });
    }

    body.innerHTML = `
      <div class="mmt-row" style="justify-content:space-between;font-size:12px;">
        <span>当前创作学生：<strong>${escHtml(stu.name)}</strong></span>
        <span id="mmt-p4-slot" class="mmt-route-pill">单槽防 OOM 守护就绪</span>
      </div>
      <div class="mmt-field">
        <label>创作主题 / 画面或音乐描述 Prompt</label>
        <textarea class="mmt-textarea" id="mmt-p4-prompt" style="min-height:74px;" placeholder="${escHtml(m.placeholder)}">${escHtml((initialSpec && initialSpec.initialInput) || '')}</textarea>
      </div>
      <div class="mmt-row">
        <div class="mmt-field" style="flex:1;"><label>执行路径</label>
          <select class="mmt-select" id="mmt-p4-route">
            <option value="">跟随全局设置（局域网优先→端侧回退）</option>
            <option value="local">仅手机离线端侧（先卸载大模型防 OOM）</option>
            <option value="lan">仅局域网桌面算力节点</option>
          </select>
        </div>
        ${kind === 'music_gen' ? `
          <div class="mmt-field" style="width:96px;"><label>时长(s)</label><input type="number" class="mmt-input" id="mmt-p4-dur" min="4" max="20" value="10"></div>
          <div class="mmt-field" style="width:96px;"><label>BPM</label><input type="number" class="mmt-input" id="mmt-p4-bpm" min="60" max="168" placeholder="自动"></div>
        ` : ''}
      </div>
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-p4-run">开始创作</button>
        ${stu.chatId != null ? `<button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-p4-push" style="display:none;">发送作品卡到当前对话</button>` : ''}
      </div>
      <div id="mmt-p4-out"></div>
    `;

    const promptEl = body.querySelector('#mmt-p4-prompt');
    const routeSel = body.querySelector('#mmt-p4-route');
    const slotPill = body.querySelector('#mmt-p4-slot');
    const runBtn = body.querySelector('#mmt-p4-run');
    const pushBtn = body.querySelector('#mmt-p4-push');
    const outEl = body.querySelector('#mmt-p4-out');

    runBtn.onclick = async () => {
      const prompt = promptEl.value.trim() || m.placeholder.replace(/^例：/, '');
      runBtn.disabled = true;
      runBtn.textContent = kind === 'video_gen' ? '分镜渲染与录制中…' : '端侧/局域网生成中…';
      slotPill.textContent = '已启用零 OOM 内存槽位调度';
      try {
        lastCard = await runCreativeTask({
          kind,
          prompt,
          student: stu,
          overrideRouteMode: routeSel.value,
          musicDurationSec: body.querySelector('#mmt-p4-dur')?.value,
          musicBpm: body.querySelector('#mmt-p4-bpm')?.value,
          isCancelled: () => modalClosed,
        });
        if (modalClosed) return;
        slotPill.textContent = lastCard.unloadedLlmBeforeGen
          ? '已完成并自动释放大模型槽位'
          : `路径：${lastCard.routeLabel}`;
        outEl.innerHTML = ui._helpers.renderRichCardHtml(lastCard);
        ui._helpers.bindCardInteractions(outEl, lastCard);
        if (pushBtn) pushBtn.style.display = '';
      } catch (err) {
        if (!modalClosed) {
          outEl.innerHTML = `<div class="mmt-card-inline" style="color:#dc3545;">创作失败：${escHtml((err && err.message) || err)}</div>`;
        }
      } finally {
        if (!modalClosed) {
          runBtn.disabled = false;
          runBtn.textContent = '开始创作';
        }
      }
    };

    if (pushBtn) {
      pushBtn.onclick = () => {
        if (!lastCard || !stu.state) return;
        ui._helpers.saveCardRecord(stu.chatId, lastCard.summary, lastCard);
        stu.state.pushStudent(lastCard.summary, stu.chatId);
        if (typeof window.flushSaveChats === 'function') { try { window.flushSaveChats(true); } catch {} }
        toast('已将创作卡片写入当前学生对话', true);
        if (typeof ov._close === 'function') ov._close();
        else ov.remove();
      };
    }
  }

  function registerAll() {
    const ui = getUI();
    if (!ui || typeof ui.registerToolHandler !== 'function') return;
    registerInChatCreativeHandlers();
    ui.registerToolHandler('image_gen', (spec) => openCreativeStudioModal('image_gen', spec));
    ui.registerToolHandler('music_gen', (spec) => openCreativeStudioModal('music_gen', spec));
    ui.registerToolHandler('video_gen', (spec) => openCreativeStudioModal('video_gen', spec));
    window.mmtPhase4UI = {
      saveCreativeMedia,
      runCreativeTask,
      openCreativeStudioModal,
    };
  }

  registerAll();
})();
