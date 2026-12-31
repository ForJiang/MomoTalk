'use strict';

const fs = require('fs');
const path = require('path');
const { EXTENSION_FILES, FJ_ASSETS, createFjBrand } = require('../core/brand-manifest');

const ROOT = path.resolve(__dirname, '..');
const ARGV = process.argv.slice(2);
const positionalOut = ARGV.find((a) => !a.startsWith('--'));
const OUT = path.resolve(ROOT, positionalOut || '_web_dist');
const PRESERVE_EXISTING = ARGV.includes('--preserve') || fs.existsSync(path.join(OUT, 'server.js'));
const INCLUDE_CORE = ARGV.includes('--with-core') || fs.existsSync(path.join(OUT, 'server.js'));

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function copyFile(srcRel, dstRel) {
  const s = path.join(ROOT, srcRel);
  const d = path.join(OUT, dstRel);
  fs.mkdirSync(path.dirname(d), { recursive: true });
  fs.copyFileSync(s, d);
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version || '1.33.5').trim();

if (!PRESERVE_EXISTING) {
  fs.rmSync(OUT, { recursive: true, force: true });
} else {
  // Clean managed asset subdirectories only; NEVER wipe server.js, start-web.bat, or README.md
  for (const managedSub of ['resources', 'cafe', 'ext', 'web', '__fj', 'docs', 'core']) {
    fs.rmSync(path.join(OUT, managedSub), { recursive: true, force: true });
  }
}
fs.mkdirSync(OUT, { recursive: true });

// 1. Static resources, extensions, and optional shared core/ for local Web server
copyDir(path.join(ROOT, 'www', 'resources'), path.join(OUT, 'resources'));
if (fs.existsSync(path.join(ROOT, 'www', 'cafe'))) {
  copyDir(path.join(ROOT, 'www', 'cafe'), path.join(OUT, 'cafe'));
}
if (INCLUDE_CORE) {
  copyDir(path.join(ROOT, 'core'), path.join(OUT, 'core'));
} else {
  for (const cf of ['agent-catalog.js', 'agent-tools.js', 'agent-router.js', 'agent-phase2.js', 'agent-mcp.js', 'agent-phase3.js', 'agent-media-index.js', 'agent-media-synth.js', 'agent-phase4.js', 'agent-react-loop.js', 'weixin-ilink.js', 'agent-openclaw.js']) {
    if (fs.existsSync(path.join(ROOT, 'core', cf))) {
      copyFile(path.join('core', cf), path.join('core', cf));
    }
  }
}
for (const f of EXTENSION_FILES) {
  copyFile(f, path.join('ext', f));
}
for (const f of ['web-bridge.js', 'web-post.js']) {
  copyFile(path.join('web', f), path.join('web', f));
}

// 2. Brand / contributor assets & deploy guide PDF (driven by single core/brand-manifest.js)
for (const [urlKey, meta] of Object.entries(FJ_ASSETS)) {
  copyFile(path.join(...meta.rel), urlKey.replace(/^\/+/, ''));
}
copyFile('build/docs/MomoTalk-部署指南.pdf', 'docs/deploy-guide.pdf');

// 3. Inject Web bridge & extensions into index.html
const rawHtml = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
const headTarget = '<meta charset="UTF-8">';
const bodyTarget = '</body>';
if (!rawHtml.includes(headTarget) || !rawHtml.includes(bodyTarget)) {
  throw new Error('Unexpected www/index.html structure');
}

const fjWebBrand = createFjBrand('.', `v${version} Web`);
const vq = encodeURIComponent(version);
const webSecurityMeta =
  '<meta name="referrer" content="no-referrer">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob: https: http:; media-src \'self\' data: blob:; connect-src \'self\' data: blob: https: http:; frame-src \'self\' blob: data:; worker-src \'self\' blob:; object-src \'none\'; base-uri \'self\'">';
