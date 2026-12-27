/*!
 * ForJiang · MomoTalk Agent Phase 2 Pure Core
 * - Full-Duplex Voice Call State Machine & Barge-In Epoch Cancel
 * - Adaptive Energy VAD & Interrupt Detector
 * - Bilingual Sentence Splitter for Low-Latency TTS Streaming
 * - Live Camera Visual Delta + Text Anti-Repeat Engine
 *
 * Browser + Node UMD pure module (GPL-3.0-or-later, clean-room implementation)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtAgentPhase2 = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Splits mixed CJK / English prose into speakable sentence chunks for streaming TTS
   * so interruption can halt cleanly between sentences without awkward mid-number breaks.
   */
  function splitIntoSpeakableSentences(text, opts = {}) {
    const raw = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!raw) return [];
    const minLen = Number(opts.minLen) > 0 ? Number(opts.minLen) : 6;
    const parts = [];
    let buf = '';

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      const next = raw[i + 1] || '';
      const prev = i > 0 ? raw[i - 1] : '';

      if (ch === '\n') {
        if (buf.trim()) parts.push(buf.trim());
        buf = '';
        continue;
      }

      buf += ch;
      const isCjkTerm = ch === '。' || ch === '！' || ch === '？' || ch === '；';
      const isAsciiTerm = (ch === '!' || ch === '?' || ch === ';') ||
        (ch === '.' && !(/\d/.test(prev) && /\d/.test(next)) && (!next || /\s/.test(next)));

      if ((isCjkTerm || isAsciiTerm) && buf.trim().length >= minLen) {
        parts.push(buf.trim());
        buf = '';
      }
    }
    if (buf.trim()) {
      if (parts.length && buf.trim().length < minLen && parts[parts.length - 1].length < 48) {
        parts[parts.length - 1] += ' ' + buf.trim();
      } else {
        parts.push(buf.trim());
      }
    }
    return parts;
  }

  /**
   * Adaptive energy VAD with continuous-onset hysteresis and separate barge-in threshold
   * to prevent speaker bleed/echo from falsely interrupting the student voice.
   */
  function createVadDetector(opts = {}) {
    const minRms = Number.isFinite(Number(opts.minRms)) ? Number(opts.minRms) : 0.028;
    const bargeInRms = Number.isFinite(Number(opts.bargeInRms)) ? Number(opts.bargeInRms) : 0.045;
    const noiseMultiplier = Number.isFinite(Number(opts.noiseMultiplier)) ? Number(opts.noiseMultiplier) : 2.6;
    const onsetMs = Number.isFinite(Number(opts.onsetMs)) ? Number(opts.onsetMs) : 180;
    const silenceMs = Number.isFinite(Number(opts.silenceMs)) ? Number(opts.silenceMs) : 950;

    let noiseFloor = 0.008;
    let speakingActive = false;
    let voiceStartMs = null;
    let lastVoiceMs = 0;

    function reset() {
      speakingActive = false;
      voiceStartMs = null;
      lastVoiceMs = 0;
    }

    function feedFrame(rmsInput, nowMsInput, isAssistantSpeaking) {
      const rms = Math.max(0, Number(rmsInput) || 0);
      const nowMs = Number.isFinite(Number(nowMsInput)) ? Number(nowMsInput) : Date.now();
      const baseThresh = Math.max(isAssistantSpeaking ? bargeInRms : minRms, noiseFloor * noiseMultiplier);

      if (rms >= baseThresh) {
        lastVoiceMs = nowMs;
        if (voiceStartMs === null) voiceStartMs = nowMs;
        if (!speakingActive && (nowMs - voiceStartMs >= onsetMs)) {
          speakingActive = true;
          return {
            event: isAssistantSpeaking ? 'barge_in' : 'speech_start',
            rms,
            threshold: baseThresh,
            noiseFloor,
          };
        }
        return { event: 'none', rms, threshold: baseThresh, noiseFloor, speakingActive };
      }

      voiceStartMs = null;
      if (!speakingActive && !isAssistantSpeaking) {
        noiseFloor = noiseFloor * 0.92 + rms * 0.08;
      }
      if (speakingActive && (nowMs - lastVoiceMs >= silenceMs)) {
        speakingActive = false;
        return { event: 'speech_end', rms, threshold: baseThresh, noiseFloor };
      }
      return { event: 'none', rms, threshold: baseThresh, noiseFloor, speakingActive };
    }

    return {
      feedFrame,
      reset,
      getState: () => ({ noiseFloor, speakingActive }),
    };
  }

  /**
   * Full-duplex Voice Call finite state machine with monotonic turnEpoch cancellation.
   * Ensures barge-in halts TTS + in-flight LLM immediately and stale turns never leak audio.
   */
  function createVoiceCallController(hooks = {}) {
    let state = 'idle'; // 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted'
    let turnEpoch = 0;
    const onStateChange = typeof hooks.onStateChange === 'function' ? hooks.onStateChange : () => {};
    const onCancelTts = typeof hooks.onCancelTts === 'function' ? hooks.onCancelTts : () => {};
    const onCancelLlm = typeof hooks.onCancelLlm === 'function' ? hooks.onCancelLlm : () => {};

    function setState(next, extra) {
      state = next;
      onStateChange({ state, epoch: turnEpoch, ...(extra || {}) });
    }

    function startCall() {
      turnEpoch += 1;
      setState('listening', { reason: 'call_started' });
      return turnEpoch;
    }

    function hangup() {
      turnEpoch += 1;
      try { onCancelTts(); } catch {}
      try { onCancelLlm(); } catch {}
      setState('idle', { reason: 'hangup' });
      return turnEpoch;
    }

    function isEpochCurrent(epoch) {
      return epoch === turnEpoch && state !== 'idle';
    }

    function bargeIn(reason = 'user_barge_in') {
      if (state !== 'speaking' && state !== 'thinking') return false;
      turnEpoch += 1;
      try { onCancelTts(); } catch {}
      try { onCancelLlm(); } catch {}
      setState('interrupted', { reason });
      setState('listening', { reason: 'resumed_after_barge_in' });
      return true;
    }

    async function submitUtterance(userText) {
      const clean = String(userText || '').trim();
      if (!clean) return { ok: false, skipped: true };
      if (state === 'speaking' || state === 'thinking') {
        bargeIn('new_utterance_barge_in');
      } else if (state === 'idle') {
        startCall();
      }

      turnEpoch += 1;
      const myEpoch = turnEpoch;
      setState('thinking', { userText: clean });

      const thinkFn = typeof hooks.onThink === 'function' ? hooks.onThink : async () => clean;
      let replyText = '';
      try {
        replyText = String((await thinkFn(clean, myEpoch)) || '').trim();
      } catch (err) {
        if (!isEpochCurrent(myEpoch)) return { ok: false, aborted: true, epoch: myEpoch };
        setState('listening', { reason: 'think_error', error: String(err && err.message || err) });
        throw err;
      }

      if (!isEpochCurrent(myEpoch) || !replyText) {
        if (isEpochCurrent(myEpoch)) setState('listening', { reason: 'empty_reply' });
        return { ok: false, aborted: !isEpochCurrent(myEpoch), epoch: myEpoch };
      }

      const sentences = splitIntoSpeakableSentences(replyText);
      setState('speaking', { replyText, sentencesCount: sentences.length });

      const speakFn = typeof hooks.onSpeakSentence === 'function' ? hooks.onSpeakSentence : async () => {};
      for (let i = 0; i < sentences.length; i++) {
        if (!isEpochCurrent(myEpoch)) {
          return { ok: false, interrupted: true, spokenCount: i, epoch: myEpoch, replyText };
        }
        await speakFn(sentences[i], i, myEpoch);
        if (!isEpochCurrent(myEpoch)) {
          return { ok: false, interrupted: true, spokenCount: i + 1, epoch: myEpoch, replyText };
        }
      }

      if (isEpochCurrent(myEpoch)) {
        setState('listening', { reason: 'turn_complete' });
      }
      return { ok: true, interrupted: false, spokenCount: sentences.length, epoch: myEpoch, replyText };
    }

    return {
      startCall,
      hangup,
      bargeIn,
      submitUtterance,
      isEpochCurrent,
      getState: () => state,
      getEpoch: () => turnEpoch,
    };
  }

  /**
   * Downsamples an RGBA buffer into a cols x rows Rec.601 luma grid (values in [0, 255]).
   */
  function computeLumaGrid(rgba, width, height, cols = 4, rows = 4) {
    const w = Math.max(1, Math.floor(Number(width) || 0));
    const h = Math.max(1, Math.floor(Number(height) || 0));
    const c = Math.max(1, Math.min(32, Math.floor(Number(cols) || 4)));
    const r = Math.max(1, Math.min(32, Math.floor(Number(rows) || 4)));
    if (!rgba || rgba.length < w * h * 4) return null;
    const grid = new Array(c * r);
    for (let gy = 0; gy < r; gy++) {
      const y0 = Math.floor((gy * h) / r);
      const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / r));
      for (let gx = 0; gx < c; gx++) {
        const x0 = Math.floor((gx * w) / c);
        const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / c));
        let sum = 0;
        let count = 0;
        for (let y = y0; y < y1; y++) {
          const rowOff = y * w * 4;
          for (let x = x0; x < x1; x++) {
            const idx = rowOff + x * 4;
            sum += rgba[idx] * 0.299 + rgba[idx + 1] * 0.587 + rgba[idx + 2] * 0.114;
            count += 1;
          }
        }
        grid[gy * c + gx] = count > 0 ? Math.round(sum / count) : 0;
      }
    }
    return grid;
  }

  /**
   * Computes normalized Mean Absolute Difference (0..1) between two equal-length grayscale pixel grids.
   */
  function computeLumaDeltaScore(prevGrid, curGrid) {
    if (!curGrid || !curGrid.length) return 1;
    if (!prevGrid || prevGrid.length !== curGrid.length) return 1;
    let sum = 0;
    for (let i = 0; i < curGrid.length; i++) {
      sum += Math.abs((Number(curGrid[i]) || 0) - (Number(prevGrid[i]) || 0));
    }
    return sum / (curGrid.length * 255);
  }

  /**
   * Extracts normalized CJK bigrams + Latin/numeric tokens for fast semantic near-duplicate detection.
   */
  function tokenizeForDedup(text) {
    const clean = String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\u4e00-\u9fff\u3040-\u30ff]+/gu, ' ')
      .trim();
    const tokens = new Set();
    if (!clean) return tokens;

    for (const part of clean.split(/\s+/)) {
      if (!part) continue;
      if (/^[\u4e00-\u9fff\u3040-\u30ff]+$/.test(part)) {
        if (part.length === 1) tokens.add(part);
        for (let i = 0; i < part.length - 1; i++) {
          tokens.add(part.slice(i, i + 2));
        }
      } else {
        // Mixed strings: extract alphanumeric runs + CJK bigrams cleanly
        const asciiWords = part.match(/[a-z0-9]+/g) || [];
        for (const w of asciiWords) tokens.add(w);
        const cjk = part.replace(/[a-z0-9]/g, '');
        if (cjk.length === 1) tokens.add(cjk);
        for (let i = 0; i < cjk.length - 1; i++) {
          tokens.add(cjk.slice(i, i + 2));
        }
      }
    }
    return tokens;
  }

  function tokenJaccardSimilarity(a, b) {
    const sa = a instanceof Set ? a : tokenizeForDedup(a);
    const sb = b instanceof Set ? b : tokenizeForDedup(b);
    if (!sa.size || !sb.size) return 0;
    let inter = 0;
    for (const item of sa) {
      if (sb.has(item)) inter++;
    }
    const union = sa.size + sb.size - inter;
    return union > 0 ? inter / union : 0;
  }

  function isNoChangeSentinel(text) {
    const norm = String(text || '').trim().toLowerCase();
    if (!norm) return true;
    if (/\[no[_\s-]?change\]/i.test(norm)) return true;
    const stripped = norm.replace(/[\s。！？!.,，:：'"“”‘’]/g, '');
    return (
      stripped === '无变化' ||
      stripped === '没有变化' ||
      stripped === '画面无变化' ||
      stripped === '画面无明显变化' ||
      stripped === '画面没有明显变化' ||
      stripped === '画面没有变化' ||
      stripped === 'nochange' ||
      stripped === 'nothingchanged'
    );
  }

  function isNearDuplicateObservation(candidate, recentObservations, threshold = 0.58) {
    if (isNoChangeSentinel(candidate)) {
      return { duplicate: true, reason: 'no_change_sentinel', maxSimilarity: 1 };
    }
    const candTokens = tokenizeForDedup(candidate);
    if (!candTokens.size) {
      return { duplicate: true, reason: 'empty_tokens', maxSimilarity: 1 };
    }
    let maxSim = 0;
    for (const prev of (Array.isArray(recentObservations) ? recentObservations : [])) {
      const sim = tokenJaccardSimilarity(candTokens, prev);
      if (sim > maxSim) maxSim = sim;
      if (sim >= threshold) {
        return { duplicate: true, reason: 'near_duplicate_text', maxSimilarity: maxSim };
      }
    }
    return { duplicate: false, reason: 'novel', maxSimilarity: maxSim };
  }

  /**
   * Two-stage Live Camera Anti-Repeat Engine:
   * 1) Pre-inference visual delta gate on 16x16 luma grid (bypassed only on explicit user question / forceNow)
   * 2) Post-inference [NO_CHANGE] + Jaccard near-duplicate suppression against sliding observation window
   */
  function createCameraAntiRepeatGuard(opts = {}) {
    const diffThreshold = Number.isFinite(Number(opts.diffThreshold)) ? Number(opts.diffThreshold) : 0.065;
    const dupThreshold = Number.isFinite(Number(opts.dupThreshold)) ? Number(opts.dupThreshold) : 0.58;
    const maxHistory = Number(opts.maxHistory) > 0 ? Number(opts.maxHistory) : 6;

    let lastGrid = null;
    let pendingGrid = null;
    const recentObservations = [];
    let skippedVisualCount = 0;
    let skippedDupCount = 0;

    function shouldAnalyzeFrame({ lumaGrid, userQuestion, forceNow } = {}) {
      const hasQuestion = Boolean(String(userQuestion || '').trim());
      const score = computeLumaDeltaScore(lastGrid, lumaGrid);
      if (forceNow || hasQuestion) {
        pendingGrid = lumaGrid ? Array.from(lumaGrid) : null;
        return { analyze: true, diffScore: score, reason: hasQuestion ? 'user_question' : 'forced' };
      }
      if (!lastGrid) {
        pendingGrid = lumaGrid ? Array.from(lumaGrid) : null;
        return { analyze: true, diffScore: 1, reason: 'initial_frame' };
      }
      if (score < diffThreshold) {
        skippedVisualCount += 1;
        return { analyze: false, diffScore: score, reason: 'visual_unchanged' };
      }
      pendingGrid = lumaGrid ? Array.from(lumaGrid) : null;
      return { analyze: true, diffScore: score, reason: 'visual_changed' };
    }

    function acceptObservation(rawText, { isDirectAnswer = false } = {}) {
      const clean = String(rawText || '').trim();
      if (!clean) {
        skippedDupCount += 1;
        return { accepted: false, text: '', reason: 'empty', similarity: 1 };
      }
      if (isNoChangeSentinel(clean)) {
        skippedDupCount += 1;
        if (pendingGrid) lastGrid = pendingGrid;
        pendingGrid = null;
        return { accepted: false, text: '', reason: 'no_change_sentinel', similarity: 1 };
      }

      if (!isDirectAnswer) {
        const dup = isNearDuplicateObservation(clean, recentObservations, dupThreshold);
        if (dup.duplicate) {
          skippedDupCount += 1;
          if (pendingGrid) lastGrid = pendingGrid;
          pendingGrid = null;
          return { accepted: false, text: '', reason: dup.reason, similarity: dup.maxSimilarity };
        }
      }

      if (pendingGrid) {
        lastGrid = pendingGrid;
        pendingGrid = null;
      }
      recentObservations.push(clean);
      while (recentObservations.length > maxHistory) recentObservations.shift();
      return { accepted: true, text: clean, reason: 'novel', similarity: 0 };
    }

    function buildPrompt({ studentName, persona, userQuestion } = {}) {
      const sName = String(studentName || '学生').trim();
      const q = String(userQuestion || '').trim();
      const base = String(persona || `你是「${sName}」，正在和老师视频通话。`).trim();
      const recentBlock = recentObservations.length
        ? `\n【刚才已经说过的观察（严禁复读相同内容）】\n- ${recentObservations.slice(-4).join('\n- ')}`
        : '';
      if (q) {
        return `${base}\n请以「${sName}」的口吻直接看图回答老师的问题（2~3 句简洁自然，不要重复上一轮说过的话）。${recentBlock}\n老师的问题：${q}`;
      }
      return `${base}\n你正在实时巡检老师面前的摄像头画面。${recentBlock}\n要求：如果画面与上面已观察内容相比**没有明显新变化或新动作**，请**只输出 [NO_CHANGE]**（不要编造也不要复读旧描述）；只有看到明确的新变化、新物体或新动作时，才用「${sName}」的语气简短告诉老师（1~2 句话）。`;
    }

    function reset() {
      lastGrid = null;
      pendingGrid = null;
      recentObservations.length = 0;
      skippedVisualCount = 0;
      skippedDupCount = 0;
    }

    return {
      shouldAnalyzeFrame,
      acceptObservation,
      buildPrompt,
      reset,
      getStats: () => ({
        skippedVisualCount,
        skippedDupCount,
        historyCount: recentObservations.length,
        recentObservations: recentObservations.slice(),
      }),
    };
  }

  return {
    splitIntoSpeakableSentences,
    createVadDetector,
    createVoiceCallController,
    computeLumaGrid,
    computeLumaDeltaScore,
    tokenizeForDedup,
    tokenJaccardSimilarity,
    isNoChangeSentinel,
    isNearDuplicateObservation,
    createCameraAntiRepeatGuard,
  };
});
