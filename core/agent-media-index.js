/**
 * MomoTalk Agent Phase 3 Resumable Media & Video Moment Indexer (UMD, zero Node built-ins).
 * Provides:
 *   1. extractColorAndMoodTags   - 12-bin HSV histogram + color/mood semantic tags
 *   2. createMediaIndex          - Persistent incremental library index with hybrid search
 *   3. createVideoIndexSession   - True Pause/Resume checkpointed video moment indexer
 *   4. clampTrimRange            - Safe video trim window validator [0, durationSec]
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    var phase2 = null;
    try {
      phase2 = require('./agent-phase2');
    } catch (_) {}
    module.exports = factory(phase2);
  } else {
    root.MmtAgentMediaIndex = factory(root.MmtAgentPhase2 || null);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (phase2) {
  'use strict';

  var HUE_TAGS = [
    ['红色', 'red'],
    ['橙色', 'orange'],
    ['黄色', 'yellow'],
    ['黄绿色', 'lime'],
    ['绿色', 'green'],
    ['青绿色', 'teal'],
    ['青色', 'cyan'],
    ['天蓝色', '蓝色', 'blue'],
    ['蓝色', 'blue'],
    ['紫色', 'purple'],
    ['粉色', '品红', 'pink'],
    ['红色', '玫瑰红', 'rose']
  ];

  function tokenizeText(text) {
    var raw = String(text || '').toLowerCase().trim();
    if (!raw) return [];
    var words = raw.split(/[^a-z0-9\u4e00-\u9fa5\u3040-\u30ff]+/).filter(Boolean);
    var out = Object.create(null);
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      out[w] = true;
      // Add CJK 2-char bigrams for all contiguous CJK runs (including mixed tokens like "3D教室" or "第1幕咖啡厅")
      var cjkRuns = w.match(/[\u4e00-\u9fa5]{2,}/g);
      if (cjkRuns) {
        for (var r = 0; r < cjkRuns.length; r++) {
          var run = cjkRuns[r];
          if (run.length >= 2) {
            out[run] = true;
            for (var c = 0; c + 1 < run.length; c++) {
              out[run.slice(c, c + 2)] = true;
            }
          }
        }
      }
    }
    return Object.keys(out);
  }

  function formatTimecode(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var rem = s % 60;
    var mm = m < 10 ? '0' + m : String(m);
    var ss = rem < 10 ? '0' + rem : String(rem);
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function parseQueryTimeSec(query) {
    var q = String(query || '').trim();
    var hms = q.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
    if (hms) {
      if (hms[3] !== undefined) {
        return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
      }
      return Number(hms[1]) * 60 + Number(hms[2]);
    }
    var secMatch = q.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|秒)/i);
    if (secMatch) return Number(secMatch[1]);
    return null;
  }

  function rgbToHsv(r, g, b) {
    var rn = r / 255;
    var gn = g / 255;
    var bn = b / 255;
    var max = Math.max(rn, gn, bn);
    var min = Math.min(rn, gn, bn);
    var d = max - min;
    var s = max === 0 ? 0 : d / max;
    var h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d) + (gn < bn ? 6 : 0);
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h /= 6;
    }
    return { h: h * 360, s: s, v: max };
  }

  /**
   * Analyze RGBA pixels to compute 12-bin HSV hue histogram plus Chinese/English mood/color tags.
   */
  function extractColorAndMoodTags(rgba, width, height) {
    var w = Math.max(1, Number(width) | 0);
    var h = Math.max(1, Number(height) | 0);
    var hueBins = new Array(12).fill(0);
    if (!rgba || rgba.length < w * h * 4) {
      return {
        hueBins: hueBins,
        brightness: 0,
        saturation: 0,
        warmth: 0,
        tags: [],
        dominantColor: 'neutral'
      };
    }

    // 2D grid sampling prevents power-of-2 column aliasing (e.g. 512px width with stride=128)
    var stepX = Math.max(1, Math.floor(w / 48));
    var stepY = Math.max(1, Math.floor(h / 48));
    var sampled = 0;
    var chromCount = 0;
    var sumLuma = 0;
    var sumSat = 0;
    var sumWarm = 0;
    var lumaMin = 1;
    var lumaMax = 0;
    var inv255 = 1 / 255;

    for (var sy = 0; sy < h; sy += stepY) {
      var rowOff = sy * w;
      for (var sx = 0; sx < w; sx += stepX) {
        var pi = (rowOff + sx) << 2;
        if (rgba[pi + 3] < 24) continue;
        var r = rgba[pi];
        var g = rgba[pi + 1];
        var b = rgba[pi + 2];
        var maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        var minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        var dC = maxC - minC;
        var hsvV = maxC * inv255;
        var hsvS = maxC === 0 ? 0 : dC / maxC;
        var luma = (0.299 * r + 0.587 * g + 0.114 * b) * inv255;
        sampled += 1;
        sumLuma += luma;
        sumSat += hsvS;
        sumWarm += (r - b) * inv255;
        if (luma < lumaMin) lumaMin = luma;
        if (luma > lumaMax) lumaMax = luma;
        if (hsvS >= 0.14 && hsvV >= 0.12 && dC > 0) {
          var hue6;
          if (maxC === r) hue6 = ((g - b) / dC) + (g < b ? 6 : 0);
          else if (maxC === g) hue6 = (b - r) / dC + 2;
          else hue6 = (r - g) / dC + 4;
          var bin = Math.floor(hue6 * 2);
          if (bin < 0) bin = 0;
          else if (bin > 11) bin = 11;
          hueBins[bin] += 1;
          chromCount += 1;
        }
      }
    }

    if (sampled === 0) {
      return {
        hueBins: hueBins,
        brightness: 0,
        saturation: 0,
        warmth: 0,
        tags: ['透明', 'transparent'],
        dominantColor: 'transparent'
      };
    }

    var avgLuma = sumLuma / sampled;
    var avgSat = sumSat / sampled;
    var avgWarm = sumWarm / sampled;
    var contrast = lumaMax - lumaMin;

    var tags = [];
    var topBin = 0;
    var topVal = 0;
    for (var k = 0; k < 12; k++) {
      if (chromCount > 0) {
        hueBins[k] = Number((hueBins[k] / chromCount).toFixed(4));
      }
      if (hueBins[k] > topVal) {
        topVal = hueBins[k];
        topBin = k;
      }
    }

    var dominantColor = 'neutral';
    if (chromCount > sampled * 0.12 && topVal >= 0.18) {
      var pair = HUE_TAGS[topBin];
      for (var pIdx = 0; pIdx < pair.length; pIdx++) tags.push(pair[pIdx]);
      dominantColor = pair[pair.length - 1];
    }
    // Also capture secondary prominent hue if >= 22%
    for (var k2 = 0; k2 < 12; k2++) {
      if (k2 !== topBin && hueBins[k2] >= 0.22) {
        var pair2 = HUE_TAGS[k2];
        for (var p2 = 0; p2 < pair2.length; p2++) tags.push(pair2[p2]);
      }
    }

    if (avgLuma >= 0.72) tags.push('明亮', '白色', 'bright', 'light');
    else if (avgLuma <= 0.26) tags.push('暗调', '夜景', 'dark', 'night');
    else tags.push('自然光', 'balanced');

    if (avgSat >= 0.48) tags.push('鲜艳', '高饱和', 'vivid');
    else if (avgSat <= 0.16) tags.push('黑白', '素雅', 'minimal', 'neutral');
    else tags.push('柔和', 'soft');

    if (avgWarm >= 0.12) tags.push('暖色调', 'warm');
    else if (avgWarm <= -0.12) tags.push('冷色调', 'cool');

    if (contrast >= 0.65) tags.push('高对比', 'high-contrast');

    // Deduplicate tags while preserving order
    var seen = Object.create(null);
    var uniqTags = [];
    for (var t = 0; t < tags.length; t++) {
      if (!seen[tags[t]]) {
        seen[tags[t]] = true;
        uniqTags.push(tags[t]);
      }
    }

    return {
      hueBins: hueBins,
      brightness: Number(avgLuma.toFixed(3)),
      saturation: Number(avgSat.toFixed(3)),
      warmth: Number(avgWarm.toFixed(3)),
      tags: uniqTags,
      dominantColor: dominantColor
    };
  }

  function scoreLexicalMatch(queryTokens, docTokens, rawQuery, rawDocText, querySet, docSetIn) {
    if (queryTokens.length === 0) return 0;
    var docSet = docSetIn instanceof Set ? docSetIn : new Set(docTokens);
    var hits = 0;
    for (var j = 0; j < queryTokens.length; j++) {
      if (docSet.has(queryTokens[j])) hits += 1;
    }
    var score = hits / queryTokens.length;
    if (rawQuery && rawDocText && rawDocText.indexOf(rawQuery) !== -1) {
      score += 0.5;
    }
    if (phase2 && typeof phase2.tokenJaccardSimilarity === 'function') {
      var qSet = querySet instanceof Set ? querySet : new Set(queryTokens);
      score += phase2.tokenJaccardSimilarity(qSet, docSet) * 0.35;
    }
    return score;
  }

  /**
   * Persistent incremental media library index supporting Pause / Resume cursor + hybrid search.
   */
  function createMediaIndex(initialState) {
    var itemsById = Object.create(null);
    var cursorIndex = 0;
    var paused = false;

    function normalizeItem(raw) {
      var it = raw || {};
      var id = String(it.id || it.url || ('m-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)));
      var tags = Array.isArray(it.tags) ? it.tags.map(String) : [];
      var colorTags = Array.isArray(it.colorTags) ? it.colorTags.map(String) : [];
      var moodTags = Array.isArray(it.moodTags) ? it.moodTags.map(String) : [];
      var summary = String(it.summary || '');
      var name = String(it.name || '');
      var timecode = it.timecode ? String(it.timecode) : (typeof it.timestampSec === 'number' ? formatTimecode(it.timestampSec) : '');
      var combinedText = [name, summary, timecode]
        .concat(tags, colorTags, moodTags)
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return {
        id: id,
        type: it.type === 'video' ? 'video' : 'image',
        name: name,
        url: String(it.url || ''),
        summary: summary,
        tags: tags,
        colorTags: colorTags,
        moodTags: moodTags,
        hueBins: Array.isArray(it.hueBins) ? it.hueBins.slice(0, 12) : null,
        timestampSec: typeof it.timestampSec === 'number' ? it.timestampSec : null,
        durationSec: typeof it.durationSec === 'number' ? it.durationSec : null,
        timecode: timecode,
        updatedAt: Number(it.updatedAt || Date.now()),
        _searchText: combinedText,
        _tokens: tokenizeText(combinedText),
        _tokenSet: null
      };
    }

    function upsertItem(raw) {
      var norm = normalizeItem(raw);
      norm._tokenSet = new Set(norm._tokens);
      itemsById[norm.id] = norm;
      return norm;
    }

    function loadState(state) {
      itemsById = Object.create(null);
      if (!state) return;
      if (Array.isArray(state)) {
        for (var i = 0; i < state.length; i++) upsertItem(state[i]);
        return;
      }
      cursorIndex = Math.max(0, Number(state.cursorIndex || 0) | 0);
      paused = Boolean(state.paused);
      var arr = Array.isArray(state.items) ? state.items : [];
      for (var j = 0; j < arr.length; j++) upsertItem(arr[j]);
    }

    loadState(initialState);

    function listItems(typeFilter) {
      var out = [];
      var keys = Object.keys(itemsById);
      for (var i = 0; i < keys.length; i++) {
        var it = itemsById[keys[i]];
        if (typeFilter && it.type !== typeFilter) continue;
        out.push(it);
      }
      return out;
    }

    function search(query, opts) {
      var options = opts || {};
      var qRaw = String(query || '').trim().toLowerCase();
      var limit = Math.max(1, Math.min(200, Number(options.limit || 24)));
      var typeFilter = options.type || null;
      var qTokens = tokenizeText(qRaw);
      var qSet = new Set(qTokens);
      var qTime = parseQueryTimeSec(qRaw);
      var candidates = listItems(typeFilter);

      if (!qRaw) {
        return candidates
          .slice()
          .sort(function (a, b) {
            return b.updatedAt - a.updatedAt;
          })
          .slice(0, limit);
      }

      var scored = [];
      for (var i = 0; i < candidates.length; i++) {
        var item = candidates[i];
        var score = scoreLexicalMatch(qTokens, item._tokens, qRaw, item._searchText, qSet, item._tokenSet);
        if (qTime !== null && typeof item.timestampSec === 'number') {
          var dt = Math.abs(item.timestampSec - qTime);
          if (dt <= 10) score += Math.max(0.1, 1 - dt / 10);
        }
        if (score > 0) {
          scored.push({
            id: item.id,
            type: item.type,
            name: item.name,
            url: item.url,
            summary: item.summary,
            tags: item.tags,
            colorTags: item.colorTags,
            moodTags: item.moodTags,
            hueBins: item.hueBins,
            timestampSec: item.timestampSec,
            durationSec: item.durationSec,
            timecode: item.timecode,
            updatedAt: item.updatedAt,
            score: Number(score.toFixed(4))
          });
        }
      }

      scored.sort(function (a, b) {
        return b.score - a.score || b.updatedAt - a.updatedAt;
      });
      return scored.slice(0, limit);
    }

    function pause() {
      paused = true;
    }

    function resume() {
      paused = false;
    }

    function setCursorIndex(n) {
      cursorIndex = Math.max(0, Number(n || 0) | 0);
    }

    function toJSON() {
      return {
        version: 1,
        cursorIndex: cursorIndex,
        paused: paused,
        items: listItems().map(function (it) {
          return {
            id: it.id,
            type: it.type,
            name: it.name,
            url: it.url,
            summary: it.summary,
            tags: it.tags,
            colorTags: it.colorTags,
            moodTags: it.moodTags,
            hueBins: it.hueBins,
            timestampSec: it.timestampSec,
            durationSec: it.durationSec,
            timecode: it.timecode,
            updatedAt: it.updatedAt
          };
        })
      };
    }

    return {
      upsertItem: upsertItem,
      removeItem: function (id) {
        delete itemsById[String(id)];
      },
      size: function () {
        return Object.keys(itemsById).length;
      },
      listItems: listItems,
      search: search,
      pause: pause,
      resume: resume,
      isPaused: function () {
        return paused;
      },
      getCursorIndex: function () {
        return cursorIndex;
      },
      setCursorIndex: setCursorIndex,
      toJSON: toJSON,
      fromJSON: function (json) {
        loadState(json);
      }
    };
  }

  /**
   * True Pause/Resume checkpointed Video Moment Indexing session.
   * Preserves `nextTimestampSec` + `frames` so resuming continues cleanly with zero duplicate frames.
   */
  function createVideoIndexSession(meta, checkpoint) {
    var cp = checkpoint || {};
    var info = meta || {};
    var videoId = String(cp.videoId || info.videoId || ('vid-' + Date.now()));
    var name = String(cp.name || info.name || 'video.mp4');
    var url = String(cp.url || info.url || '');
    var durationSec = Math.max(0, Number(cp.durationSec !== undefined ? cp.durationSec : (info.durationSec || 0)));
    var stepSec = Math.max(0.25, Number(cp.stepSec !== undefined ? cp.stepSec : (info.stepSec || 1.5)));
    var nextTimestampSec = Math.max(0, Number(cp.nextTimestampSec !== undefined ? cp.nextTimestampSec : 0));
    var status = String(cp.status || 'idle');
    if (status === 'running') status = 'paused';
    var lastLumaGrid = Array.isArray(cp.lastLumaGrid) ? cp.lastLumaGrid.slice() : null;

    var frames = [];
    var seenTimestamps = Object.create(null);
    var frameSearchCache = new WeakMap();
    function getFrameSearchData(f) {
      var cached = frameSearchCache.get(f);
      if (cached) return cached;
      var docText = [f.summary, f.timecode].concat(f.tags || []).filter(Boolean).join(' ').toLowerCase();
      var docTokens = tokenizeText(docText);
      cached = { docText: docText, docTokens: docTokens, docSet: new Set(docTokens) };
      frameSearchCache.set(f, cached);
      return cached;
    }
    if (Array.isArray(cp.frames)) {
      for (var i = 0; i < cp.frames.length; i++) {
        var f = cp.frames[i];
        if (!f || typeof f.timestampSec !== 'number') continue;
        var key = f.timestampSec.toFixed(3);
        if (seenTimestamps[key]) continue;
        seenTimestamps[key] = true;
        frames.push(Object.assign({}, f));
      }
    }

    function pause() {
      if (status !== 'completed' && status !== 'cancelled') {
        status = 'paused';
      }
    }

    function resume() {
      if (status === 'paused') {
        status = 'idle';
      }
    }

    function cancel() {
      if (status !== 'completed') {
        status = 'cancelled';
      }
    }

    function getCheckpoint() {
      return {
        version: 1,
        videoId: videoId,
        name: name,
        url: url,
        durationSec: durationSec,
        stepSec: stepSec,
        nextTimestampSec: Number(nextTimestampSec.toFixed(3)),
        status: status,
        frames: frames.map(function (f) {
          return Object.assign({}, f);
        }),
        lastLumaGrid: lastLumaGrid ? lastLumaGrid.slice() : null
      };
    }

    function recordFrame(t, sample, delta) {
      var key = t.toFixed(3);
      if (seenTimestamps[key]) return null;
      seenTimestamps[key] = true;

      var colorInfo = null;
      if (sample.rgba && sample.width && sample.height) {
        colorInfo = extractColorAndMoodTags(sample.rgba, sample.width, sample.height);
      }
      var tags = Array.isArray(sample.tags) ? sample.tags.slice() : [];
      if (colorInfo && colorInfo.tags.length > 0) {
        tags = tags.concat(colorInfo.tags);
      }

      var frame = {
        id: videoId + '@' + key,
        timestampSec: t,
        timecode: formatTimecode(t),
        summary: String(sample.summary || ''),
        tags: tags,
        lumaDelta: delta === null ? null : Number(delta.toFixed(4)),
        thumbnailDataUrl: String(sample.thumbnailDataUrl || '')
      };
      frames.push(frame);
      return frame;
    }

    async function run(sampleFrameFn, onProgress) {
      if (typeof sampleFrameFn !== 'function') {
        throw new Error('createVideoIndexSession.run requires a sampleFrameFn(timestampSec)');
      }
      if (status === 'completed' || status === 'cancelled') {
        return getCheckpoint();
      }
      if (durationSec <= 0) {
        status = 'completed';
        return getCheckpoint();
      }

      status = 'running';
      while (status === 'running' && nextTimestampSec <= durationSec + 1e-6) {
        var t = Number(Math.min(durationSec, nextTimestampSec).toFixed(3));
        var tKey = t.toFixed(3);
        if (seenTimestamps[tKey]) {
          nextTimestampSec = Number((t + stepSec).toFixed(3));
          continue;
        }

        var sample = await sampleFrameFn(t);
        if (status === 'cancelled') {
          break;
        }
        // If sampleFrameFn returned null/undefined (caller aborted or paused before completing this frame),
        // keep nextTimestampSec at t so resuming retries t cleanly without gaps or duplicates.
        if (!sample) {
          if (status === 'running') status = 'paused';
          break;
        }

        var delta = null;
        var skippedStatic = false;
        if (
          Array.isArray(sample.lumaGrid) &&
          lastLumaGrid &&
          phase2 &&
          typeof phase2.computeLumaDeltaScore === 'function'
        ) {
          delta = phase2.computeLumaDeltaScore(lastLumaGrid, sample.lumaGrid);
          var minDelta = sample.minLumaDelta === undefined ? 0.015 : Number(sample.minLumaDelta);
          if (frames.length > 0 && delta < minDelta && !sample.forceKeep) {
            skippedStatic = true;
          }
        }
        if (Array.isArray(sample.lumaGrid)) {
          lastLumaGrid = sample.lumaGrid.slice();
        }

        var addedFrame = skippedStatic ? null : recordFrame(t, sample, delta);
        nextTimestampSec = Number((t + stepSec).toFixed(3));

        if (typeof onProgress === 'function') {
          onProgress({
            videoId: videoId,
            timestampSec: t,
            nextTimestampSec: nextTimestampSec,
            durationSec: durationSec,
            progress: Math.min(1, Number((nextTimestampSec / durationSec).toFixed(4))),
            frameCount: frames.length,
            skippedStatic: skippedStatic,
            frame: addedFrame,
            status: status
          });
        }

        if (t >= durationSec - 1e-6 || nextTimestampSec > durationSec + 1e-6) {
          if (status === 'running') status = 'completed';
          break;
        }
      }

      if (status === 'running' && nextTimestampSec > durationSec + 1e-6) {
        status = 'completed';
      }
      return getCheckpoint();
    }

    function searchMoments(query, topK) {
      var qRaw = String(query || '').trim().toLowerCase();
      var k = Math.max(1, Math.min(100, Number(topK || 8)));
      var qTokens = tokenizeText(qRaw);
      var qSet = new Set(qTokens);
      var qTime = parseQueryTimeSec(qRaw);

      if (!qRaw) {
        return frames.slice(0, k).map(function (f) {
          return Object.assign({}, f, {
            score: 1,
            suggestedStartSec: Math.max(0, Number((f.timestampSec - 2).toFixed(2))),
            suggestedEndSec: Math.min(durationSec || f.timestampSec + 3, Number((f.timestampSec + 3).toFixed(2)))
          });
        });
      }

      var scored = [];
      for (var i = 0; i < frames.length; i++) {
        var f = frames[i];
        var fd = getFrameSearchData(f);
        var score = scoreLexicalMatch(qTokens, fd.docTokens, qRaw, fd.docText, qSet, fd.docSet);
        if (qTime !== null) {
          var dt = Math.abs(f.timestampSec - qTime);
          if (dt <= Math.max(5, stepSec * 3)) {
            score += Math.max(0.15, 1.2 - dt / 10);
          }
        }
        if (score > 0) {
          scored.push(
            Object.assign({}, f, {
              score: Number(score.toFixed(4)),
              suggestedStartSec: Math.max(0, Number((f.timestampSec - 2).toFixed(2))),
              suggestedEndSec: Math.min(durationSec || f.timestampSec + 3, Number((f.timestampSec + 3).toFixed(2)))
            })
          );
        }
      }

      scored.sort(function (a, b) {
        return b.score - a.score || a.timestampSec - b.timestampSec;
      });
      return scored.slice(0, k);
    }

    return {
      videoId: videoId,
      pause: pause,
      resume: resume,
      cancel: cancel,
      getStatus: function () {
        return status;
      },
      getCheckpoint: getCheckpoint,
      getFrames: function () {
        return frames.slice();
      },
      run: run,
      searchMoments: searchMoments
    };
  }

  /**
   * Clamp and validate video trim bounds strictly inside [0, durationSec] with startSec < endSec.
   */
  function clampTrimRange(startSec, endSec, durationSec) {
    var dur = Number(durationSec);
    if (!Number.isFinite(dur) || dur <= 0) {
      throw new Error('clampTrimRange: durationSec must be positive');
    }
    var rawStart = Number(startSec);
    var rawEnd = Number(endSec);
    if (!Number.isFinite(rawStart)) rawStart = 0;
    if (!Number.isFinite(rawEnd)) rawEnd = dur;

    var start = Math.max(0, Math.min(dur, rawStart));
    var end = Math.max(0, Math.min(dur, rawEnd));
    if (end < start) {
      var tmp = start;
      start = end;
      end = tmp;
    }

    var minSpan = Math.min(dur, 0.25);
    if (end - start < minSpan) {
      if (start + minSpan <= dur) {
        end = start + minSpan;
      } else {
        start = Math.max(0, dur - minSpan);
        end = dur;
      }
    }

    start = Number(start.toFixed(3));
    end = Number(end.toFixed(3));
    return {
      startSec: start,
      endSec: end,
      durationSec: Number(dur.toFixed(3)),
      trimmedDurationSec: Number((end - start).toFixed(3))
    };
  }

  return {
    extractColorAndMoodTags: extractColorAndMoodTags,
    createMediaIndex: createMediaIndex,
    createVideoIndexSession: createVideoIndexSession,
    clampTrimRange: clampTrimRange,
    formatTimecode: formatTimecode,
    parseQueryTimeSec: parseQueryTimeSec
  };
});
