'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { EXTENSION_FILES, FJ_ASSETS } = require('../core/brand-manifest');

const PROJECT_DIR = path.resolve(__dirname, '..');
const WORKSPACE_DIR = path.resolve(PROJECT_DIR, '..');
const WEB_DIR = path.join(WORKSPACE_DIR, 'Web');
const ANDROID_ASSETS_DIR = path.join(WORKSPACE_DIR, 'android', 'app', 'src', 'main', 'assets');
const PAGES_DIR = path.join(WORKSPACE_DIR, 'ForJiang.github.io', 'public', 'MomoTalk');

const ARGV = process.argv.slice(2);
const DO_WEB = ARGV.includes('--web') || ARGV.length === 0;
const DO_ANDROID = ARGV.includes('--android');
const DO_PAGES = ARGV.includes('--pages');
const DO_CHECK = ARGV.includes('--check');

const CORE_AGENT_FILES = [
  'agent-catalog.js',
  'agent-tools.js',
  'agent-router.js',
  'agent-phase2.js',
  'agent-mcp.js',
  'agent-phase3.js',
  'agent-media-index.js',
  'agent-media-synth.js',
  'agent-phase4.js',
  'agent-react-loop.js',
  'weixin-ilink.js',
  'agent-openclaw.js',
];

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function syncWeb() {
  if (!fs.existsSync(WEB_DIR)) {
    console.warn('[sync] Web/ directory not found, skipping:', WEB_DIR);
    return;
  }
  execFileSync(process.execPath, [path.join(PROJECT_DIR, 'web', 'build-pages.js'), WEB_DIR, '--preserve', '--with-core'], {
    cwd: PROJECT_DIR,
    stdio: 'inherit',
  });
}

function syncAndroid() {
  if (!fs.existsSync(ANDROID_ASSETS_DIR)) {
    console.warn('[sync] Android assets directory not found, skipping:', ANDROID_ASSETS_DIR);
    return;
  }
  // Preserve android/ bridge directory while syncing shared extensions, www resources, cafe, core, and brand assets
  for (const sub of ['resources', 'cafe', 'ext', 'core', '__fj', 'docs']) {
    fs.rmSync(path.join(ANDROID_ASSETS_DIR, sub), { recursive: true, force: true });
  }
  copyDir(path.join(PROJECT_DIR, 'www', 'resources'), path.join(ANDROID_ASSETS_DIR, 'resources'));
  copyDir(path.join(PROJECT_DIR, 'www', 'cafe'), path.join(ANDROID_ASSETS_DIR, 'cafe'));
  fs.mkdirSync(path.join(ANDROID_ASSETS_DIR, 'ext'), { recursive: true });
  for (const f of EXTENSION_FILES) {
    fs.copyFileSync(path.join(PROJECT_DIR, f), path.join(ANDROID_ASSETS_DIR, 'ext', f));
  }
  fs.mkdirSync(path.join(ANDROID_ASSETS_DIR, 'core'), { recursive: true });
  for (const cf of CORE_AGENT_FILES) {
    if (fs.existsSync(path.join(PROJECT_DIR, 'core', cf))) {
      fs.copyFileSync(path.join(PROJECT_DIR, 'core', cf), path.join(ANDROID_ASSETS_DIR, 'core', cf));
    }
  }
  for (const [urlKey, meta] of Object.entries(FJ_ASSETS)) {
    const dst = path.join(ANDROID_ASSETS_DIR, urlKey.replace(/^\/+/, ''));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(PROJECT_DIR, ...meta.rel), dst);
  }
  const pdfDst = path.join(ANDROID_ASSETS_DIR, 'docs', 'deploy-guide.pdf');
  fs.mkdirSync(path.dirname(pdfDst), { recursive: true });
  fs.copyFileSync(path.join(PROJECT_DIR, 'build', 'docs', 'MomoTalk-部署指南.pdf'), pdfDst);
  console.log('[sync] Synced shared extensions & assets into Android:', ANDROID_ASSETS_DIR);
}

function syncPages() {
  if (!fs.existsSync(path.dirname(PAGES_DIR))) {
    console.warn('[sync] ForJiang.github.io/public not found, skipping:', PAGES_DIR);
    return;
  }
  execFileSync(process.execPath, [path.join(PROJECT_DIR, 'web', 'build-pages.js'), PAGES_DIR], {
    cwd: PROJECT_DIR,
    stdio: 'inherit',
  });
}

function checkWebParity() {
  const mismatches = [];
  if (fs.existsSync(WEB_DIR)) {
    for (const f of EXTENSION_FILES) {
      const a = path.join(PROJECT_DIR, f);
      const b = path.join(WEB_DIR, 'ext', f);
      if (!fs.existsSync(b) || sha256File(a) !== sha256File(b)) {
        mismatches.push(`ext/${f}`);
      }
    }
    for (const ent of fs.readdirSync(path.join(PROJECT_DIR, 'core'), { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      const f = ent.name;
      const a = path.join(PROJECT_DIR, 'core', f);
      const b = path.join(WEB_DIR, 'core', f);
      if (!fs.existsSync(b) || sha256File(a) !== sha256File(b)) {
        mismatches.push(`core/${f}`);
      }
    }
    for (const f of ['web-bridge.js', 'web-post.js']) {
      const a = path.join(PROJECT_DIR, 'web', f);
      const b = path.join(WEB_DIR, 'web', f);
      if (!fs.existsSync(b) || sha256File(a) !== sha256File(b)) {
        mismatches.push(`web/${f}`);
      }
    }
    for (const f of ['momotalk.css', 'running_datas.json', 'chat_screenshot.js']) {
      const a = path.join(PROJECT_DIR, 'www', 'resources', f);
      const b = path.join(WEB_DIR, 'resources', f);
      if (!fs.existsSync(b) || sha256File(a) !== sha256File(b)) {
        mismatches.push(`resources/${f}`);
      }
    }
    for (const f of ['cafe-engine.js', 'cafe-ai.js', 'cafe-assets.js', 'index.html']) {
      const a = path.join(PROJECT_DIR, 'www', 'cafe', f);
      const b = path.join(WEB_DIR, 'cafe', f);
      if (!fs.existsSync(b) || sha256File(a) !== sha256File(b)) {
        mismatches.push(`cafe/${f}`);
      }
    }
  } else {
    console.log('[sync:check] Web/ sibling directory absent (standalone CI checkout), skipping Web/ check.');
  }
  if (mismatches.length) {
    console.error('[sync:check] Drift detected between project/ and Web/:', mismatches);
    process.exit(1);
  }
  console.log('[sync:check] Zero drift verified between project/ and Web/.');
}

if (DO_CHECK) {
  checkWebParity();
} else {
  if (DO_WEB) syncWeb();
  if (DO_ANDROID) syncAndroid();
  if (DO_PAGES) syncPages();
}
