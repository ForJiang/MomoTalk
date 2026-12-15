'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const phase2 = require(path.join(ROOT, 'core', 'agent-phase2.js'));
const phase3 = require(path.join(ROOT, 'core', 'agent-phase3.js'));
const mediaIdx = require(path.join(ROOT, 'core', 'agent-media-index.js'));
const tools = require(path.join(ROOT, 'core', 'agent-tools.js'));
const manifest = require(path.join(ROOT, 'core', 'brand-manifest.js'));

function makeSolidImage(w, h, r, g, b, a = 255) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    buf[o] = r;
    buf[o + 1] = g;
    buf[o + 2] = b;
    buf[o + 3] = a;
  }
  return buf;
}

test('upscaleRgbaImage resizes 2x and 4x cleanly and enforces maxSide cap', () => {
  const w = 16;
  const h = 12;
  const rgba = makeSolidImage(w, h, 40, 80, 120, 255);
  // Add bright contrasting pattern in bottom-right quadrant
  for (let y = 6; y < h; y++) {
    for (let x = 8; x < w; x++) {
      const o = (y * w + x) * 4;
      rgba[o] = 240;
      rgba[o + 1] = 220;
      rgba[o + 2] = 60;
    }
  }

  const up2 = phase3.upscaleRgbaImage(rgba, w, h, { scale: 2, sharpen: 0.35 });
  assert.equal(up2.width, 32);
  assert.equal(up2.height, 24);
  assert.equal(up2.rgba.length, 32 * 24 * 4);
  assert.equal(up2.rgba[3], 255);

  const up4 = phase3.upscaleRgbaImage(rgba, w, h, { scale: 4, sharpen: 0.25 });
  assert.equal(up4.width, 64);
  assert.equal(up4.height, 48);

  // Max side clamp check (1200x800 * 4 -> capped at 2048 wide)
  const large = new Uint8ClampedArray(1200 * 800 * 4);
  const capped = phase3.upscaleRgbaImage(large, 1200, 800, { scale: 4, sharpen: 0 });
  assert.equal(capped.width, 2048);
  assert.ok(capped.height <= 2048 && capped.height >= 1364);
});

test('removeBackgroundRgba clears connected border background while keeping foreground and enclosed highlights', () => {
  const w = 24;
  const h = 24;
  const rgba = makeSolidImage(w, h, 248, 248, 248, 255);

  // Colored foreground ring [6..17, 6..17] with enclosed white inner patch [10..13, 10..13]
  for (let y = 6; y <= 17; y++) {
    for (let x = 6; x <= 17; x++) {
      const o = (y * w + x) * 4;
      const inHighlight = x >= 10 && x <= 13 && y >= 10 && y <= 13;
      if (!inHighlight) {
        rgba[o] = 210;
        rgba[o + 1] = 45;
        rgba[o + 2] = 75;
      }
    }
  }

  const res = phase3.removeBackgroundRgba(rgba, w, h, { tolerance: 36, featherPx: 2 });
  assert.equal(res.width, w);
  assert.equal(res.height, h);
  assert.ok(res.removedPixels > 200);
  // Corners must be transparent
  assert.equal(res.rgba[3], 0);
  assert.equal(res.rgba[((h - 1) * w + (w - 1)) * 4 + 3], 0);
  // Deep foreground must stay opaque
  assert.equal(res.rgba[(8 * w + 8) * 4 + 3], 255);
  // Enclosed interior white highlight must remain untouched by flood fill
  assert.equal(res.rgba[(12 * w + 12) * 4 + 3], 255);
});

test('inpaintRgbaWithMask fills brushed regions from surroundings without touching unmasked pixels', () => {
  const w = 20;
  const h = 20;
  const rgba = makeSolidImage(w, h, 80, 145, 225, 255);
  // Place red distractor block at [7..12, 7..12]
  for (let y = 7; y <= 12; y++) {
    for (let x = 7; x <= 12; x++) {
      const o = (y * w + x) * 4;
      rgba[o] = 245;
      rgba[o + 1] = 25;
      rgba[o + 2] = 25;
    }
  }

  // Test 1-channel alpha mask + 4-channel RGBA canvas mask
  const mask1Ch = new Uint8Array(w * h);
  const mask4Ch = new Uint8ClampedArray(w * h * 4);
  for (let y = 7; y <= 12; y++) {
    for (let x = 7; x <= 12; x++) {
      const i = y * w + x;
      mask1Ch[i] = 255;
      mask4Ch[i * 4] = 229;
      mask4Ch[i * 4 + 3] = 200;
    }
  }

  const r1 = phase3.inpaintRgbaWithMask(rgba, mask1Ch, w, h, { iterations: 48 });
  const r4 = phase3.inpaintRgbaWithMask(rgba, mask4Ch, w, h, { iterations: 48 });
  assert.equal(r1.inpaintedPixels, 36);
  assert.equal(r4.inpaintedPixels, 36);

  // Unmasked pixel stays identical
  assert.equal(r1.rgba[0], 80);
  assert.equal(r1.rgba[1], 145);
  assert.equal(r1.rgba[2], 225);

  // Center of erased block converges close to surrounding sky blue (80, 145, 225)
  const centerIdx = (10 * w + 10) * 4;
  assert.ok(r1.rgba[centerIdx] < 105, `expected low red after inpaint, got ${r1.rgba[centerIdx]}`);
  assert.ok(r1.rgba[centerIdx + 2] > 200, `expected high blue after inpaint, got ${r1.rgba[centerIdx + 2]}`);
  assert.ok(r4.rgba[centerIdx] < 105 && r4.rgba[centerIdx + 2] > 200);
});

