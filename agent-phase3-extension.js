/**
 * MomoTalk Agent Phase 3 UI & Runtime Extension:
 *   - Image Upscale (2x / 4x) & Background Removal (In-Chat + Modal) with Before/After Compare Card
 *   - Interactive Canvas Brush-Mask Object Eraser with Inpainting & Compare Card
 *   - Resumable Instant Media Search (Pause / Resume persisted in localStorage)
 *   - Resumable Video Moment Search + Real Native / Browser Trim Export to System Gallery
 */
(function () {
  'use strict';

  const MEDIA_INDEX_STORAGE_KEY = 'mmt_media_index_v1';
  const VIDEO_CP_STORAGE_KEY = 'mmt_video_index_v1';

  function getUI() { return window.mmtAgentUI || null; }
  function getPhase3() { return window.MmtAgentPhase3 || null; }
  function getMediaIdxLib() { return window.MmtAgentMediaIndex || null; }
  function getPhase2() { return window.MmtAgentPhase2 || null; }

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

  function loadJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJsonStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }

  function extractUrlFromText(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    const m = s.match(/(?:momotalk:\/\/\/?u\/[^\s"'<>]+|\/u\/[^\s"'<>]+|data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s"'<>]+\.(?:png|jpe?g|webp|gif))/i);
    return m ? m[0] : '';
  }

  function findLatestChatImageUrl(stu) {
    const hist = (stu && Array.isArray(stu.history)) ? stu.history : [];
    for (let i = hist.length - 1; i >= 0; i--) {
      const item = hist[i];
      if (!item) continue;
      if (item.rawUrl) return String(item.rawUrl);
      const hit = extractUrlFromText(item.text);
      if (hit) return hit;
    }
    return '';
  }

  function loadImageElement(url) {
    return new Promise((resolve, reject) => {
      if (!url) { reject(new Error('空图片地址')); return; }
      const img = new Image();
      if (!/^data:/i.test(url) && !/^blob:/i.test(url)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片加载失败（可能受跨域或损坏限制）'));
      img.src = url;
    });
  }

  function readImagePixels(img, maxWorkSide) {
    const natW = Math.max(1, img.naturalWidth || img.width || 1);
    const natH = Math.max(1, img.naturalHeight || img.height || 1);
    let w = natW;
    let h = natH;
    const cap = maxWorkSide || 1600;
    if (w > cap || h > cap) {
      const s = cap / Math.max(w, h);
      w = Math.max(1, Math.round(w * s));
      h = Math.max(1, Math.round(h * s));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    canvas.width = 0;
    canvas.height = 0;
    return { rgba: imgData.data, width: w, height: h, naturalWidth: natW, naturalHeight: natH };
  }

  function rgbaToPngDataUrl(rgba, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const clamped = rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba);
    ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
    const url = canvas.toDataURL('image/png');
    canvas.width = 0;
    canvas.height = 0;
    return url;
  }

  async function urlToPngDataUrl(url) {
    const s = String(url || '').trim();
    if (/^data:image\//i.test(s)) return s;
    const img = await loadImageElement(s);
    const px = readImagePixels(img, 2048);
    return rgbaToPngDataUrl(px.rgba, px.width, px.height);
  }

  async function saveImageResultToGallery(urlOrDataUrl, filename) {
    const safeName = String(filename || ('momotalk_' + Date.now() + '.png')).replace(/[\\/:*?"<>|]/g, '_');
    try {
      const dataUrl = await urlToPngDataUrl(urlOrDataUrl);
      if (window.mmtAgent && typeof window.mmtAgent.saveImageToGallery === 'function') {
        const res = await window.mmtAgent.saveImageToGallery({ dataUrl, filename: safeName });
        if (res && res.ok) {
          toast(`已保存至系统相册${res.path ? `：${res.path}` : ''}`, true);
          return res;
        }
        if (res && !res.fallbackDownload) {
          toast(`保存失败：${res.error || '未知原因'}`, false);
          return res;
        }
      }
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast(`已开始下载图片：${safeName}`, true);
      return { ok: true, filename: safeName };
    } catch (err) {
      toast(`导出图片失败：${(err && err.message) || err}`, false);
      return { ok: false, error: (err && err.message) || String(err) };
    }
  }

  async function persistImageForChat(dataUrl) {
    if (window.mmtImages && typeof window.mmtImages.save === 'function') {
      try {
        const saved = await window.mmtImages.save(dataUrl);
        if (saved) return saved;
      } catch {}
    }
    return dataUrl;
  }

  function addProcessedImageToMediaIndex(opts) {
    const lib = getMediaIdxLib();
    if (!lib) return;
    const idx = lib.createMediaIndex(loadJsonStorage(MEDIA_INDEX_STORAGE_KEY, null));
    const color = opts.rgba ? lib.extractColorAndMoodTags(opts.rgba, opts.width, opts.height) : null;
    idx.upsertItem({
      id: opts.url || ('img_' + Date.now()),
      type: 'image',
      name: opts.name || 'edited.png',
      url: opts.url,
      summary: opts.summary || '',
      tags: opts.tags || [],
      colorTags: color ? color.tags : [],
      hueBins: color ? color.hueBins : null,
      updatedAt: Date.now(),
    });
    saveJsonStorage(MEDIA_INDEX_STORAGE_KEY, idx.toJSON());
  }

  async function buildPersonaNote(student, actionSummary, fallbackNote) {
    const ui = getUI();
    const invoke = ui && ui._helpers && ui._helpers.invokeCompletion;
    if (typeof invoke !== 'function') return fallbackNote;
    let tid = null;
    try {
      const timer = new Promise((_, rej) => { tid = setTimeout(() => rej(new Error('timeout')), 7000); });
      const msgs = [
        { role: 'system', content: (student && student.persona) || `你是「${(student && student.name) || '学生'}」，请严格维持你自己的性格与口癖。` },
        { role: 'user', content: `请用 1 句简短中文回应老师：${actionSummary}` },
      ];
      const reply = await Promise.race([
        invoke(msgs, { temperature: 0.7, maxTokens: 120 }),
        timer,
      ]);
      const rawText = (reply && typeof reply === 'object') ? (reply.text || reply.content || '') : reply;
      const clean = String(rawText || '').trim().replace(/\s+/g, ' ');
      return clean ? clean.slice(0, 120) : fallbackNote;
    } catch {
      return fallbackNote;
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function runImageTransformWithCard({ toolId, sourceUrl, student, scale, sharpen, tolerance, featherPx }) {
    const p3 = getPhase3();
    if (!p3) throw new Error('Phase 3 图像引擎未就绪');
    if (!sourceUrl) throw new Error('未找到可用图片，请先上传图片或在对话中发送一张图');

    const img = await loadImageElement(sourceUrl);
    const maxInputSide = toolId === 'image_upscale' ? 1024 : 1600;
    const px = readImagePixels(img, maxInputSide);

    let result;
    let badge;
    let title;
    let summaryPrefix;

    if (toolId === 'image_upscale') {
      const sc = Number(scale) === 4 ? 4 : 2;
      result = p3.upscaleRgbaImage(px.rgba, px.width, px.height, {
        scale: sc,
        sharpen: sharpen === undefined ? 0.35 : Number(sharpen),
        maxSide: 2048,
      });
      badge = `超分辨率 ${result.scaleApplied}x`;
      title = '图像超分辨率对比';
      summaryPrefix = `已为老师完成 ${result.scaleApplied}x 高清超分（${px.width}×${px.height} → ${result.width}×${result.height}）`;
    } else if (toolId === 'bg_remove') {
      result = p3.removeBackgroundRgba(px.rgba, px.width, px.height, {
        tolerance: tolerance === undefined ? 38 : Number(tolerance),
        featherPx: featherPx === undefined ? 2 : Number(featherPx),
      });
      badge = '透明背景抠图';
      title = '背景移除对比';
      summaryPrefix = `已完成主体提取与透明背景抠图（移除 ${result.removedPixels} 个背景像素）`;
    } else {
      throw new Error('不支持的快捷变换类型：' + toolId);
    }

    const afterDataUrl = rgbaToPngDataUrl(result.rgba, result.width, result.height);
    const storedAfterUrl = await persistImageForChat(afterDataUrl);
    const fallbackNote = `「${student.name}」：老师，图片处理好啦，拖动中间滑块就能直接对比前后效果哦~`;
    const studentNote = await buildPersonaNote(student, summaryPrefix, fallbackNote);

    const card = p3.buildCompareCardDescriptor({
      toolId,
      title,
      badge,
      studentName: student.name,
      studentNote,
      beforeUrl: sourceUrl,
      afterUrl: storedAfterUrl,
      beforeDims: { width: px.width, height: px.height },
      afterDims: { width: result.width, height: result.height },
      summary: `${summaryPrefix} — ${studentNote}`,
      meta: { scaleApplied: result.scaleApplied, removedPixels: result.removedPixels },
    });

    addProcessedImageToMediaIndex({
      url: storedAfterUrl,
      name: `${toolId}_${Date.now()}.png`,
      summary: card.summary,
      tags: [toolId === 'image_upscale' ? '超分辨率' : '透明背景', '抠图', student.name],
      rgba: result.rgba,
      width: result.width,
      height: result.height,
    });

    return card;
  }

  // ── 1. Register In-Chat Auto Execution for /upscale & /rembg ──
  function registerInChatHandlers() {
    const ui = getUI();
    if (!ui || typeof ui.registerInChatToolHandler !== 'function') return;

    ui.registerInChatToolHandler('image_upscale', async ({ intent, student }) => {
      const latestUrl = findLatestChatImageUrl(student);
      if (!latestUrl) {
        return {
          id: 'cmp_need_' + Date.now().toString(36),
          toolId: 'image_upscale',
          title: '图像超分辨率',
          studentName: student.name,
          summary: `「${student.name}」：老师，当前对话里还没有看到图片呢。先发一张图片给我，或点输入框左边的 ✦ 工具箱打开超分面板选图吧~`,
        };
      }
      return runImageTransformWithCard({
        toolId: 'image_upscale',
        sourceUrl: latestUrl,
        student,
        scale: (intent && intent.params && intent.params.scale) || 2,
      });
    });

    ui.registerInChatToolHandler('bg_remove', async ({ student }) => {
      const latestUrl = findLatestChatImageUrl(student);
      if (!latestUrl) {
        return {
          id: 'cmp_need_' + Date.now().toString(36),
          toolId: 'bg_remove',
          title: '背景移除',
          studentName: student.name,
          summary: `「${student.name}」：老师，请先发一张需要抠图去背景的图片给我，或者打开 ✦ 工具箱里的「背景移除」选择本地图片哦~`,
        };
      }
      return runImageTransformWithCard({
        toolId: 'bg_remove',
        sourceUrl: latestUrl,
        student,
      });
    });
  }

  function pushCardToStudentChat(stu, card) {
    const ui = getUI();
    if (!ui || !ui._helpers || !stu || !stu.state || !card) return false;
    ui._helpers.saveCardRecord(stu.chatId, card.summary, card);
    stu.state.pushStudent(card.summary, stu.chatId);
    if (typeof window.flushSaveChats === 'function') { try { window.flushSaveChats(true); } catch {} }
    return true;
  }

  // ── 2. Modal: Image Upscale & Background Removal ──
  function openUpscaleOrBgModal(toolId, initialSpec) {
    const ui = getUI();
    if (!ui || !ui._helpers) return;
    const isUpscale = toolId === 'image_upscale';
    const stu = ui._helpers.getActiveStudentInfo(initialSpec?.chatState?.id);
    const ov = ui._helpers.createModal(
      isUpscale ? 'mmt-upscale-overlay' : 'mmt-rembg-overlay',
      isUpscale ? '图像超分辨率 · Lanczos-3 锐化重建' : '背景移除 · 透明底抠图'
    );
    const body = ov.querySelector('.mmt-agent-body');
    let sourceUrl = (initialSpec && initialSpec.imageUrl) || findLatestChatImageUrl(stu) || '';
    let lastCard = null;

    body.innerHTML = `
      <div style="font-size:12px;opacity:.8;">当前协作学生：<strong>${escHtml(stu.name)}</strong>（支持从对话自动带入最近一张图片）</div>
      <div class="mmt-row">
        <label class="mmt-btn mmt-btn-secondary" style="cursor:pointer;">
          选择图片文件 <input type="file" id="mmt-p3-file" accept="image/*" style="display:none;">
        </label>
        <span id="mmt-p3-src-status" style="font-size:12px;opacity:.8;">${sourceUrl ? '已带入当前聊天图片' : '暂未选择图片'}</span>
      </div>
      ${isUpscale ? `
        <div class="mmt-row">
          <div class="mmt-field" style="flex:1;"><label>放大倍率（单边上限 2048px）</label>
            <select class="mmt-select" id="mmt-p3-scale">
              <option value="2">2x 高清超分</option>
              <option value="4">4x 极致放大</option>
            </select>
          </div>
          <div class="mmt-field" style="flex:1;"><label>锐化强度：<span id="mmt-p3-sharp-val">0.35</span></label>
            <input type="range" id="mmt-p3-sharp" min="0" max="0.8" step="0.05" value="0.35">
          </div>
        </div>
      ` : `
        <div class="mmt-row">
          <div class="mmt-field" style="flex:1;"><label>色彩容差：<span id="mmt-p3-tol-val">38</span></label>
            <input type="range" id="mmt-p3-tol" min="10" max="90" step="2" value="38">
          </div>
          <div class="mmt-field" style="flex:1;"><label>边缘羽化(px)：<span id="mmt-p3-fth-val">2</span></label>
            <input type="range" id="mmt-p3-fth" min="0" max="5" step="1" value="2">
          </div>
        </div>
      `}
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-p3-run">${isUpscale ? '开始超分并生成对比卡' : '一键移除背景并生成对比卡'}</button>
        ${stu.chatId != null ? `<button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-p3-push" style="display:none;">发送对比卡到当前对话</button>` : ''}
      </div>
      <div id="mmt-p3-out"></div>
    `;

    const fileInput = body.querySelector('#mmt-p3-file');
    const srcStatus = body.querySelector('#mmt-p3-src-status');
    const runBtn = body.querySelector('#mmt-p3-run');
    const pushBtn = body.querySelector('#mmt-p3-push');
    const outEl = body.querySelector('#mmt-p3-out');

    if (isUpscale) {
      const sInp = body.querySelector('#mmt-p3-sharp');
      const sVal = body.querySelector('#mmt-p3-sharp-val');
      sInp.oninput = () => { sVal.textContent = sInp.value; };
    } else {
      const tInp = body.querySelector('#mmt-p3-tol');
      const tVal = body.querySelector('#mmt-p3-tol-val');
      const fInp = body.querySelector('#mmt-p3-fth');
      const fVal = body.querySelector('#mmt-p3-fth-val');
      tInp.oninput = () => { tVal.textContent = tInp.value; };
      fInp.oninput = () => { fVal.textContent = fInp.value; };
    }

    fileInput.onchange = (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        sourceUrl = String(reader.result || '');
        srcStatus.textContent = `已加载：${f.name}`;
      };
      reader.readAsDataURL(f);
    };

    runBtn.onclick = async () => {
      if (!sourceUrl) { toast('请先选择一张图片或在聊天中发送图片', false); return; }
      runBtn.disabled = true;
      runBtn.textContent = '像素处理中…';
      try {
        lastCard = await runImageTransformWithCard({
          toolId,
          sourceUrl,
          student: stu,
          scale: body.querySelector('#mmt-p3-scale')?.value,
          sharpen: body.querySelector('#mmt-p3-sharp')?.value,
          tolerance: body.querySelector('#mmt-p3-tol')?.value,
          featherPx: body.querySelector('#mmt-p3-fth')?.value,
        });
        outEl.innerHTML = ui._helpers.renderRichCardHtml(lastCard);
        ui._helpers.bindCardInteractions(outEl, lastCard);
        if (pushBtn) pushBtn.style.display = '';
      } catch (err) {
        outEl.innerHTML = `<div class="mmt-card-inline" style="color:#dc3545;">处理失败：${escHtml((err && err.message) || err)}</div>`;
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = isUpscale ? '开始超分并生成对比卡' : '一键移除背景并生成对比卡';
      }
    };

    if (pushBtn) {
      pushBtn.onclick = () => {
        if (!lastCard) return;
        if (pushCardToStudentChat(stu, lastCard)) {
          toast('已将对比卡发送至当前学生对话', true);
          ov.remove();
        }
      };
    }
  }

  // ── 3. Modal: Brush-Mask Object Eraser ──
  function openObjectEraserModal(initialSpec) {
    const ui = getUI();
    const p3 = getPhase3();
    if (!ui || !ui._helpers || !p3) return;
    const stu = ui._helpers.getActiveStudentInfo(initialSpec?.chatState?.id);
    const ov = ui._helpers.createModal('mmt-eraser-overlay', '物体消除 · 画笔涂抹修复');
    const body = ov.querySelector('.mmt-agent-body');

    let sourceUrl = (initialSpec && initialSpec.imageUrl) || findLatestChatImageUrl(stu) || '';
    let srcWidth = 0;
    let srcHeight = 0;
    let srcRgba = null;
    let undoStack = [];
    let lastCard = null;
    let painting = false;
    let lastPt = null;

    body.innerHTML = `
      <div style="font-size:12px;opacity:.8;">直接在下方画面用手指或鼠标涂抹想消除的路人/杂物/水印，然后点击「消除修复」。</div>
      <div class="mmt-row">
        <label class="mmt-btn mmt-btn-secondary" style="cursor:pointer;">
          选择图片 <input type="file" id="mmt-er-file" accept="image/*" style="display:none;">
        </label>
        <div class="mmt-row" style="font-size:12px;">
          <span>画笔粗细 <b id="mmt-er-bval">24</b>px</span>
          <input type="range" id="mmt-er-brush" min="6" max="64" value="24" style="width:110px;">
        </div>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-er-undo">撤销一笔</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-er-clear">清空涂抹</button>
      </div>
      <div class="mmt-brush-wrap" id="mmt-er-stage">
        <div style="position:relative;display:inline-block;">
          <canvas id="mmt-er-bg"></canvas>
          <canvas id="mmt-er-mask" style="position:absolute;inset:0;width:100%;height:100%;"></canvas>
        </div>
      </div>
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-er-run">消除修复并生成对比卡</button>
        ${stu.chatId != null ? `<button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-er-push" style="display:none;">发送对比卡到当前对话</button>` : ''}
      </div>
      <div id="mmt-er-out"></div>
    `;

    const bgCanvas = body.querySelector('#mmt-er-bg');
    const maskCanvas = body.querySelector('#mmt-er-mask');
    const bgCtx = bgCanvas.getContext('2d', { willReadFrequently: true });
    const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
    const brushInput = body.querySelector('#mmt-er-brush');
    const brushLabel = body.querySelector('#mmt-er-bval');
    const runBtn = body.querySelector('#mmt-er-run');
    const pushBtn = body.querySelector('#mmt-er-push');
    const outEl = body.querySelector('#mmt-er-out');

    brushInput.oninput = () => { brushLabel.textContent = brushInput.value; };

    async function loadSource(url) {
      if (!url) return;
      try {
        const img = await loadImageElement(url);
        const px = readImagePixels(img, 1024);
        sourceUrl = url;
        srcWidth = px.width;
        srcHeight = px.height;
        srcRgba = px.rgba;
        bgCanvas.width = srcWidth;
        bgCanvas.height = srcHeight;
        maskCanvas.width = srcWidth;
        maskCanvas.height = srcHeight;
        bgCtx.putImageData(new ImageData(new Uint8ClampedArray(srcRgba), srcWidth, srcHeight), 0, 0);
        maskCtx.clearRect(0, 0, srcWidth, srcHeight);
        undoStack = [];
      } catch (err) {
        toast(`加载图片失败：${(err && err.message) || err}`, false);
      }
    }

    if (sourceUrl) {
      loadSource(sourceUrl);
    }

    body.querySelector('#mmt-er-file').onchange = (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => loadSource(String(r.result || ''));
      r.readAsDataURL(f);
    };

    function canvasCoords(ev) {
      const rect = maskCanvas.getBoundingClientRect();
      const sx = maskCanvas.width / Math.max(1, rect.width);
      const sy = maskCanvas.height / Math.max(1, rect.height);
      return { x: (ev.clientX - rect.left) * sx, y: (ev.clientY - rect.top) * sy };
    }

    function drawStroke(p1, p2) {
      const size = Math.max(4, Number(brushInput.value) || 24);
      maskCtx.save();
      maskCtx.lineCap = 'round';
      maskCtx.lineJoin = 'round';
      maskCtx.strokeStyle = 'rgba(229, 69, 108, 0.72)';
      maskCtx.fillStyle = 'rgba(229, 69, 108, 0.72)';
      maskCtx.lineWidth = size;
      maskCtx.beginPath();
      if (!p1) {
        maskCtx.arc(p2.x, p2.y, size * 0.5, 0, Math.PI * 2);
        maskCtx.fill();
      } else {
        maskCtx.moveTo(p1.x, p1.y);
        maskCtx.lineTo(p2.x, p2.y);
        maskCtx.stroke();
      }
      maskCtx.restore();
    }

    maskCanvas.addEventListener('pointerdown', (ev) => {
      if (!srcRgba) return;
      ev.preventDefault();
      if (maskCanvas.setPointerCapture) { try { maskCanvas.setPointerCapture(ev.pointerId); } catch {} }
      undoStack.push(maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height));
      if (undoStack.length > 12) undoStack.shift();
      painting = true;
      lastPt = canvasCoords(ev);
      drawStroke(null, lastPt);
    });
    maskCanvas.addEventListener('pointermove', (ev) => {
      if (!painting) return;
      ev.preventDefault();
      const pt = canvasCoords(ev);
      drawStroke(lastPt, pt);
      lastPt = pt;
    });
    const endPaint = () => { painting = false; lastPt = null; };
    maskCanvas.addEventListener('pointerup', endPaint);
    maskCanvas.addEventListener('pointercancel', endPaint);

    body.querySelector('#mmt-er-undo').onclick = () => {
      if (undoStack.length === 0) return;
      maskCtx.putImageData(undoStack.pop(), 0, 0);
    };
    body.querySelector('#mmt-er-clear').onclick = () => {
      if (!srcRgba) return;
      undoStack.push(maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height));
      if (undoStack.length > 12) undoStack.shift();
      maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    };

    runBtn.onclick = async () => {
      if (!srcRgba) { toast('请先选择要消除物体的图片', false); return; }
      const maskRgba = maskCtx.getImageData(0, 0, srcWidth, srcHeight).data;
      runBtn.disabled = true;
      runBtn.textContent = '各向异性扩散修复中…';
      try {
        const res = p3.inpaintRgbaWithMask(srcRgba, maskRgba, srcWidth, srcHeight, { iterations: 48, threshold: 24 });
        if (res.inpaintedPixels === 0) {
          toast('请先用画笔涂抹需要消除的区域', false);
          return;
        }
        const afterDataUrl = rgbaToPngDataUrl(res.rgba, res.width, res.height);
        const storedAfterUrl = await persistImageForChat(afterDataUrl);
        const fallbackNote = `「${stu.name}」：老师，涂抹的那块区域已经擦除填补好啦~ 拖动滑块对比看看吧！`;
        const studentNote = await buildPersonaNote(stu, `帮老师消除了图片中 ${res.inpaintedPixels} 个涂抹像素并完成融合修复`, fallbackNote);

        lastCard = p3.buildCompareCardDescriptor({
          toolId: 'object_eraser',
          title: '物体消除修复对比',
          badge: '物体消除 Inpaint',
          studentName: stu.name,
          studentNote,
          beforeUrl: sourceUrl,
          afterUrl: storedAfterUrl,
          beforeDims: { width: srcWidth, height: srcHeight },
          afterDims: { width: res.width, height: res.height },
          summary: `已完成物体消除修复（修复 ${res.inpaintedPixels} 像素，${res.iterationsUsed} 轮平滑） — ${studentNote}`,
          meta: { inpaintedPixels: res.inpaintedPixels },
        });
        outEl.innerHTML = ui._helpers.renderRichCardHtml(lastCard);
        ui._helpers.bindCardInteractions(outEl, lastCard);
        if (pushBtn) pushBtn.style.display = '';
        addProcessedImageToMediaIndex({
          url: storedAfterUrl,
          name: `erased_${Date.now()}.png`,
          summary: lastCard.summary,
          tags: ['物体消除', '修复', stu.name],
          rgba: res.rgba,
          width: res.width,
          height: res.height,
        });
      } catch (err) {
        outEl.innerHTML = `<div class="mmt-card-inline" style="color:#dc3545;">修复失败：${escHtml((err && err.message) || err)}</div>`;
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = '消除修复并生成对比卡';
      }
    };

    if (pushBtn) {
      pushBtn.onclick = () => {
        if (lastCard && pushCardToStudentChat(stu, lastCard)) {
          toast('已发送对比卡到当前学生聊天', true);
          if (typeof ov._close === 'function') ov._close();
          else ov.remove();
        }
      };
    }
    if (typeof ov._onClose === 'function') {
      ov._onClose(() => {
        undoStack.length = 0;
        srcRgba = null;
        maskCanvas.width = 0;
        maskCanvas.height = 0;
        bgCanvas.width = 0;
        bgCanvas.height = 0;
      });
    }
  }

  // ── 4. Modal: Resumable Instant Media Search ──
  function openMediaSearchModal(initialSpec) {
    const ui = getUI();
    const lib = getMediaIdxLib();
    if (!ui || !ui._helpers || !lib) return;
    const stu = ui._helpers.getActiveStudentInfo(initialSpec?.chatState?.id);
    const ov = ui._helpers.createModal('mmt-mediasearch-overlay', '即时媒体搜索 · 中途暂停与断点续索');
    const body = ov.querySelector('.mmt-agent-body');

    let mediaIdx = lib.createMediaIndex(loadJsonStorage(MEDIA_INDEX_STORAGE_KEY, null));
    let pendingQueue = [];
    let scanPaused = Boolean(mediaIdx.isPaused());
    let scanRunning = false;

    body.innerHTML = `
      <div class="mmt-row">
        <input type="search" class="mmt-input" id="mmt-ms-q" style="flex:1;" placeholder="按颜色/光线/文件名搜索（如：蓝色、夜景、星野、暖色调）" value="${escHtml(initialSpec?.initialInput || '')}">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-ms-search">搜索</button>
      </div>
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-ms-scan-chat">扫描内置与当前对话图片</button>
        <label class="mmt-btn mmt-btn-secondary" style="cursor:pointer;">
          导入多张图片建索引 <input type="file" id="mmt-ms-files" accept="image/*" multiple style="display:none;">
        </label>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-ms-pause" style="display:none;">暂停扫描</button>
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-ms-resume" style="display:none;">继续扫描</button>
      </div>
      <div id="mmt-ms-status" style="font-size:12px;opacity:.85;">已索引 ${mediaIdx.size()} 项媒体</div>
      <div class="mmt-prog-track"><div class="mmt-prog-fill" id="mmt-ms-bar"></div></div>
      <div class="mmt-media-grid" id="mmt-ms-results"></div>
    `;

    const qInput = body.querySelector('#mmt-ms-q');
    const statusEl = body.querySelector('#mmt-ms-status');
    const barEl = body.querySelector('#mmt-ms-bar');
    const gridEl = body.querySelector('#mmt-ms-results');
    const pauseBtn = body.querySelector('#mmt-ms-pause');
    const resumeBtn = body.querySelector('#mmt-ms-resume');

    function persistIndex() {
      saveJsonStorage(MEDIA_INDEX_STORAGE_KEY, mediaIdx.toJSON());
    }

    function renderResults() {
      const list = mediaIdx.search(qInput.value, { limit: 30 });
      if (list.length === 0) {
        gridEl.innerHTML = '<div style="grid-column:1/-1;font-size:12px;opacity:.7;padding:12px 0;">未找到匹配媒体，点击「扫描内置与当前对话图片」或导入图片。</div>';
        return;
      }
      const safeUrl = (u) => {
        if (ui && ui._helpers && typeof ui._helpers.safeMediaUrl === 'function') return ui._helpers.safeMediaUrl(u);
        const s = String(u || '').trim();
        return /^(https?:\/\/|momotalk:\/\/|\/u\/|\/agent-media\/|data:image\/(?:png|jpeg|jpg|webp|gif);base64,|blob:)/i.test(s) ? s : '';
      };
      gridEl.innerHTML = list.map((it) => {
        const uSafe = safeUrl(it.url);
        return `
        <div class="mmt-media-tile">
          <img src="${escHtml(uSafe)}" alt="${escHtml(it.name)}">
          <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(it.name || it.id)}</div>
          <div style="font-size:10.5px;opacity:.75;">${escHtml((it.colorTags || []).concat(it.tags || []).slice(0, 4).join(' · '))}</div>
          <div class="mmt-row" style="gap:4px;">
            <button type="button" class="mmt-btn mmt-btn-secondary mmt-ms-up" data-url="${escHtml(uSafe)}" style="padding:3px 7px;font-size:10.5px;">2x超分</button>
            <button type="button" class="mmt-btn mmt-btn-secondary mmt-ms-bg" data-url="${escHtml(uSafe)}" style="padding:3px 7px;font-size:10.5px;">去背景</button>
          </div>
        </div>
      `;
      }).join('');

      gridEl.querySelectorAll('.mmt-ms-up').forEach((b) => {
        b.onclick = () => { if (typeof ov._close === 'function') ov._close(); else ov.remove(); ui.openToolModal('image_upscale', { imageUrl: b.dataset.url }); };
      });
      gridEl.querySelectorAll('.mmt-ms-bg').forEach((b) => {
        b.onclick = () => { if (typeof ov._close === 'function') ov._close(); else ov.remove(); ui.openToolModal('bg_remove', { imageUrl: b.dataset.url }); };
      });
    }

    async function runPendingQueue() {
      if (scanRunning) return;
      scanRunning = true;
      scanPaused = false;
      mediaIdx.resume();
      pauseBtn.style.display = '';
      resumeBtn.style.display = 'none';

      while (mediaIdx.getCursorIndex() < pendingQueue.length) {
        if (scanPaused) break;
        const pos = mediaIdx.getCursorIndex();
        const entry = pendingQueue[pos];
        try {
          const img = await loadImageElement(entry.url);
          const px = readImagePixels(img, 128);
          const cInfo = lib.extractColorAndMoodTags(px.rgba, px.width, px.height);
          mediaIdx.upsertItem({
            id: entry.id || entry.url,
            type: 'image',
            name: entry.name || 'image.png',
            url: entry.url,
            tags: entry.tags || [stu.name],
            colorTags: cInfo.tags,
            hueBins: cInfo.hueBins,
            summary: entry.summary || `${entry.name || ''} ${(cInfo.tags || []).slice(0, 4).join(' ')}`,
          });
        } catch {
          mediaIdx.upsertItem({
            id: entry.id || entry.url,
            type: 'image',
            name: entry.name || 'image.png',
            url: entry.url,
            tags: entry.tags || [stu.name],
          });
        }
        mediaIdx.setCursorIndex(pos + 1);
        const pct = Math.round(((pos + 1) / pendingQueue.length) * 100);
        barEl.style.width = `${pct}%`;
        statusEl.textContent = `扫描进度：${pos + 1} / ${pendingQueue.length}（已索引 ${mediaIdx.size()} 项）`;
        if (((pos + 1) % 5 === 0) || (pos + 1) === pendingQueue.length) {
          persistIndex();
          renderResults();
        }
        await new Promise((r) => setTimeout(r, 15));
      }

      scanRunning = false;
      pauseBtn.style.display = 'none';
      if (scanPaused && mediaIdx.getCursorIndex() < pendingQueue.length) {
        resumeBtn.style.display = '';
        persistIndex();
        renderResults();
        statusEl.textContent = `已暂停于第 ${mediaIdx.getCursorIndex()} / ${pendingQueue.length} 项，断点已保存`;
      } else {
        mediaIdx.setCursorIndex(0);
        pendingQueue = [];
        persistIndex();
        renderResults();
        statusEl.textContent = `扫描完成！共索引 ${mediaIdx.size()} 项媒体`;
      }
    }

    pauseBtn.onclick = () => {
      scanPaused = true;
      mediaIdx.pause();
      persistIndex();
    };
    resumeBtn.onclick = () => runPendingQueue();

    body.querySelector('#mmt-ms-scan-chat').onclick = async () => {
      const items = [];
      const seen = new Set();
      (stu.history || []).forEach((h, i) => {
        const u = (h && h.rawUrl) || extractUrlFromText(h && h.text);
        if (u && !seen.has(u)) {
          seen.add(u);
          items.push({ id: u, name: `chat_${i + 1}.png`, url: u, tags: ['聊天图片', stu.name] });
        }
      });
      if (window.mmtImages && typeof window.mmtImages.list === 'function') {
        try {
          const list = await window.mmtImages.list();
          (list || []).forEach((it) => {
            if (it && it.url && !seen.has(it.url)) {
              seen.add(it.url);
              items.push({ id: it.url, name: it.name || 'saved.png', url: it.url, tags: ['图库'] });
            }
          });
        } catch {}
      }
      if (items.length === 0) { toast('未发现可扫描图片，请先导入文件', false); return; }
      pendingQueue = items;
      mediaIdx.setCursorIndex(0);
      runPendingQueue();
    };

    body.querySelector('#mmt-ms-files').onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      const items = [];
      for (const f of files) {
        const dataUrl = await new Promise((res) => {
          const rd = new FileReader();
          rd.onload = () => res(String(rd.result || ''));
          rd.readAsDataURL(f);
        });
        const storedUrl = await persistImageForChat(dataUrl);
        items.push({ id: storedUrl, name: f.name, url: storedUrl, tags: ['本地导入', stu.name] });
      }
      pendingQueue = items;
      mediaIdx.setCursorIndex(0);
      runPendingQueue();
    };

    body.querySelector('#mmt-ms-search').onclick = renderResults;
    qInput.oninput = renderResults;
    if (typeof ov._onClose === 'function') {
      ov._onClose(() => {
        if (scanRunning) {
          scanPaused = true;
          mediaIdx.pause();
          persistIndex();
        }
      });
    }
    renderResults();
  }

  // ── 5. Modal: Video Moment Search + Pause/Resume + Real Trim Export ──
  function openVideoMomentModal(initialSpec) {
    const ui = getUI();
    const lib = getMediaIdxLib();
    const p2 = getPhase2();
    if (!ui || !ui._helpers || !lib) return;
    const stu = ui._helpers.getActiveStudentInfo(initialSpec?.chatState?.id);
    const ov = ui._helpers.createModal('mmt-videomoment-overlay', '视频瞬间查找 · 断点续索与裁剪导出');
    const body = ov.querySelector('.mmt-agent-body');

    let savedCp = loadJsonStorage(VIDEO_CP_STORAGE_KEY, null);
    let session = savedCp ? lib.createVideoIndexSession(null, savedCp) : null;
    let currentVideoUrl = (savedCp && savedCp.url) || '';
    let currentNativeRef = (savedCp && savedCp.nativeRef) || '';
    let currentName = (savedCp && savedCp.name) || 'clip.mp4';
    let currentDuration = (savedCp && savedCp.durationSec) || 0;
    let trimAborter = false;
    let activeObjectUrl = '';
    let captureCanvas = null;
    let captureCtx = null;

    const revokeActiveObjectUrl = () => {
      if (activeObjectUrl) {
        try { URL.revokeObjectURL(activeObjectUrl); } catch {}
        activeObjectUrl = '';
      }
    };
    if (typeof ov._onClose === 'function') {
      ov._onClose(() => {
        trimAborter = true;
        if (session && session.getStatus() === 'running') {
          session.pause();
          saveCp();
        }
        try { videoEl.pause(); videoEl.removeAttribute('src'); videoEl.load(); } catch {}
        if (captureCanvas) { captureCanvas.width = 0; captureCanvas.height = 0; captureCanvas = null; captureCtx = null; }
        revokeActiveObjectUrl();
      });
    }

    body.innerHTML = `
      <div class="mmt-row">
        <label class="mmt-btn mmt-btn-secondary" style="cursor:pointer;">
          选择视频文件 <input type="file" id="mmt-vm-file" accept="video/*" style="display:none;">
        </label>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-vm-native-pick" style="display:none;">从系统相册选取视频</button>
        <span id="mmt-vm-vname" style="font-size:12px;opacity:.8;">${savedCp ? `已恢复上次断点：${escHtml(savedCp.name)}` : '请先载入 MP4/WebM/MOV 视频'}</span>
      </div>
      <video id="mmt-vm-video" controls playsinline style="width:100%;max-height:210px;background:#0f0e14;border-radius:10px;"></video>
      <div class="mmt-row">
        <div class="mmt-field" style="width:110px;"><label>抽帧步长(s)</label>
          <input type="number" class="mmt-input" id="mmt-vm-step" min="0.5" max="10" step="0.5" value="1.5">
        </div>
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-vm-start">开始 / 续索索引</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-vm-pause" disabled>暂停索引</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-vm-reset">清除断点</button>
      </div>
      <div id="mmt-vm-status" style="font-size:12px;opacity:.85;">${savedCp ? `断点位置：${savedCp.nextTimestampSec}s / ${savedCp.durationSec}s · 已收录 ${savedCp.frames?.length || 0} 帧` : '准备就绪'}</div>
      <div class="mmt-prog-track"><div class="mmt-prog-fill" id="mmt-vm-bar"></div></div>
      <div class="mmt-row">
        <input type="search" class="mmt-input" id="mmt-vm-q" style="flex:1;" placeholder="搜时间点或画面特征（如：00:12、暖色调、夜景、明亮）" value="${escHtml(initialSpec?.initialInput || '')}">
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-vm-find">定位瞬间</button>
      </div>
      <div id="mmt-vm-moments" class="mmt-media-grid"></div>
      <div class="mmt-card-inline">
        <div class="ci-head"><span class="ci-tag">真实片段裁剪导出至系统相册</span></div>
        <div class="mmt-row">
          <div class="mmt-field" style="width:110px;"><label>起点(s)</label><input type="number" class="mmt-input" id="mmt-vm-t0" min="0" step="0.1" value="0"></div>
          <div class="mmt-field" style="width:110px;"><label>终点(s)</label><input type="number" class="mmt-input" id="mmt-vm-t1" min="0.5" step="0.1" value="5"></div>
          <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-vm-export">裁剪并导出至系统相册</button>
        </div>
        <div id="mmt-vm-export-msg" style="font-size:11.5px;margin-top:6px;opacity:.8;"></div>
      </div>
    `;

    const videoEl = body.querySelector('#mmt-vm-video');
    const vNameEl = body.querySelector('#mmt-vm-vname');
    const statusEl = body.querySelector('#mmt-vm-status');
    const barEl = body.querySelector('#mmt-vm-bar');
    const momentsEl = body.querySelector('#mmt-vm-moments');
    const startBtn = body.querySelector('#mmt-vm-start');
    const pauseBtn = body.querySelector('#mmt-vm-pause');
    const t0Input = body.querySelector('#mmt-vm-t0');
    const t1Input = body.querySelector('#mmt-vm-t1');
    const exportBtn = body.querySelector('#mmt-vm-export');
    const exportMsgEl = body.querySelector('#mmt-vm-export-msg');

    if (window.mmtAgent && typeof window.mmtAgent.pickVideoFile === 'function') {
      const nativePickBtn = body.querySelector('#mmt-vm-native-pick');
      nativePickBtn.style.display = '';
      nativePickBtn.onclick = async () => {
        try {
          const picked = await window.mmtAgent.pickVideoFile();
          if (!picked || !picked.ok) return;
          attachVideoSource(picked.url || '', picked.name || 'selected.mp4', picked.path || picked.uri || '');
        } catch (err) {
          toast(`选取视频失败：${(err && err.message) || err}`, false);
        }
      };
    }

    function saveCp() {
      if (!session) return;
      const cp = session.getCheckpoint();
      if (currentNativeRef) cp.nativeRef = currentNativeRef;
      saveJsonStorage(VIDEO_CP_STORAGE_KEY, cp);
    }

    function renderMoments() {
      if (!session) {
        momentsEl.innerHTML = '<div style="grid-column:1/-1;font-size:12px;opacity:.7;">暂无已索引视频帧，载入视频后点击「开始 / 续索索引」。</div>';
        return;
      }
      const list = session.searchMoments(body.querySelector('#mmt-vm-q').value, 18);
      if (list.length === 0) {
        momentsEl.innerHTML = '<div style="grid-column:1/-1;font-size:12px;opacity:.7;">没有匹配该关键词的视频瞬间。</div>';
        return;
      }
      momentsEl.innerHTML = list.map((f) => `
        <div class="mmt-media-tile mmt-vm-jump" data-t="${f.timestampSec}" data-s0="${f.suggestedStartSec ?? f.timestampSec}" data-s1="${f.suggestedEndSec ?? (f.timestampSec + 3)}" style="cursor:pointer;">
          ${f.thumbnailDataUrl ? `<img src="${escHtml(f.thumbnailDataUrl)}" alt="${escHtml(f.timecode)}">` : ''}
          <div style="font-weight:700;color:#c94f66;">⏱ ${escHtml(f.timecode)} (${f.timestampSec}s)</div>
          <div style="font-size:10.5px;opacity:.8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(f.summary || (f.tags || []).slice(0, 3).join(' · '))}</div>
        </div>
      `).join('');
      momentsEl.querySelectorAll('.mmt-vm-jump').forEach((tile) => {
        tile.onclick = () => {
          const t = Number(tile.dataset.t) || 0;
          if (videoEl.readyState >= 1) videoEl.currentTime = t;
          t0Input.value = Number(tile.dataset.s0 || Math.max(0, t - 2)).toFixed(1);
          t1Input.value = Number(tile.dataset.s1 || (t + 3)).toFixed(1);
          toast(`已定位至 ${t}s，裁剪范围已设为 ${t0Input.value}s ~ ${t1Input.value}s`, true);
        };
      });
    }

    function attachVideoSource(url, name, nativeRef) {
      currentVideoUrl = url;
      currentName = name || 'video.mp4';
      if (nativeRef) currentNativeRef = nativeRef;
      videoEl.src = url;
      videoEl.onloadedmetadata = () => {
        currentDuration = Number(videoEl.duration || 0);
        vNameEl.textContent = `${currentName} (${currentDuration.toFixed(1)}s)`;
        t0Input.value = '0';
        t1Input.value = Math.min(currentDuration || 5, 5).toFixed(1);
        const step = Number(body.querySelector('#mmt-vm-step').value) || 1.5;
        if (!session || session.getCheckpoint().name !== currentName || Math.abs(session.getCheckpoint().durationSec - currentDuration) > 0.5) {
          session = lib.createVideoIndexSession({
            videoId: `${currentName}_${currentDuration.toFixed(1)}`,
            name: currentName,
            url: currentVideoUrl,
            durationSec: currentDuration,
            stepSec: step,
          });
          saveCp();
        }
        renderMoments();
      };
    }

    body.querySelector('#mmt-vm-file').onchange = (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      revokeActiveObjectUrl();
      const objUrl = URL.createObjectURL(f);
      activeObjectUrl = objUrl;
      currentNativeRef = (window.mmtAgent && typeof window.mmtAgent.resolveFilePath === 'function' && window.mmtAgent.resolveFilePath(f)) || f.path || '';
      attachVideoSource(objUrl, f.name, currentNativeRef);
    };

    function seekVideoTo(targetSec) {
      const clamped = Math.min(currentDuration || targetSec, Math.max(0, targetSec));
      if (Math.abs((videoEl.currentTime || 0) - clamped) < 0.01) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(tid);
          videoEl.removeEventListener('seeked', finish);
          videoEl.removeEventListener('error', finish);
          resolve();
        };
        const tid = setTimeout(finish, 5000);
        videoEl.addEventListener('seeked', finish, { once: true });
        videoEl.addEventListener('error', finish, { once: true });
        try {
          videoEl.currentTime = clamped;
        } catch {
          finish();
        }
      });
    }

    async function seekAndCapture(t) {
      if (!videoEl.src || videoEl.readyState < 1) return null;
      await seekVideoTo(t);
      const vw = videoEl.videoWidth || 320;
      const vh = videoEl.videoHeight || 180;
      const sw = Math.min(192, vw);
      const sh = Math.max(1, Math.round((vh / Math.max(1, vw)) * sw));
      if (!captureCanvas) {
        captureCanvas = document.createElement('canvas');
      }
      if (captureCanvas.width !== sw || captureCanvas.height !== sh) {
        captureCanvas.width = sw;
        captureCanvas.height = sh;
        captureCtx = captureCanvas.getContext('2d', { willReadFrequently: true });
      }
      captureCtx.drawImage(videoEl, 0, 0, sw, sh);
      const rgba = captureCtx.getImageData(0, 0, sw, sh).data;
      const lumaGrid = p2 && typeof p2.computeLumaGrid === 'function' ? p2.computeLumaGrid(rgba, sw, sh, 4, 4) : null;
      const thumbUrl = captureCanvas.toDataURL('image/jpeg', 0.68);
      return {
        rgba,
        width: sw,
        height: sh,
        lumaGrid,
        thumbnailDataUrl: thumbUrl,
        summary: `${currentName} @ ${lib.formatTimecode(t)}`,
        tags: ['视频瞬间', currentName],
      };
    }

    startBtn.onclick = async () => {
      if (!videoEl.src) { toast('当前浏览器页请重新选入视频文件（或原生选取）后继续', false); return; }
      if (!session && currentDuration > 0) {
        session = lib.createVideoIndexSession({
          videoId: `${currentName}_${currentDuration.toFixed(1)}`,
          name: currentName,
          url: currentVideoUrl,
          durationSec: currentDuration,
          stepSec: Number(body.querySelector('#mmt-vm-step').value) || 1.5,
        });
      }
      if (!session) return;
      session.resume();
      startBtn.disabled = true;
      pauseBtn.disabled = false;
      let progTicks = 0;

      const cp = await session.run(
        async (t) => {
          if (session.getStatus() === 'paused') return null;
          return seekAndCapture(t);
        },
        (prog) => {
          progTicks += 1;
          barEl.style.width = `${Math.round(prog.progress * 100)}%`;
          statusEl.textContent = `索引中：${prog.timestampSec.toFixed(1)}s / ${prog.durationSec.toFixed(1)}s · 已收帧 ${prog.frameCount}${prog.skippedStatic ? '（跳过静止帧）' : ''}`;
          if (progTicks % 4 === 0 || prog.progress >= 1) {
            saveCp();
            renderMoments();
          }
        }
      );

      saveCp();
      renderMoments();
      startBtn.disabled = false;
      pauseBtn.disabled = true;
      if (cp.status === 'paused') {
        statusEl.textContent = `已暂停于 ${cp.nextTimestampSec}s / ${cp.durationSec}s，已保存 ${cp.frames.length} 帧，随时点「开始 / 续索索引」继续`;
      } else if (cp.status === 'completed') {
        barEl.style.width = '100%';
        statusEl.textContent = `视频索引完成！共收录 ${cp.frames.length} 个关键瞬间`;
      }
    };

    pauseBtn.onclick = () => {
      if (!session) return;
      session.pause();
      saveCp();
      toast('已暂停索引并保存断点进度', true);
    };

    body.querySelector('#mmt-vm-reset').onclick = () => {
      if (session) session.cancel();
      session = null;
      localStorage.removeItem(VIDEO_CP_STORAGE_KEY);
      barEl.style.width = '0%';
      statusEl.textContent = '已清除视频断点';
      renderMoments();
    };

    body.querySelector('#mmt-vm-find').onclick = renderMoments;
    body.querySelector('#mmt-vm-q').oninput = renderMoments;

    // Real Browser MediaRecorder fallback trimmer when Electron has no ffmpeg or running in plain browser
    async function browserTrimAndDownload(startSec, endSec) {
      if (!videoEl.src) throw new Error('请先选择视频文件');
      const mime = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
      if (!mime) throw new Error('当前环境既无原生裁剪器也不支持 MediaRecorder');

      const canvas = document.createElement('canvas');
      canvas.width = Math.min(1280, videoEl.videoWidth || 640);
      canvas.height = Math.max(1, Math.round((videoEl.videoHeight || 360) * (canvas.width / Math.max(1, videoEl.videoWidth || 640))));
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(30);
      const prevMuted = videoEl.muted;
      try {
        if (typeof videoEl.captureStream === 'function') {
          try {
            videoEl.captureStream().getAudioTracks().forEach((tr) => stream.addTrack(tr));
          } catch {}
        }
        const chunks = [];
        const rec = new MediaRecorder(stream, { mimeType: mime });
        rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };

        const doneP = new Promise((resolve, reject) => {
          let settled = false;
          let stopTid = null;
          const finOk = () => {
            if (settled) return;
            settled = true;
            if (stopTid) { clearTimeout(stopTid); stopTid = null; }
            resolve(new Blob(chunks, { type: mime }));
          };
          const finErr = (err) => {
            if (settled) return;
            settled = true;
            if (stopTid) { clearTimeout(stopTid); stopTid = null; }
            reject(err);
          };
          rec.onstop = finOk;
          rec.onerror = (ev) => finErr(ev?.error || new Error('MediaRecorder 录制失败'));
          rec._armStopTimeout = () => { stopTid = setTimeout(finOk, 5000); };
        });

        await seekVideoTo(startSec);
        trimAborter = false;
        rec.start(150);
        videoEl.muted = true;
        await videoEl.play();

        await new Promise((resolve) => {
          function tick() {
            if (trimAborter || !document.body.contains(ov) || videoEl.ended || videoEl.currentTime >= endSec) {
              videoEl.pause();
              resolve();
              return;
            }
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
            requestAnimationFrame(tick);
          }
          tick();
        });

        rec._armStopTimeout();
        if (rec.state !== 'inactive') {
          try { rec.stop(); } catch {}
        }
        const blob = await doneP;
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const outName = `${currentName.replace(/\.[^.]+$/, '')}_${startSec.toFixed(1)}-${endSec.toFixed(1)}.${ext}`;
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = outName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(dlUrl); } catch {} }, 2000);
        return { ok: true, filename: outName };
      } finally {
        try { videoEl.pause(); videoEl.muted = prevMuted; } catch {}
        try { stream.getTracks().forEach((tr) => tr.stop()); } catch {}
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    exportBtn.onclick = async () => {
      const dur = currentDuration || (session && session.getCheckpoint().durationSec) || 0;
      if (dur <= 0) { toast('请先加载有效视频文件以获取时长', false); return; }
      const win = lib.clampTrimRange(Number(t0Input.value), Number(t1Input.value), dur);
      t0Input.value = win.startSec;
      t1Input.value = win.endSec;

      exportBtn.disabled = true;
      exportBtn.textContent = '裁剪导出中…';
      exportMsgEl.textContent = `正在裁剪 ${win.startSec}s ~ ${win.endSec}s…`;
      try {
        let handled = false;
        if (window.mmtAgent && typeof window.mmtAgent.trimAndExportVideo === 'function') {
          const res = await window.mmtAgent.trimAndExportVideo({
            path: currentNativeRef,
            uri: currentNativeRef,
            url: currentVideoUrl,
            startSec: win.startSec,
            endSec: win.endSec,
            outputName: `${currentName.replace(/\.[^.]+$/, '')}_clip.mp4`,
          });
          if (res && res.ok) {
            exportMsgEl.textContent = `导出成功！已存入系统相册 / 目标路径：${res.path || res.uri || '相册'}`;
            toast('视频片段已裁剪并保存至系统相册', true);
            handled = true;
          } else if (res && !res.fallbackBrowserRecorder) {
            throw new Error(res.error || '原生裁剪导出失败');
          }
        }
        if (!handled) {
          const bRes = await browserTrimAndDownload(win.startSec, win.endSec);
          exportMsgEl.textContent = `已实时录制裁剪并下载：${bRes.filename}`;
          toast(`已导出裁剪片段：${bRes.filename}`, true);
        }
      } catch (err) {
        exportMsgEl.textContent = `导出失败：${(err && err.message) || err}`;
        toast(`裁剪失败：${(err && err.message) || err}`, false);
      } finally {
        exportBtn.disabled = false;
        exportBtn.textContent = '裁剪并导出至系统相册';
      }
    };

    if (savedCp && savedCp.url && /^(?:https?:\/\/|momotalk:\/\/)/i.test(savedCp.url)) {
      videoEl.src = savedCp.url;
    }
    if (savedCp && savedCp.frames && savedCp.frames.length) {
      barEl.style.width = savedCp.durationSec ? `${Math.round((savedCp.nextTimestampSec / savedCp.durationSec) * 100)}%` : '0%';
      renderMoments();
    }
  }

  function registerAll() {
    const ui = getUI();
    if (!ui || typeof ui.registerToolHandler !== 'function') return;
    registerInChatHandlers();
    ui.registerToolHandler('image_upscale', (spec) => openUpscaleOrBgModal('image_upscale', spec));
    ui.registerToolHandler('bg_remove', (spec) => openUpscaleOrBgModal('bg_remove', spec));
    ui.registerToolHandler('object_eraser', openObjectEraserModal);
    ui.registerToolHandler('media_search', openMediaSearchModal);
    ui.registerToolHandler('video_moment', openVideoMomentModal);
    window.mmtPhase3UI = {
      saveImageResultToGallery,
      runImageTransformWithCard,
      openUpscaleOrBgModal,
      openObjectEraserModal,
      openMediaSearchModal,
      openVideoMomentModal,
    };
  }

  registerAll();
})();