const headSnippet =
  webSecurityMeta +
  '<style id="mmt-web-preboot">html,body{margin:0;padding:0;background:#fff}html.mmt-dark,html.mmt-dark body{background:#121214}html.mmt-booting .app-container{opacity:0!important;visibility:hidden!important}</style>' +
  `<script>(function(){var r=document.documentElement;r.classList.add('mmt-booting');try{if(localStorage.getItem('mmt_theme_v1')==='dark'){r.classList.add('mmt-dark');r.dataset.mmtTheme='dark';r.style.colorScheme='dark';}}catch(e){}if(!window.__mmtRevealTimer){window.__mmtRevealTimer=setTimeout(function(){r.classList.remove('mmt-booting');},1500);}var S={'zh-CN':1,'zh-TW':1,en:1,ja:1},loc='';try{loc=localStorage.getItem('mmt_locale')||'';}catch(e){}if(!S[loc]){var l=String(navigator.language||'zh-CN').replace('_','-').toLowerCase();if(l.indexOf('zh-tw')===0||l.indexOf('zh-hk')===0||l.indexOf('zh-mo')===0||l.indexOf('hant')>=0)loc='zh-TW';else if(l.indexOf('zh')===0)loc='zh-CN';else if(l.indexOf('ja')===0)loc='ja';else if(l.indexOf('en')===0)loc='en';else loc='zh-CN';}window.__MMT_WEB=true;window.__MMT_LOCALE=loc;window.__MMT_FJ=${JSON.stringify(fjWebBrand)};})();</script>` +
  `<script src="./web/web-bridge.js?v=${vq}"></script><script src="./ext/mmt-locale.js?v=${vq}"></script>`;

const bodySnippet =
  `<script src="./core/agent-catalog.js?v=${vq}"></script><script src="./core/agent-tools.js?v=${vq}"></script><script src="./core/agent-router.js?v=${vq}"></script><script src="./core/agent-phase2.js?v=${vq}"></script><script src="./core/agent-mcp.js?v=${vq}"></script><script src="./core/agent-phase3.js?v=${vq}"></script><script src="./core/agent-media-index.js?v=${vq}"></script><script src="./core/agent-media-synth.js?v=${vq}"></script><script src="./core/agent-phase4.js?v=${vq}"></script><script src="./core/agent-react-loop.js?v=${vq}"></script><script src="./core/weixin-ilink.js?v=${vq}"></script><script src="./core/agent-openclaw.js?v=${vq}"></script><script src="./ext/voice-extension.js?v=${vq}"></script><script src="./ext/ai-extension.js?v=${vq}"></script><script src="./ext/mmt-features.js?v=${vq}"></script><script src="./ext/cafe-extension.js?v=${vq}"></script><script src="./ext/wallpaper-extension.js?v=${vq}"></script><script src="./ext/agent-extension.js?v=${vq}"></script><script src="./ext/agent-phase2-extension.js?v=${vq}"></script><script src="./ext/agent-phase3-extension.js?v=${vq}"></script><script src="./ext/agent-phase4-extension.js?v=${vq}"></script><script src="./ext/weixin-agent-extension.js?v=${vq}"></script><script src="./web/web-post.js?v=${vq}"></script>`;

const outHtml = rawHtml
  .replace(/<meta\s+name="referrer"\s+content="no-referrer"\s*>\s*/i, '')
  .replace(headTarget, () => headTarget + '\n' + headSnippet)
  .replace(/<div\s+class="nav-add"[\s\S]*?<\/div>\s*/i, '')
  .replace(bodyTarget, () => bodySnippet + '\n' + bodyTarget);

fs.writeFileSync(path.join(OUT, 'index.html'), outHtml, 'utf8');
fs.writeFileSync(path.join(OUT, '.nojekyll'), '', 'utf8');
console.log(`Built MomoTalk Web v${version} into ${OUT}${PRESERVE_EXISTING ? ' (non-destructive)' : ''}`);