test('buildCompareCardDescriptor produces valid interactive compare card schema', () => {
  const card = phase3.buildCompareCardDescriptor({
    toolId: 'image_upscale',
    studentName: '星野',
    studentNote: '老师，超分完成啦！',
    beforeUrl: '/u/before.png',
    afterUrl: '/u/after.png',
    beforeDims: { width: 200, height: 150 },
    afterDims: { width: 400, height: 300 },
  });
  assert.equal(card.kind, 'image_compare');
  assert.equal(card.toolId, 'image_upscale');
  assert.equal(card.afterDims.width, 400);
});

test('extractColorAndMoodTags and createMediaIndex support pause/resume persistence and hybrid search', () => {
  const warmRed = makeSolidImage(16, 16, 240, 60, 45, 255);
  const coolBlue = makeSolidImage(16, 16, 30, 80, 210, 255);

  const warmInfo = mediaIdx.extractColorAndMoodTags(warmRed, 16, 16);
  const coolInfo = mediaIdx.extractColorAndMoodTags(coolBlue, 16, 16);
  assert.equal(warmInfo.hueBins.length, 12);
  assert.ok(warmInfo.tags.includes('暖色调'));
  assert.ok(coolInfo.tags.includes('蓝色'));
  assert.ok(coolInfo.tags.includes('冷色调'));

  const idx = mediaIdx.createMediaIndex();
  idx.upsertItem({
    id: 'img_1',
    type: 'image',
    name: 'sunset_cafe.png',
    url: '/u/img_1.png',
    colorTags: warmInfo.tags,
    summary: '夕阳咖啡厅暖色调写真',
  });
  idx.setCursorIndex(1);
  idx.pause();
  const saved = idx.toJSON();
  assert.equal(saved.paused, true);
  assert.equal(saved.cursorIndex, 1);

  const restored = mediaIdx.createMediaIndex(saved);
  assert.equal(restored.isPaused(), true);
  restored.resume();
  restored.upsertItem({
    id: 'img_2',
    type: 'image',
    name: 'abydos_night.png',
    url: '/u/img_2.png',
    colorTags: coolInfo.tags,
    summary: '蓝天夜晚星野',
  });

  const hits = restored.search('蓝色 夜晚');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 'img_2');
});

test('createVideoIndexSession pauses mid-stream, serializes checkpoint, and resumes with zero duplicate frames', async () => {
  const session = mediaIdx.createVideoIndexSession({
    videoId: 'vid_demo',
    name: 'demo.mp4',
    url: 'blob:demo',
    durationSec: 10,
    stepSec: 2,
  });

  const gridA = new Array(16).fill(0.2);
  const gridB = new Array(16).fill(0.21); // static frame compared to gridA
  const gridC = new Array(16).fill(0.8);

  const cpMid = await session.run(async (t) => {
    if (t === 4) session.pause();
    return {
      summary: `scene at ${t}s`,
      tags: t >= 6 ? ['烟花', '高潮'] : ['街景'],
      lumaGrid: t === 0 ? gridA : (t === 2 ? gridB : gridC),
      forceKeep: t === 2 ? false : true,
    };
  });

  // t=2 had delta 0.01 < 0.015 and was skipped; t=0 and t=4 kept; nextTimestampSec === 6
  assert.equal(cpMid.status, 'paused');
  assert.equal(cpMid.nextTimestampSec, 6);
  assert.deepEqual(
    cpMid.frames.map((f) => f.timestampSec),
    [0, 4]
  );

  // Resume from serialized checkpoint in a fresh session instance
  const roundtripCp = JSON.parse(JSON.stringify(cpMid));
  const resumed = mediaIdx.createVideoIndexSession(null, roundtripCp);
  resumed.resume();
  const cpDone = await resumed.run(async (t) => ({
    summary: t === 8 ? '烟花绽放瞬间' : `scene at ${t}s`,
    tags: t >= 8 ? ['烟花', '夜景'] : ['街景'],
    lumaGrid: new Array(16).fill(t * 0.1),
    forceKeep: true,
  }));

  assert.equal(cpDone.status, 'completed');
  assert.deepEqual(
    cpDone.frames.map((f) => f.timestampSec),
    [0, 4, 6, 8, 10]
  );

  const momentHits = resumed.searchMoments('00:08 烟花', 3);
  assert.ok(momentHits.length >= 1);
  assert.equal(momentHits[0].timestampSec, 8);
});

