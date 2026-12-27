'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const proxy = require(path.join(ROOT, 'core/proxy.js'));
const agentTools = require(path.join(ROOT, 'core/agent-tools.js'));
const agentMcp = require(path.join(ROOT, 'core/agent-mcp.js'));
const agentPhase2 = require(path.join(ROOT, 'core/agent-phase2.js'));
const agentPhase3 = require(path.join(ROOT, 'core/agent-phase3.js'));
const agentPhase4 = require(path.join(ROOT, 'core/agent-phase4.js'));
const mediaSynth = require(path.join(ROOT, 'core/agent-media-synth.js'));
const mediaIndex = require(path.join(ROOT, 'core/agent-media-index.js'));
const reactLoop = require(path.join(ROOT, 'core/agent-react-loop.js'));
const weixinIlink = require(path.join(ROOT, 'core/weixin-ilink.js'));
const ollamaCatalog = require(path.join(ROOT, 'core/ollama-catalog.js'));

test('Proxy security: maxBytes honored, body cancelled on oversize/redirect, and publicOnly blocks LAN/loopback/NAT64', async () => {
  // 1. publicOnly blocks private/loopback/NAT64 upfront
  const blockedUrls = [
    'http://127.0.0.1:8080/secret',
    'http://192.168.1.10/api',
    'http://10.0.0.5/internal',
    'http://[::1]:8080/',
    'http://[64:ff9b::169.254.169.254]/latest/meta-data',
    'http://[::ffff:169.254.169.254]/',
  ];
  for (const u of blockedUrls) {
    const r = await proxy.executeProxiedFetch(async () => {
      throw new Error('fetch should not be called for blocked URL: ' + u);
    }, u, { publicOnly: true });
    assert.equal(r.status, 0, `expected blocked status=0 for ${u}`);
    assert.match(String(r.error || ''), /blocked|SSRF|public|non-public/i, `expected SSRF error for ${u}`);
  }

  // 2. Oversized content-length cancels response body immediately and enforces opts.maxBytes
  let cancelledOversize = false;
  const rOver = await proxy.executeProxiedFetch(async () => ({
    status: 200,
    headers: new Headers({ 'content-length': '2048', 'content-type': 'text/plain' }),
    body: {
      cancel: async () => { cancelledOversize = true; },
      getReader: () => { throw new Error('reader should not be opened when content-length exceeds maxBytes'); },
    },
  }), 'https://1.1.1.1/big', { maxBytes: 1024 });
  assert.equal(rOver.status, 0);
  assert.equal(cancelledOversize, true, 'oversized response body must be cancelled to avoid socket leak');
  assert.match(String(rOver.error || ''), /maxBytes|large|limit|size|exceed/i);

  // 3. Redirect to loopback under publicOnly cancels hop body and blocks redirect
  let cancelledHop = false;
  const rRedir = await proxy.executeProxiedFetch(async () => ({
    status: 302,
    headers: new Headers({ location: 'http://127.0.0.1:11434/api/tags' }),
    body: {
      cancel: async () => { cancelledHop = true; },
    },
  }), 'https://1.1.1.1/start', { publicOnly: true });
  assert.equal(rRedir.status, 0);
  assert.equal(cancelledHop, true, 'redirect hop body must be cancelled');
  assert.match(String(rRedir.error || ''), /blocked|redirect|SSRF|public/i);
});

