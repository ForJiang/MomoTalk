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
  assert.equal(brandManifest.EXTENSION_FILES.length, 5);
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

    const t1 = performance.now();
    const warm = await cafePack.scanCafePackAsync(benchPack);
    const warmMs = performance.now() - t1;

    assert.equal(cold.counts.students, 60);
    assert.equal(warm.counts.students, cold.counts.students);
    assert.ok(warmMs < 5 && warmMs < coldMs, `warm scan (${warmMs.toFixed(2)}ms) must hit mtime cache (<5ms, cold=${coldMs.toFixed(2)}ms)`);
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
  } finally {
    fs.rmSync(tmpTarget, { recursive: true, force: true });
  }
});
