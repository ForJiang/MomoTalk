'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const synth = require(path.join(ROOT, 'core', 'agent-media-synth.js'));
const phase4 = require(path.join(ROOT, 'core', 'agent-phase4.js'));
const tools = require(path.join(ROOT, 'core', 'agent-tools.js'));
const manifest = require(path.join(ROOT, 'core', 'brand-manifest.js'));
const { verifyCleanPackages } = require(path.join(ROOT, 'scripts', 'verify-clean-packages.js'));

function createMockSingleSlotBridge({ initiallyLoadedLlm = 'qwen2.5-1.5b', maxConcurrentHeavy = 1 } = {}) {
  let slot = initiallyLoadedLlm
    ? { loaded: true, engineKind: 'llama_cpp', modelId: initiallyLoadedLlm, estimatedRamMB: 1100 }
    : null;
  let peakResidentCount = slot ? 1 : 0;
  const events = [];

  return {
    getEvents: () => events.slice(),
    getPeakResidentCount: () => peakResidentCount,
    getSlot: () => slot,
    activeSlot: async () => (slot ? { ...slot } : { loaded: false }),
    unload: async () => {
      if (slot) events.push(`unload:${slot.engineKind}:${slot.modelId}`);
      slot = null;
    },
    acquireCreativeSlot: async ({ kind, estimatedRamMB }) => {
      const unloadedPrevious = Boolean(slot && slot.loaded);
      if (slot) {
        events.push(`unload:${slot.engineKind}:${slot.modelId}`);
        slot = null;
      }
      slot = { loaded: true, engineKind: 'creative', modelId: kind, estimatedRamMB };
      events.push(`acquire:creative:${kind}`);
      const activeCount = slot ? 1 : 0;
      if (activeCount > peakResidentCount) peakResidentCount = activeCount;
      assert.ok(activeCount <= maxConcurrentHeavy, 'OOM hazard: >1 heavy slot resident!');
      return { ok: true, unloadedPrevious, slot };
    },
    releaseCreativeSlot: async () => {
      if (slot && slot.engineKind === 'creative') {
        events.push(`release:creative:${slot.modelId}`);
        slot = null;
      }
      return { ok: true };
    },
  };
}

test('Phase 4 Media Synth: procedural artwork RGBA, RIFF PCM16 stereo WAV & bounded storyboard frames', () => {
  const art = synth.synthesizeProceduralArtworkRgba('海边日落晚霞樱花', 128, 96, { studentName: '星野' });
  assert.equal(art.width, 128);
  assert.equal(art.height, 96);
  assert.equal(art.rgba.length, 128 * 96 * 4);
  assert.equal(art.theme, 'sunset');
  assert.equal(art.rgba[3], 255);

  const wav = synth.synthesizeMusicWav('咖啡厅午后 Lo-Fi 92bpm', {
    studentName: '星野',
    durationSec: 4,
    sampleRate: 22050,
    maxDurationSec: 10,
  });
  assert.equal(wav.channels, 2);
  assert.equal(wav.sampleRate, 22050);
  assert.equal(wav.bpm, 92);
  assert.equal(wav.peaks.length, 64);
  assert.ok(wav.dataUrl.startsWith('data:audio/wav;base64,'));
  assert.equal(Buffer.from(wav.wavBytes.buffer, 0, 4).toString('ascii'), 'RIFF');
  assert.equal(Buffer.from(wav.wavBytes.buffer, 8, 4).toString('ascii'), 'WAVE');
  assert.equal(wav.wavBytes.length, 44 + 4 * 22050 * 4);

  const plan = synth.buildVideoStoryboardPlan('星空下的夜市', { studentName: '爱莉', durationSec: 6 });
  assert.equal(plan.scenes.length, 3);
  const reusable = new Uint8ClampedArray(160 * 90 * 4);
  const f0 = synth.renderVideoFrameRgba(plan, 0, 24, 160, 90, reusable);
  const fLast = synth.renderVideoFrameRgba(plan, 23, 24, 160, 90, reusable);
  assert.equal(f0.rgba, reusable);
  assert.equal(f0.sceneIndex, 0);
  assert.equal(fLast.sceneIndex, 2);
});