test('clampTrimRange clamps out-of-range and inverted bounds strictly within durationSec', () => {
  const c1 = mediaIdx.clampTrimRange(-5, 99, 14.5);
  assert.deepEqual(c1, { startSec: 0, endSec: 14.5, durationSec: 14.5, trimmedDurationSec: 14.5 });

  const c2 = mediaIdx.clampTrimRange(10, 4, 15);
  assert.deepEqual(c2, { startSec: 4, endSec: 10, durationSec: 15, trimmedDurationSec: 6 });

  const c3 = mediaIdx.clampTrimRange(5, 5, 10);
  assert.ok(c3.endSec - c3.startSec >= 0.25);

  assert.throws(() => mediaIdx.clampTrimRange(0, 2, 0), /positive/);
});

test('Phase 3 tools promotion & natural intent detection avoids false positives', () => {
  assert.equal(tools.PHASE3_TOOLS.length, 5);
  assert.deepEqual(
    tools.PHASE3_TOOLS.map((t) => t.id),
    ['image_upscale', 'bg_remove', 'object_eraser', 'media_search', 'video_moment']
  );
  assert.deepEqual(
    tools.ROADMAP_TOOLS.map((t) => t.id),
    []
  );

  const up = tools.detectNaturalToolIntent('/upscale 4x');
  assert.equal(up.toolId, 'image_upscale');
  assert.equal(up.params.scale, 4);
  assert.equal(up.params.inChat, true);

  const upZh = tools.detectNaturalToolIntent('帮我把这张图4倍变清晰');
  assert.equal(upZh.toolId, 'image_upscale');
  assert.equal(upZh.params.scale, 4);

  const bg = tools.detectNaturalToolIntent('帮我把这张照片去掉背景');
  assert.equal(bg.toolId, 'bg_remove');
  assert.equal(bg.params.inChat, true);

  const er = tools.detectNaturalToolIntent('帮我消除照片里的路人');
  assert.equal(er.toolId, 'object_eraser');
  assert.equal(er.params.openModal, true);

  assert.equal(tools.detectNaturalToolIntent('/media 蓝天')?.toolId, 'media_search');
  assert.equal(tools.detectNaturalToolIntent('/moment 01:12')?.toolId, 'video_moment');

  // Casual roleplay conversation MUST NOT be hijacked
  assert.equal(
    tools.detectNaturalToolIntent('今天的咖啡厅背景音乐好温柔，我最喜欢星野这张照片啦~'),
    null
  );
});

test('All 4 hosts wire Phase 3 scripts cleanly and remain clean-room GPL-3.0', () => {
  assert.equal(manifest.EXTENSION_FILES.length, 11);
  assert.ok(manifest.EXTENSION_FILES.includes('agent-phase3-extension.js'));
  assert.ok(manifest.EXTENSION_FILES.includes('agent-phase4-extension.js'));

  const checkFiles = [
    path.join(ROOT, 'core', 'agent-phase3.js'),
    path.join(ROOT, 'core', 'agent-media-index.js'),
    path.join(ROOT, 'agent-phase3-extension.js'),
    path.join(ROOT, 'package.json'),
    path.join(ROOT, 'main.js'),
    path.join(ROOT, 'preload.js'),
    path.join(ROOT, 'web', 'build-pages.js'),
    path.join(ROOT, 'web', 'web-bridge.js'),
    path.join(ROOT, 'web', 'web-post.js'),
    path.join(ROOT, 'scripts', 'sync-targets.js'),
  ];

  for (const fp of checkFiles) {
    assert.ok(fs.existsSync(fp), `missing Phase 3 file: ${fp}`);
    const txt = fs.readFileSync(fp, 'utf8');
    assert.ok(!/LLM-Hub|PolyForm/i.test(txt), `clean-room violation in ${fp}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('agent-phase3-extension.js'));
  assert.match(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'), /mmt-agent:save-image-gallery/);
  assert.match(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'), /mmt-agent:trim-export-video/);
  assert.match(fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8'), /saveImageToGallery/);

  const androidExporter = path.resolve(ROOT, '..', 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'zakosensei', 'momotalk', 'AndroidMediaExporter.kt');
  if (fs.existsSync(androidExporter)) {
    const ktxt = fs.readFileSync(androidExporter, 'utf8');
    assert.match(ktxt, /MediaMuxer/);
    assert.match(ktxt, /MediaStore\.Video\.Media/);
    assert.match(ktxt, /MediaStore\.Images\.Media/);
  }
});
