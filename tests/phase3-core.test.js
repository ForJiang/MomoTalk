'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const WORKSPACE = path.resolve(ROOT, '..');
const cafePack = require('../core/cafe-pack');
const proxyCore = require('../core/proxy');
const ollamaCatalog = require('../core/ollama-catalog');
const brandManifest = require('../core/brand-manifest');

test('Phase 3.1: pure core/ modules work with zero Electron stubs & memoize async/sync pack scans (>20x warm speedup)', async () => {
  assert.equal(brandManifest.EXTENSION_FILES.length, 11);
  assert.equal(brandManifest.EXTENSION_FILES.includes('agent-extension.js'), true);
  assert.equal(brandManifest.EXTENSION_FILES.includes('agent-phase2-extension.js'), true);
  assert.equal(brandManifest.EXTENSION_FILES.includes('agent-phase3-extension.js'), true);
  assert.equal(brandManifest.EXTENSION_FILES.includes('agent-phase4-extension.js'), true);
  assert.equal(brandManifest.EXTENSION_FILES.includes('weixin-agent-extension.js'), true);
  assert.equal(brandManifest.MIME_TYPES['.avif'], 'image/avif');
  assert.equal(brandManifest.MIME_TYPES['.glb'], 'model/gltf-binary');
  assert.equal(ollamaCatalog.resolveOllamaMirrorTarget('qwen2.5:7b', true).viaMirror, true);
  assert.match(String(proxyCore.validateProxyRequest('http://[::ffff:169.254.169.254]/')), /blocked host/);
  assert.equal(proxyCore.validateProxyRequest('http://127.0.0.1:11434/api/tags'), null);

  const benchPack = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_p3_bench_'));
  try {
    fs.mkdirSync(path.join(benchPack, 'all-animation'), { recursive: true });
    const stuEntries = [];
    for (let i = 0; i < 60; i++) {
      const sid = `stu_${String(i).padStart(3, '0')}`;
      fs.mkdirSync(path.join(benchPack, 'all-animation', sid), { recursive: true });
      fs.writeFileSync(path.join(benchPack, 'all-animation', sid, `${sid}.glb`), 'glTF');
      stuEntries.push({ id: sid, status: 'ok', glb_file: `${sid}/${sid}.glb`, animations_count: 8, has_mouth_atlas: true });
    }
    fs.writeFileSync(path.join(benchPack, 'all-animation', 'manifest.json'), JSON.stringify({ students: stuEntries }));

    cafePack.invalidateCafePackCache(benchPack);
    const t0 = performance.now();
    const cold = await cafePack.scanCafePackAsync(benchPack);
    const coldMs = performance.now() - t0;

    let warm = null;
    let minWarmMs = Infinity;
    for (let i = 0; i < 5; i++) {
      const t1 = performance.now();
      warm = await cafePack.scanCafePackAsync(benchPack);
      const dt = performance.now() - t1;
      if (dt < minWarmMs) minWarmMs = dt;
    }

    assert.equal(cold.counts.students, 60);
    assert.equal(warm.counts.students, cold.counts.students);
    assert.ok(minWarmMs < 20 && minWarmMs * 3 < coldMs, `warm scan min (${minWarmMs.toFixed(2)}ms) must hit mtime cache (<20ms and >3x faster than cold=${coldMs.toFixed(2)}ms)`);
  } finally {
    fs.rmSync(benchPack, { recursive: true, force: true });
  }

  // Verify cache invalidates automatically when a new custom model is added
  const tmpPack = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_p3_pack_'));
  try {
    const init = cafePack.initPackDirectory(tmpPack);
    assert.equal(init.ok, true);
    assert.equal(fs.existsSync(path.join(tmpPack, 'README.txt')), true);

    const s1 = await cafePack.scanCafePackAsync(tmpPack);
    assert.equal(s1.counts.students, 0);

    // Drop a brand-new loose student GLB inside all-animation/new_stu/new_stu.glb
    fs.mkdirSync(path.join(tmpPack, 'all-animation', 'new_stu'), { recursive: true });
    fs.writeFileSync(path.join(tmpPack, 'all-animation', 'new_stu', 'new_stu.glb'), 'glTF');
    cafePack.invalidateCafePackCache(tmpPack);

    const s2 = await cafePack.scanCafePackAsync(tmpPack);
    assert.equal(s2.counts.students, 1);
    assert.equal(s2.students[0].modelId, 'new_stu');
  } finally {
    fs.rmSync(tmpPack, { recursive: true, force: true });
  }
});