test('Path 1 (Mobile Offline Edge): unloads resident LLM before creative synthesis, stays single-slot Zero-OOM, and releases in finally', async () => {
  for (const kind of ['image_gen', 'music_gen', 'video_gen']) {
    const bridge = createMockSingleSlotBridge({ initiallyLoadedLlm: 'qwen2.5-1.5b' });
    const card = await phase4.executeCreativeGeneration({
      kind,
      prompt: '樱花树下的夕阳笔记 88bpm',
      student: { name: '小鸟游星野' },
      prefs: { routeMode: 'local' },
      capabilities: { totalRamGB: 4, nativeRuntime: true },
      localAiBridge: bridge,
    });

    assert.equal(card.routeUsed, 'local_offline');
    assert.equal(card.unloadedLlmBeforeGen, true);
    assert.equal(bridge.getPeakResidentCount(), 1);
    assert.equal(bridge.getSlot(), null, 'creative slot MUST be released after completion');
    assert.deepEqual(bridge.getEvents(), [
      'unload:llama_cpp:qwen2.5-1.5b',
      `acquire:creative:${kind}`,
      `release:creative:${kind}`,
    ]);
    assert.equal(card.budget.tier, '4gb');
  }

  // Error inside offlineSynthFn still releases slot cleanly via finally
  const errBridge = createMockSingleSlotBridge({ initiallyLoadedLlm: 'qwen2.5-0.5b' });
  await assert.rejects(
    phase4.executeCreativeGeneration({
      kind: 'image_gen',
      prompt: 'test error cleanup',
      student: { name: '白子' },
      prefs: { routeMode: 'local' },
      capabilities: { totalRamGB: 4 },
      localAiBridge: errBridge,
      offlineSynthFn: async () => {
        assert.equal(errBridge.getSlot().engineKind, 'creative');
        throw new Error('simulated synth failure');
      },
    }),
    /simulated synth failure/
  );
  assert.equal(errBridge.getSlot(), null, 'slot MUST still be released when synthesis throws');
});

test('Path 2 (LAN Desktop Node + Offline Fallback): serves OpenAI/SD-WebUI/Audio via LAN without unloading mobile LLM, then falls back cleanly when LAN goes down', async () => {
  const samplePngB64 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('base64');
  let force404OnOpenAiImages = false;

  const srv = http.createServer((req, res) => {
    let rawBody = '';
    req.on('data', (c) => { rawBody += c; });
    req.on('end', () => {
      if (req.url === '/v1/images/generations') {
        if (force404OnOpenAiImages) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'try sdapi' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ b64_json: samplePngB64 }] }));
        return;
      }
      if (req.url === '/sdapi/v1/txt2img') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ images: [samplePngB64] }));
        return;
      }
      if (req.url === '/v1/audio/generations') {
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        res.end(Buffer.from('RIFFdemoWAVE'));
        return;
      }
      if (req.url === '/v1/video/generations') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ url: 'http://127.0.0.1/clip.mp4' }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const lanRequestFn = async ({ url, method = 'GET', headers = {}, body }) => {
    const resp = await fetch(url, { method, headers, body, redirect: 'manual' });
    const ab = await resp.arrayBuffer();
    const mime = String(resp.headers.get('content-type') || '').split(';')[0];
    const isBin = mime.startsWith('audio/') || mime.startsWith('image/') || mime.startsWith('video/');
    return {
      ok: resp.ok,
      status: resp.status,
      mime,
      b64: isBin ? Buffer.from(ab).toString('base64') : undefined,
      text: isBin ? undefined : Buffer.from(ab).toString('utf8'),
      error: resp.ok ? undefined : `HTTP ${resp.status}`,
    };
  };

  try {
    // 1. OpenAI LAN Image generation preserves mobile LLM resident slot
    const bridgeLan = createMockSingleSlotBridge({ initiallyLoadedLlm: 'qwen2.5-1.5b' });
    const cardImg = await phase4.executeCreativeGeneration({
      kind: 'image_gen',
      prompt: '赛博朋克阿拜多斯夜景',
      student: { name: '白子' },
      prefs: { routeMode: 'auto', lanUrl: baseUrl },
      capabilities: { totalRamGB: 6 },
      localAiBridge: bridgeLan,
      lanRequestFn,
    });
    assert.equal(cardImg.routeUsed, 'lan_desktop');
    assert.equal(cardImg.unloadedLlmBeforeGen, false);
    assert.equal(cardImg.meta.engine, 'lan-openai-images');
    assert.equal(bridgeLan.getSlot().modelId, 'qwen2.5-1.5b');
    assert.deepEqual(bridgeLan.getEvents(), []);

    // 2. SD-WebUI fallback on same LAN server
    force404OnOpenAiImages = true;
    const cardSd = await phase4.executeCreativeGeneration({
      kind: 'image_gen',
      prompt: '樱花咖啡厅',
      student: { name: '日奈' },
      prefs: { routeMode: 'auto', lanUrl: baseUrl },
      capabilities: { totalRamGB: 6 },
      localAiBridge: bridgeLan,
      lanRequestFn,
    });
    assert.equal(cardSd.routeUsed, 'lan_desktop');
    assert.equal(cardSd.meta.engine, 'lan-sdwebui');

    // 3. Music & Video via LAN
    const cardMusic = await phase4.executeCreativeGeneration({
      kind: 'music_gen',
      prompt: 'Lo-Fi 咖啡厅',
      student: { name: '芹香' },
      prefs: { routeMode: 'auto', lanUrl: baseUrl },
      capabilities: { totalRamGB: 8 },
      localAiBridge: bridgeLan,
      lanRequestFn,
    });
    assert.equal(cardMusic.routeUsed, 'lan_desktop');
    assert.ok(cardMusic.audioUrl.startsWith('data:audio/wav;base64,'));
  } finally {
    await new Promise((r) => srv.close(r));
  }

  // 4. Now LAN server is closed -> auto mode MUST fall back to Mobile Offline Edge AND unload LLM to prevent OOM
  const fallbackBridge = createMockSingleSlotBridge({ initiallyLoadedLlm: 'qwen2.5-1.5b' });
  const fallbackCard = await phase4.executeCreativeGeneration({
    kind: 'music_gen',
    prompt: '雨夜八音盒',
    student: { name: '爱莉' },
    prefs: { routeMode: 'auto', lanUrl: baseUrl },
    capabilities: { totalRamGB: 4 },
    localAiBridge: fallbackBridge,
    lanRequestFn,
  });
  assert.equal(fallbackCard.routeUsed, 'local_offline_fallback');
  assert.equal(fallbackCard.fallbackFromLan, true);
  assert.equal(fallbackCard.unloadedLlmBeforeGen, true);
  assert.ok(fallbackCard.audioUrl.startsWith('data:audio/wav;base64,'));
  assert.equal(fallbackBridge.getSlot(), null);
});