test('SSRF guards across MCP, Phase 4 LAN, Agent Tools, and iLink URL validation', () => {
  // MCP URL guard
  const mcpBlocked = [
    'http://[::ffff:169.254.169.254]/mcp',
    'http://[fe80::1]/mcp',
    'http://[::]/mcp',
    'http://0.1.2.3/mcp',
    'http://100.100.100.200/latest/meta-data',
    'http://192.0.0.192/opc/v2/instance',
    'http://[fd00:ec2::254]/latest/meta-data',
    'http://[64:ff9b::169.254.169.254]/mcp',
    'http://metadata.google.internal./computeMetadata/v1/',
  ];
  for (const u of mcpBlocked) {
    const v = agentMcp.validateMcpServerUrl(u);
    assert.equal(v.ok, false, `MCP must block ${u}`);
  }
  assert.equal(agentMcp.validateMcpServerUrl('http://127.0.0.1:8080/mcp').ok, true);
  assert.equal(agentMcp.validateMcpServerUrl('https://mcp.example.com/rpc').ok, true);

  // Multi-line SSE JSON-RPC assembly
  const sseBody = 'event: message\ndata: {"jsonrpc":"2.0","id":7,\ndata: "result":{"ok":true}}\n\n';
  const parsed = agentMcp.parseJsonRpcResponse(sseBody, 'text/event-stream');
  assert.equal(parsed.id, 7);
  assert.equal(parsed.result.ok, true);

  // Phase 4 LAN guard
  for (const u of [
    'https://metadata.google.internal./',
    'http://100.100.100.200/',
    'http://[::ffff:169.254.169.254]/',
    'http://[64:ff9b::169.254.169.254]/',
    'http://[fd00:ec2::254]/',
  ]) {
    assert.equal(agentPhase4.validateLanDesktopEndpoint(u).ok, false, `Phase4 LAN must block ${u}`);
  }

  // Agent Tools NAT64 + safe replacement ($& / $') + balanced JSON scam parsing
  assert.equal(agentTools.validatePublicFetchUrl('https://[64:ff9b::169.254.169.254]/').ok, false);

  const artifacts = agentTools.extractCodeArtifacts(
    '```html\n<!DOCTYPE html><html><head></head><body>Hi</body></html>\n```\n```js\nconst s = "$& and $\'";\n```'
  );
  assert.ok(artifacts.runnableHtml.includes('"$& and $\'"'), 'extractCodeArtifacts must not corrupt $& or $\' sequences');

  const scam = agentTools.parseScamAnalysis(
    'Prefix {"riskLevel":"high","score":88,"summary":"转账诈骗","redFlags":["索要验证码"],"advice":["立即挂断"]} trailing {not valid json}'
  );
  assert.equal(scam.riskLevel, 'high');
  assert.equal(scam.score, 88);

  // iLink URL userinfo rejection & origin normalization
  const badIlink = weixinIlink.validateIlinkBaseUrl('https://user:pass@ilinkai.weixin.qq.com/x');
  assert.equal(badIlink.ok, false);
  assert.match(badIlink.reason, /账号|密码|userinfo/i);
  const okIlink = weixinIlink.validateIlinkBaseUrl('https://ilinkai.weixin.qq.com/foo/bar?x=1');
  assert.equal(okIlink.ok, true);
  assert.equal(okIlink.url, 'https://ilinkai.weixin.qq.com');

  // iLink O(1) Map LRU dedup (floor cap is 50)
  const dedup = weixinIlink.createLruDedup(50);
  for (let i = 0; i < 50; i++) assert.equal(dedup.seen('k' + i), false);
  assert.equal(dedup.seen('k0'), true); // refreshes k0 to MRU
  assert.equal(dedup.seen('k50'), false); // evicts LRU (k1)
  assert.equal(dedup.size(), 50);
  assert.equal(dedup.seen('k1'), false); // k1 was evicted; k0 was refreshed
  assert.equal(dedup.seen('k0'), true);

  // Ollama macOS install command avoids curl|sed|sh exit-code masking
  const macCmd = ollamaCatalog.OLLAMA_INSTALL_CMD_MAC;
  assert.match(macCmd, /mktemp/);
  assert.match(macCmd, /gh-proxy\.org/);
  assert.match(macCmd, /sed/);
});