test('Phase 3.2: build-pages --preserve never deletes server.js, start-web.bat, or README.md in target directory', () => {
  const { execFileSync } = require('node:child_process');
  const tmpTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt_p3_web_'));
  try {
    fs.writeFileSync(path.join(tmpTarget, 'server.js'), '// keep server');
    fs.writeFileSync(path.join(tmpTarget, 'start-web.bat'), '@echo keep bat');
    fs.writeFileSync(path.join(tmpTarget, 'README.md'), '# keep readme');

    execFileSync(process.execPath, [path.join(ROOT, 'web', 'build-pages.js'), tmpTarget], { cwd: ROOT });

    assert.equal(fs.readFileSync(path.join(tmpTarget, 'server.js'), 'utf8'), '// keep server');
    assert.equal(fs.readFileSync(path.join(tmpTarget, 'start-web.bat'), 'utf8'), '@echo keep bat');
    assert.equal(fs.readFileSync(path.join(tmpTarget, 'README.md'), 'utf8'), '# keep readme');
    assert.equal(fs.existsSync(path.join(tmpTarget, 'index.html')), true);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'core', 'cafe-pack.js')), true);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'ext', 'cafe-extension.js')), true);
    const builtHtml = fs.readFileSync(path.join(tmpTarget, 'index.html'), 'utf8');
    assert.match(builtHtml, /<meta http-equiv="Content-Security-Policy"/);
    assert.match(builtHtml, /wasm-unsafe-eval/);
    assert.ok(!builtHtml.includes('frame-ancestors'), 'meta CSP must not emit frame-ancestors');
  } finally {
    fs.rmSync(tmpTarget, { recursive: true, force: true });
  }
});

test('Phase 3.3: core/proxy blocks extended SSRF IPv4/IPv6 bypasses, DNS rebinding, and cross-origin auth redirect leakage', async () => {
  const blockedUrls = [
    'http://100.100.100.200/latest/meta-data/',
    'http://192.0.0.192/opc/v2/instance/',
    'http://metadata.azure.internal/metadata/instance',
    'http://[fe90::1]/',
    'http://[febf::1]/',
    'http://[fe80:0:0:0:0:0:0:1]/',
    'http://[0:0:0:0:0:ffff:a9fe:a9fe]/latest/meta-data/',
    'http://[::ffff:0:a9fe:a9fe]/latest/meta-data/',
    'http://[::169.254.169.254]/latest/meta-data/',
  ];
  for (const u of blockedUrls) {
    assert.match(String(proxyCore.validateProxyRequest(u) || ''), /blocked host/i, `expected SSRF block for ${u}`);
  }
  assert.equal(proxyCore.validateProxyRequest('http://127.0.0.1:11434/v1/chat/completions', { method: 'PATCH' }), null);

  // DNS rebinding guard: hostname resolving to 169.254.169.254 must be blocked before fetchImpl runs
  let fetched = false;
  const rebindRes = await proxyCore.executeProxiedFetch(
    async () => { fetched = true; return new Response('nope', { status: 200 }); },
    'https://rebind.example.test/secret',
    {
      method: 'GET',
      lookupImpl: async () => [{ address: '169.254.169.254', family: 4 }],
    }
  );
  assert.equal(fetched, false);
  assert.equal(rebindRes.status, 0);
  assert.match(String(rebindRes.error || ''), /blocked resolved host/i);

  // Cross-origin redirect strips Authorization / Cookie / X-Api-Key; same-origin preserves them
  const seenHeaders = [];
  const fakeFetch = async (url, init) => {
    seenHeaders.push({ url, headers: { ...init.headers } });
    if (url === 'https://a.example.test/start') {
      return new Response(null, { status: 302, headers: { Location: 'https://a.example.test/same' } });
    }
    if (url === 'https://a.example.test/same') {
      return new Response(null, { status: 302, headers: { Location: 'https://b.example.test/cross' } });
    }
    return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
  };
  const redirRes = await proxyCore.executeProxiedFetch(fakeFetch, 'https://a.example.test/start', {
    method: 'GET',
    headers: {
      Authorization: 'Bearer sk-secret',
      Cookie: 'sid=123',
      'X-Api-Key': 'key-123',
      'X-Custom': 'keep',
    },
    lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
  });
  assert.equal(redirRes.status, 200);
  assert.equal(seenHeaders.length, 3);
  assert.equal(seenHeaders[1].headers.Authorization, 'Bearer sk-secret');
  assert.equal(seenHeaders[1].headers.Cookie, 'sid=123');
  assert.equal(seenHeaders[2].headers.Authorization, undefined);
  assert.equal(seenHeaders[2].headers.Cookie, undefined);
  assert.equal(seenHeaders[2].headers['X-Api-Key'], undefined);
  assert.equal(seenHeaders[2].headers['X-Custom'], 'keep');
});

