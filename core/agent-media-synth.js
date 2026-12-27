/**
 * MomoTalk Agent Phase 4 Procedural Media Synthesizer (UMD, zero external dependencies).
 * Pure JS Clean-Room GPL-3.0-or-later implementation providing:
 *   1. parseCreativePrompt            - Prompt -> theme, mood, BPM, scale, deterministic seed & palette
 *   2. synthesizeProceduralArtworkRgba - Multi-layered procedural landscape/anime-style RGBA artwork
 *   3. synthesizeMusicWav              - Polyphonic synth + Schroeder reverb -> 16-bit stereo RIFF WAV + 64-bin peaks
 *   4. buildVideoStoryboardPlan        - 3-scene storyboard breakdown
 *   5. renderVideoFrameRgba            - Single-buffer animated storyboard frame renderer (O(W*H) memory)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtAgentMediaSynth = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var THEMES = {
    sunset: {
      skyTop: [46, 33, 88],
      skyBottom: [252, 138, 92],
      sunColor: [255, 224, 152],
      mountainFar: [110, 62, 112],
      mountainNear: [48, 28, 66],
      floorColor: [38, 24, 58],
      accent: [255, 192, 132],
      particle: [255, 228, 178],
      water: true,
    },
    sakura: {
      skyTop: [122, 178, 242],
      skyBottom: [252, 222, 232],
      sunColor: [255, 248, 234],
      mountainFar: [170, 148, 192],
      mountainNear: [94, 72, 118],
      floorColor: [236, 172, 192],
      accent: [255, 166, 196],
      particle: [255, 210, 225],
      water: false,
    },
    night: {
      skyTop: [10, 16, 44],
      skyBottom: [34, 60, 118],
      sunColor: [235, 244, 255],
      mountainFar: [26, 42, 86],
      mountainNear: [12, 20, 46],
      floorColor: [16, 26, 56],
      accent: [148, 206, 255],
      particle: [244, 248, 255],
      water: true,
    },
    ocean: {
      skyTop: [54, 148, 228],
      skyBottom: [186, 236, 252],
      sunColor: [255, 252, 214],
      mountainFar: [78, 142, 196],
      mountainNear: [38, 94, 146],
      floorColor: [34, 122, 186],
      accent: [176, 244, 255],
      particle: [240, 252, 255],
      water: true,
    },
    cafe: {
      skyTop: [74, 48, 42],
      skyBottom: [214, 162, 116],
      sunColor: [255, 232, 180],
      mountainFar: [120, 82, 66],
      mountainNear: [64, 40, 34],
      floorColor: [96, 62, 48],
      accent: [255, 208, 146],
      particle: [255, 230, 188],
      water: false,
    },
    cyberpunk: {
      skyTop: [18, 10, 42],
      skyBottom: [84, 20, 104],
      sunColor: [255, 76, 166],
      mountainFar: [38, 22, 76],
      mountainNear: [16, 12, 34],
      floorColor: [22, 16, 48],
      accent: [46, 238, 255],
      particle: [255, 110, 212],
      water: true,
    },
    snow: {
      skyTop: [96, 132, 178],
      skyBottom: [226, 238, 248],
      sunColor: [255, 252, 244],
      mountainFar: [152, 176, 204],
      mountainNear: [96, 122, 152],
      floorColor: [222, 234, 246],
      accent: [204, 232, 255],
      particle: [255, 255, 255],
      water: false,
    },
    forest: {
      skyTop: [88, 168, 206],
      skyBottom: [214, 244, 208],
      sunColor: [255, 248, 202],
      mountainFar: [74, 132, 98],
      mountainNear: [34, 84, 58],
      floorColor: [44, 104, 62],
      accent: [184, 244, 138],
      particle: [236, 255, 176],
      water: false,
    },
  };

  function hashString(str) {
    var s = String(str || 'momotalk');
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function createPrng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    var t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function hash2(ix, iy, seed) {
    var n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    n = (n ^ (n >>> 13)) | 0;
    n = Math.imul(n, 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function valueNoise2d(x, y, seed) {
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = x - ix;
    var fy = y - iy;
    var ux = fx * fx * (3 - 2 * fx);
    var uy = fy * fy * (3 - 2 * fy);
    var a = hash2(ix, iy, seed);
    var b = hash2(ix + 1, iy, seed);
    var c = hash2(ix, iy + 1, seed);
    var d = hash2(ix + 1, iy + 1, seed);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
  }

  function fbm2d(x, y, seed, octaves) {
    var sum = 0;
    var amp = 0.5;
    var freq = 1;
    var norm = 0;
    var oct = octaves || 3;
    for (var i = 0; i < oct; i++) {
      sum += amp * valueNoise2d(x * freq, y * freq, seed + i * 97);
      norm += amp;
      amp *= 0.5;
      freq *= 2.02;
    }
    return norm > 0 ? sum / norm : 0;
  }

  function parseCreativePrompt(prompt, kind, studentName) {
    var raw = String(prompt || '').trim();
    var lower = raw.toLowerCase();
    var seed = hashString(raw + '|' + String(kind || '') + '|' + String(studentName || ''));

    var theme = 'sakura';
    if (/日落|黄昏|夕阳|晚霞|sunset|dusk/i.test(lower)) theme = 'sunset';
    else if (/赛博|霓虹|未来|科幻|cyber|neon/i.test(lower)) theme = 'cyberpunk';
    else if (/夜晚|星空|星河|夜色|月亮|night|star|moon/i.test(lower)) theme = 'night';
    else if (/大海|海洋|海边|沙滩|海浪|beach|ocean|sea/i.test(lower)) theme = 'ocean';
    else if (/咖啡|甜品|下午茶|茶会|cafe|coffee/i.test(lower)) theme = 'cafe';
    else if (/雪|冬日|冰|snow|winter/i.test(lower)) theme = 'snow';
    else if (/森林|草地|自然|绿意|forest|tree|meadow/i.test(lower)) theme = 'forest';
    else if (/樱花|春天|花瓣|sakura|cherry|spring/i.test(lower)) theme = 'sakura';
    else {
      var themeKeys = Object.keys(THEMES);
      theme = themeKeys[seed % themeKeys.length];
    }

    var mood = 'piano';
    if (/lo-?fi|学习|放松| chill/i.test(lower)) mood = 'lofi';
    else if (/8bit|像素|复古|游戏|chiptune|arcade/i.test(lower)) mood = 'chiptune';
    else if (/爵士|咖啡厅|jazz|swing/i.test(lower)) mood = 'jazz';
    else if (/八音盒|童话|摇篮|musicbox|lullaby/i.test(lower)) mood = 'musicbox';
    else if (/空灵|宇宙|冥想|ambient|space/i.test(lower)) mood = 'ambient';
    else if (/元气|欢快|热烈|活力|upbeat|happy|battle/i.test(lower)) mood = 'upbeat';
    else if (theme === 'cafe') mood = 'jazz';
    else if (theme === 'cyberpunk') mood = 'upbeat';
    else if (theme === 'night' || theme === 'snow') mood = 'ambient';

    var bpmMatch = lower.match(/\b(\d{2,3})\s*bpm\b/) || lower.match(/bpm\s*[:=]?\s*(\d{2,3})/);
    var defaultBpm = mood === 'upbeat' ? 128 : (mood === 'lofi' ? 76 : (mood === 'jazz' ? 96 : (mood === 'ambient' ? 68 : 92)));
    var bpm = bpmMatch ? clamp(Number(bpmMatch[1]), 60, 168) : defaultBpm;

    return {
      prompt: raw,
      theme: theme,
      mood: mood,
      bpm: bpm,
      seed: seed,
      palette: THEMES[theme] || THEMES.sakura,
    };
  }

  function drawFilledCircle(rgba, w, h, cx, cy, radius, r, g, b, alphaScale) {
    var x0 = Math.max(0, Math.floor(cx - radius));
    var x1 = Math.min(w - 1, Math.ceil(cx + radius));
    var y0 = Math.max(0, Math.floor(cy - radius));
    var y1 = Math.min(h - 1, Math.ceil(cy + radius));
    var invR = 1 / Math.max(1, radius);
    for (var y = y0; y <= y1; y++) {
      var dy = (y - cy) * invR;
      var dy2 = dy * dy;
      if (dy2 >= 1) continue;
      for (var x = x0; x <= x1; x++) {
        var dx = (x - cx) * invR;
        var d2 = dx * dx + dy2;
        if (d2 >= 1) continue;
        var falloff = (1 - d2);
        var a = falloff * falloff * alphaScale;
        var idx = (y * w + x) * 4;
        rgba[idx] = clamp(Math.round(lerp(rgba[idx], r, a)), 0, 255);
        rgba[idx + 1] = clamp(Math.round(lerp(rgba[idx + 1], g, a)), 0, 255);
        rgba[idx + 2] = clamp(Math.round(lerp(rgba[idx + 2], b, a)), 0, 255);
      }
    }
  }

  function renderSceneIntoBuffer(rgba, w, h, meta, camOpts) {
    var pal = meta.palette;
    var seed = meta.seed;
    var cam = camOpts || {};
    var panX = Number(cam.panX || 0);
    var panY = Number(cam.panY || 0);
    var zoom = clamp(Number(cam.zoom || 1), 0.7, 1.5);
    var invZoom = 1 / zoom;
    var phase = Number(cam.phase || 0);

    var sunX = 0.72 + panX * 0.15;
    var sunY = 0.28 + panY * 0.1;
    var horizonY = 0.68;
    var invWm1 = 1 / Math.max(1, w - 1);
    var invHm1 = 1 / Math.max(1, h - 1);
    var aspect = h / Math.max(1, w);
    var isCyber = meta.theme === 'cyberpunk';
    var hasWater = Boolean(pal.water);

    var skyTopR = pal.skyTop[0], skyTopG = pal.skyTop[1], skyTopB = pal.skyTop[2];
    var skyBotR = pal.skyBottom[0], skyBotG = pal.skyBottom[1], skyBotB = pal.skyBottom[2];
    var sunR = pal.sunColor[0], sunG = pal.sunColor[1], sunB = pal.sunColor[2];
    var mFarR = pal.mountainFar[0], mFarG = pal.mountainFar[1], mFarB = pal.mountainFar[2];
    var mNearR = pal.mountainNear[0], mNearG = pal.mountainNear[1], mNearB = pal.mountainNear[2];
    var flR = pal.floorColor[0], flG = pal.floorColor[1], flB = pal.floorColor[2];

    // Precompute X-dependent coordinates & terrain silhouettes once per frame (saves h× redundant trig/noise)
    var nxArr = new Float32Array(w);
    var uArr = new Float32Array(w);
    var farHArr = new Float32Array(w);
    var nearHArr = new Float32Array(w);
    var vxSqArr = new Float32Array(w);
    var sunDxArr = new Float32Array(w);
    var sunSpecXArr = new Float32Array(w);
    for (var px = 0; px < w; px++) {
      var nx0 = px * invWm1;
      var u0 = (nx0 - 0.5) * invZoom + 0.5 + panX;
      nxArr[px] = nx0;
      uArr[px] = u0;
      var vx0 = nx0 - 0.5;
      vxSqArr[px] = vx0 * vx0;
      var sdx = nx0 - sunX;
      sunDxArr[px] = sdx * sdx;
      sunSpecXArr[px] = Math.exp(-Math.abs(sdx) * 6.5) * 0.72;
      if (isCyber) {
        farHArr[px] = 0.45 + 0.16 * hash2(Math.floor((u0 + 2) * 14), 1, seed);
        nearHArr[px] = 0.52 + 0.13 * hash2(Math.floor((u0 + 3) * 10), 7, seed + 5);
      } else {
        farHArr[px] = 0.54 + 0.11 * Math.sin(u0 * 6.5 + 1.2) + 0.06 * valueNoise2d(u0 * 5.0, 2.0, seed + 31);
        nearHArr[px] = 0.61 + 0.07 * Math.cos(u0 * 8.2 - 0.5) + 0.04 * valueNoise2d(u0 * 8.0, 5.0, seed + 71);
      }
    }

    var cloudPhaseX = phase * 0.18;
    var wavePhase = phase * 3.2;

    // 1. Sky + horizon + clouds + terrain + foreground pass
    for (var y = 0; y < h; y++) {
      var ny = y * invHm1;
      var v = (ny - 0.5) * invZoom + 0.5 + panY;
      var vCloud = v * 5.2;
      var skyT = ny >= horizonY ? 1 : (ny <= 0 ? 0 : ny / horizonY);
      var skyPow = Math.pow(skyT, 0.85);
      var baseR = skyTopR + (skyBotR - skyTopR) * skyPow;
      var baseG = skyTopG + (skyBotG - skyTopG) * skyPow;
      var baseB = skyTopB + (skyBotB - skyTopB) * skyPow;
      var dy = (ny - sunY) * aspect;
      var dySq = dy * dy;
      var vy = ny - 0.5;
      var vySq = vy * vy;
      var aboveHorizon = ny < horizonY;
      var inFarBand = ny <= horizonY + 0.04;
      var inNearBand = ny <= horizonY + 0.02;
      var belowHorizon = ny > horizonY;
      var wt = belowHorizon ? (ny - horizonY) / (1 - horizonY) : 0;
      var cloudWeight = (1 - skyT * 0.45) * 0.55;
      var waterBaseR = hasWater ? (flR + (skyBotR - flR) * (0.25 * (1 - wt))) : 0;
      var waterBaseG = hasWater ? (flG + (skyBotG - flG) * (0.25 * (1 - wt))) : 0;
      var waterBaseB = hasWater ? (flB + (skyBotB - flB) * (0.25 * (1 - wt))) : 0;
      var rowOff = y * w * 4;

      for (var x = 0; x < w; x++) {
        var u = uArr[x];
        var sunDist = Math.sqrt(sunDxArr[x] + dySq);
        var sunMix = Math.exp(-sunDist * 4.5) * 0.65;
        if (sunDist < 0.075) sunMix += smoothstep(0.075, 0.055, sunDist) * 0.92;
        if (sunMix > 1) sunMix = 1;

        var r = baseR + (sunR - baseR) * sunMix;
        var g = baseG + (sunG - baseG) * sunMix;
        var b = baseB + (sunB - baseB) * sunMix;

        // Subtle FBM clouds / nebulae above horizon
        if (aboveHorizon) {
          var cloudN = fbm2d(u * 4.2 + cloudPhaseX, vCloud, seed + 17, 3);
          if (cloudN > 0.52) {
            var cloudMask = smoothstep(0.52, 0.78, cloudN) * cloudWeight;
            r += (sunR - r) * cloudMask;
            g += (sunG - g) * cloudMask;
            b += (sunB - b) * cloudMask;
          }
        }

        // Far mountain / city silhouette
        if (inFarBand && ny > farHArr[x]) {
          r += (mFarR - r) * 0.88;
          g += (mFarG - g) * 0.88;
          b += (mFarB - b) * 0.88;
        }

        // Near silhouette
        if (inNearBand && ny > nearHArr[x]) {
          r += (mNearR - r) * 0.94;
          g += (mNearG - g) * 0.94;
          b += (mNearB - b) * 0.94;
        }

        // Water reflection or foreground terrain
        if (belowHorizon) {
          if (hasWater) {
            var wave = Math.sin((u * 42 + wavePhase) + 8 * valueNoise2d(u * 12, ny * 24, seed)) * 0.5 + 0.5;
            var spec = sunSpecXArr[x] * wave;
            r = waterBaseR + spec * sunR;
            g = waterBaseG + spec * sunG;
            b = waterBaseB + spec * sunB;
          } else {
            var gr = 1 - wt * 0.22 + valueNoise2d(u * 16, v * 16, seed + 101) * 0.18;
            r = flR * gr;
            g = flG * gr;
            b = flB * gr;
          }
        }

        // Subtle cinema vignette
        var vigDist = (vxSqArr[x] + vySq) * 0.55;
        var vig = 1 - (vigDist > 0.35 ? 0.35 : vigDist);
        var idx = rowOff + (x << 2);
        var rv = r * vig;
        var gv = g * vig;
        var bv = b * vig;
        rgba[idx] = rv <= 0 ? 0 : (rv >= 255 ? 255 : (rv + 0.5) | 0);
        rgba[idx + 1] = gv <= 0 ? 0 : (gv >= 255 ? 255 : (gv + 0.5) | 0);
        rgba[idx + 2] = bv <= 0 ? 0 : (bv >= 255 ? 255 : (bv + 0.5) | 0);
        rgba[idx + 3] = 255;
      }
    }

    // 2. Bokeh / Stars / Petals overlay
    var prng = createPrng(seed + 991);
    var pCount = 26;
    for (var i = 0; i < pCount; i++) {
      var bx = (prng() + phase * (0.04 + (i % 5) * 0.015)) % 1;
      var by = (prng() + (meta.theme === 'snow' || meta.theme === 'sakura' ? phase * 0.08 : 0)) % 1;
      var rad = (0.01 + prng() * 0.032) * Math.min(w, h);
      var op = 0.25 + prng() * 0.55;
      drawFilledCircle(
        rgba,
        w,
        h,
        bx * w,
        by * h,
        rad,
        pal.particle[0],
        pal.particle[1],
        pal.particle[2],
        op
      );
    }
  }

  /**
   * Generate a multi-layered procedural illustration into RGBA Uint8ClampedArray.
   */
  function synthesizeProceduralArtworkRgba(prompt, width, height, opts) {
    var options = opts || {};
    var w = clamp(Math.round(Number(width || 512)), 64, 1024);
    var h = clamp(Math.round(Number(height || 512)), 64, 1024);
    var meta = parseCreativePrompt(prompt, 'image_gen', options.studentName || '');
    var rgba = new Uint8ClampedArray(w * h * 4);
    renderSceneIntoBuffer(rgba, w, h, meta, {
      panX: 0,
      panY: 0,
      zoom: 1,
      phase: (meta.seed % 100) * 0.03,
    });
    return {
      rgba: rgba,
      width: w,
      height: h,
      theme: meta.theme,
      mood: meta.mood,
      seed: meta.seed,
      palette: meta.palette,
    };
  }

  var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function uint8ToBase64(bytes) {
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    }
    var out = [];
    var len = bytes.length;
    for (var i = 0; i < len; i += 3) {
      var a = bytes[i];
      var b = i + 1 < len ? bytes[i + 1] : 0;
      var c = i + 2 < len ? bytes[i + 2] : 0;
      var trip = (a << 16) | (b << 8) | c;
      out.push(
        B64_CHARS.charAt((trip >> 18) & 63),
        B64_CHARS.charAt((trip >> 12) & 63),
        i + 1 < len ? B64_CHARS.charAt((trip >> 6) & 63) : '=',
        i + 2 < len ? B64_CHARS.charAt(trip & 63) : '='
      );
    }
    return out.join('');
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function writeAscii(view, offset, str) {
    for (var i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  /**
   * Compose polyphonic multi-track music (pad + melody + bass + soft percussion + stereo reverb)
   * and encode as standard 16-bit stereo RIFF PCM WAV.
   */
  function synthesizeMusicWav(prompt, opts) {
    var options = opts || {};
    var meta = parseCreativePrompt(prompt, 'music_gen', options.studentName || '');
    var sampleRate = clamp(Math.round(Number(options.sampleRate || 22050)), 16000, 48000);
    var maxDur = clamp(Number(options.maxDurationSec || 20), 2, 24);
    var durationSec = clamp(Number(options.durationSec || 10), 2, maxDur);
    var bpm = meta.bpm;
    var nSamples = Math.max(1, Math.floor(durationSec * sampleRate));

    var mixL = new Float32Array(nSamples);
    var mixR = new Float32Array(nSamples);
    var prng = createPrng(meta.seed + 313);

    // Musical scales (MIDI base around C4 = 60 / D4 = 62 / F3 = 53)
    var rootMidi = meta.mood === 'ambient' || meta.mood === 'musicbox' ? 60 : 57;
    var scale = meta.mood === 'jazz'
      ? [0, 2, 3, 5, 7, 9, 10, 12]
      : (meta.mood === 'lofi' || meta.mood === 'piano'
        ? [0, 2, 4, 7, 9, 12, 14, 16]
        : [0, 2, 4, 5, 7, 9, 11, 12]);
    var chords = meta.mood === 'jazz'
      ? [[2, 5, 9, 12], [7, 11, 14, 17], [0, 4, 7, 11], [9, 12, 16, 19]]
      : [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];

    var secPerBeat = 60 / bpm;
    var beatsTotal = Math.ceil(durationSec / secPerBeat);
    var TWO_PI = 2 * Math.PI;
    var invSr = 1 / sampleRate;

    // 1. Warm Chord Pads + Bass per bar (4 beats per chord — hoisted angular frequencies)
    var chordBars = Math.ceil(beatsTotal / 2);
    for (var b = 0; b < chordBars; b++) {
      var t0 = b * 2 * secPerBeat;
      var t1 = Math.min(durationSec, (b + 1) * 2 * secPerBeat);
      if (t0 >= durationSec) break;
      var chord = chords[b % chords.length];
      var s0 = Math.floor(t0 * sampleRate);
      var s1 = Math.min(nSamples, Math.floor(t1 * sampleRate));
      var len = Math.max(1, s1 - s0);
      var invLen = 1 / len;
      var bassOmega = TWO_PI * midiToFreq(rootMidi - 12 + chord[0]);
      var chordLen = chord.length;
      var invChordLen = 0.22 / chordLen;
      var chordW1 = new Float64Array(chordLen);
      var chordW2 = new Float64Array(chordLen);
      for (var ci0 = 0; ci0 < chordLen; ci0++) {
        var cf = midiToFreq(rootMidi + chord[ci0]);
        chordW1[ci0] = TWO_PI * cf;
        chordW2[ci0] = TWO_PI * cf * 1.003;
      }

      for (var i = s0; i < s1; i++) {
        var rel = (i - s0) * invLen;
        var env = smoothstep(0, 0.14, rel) * (1 - smoothstep(0.82, 1.0, rel));
        var t = i * invSr;
        var padVal = 0;
        for (var ci = 0; ci < chordLen; ci++) {
          padVal += Math.sin(chordW1[ci] * t) + 0.25 * Math.sin(chordW2[ci] * t);
        }
        padVal *= invChordLen * env;
        var bassVal = Math.sin(bassOmega * t) * env * 0.2;
        mixL[i] += padVal * 0.92 + bassVal;
        mixR[i] += padVal * 1.08 + bassVal;
      }
    }

    // 2. Melodic Notes (8th-note steps)
    var stepSec = secPerBeat * 0.5;
    var stepCount = Math.floor(durationSec / stepSec);
    var isChiptune = meta.mood === 'chiptune';
    var isMusicBox = meta.mood === 'musicbox';

    for (var st = 0; st < stepCount; st++) {
      if (prng() < 0.24 && st > 0) continue; // natural rests
      var nt0 = st * stepSec;
      var ntLen = Math.min(durationSec - nt0, stepSec * (prng() < 0.35 ? 1.8 : 0.9));
      var ns0 = Math.floor(nt0 * sampleRate);
      var ns1 = Math.min(nSamples, Math.floor((nt0 + ntLen) * sampleRate));
      var degree = scale[Math.floor(prng() * scale.length)];
      var octaveShift = prng() < 0.22 ? 12 : 0;
      var freq = midiToFreq(rootMidi + 12 + degree + octaveShift);
      var w1 = TWO_PI * freq;
      var w2 = w1 * 2;
      var w3 = w1 * 3;
      var decayRate = isMusicBox ? -5.5 : -3.2;
      var pan = 0.35 + prng() * 0.3;
      var panL = 0.28 * (1 - pan * 0.35);
      var panR = 0.28 * (0.65 + pan * 0.35);

      for (var j = ns0; j < ns1; j++) {
        var dt = (j - ns0) * invSr;
        var nEnv = smoothstep(0, 0.012, dt) * Math.exp(dt * decayRate);
        var wave;
        if (isChiptune) {
          var ph = (freq * dt) % 1;
          wave = ph < 0.5 ? 0.8 : -0.8;
        } else if (isMusicBox) {
          wave = Math.sin(w1 * dt) + 0.32 * Math.sin(w2 * dt);
        } else {
          wave = Math.sin(w1 * dt) + 0.24 * Math.sin(w2 * dt) + 0.1 * Math.sin(w3 * dt);
        }
        var sample = wave * nEnv;
        mixL[j] += sample * panL;
        mixR[j] += sample * panR;
      }

      // Gentle soft percussion on lofi/upbeat/jazz/chiptune
      if (meta.mood !== 'ambient' && meta.mood !== 'musicbox' && (st % 2 === 0)) {
        var isKick = (st % 4 === 0);
        var drumEnd = Math.min(nSamples, ns0 + Math.floor(0.11 * sampleRate));
        for (var k = ns0; k < drumEnd; k++) {
          var kdt = (k - ns0) / sampleRate;
          if (isKick) {
            var kFreq = 125 * Math.exp(-kdt * 26) + 42;
            var kVal = Math.sin(2 * Math.PI * kFreq * kdt) * Math.exp(-kdt * 18) * 0.22;
            mixL[k] += kVal;
            mixR[k] += kVal;
          } else {
            var noise = (prng() * 2 - 1) * Math.exp(-kdt * 48) * 0.06;
            mixL[k] += noise * 0.85;
            mixR[k] += noise * 1.15;
          }
        }
      }
    }

    // 3. Stereo Schroeder delay & gentle fade in/out + tanh soft limiter
    var delayL = Math.max(1, Math.floor(sampleRate * 0.047));
    var delayR = Math.max(1, Math.floor(sampleRate * 0.061));
    var fadeSamples = Math.min(Math.floor(sampleRate * 0.5), Math.floor(nSamples * 0.15));
    for (var s = 0; s < nSamples; s++) {
      if (s >= delayL) mixL[s] += mixR[s - delayL] * 0.24;
      if (s >= delayR) mixR[s] += mixL[s - delayR] * 0.24;

      var fEnv = 1;
      if (s < fadeSamples) fEnv = s / Math.max(1, fadeSamples);
      else if (s > nSamples - fadeSamples) fEnv = (nSamples - s) / Math.max(1, fadeSamples);

      mixL[s] = Math.tanh(mixL[s] * fEnv * 1.15);
      mixR[s] = Math.tanh(mixR[s] * fEnv * 1.15);
    }

    // 4. Encode standard 44-byte RIFF PCM16 stereo WAV
    var dataBytes = nSamples * 4;
    var wavBytes = new Uint8Array(44 + dataBytes);
    var view = new DataView(wavBytes.buffer);
    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true);  // AudioFormat = 1 (PCM)
    view.setUint16(22, 2, true);  // NumChannels = 2
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 4, true); // ByteRate = sampleRate * 2 * 2
    view.setUint16(32, 4, true);  // BlockAlign = 4
    view.setUint16(34, 16, true); // BitsPerSample = 16
    writeAscii(view, 36, 'data');
    view.setUint32(40, dataBytes, true);

    for (var wIdx = 0; wIdx < nSamples; wIdx++) {
      var il = clamp(Math.round(mixL[wIdx] * 32767), -32768, 32767);
      var ir = clamp(Math.round(mixR[wIdx] * 32767), -32768, 32767);
      var byteOff = 44 + wIdx * 4;
      view.setInt16(byteOff, il, true);
      view.setInt16(byteOff + 2, ir, true);
    }

    // 5. Compute 64-bin amplitude peaks for UI waveform bar rendering
    var numBins = 64;
    var peaks = [];
    var binStep = Math.max(1, Math.floor(nSamples / numBins));
    for (var pb = 0; pb < numBins; pb++) {
      var bStart = pb * binStep;
      var bEnd = Math.min(nSamples, bStart + binStep);
      var maxAmp = 0;
      for (var si = bStart; si < bEnd; si += Math.max(1, Math.floor((bEnd - bStart) / 16))) {
        var amp = Math.max(Math.abs(mixL[si]), Math.abs(mixR[si]));
        if (amp > maxAmp) maxAmp = amp;
      }
      peaks.push(Number(clamp(maxAmp, 0.05, 1).toFixed(3)));
    }

    var base64 = uint8ToBase64(wavBytes);
    return {
      wavBytes: wavBytes,
      base64: base64,
      dataUrl: 'data:audio/wav;base64,' + base64,
      sampleRate: sampleRate,
      channels: 2,
      durationSec: Number(durationSec.toFixed(2)),
      bpm: bpm,
      theme: meta.theme,
      mood: meta.mood,
      peaks: peaks,
    };
  }

  /**
   * Build a 3-scene persona-consistent short-video storyboard plan.
   */
  function buildVideoStoryboardPlan(prompt, opts) {
    var options = opts || {};
    var studentName = String(options.studentName || '学生');
    var totalDur = clamp(Number(options.durationSec || 6), 4, 8);
    var meta = parseCreativePrompt(prompt, 'video_gen', studentName);
    var segDur = Number((totalDur / 3).toFixed(2));

    var baseCaptions = Array.isArray(options.captions) && options.captions.length >= 3
      ? options.captions
      : [
          '开场空镜：' + (meta.prompt ? meta.prompt.slice(0, 22) : meta.theme + ' 光影初现'),
          '情绪推移：' + studentName + ' 伴随镜头缓推记录这一刻',
          '余韵定格：晚风与星光留存于记忆相册',
        ];

    return {
      prompt: meta.prompt,
      theme: meta.theme,
      mood: meta.mood,
      seed: meta.seed,
      palette: meta.palette,
      durationSec: totalDur,
      scenes: [
        { index: 0, title: 'Scene 1 · 开场', caption: String(baseCaptions[0]), cameraMove: 'pan_right', durationSec: segDur },
        { index: 1, title: 'Scene 2 · 推移', caption: String(baseCaptions[1]), cameraMove: 'zoom_in', durationSec: segDur },
        { index: 2, title: 'Scene 3 · 定格', caption: String(baseCaptions[2]), cameraMove: 'pull_out', durationSec: segDur },
      ],
    };
  }

  /**
   * Render a single animated video frame into a reusable or freshly allocated RGBA buffer.
   * Keeps peak video memory bounded to O(width * height * 4) regardless of frame count.
   */
  function renderVideoFrameRgba(plan, frameIdx, totalFrames, width, height, targetRgba) {
    var w = clamp(Math.round(Number(width || 480)), 64, 1280);
    var h = clamp(Math.round(Number(height || 270)), 64, 720);
    var out = targetRgba && targetRgba.length >= w * h * 4
      ? targetRgba
      : new Uint8ClampedArray(w * h * 4);

    var nTotal = Math.max(2, Number(totalFrames || 48));
    var fIdx = clamp(Math.floor(Number(frameIdx || 0)), 0, nTotal - 1);
    var progress = fIdx / (nTotal - 1);

    var sceneFloat = progress * 3;
    var sceneIdx = Math.min(2, Math.floor(sceneFloat));
    var sceneT = sceneFloat - sceneIdx;

    var panX = 0;
    var panY = 0;
    var zoom = 1;
    if (sceneIdx === 0) {
      panX = -0.1 + sceneT * 0.2;
      zoom = 1.0 + sceneT * 0.08;
    } else if (sceneIdx === 1) {
      panY = -0.04 + sceneT * 0.08;
      zoom = 1.08 + sceneT * 0.14;
    } else {
      panX = 0.08 - sceneT * 0.08;
      zoom = 1.22 - sceneT * 0.16;
    }

    var meta = {
      theme: (plan && plan.theme) || 'sakura',
      mood: (plan && plan.mood) || 'piano',
      seed: (plan && plan.seed) || 2026,
      palette: (plan && plan.palette) || THEMES.sakura,
    };

    renderSceneIntoBuffer(out, w, h, meta, {
      panX: panX,
      panY: panY,
      zoom: zoom,
      phase: progress * 4.5,
    });

    // Soft crossfade envelope at clip start/end and between scene cuts
    var fadeEdge = Math.min(1, progress * 12) * Math.min(1, (1 - progress) * 12);
    var cutDip = sceneIdx > 0 && sceneT < 0.08 ? 0.72 + (sceneT / 0.08) * 0.28 : 1;
    var scale = fadeEdge * cutDip;
    if (scale < 0.999) {
      for (var i = 0; i < w * h * 4; i += 4) {
        out[i] = Math.round(out[i] * scale);
        out[i + 1] = Math.round(out[i + 1] * scale);
        out[i + 2] = Math.round(out[i + 2] * scale);
      }
    }

    return {
      rgba: out,
      width: w,
      height: h,
      frameIdx: fIdx,
      sceneIndex: sceneIdx,
      progress: Number(progress.toFixed(4)),
    };
  }

  return {
    THEMES: THEMES,
    parseCreativePrompt: parseCreativePrompt,
    synthesizeProceduralArtworkRgba: synthesizeProceduralArtworkRgba,
    synthesizeMusicWav: synthesizeMusicWav,
    buildVideoStoryboardPlan: buildVideoStoryboardPlan,
    renderVideoFrameRgba: renderVideoFrameRgba,
    _uint8ToBase64: uint8ToBase64,
  };
});