test('ReAct loop extracts object completion replies cleanly and bounds approval store', async () => {
  const store = reactLoop.createApprovalStore();

  // 1. maxSteps fallback returning { text } must NOT coerce to "[object Object]"
  const res = await reactLoop.runReActAgentLoop({
    student: { name: '阿洛娜', persona: '助教' },
    prompt: '帮我算两次',
    maxSteps: 1,
    approvalStore: store,
    completeFn: async (_msgs, meta) => {
      if (meta && meta.finalFallback) return { text: '老师，我已经算好啦，答案是 42！' };
      return { text: '[TOOL:calculator]{"expression":"21*2"}[/TOOL]' };
    },
    executeToolFn: async () => ({ ok: true, result: 42 }),
  });
  assert.equal(res.finalReply, '老师，我已经算好啦，答案是 42！');
  assert.equal(res.finalReply.includes('[object Object]'), false);

  // 2. resumeApprovedAction returning { text } must NOT coerce to "[object Object]"
  const pending = store.createPending({
    tool: 'mcp_call',
    args: { name: 'ping' },
    ownerId: 'owner1',
    studentName: '星野',
    resumeContext: { messages: [{ role: 'user', content: 'hi' }], student: { name: '星野' } },
  });
  const resumed = await reactLoop.resumeApprovedAction({
    approvalStore: store,
    code: pending.code,
    ownerId: 'owner1',
    approve: true,
    executeToolFn: async () => ({ ok: true, result: 'pong' }),
    completeFn: async () => ({ text: '唔嘿，MCP 调用顺利完成啦~' }),
  });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.finalReply, '唔嘿，MCP 调用顺利完成啦~');

  // 3. Approval store evicts old resolved entries
  for (let i = 0; i < 65; i++) {
    const p = store.createPending({ tool: 'mcp_call', nowMs: 1000 + i * 10 });
    store.resolveApproval({ approvalId: p.approvalId, approve: false, nowMs: 1005 + i * 10 });
  }
  store.pruneExpired(1000 + 700000);
  assert.equal(store.listPending().length, 0);
});

