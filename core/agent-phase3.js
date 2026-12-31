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
   * 2x / 4x image super-resolution via streaming separable Lanczos-3 (rolling ring buffer)
   * + rolling 3-row separable luminance Unsharp Mask (cuts peak transient memory ~140x).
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

    var srcByteLen = sw * sh * 4;
    var isOpaque = true;
    for (var oa = 3; oa < srcByteLen; oa += 4) {
      if (srcRgba[oa] !== 255) {
        isOpaque = false;
        break;
      }
    }

    var xTbl = buildLanczosTables(sw, dw, 4);
    var yTbl = buildLanczosTables(sh, dh, 1);
    var xCounts = xTbl.counts;
    var xOffsets = xTbl.offsets;
    var xWeights = xTbl.weights;
    var xMaxTaps = xTbl.maxTaps;
    var yCounts = yTbl.counts;
    var yOffsets = yTbl.offsets;
    var yWeights = yTbl.weights;
    var yMaxTaps = yTbl.maxTaps;

    var ch = isOpaque ? 3 : 4;
    var rowFloats = dw * ch;
    var ringRows = yMaxTaps + 2;
    var ring = new Float32Array(ringRows * rowFloats);
    var ringRowIdx = new Int32Array(ringRows);
    ringRowIdx.fill(-1);
    var sw4 = sw * 4;

    function ensureHorizRow(sy) {
      var slot = sy % ringRows;
      var dstRowOff = slot * rowFloats;
      if (ringRowIdx[slot] === sy) return dstRowOff;
      ringRowIdx[slot] = sy;
      var srcRowOff = sy * sw4;

      if (isOpaque) {
        for (var dx = 0, di = dstRowOff; dx < dw; dx++, di += 3) {
          var cnt = xCounts[dx];
          var wBase = dx * xMaxTaps;
          if (cnt === 6) {
            var w0 = xWeights[wBase], w1 = xWeights[wBase + 1], w2 = xWeights[wBase + 2];
            var w3 = xWeights[wBase + 3], w4 = xWeights[wBase + 4], w5 = xWeights[wBase + 5];
            var i0 = srcRowOff + xOffsets[wBase], i1 = srcRowOff + xOffsets[wBase + 1];
            var i2 = srcRowOff + xOffsets[wBase + 2], i3 = srcRowOff + xOffsets[wBase + 3];
            var i4 = srcRowOff + xOffsets[wBase + 4], i5 = srcRowOff + xOffsets[wBase + 5];
            ring[di] = srcRgba[i0] * w0 + srcRgba[i1] * w1 + srcRgba[i2] * w2 + srcRgba[i3] * w3 + srcRgba[i4] * w4 + srcRgba[i5] * w5;
            ring[di + 1] = srcRgba[i0 + 1] * w0 + srcRgba[i1 + 1] * w1 + srcRgba[i2 + 1] * w2 + srcRgba[i3 + 1] * w3 + srcRgba[i4 + 1] * w4 + srcRgba[i5 + 1] * w5;
            ring[di + 2] = srcRgba[i0 + 2] * w0 + srcRgba[i1 + 2] * w1 + srcRgba[i2 + 2] * w2 + srcRgba[i3 + 2] * w3 + srcRgba[i4 + 2] * w4 + srcRgba[i5 + 2] * w5;
          } else {
            var r = 0, g = 0, b = 0;
            for (var t = 0; t < cnt; t++) {
              var w = xWeights[wBase + t];
              var si = srcRowOff + xOffsets[wBase + t];
              r += srcRgba[si] * w;
              g += srcRgba[si + 1] * w;
              b += srcRgba[si + 2] * w;
            }
            ring[di] = r;
            ring[di + 1] = g;
            ring[di + 2] = b;
          }
        }
      } else {
        for (var dxA = 0, diA = dstRowOff; dxA < dw; dxA++, diA += 4) {
          var cntA = xCounts[dxA];
          var wBaseA = dxA * xMaxTaps;
          if (cntA === 6) {
            var wa0 = xWeights[wBaseA], wa1 = xWeights[wBaseA + 1], wa2 = xWeights[wBaseA + 2];
            var wa3 = xWeights[wBaseA + 3], wa4 = xWeights[wBaseA + 4], wa5 = xWeights[wBaseA + 5];
            var ia0 = srcRowOff + xOffsets[wBaseA], ia1 = srcRowOff + xOffsets[wBaseA + 1];
            var ia2 = srcRowOff + xOffsets[wBaseA + 2], ia3 = srcRowOff + xOffsets[wBaseA + 3];
            var ia4 = srcRowOff + xOffsets[wBaseA + 4], ia5 = srcRowOff + xOffsets[wBaseA + 5];
            ring[diA] = srcRgba[ia0] * wa0 + srcRgba[ia1] * wa1 + srcRgba[ia2] * wa2 + srcRgba[ia3] * wa3 + srcRgba[ia4] * wa4 + srcRgba[ia5] * wa5;
            ring[diA + 1] = srcRgba[ia0 + 1] * wa0 + srcRgba[ia1 + 1] * wa1 + srcRgba[ia2 + 1] * wa2 + srcRgba[ia3 + 1] * wa3 + srcRgba[ia4 + 1] * wa4 + srcRgba[ia5 + 1] * wa5;
            ring[diA + 2] = srcRgba[ia0 + 2] * wa0 + srcRgba[ia1 + 2] * wa1 + srcRgba[ia2 + 2] * wa2 + srcRgba[ia3 + 2] * wa3 + srcRgba[ia4 + 2] * wa4 + srcRgba[ia5 + 2] * wa5;
            ring[diA + 3] = srcRgba[ia0 + 3] * wa0 + srcRgba[ia1 + 3] * wa1 + srcRgba[ia2 + 3] * wa2 + srcRgba[ia3 + 3] * wa3 + srcRgba[ia4 + 3] * wa4 + srcRgba[ia5 + 3] * wa5;
          } else {
            var rA = 0, gA = 0, bA = 0, aA = 0;
            for (var tA = 0; tA < cntA; tA++) {
              var wA = xWeights[wBaseA + tA];
              var siA = srcRowOff + xOffsets[wBaseA + tA];
              rA += srcRgba[siA] * wA;
              gA += srcRgba[siA + 1] * wA;
              bA += srcRgba[siA + 2] * wA;
              aA += srcRgba[siA + 3] * wA;
            }
            ring[diA] = rA;
            ring[diA + 1] = gA;
            ring[diA + 2] = bA;
            ring[diA + 3] = aA;
          }
        }
      }
      return dstRowOff;
    }

    // Vertical pass: stream from rolling ring buffer into out
    var out = new Uint8ClampedArray(dw * dh * 4);
    var dw4 = dw * 4;
    var tapRingOffs = new Int32Array(yMaxTaps);

    for (var dy = 0; dy < dh; dy++) {
      var vCnt = yCounts[dy];
      var vwBase = dy * yMaxTaps;
      for (var vt0 = 0; vt0 < vCnt; vt0++) {
        tapRingOffs[vt0] = ensureHorizRow(yOffsets[vwBase + vt0]);
      }
      var outRow = dy * dw4;

      if (isOpaque) {
        if (vCnt === 6) {
          var vw0 = yWeights[vwBase], vw1 = yWeights[vwBase + 1], vw2 = yWeights[vwBase + 2];
          var vw3 = yWeights[vwBase + 3], vw4 = yWeights[vwBase + 4], vw5 = yWeights[vwBase + 5];
          var ro0 = tapRingOffs[0], ro1 = tapRingOffs[1], ro2 = tapRingOffs[2];
          var ro3 = tapRingOffs[3], ro4 = tapRingOffs[4], ro5 = tapRingOffs[5];
          for (var x3 = 0, oi = outRow; x3 < rowFloats; x3 += 3, oi += 4) {
            var vr = ring[ro0 + x3] * vw0 + ring[ro1 + x3] * vw1 + ring[ro2 + x3] * vw2 + ring[ro3 + x3] * vw3 + ring[ro4 + x3] * vw4 + ring[ro5 + x3] * vw5;
            var vg = ring[ro0 + x3 + 1] * vw0 + ring[ro1 + x3 + 1] * vw1 + ring[ro2 + x3 + 1] * vw2 + ring[ro3 + x3 + 1] * vw3 + ring[ro4 + x3 + 1] * vw4 + ring[ro5 + x3 + 1] * vw5;
            var vb = ring[ro0 + x3 + 2] * vw0 + ring[ro1 + x3 + 2] * vw1 + ring[ro2 + x3 + 2] * vw2 + ring[ro3 + x3 + 2] * vw3 + ring[ro4 + x3 + 2] * vw4 + ring[ro5 + x3 + 2] * vw5;
            out[oi] = vr <= 0 ? 0 : (vr >= 255 ? 255 : (vr + 0.5) | 0);
            out[oi + 1] = vg <= 0 ? 0 : (vg >= 255 ? 255 : (vg + 0.5) | 0);
            out[oi + 2] = vb <= 0 ? 0 : (vb >= 255 ? 255 : (vb + 0.5) | 0);
            out[oi + 3] = 255;
          }
        } else {
          for (var x3g = 0, oig = outRow; x3g < rowFloats; x3g += 3, oig += 4) {
            var vrg = 0, vgg = 0, vbg = 0;
            for (var vtg = 0; vtg < vCnt; vtg++) {
              var vwg = yWeights[vwBase + vtg];
              var tig = tapRingOffs[vtg] + x3g;
              vrg += ring[tig] * vwg;
              vgg += ring[tig + 1] * vwg;
              vbg += ring[tig + 2] * vwg;
            }
            out[oig] = vrg <= 0 ? 0 : (vrg >= 255 ? 255 : (vrg + 0.5) | 0);
            out[oig + 1] = vgg <= 0 ? 0 : (vgg >= 255 ? 255 : (vgg + 0.5) | 0);
            out[oig + 2] = vbg <= 0 ? 0 : (vbg >= 255 ? 255 : (vbg + 0.5) | 0);
            out[oig + 3] = 255;
          }
        }
      } else {
        if (vCnt === 6) {
          var vwa0 = yWeights[vwBase], vwa1 = yWeights[vwBase + 1], vwa2 = yWeights[vwBase + 2];
          var vwa3 = yWeights[vwBase + 3], vwa4 = yWeights[vwBase + 4], vwa5 = yWeights[vwBase + 5];
          var roa0 = tapRingOffs[0], roa1 = tapRingOffs[1], roa2 = tapRingOffs[2];
          var roa3 = tapRingOffs[3], roa4 = tapRingOffs[4], roa5 = tapRingOffs[5];
          for (var x4 = 0, oiA = outRow; x4 < dw4; x4 += 4, oiA += 4) {
            var vra = ring[roa0 + x4] * vwa0 + ring[roa1 + x4] * vwa1 + ring[roa2 + x4] * vwa2 + ring[roa3 + x4] * vwa3 + ring[roa4 + x4] * vwa4 + ring[roa5 + x4] * vwa5;
            var vga = ring[roa0 + x4 + 1] * vwa0 + ring[roa1 + x4 + 1] * vwa1 + ring[roa2 + x4 + 1] * vwa2 + ring[roa3 + x4 + 1] * vwa3 + ring[roa4 + x4 + 1] * vwa4 + ring[roa5 + x4 + 1] * vwa5;
            var vba = ring[roa0 + x4 + 2] * vwa0 + ring[roa1 + x4 + 2] * vwa1 + ring[roa2 + x4 + 2] * vwa2 + ring[roa3 + x4 + 2] * vwa3 + ring[roa4 + x4 + 2] * vwa4 + ring[roa5 + x4 + 2] * vwa5;
            var vaa = ring[roa0 + x4 + 3] * vwa0 + ring[roa1 + x4 + 3] * vwa1 + ring[roa2 + x4 + 3] * vwa2 + ring[roa3 + x4 + 3] * vwa3 + ring[roa4 + x4 + 3] * vwa4 + ring[roa5 + x4 + 3] * vwa5;
            out[oiA] = vra <= 0 ? 0 : (vra >= 255 ? 255 : (vra + 0.5) | 0);
            out[oiA + 1] = vga <= 0 ? 0 : (vga >= 255 ? 255 : (vga + 0.5) | 0);
            out[oiA + 2] = vba <= 0 ? 0 : (vba >= 255 ? 255 : (vba + 0.5) | 0);
            out[oiA + 3] = vaa <= 0 ? 0 : (vaa >= 255 ? 255 : (vaa + 0.5) | 0);
          }
        } else {
          for (var x4g = 0; x4g < dw4; x4g += 4) {
            var vr2 = 0, vg2 = 0, vb2 = 0, va2 = 0;
            for (var vt2 = 0; vt2 < vCnt; vt2++) {
              var vw2 = yWeights[vwBase + vt2];
              var ti2 = tapRingOffs[vt2] + x4g;
              vr2 += ring[ti2] * vw2;
              vg2 += ring[ti2 + 1] * vw2;
              vb2 += ring[ti2 + 2] * vw2;
              va2 += ring[ti2 + 3] * vw2;
            }
            var oi2g = outRow + x4g;
            out[oi2g] = vr2 <= 0 ? 0 : (vr2 >= 255 ? 255 : (vr2 + 0.5) | 0);
            out[oi2g + 1] = vg2 <= 0 ? 0 : (vg2 >= 255 ? 255 : (vg2 + 0.5) | 0);
            out[oi2g + 2] = vb2 <= 0 ? 0 : (vb2 >= 255 ? 255 : (vb2 + 0.5) | 0);
            out[oi2g + 3] = va2 <= 0 ? 0 : (va2 >= 255 ? 255 : (va2 + 0.5) | 0);
          }
        }
      }
    }

    // Rolling 3-row separable luminance Unsharp Mask (3x3 [1,2,1]^T * [1,2,1] / 16, ~40 KB temp)
    if (sharpen > 0 && dw >= 3 && dh >= 3) {
      var rawCur = new Float32Array(dw);
      var rawNext = new Float32Array(dw);
      var hPrev = new Float32Array(dw);
      var hCur = new Float32Array(dw);
      var hNext = new Float32Array(dw);
      var dwm1 = dw - 1;

      var computeRowLumaAndH = function (rowY, rawBuf, hBuf) {
        var rOff = rowY * dw4;
        for (var x = 0, idx = rOff; x < dw; x++, idx += 4) {
          rawBuf[x] = 0.299 * out[idx] + 0.587 * out[idx + 1] + 0.114 * out[idx + 2];
        }
        for (var hx = 1; hx < dwm1; hx++) {
          hBuf[hx] = rawBuf[hx - 1] + 2 * rawBuf[hx] + rawBuf[hx + 1];
        }
      };

      computeRowLumaAndH(0, rawNext, hPrev);
      computeRowLumaAndH(1, rawCur, hCur);

      for (var py = 1; py < dh - 1; py++) {
        computeRowLumaAndH(py + 1, rawNext, hNext);
        var outRowU = py * dw4;
        for (var px = 1, oiU = outRowU + 4; px < dwm1; px++, oiU += 4) {
          var blur = (hPrev[px] + 2 * hCur[px] + hNext[px]) * 0.0625;
          var delta = (rawCur[px] - blur) * sharpen;
          var nr = out[oiU] + delta;
          var ng = out[oiU + 1] + delta;
          var nb = out[oiU + 2] + delta;
          out[oiU] = nr <= 0 ? 0 : (nr >= 255 ? 255 : (nr + 0.5) | 0);
          out[oiU + 1] = ng <= 0 ? 0 : (ng >= 255 ? 255 : (ng + 0.5) | 0);
          out[oiU + 2] = nb <= 0 ? 0 : (nb >= 255 ? 255 : (nb + 0.5) | 0);
        }
        var tmpRaw = rawCur;
        rawCur = rawNext;
        rawNext = tmpRaw;
        var tmpH = hPrev;
        hPrev = hCur;
        hCur = hNext;
        hNext = tmpH;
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
   * Uses flat TypedArray histogram bins (4096 entries) to avoid object allocations.
   */
  function extractBorderClusters(rgba, width, height, maxClusters) {
    var binCount = new Int32Array(4096);
    var binR = new Int32Array(4096);
    var binG = new Int32Array(4096);
    var binB = new Int32Array(4096);
    var usedBins = new Int16Array(4096);
    var usedLen = 0;
    var totalBorder = 0;

    function addSample(px, py) {
      var idx = (py * width + px) * 4;
      if (rgba[idx + 3] < 32) return;
      var r = rgba[idx];
      var g = rgba[idx + 1];
      var b = rgba[idx + 2];
      var key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      if (binCount[key] === 0) usedBins[usedLen++] = key;
      binCount[key] += 1;
      binR[key] += r;
      binG[key] += g;
      binB[key] += b;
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

    var sorted = new Array(usedLen);
    for (var u = 0; u < usedLen; u++) {
      var bk = usedBins[u];
      var cnt = binCount[bk];
      sorted[u] = {
        r: binR[bk] / cnt,
        g: binG[bk] / cnt,
        b: binB[bk] / cnt,
        count: cnt
      };
    }
    sorted.sort(function (a, b) {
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

  /**
   * Edge-aware background removal:
   * 1. Cluster 4-edge border colors (flat TypedArray histogram).
   * 2. Flood-fill inward via BFS from borders using unified state map + packed coords (zero div/mod)
   *    while seeding distance-1 feather frontier inline.
   * 3. Expand feather band via state codes 3..(2+featherPx) with zero distMap allocation.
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
    var cLen = clusters.length;
    var c0r = clusters[0].r, c0g = clusters[0].g, c0b = clusters[0].b;
    var c1r = cLen > 1 ? clusters[1].r : 0, c1g = cLen > 1 ? clusters[1].g : 0, c1b = cLen > 1 ? clusters[1].b : 0;
    var c2r = cLen > 2 ? clusters[2].r : 0, c2g = cLen > 2 ? clusters[2].g : 0, c2b = cLen > 2 ? clusters[2].b : 0;
    var c3r = cLen > 3 ? clusters[3].r : 0, c3g = cLen > 3 ? clusters[3].g : 0, c3b = cLen > 3 ? clusters[3].b : 0;

    var matchBg = function (pi) {
      if (srcRgba[pi + 3] < 24) return true;
      var r = srcRgba[pi], g = srcRgba[pi + 1], b = srcRgba[pi + 2];
      var rM = (r + c0r) * 0.5, dr = r - c0r, dg = g - c0g, db = b - c0b;
      if ((2 + rM * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rM) * 0.00390625) * db * db <= tolSq) return true;
      if (cLen === 1) return false;
      rM = (r + c1r) * 0.5; dr = r - c1r; dg = g - c1g; db = b - c1b;
      if ((2 + rM * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rM) * 0.00390625) * db * db <= tolSq) return true;
      if (cLen === 2) return false;
      rM = (r + c2r) * 0.5; dr = r - c2r; dg = g - c2g; db = b - c2b;
      if ((2 + rM * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rM) * 0.00390625) * db * db <= tolSq) return true;
      if (cLen === 3) return false;
      rM = (r + c3r) * 0.5; dr = r - c3r; dg = g - c3g; db = b - c3b;
      return (2 + rM * 0.00390625) * dr * dr + 4 * dg * dg + (2 + (255 - rM) * 0.00390625) * db * db <= tolSq;
    };

    var total = w * h;
    // state: 0=unvisited, 1=visited fg, 2=removed bg, 3..(2+featherPx)=feathered fg at distance (state-2)
    var state = new Uint8Array(total);
    var queue = new Int32Array(total);
    var head = 0;
    var tail = 0;
    var fQueue = featherPx > 0 ? new Int32Array(total) : null;
    var fHead = 0;
    var fTail = 0;
    var usePacked = w < 65536 && h < 65536;

    function trySeedBorder(px, py) {
      var idx = py * w + px;
      if (state[idx] !== 0) return;
      if (matchBg(idx << 2)) {
        state[idx] = 2;
        queue[tail++] = usePacked ? ((py << 16) | px) : idx;
      } else {
        state[idx] = 1;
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
    var out = new Uint8ClampedArray(srcRgba);

    while (head < tail) {
      var entry = queue[head++];
      var cx, cy, cur;
      if (usePacked) {
        cx = entry & 0xffff;
        cy = entry >>> 16;
        cur = cy * w + cx;
      } else {
        cur = entry;
        cy = (cur / w) | 0;
        cx = cur - cy * w;
      }
      out[(cur << 2) + 3] = 0;

      if (cx > 0) {
        var nL = cur - 1;
        var sL = state[nL];
        if (sL === 0) {
          if (matchBg(nL << 2)) {
            state[nL] = 2;
            queue[tail++] = usePacked ? ((cy << 16) | (cx - 1)) : nL;
          } else if (featherPx > 0) {
            state[nL] = 3;
            fQueue[fTail++] = nL;
          } else {
            state[nL] = 1;
          }
        } else if (sL === 1 && featherPx > 0) {
          state[nL] = 3;
          fQueue[fTail++] = nL;
        }
      }
      if (cx < wm1) {
        var nR = cur + 1;
        var sR = state[nR];
        if (sR === 0) {
          if (matchBg(nR << 2)) {
            state[nR] = 2;
            queue[tail++] = usePacked ? ((cy << 16) | (cx + 1)) : nR;
          } else if (featherPx > 0) {
            state[nR] = 3;
            fQueue[fTail++] = nR;
          } else {
            state[nR] = 1;
          }
        } else if (sR === 1 && featherPx > 0) {
          state[nR] = 3;
          fQueue[fTail++] = nR;
        }
      }
      if (cy > 0) {
        var nU = cur - w;
        var sU = state[nU];
        if (sU === 0) {
          if (matchBg(nU << 2)) {
            state[nU] = 2;
            queue[tail++] = usePacked ? (((cy - 1) << 16) | cx) : nU;
          } else if (featherPx > 0) {
            state[nU] = 3;
            fQueue[fTail++] = nU;
          } else {
            state[nU] = 1;
          }
        } else if (sU === 1 && featherPx > 0) {
          state[nU] = 3;
          fQueue[fTail++] = nU;
        }
      }
      if (cy < hm1) {
        var nD = cur + w;
        var sD = state[nD];
        if (sD === 0) {
          if (matchBg(nD << 2)) {
            state[nD] = 2;
            queue[tail++] = usePacked ? (((cy + 1) << 16) | cx) : nD;
          } else if (featherPx > 0) {
            state[nD] = 3;
            fQueue[fTail++] = nD;
          } else {
            state[nD] = 1;
          }
        } else if (sD === 1 && featherPx > 0) {
          state[nD] = 3;
          fQueue[fTail++] = nD;
        }
      }
    }

    var removedPixels = tail;

    // Soft alpha feathering along foreground pixels adjacent to removed background (reuses state codes 3..2+featherPx)
    if (featherPx > 0 && removedPixels > 0 && removedPixels < total && fTail > 0) {
      var maxState = featherPx + 2;
      while (fHead < fTail) {
        var fCur = fQueue[fHead++];
        var curSt = state[fCur];
        if (curSt >= maxState) continue;
        var nextSt = curSt + 1;
        var fy = (fCur / w) | 0;
        var fx = fCur - fy * w;
        if (fx > 0 && state[fCur - 1] <= 1) { state[fCur - 1] = nextSt; fQueue[fTail++] = fCur - 1; }
        if (fx < wm1 && state[fCur + 1] <= 1) { state[fCur + 1] = nextSt; fQueue[fTail++] = fCur + 1; }
        if (fy > 0 && state[fCur - w] <= 1) { state[fCur - w] = nextSt; fQueue[fTail++] = fCur - w; }
        if (fy < hm1 && state[fCur + w] <= 1) { state[fCur + w] = nextSt; fQueue[fTail++] = fCur + w; }
      }

      var invFeatherDen = 1 / (featherPx + 1);
      var invTolDen = 1 / Math.max(tolerance, 16);
      for (var fi = 0; fi < fTail; fi++) {
        var pix = fQueue[fi];
        var dEdge = state[pix] - 2;
        if (dEdge > 0 && dEdge <= featherPx) {
          var pIdx = pix << 2;
          var cDist = minDistToClusters(srcRgba[pIdx], srcRgba[pIdx + 1], srcRgba[pIdx + 2], clusters);
          var tEdge = dEdge * invFeatherDen;
          var cFactor = clampNum((cDist - tolerance) * invTolDen, 0, 1);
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
   * 1. Tight 1px-padded mask bounding box ROI (keeps working buffers inside L2 cache).
   * 2. Breadth-first onion-peel initialization from the boundary of unmasked pixels.
   * 3. Pre-split branchless interior/border damped 8-neighbor anisotropic harmonic relaxation
   *    with opaque fast-path and early convergence exit.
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

    // Find tight mask bounding box first
    var minX = w, minY = h, maxX = -1, maxY = -1;
    var holeCount = 0;
    if (isRgbaMask) {
      for (var my = 0; my < h; my++) {
        var mRow = my * w;
        for (var mx = 0; mx < w; mx++) {
          if (maskAlpha[((mRow + mx) << 2) + 3] >= threshold) {
            holeCount += 1;
            if (mx < minX) minX = mx;
            if (mx > maxX) maxX = mx;
            if (my < minY) minY = my;
            if (my > maxY) maxY = my;
          }
        }
      }
    } else {
      for (var my1 = 0; my1 < h; my1++) {
        var mRow1 = my1 * w;
        for (var mx1 = 0; mx1 < w; mx1++) {
          if (maskAlpha[mRow1 + mx1] >= threshold) {
            holeCount += 1;
            if (mx1 < minX) minX = mx1;
            if (mx1 > maxX) maxX = mx1;
            if (my1 < minY) minY = my1;
            if (my1 > maxY) maxY = my1;
          }
        }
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

    // Crop working buffers to 1px-padded bounding box
    var bx0 = minX > 0 ? minX - 1 : 0;
    var by0 = minY > 0 ? minY - 1 : 0;
    var bx1 = maxX < w - 1 ? maxX + 1 : w - 1;
    var by1 = maxY < h - 1 ? maxY + 1 : h - 1;
    var bw = bx1 - bx0 + 1;
    var bh = by1 - by0 + 1;
    var bTotal = bw * bh;

    var hole = new Uint8Array(bTotal);
    var known = new Uint8Array(bTotal);
    var bufR = new Float32Array(bTotal);
    var bufG = new Float32Array(bTotal);
    var bufB = new Float32Array(bTotal);
    var isOpaque = true;

    for (var ly = 0; ly < bh; ly++) {
      var gy = by0 + ly;
      var srcOff = gy * w + bx0;
      var dstOff = ly * bw;
      for (var lx = 0; lx < bw; lx++) {
        var gi = srcOff + lx;
        var li = dstOff + lx;
        var pi = gi << 2;
        bufR[li] = srcRgba[pi];
        bufG[li] = srcRgba[pi + 1];
        bufB[li] = srcRgba[pi + 2];
        if (srcRgba[pi + 3] !== 255) isOpaque = false;
        var mVal = isRgbaMask ? maskAlpha[pi + 3] : maskAlpha[gi];
        if (mVal >= threshold) hole[li] = 1;
        else known[li] = 1;
      }
    }

    var bufA = null;
    if (!isOpaque) {
      bufA = new Float32Array(bTotal);
      for (var lyA = 0; lyA < bh; lyA++) {
        var srcOffA = (by0 + lyA) * w + bx0;
        var dstOffA = lyA * bw;
        for (var lxA = 0; lxA < bw; lxA++) {
          bufA[dstOffA + lxA] = srcRgba[((srcOffA + lxA) << 2) + 3];
        }
      }
    }

    // 8-connected offsets & spatial weights
    var ox = [-1, 0, 1, -1, 1, -1, 0, 1];
    var oy = [-1, -1, -1, 0, 0, 1, 1, 1];
    var baseW = [0.7071, 1, 0.7071, 1, 1, 0.7071, 1, 0.7071];

    var holeList = new Int32Array(holeCount);
    var holePtr = 0;
    var interiorList = new Int32Array(holeCount);
    var interiorLen = 0;
    var borderList = new Int32Array(holeCount);
    var borderLen = 0;
    var queued = new Uint8Array(bTotal);
    var peelQueue = new Int32Array(holeCount);
    var pHead = 0;
    var pTail = 0;
    var bwm1 = bw - 1;
    var bhm1 = bh - 1;

    // Step 1: Seed onion-peel BFS with boundary hole pixels adjacent to >=1 known pixel
    for (var y = 0; y < bh; y++) {
      var yRow = y * bw;
      for (var x = 0; x < bw; x++) {
        var idx = yRow + x;
        if (!hole[idx]) continue;
        holeList[holePtr++] = idx;
        if (x > 0 && x < bwm1 && y > 0 && y < bhm1) interiorList[interiorLen++] = idx;
        else borderList[borderLen++] = idx;

        var hasKnownNeighbor = false;
        for (var n = 0; n < 8; n++) {
          var nx = x + ox[n];
          var ny = y + oy[n];
          if (nx < 0 || nx >= bw || ny < 0 || ny >= bh) continue;
          if (known[ny * bw + nx]) {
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
      var cy = (cur / bw) | 0;
      var cx = cur - cy * bw;
      var sr = 0, sg = 0, sb = 0, sa = 0, swSum = 0;

      for (var d = 0; d < 8; d++) {
        var kx = cx + ox[d];
        var ky = cy + oy[d];
        if (kx < 0 || kx >= bw || ky < 0 || ky >= bh) continue;
        var kIdx = ky * bw + kx;
        if (known[kIdx]) {
          var kw = baseW[d];
          sr += bufR[kIdx] * kw;
          sg += bufG[kIdx] * kw;
          sb += bufB[kIdx] * kw;
          if (!isOpaque) sa += bufA[kIdx] * kw;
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
        if (!isOpaque) bufA[cur] = sa * inv;
        known[cur] = 1;
      }
    }

    // Fallback if entire image was masked with zero unmasked border pixels
    if (pTail === 0) {
      for (var f = 0; f < holeCount; f++) {
        known[holeList[f]] = 1;
      }
    }

    // Step 2: Damped 8-neighbor anisotropic harmonic relaxation (pre-split branchless interior + border)
    var omega = 0.72;
    var oneMinusOmega = 1 - omega;
    var DIAG_W = 0.70710678;
    var iterationsUsed = iterations;

    for (var it = 0; it < iterations; it++) {
      var forward = (it & 1) === 0;
      var checkConv = (it & 7) === 7 && it + 1 < iterations;
      var maxDelta = 0;

      if (isOpaque) {
        for (var k = 0; k < interiorLen; k++) {
          var hi = interiorList[forward ? k : (interiorLen - 1 - k)];
          var curR = bufR[hi], curG = bufG[hi], curB = bufB[hi];
          var ar = 0, ag = 0, ab = 0, awSum = 0;

          var n0 = hi - bw - 1;
          var dr = bufR[n0] - curR, dg = bufG[n0] - curG, db = bufB[n0] - curB;
          var aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n0] * aw; ag += bufG[n0] * aw; ab += bufB[n0] * aw; awSum += aw;

          var n1 = hi - bw;
          dr = bufR[n1] - curR; dg = bufG[n1] - curG; db = bufB[n1] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n1] * aw; ag += bufG[n1] * aw; ab += bufB[n1] * aw; awSum += aw;

          var n2 = hi - bw + 1;
          dr = bufR[n2] - curR; dg = bufG[n2] - curG; db = bufB[n2] - curB;
          aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n2] * aw; ag += bufG[n2] * aw; ab += bufB[n2] * aw; awSum += aw;

          var n3 = hi - 1;
          dr = bufR[n3] - curR; dg = bufG[n3] - curG; db = bufB[n3] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n3] * aw; ag += bufG[n3] * aw; ab += bufB[n3] * aw; awSum += aw;

          var n4 = hi + 1;
          dr = bufR[n4] - curR; dg = bufG[n4] - curG; db = bufB[n4] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n4] * aw; ag += bufG[n4] * aw; ab += bufB[n4] * aw; awSum += aw;

          var n5 = hi + bw - 1;
          dr = bufR[n5] - curR; dg = bufG[n5] - curG; db = bufB[n5] - curB;
          aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n5] * aw; ag += bufG[n5] * aw; ab += bufB[n5] * aw; awSum += aw;

          var n6 = hi + bw;
          dr = bufR[n6] - curR; dg = bufG[n6] - curG; db = bufB[n6] - curB;
          aw = 1 / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n6] * aw; ag += bufG[n6] * aw; ab += bufB[n6] * aw; awSum += aw;

          var n7 = hi + bw + 1;
          dr = bufR[n7] - curR; dg = bufG[n7] - curG; db = bufB[n7] - curB;
          aw = DIAG_W / (1 + (dr * dr + dg * dg + db * db) * 0.0005);
          ar += bufR[n7] * aw; ag += bufG[n7] * aw; ab += bufB[n7] * aw; awSum += aw;

          var invA = omega / awSum;
          var nr = curR * oneMinusOmega + ar * invA;
          var ng = curG * oneMinusOmega + ag * invA;
          var nb = curB * oneMinusOmega + ab * invA;
          if (checkConv) {
            var dR = nr > curR ? nr - curR : curR - nr;
            var dG = ng > curG ? ng - curG : curG - ng;
            var dB = nb > curB ? nb - curB : curB - nb;
            if (dR > maxDelta) maxDelta = dR;
            if (dG > maxDelta) maxDelta = dG;
            if (dB > maxDelta) maxDelta = dB;
          }
          bufR[hi] = nr;
          bufG[hi] = ng;
          bufB[hi] = nb;
        }
      } else {
        for (var kA = 0; kA < interiorLen; kA++) {
          var hiA = interiorList[forward ? kA : (interiorLen - 1 - kA)];
          var curRA = bufR[hiA], curGA = bufG[hiA], curBA = bufB[hiA];
          var arA = 0, agA = 0, abA = 0, aaA = 0, awSumA = 0;

          var m0 = hiA - bw - 1;
          var drA = bufR[m0] - curRA, dgA = bufG[m0] - curGA, dbA = bufB[m0] - curBA;
          var awA = DIAG_W / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m0] * awA; agA += bufG[m0] * awA; abA += bufB[m0] * awA; aaA += bufA[m0] * awA; awSumA += awA;

          var m1 = hiA - bw;
          drA = bufR[m1] - curRA; dgA = bufG[m1] - curGA; dbA = bufB[m1] - curBA;
          awA = 1 / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m1] * awA; agA += bufG[m1] * awA; abA += bufB[m1] * awA; aaA += bufA[m1] * awA; awSumA += awA;

          var m2 = hiA - bw + 1;
          drA = bufR[m2] - curRA; dgA = bufG[m2] - curGA; dbA = bufB[m2] - curBA;
          awA = DIAG_W / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m2] * awA; agA += bufG[m2] * awA; abA += bufB[m2] * awA; aaA += bufA[m2] * awA; awSumA += awA;

          var m3 = hiA - 1;
          drA = bufR[m3] - curRA; dgA = bufG[m3] - curGA; dbA = bufB[m3] - curBA;
          awA = 1 / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m3] * awA; agA += bufG[m3] * awA; abA += bufB[m3] * awA; aaA += bufA[m3] * awA; awSumA += awA;

          var m4 = hiA + 1;
          drA = bufR[m4] - curRA; dgA = bufG[m4] - curGA; dbA = bufB[m4] - curBA;
          awA = 1 / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m4] * awA; agA += bufG[m4] * awA; abA += bufB[m4] * awA; aaA += bufA[m4] * awA; awSumA += awA;

          var m5 = hiA + bw - 1;
          drA = bufR[m5] - curRA; dgA = bufG[m5] - curGA; dbA = bufB[m5] - curBA;
          awA = DIAG_W / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m5] * awA; agA += bufG[m5] * awA; abA += bufB[m5] * awA; aaA += bufA[m5] * awA; awSumA += awA;

          var m6 = hiA + bw;
          drA = bufR[m6] - curRA; dgA = bufG[m6] - curGA; dbA = bufB[m6] - curBA;
          awA = 1 / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m6] * awA; agA += bufG[m6] * awA; abA += bufB[m6] * awA; aaA += bufA[m6] * awA; awSumA += awA;

          var m7 = hiA + bw + 1;
          drA = bufR[m7] - curRA; dgA = bufG[m7] - curGA; dbA = bufB[m7] - curBA;
          awA = DIAG_W / (1 + (drA * drA + dgA * dgA + dbA * dbA) * 0.0005);
          arA += bufR[m7] * awA; agA += bufG[m7] * awA; abA += bufB[m7] * awA; aaA += bufA[m7] * awA; awSumA += awA;

          var invAA = omega / awSumA;
          var nrA = curRA * oneMinusOmega + arA * invAA;
          var ngA = curGA * oneMinusOmega + agA * invAA;
          var nbA = curBA * oneMinusOmega + abA * invAA;
          if (checkConv) {
            var dRA = nrA > curRA ? nrA - curRA : curRA - nrA;
            var dGA = ngA > curGA ? ngA - curGA : curGA - ngA;
            var dBA = nbA > curBA ? nbA - curBA : curBA - nbA;
            if (dRA > maxDelta) maxDelta = dRA;
            if (dGA > maxDelta) maxDelta = dGA;
            if (dBA > maxDelta) maxDelta = dBA;
          }
          bufR[hiA] = nrA;
          bufG[hiA] = ngA;
          bufB[hiA] = nbA;
          bufA[hiA] = bufA[hiA] * oneMinusOmega + aaA * invAA;
        }
      }

      for (var kb = 0; kb < borderLen; kb++) {
        var hb = borderList[forward ? kb : (borderLen - 1 - kb)];
        var curRB = bufR[hb], curGB = bufG[hb], curBB = bufB[hb];
        var hy = (hb / bw) | 0;
        var hx = hb - hy * bw;
        var arB = 0, agB = 0, abB = 0, aaB = 0, awSumB = 0;
        for (var d2 = 0; d2 < 8; d2++) {
          var nx2 = hx + ox[d2];
          var ny2 = hy + oy[d2];
          if (nx2 < 0 || nx2 >= bw || ny2 < 0 || ny2 >= bh) continue;
          var nIdx2 = ny2 * bw + nx2;
          var bdr = bufR[nIdx2] - curRB;
          var bdg = bufG[nIdx2] - curGB;
          var bdb = bufB[nIdx2] - curBB;
          var anisoW = baseW[d2] / (1 + (bdr * bdr + bdg * bdg + bdb * bdb) * 0.0005);
          arB += bufR[nIdx2] * anisoW;
          agB += bufG[nIdx2] * anisoW;
          abB += bufB[nIdx2] * anisoW;
          if (!isOpaque) aaB += bufA[nIdx2] * anisoW;
          awSumB += anisoW;
        }
        if (awSumB > 0) {
          var invAB = omega / awSumB;
          var nrB = curRB * oneMinusOmega + arB * invAB;
          var ngB = curGB * oneMinusOmega + agB * invAB;
          var nbB = curBB * oneMinusOmega + abB * invAB;
          if (checkConv) {
            var dRB = nrB > curRB ? nrB - curRB : curRB - nrB;
            var dGB = ngB > curGB ? ngB - curGB : curGB - ngB;
            var dBB = nbB > curBB ? nbB - curBB : curBB - nbB;
            if (dRB > maxDelta) maxDelta = dRB;
            if (dGB > maxDelta) maxDelta = dGB;
            if (dBB > maxDelta) maxDelta = dBB;
          }
          bufR[hb] = nrB;
          bufG[hb] = ngB;
          bufB[hb] = nbB;
          if (!isOpaque) bufA[hb] = bufA[hb] * oneMinusOmega + aaB * invAB;
        }
      }

      if (checkConv && maxDelta < 0.08) {
        iterationsUsed = it + 1;
        break;
      }
    }

    var out = new Uint8ClampedArray(srcRgba);
    for (var o = 0; o < holeCount; o++) {
      var lIdx = holeList[o];
      var lyO = (lIdx / bw) | 0;
      var lxO = lIdx - lyO * bw;
      var oi = ((by0 + lyO) * w + (bx0 + lxO)) << 2;
      out[oi] = clampByte(bufR[lIdx]);
      out[oi + 1] = clampByte(bufG[lIdx]);
      out[oi + 2] = clampByte(bufB[lIdx]);
      out[oi + 3] = isOpaque ? 255 : clampByte(bufA[lIdx]);
    }

    return {
      rgba: out,
      width: w,
      height: h,
      inpaintedPixels: holeCount,
      iterationsUsed: iterationsUsed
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
