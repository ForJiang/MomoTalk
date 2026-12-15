/**
 * MomoTalk Agent Phase 3 Pure Image DSP Engine (UMD, zero external dependencies).
 * Provides:
 *   1. upscaleRgbaImage       - Separable Lanczos-3 resampling + luminance-weighted Unsharp Mask
 *   2. removeBackgroundRgba   - 4-edge border clustering + inward BFS flood-fill + soft alpha feathering
 *   3. inpaintRgbaWithMask    - BFS onion-peel init + damped 8-neighbor anisotropic harmonic relaxation
 *   4. buildCompareCardDescriptor - Canonical metadata for Before/After interactive chat cards
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtAgentPhase3 = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_MAX_UPSCALE_SIDE = 2048;

  function clampByte(v) {
    if (v <= 0) return 0;
    if (v >= 255) return 255;
    return v < 0 ? 0 : Math.round(v);
  }

  function clampNum(v, lo, hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }

  function assertImageBuffer(rgba, width, height, label) {
    var w = Number(width) | 0;
    var h = Number(height) | 0;
    if (w <= 0 || h <= 0) {
      throw new Error((label || 'image') + ': width and height must be positive integers');
    }
    if (!rgba || typeof rgba.length !== 'number' || rgba.length < w * h * 4) {
      throw new Error((label || 'image') + ': RGBA buffer shorter than width * height * 4');
    }
    return { width: w, height: h };
  }

  function sinc(x) {
    if (x === 0) return 1;
    var px = Math.PI * x;
    return Math.sin(px) / px;
  }

  function lanczos3Kernel(x) {
    var ax = x < 0 ? -x : x;
    if (ax >= 3) return 0;
    if (ax < 1e-6) return 1;
    return sinc(x) * sinc(x / 3);
  }

  /**
   * Precompute separable Lanczos-3 tap tables for 1D resampling from srcLen -> dstLen.
   */
  function buildLanczosTables(srcLen, dstLen) {
    var ratio = srcLen / dstLen;
    var support = ratio > 1 ? 3 * ratio : 3;
    var filterScale = ratio > 1 ? 1 / ratio : 1;
    var maxTaps = Math.ceil(support * 2) + 2;
    var starts = new Int32Array(dstLen);
    var counts = new Uint8Array(dstLen);
    var weights = new Float32Array(dstLen * maxTaps);

    for (var i = 0; i < dstLen; i++) {
      var center = (i + 0.5) * ratio - 0.5;
      var left = Math.ceil(center - support);
      var right = Math.floor(center + support);
      if (right < left) {
        left = Math.round(center);
        right = left;
      }
      var count = right - left + 1;
      if (count > maxTaps) {
        count = maxTaps;
      }
      starts[i] = left;
      counts[i] = count;

      var sum = 0;
      var base = i * maxTaps;
      for (var t = 0; t < count; t++) {
        var sx = left + t;
        var w = lanczos3Kernel((center - sx) * filterScale);
        weights[base + t] = w;
        sum += w;
      }
      if (Math.abs(sum) > 1e-6) {
        var inv = 1 / sum;
        for (var k = 0; k < count; k++) {
          weights[base + k] *= inv;
        }
      } else {
        weights[base] = 1;
        counts[i] = 1;
        starts[i] = clampNum(Math.round(center), 0, srcLen - 1);
      }
    }

    return {
      starts: starts,
      counts: counts,
      weights: weights,
      maxTaps: maxTaps
    };
  }

  /**
   * 2x / 4x image super-resolution via separable Lanczos-3 + luminance Unsharp Mask.
   * Caps maximum output dimension at options.maxSide (default 2048px).
   */
  function upscaleRgbaImage(srcRgba, width, height, opts) {
    var dims = assertImageBuffer(srcRgba, width, height, 'upscaleRgbaImage');
    var sw = dims.width;
    var sh = dims.height;
    var options = opts || {};
    var reqScale = clampNum(Number(options.scale || 2) || 2, 1, 4);
    var sharpen = options.sharpen === undefined ? 0.35 : clampNum(Number(options.sharpen) || 0, 0, 1.5);
    var maxSide = clampNum(Math.floor(Number(options.maxSide || DEFAULT_MAX_UPSCALE_SIDE)), 64, 4096);

    var dw = Math.max(1, Math.round(sw * reqScale));
    var dh = Math.max(1, Math.round(sh * reqScale));
    if (dw > maxSide || dh > maxSide) {
      var capScale = maxSide / Math.max(dw, dh);
      dw = Math.max(1, Math.round(dw * capScale));
      dh = Math.max(1, Math.round(dh * capScale));
    }

    var xTbl = buildLanczosTables(sw, dw);
    var yTbl = buildLanczosTables(sh, dh);
    var temp = new Float32Array(dw * sh * 4);

    // Horizontal pass: sw x sh -> dw x sh
    for (var y = 0; y < sh; y++) {
      var srcRowOff = y * sw * 4;
      var dstRowOff = y * dw * 4;
      for (var dx = 0; dx < dw; dx++) {
        var left = xTbl.starts[dx];
        var cnt = xTbl.counts[dx];
        var wBase = dx * xTbl.maxTaps;
        var r = 0;
        var g = 0;
        var b = 0;
        var a = 0;
        for (var t = 0; t < cnt; t++) {
          var sx = left + t;
          if (sx < 0) sx = 0;
          else if (sx >= sw) sx = sw - 1;
          var w = xTbl.weights[wBase + t];
          var si = srcRowOff + sx * 4;
          r += srcRgba[si] * w;
          g += srcRgba[si + 1] * w;
          b += srcRgba[si + 2] * w;
          a += srcRgba[si + 3] * w;
        }
        var di = dstRowOff + dx * 4;
        temp[di] = r;
        temp[di + 1] = g;
        temp[di + 2] = b;
        temp[di + 3] = a;
      }
    }

    // Vertical pass: dw x sh -> dw x dh
    var out = new Uint8ClampedArray(dw * dh * 4);
    for (var dy = 0; dy < dh; dy++) {
      var top = yTbl.starts[dy];
      var vCnt = yTbl.counts[dy];
      var vwBase = dy * yTbl.maxTaps;
      var outRow = dy * dw * 4;
      for (var x = 0; x < dw; x++) {
        var vr = 0;
        var vg = 0;
        var vb = 0;
        var va = 0;
        for (var vt = 0; vt < vCnt; vt++) {
          var sy = top + vt;
          if (sy < 0) sy = 0;
          else if (sy >= sh) sy = sh - 1;
          var vw = yTbl.weights[vwBase + vt];
          var ti = (sy * dw + x) * 4;
          vr += temp[ti] * vw;
          vg += temp[ti + 1] * vw;
          vb += temp[ti + 2] * vw;
          va += temp[ti + 3] * vw;
        }
        var oi = outRow + x * 4;
        out[oi] = clampByte(vr);
        out[oi + 1] = clampByte(vg);
        out[oi + 2] = clampByte(vb);
        out[oi + 3] = clampByte(va);
      }
    }

    // Luminance-weighted Unsharp Mask (3x3 Gaussian blur on Rec.601 Y)
    if (sharpen > 0 && dw >= 3 && dh >= 3) {
      var total = dw * dh;
      var luma = new Float32Array(total);
      for (var p = 0; p < total; p++) {
        var idx = p * 4;
        luma[p] = 0.299 * out[idx] + 0.587 * out[idx + 1] + 0.114 * out[idx + 2];
      }
      var sharpCopy = new Uint8ClampedArray(out);
      for (var py = 1; py < dh - 1; py++) {
        var rPrev = (py - 1) * dw;
        var rCur = py * dw;
        var rNext = (py + 1) * dw;
        for (var px = 1; px < dw - 1; px++) {
          var center = rCur + px;
          var blur = (
            luma[rPrev + px - 1] + 2 * luma[rPrev + px] + luma[rPrev + px + 1] +
            2 * luma[rCur + px - 1] + 4 * luma[center] + 2 * luma[rCur + px + 1] +
            luma[rNext + px - 1] + 2 * luma[rNext + px] + luma[rNext + px + 1]
          ) * 0.0625;
          var delta = (luma[center] - blur) * sharpen;
          var oi2 = center * 4;
          out[oi2] = clampByte(sharpCopy[oi2] + delta);
          out[oi2 + 1] = clampByte(sharpCopy[oi2 + 1] + delta);
          out[oi2 + 2] = clampByte(sharpCopy[oi2 + 2] + delta);
        }
      }
    }

    return {
      rgba: out,
      width: dw,
      height: dh,
      scaleApplied: Number((dw / sw).toFixed(3))
    };
  }

  /**
   * Scaled perceptual redmean RGB Euclidean distance in [0, ~255].
   */
  function perceptualColorDistance(r1, g1, b1, r2, g2, b2) {
    var rMean = (r1 + r2) * 0.5;
    var dr = r1 - r2;
    var dg = g1 - g2;
    var db = b1 - b2;
    var wR = 2 + rMean / 256;
    var wG = 4;
    var wB = 2 + (255 - rMean) / 256;
    return Math.sqrt(wR * dr * dr + wG * dg * dg + wB * db * db) / 3;
  }

  /**
   * Extract dominant border background color centroids by quantizing the 4 edges.
   */
  function extractBorderClusters(rgba, width, height, maxClusters) {
    var bins = Object.create(null);
    var totalBorder = 0;

    function addSample(px, py) {
      var idx = (py * width + px) * 4;
      var a = rgba[idx + 3];
      if (a < 32) return;
      var r = rgba[idx];
      var g = rgba[idx + 1];
      var b = rgba[idx + 2];
      var key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      var entry = bins[key];
      if (!entry) {
        entry = { sumR: 0, sumG: 0, sumB: 0, count: 0 };
        bins[key] = entry;
      }
      entry.sumR += r;
      entry.sumG += g;
      entry.sumB += b;
      entry.count += 1;
      totalBorder += 1;
    }

    for (var x = 0; x < width; x++) {
      addSample(x, 0);
      if (height > 1) addSample(x, height - 1);
    }
    for (var y = 1; y < height - 1; y++) {
      addSample(0, y);
      if (width > 1) addSample(width - 1, y);
    }

    var sorted = Object.keys(bins)
      .map(function (k) {
        var e = bins[k];
        return {
          r: e.sumR / e.count,
          g: e.sumG / e.count,
          b: e.sumB / e.count,
          count: e.count
        };
      })
      .sort(function (a, b) {
        return b.count - a.count;
      });

    var limit = maxClusters || 4;
    var minShare = Math.max(1, Math.floor(totalBorder * 0.04));
    var clusters = [];
    for (var i = 0; i < sorted.length && clusters.length < limit; i++) {
      if (i > 0 && sorted[i].count < minShare) break;
      var cand = sorted[i];
      var merged = false;
      for (var c = 0; c < clusters.length; c++) {
        if (perceptualColorDistance(cand.r, cand.g, cand.b, clusters[c].r, clusters[c].g, clusters[c].b) < 12) {
          var tot = clusters[c].count + cand.count;
          clusters[c].r = (clusters[c].r * clusters[c].count + cand.r * cand.count) / tot;
          clusters[c].g = (clusters[c].g * clusters[c].count + cand.g * cand.count) / tot;
          clusters[c].b = (clusters[c].b * clusters[c].count + cand.b * cand.count) / tot;
          clusters[c].count = tot;
          merged = true;
          break;
        }
      }
      if (!merged) {
        clusters.push(cand);
      }
    }

    if (clusters.length === 0) {
      clusters.push({ r: rgba[0], g: rgba[1], b: rgba[2], count: 1 });
    }
    return clusters;
  }

  function minDistToClusters(r, g, b, clusters) {
    var best = Infinity;
    for (var i = 0; i < clusters.length; i++) {
      var d = perceptualColorDistance(r, g, b, clusters[i].r, clusters[i].g, clusters[i].b);
      if (d < best) best = d;
    }
    return best;
  }

  /**
   * Edge-aware background removal:
   * 1. Cluster 4-edge border colors.
   * 2. Flood-fill inward via BFS from borders so interior regions remain untouched.
   * 3. Apply distance-based soft alpha feathering + edge de-fringing along the cutout boundary.
   */
  function removeBackgroundRgba(srcRgba, width, height, opts) {
    var dims = assertImageBuffer(srcRgba, width, height, 'removeBackgroundRgba');
    var w = dims.width;
    var h = dims.height;
    var options = opts || {};
    var tolerance = clampNum(Number(options.tolerance === undefined ? 38 : options.tolerance), 4, 200);
    var featherPx = clampNum(Math.round(Number(options.featherPx === undefined ? 2 : options.featherPx)), 0, 8);

    var clusters = extractBorderClusters(srcRgba, w, h, 4);
    var total = w * h;
    var bgMask = new Uint8Array(total);
    var visited = new Uint8Array(total);
    var queue = new Int32Array(total);
    var head = 0;
    var tail = 0;

    function trySeedBorder(px, py) {
      var idx = py * w + px;
      if (visited[idx]) return;
      visited[idx] = 1;
      var pi = idx * 4;
      if (srcRgba[pi + 3] < 24 || minDistToClusters(srcRgba[pi], srcRgba[pi + 1], srcRgba[pi + 2], clusters) <= tolerance) {
        bgMask[idx] = 1;
        queue[tail++] = idx;
      }
    }

    for (var x = 0; x < w; x++) {
      trySeedBorder(x, 0);
      if (h > 1) trySeedBorder(x, h - 1);
    }
    for (var y = 1; y < h - 1; y++) {
      trySeedBorder(0, y);
      if (w > 1) trySeedBorder(w - 1, y);
    }

    var dx4 = [-1, 1, 0, 0];
    var dy4 = [0, 0, -1, 1];
    while (head < tail) {
      var cur = queue[head++];
      var cx = cur % w;
      var cy = (cur - cx) / w;
      for (var dir = 0; dir < 4; dir++) {
        var nx = cx + dx4[dir];
        var ny = cy + dy4[dir];
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        var nIdx = ny * w + nx;
        if (visited[nIdx]) continue;
        visited[nIdx] = 1;
        var ni = nIdx * 4;
        if (srcRgba[ni + 3] < 24 || minDistToClusters(srcRgba[ni], srcRgba[ni + 1], srcRgba[ni + 2], clusters) <= tolerance) {
          bgMask[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }

    var out = new Uint8ClampedArray(srcRgba);
    var removedPixels = 0;
    for (var i = 0; i < total; i++) {
      if (bgMask[i]) {
        out[i * 4 + 3] = 0;
        removedPixels += 1;
      }
    }

    // Soft alpha feathering along foreground pixels adjacent to removed background
    if (featherPx > 0) {
      var distMap = new Int16Array(total);
      distMap.fill(-1);
      var fQueue = new Int32Array(total);
      var fHead = 0;
      var fTail = 0;

      for (var bi = 0; bi < total; bi++) {
        if (bgMask[bi]) {
          distMap[bi] = 0;
          fQueue[fTail++] = bi;
        }
      }

      while (fHead < fTail) {
        var fCur = fQueue[fHead++];
        var curDist = distMap[fCur];
        if (curDist >= featherPx) continue;
        var fx = fCur % w;
        var fy = (fCur - fx) / w;
        for (var fd = 0; fd < 4; fd++) {
          var fnx = fx + dx4[fd];
          var fny = fy + dy4[fd];
          if (fnx < 0 || fnx >= w || fny < 0 || fny >= h) continue;
          var fnIdx = fny * w + fnx;
          if (distMap[fnIdx] !== -1) continue;
          distMap[fnIdx] = curDist + 1;
          fQueue[fTail++] = fnIdx;
        }
      }

      for (var fi = 0; fi < total; fi++) {
        if (bgMask[fi]) continue;
        var dEdge = distMap[fi];
        if (dEdge > 0 && dEdge <= featherPx) {
          var pIdx = fi * 4;
          var cDist = minDistToClusters(srcRgba[pIdx], srcRgba[pIdx + 1], srcRgba[pIdx + 2], clusters);
          var tEdge = dEdge / (featherPx + 1);
          var cFactor = clampNum((cDist - tolerance) / Math.max(tolerance, 16), 0, 1);
          var alphaScale = Math.max(tEdge, 0.35 + 0.65 * cFactor);
          out[pIdx + 3] = clampByte(srcRgba[pIdx + 3] * clampNum(alphaScale, 0, 1));
        }
      }
    }

    return {
      rgba: out,
      width: w,
      height: h,
      removedPixels: removedPixels,
      clusters: clusters
    };
  }

  /**
   * Brush-mask object erasure via:
   * 1. Breadth-first onion-peel initialization from the boundary of unmasked pixels.
   * 2. Damped 8-neighbor anisotropic harmonic relaxation sweeps across masked holes.
   * Accepts maskAlpha as Uint8Array(w*h) OR RGBA buffer(w*h*4, reading alpha channel).
   */
  function inpaintRgbaWithMask(srcRgba, maskAlpha, width, height, opts) {
    var dims = assertImageBuffer(srcRgba, width, height, 'inpaintRgbaWithMask');
    var w = dims.width;
    var h = dims.height;
    var total = w * h;
    if (!maskAlpha || typeof maskAlpha.length !== 'number') {
      throw new Error('inpaintRgbaWithMask: maskAlpha buffer is required');
    }
    var isRgbaMask = maskAlpha.length >= total * 4;
    if (!isRgbaMask && maskAlpha.length < total) {
      throw new Error('inpaintRgbaWithMask: maskAlpha length must be >= width*height');
    }

    var options = opts || {};
    var threshold = clampNum(Math.round(Number(options.threshold === undefined ? 24 : options.threshold)), 1, 255);
    var iterations = clampNum(Math.round(Number(options.iterations === undefined ? 48 : options.iterations)), 1, 256);

    var hole = new Uint8Array(total);
    var known = new Uint8Array(total);
    var bufR = new Float32Array(total);
    var bufG = new Float32Array(total);
    var bufB = new Float32Array(total);
    var bufA = new Float32Array(total);

    var holeCount = 0;
    for (var i = 0; i < total; i++) {
      var mVal = isRgbaMask ? maskAlpha[i * 4 + 3] : maskAlpha[i];
      var pi = i * 4;
      bufR[i] = srcRgba[pi];
      bufG[i] = srcRgba[pi + 1];
      bufB[i] = srcRgba[pi + 2];
      bufA[i] = srcRgba[pi + 3];
      if (mVal >= threshold) {
        hole[i] = 1;
        holeCount += 1;
      } else {
        known[i] = 1;
      }
    }

    if (holeCount === 0) {
      return {
        rgba: new Uint8ClampedArray(srcRgba),
        width: w,
        height: h,
        inpaintedPixels: 0,
        iterationsUsed: 0
      };
    }

    // 8-connected offsets & spatial weights
    var ox = [-1, 0, 1, -1, 1, -1, 0, 1];
    var oy = [-1, -1, -1, 0, 0, 1, 1, 1];
    var baseW = [0.7071, 1, 0.7071, 1, 1, 0.7071, 1, 0.7071];

    var holeList = new Int32Array(holeCount);
    var holePtr = 0;
    var queued = new Uint8Array(total);
    var peelQueue = new Int32Array(holeCount);
    var pHead = 0;
    var pTail = 0;

    // Step 1: Seed onion-peel BFS with boundary hole pixels adjacent to >=1 known pixel
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var idx = y * w + x;
        if (!hole[idx]) continue;
        holeList[holePtr++] = idx;
        var hasKnownNeighbor = false;
        for (var n = 0; n < 8; n++) {
          var nx = x + ox[n];
          var ny = y + oy[n];
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          if (known[ny * w + nx]) {
            hasKnownNeighbor = true;
            break;
          }
        }
        if (hasKnownNeighbor) {
          queued[idx] = 1;
          peelQueue[pTail++] = idx;
        }
      }
    }

    // Onion-peel inward fill
    while (pHead < pTail) {
      var cur = peelQueue[pHead++];
      var cx = cur % w;
      var cy = (cur - cx) / w;
      var sr = 0;
      var sg = 0;
      var sb = 0;
      var sa = 0;
      var swSum = 0;

      for (var d = 0; d < 8; d++) {
        var kx = cx + ox[d];
        var ky = cy + oy[d];
        if (kx < 0 || kx >= w || ky < 0 || ky >= h) continue;
        var kIdx = ky * w + kx;
        if (known[kIdx]) {
          var kw = baseW[d];
          sr += bufR[kIdx] * kw;
          sg += bufG[kIdx] * kw;
          sb += bufB[kIdx] * kw;
          sa += bufA[kIdx] * kw;
          swSum += kw;
        } else if (hole[kIdx] && !queued[kIdx]) {
          queued[kIdx] = 1;
          peelQueue[pTail++] = kIdx;
        }
      }

      if (swSum > 0) {
        var inv = 1 / swSum;
        bufR[cur] = sr * inv;
        bufG[cur] = sg * inv;
        bufB[cur] = sb * inv;
        bufA[cur] = sa * inv;
        known[cur] = 1;
      }
    }

    // Fallback if entire image was masked with zero unmasked border pixels
    if (pTail === 0) {
      for (var f = 0; f < holeCount; f++) {
        known[holeList[f]] = 1;
      }
    }

    // Step 2: Damped 8-neighbor anisotropic harmonic relaxation
    var omega = 0.72;
    for (var it = 0; it < iterations; it++) {
      var forward = (it % 2) === 0;
      for (var k = 0; k < holeCount; k++) {
        var hi = holeList[forward ? k : (holeCount - 1 - k)];
        var hx = hi % w;
        var hy = (hi - hx) / w;
        var curR = bufR[hi];
        var curG = bufG[hi];
        var curB = bufB[hi];
        var ar = 0;
        var ag = 0;
        var ab = 0;
        var aa = 0;
        var awSum = 0;

        for (var d2 = 0; d2 < 8; d2++) {
          var nx2 = hx + ox[d2];
          var ny2 = hy + oy[d2];
          if (nx2 < 0 || nx2 >= w || ny2 < 0 || ny2 >= h) continue;
          var nIdx2 = ny2 * w + nx2;
          var dr = bufR[nIdx2] - curR;
          var dg = bufG[nIdx2] - curG;
          var db = bufB[nIdx2] - curB;
          var diff = (dr * dr + dg * dg + db * db) * 0.0005;
          var anisoW = baseW[d2] / (1 + diff);
          ar += bufR[nIdx2] * anisoW;
          ag += bufG[nIdx2] * anisoW;
          ab += bufB[nIdx2] * anisoW;
          aa += bufA[nIdx2] * anisoW;
          awSum += anisoW;
        }

        if (awSum > 0) {
          var invA = 1 / awSum;
          bufR[hi] = curR * (1 - omega) + (ar * invA) * omega;
          bufG[hi] = curG * (1 - omega) + (ag * invA) * omega;
          bufB[hi] = curB * (1 - omega) + (ab * invA) * omega;
          bufA[hi] = bufA[hi] * (1 - omega) + (aa * invA) * omega;
        }
      }
    }

    var out = new Uint8ClampedArray(srcRgba);
    for (var o = 0; o < holeCount; o++) {
      var idxOut = holeList[o];
      var oi = idxOut * 4;
      out[oi] = clampByte(bufR[idxOut]);
      out[oi + 1] = clampByte(bufG[idxOut]);
      out[oi + 2] = clampByte(bufB[idxOut]);
      out[oi + 3] = clampByte(bufA[idxOut]);
    }

    return {
      rgba: out,
      width: w,
      height: h,
      inpaintedPixels: holeCount,
      iterationsUsed: iterations
    };
  }

  /**
   * Canonical rich card descriptor for Before/After interactive split-slider cards in chat.
   */
  function buildCompareCardDescriptor(opts) {
    var o = opts || {};
    return {
      id: String(o.id || ('cmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6))),
      toolId: String(o.toolId || 'image_upscale'),
      kind: 'image_compare',
      title: String(o.title || '图像处理对比'),
      badge: String(o.badge || 'Image Edit'),
      studentName: String(o.studentName || ''),
      studentNote: String(o.studentNote || ''),
      beforeUrl: String(o.beforeUrl || ''),
      afterUrl: String(o.afterUrl || ''),
      beforeDims: o.beforeDims || null,
      afterDims: o.afterDims || null,
      summary: String(o.summary || ''),
      meta: o.meta || {},
      createdAt: Number(o.createdAt || Date.now())
    };
  }

  return {
    DEFAULT_MAX_UPSCALE_SIDE: DEFAULT_MAX_UPSCALE_SIDE,
    upscaleRgbaImage: upscaleRgbaImage,
    removeBackgroundRgba: removeBackgroundRgba,
    inpaintRgbaWithMask: inpaintRgbaWithMask,
    buildCompareCardDescriptor: buildCompareCardDescriptor,
    _perceptualColorDistance: perceptualColorDistance,
    _extractBorderClusters: extractBorderClusters
  };
});