test('Phase 2 computeLumaGrid, Phase 3 DSP correctness, Media Synth & Media Index', () => {
  // 1. computeLumaGrid + computeLumaDeltaScore
  const black = new Uint8ClampedArray(16 * 16 * 4);
  const white = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i++) {
    black[i * 4 + 3] = 255;
    white[i * 4] = 255; white[i * 4 + 1] = 255; white[i * 4 + 2] = 255; white[i * 4 + 3] = 255;
  }
  const gBlack = agentPhase2.computeLumaGrid(black, 16, 16, 4, 4);
  const gWhite = agentPhase2.computeLumaGrid(white, 16, 16, 4, 4);
  assert.equal(Array.isArray(gBlack), true);
  assert.equal(gBlack.length, 16);
  assert.equal(agentPhase2.computeLumaDeltaScore(gBlack, gBlack), 0);
  assert.equal(agentPhase2.computeLumaDeltaScore(gBlack, gWhite), 1);

  // 2. removeBackgroundRgba feathers ONLY foreground edge pixels (verifying pix*4 fix)
  const w = 32, h = 32;
  const img = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const fg = x >= 10 && x < 22 && y >= 10 && y < 22;
      img[i] = fg ? 210 : 250;
      img[i + 1] = fg ? 30 : 250;
      img[i + 2] = fg ? 40 : 250;
      img[i + 3] = 255;
    }
  }
  const rem = agentPhase3.removeBackgroundRgba(img, w, h, { tolerance: 30, featherPx: 2 });
  // Background corner must be alpha=0
  assert.equal(rem.rgba[3], 0);
  // Deep interior foreground pixel (16, 16) must stay completely opaque (alpha=255)
  assert.equal(rem.rgba[(16 * w + 16) * 4 + 3], 255);
  // Foreground pixel directly adjacent to removed bg (10, 16) should have valid alpha > 0
  assert.ok(rem.rgba[(10 * w + 16) * 4 + 3] > 0 && rem.rgba[(10 * w + 16) * 4 + 3] <= 255);

  // 3. inpaintRgbaWithMask fills uniform interior hole smoothly
  const src = new Uint8ClampedArray(32 * 32 * 4);
  const mask = new Uint8Array(32 * 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      const inHole = x >= 12 && x < 20 && y >= 12 && y < 20;
      src[i] = inHole ? 0 : 120;
      src[i + 1] = inHole ? 0 : 180;
      src[i + 2] = inHole ? 0 : 240;
      src[i + 3] = 255;
      if (inHole) mask[y * 32 + x] = 255;
    }
  }
  const inp = agentPhase3.inpaintRgbaWithMask(src, mask, 32, 32, { iterations: 32 });
  const centerIdx = (16 * 32 + 16) * 4;
  assert.ok(Math.abs(inp.rgba[centerIdx] - 120) <= 2);
  assert.ok(Math.abs(inp.rgba[centerIdx + 1] - 180) <= 2);
  assert.ok(Math.abs(inp.rgba[centerIdx + 2] - 240) <= 2);

  // 4. Media Synth produces valid WAV & frames for standard and cyberpunk themes
  const wav = mediaSynth.synthesizeMusicWav('lofi chill piano', { durationSec: 3, sampleRate: 22050 });
  assert.ok(wav.dataUrl.startsWith('data:audio/wav;base64,'));
  assert.equal(Buffer.from(wav.wavBytes.slice(0, 4)).toString('ascii'), 'RIFF');
  const planCyber = mediaSynth.buildVideoStoryboardPlan('cyberpunk neon city', { durationSec: 3, fps: 12 });
  const fCyber = mediaSynth.renderVideoFrameRgba(planCyber, 5, 36, 160, 90);
  assert.equal(fCyber.rgba.length, 160 * 90 * 4);
  assert.equal(fCyber.rgba[3], 255);

  // 5. Media Index searchMoments keeps checkpoints clean (no private _ keys)
  const sess = mediaIndex.createVideoIndexSession({ videoId: 'v1', name: 'demo.mp4', durationSec: 4, stepSec: 2 }, {
    frames: [
      { id: 'v1@0.000', timestampSec: 0, timecode: '00:00', summary: '蓝天大海', tags: ['蓝色', '明亮'] },
      { id: 'v1@2.000', timestampSec: 2, timecode: '00:02', summary: '樱花夜景', tags: ['夜景'] },
    ],
    nextTimestampSec: 4,
    status: 'completed',
  });
  const hits = sess.searchMoments('夜景', 5);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].timestampSec, 2);
  const cp = sess.getCheckpoint();
  assert.equal(Object.keys(cp.frames[0]).some((k) => k.startsWith('_')), false);
});

test('Agent safeMediaUrl codec params & Cafe engine zero bare LOCALE reference', () => {
  // 1. agent-extension safeMediaUrl accepts codec-qualified video/audio data URLs and rejects XSS schemes
  const agentSrc = fs.readFileSync(path.join(ROOT, 'agent-extension.js'), 'utf8');
  const ctx = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    CSS: { escape: (s) => s },
  };
  ctx.window = ctx;
  vm.runInNewContext(agentSrc, ctx);
  const safeMediaUrl = ctx.mmtAgentUI._test.safeMediaUrl;
  assert.equal(safeMediaUrl('data:video/webm;codecs=vp9;base64,AAAA'), 'data:video/webm;codecs=vp9;base64,AAAA');
  assert.equal(safeMediaUrl('data:audio/ogg;codecs=opus;base64,AAAA'), 'data:audio/ogg;codecs=opus;base64,AAAA');
  assert.equal(safeMediaUrl('javascript:alert(1)'), '');
  assert.equal(safeMediaUrl('data:text/html;base64,PHNjcmlwdD4='), '');

  // 2. cafe-engine.js must not reference undeclared bare LOCALE variable
  const cafeEngineSrc = fs.readFileSync(path.join(ROOT, 'www/cafe/cafe-engine.js'), 'utf8');
  assert.equal(/\bLOCALE\b/.test(cafeEngineSrc), false, 'cafe-engine.js must use state.locale instead of undeclared LOCALE');
});