test('validateLanDesktopEndpoint blocks cloud metadata, link-local, 0.0.0.0, public plain HTTP, and file schemes', () => {
  assert.equal(phase4.validateLanDesktopEndpoint('http://192.168.1.25:8188').ok, true);
  assert.equal(phase4.validateLanDesktopEndpoint('http://127.0.0.1:11434/v1').ok, true);
  assert.equal(phase4.validateLanDesktopEndpoint('http://my-pc.local:7860').ok, true);
  assert.equal(phase4.validateLanDesktopEndpoint('https://api.example.com/v1').ok, true);

  for (const bad of [
    'http://169.254.169.254/latest/meta-data',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://0.0.0.0:8080',
    'http://[::ffff:169.254.169.254]/',
    'http://[fe80::1]/',
    'http://8.8.8.8/v1',
    'file:///etc/passwd',
    'http://user:pass@192.168.1.2:8188',
  ]) {
    assert.equal(phase4.validateLanDesktopEndpoint(bad).ok, false, `expected blocked: ${bad}`);
  }
});

test('Phase 4 tool promotion, natural intents, 4-host wiring, clean-room & zero .glb/.gltf verification', () => {
  assert.equal(tools.PHASE4_TOOLS.length, 3);
  assert.deepEqual(
    tools.PHASE4_TOOLS.map((t) => t.id),
    ['image_gen', 'music_gen', 'video_gen']
  );
  assert.equal(tools.ROADMAP_TOOLS.length, 0);

  assert.equal(tools.detectNaturalToolIntent('/draw 海边夕阳')?.toolId, 'image_gen');
  assert.equal(tools.detectNaturalToolIntent('/music Lo-Fi 钢琴')?.toolId, 'music_gen');
  assert.equal(tools.detectNaturalToolIntent('/video 星空回忆')?.toolId, 'video_gen');
  assert.equal(tools.detectNaturalToolIntent('帮我画一张樱花树下的咖啡厅插画')?.toolId, 'image_gen');
  assert.equal(tools.detectNaturalToolIntent('请帮我写一首温柔的Lo-Fi音乐')?.toolId, 'music_gen');
  assert.equal(tools.detectNaturalToolIntent('帮我做一个海边晚霞短视频')?.toolId, 'video_gen');
  assert.equal(tools.detectNaturalToolIntent('今天背景音乐好好听，晚霞也真美'), null);

  assert.equal(manifest.EXTENSION_FILES.length, 11);
  assert.ok(manifest.EXTENSION_FILES.includes('agent-phase4-extension.js'));

  const checkPaths = [
    path.join(ROOT, 'core', 'agent-media-synth.js'),
    path.join(ROOT, 'core', 'agent-phase4.js'),
    path.join(ROOT, 'agent-phase4-extension.js'),
    path.join(ROOT, 'scripts', 'verify-clean-packages.js'),
  ];
  for (const fp of checkPaths) {
    assert.ok(fs.existsSync(fp), `missing Phase 4 file: ${fp}`);
    const txt = fs.readFileSync(fp, 'utf8');
    assert.ok(!/LLM-Hub|PolyForm/i.test(txt), `clean-room violation in ${fp}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('agent-phase4-extension.js'));
  assert.ok(pkg.scripts['verify:no-glb']);
  assert.match(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'), /mmt-agent:lan-creative-request/);
  assert.match(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'), /mmt-localai:acquire-creative-slot/);
  assert.match(fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8'), /acquireCreativeSlot/);

  const report = verifyCleanPackages();
  assert.equal(report.ok, true, `unexpected model files: ${report.violations.join(', ')}`);
  assert.equal(report.glbCount, 0);
  assert.equal(report.gltfCount, 0);
});
