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
   * Pre-clamps tap indices and multiplies by byte/element stride to eliminate inner-loop branches.
   */
  function buildLanczosTables(srcLen, dstLen, stride) {
    var ratio = srcLen / dstLen;
    var support = ratio > 1 ? 3 * ratio : 3;
    var filterScale = ratio > 1 ? 1 / ratio : 1;
    var maxTaps = Math.ceil(support * 2) + 2;
    var tapStride = stride || 1;
    var starts = new Int32Array(dstLen);
    var counts = new Uint8Array(dstLen);
    var offsets = new Int32Array(dstLen * maxTaps);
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
        var clampedSx = sx < 0 ? 0 : (sx >= srcLen ? srcLen - 1 : sx);
        offsets[base + t] = clampedSx * tapStride;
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
        var fallbackSx = clampNum(Math.round(center), 0, srcLen - 1);
        weights[base] = 1;
        offsets[base] = fallbackSx * tapStride;
        counts[i] = 1;
        starts[i] = fallbackSx;
      }
    }

    return {
      starts: starts,
      counts: counts,
      offsets: offsets,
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

    var xTbl = buildLanczosTables(sw, dw, 4);
    var yTbl = buildLanczosTables(sh, dh, dw * 4);
    var temp = new Float32Array(dw * sh * 4);
    var xCounts = xTbl.counts;
    var xOffsets = xTbl.offsets;
    var xWeights = xTbl.weights;
    var xMaxTaps = xTbl.maxTaps;

    // Horizontal pass: sw x sh -> dw x sh
    for (var y = 0; y < sh; y++) {
      var srcRowOff = y * sw * 4;
      var dstRowOff = y * dw * 4;
      for (var dx = 0; dx < dw; dx++) {
        var cnt = xCounts[dx];
        var wBase = dx * xMaxTaps;
        var r = 0;
        var g = 0;
        var b = 0;
        var a = 0;
        for (var t = 0; t < cnt; t++) {
          var w = xWeights[wBase + t];
          var si = srcRowOff + xOffsets[wBase + t];
          r += srcRgba[si] * w;
          g += srcRgba[si + 1] * w;
          b += srcRgba[si + 2] * w;
          a += srcRgba[si + 3] * w;
        }
        var di = dstRowOff + (dx << 2);
        temp[di] = r;
        temp[di + 1] = g;
        temp[di + 2] = b;
        temp[di + 3] = a;
      }
    }

    // Vertical pass: dw x sh -> dw x dh
    var out = new Uint8ClampedArray(dw * dh * 4);
    var yCounts = yTbl.counts;
    var yOffsets = yTbl.offsets;
    var yWeights = yTbl.weights;
    var yMaxTaps = yTbl.maxTaps;
    var dw4 = dw * 4;
    for (var dy = 0; dy < dh; dy++) {
      var vCnt = yCounts[dy];
      var vwBase = dy * yMaxTaps;
      var outRow = dy * dw4;
      for (var x4 = 0; x4 < dw4; x4 += 4) {
        var vr = 0;
        var vg = 0;
        var vb = 0;
        var va = 0;
        for (var vt = 0; vt < vCnt; vt++) {
          var vw = yWeights[vwBase + vt];
          var ti = yOffsets[vwBase + vt] + x4;
          vr += temp[ti] * vw;
          vg += temp[ti + 1] * vw;
          vb += temp[ti + 2] * vw;
          va += temp[ti + 3] * vw;
        }
        var oi = outRow + x4;
        out[oi] = vr <= 0 ? 0 : (vr >= 255 ? 255 : (vr + 0.5) | 0);
        out[oi + 1] = vg <= 0 ? 0 : (vg >= 255 ? 255 : (vg + 0.5) | 0);
        out[oi + 2] = vb <= 0 ? 0 : (vb >= 255 ? 255 : (vb + 0.5) | 0);
        out[oi + 3] = va <= 0 ? 0 : (va >= 255 ? 255 : (va + 0.5) | 0);
      }
    }

    // Luminance-weighted Unsharp Mask (3x3 Gaussian blur on Rec.601 Y, in-place on out)
    if (sharpen > 0 && dw >= 3 && dh >= 3) {
      var total = dw * dh;
      var luma = new Float32Array(total);
      for (var p = 0, idx = 0; p < total; p++, idx += 4) {
        luma[p] = 0.299 * out[idx] + 0.587 * out[idx + 1] + 0.114 * out[idx + 2];
      }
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
          var nr = out[oi2] + delta;
          var ng = out[oi2 + 1] + delta;
          var nb = out[oi2 + 2] + delta;
          out[oi2] = nr <= 0 ? 0 : (nr >= 255 ? 255 : (nr + 0.5) | 0);
          out[oi2 + 1] = ng <= 0 ? 0 : (ng >= 255 ? 255 : (ng + 0.5) | 0);
          out[oi2 + 2] = nb <= 0 ? 0 : (nb >= 255 ? 255 : (nb + 0.5) | 0);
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
   * Scaled squared perceptual redmean distance (avoids sqrt in inner BFS loops; equals (d * 3)^2).
   */
  function perceptualColorDistSq(r1, g1, b1, r2, g2, b2) {
    var rMean = (r1 + r2) * 0.5;
    var dr = r1 - r2;
    var dg = g1 - g2;
    var db = b1 - b2;
    var wR = 2 + rMean * 0.00390625;
    var wB = 2 + (255 - rMean) * 0.00390625;
    return wR * dr * dr + 4 * dg * dg + wB * db * db;
  }

  /**
   * Scaled perceptual redmean RGB Euclidean distance in [0, ~255].
   */
  function perceptualColorDistance(r1, g1, b1, r2, g2, b2) {
    return Math.sqrt(perceptualColorDistSq(r1, g1, b1, r2, g2, b2)) / 3;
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
    var bestSq = Infinity;
    for (var i = 0; i < clusters.length; i++) {
      var dSq = perceptualColorDistSq(r, g, b, clusters[i].r, clusters[i].g, clusters[i].b);
      if (dSq < bestSq) bestSq = dSq;
    }
    return Math.sqrt(bestSq) / 3;
  }

  function isWithinClusterTolerance(r, g, b, clusters, tolSq) {
    for (var i = 0; i < clusters.length; i++) {
      var c = clusters[i];
      if (perceptualColorDistSq(r, g, b, c.r, c.g, c.b) <= tolSq) return true;
    }
    return false;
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
    var tolSq = tolerance * tolerance * 9;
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
      if (srcRgba[pi + 3] < 24 || isWithinClusterTolerance(srcRgba[pi], srcRgba[pi + 1], srcRgba[pi + 2], clusters, tolSq)) {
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

    var wm1 = w - 1;
    var hm1 = h - 1;
    while (head < tail) {
      var cur = queue[head++];
      var cx = cur % w;
      var cy = (cur - cx) / w;
      if (cx > 0) {
        var nL = cur - 1;
        if (!visited[nL]) {
          visited[nL] = 1;
          var niL = nL * 4;
          if (srcRgba[niL + 3] < 24 || isWithinClusterTolerance(srcRgba[niL], srcRgba[niL + 1], srcRgba[niL + 2], clusters, tolSq)) {
            bgMask[nL] = 1;
            queue[tail++] = nL;
          }
        }
      }
      if (cx < wm1) {
        var nR = cur + 1;
        if (!visited[nR]) {
          visited[nR] = 1;
          var niR = nR * 4;
          if (srcRgba[niR + 3] < 24 || isWithinClusterTolerance(srcRgba[niR], srcRgba[niR + 1], srcRgba[niR + 2], clusters, tolSq)) {
            bgMask[nR] = 1;
            queue[tail++] = nR;
          }
        }
      }
      if (cy > 0) {
        var nU = cur - w;
        if (!visited[nU]) {
          visited[nU] = 1;
          var niU = nU * 4;
          if (srcRgba[niU + 3] < 24 || isWithinClusterTolerance(srcRgba[niU], srcRgba[niU + 1], srcRgba[niU + 2], clusters, tolSq)) {
            bgMask[nU] = 1;
            queue[tail++] = nU;
          }
        }
      }
      if (cy < hm1) {
        var nD = cur + w;
        if (!visited[nD]) {
          visited[nD] = 1;
          var niD = nD * 4;
          if (srcRgba[niD + 3] < 24 || isWithinClusterTolerance(srcRgba[niD], srcRgba[niD + 1], srcRgba[niD + 2], clusters, tolSq)) {
            bgMask[nD] = 1;
            queue[tail++] = nD;
          }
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
    if (featherPx > 0 && removedPixels > 0 && removedPixels < total) {
      var distMap = new Int16Array(total);
      distMap.fill(-1);
      var fQueue = new Int32Array(total);
      var fHead = 0;
      var fTail = 0;

      // Seed ONLY foreground pixels directly adjacent to removed background (distance 1)
      for (var fy0 = 0; fy0 < h; fy0++) {
        var rowStart = fy0 * w;
        for (var fx0 = 0; fx0 < w; fx0++) {
          var idx0 = rowStart + fx0;
          if (bgMask[idx0]) {
            distMap[idx0] = 0;
            continue;
          }
          if (
            (fx0 > 0 && bgMask[idx0 - 1]) ||
            (fx0 < wm1 && bgMask[idx0 + 1]) ||
            (fy0 > 0 && bgMask[idx0 - w]) ||
            (fy0 < hm1 && bgMask[idx0 + w])
          ) {
            distMap[idx0] = 1;
            fQueue[fTail++] = idx0;
          }
        }
      }

      while (fHead < fTail) {
        var fCur = fQueue[fHead++];
        var curDist = distMap[fCur];
        if (curDist >= featherPx) continue;
        var nextDist = curDist + 1;
        var fx = fCur % w;
        var fy = (fCur - fx) / w;
        if (fx > 0 && distMap[fCur - 1] === -1) { distMap[fCur - 1] = nextDist; fQueue[fTail++] = fCur - 1; }
        if (fx < wm1 && distMap[fCur + 1] === -1) { distMap[fCur + 1] = nextDist; fQueue[fTail++] = fCur + 1; }
        if (fy > 0 && distMap[fCur - w] === -1) { distMap[fCur - w] = nextDist; fQueue[fTail++] = fCur - w; }
        if (fy < hm1 && distMap[fCur + w] === -1) { distMap[fCur + w] = nextDist; fQueue[fTail++] = fCur + w; }
      }

      for (var fi = 0; fi < fTail; fi++) {
        var pix = fQueue[fi];
        var dEdge = distMap[pix];
        if (dEdge > 0 && dEdge <= featherPx) {
          var pIdx = pix * 4;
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

    // Step 2: Damped 8-neighbor anisotropic harmonic relaxation (fast unrolled path for interior pixels)
    var holeIsInterior = new Uint8Array(holeCount);
    var wm1In = w - 1;
    var hm1In = h - 1;
    for (var ik = 0; ik < holeCount; ik++) {
      var hIdx = holeList[ik];
      var ix = hIdx % w;
      var iy = (hIdx - ix) / w;
      if (ix > 0 && ix < wm1In && iy > 0 && iy < hm1In) {
        holeIsInterior[ik] = 1;
      }
    }

    var omega = 0.72;
    var oneMinusOmega = 1 - omega;
    var DIAG_W = 0.70710678;
    for (var it = 0; it < iterations; it++) {
      var forward = (it & 1) === 0;
      for (var k = 0; k < holeCount; k++) {
        var slot = forward ? k : (holeCount - 1 - k);
        var hi = holeList[slot];
        var curR = bufR[hi];
        var curG = bufG[hi];
        var curB = bufB[hi];
        var ar = 0;
        var ag = 0;
        var ab = 0;
        var aa = 0;
        var awSum = 0;

        if (holeIsInterior[slot]) {
          var n0 = hi - w - 1;
          var dr = bufR[n0] - curR, dg = bufG[n0] - curG, db = bufB[n0] - curB;
          var aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n0] * aw; ag += bufG[n0] * aw; ab += bufB[n0] * aw; aa += bufA[n0] * aw; awSum += aw;

          var n1 = hi - w;
          dr = bufR[n1] - curR; dg = bufG[n1] - curG; db = bufB[n1] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n1] * aw; ag += bufG[n1] * aw; ab += bufB[n1] * aw; aa += bufA[n1] * aw; awSum += aw;

          var n2 = hi - w + 1;
          dr = bufR[n2] - curR; dg = bufG[n2] - curG; db = bufB[n2] - curB;
          aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n2] * aw; ag += bufG[n2] * aw; ab += bufB[n2] * aw; aa += bufA[n2] * aw; awSum += aw;

          var n3 = hi - 1;
          dr = bufR[n3] - curR; dg = bufG[n3] - curG; db = bufB[n3] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n3] * aw; ag += bufG[n3] * aw; ab += bufB[n3] * aw; aa += bufA[n3] * aw; awSum += aw;

          var n4 = hi + 1;
          dr = bufR[n4] - curR; dg = bufG[n4] - curG; db = bufB[n4] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n4] * aw; ag += bufG[n4] * aw; ab += bufB[n4] * aw; aa += bufA[n4] * aw; awSum += aw;

          var n5 = hi + w - 1;
          dr = bufR[n5] - curR; dg = bufG[n5] - curG; db = bufB[n5] - curB;
          aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n5] * aw; ag += bufG[n5] * aw; ab += bufB[n5] * aw; aa += bufA[n5] * aw; awSum += aw;

          var n6 = hi + w;
          dr = bufR[n6] - curR; dg = bufG[n6] - curG; db = bufB[n6] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n6] * aw; ag += bufG[n6] * aw; ab += bufB[n6] * aw; aa += bufA[n6] * aw; awSum += aw;

          var n7 = hi + w + 1;
          dr = bufR[n7] - curR; dg = bufG[n7] - curG; db = bufB[n7] - curB;
          aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n7] * aw; ag += bufG[n7] * aw; ab += bufB[n7] * aw; aa += bufA[n7] * aw; awSum += aw;
        } else {
          var hx = hi % w;
          var hy = (hi - hx) / w;
          for (var d2 = 0; d2 < 8; d2++) {
            var nx2 = hx + ox[d2];
            var ny2 = hy + oy[d2];
            if (nx2 < 0 || nx2 >= w || ny2 < 0 || ny2 >= h) continue;
            var nIdx2 = ny2 * w + nx2;
            var bdr = bufR[nIdx2] - curR;
            var bdg = bufG[nIdx2] - curG;
            var bdb = bufB[nIdx2] - curB;
            var anisoW = baseW[d2] / (1 + (bdr * bdr + bdg * bdg + bdb * bdb) * 0.0005);
            ar += bufR[nIdx2] * anisoW;
            ag += bufG[nIdx2] * anisoW;
            ab += bufB[nIdx2] * anisoW;
            aa += bufA[nIdx2] * anisoW;
            awSum += anisoW;
          }
        }

        if (awSum > 0) {
          var invA = omega / awSum;
          bufR[hi] = curR * oneMinusOmega + ar * invA;
          bufG[hi] = curG * oneMinusOmega + ag * invA;
          bufB[hi] = curB * oneMinusOmega + ab * invA;
          bufA[hi] = bufA[hi] * oneMinusOmega + aa * invA;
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
