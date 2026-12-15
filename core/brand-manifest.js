'use strict';

const EXTENSION_FILES = Object.freeze([
  'mmt-locale.js',
  'voice-extension.js',
  'ai-extension.js',
  'mmt-features.js',
  'cafe-extension.js',
  'wallpaper-extension.js',
  'agent-extension.js',
  'agent-phase2-extension.js',
  'agent-phase3-extension.js',
  'agent-phase4-extension.js',
  'weixin-agent-extension.js',
]);

const FJ_ASSETS = Object.freeze({
  '/__fj/avatar.jpg': { rel: ['build', 'forjiang-avatar.jpg'], mime: 'image/jpeg' },
  '/__fj/forjiang-donate-wechat.jpg': { rel: ['build', 'forjiang-donate-wechat.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-avatar.jpg': { rel: ['build', 'contributors', 'shiroya', 'avatar.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-wechat.jpg': { rel: ['build', 'contributors', 'shiroya', 'wechat-qr.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-donate-alipay.jpg': { rel: ['build', 'contributors', 'shiroya', 'donate-alipay.jpg'], mime: 'image/jpeg' },
  '/__fj/shiroya-donate-wechat.png': { rel: ['build', 'contributors', 'shiroya', 'donate-wechat.png'], mime: 'image/png' },
  '/__fj/weixin-clawbot-guide.jpg': { rel: ['build', 'weixin-clawbot-guide.jpg'], mime: 'image/jpeg' },
});

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.gguf': 'application/octet-stream',
  '.wasm': 'application/wasm',
});

function createFjBrand(assetPrefix, versionLabel) {
  const pfx = String(assetPrefix || '.').replace(/\/+$/, '');
  return {
    name: 'ForJiang',
    avatar: pfx + '/__fj/avatar.jpg',
    weixinClawBotGuide: pfx + '/__fj/weixin-clawbot-guide.jpg',
    url: 'https://forjiang.github.io',
    version: String(versionLabel || ''),
    contact: {
      email: 'jianghaoda.1@outlook.com',
      site: 'https://forjiang.github.io',
      bilibili: 'https://b23.tv/edD6tm9',
    },
    contributors: [
      {
        id: 'shiroya',
        name: '星野白夜',
        avatar: pfx + '/__fj/shiroya-avatar.jpg',
        contact: {
          site: 'https://hoshinoshiroya.uk',
          github: 'https://github.com/hoshinohatsuka',
          wechatQr: pfx + '/__fj/shiroya-wechat.jpg',
        },
      },
    ],
  };
}

module.exports = {
  EXTENSION_FILES,
  FJ_ASSETS,
  MIME_TYPES,
  createFjBrand,
};
