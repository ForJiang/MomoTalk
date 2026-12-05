'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(ROOT, process.argv[2] || '_web_dist');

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
const version = String(pkg.version || '1.30.3').trim();

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 1. Static resources & extensions
copyDir(path.join(ROOT, 'www', 'resources'), path.join(OUT, 'resources'));
for (const f of ['mmt-locale.js', 'voice-extension.js', 'ai-extension.js', 'mmt-features.js']) {
  copyFile(f, path.join('ext', f));
}
for (const f of ['web-bridge.js', 'web-post.js']) {
  copyFile(path.join('web', f), path.join('web', f));
}

// 2. Brand / contributor assets & deploy guide PDF
copyFile('build/forjiang-avatar.jpg', '__fj/avatar.jpg');
copyFile('build/forjiang-donate-wechat.jpg', '__fj/forjiang-donate-wechat.jpg');
copyFile('build/contributors/shiroya/avatar.jpg', '__fj/shiroya-avatar.jpg');
copyFile('build/contributors/shiroya/wechat-qr.jpg', '__fj/shiroya-wechat.jpg');
copyFile('build/contributors/shiroya/donate-alipay.jpg', '__fj/shiroya-donate-alipay.jpg');
copyFile('build/contributors/shiroya/donate-wechat.png', '__fj/shiroya-donate-wechat.png');
copyFile('build/docs/MomoTalk-部署指南.pdf', 'docs/deploy-guide.pdf');

// 3. Inject Web bridge & v1.30.x extensions into index.html
const rawHtml = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
const headTarget = '<meta charset="UTF-8">';
const bodyTarget = '</body>';
if (!rawHtml.includes(headTarget) || !rawHtml.includes(bodyTarget)) {
  throw new Error('Unexpected www/index.html structure');
}

const headSnippet =
  `<script>(function(){var S={'zh-CN':1,'zh-TW':1,en:1,ja:1},loc='';try{loc=localStorage.getItem('mmt_locale')||'';}catch(e){}if(!S[loc]){var l=String(navigator.language||'zh-CN').replace('_','-').toLowerCase();if(l.indexOf('zh-tw')===0||l.indexOf('zh-hk')===0||l.indexOf('zh-mo')===0||l.indexOf('hant')>=0)loc='zh-TW';else if(l.indexOf('zh')===0)loc='zh-CN';else if(l.indexOf('ja')===0)loc='ja';else if(l.indexOf('en')===0)loc='en';else loc='zh-CN';}window.__MMT_WEB=true;window.__MMT_LOCALE=loc;window.__MMT_FJ={name:'ForJiang',avatar:'./__fj/avatar.jpg',url:'https://forjiang.github.io',version:'ForJiang · v${version} Web',contact:{email:'jianghaoda.1@outlook.com',site:'https://forjiang.github.io',bilibili:'https://b23.tv/edD6tm9'},contributors:[{id:'shiroya',name:'星野白夜',avatar:'./__fj/shiroya-avatar.jpg',contact:{site:'https://hoshinoshiroya.uk',github:'https://github.com/hoshinohatsuka',wechatQr:'./__fj/shiroya-wechat.jpg'}}]};})();</script>` +
  '<script src="./web/web-bridge.js"></script><script src="./ext/mmt-locale.js"></script>';

const bodySnippet =
  '<script src="./ext/voice-extension.js"></script><script src="./ext/ai-extension.js"></script><script src="./ext/mmt-features.js"></script><script src="./web/web-post.js"></script>';

const outHtml = rawHtml
  .replace(headTarget, () => headTarget + '\n' + headSnippet)
  .replace(/<div\s+class="nav-add"[\s\S]*?<\/div>\s*/i, '')
  .replace(bodyTarget, () => bodySnippet + '\n' + bodyTarget);

fs.writeFileSync(path.join(OUT, 'index.html'), outHtml, 'utf8');
fs.writeFileSync(path.join(OUT, '.nojekyll'), '', 'utf8');
console.log(`Built MomoTalk Web v${version} into ${OUT}`);
