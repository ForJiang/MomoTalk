'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const WORKSPACE = path.resolve(ROOT, '..');

const catalog = require('../core/agent-catalog');
const tools = require('../core/agent-tools');
const router = require('../core/agent-router');
const brandManifest = require('../core/brand-manifest');
const PKG_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

test('Agent Catalog: mirrors, RAM recommendations, SHA-256 validator & open licenses', () => {
  assert.ok(catalog.MODEL_CATALOG.length >= 10);
  const qwen15 = catalog.getModelById('qwen2.5-1.5b-instruct-q4');
  assert.ok(qwen15 && qwen15.phase === 1 && qwen15.format === 'gguf');

  const msFirst = catalog.resolveDownloadUrls(qwen15, 'modelscope');
  assert.equal(msFirst[0].mirror, 'modelscope');
  assert.match(msFirst[0].url, /^https:\/\/modelscope\.cn\/models\//);
  assert.equal(msFirst[1].mirror, 'hf-mirror');
  assert.equal(msFirst[2].mirror, 'huggingface');

  const hfFirst = catalog.resolveDownloadUrls(qwen15, 'huggingface');
  assert.equal(hfFirst[0].mirror, 'huggingface');

  const rec4gb = catalog.recommendModelsForRam(4);
  const qwen7bRec = rec4gb.find((m) => m.id === 'qwen2.5-7b-instruct-q4');
  const qwen15Rec = rec4gb.find((m) => m.id === 'qwen2.5-1.5b-instruct-q4');
  assert.equal(qwen7bRec.fitsRam, false);
  assert.equal(qwen15Rec.fitsRam, true);

  assert.equal(catalog.isValidSha256Hex('a'.repeat(64)), true);
  assert.equal(catalog.isValidSha256Hex('xyz'), false);
});

test('Agent Tools: HTML snippets remove scripts and tags safely', () => {
  assert.equal(
    tools.stripHtmlToText('<p>Hello</p><script>alert(1)</script > <b>world</b>'),
    'Hello world'
  );
  assert.equal(
    tools.stripHtmlToText('<style>.secret { display: none }</style><div>Visible</div><!-- hidden -->'),
    'Visible'
  );
});

test('Agent Tools: SSRF public URL guard, intent detection, code extraction & scam heuristics', () => {
  assert.equal(tools.validatePublicFetchUrl('https://example.com/article').ok, true);
  assert.equal(tools.validatePublicFetchUrl('https://modelscope.cn/models/Qwen').ok, true);

  const blockedUrls = [
    '',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com/',
    'http://localhost:11434/api/tags',
    'http://127.0.0.1:8080/',
    'http://10.0.0.5/secret',
    'http://172.16.1.2/secret',
    'http://192.168.1.1/',
    'http://100.64.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://100.100.100.200/latest/meta-data/',
    'http://192.0.0.192/opc/v2/instance/',
    'http://metadata.google.internal/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fc00::1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:127.0.0.1]/',
    'http://0x7f000001/',
    'http://2130706433/',
  ];
  for (const u of blockedUrls) {
    assert.equal(tools.validatePublicFetchUrl(u).ok, false, `Expected SSRF block for ${u}`);
  }

  // Natural intent detection triggers explicitly and NEVER hijacks casual student roleplay
  assert.equal(tools.detectNaturalToolIntent('星野今天想吃什么呀？'), null);
  assert.equal(tools.detectNaturalToolIntent('老师，今天天气真好呐~'), null);
  assert.equal(tools.detectNaturalToolIntent('/translate Good morning Sensei')?.toolId, 'translate');
  assert.equal(tools.detectNaturalToolIntent('帮我翻译成英文：今天一起吃午饭吧')?.toolId, 'translate');
  assert.equal(tools.detectNaturalToolIntent('帮我润色这段话：项目上线了，请各位查收')?.toolId, 'writing_aid');
  assert.equal(tools.detectNaturalToolIntent('老师收到一条短信，帮我查一下是不是诈骗')?.toolId, 'scam_detector');
  assert.equal(tools.detectNaturalToolIntent('帮我用 HTML 写一个倒计时页面')?.toolId, 'code_sandbox');

  // Code artifact extraction merges HTML/CSS/JS fences and isolates Python
  const code = tools.extractCodeArtifacts(
    '```html\n<div id="hi">Hello</div>\n```\n```css\n#hi{color:pink}\n```\n```js\nconsole.log(1)\n```\n```python\nprint(2+2)\n```'
  );
  assert.equal(code.hasHtml, true);
  assert.match(code.runnableHtml, /#hi\{color:pink\}/);
  assert.match(code.runnableHtml, /console\.log\(1\)/);
  assert.equal(code.hasPython, true);
  assert.match(code.pythonCode, /print\(2\+2\)/);

  // Scam heuristic combines OTP + remote screen share flags cleanly
  const scam = tools.parseScamAnalysis(
    '{"riskLevel":"safe","score":10,"summary":"test"}',
    '客服提示您立刻打开 AnyDesk 屏幕共享，并把短信验证码发我关闭百万保障！',
    ''
  );
  assert.ok(scam.score >= 60);
  assert.ok(scam.riskLevel === 'high' || scam.riskLevel === 'critical');
  assert.ok(scam.redFlags.length >= 2);

  // PCTF prompt compiler
  const pctf = tools.buildPctfPrompt({
    name: '小栞',
    persona: '图书委员',
    context: '图书馆学习助手',
    task: '解答阅读笔记',
    format: '三句话内',
  });
  assert.match(pctf, /小栞/);
  assert.match(pctf, /图书委员/);
});

test('Agent Router: 3-tier compute route & persona-preserving tool execution', async () => {
  assert.equal(router.resolveComputeRoute({ routeMode: 'auto' }, { localReady: true, lanReady: true, cloudReady: true }).tier, 'local');
  assert.equal(router.resolveComputeRoute({ routeMode: 'auto', lanUrl: 'http://192.168.1.9:11434/v1' }, { localReady: false, lanReady: true, cloudReady: true }).tier, 'lan');
  assert.equal(router.resolveComputeRoute({ routeMode: 'auto' }, { localReady: false, lanReady: false, cloudReady: true }).tier, 'cloud');
  assert.equal(router.resolveComputeRoute({ routeMode: 'local' }, { localReady: false, cloudReady: true }).tier, 'none');

  let capturedSys = '';
  const card = await router.runToolWithPersona({
    toolId: 'translate',
    params: { targetLang: 'en' },
    inputText: '早安老师',
    student: { id: '1', name: '小鸟游星野', persona: '你自称"大叔"，懒洋洋的。' },
    completeFn: async (msgs) => {
      capturedSys = msgs[0].content;
      return 'Good morning, Sensei.\n【小鸟游星野的补充笔记】唔嘿~早上好呐老师，大叔还没睡醒呢。';
    },
  });
  assert.match(capturedSys, /小鸟游星野/);
  assert.match(capturedSys, /大叔/);
  assert.match(card.body, /Good morning, Sensei/);
  assert.match(card.studentNote, /唔嘿/);
});

test('Agent Extension & All 4 Hosts: injection parity, CodeCanvas sandbox isolation & zero LLM-Hub code', () => {
  assert.equal(brandManifest.EXTENSION_FILES.includes('agent-extension.js'), true);
  assert.equal(PKG_JSON.build.files.includes('agent-extension.js'), true);

  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const buildPagesSrc = fs.readFileSync(path.join(ROOT, 'web', 'build-pages.js'), 'utf8');
  const aiExtSrc = fs.readFileSync(path.join(ROOT, 'ai-extension.js'), 'utf8');
  const agentExtSrc = fs.readFileSync(path.join(ROOT, 'agent-extension.js'), 'utf8');

  assert.match(mainSrc, /AGENT_CORE_SRCS/);
  assert.match(mainSrc, /AGENT_SRC[\s\S]*executeJavaScript\(AGENT_SRC\)/);
  assert.match(buildPagesSrc, /\.\/core\/agent-catalog\.js/);
  assert.match(buildPagesSrc, /\.\/ext\/agent-extension\.js/);

  // Security: CodeCanvas sandbox MUST set allow-scripts and NEVER allow same-origin token
  const sandboxAttrCalls = agentExtSrc.match(/setAttribute\(['"]sandbox['"],\s*['"][^'"]+['"]\)/g) || [];
  assert.ok(sandboxAttrCalls.length >= 1, 'CodeCanvas must explicitly set sandbox attribute');
  for (const call of sandboxAttrCalls) {
    assert.ok(!/allow-same-origin/i.test(call), `CodeCanvas sandbox must NEVER grant same-origin: ${call}`);
  }

  // Verify local:// endpoint normalization & ai-extension wiring
  assert.match(aiExtSrc, /isLocalDeviceEndpoint/);
  assert.match(aiExtSrc, /maybeHandleInChatTool/);

  // Clean-room license check: zero PolyForm / LLM-Hub references
  for (const src of [
    fs.readFileSync(path.join(ROOT, 'core', 'agent-catalog.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'core', 'agent-tools.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'core', 'agent-router.js'), 'utf8'),
    agentExtSrc,
  ]) {
    assert.ok(!/PolyForm|LLM-Hub/i.test(src), 'Clean-room files must not reference LLM-Hub or PolyForm');
  }

  // Verify sibling Android host if present
  const androidSecPath = path.join(WORKSPACE, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'zakosensei', 'momotalk', 'MomoSecurity.kt');
  if (fs.existsSync(androidSecPath)) {
    const androidSec = fs.readFileSync(androidSecPath, 'utf8');
    assert.match(androidSec, /\.\/core\/agent-catalog\.js/);
    assert.match(androidSec, /\.\/ext\/agent-extension\.js/);
  }
});
