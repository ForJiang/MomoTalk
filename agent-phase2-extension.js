/*!
 * ForJiang · MomoTalk Agent Phase 2 Frontend Extension
 * Capabilities:
 *   - dictation (语音听写 + 人设整理)
 *   - voice_chat (全双工实时语音通话 + 自适应 VAD + 插话打断 Barge-In)
 *   - live_camera (实时相机识图问答 + 视觉差分/文本语义双重防复读)
 *   - tts_read (离线/系统分句朗读 + WAV 导出)
 *   - smart_agent (智能代理 + 原生设备工具 + MCP 客户端 + 强制审批卡片)
 *
 * Author: ForJiang <https://forjiang.github.io>
 * Copyright (c) 2026 ForJiang. Released under the GPL-3.0-or-later License.
 */
(() => {
  if (typeof window === 'undefined' || window.__mmtAgentPhase2Loaded) return;
  window.__mmtAgentPhase2Loaded = true;

  const MCP_SERVERS_KEY = 'mmt_agent_mcp_servers_v1';
  const P2_PREFS_KEY = 'mmt_agent_p2_prefs_v1';

  function getP2() { return window.MmtAgentPhase2 || (typeof MmtAgentPhase2 !== 'undefined' ? MmtAgentPhase2 : null); }
  function getMcp() { return window.MmtAgentMcp || (typeof MmtAgentMcp !== 'undefined' ? MmtAgentMcp : null); }
  function getUI() { return window.mmtAgentUI || null; }

  function loadSessionPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(P2_PREFS_KEY) || '{}');
      return {
        trustLowRiskReadOnlyInSession: false, // always default OFF
        termuxEnabled: Boolean(raw.termuxEnabled), // default OFF unless explicit opt-in
      };
    } catch {
      return { trustLowRiskReadOnlyInSession: false, termuxEnabled: false };
    }
  }
  const sessionPrefs = { ...loadSessionPrefs(), trustLowRiskReadOnlyInSession: false };

  function saveP2Prefs() {
    try {
      localStorage.setItem(P2_PREFS_KEY, JSON.stringify({ termuxEnabled: Boolean(sessionPrefs.termuxEnabled) }));
    } catch {}
  }

  function loadMcpServers() {
    try {
      const list = JSON.parse(localStorage.getItem(MCP_SERVERS_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  function saveMcpServers(list) {
    try {
      const sanitized = (Array.isArray(list) ? list : []).map((s) => ({
        id: String(s.id || ''),
        name: String(s.name || ''),
        url: String(s.url || ''),
        enabled: Boolean(s.enabled),
        tokenEnc: String(s.tokenEnc || ''),
        tools: Array.isArray(s.tools) ? s.tools : [],
      }));
      localStorage.setItem(MCP_SERVERS_KEY, JSON.stringify(sanitized));
    } catch {}
  }

  // Helper: speak a single sentence with Promise completion & cancellation handle
  function speakSentenceP2(sentence, stuName, opts = {}) {
    return new Promise((resolve) => {
      let settled = false;
      let tid = null;
      const done = () => {
        if (settled) return;
        settled = true;
        if (tid) { clearTimeout(tid); tid = null; }
        resolve();
      };
      const clean = String(sentence || '').trim();
      if (!clean) { done(); return; }

      const voice = window.mmtVoice;
      const synth = window.speechSynthesis;
      if (voice && typeof voice.speak === 'function' && opts.useMmtVoice) {
        try {
          Promise.resolve(voice.speak(clean, stuName || '')).then(done, done);
          tid = setTimeout(done, Math.min(22000, Math.max(2500, clean.length * 420)));
          return;
        } catch {}
      }
      if (synth && typeof synth.speak === 'function' && typeof window.SpeechSynthesisUtterance === 'function') {
        try {
          const u = new window.SpeechSynthesisUtterance(clean);
          u.lang = /[\u3040-\u30ff]/.test(clean) ? 'ja-JP' : (/[\u4e00-\u9fa5]/.test(clean) ? 'zh-CN' : 'en-US');
          u.rate = Number(opts.rate) || 1.0;
          u.pitch = Number(opts.pitch) || 1.0;
          if (voice && typeof voice.resolveVoice === 'function') {
            try {
              const r = voice.resolveVoice(stuName || '');
              if (r && r.voice) u.voice = r.voice;
              if (r && Number.isFinite(r.pitch) && !opts.pitch) u.pitch = r.pitch;
            } catch {}
          }
          u.onend = done;
          u.onerror = done;
          synth.speak(u);
          tid = setTimeout(done, Math.min(25000, Math.max(2200, clean.length * 380)));
          return;
        } catch {}
      }
      tid = setTimeout(done, 1200);
    });
  }

  function stopAllAudioNow() {
    try { window.mmtVoice?.stopAll?.(); } catch {}
    try { window.speechSynthesis?.cancel?.(); } catch {}
    try {
      document.querySelectorAll('audio').forEach((el) => {
        try { el.pause(); el.currentTime = 0; } catch {}
      });
    } catch {}
  }

  // Unified speech recognizer wrapper (Native SpeechRecognizer/SFSpeechRecognizer OR Web SpeechRecognition)
  function createUnifiedSpeechInput({ lang, continuous, onPartial, onFinal, onError, onState }) {
    let active = false;
    let webRec = null;
    let nativeUnsub = null;
    let restartTimer = null;
    let consecutiveRestarts = 0;

    function start() {
      if (active) return;
      active = true;
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (window.mmtAgent && typeof window.mmtAgent.startSpeechListen === 'function') {
        if (window.mmtLocalAI && typeof window.mmtLocalAI.onEvent === 'function') {
          nativeUnsub = window.mmtLocalAI.onEvent((ev) => {
            if (!active || !ev) return;
            if (ev.type === 'speech_partial') onPartial?.(String(ev.text || ''));
            else if (ev.type === 'speech_final') onFinal?.(String(ev.text || ''));
            else if (ev.type === 'speech_error') onError?.(String(ev.error || '语音识别失败'));
          });
        }
        window.mmtAgent.startSpeechListen({ lang: lang || 'zh-CN', continuous: Boolean(continuous) })
          .then((res) => {
            if (res && res.ok === false && res.fallbackWeb && SpeechRec) {
              startWebRec(SpeechRec);
            } else if (res && res.ok === false) {
              onError?.(res.error || '原生语音识别不可用');
            } else {
              onState?.('listening');
            }
          })
          .catch((e) => {
            if (SpeechRec) startWebRec(SpeechRec);
            else onError?.(String(e && e.message || e));
          });
        return;
      }
      if (SpeechRec) {
        startWebRec(SpeechRec);
        return;
      }
      active = false;
      onError?.('当前浏览内核未暴露 SpeechRecognition，请使用系统键盘语音输入或直接在下方输入文字。');
    }

    function startWebRec(SpeechRec) {
      try {
        webRec = new SpeechRec();
        webRec.lang = lang || 'zh-CN';
        webRec.interimResults = true;
        webRec.continuous = Boolean(continuous);
        webRec.onresult = (e) => {
          consecutiveRestarts = 0;
          let interim = '';
          let finals = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const tr = String(e.results[i]?.[0]?.transcript || '');
            if (e.results[i].isFinal) finals += tr;
            else interim += tr;
          }
          if (interim) onPartial?.(interim);
          if (finals.trim()) onFinal?.(finals.trim());
        };
        const FATAL_SPEECH_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);
        webRec.onerror = (e) => {
          const code = e?.error || 'mic-error';
          if (FATAL_SPEECH_ERRORS.has(code)) active = false;
          onError?.(code);
        };
        webRec.onend = () => {
          if (active && continuous) {
            consecutiveRestarts += 1;
            if (consecutiveRestarts > 5) {
              active = false;
              onState?.('stopped');
              return;
            }
            const delay = Math.min(1200, 150 * Math.pow(2, consecutiveRestarts - 1));
            restartTimer = setTimeout(() => {
              restartTimer = null;
              if (!active || !webRec) return;
              try { webRec.start(); } catch { active = false; onState?.('stopped'); }
            }, delay);
          } else {
            active = false;
            onState?.('stopped');
          }
        };
        consecutiveRestarts = 0;
        webRec.start();
        onState?.('listening');
      } catch (err) {
        active = false;
        onError?.(String(err && err.message || err));
      }
    }

    function stop() {
      active = false;
      consecutiveRestarts = 0;
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
      if (nativeUnsub) { try { nativeUnsub(); } catch {} nativeUnsub = null; }
      try { window.mmtAgent?.stopSpeechListen?.(); } catch {}
      if (webRec) {
        try { webRec.onend = null; webRec.stop(); } catch {}
        webRec = null;
      }
      onState?.('stopped');
    }

    return { start, stop, isActive: () => active };
  }

  // ── 1. Dictation (听写工坊) ───────────────────────────────────────────────────────
  function openDictationModal(spec = {}) {
    const ui = getUI();
    if (!ui || !ui._helpers) return;
    const { createModal, toast, escHtml, getActiveStudentInfo, invokeCompletion } = ui._helpers;
    const stu = getActiveStudentInfo();
    const ov = createModal('mmt-dictation-overlay', '语音听写 · 学生实时整理');
    const body = ov.querySelector('.mmt-agent-body');

    body.innerHTML = `
      <div class="mmt-row" style="justify-content:space-between;">
        <div class="mmt-field" style="flex:1;">
          <label>识别语言</label>
          <select class="mmt-select" id="mmt-dic-lang">
            <option value="zh-CN">简体中文</option>
            <option value="zh-TW">繁體中文</option>
            <option value="en-US">English</option>
            <option value="ja-JP">日本語</option>
          </select>
        </div>
        <div class="mmt-row" style="align-self:flex-end;">
          <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-dic-toggle">🎙 开始听写</button>
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-dic-clear">清空</button>
        </div>
      </div>
      <div id="mmt-dic-interim" style="font-size:12px;min-height:18px;opacity:.75;">准备就绪（支持系统原生语音识别 / 浏览器 SpeechRecognition）</div>
      <textarea class="mmt-textarea" id="mmt-dic-text" style="min-height:150px;" placeholder="识别的文字会实时出现在这里…">${escHtml(spec.initialInput || '')}</textarea>
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-dic-polish">✦ 请 ${escHtml(stu.name)} 整理标点</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-dic-fill">填入聊天输入框</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-dic-copy">复制全文</button>
      </div>
    `;

    const langSel = body.querySelector('#mmt-dic-lang');
    const btnToggle = body.querySelector('#mmt-dic-toggle');
    const statusEl = body.querySelector('#mmt-dic-interim');
    const textEl = body.querySelector('#mmt-dic-text');
    let recognizer = null;

    const cleanup = () => {
      if (recognizer) { recognizer.stop(); recognizer = null; }
    };
    if (typeof ov._onClose === 'function') {
      ov._onClose(cleanup);
    } else {
      const closeBtn = ov.querySelector('.mmt-agent-close');
      const origClose = closeBtn.onclick;
      closeBtn.onclick = () => { cleanup(); origClose(); };
    }

    btnToggle.onclick = () => {
      if (recognizer && recognizer.isActive()) {
        recognizer.stop();
        btnToggle.textContent = '🎙 开始听写';
        statusEl.textContent = '已暂停听写';
        return;
      }
      recognizer = createUnifiedSpeechInput({
        lang: langSel.value,
        continuous: true,
        onPartial: (t) => { statusEl.textContent = `识别中：${t}`; },
        onFinal: (t) => {
          textEl.value = textEl.value ? `${textEl.value}\n${t}` : t;
          statusEl.textContent = '已追加确认文本';
        },
        onError: (err) => {
          statusEl.textContent = `提示：${err}`;
          btnToggle.textContent = '🎙 开始听写';
        },
        onState: (st) => {
          if (st === 'listening') {
            btnToggle.textContent = '⏹ 停止听写';
            statusEl.textContent = '正在聆听…请说话';
          }
        },
      });
      recognizer.start();
    };

    body.querySelector('#mmt-dic-clear').onclick = () => { textEl.value = ''; };
    body.querySelector('#mmt-dic-copy').onclick = () => {
      navigator.clipboard?.writeText(textEl.value).then(() => toast('已复制到剪贴板', true)).catch(() => {});
    };
    body.querySelector('#mmt-dic-fill').onclick = () => {
      const inp = document.getElementById('chat-input');
      if (!inp) { toast('请先打开任意学生聊天窗口', false); return; }
      inp.value = inp.value ? `${inp.value}\n${textEl.value}` : textEl.value;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      toast('已填入聊天输入框', true);
      if (typeof ov._close === 'function') ov._close();
      else { cleanup(); ov.remove(); }
    };
    body.querySelector('#mmt-dic-polish').onclick = async () => {
      const raw = textEl.value.trim();
      if (!raw) { toast('请先听写或输入文字', false); return; }
      const pBtn = body.querySelector('#mmt-dic-polish');
      pBtn.disabled = true;
      pBtn.textContent = '整理中…';
      try {
        const res = await invokeCompletion([
          { role: 'system', content: `${stu.persona}\n请以「${stu.name}」身份帮老师把下面语音听写口语稿添加准确标点、修正明显同音错字，保持原意不变，直接输出整理后文本。` },
          { role: 'user', content: raw },
        ], { temperature: 0.3 });
        textEl.value = res.text;
        toast('已完成标点整理', true);
      } catch (e) {
        toast('整理失败：' + String(e && e.message || e), false);
      } finally {
        pBtn.disabled = false;
        pBtn.textContent = `✦ 请 ${stu.name} 整理标点`;
      }
    };
  }

  // ── 2. Full-Duplex Voice Call & Barge-In (全双工语音通话及插话打断) ──────────────────
  function openVoiceCallModal() {
    const ui = getUI();
    const p2 = getP2();
    if (!ui || !ui._helpers || !p2) return;
    const { createModal, toast, escHtml, getActiveStudentInfo, invokeCompletion } = ui._helpers;
    const stu = getActiveStudentInfo();
    const ov = createModal('mmt-voicecall-overlay', `全双工语音通话 · ${stu.name}`);
    const body = ov.querySelector('.mmt-agent-body');

    body.innerHTML = `
      <div class="mmt-card-inline">
        <div class="ci-head">
          <strong>${escHtml(stu.name)}（人设保持中）</strong>
          <span class="ci-tag" id="mmt-vc-state">待机中</span>
        </div>
        <div style="font-size:12px;opacity:.85;">开启硬件回声消除 (AEC) 与自适应 VAD，学生说话时可直接开口或点击按钮插话打断。</div>
        <div class="mmt-prog-track" style="margin-top:8px;"><div class="mmt-prog-fill" id="mmt-vc-rms" style="width:0%;"></div></div>
      </div>
      <div id="mmt-vc-log" style="flex:1;min-height:200px;max-height:36vh;overflow-y:auto;border:1px solid #ead8df;border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:12px;opacity:.7;text-align:center;">点击「接通通话」开始全双工实时语音交流。</div>
      </div>
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-vc-start">📞 接通通话</button>
        <button type="button" class="mmt-btn mmt-btn-danger" id="mmt-vc-barge" disabled>✋ 插话打断</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-vc-hangup" disabled>挂断</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-vc-sync">写入当前聊天</button>
      </div>
      <div class="mmt-row">
        <input type="text" class="mmt-input" id="mmt-vc-text" style="flex:1;" placeholder="无麦克风环境也可直接打字发送（或模拟插话）…">
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-vc-send">发送/打断</button>
      </div>
    `;

    const statePill = body.querySelector('#mmt-vc-state');
    const rmsFill = body.querySelector('#mmt-vc-rms');
    const logEl = body.querySelector('#mmt-vc-log');
    const startBtn = body.querySelector('#mmt-vc-start');
    const bargeBtn = body.querySelector('#mmt-vc-barge');
    const hangupBtn = body.querySelector('#mmt-vc-hangup');
    const textInp = body.querySelector('#mmt-vc-text');

    const transcript = [];
    let micStream = null;
    let audioCtx = null;
    let vadTimer = null;
    let speechRec = null;
    let callGen = 0;
    let callClosed = false;

    const STATE_LABELS = {
      idle: '待机中',
      listening: '聆听中…',
      thinking: '思考中…',
      speaking: '说话中（可插话）',
      interrupted: '已插话打断',
    };

    function appendTurn(role, txt) {
      const d = document.createElement('div');
      d.style.cssText = `padding:7px 11px;border-radius:10px;max-width:86%;font-size:13px;line-height:1.5;align-self:${role === 'user' ? 'flex-end' : 'flex-start'};background:${role === 'user' ? '#e56d84' : 'rgba(128,128,140,.14)'};color:${role === 'user' ? '#fff' : 'inherit'};`;
      d.textContent = txt;
      logEl.appendChild(d);
      logEl.scrollTop = logEl.scrollHeight;
    }

    const controller = p2.createVoiceCallController({
      onStateChange: ({ state }) => {
        statePill.textContent = STATE_LABELS[state] || state;
        const active = state !== 'idle';
        startBtn.disabled = active;
        hangupBtn.disabled = !active;
        bargeBtn.disabled = !(state === 'speaking' || state === 'thinking');
      },
      onCancelTts: () => {
        stopAllAudioNow();
      },
      onCancelLlm: () => {
        try { window.mmtLocalAI?.cancelChat?.(); } catch {}
      },
      onThink: async (userText, epoch) => {
        appendTurn('user', userText);
        transcript.push({ role: 'user', text: userText });
        const sys = `${stu.persona}${stu.extra ? `\n${stu.extra}` : ''}\n【实时语音通话规则】你正与老师语音通话，回答必须自然口语化、简短亲切（1~3 句），禁止输出表情符号注解、Markdown 标题或星号动作描写。`;
        const msgs = [
          { role: 'system', content: sys },
          ...transcript.slice(-10).map((t) => ({ role: t.role === 'user' ? 'user' : 'assistant', content: t.text })),
        ];
        const res = await invokeCompletion(msgs, { temperature: 0.78 });
        if (callClosed || !controller.isEpochCurrent(epoch)) return '';
        if (!res || !res.text) return '';
        appendTurn('assistant', res.text);
        transcript.push({ role: 'assistant', text: res.text });
        return res.text;
      },
      onSpeakSentence: async (sentence, _idx, epoch) => {
        if (callClosed || !controller.isEpochCurrent(epoch)) return;
        await speakSentenceP2(sentence, stu.name, { useMmtVoice: true });
      },
    });

    const vad = p2.createVadDetector();

    async function startVoiceHardware() {
      const myGen = ++callGen;
      try { await window.mmtAgent?.setVoiceCallMode?.(true); } catch {}
      if (callClosed || myGen !== callGen || controller.getState() === 'idle') return;
      if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
        try {
          const acquiredStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
          if (callClosed || myGen !== callGen || controller.getState() === 'idle') {
            try { acquiredStream.getTracks().forEach((t) => t.stop()); } catch {}
            return;
          }
          micStream = acquiredStream;
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            audioCtx = new AC();
            const src = audioCtx.createMediaStreamSource(micStream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 512;
            src.connect(analyser);
            const buf = new Float32Array(analyser.fftSize);
            vadTimer = setInterval(() => {
              analyser.getFloatTimeDomainData(buf);
              let sq = 0;
              for (let i = 0; i < buf.length; i++) sq += buf[i] * buf[i];
              const rms = Math.sqrt(sq / buf.length);
              rmsFill.style.width = `${Math.min(100, Math.round(rms * 550))}%`;
              const st = controller.getState();
              const isBusy = st === 'speaking' || st === 'thinking';
              const res = vad.feedFrame(rms, Date.now(), isBusy);
              if (res.event === 'barge_in') {
                controller.bargeIn('vad_user_speech');
                toast('检测到插话，已打断并继续聆听', true);
              }
            }, 50);
          }
        } catch (err) {
          if (callClosed || myGen !== callGen) return;
          toast(`麦克风监测未开启，可使用文字或按钮插话（${err?.message || err}）`, false);
        }
      }
      if (callClosed || myGen !== callGen || controller.getState() === 'idle') return;

      speechRec = createUnifiedSpeechInput({
        lang: 'zh-CN',
        continuous: true,
        onPartial: () => {
          const st = controller.getState();
          if (st === 'speaking' || st === 'thinking') controller.bargeIn('asr_partial_barge_in');
        },
        onFinal: (finalText) => {
          if (finalText) controller.submitUtterance(finalText).catch(() => {});
        },
        onError: () => {},
      });
      speechRec.start();
    }

    function stopAllCallResources() {
      callGen += 1;
      controller.hangup();
      vad.reset();
      if (vadTimer) { clearInterval(vadTimer); vadTimer = null; }
      if (speechRec) { speechRec.stop(); speechRec = null; }
      if (audioCtx) { try { audioCtx.close(); } catch {} audioCtx = null; }
      if (micStream) {
        try { micStream.getTracks().forEach((t) => t.stop()); } catch {}
        micStream = null;
      }
      rmsFill.style.width = '0%';
      try { window.mmtAgent?.setVoiceCallMode?.(false); } catch {}
    }

    if (typeof ov._onClose === 'function') {
      ov._onClose(() => { callClosed = true; stopAllCallResources(); });
    } else {
      const closeBtn = ov.querySelector('.mmt-agent-close');
      const origClose = closeBtn.onclick;
      closeBtn.onclick = () => { callClosed = true; stopAllCallResources(); origClose(); };
    }

    startBtn.onclick = async () => {
      controller.startCall();
      await startVoiceHardware();
    };
    bargeBtn.onclick = () => {
      if (controller.bargeIn('manual_button')) toast('已插话打断', true);
    };
    hangupBtn.onclick = () => stopAllCallResources();

    const sendTextTurn = () => {
      const txt = textInp.value.trim();
      if (!txt) return;
      textInp.value = '';
      controller.submitUtterance(txt).catch((e) => toast('对话出错：' + String(e?.message || e), false));
    };
    body.querySelector('#mmt-vc-send').onclick = sendTextTurn;
    textInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendTextTurn(); } });

    body.querySelector('#mmt-vc-sync').onclick = () => {
      if (!stu.state || !transcript.length) { toast('暂无通话内容可写入', false); return; }
      const replies = transcript.filter((t) => t.role === 'assistant');
      for (const r of replies) stu.state.pushStudent(r.text, stu.chatId);
      if (typeof window.flushSaveChats === 'function') { try { window.flushSaveChats(true); } catch {} }
      toast(`已同步 ${replies.length} 条通话回复到 ${stu.name}`, true);
    };
  }

  // ── 3. Live Camera Anti-Repeat Q&A (实时相机问答不复读) ────────────────────────────
  function openLiveCameraModal(spec = {}) {
    const ui = getUI();
    const p2 = getP2();
    if (!ui || !ui._helpers || !p2) return;
    const { createModal, toast, escHtml, getActiveStudentInfo } = ui._helpers;
    const stu = getActiveStudentInfo();
    const ov = createModal('mmt-camera-overlay', `实时相机视觉问答 · ${stu.name}`);
    const body = ov.querySelector('.mmt-agent-body');

    body.innerHTML = `
      <div class="mmt-row" style="justify-content:space-between;">
        <span class="ci-tag" id="mmt-cam-stat">视觉差分 0% · 已拦截 0 次复读/静止</span>
        <div class="mmt-row">
          <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-cam-flip">🔄 切换镜头</button>
          <select class="mmt-select" id="mmt-cam-interval" style="width:auto;">
            <option value="0">手动拍照提问</option>
            <option value="4000">每 4 秒智能巡检</option>
            <option value="8000">每 8 秒智能巡检</option>
          </select>
        </div>
      </div>
      <div style="position:relative;border-radius:12px;overflow:hidden;background:#111;min-height:200px;max-height:38vh;display:flex;align-items:center;justify-content:center;">
        <video id="mmt-cam-video" autoplay playsinline muted style="width:100%;max-height:38vh;object-fit:cover;"></video>
      </div>
      <div class="mmt-row">
        <input type="text" class="mmt-input" id="mmt-cam-q" style="flex:1;" value="${escHtml(spec.initialInput || '')}" placeholder="输入你想问「${escHtml(stu.name)}」的问题（如：桌上这个是什么？）…">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-cam-ask">📷 看一眼并回答</button>
      </div>
      <label style="font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
        <input type="checkbox" id="mmt-cam-speak" checked> 自动语音播报新发现（静默跳过重复画面，绝不复读）
      </label>
      <div id="mmt-cam-log" style="max-height:24vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px;"></div>
    `;

    const videoEl = body.querySelector('#mmt-cam-video');
    const statEl = body.querySelector('#mmt-cam-stat');
    const intervalSel = body.querySelector('#mmt-cam-interval');
    const qInput = body.querySelector('#mmt-cam-q');
    const askBtn = body.querySelector('#mmt-cam-ask');
    const speakChk = body.querySelector('#mmt-cam-speak');
    const logEl = body.querySelector('#mmt-cam-log');

    const guard = p2.createCameraAntiRepeatGuard({ diffThreshold: 0.065, dupThreshold: 0.58, maxHistory: 6 });
    let facingMode = 'environment';
    let stream = null;
    let pollTimer = null;
    let inFlight = false;

    const lumaCanvas = document.createElement('canvas');
    lumaCanvas.width = 16; lumaCanvas.height = 16;
    const snapCanvas = document.createElement('canvas');

    function extractLumaGrid() {
      const ctx = lumaCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx || !videoEl.videoWidth) return null;
      ctx.drawImage(videoEl, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      const grid = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        const j = i * 4;
        grid[i] = Math.round(data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114);
      }
      return grid;
    }

    function captureDataUrl() {
      const w = Math.min(720, videoEl.videoWidth || 640);
      const h = Math.round(w * ((videoEl.videoHeight || 480) / Math.max(1, videoEl.videoWidth || 640)));
      snapCanvas.width = w; snapCanvas.height = h;
      snapCanvas.getContext('2d').drawImage(videoEl, 0, 0, w, h);
      return snapCanvas.toDataURL('image/jpeg', 0.78);
    }

    function refreshStat(diffScore) {
      const st = guard.getStats();
      const totalSkip = st.skippedVisualCount + st.skippedDupCount;
      const pct = Number.isFinite(diffScore) ? Math.round(diffScore * 100) : 0;
      statEl.textContent = `画面变化 ${pct}% · 已拦截 ${totalSkip} 次复读/静止（视觉 ${st.skippedVisualCount} / 语义 ${st.skippedDupCount}）`;
    }

    async function analyzeFrame(forceNow) {
      if (inFlight || !videoEl.videoWidth) return;
      const userQuestion = qInput.value.trim();
      const luma = extractLumaGrid();
      const check = guard.shouldAnalyzeFrame({ lumaGrid: luma, userQuestion, forceNow });
      refreshStat(check.diffScore);
      if (!check.analyze) return;

      if (!window.mmtAi || typeof window.mmtAi.describeImage !== 'function') {
        toast('视觉模块未就绪，请检查 AI 对话里的视觉模型配置', false);
        return;
      }

      inFlight = true;
      askBtn.disabled = true;
      try {
        const dataUrl = captureDataUrl();
        const prompt = guard.buildPrompt({ studentName: stu.name, persona: stu.persona, userQuestion });
        const rawDesc = await window.mmtAi.describeImage(dataUrl, prompt);
        if (camClosed) return;
        const accepted = guard.acceptObservation(rawDesc, { isDirectAnswer: Boolean(userQuestion) });
        refreshStat(check.diffScore);
        if (!accepted.accepted) return;

        const card = document.createElement('div');
        card.className = 'mmt-card-inline';
        card.innerHTML = `<div class="ci-head"><span class="ci-tag">${escHtml(stu.name)}</span><span style="font-size:11px;opacity:.7;">${userQuestion ? '问答' : '新变化发现'}</span></div><div>${escHtml(accepted.text)}</div>`;
        logEl.prepend(card);
        if (speakChk.checked && !camClosed) speakSentenceP2(accepted.text, stu.name, { useMmtVoice: true });
      } catch (e) {
        if (!camClosed) toast('识图失败：' + String(e?.message || e), false);
      } finally {
        inFlight = false;
        if (!camClosed) askBtn.disabled = false;
      }
    }

    let camGen = 0;
    let camClosed = false;

    async function startCamera() {
      const myGen = ++camGen;
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        toast('当前环境不支持摄像头采集', false);
        return;
      }
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode, width: { ideal: 640 } }, audio: false });
        if (camClosed || myGen !== camGen) {
          try { nextStream.getTracks().forEach((t) => t.stop()); } catch {}
          return;
        }
        stream = nextStream;
        videoEl.srcObject = stream;
      } catch (e) {
        if (!camClosed && myGen === camGen) toast('无法打开摄像头：' + String(e?.message || e), false);
      }
    }

    const stopCamera = () => {
      camClosed = true;
      camGen += 1;
      stopAllAudioNow();
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
      try { videoEl.srcObject = null; } catch {}
      guard.reset();
    };
    if (typeof ov._onClose === 'function') {
      ov._onClose(stopCamera);
    } else {
      const closeBtn = ov.querySelector('.mmt-agent-close');
      const origClose = closeBtn.onclick;
      closeBtn.onclick = () => { stopCamera(); origClose(); };
    }

    body.querySelector('#mmt-cam-flip').onclick = () => {
      facingMode = facingMode === 'environment' ? 'user' : 'environment';
      startCamera();
    };
    askBtn.onclick = () => analyzeFrame(true);
    intervalSel.onchange = () => {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      const ms = Number(intervalSel.value);
      if (ms > 0) pollTimer = setInterval(() => analyzeFrame(false), ms);
    };

    startCamera();
  }

  // ── 4. Text-to-Speech Reader (文本朗读工坊) ─────────────────────────────────────────
  function openTtsReaderModal(spec = {}) {
    const ui = getUI();
    const p2 = getP2();
    if (!ui || !ui._helpers || !p2) return;
    const { createModal, toast, escHtml, getActiveStudentInfo } = ui._helpers;
    const stu = getActiveStudentInfo();
    const ov = createModal('mmt-ttsreader-overlay', `文本朗读 · ${stu.name}`);
    const body = ov.querySelector('.mmt-agent-body');

    body.innerHTML = `
      <div class="mmt-row">
        <div class="mmt-field" style="flex:1;">
          <label>语速 (<span id="mmt-tr-ratev">1.0</span>x)</label>
          <input type="range" id="mmt-tr-rate" min="0.6" max="1.8" step="0.1" value="1.0">
        </div>
        <div class="mmt-field" style="flex:1;">
          <label>音高 (<span id="mmt-tr-pitchv">1.0</span>)</label>
          <input type="range" id="mmt-tr-pitch" min="0.7" max="1.4" step="0.05" value="1.0">
        </div>
      </div>
      <textarea class="mmt-textarea" id="mmt-tr-text" style="min-height:110px;" placeholder="粘贴长篇文章、对话或台词，将自动分句逐段高亮朗读…">${escHtml(spec.initialInput || '')}</textarea>
      <div class="mmt-row">
        <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-tr-play">▶ 从头朗读</button>
        <button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-tr-stop">⏹ 停止</button>
        ${window.mmtTTSBase && typeof window.mmtTTSBase.synth === 'function' ? `<button type="button" class="mmt-btn mmt-btn-secondary" id="mmt-tr-wav">💾 导出系统 WAV</button>` : ''}
      </div>
      <div id="mmt-tr-sentences" style="max-height:26vh;overflow-y:auto;display:flex;flex-direction:column;gap:5px;"></div>
    `;

    const textEl = body.querySelector('#mmt-tr-text');
    const rateEl = body.querySelector('#mmt-tr-rate');
    const pitchEl = body.querySelector('#mmt-tr-pitch');
    const sentBox = body.querySelector('#mmt-tr-sentences');
    let readingEpoch = 0;

    rateEl.oninput = () => { body.querySelector('#mmt-tr-ratev').textContent = Number(rateEl.value).toFixed(1); };
    pitchEl.oninput = () => { body.querySelector('#mmt-tr-pitchv').textContent = Number(pitchEl.value).toFixed(2); };

    const stopReading = () => { readingEpoch += 1; stopAllAudioNow(); };
    if (typeof ov._onClose === 'function') {
      ov._onClose(stopReading);
    } else {
      const closeBtn = ov.querySelector('.mmt-agent-close');
      const origClose = closeBtn.onclick;
      closeBtn.onclick = () => { stopReading(); origClose(); };
    }

    async function playFrom(startIdx = 0) {
      const sents = p2.splitIntoSpeakableSentences(textEl.value);
      if (!sents.length) { toast('请先输入待朗读文本', false); return; }
      const myEpoch = ++readingEpoch;
      stopAllAudioNow();
      sentBox.innerHTML = sents.map((s, i) => `<div class="mmt-card-inline" data-idx="${i}" style="margin:0;cursor:pointer;"><b>#${i + 1}</b> ${escHtml(s)}</div>`).join('');
      const nodes = [...sentBox.querySelectorAll('[data-idx]')];
      nodes.forEach((n) => { n.onclick = () => playFrom(Number(n.dataset.idx)); });

      for (let i = startIdx; i < sents.length; i++) {
        if (myEpoch !== readingEpoch) break;
        nodes.forEach((n, j) => { n.style.borderColor = j === i ? '#e56d84' : ''; });
        await speakSentenceP2(sents[i], stu.name, { rate: Number(rateEl.value), pitch: Number(pitchEl.value) });
      }
      nodes.forEach((n) => { n.style.borderColor = ''; });
    }

    body.querySelector('#mmt-tr-play').onclick = () => playFrom(0);
    body.querySelector('#mmt-tr-stop').onclick = stopReading;

    const wavBtn = body.querySelector('#mmt-tr-wav');
    if (wavBtn && window.mmtTTSBase) {
      wavBtn.onclick = async () => {
        const clean = textEl.value.trim();
        if (!clean) { toast('请先输入待导出文本', false); return; }
        wavBtn.disabled = true;
        try {
          const res = await window.mmtTTSBase.synth(clean.slice(0, 600), Number(rateEl.value) || 1.0);
          if (!res || !res.b64) throw new Error('系统 TTS 未返回 WAV 音频');
          const a = document.createElement('a');
          a.href = `data:${res.mime || 'audio/wav'};base64,${res.b64}`;
          a.download = `MomoTalk-TTS-${Date.now()}.wav`;
          a.click();
          toast('已导出离线 WAV 音频', true);
        } catch (e) {
          toast('导出失败：' + String(e?.message || e), false);
        } finally {
          wavBtn.disabled = false;
        }
      };
    }
  }

  // ── 5. Smart Agent + Native Device Tools + MCP Client + Approval Cards ─────────────
  async function executeApprovedTool(proposal, stu) {
    const mcp = getMcp();
    const { source, serverId, tool, args } = proposal;

    if (source === 'mcp') {
      const servers = loadMcpServers();
      const srv = servers.find((s) => s.id === serverId && s.enabled);
      if (!srv) throw new Error(`未找到已启用的 MCP 服务器: ${serverId}`);
      if (!window.mmtAgent || typeof window.mmtAgent.mcpRequest !== 'function') {
        throw new Error('当前宿主未接入 MCP 网络桥');
      }
      let token = '';
      if (srv.tokenEnc && window.mmtSafe?.decrypt) {
        try { token = await window.mmtSafe.decrypt(srv.tokenEnc); } catch {}
      }
      const rpcReq = mcp.buildToolsCallRequest(Date.now(), tool, args);
      const res = await window.mmtAgent.mcpRequest({
        url: srv.url,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: rpcReq,
      });
      if (!res || res.ok === false) throw new Error(res?.error || 'MCP 调用失败');
      const parsed = mcp.parseJsonRpcResponse(res.text, res.contentType);
      if (!parsed.ok) throw new Error(parsed.error || 'MCP 返回错误');
      return JSON.stringify(parsed.result || {}, null, 2);
    }

    // Native tools
    if (tool === 'calculator') {
      const calc = mcp.safeEvaluateMath(args?.expression || args?.expr || '');
      if (!calc.ok) throw new Error(calc.error);
      return `${args?.expression || ''} = ${calc.result}`;
    }

    if (tool === 'chat_memory_search') {
      const q = String(args?.query || '').trim().toLowerCase();
      if (!q) return '关键词为空';
      const hits = [];
      if (stu.memory && stu.memory.toLowerCase().includes(q)) hits.push(`[长期记忆] ${stu.memory}`);
      for (const h of (stu.history || [])) {
        if (h && h.text && h.text.toLowerCase().includes(q)) {
          hits.push(`[${h.role === 'sensei' ? '老师' : stu.name}] ${h.text}`);
        }
      }
      return hits.length ? hits.slice(0, 8).join('\n') : `未在当前与 ${stu.name} 的记录中找到「${q}」`;
    }

    if (tool === 'termux_shell' && !sessionPrefs.termuxEnabled) {
      throw new Error('Termux 命令执行默认处于关闭状态；如需使用，请在「权限与 MCP 配置」标签中由本人开启并逐条审批。');
    }

    if (window.mmtAgent && typeof window.mmtAgent.runDeviceTool === 'function') {
      const out = await window.mmtAgent.runDeviceTool({
        tool,
        args,
        termuxOptIn: Boolean(sessionPrefs.termuxEnabled),
      });
      if (!out || out.ok === false) throw new Error(out?.error || `工具 ${tool} 执行失败`);
      return typeof out.result === 'string' ? out.result : JSON.stringify(out.result ?? out, null, 2);
    }
    throw new Error(`当前宿主暂不支持原生设备工具：${tool}`);
  }

  function openSmartAgentModal(spec = {}) {
    const ui = getUI();
    const mcp = getMcp();
    if (!ui || !ui._helpers || !mcp) return;
    const { createModal, toast, escHtml, getActiveStudentInfo, invokeCompletion } = ui._helpers;
    const stu = getActiveStudentInfo();
    const ov = createModal('mmt-smartagent-overlay', `智能代理 & MCP 审批中心 · ${stu.name}`);
    const body = ov.querySelector('.mmt-agent-body');

    body.innerHTML = `
      <div class="mmt-agent-tabs">
        <button type="button" class="mmt-agent-tab active" data-tab="chat">代理对话与审批卡片</button>
        <button type="button" class="mmt-agent-tab" data-tab="mcp">MCP 服务器与安全权限</button>
      </div>
      <div id="mmt-sa-tab-chat" style="display:flex;flex-direction:column;gap:10px;">
        <div id="mmt-sa-log" style="min-height:210px;max-height:42vh;overflow-y:auto;border:1px solid #ead8df;border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:12px;opacity:.75;">支持设备状态、安全计算器、桃信记忆检索、剪贴板、闹钟提醒与外部 MCP 工具；所有外部及中/高危动作均须经过你的显式审批卡片确认后才会执行。</div>
        </div>
        <div class="mmt-row">
          <textarea class="mmt-textarea" id="mmt-sa-input" style="min-height:58px;flex:1;" placeholder="给「${escHtml(stu.name)}」下达需要调用工具或查询的任务…">${escHtml(spec.initialInput || '')}</textarea>
          <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-sa-run">发送任务</button>
        </div>
      </div>
      <div id="mmt-sa-tab-mcp" style="display:none;flex-direction:column;gap:10px;">
        <div class="mmt-card-inline">
          <div class="ci-head"><strong>会话安全与权限策略</strong></div>
          <label style="font-size:12px;display:flex;align-items:center;gap:6px;cursor:pointer;margin-bottom:6px;">
            <input type="checkbox" id="mmt-sa-trustlow" ${sessionPrefs.trustLowRiskReadOnlyInSession ? 'checked' : ''}> 本次会话自动放行低风险只读本地工具（时间 / 计算器 / 聊天检索；外部 MCP 与读写操作仍强制审批）
          </label>
          <label style="font-size:12px;display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="mmt-sa-termux" ${sessionPrefs.termuxEnabled ? 'checked' : ''}> [高危·默认关闭] 允许通过 Android Termux 转发命令（仍须每条人工审批，绝不在 App 内部执行 exec）
          </label>
        </div>
        <div class="mmt-card-inline">
          <div class="ci-head"><strong>添加 HTTP / SSE MCP 服务器</strong></div>
          <div class="mmt-row">
            <input type="text" class="mmt-input" id="mmt-mcp-name" style="flex:1;" placeholder="名称（如：本地文件系统 MCP）">
            <input type="url" class="mmt-input" id="mmt-mcp-url" style="flex:2;" placeholder="http://127.0.0.1:3001/mcp">
          </div>
          <div class="mmt-row" style="margin-top:6px;">
            <input type="password" class="mmt-input" id="mmt-mcp-tok" style="flex:1;" placeholder="Bearer Token（可选，将加密存入系统钥匙串）">
            <button type="button" class="mmt-btn mmt-btn-primary" id="mmt-mcp-add">连接并拉取工具列表</button>
          </div>
        </div>
        <div id="mmt-mcp-list" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>
    `;

    const tabChat = body.querySelector('#mmt-sa-tab-chat');
    const tabMcp = body.querySelector('#mmt-sa-tab-mcp');
    const logEl = body.querySelector('#mmt-sa-log');
    const inpEl = body.querySelector('#mmt-sa-input');
    const runBtn = body.querySelector('#mmt-sa-run');
    const mcpListEl = body.querySelector('#mmt-mcp-list');
    const convo = [];

    body.querySelectorAll('.mmt-agent-tab[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        const isChat = btn.dataset.tab === 'chat';
        body.querySelectorAll('.mmt-agent-tab[data-tab]').forEach((t) => t.classList.toggle('active', t === btn));
        tabChat.style.display = isChat ? 'flex' : 'none';
        tabMcp.style.display = isChat ? 'none' : 'flex';
        if (!isChat) renderMcpServers();
      };
    });

    body.querySelector('#mmt-sa-trustlow').onchange = (e) => {
      sessionPrefs.trustLowRiskReadOnlyInSession = Boolean(e.target.checked);
    };
    body.querySelector('#mmt-sa-termux').onchange = (e) => {
      sessionPrefs.termuxEnabled = Boolean(e.target.checked);
      saveP2Prefs();
    };

    function appendAgentMsg(html) {
      const wrap = document.createElement('div');
      wrap.innerHTML = html;
      logEl.appendChild(wrap);
      logEl.scrollTop = logEl.scrollHeight;
      return wrap;
    }

    function renderMcpServers() {
      const servers = loadMcpServers();
      if (!servers.length) {
        mcpListEl.innerHTML = '<div style="font-size:12px;opacity:.7;">尚未配置外部 MCP 服务器。</div>';
        return;
      }
      mcpListEl.innerHTML = servers.map((s) => `
        <div class="mmt-model-card" data-sid="${escHtml(s.id)}">
          <div class="mmt-row" style="justify-content:space-between;">
            <strong>${escHtml(s.name)}</strong>
            <span class="ci-tag">${s.tools?.length || 0} 个工具 · ${s.enabled ? '已启用' : '已停用'}</span>
          </div>
          <div style="font-size:11.5px;opacity:.78;">${escHtml(s.url)}</div>
          <div class="mmt-row">
            <button type="button" class="mmt-btn mmt-btn-secondary mmt-mcp-toggle">${s.enabled ? '停用' : '启用'}</button>
            <button type="button" class="mmt-btn mmt-btn-danger mmt-mcp-del">删除</button>
          </div>
        </div>
      `).join('');

      mcpListEl.querySelectorAll('.mmt-mcp-toggle').forEach((b) => {
        b.onclick = () => {
          const sid = b.closest('[data-sid]').dataset.sid;
          const list = loadMcpServers().map((x) => x.id === sid ? { ...x, enabled: !x.enabled } : x);
          saveMcpServers(list);
          renderMcpServers();
        };
      });
      mcpListEl.querySelectorAll('.mmt-mcp-del').forEach((b) => {
        b.onclick = () => {
          const sid = b.closest('[data-sid]').dataset.sid;
          saveMcpServers(loadMcpServers().filter((x) => x.id !== sid));
          renderMcpServers();
        };
      });
    }

    body.querySelector('#mmt-mcp-add').onclick = async () => {
      const name = body.querySelector('#mmt-mcp-name').value.trim() || '自定义 MCP';
      const url = body.querySelector('#mmt-mcp-url').value.trim();
      const token = body.querySelector('#mmt-mcp-tok').value.trim();
      const check = mcp.validateMcpServerUrl(url);
      if (!check.ok) { toast(check.reason, false); return; }
      if (!window.mmtAgent?.mcpRequest) { toast('当前宿主不支持 MCP 网络请求', false); return; }

      const addBtn = body.querySelector('#mmt-mcp-add');
      addBtn.disabled = true;
      addBtn.textContent = '握手中…';
      try {
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        await window.mmtAgent.mcpRequest({ url: check.url, headers, body: mcp.buildInitializeRequest(1) });
        const listRes = await window.mmtAgent.mcpRequest({ url: check.url, headers, body: mcp.buildToolsListRequest(2) });
        const parsed = mcp.parseJsonRpcResponse(listRes?.text || '', listRes?.contentType || '');
        if (!parsed.ok) throw new Error(parsed.error || '拉取 tools/list 失败');
        const discovered = Array.isArray(parsed.result?.tools) ? parsed.result.tools : [];
        let tokenEnc = '';
        if (token && window.mmtSafe?.encrypt) {
          try { tokenEnc = await window.mmtSafe.encrypt(token); } catch {}
        }
        const list = loadMcpServers();
        list.push({ id: 'mcp_' + Date.now().toString(36), name, url: check.url, enabled: true, tokenEnc, tools: discovered });
        saveMcpServers(list);
        body.querySelector('#mmt-mcp-name').value = '';
        body.querySelector('#mmt-mcp-url').value = '';
        body.querySelector('#mmt-mcp-tok').value = '';
        renderMcpServers();
        toast(`已连接 MCP「${name}」，发现 ${discovered.length} 个工具`, true);
      } catch (e) {
        toast('MCP 连接失败：' + String(e?.message || e), false);
      } finally {
        addBtn.disabled = false;
        addBtn.textContent = '连接并拉取工具列表';
      }
    };

    async function processToolProposal(proposal) {
      const meta = mcp.getNativeToolMeta(proposal.tool);
      const riskLabel = proposal.source === 'mcp' ? '外部 MCP 调用' : (meta?.risk === 'high' ? '高危设备权限' : (meta?.risk === 'medium' ? '中风险设备读写' : '低风险只读'));
      const needApproval = mcp.requiresUserApproval(proposal, sessionPrefs);

      const finishToolExec = async (statusMsg) => {
        convo.push({ role: 'user', content: statusMsg });
        const sysPrompt = buildCurrentSysPrompt();
        const follow = await invokeCompletion([{ role: 'system', content: sysPrompt }, ...convo.slice(-10)], { temperature: 0.6 });
        appendAgentMsg(`<div class="mmt-card-inline"><strong>${escHtml(stu.name)}：</strong><div style="white-space:pre-wrap;margin-top:4px;">${escHtml(follow.text)}</div></div>`);
        convo.push({ role: 'assistant', content: follow.text });
      };

      if (!needApproval) {
        try {
          const out = await executeApprovedTool(proposal, stu);
          appendAgentMsg(`<div class="mmt-card-inline"><div class="ci-head"><span class="ci-tag">已自动执行只读工具 · ${escHtml(proposal.tool)}</span></div><pre class="mmt-pre" style="max-height:140px;">${escHtml(out)}</pre></div>`);
          await finishToolExec(`【工具 ${proposal.tool} 返回结果】\n${out}`);
        } catch (err) {
          await finishToolExec(`【工具 ${proposal.tool} 执行失败】${err?.message || err}`);
        }
        return;
      }

      const cardEl = appendAgentMsg(`
        <div class="mmt-card-inline" style="border-color:#e56d84;">
          <div class="ci-head">
            <span class="ci-tag">⏳ 等待老师审批 · ${escHtml(riskLabel)}</span>
            <span style="font-size:11px;">${escHtml(proposal.source === 'mcp' ? `MCP:${proposal.serverId}` : '原生设备工具')}</span>
          </div>
          <div><b>工具：</b><code>${escHtml(proposal.tool)}</code></div>
          ${proposal.reason ? `<div style="margin:4px 0;"><b>${escHtml(stu.name)}说明：</b>${escHtml(proposal.reason)}</div>` : ''}
          <pre class="mmt-pre" style="max-height:110px;margin:6px 0;">${escHtml(JSON.stringify(proposal.args || {}, null, 2))}</pre>
          <div class="mmt-row mmt-ap-btns">
            <button type="button" class="mmt-btn mmt-btn-primary mmt-ap-yes">✅ 批准执行本次</button>
            <button type="button" class="mmt-btn mmt-btn-danger mmt-ap-no">❌ 拒绝</button>
          </div>
        </div>
      `);

      const yesBtn = cardEl.querySelector('.mmt-ap-yes');
      const noBtn = cardEl.querySelector('.mmt-ap-no');
      const btnWrap = cardEl.querySelector('.mmt-ap-btns');

      yesBtn.onclick = async () => {
        yesBtn.disabled = true; noBtn.disabled = true;
        btnWrap.innerHTML = '<span style="font-size:12px;">正在安全执行…</span>';
        try {
          const out = await executeApprovedTool(proposal, stu);
          btnWrap.innerHTML = `<div style="width:100%;"><div style="color:#12b76a;font-weight:700;margin-bottom:4px;">✅ 老师已批准并执行完成</div><pre class="mmt-pre" style="max-height:130px;">${escHtml(out)}</pre></div>`;
          await finishToolExec(`【老师已批准并执行 ${proposal.tool}，结果如下】\n${out}`);
        } catch (err) {
          btnWrap.innerHTML = `<span style="color:#dc3545;">执行出错：${escHtml(err?.message || err)}</span>`;
          await finishToolExec(`【${proposal.tool} 执行报错】${err?.message || err}`);
        }
      };

      noBtn.onclick = async () => {
        yesBtn.disabled = true; noBtn.disabled = true;
        btnWrap.innerHTML = '<span style="color:#d92d20;font-weight:600;">❌ 老师已拒绝本次工具调用</span>';
        try {
          await finishToolExec(`【老师拒绝了本次对工具 ${proposal.tool} 的调用请求，请礼貌回应并换用不需要该工具的方式协助老师。】`);
        } catch {}
      };
    }

    function buildCurrentSysPrompt() {
      const enabledMcpTools = [];
      for (const s of loadMcpServers()) {
        if (!s.enabled || !Array.isArray(s.tools)) continue;
        for (const t of s.tools) {
          enabledMcpTools.push({ serverId: s.id, name: t.name, description: t.description || '' });
        }
      }
      return mcp.buildAgentSystemPrompt({
        studentName: stu.name,
        persona: stu.persona,
        nativeTools: mcp.NATIVE_DEVICE_TOOLS.filter((t) => t.id !== 'termux_shell' || sessionPrefs.termuxEnabled),
        mcpTools: enabledMcpTools,
      });
    }

    runBtn.onclick = async () => {
      const q = inpEl.value.trim();
      if (!q) return;
      inpEl.value = '';
      appendAgentMsg(`<div class="mmt-card-inline" style="background:rgba(229,109,132,.1);"><strong>老师：</strong>${escHtml(q)}</div>`);
      convo.push({ role: 'user', content: q });
      runBtn.disabled = true;
      runBtn.textContent = '规划中…';
      try {
        const res = await invokeCompletion([{ role: 'system', content: buildCurrentSysPrompt() }, ...convo.slice(-10)], { temperature: 0.55 });
        const parsed = mcp.parseAgentProposal(res.text);
        if (parsed.preambleText) {
          appendAgentMsg(`<div class="mmt-card-inline"><strong>${escHtml(stu.name)}：</strong><div style="white-space:pre-wrap;margin-top:4px;">${escHtml(parsed.preambleText)}</div></div>`);
        }
        convo.push({ role: 'assistant', content: res.text });
        if (parsed.hasTool && parsed.proposal) {
          await processToolProposal(parsed.proposal);
        }
      } catch (e) {
        appendAgentMsg(`<div class="mmt-card-inline" style="color:#dc3545;">代理执行失败：${escHtml(e?.message || e)}</div>`);
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = '发送任务';
      }
    };
  }

  function registerHandlers() {
    const ui = getUI();
    if (!ui || typeof ui.registerToolHandler !== 'function') return false;
    ui.registerToolHandler('dictation', openDictationModal);
    ui.registerToolHandler('voice_chat', openVoiceCallModal);
    ui.registerToolHandler('live_camera', openLiveCameraModal);
    ui.registerToolHandler('tts_read', openTtsReaderModal);
    ui.registerToolHandler('smart_agent', openSmartAgentModal);
    return true;
  }

  if (!registerHandlers()) {
    let tries = 0;
    const t = setInterval(() => {
      if (registerHandlers() || ++tries > 30) clearInterval(t);
    }, 150);
  }

  window.mmtAgentPhase2UI = {
    openDictationModal,
    openVoiceCallModal,
    openLiveCameraModal,
    openTtsReaderModal,
    openSmartAgentModal,
    getSessionPrefs: () => ({ ...sessionPrefs }),
  };
})();