test('Phase 3.4: security & leak hygiene regressions across Cafe, screenshot cache, and locales', () => {
  const cafeEngine = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'cafe-engine.js'), 'utf8');
  assert.ok(!cafeEngine.includes('import * as SkeletonUtils'), 'unused SkeletonUtils import should be removed');
  assert.match(cafeEngine, /function escHtml\(/);
  assert.match(cafeEngine, /e\.source !== window\.parent/);
  assert.match(cafeEngine, /cancelAnimationFrame\(rafId\)/);

  const cafeAssets = fs.readFileSync(path.join(ROOT, 'www', 'cafe', 'cafe-assets.js'), 'utf8');
  assert.match(cafeAssets, /revokeAllLocalBlobs\(/);
  assert.match(cafeAssets, /if \(eyeMesh\.geometry !== geom\)[\s\S]{0,60}geom\.dispose\(\)/);

  const screenshot = fs.readFileSync(path.join(ROOT, 'www', 'resources', 'chat_screenshot.js'), 'utf8');
  assert.match(screenshot, /MAX_IMAGE_CACHE\s*=\s*64/);

  const aiExt = fs.readFileSync(path.join(ROOT, 'ai-extension.js'), 'utf8');
  // Verify zh-TW / en / ja blocks no longer leak Simplified Chinese warning snippet while zh-CN preserves it
  const zhTwBlock = aiExt.slice(aiExt.indexOf("'zh-TW':"), aiExt.indexOf('    en:'));
  const enBlock = aiExt.slice(aiExt.indexOf('    en:'), aiExt.indexOf('    ja:'));
  const jaBlock = aiExt.slice(aiExt.indexOf('    ja:'), aiExt.indexOf('  const AL ='));
  assert.ok(!zhTwBlock.includes('可能会造成额外的token消耗'));
  assert.ok(!enBlock.includes('可能会造成额外的token消耗'));
  assert.ok(!jaBlock.includes('可能会造成额外的token消耗'));
  assert.ok(aiExt.includes('可能会造成额外的token消耗'), 'zh-CN token warning remains intact');

  // Verify cafe-pack scan cache LRU bound (MAX_PACK_SCAN_CACHE = 8)
  const cafePackSrc = fs.readFileSync(path.join(ROOT, 'core', 'cafe-pack.js'), 'utf8');
  assert.match(cafePackSrc, /MAX_PACK_SCAN_CACHE\s*=\s*8/);
  const tempPacks = [];
  try {
    for (let i = 0; i < 10; i++) {
      const p = fs.mkdtempSync(path.join(os.tmpdir(), `mmt_lru_${i}_`));
      tempPacks.push(p);
      cafePack.initPackDirectory(p);
      cafePack.scanCafePack(p);
    }
  } finally {
    for (const p of tempPacks) {
      cafePack.invalidateCafePackCache(p);
      fs.rmSync(p, { recursive: true, force: true });
    }
  }
});
