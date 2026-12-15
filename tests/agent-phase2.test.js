'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const WORKSPACE = path.resolve(ROOT, '..');

const phase2 = require('../core/agent-phase2');
const mcp = require('../core/agent-mcp');
const agentTools = require('../core/agent-tools');
const brandManifest = require('../core/brand-manifest');
const PKG_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

test('Phase 2 Voice Call FSM: barge-in halts TTS + LLM immediately and cancels stale turnEpoch', async () => {
  let ttsCancelled = 0;
  let llmCancelled = 0;
  const spoken = [];
  let ctrl = null;

  ctrl = phase2.createVoiceCallController({
    onCancelTts: () => { ttsCancelled += 1; },
    onCancelLlm: () => { llmCancelled += 1; },
    onThink: async () => '第一句你好老师。第二句今天天气真好。第三句我们去散步吧。',
    onSpeakSentence: async (sentence) => {
      spoken.push(sentence);
      if (spoken.length === 1) {
        // User barges in right after the 1st sentence finishes speaking
        ctrl.bargeIn('vad_user_speech');
      }
    },
  });

  ctrl.startCall();
  const res = await ctrl.submitUtterance('早安星野');
  assert.equal(res.interrupted, true);
  assert.equal(spoken.length, 1, 'remaining sentences must NOT speak after barge-in');
  assert.equal(ttsCancelled, 1);
  assert.equal(llmCancelled, 1);
  assert.equal(ctrl.getState(), 'listening');

  // Verify stale in-flight LLM turn discarded cleanly when user interrupts while thinking
  let staleRes = null;
  let resolveSlowThink = null;
  const ctrl2 = phase2.createVoiceCallController({
    onCancelTts: () => {},
    onCancelLlm: () => {},
    onThink: () => new Promise((r) => { resolveSlowThink = r; }),
    onSpeakSentence: async () => { assert.fail('stale turn must never reach TTS'); },
  });
  ctrl2.startCall();
  const p = ctrl2.submitUtterance('慢查询').then((r) => { staleRes = r; });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctrl2.getState(), 'thinking');
  assert.equal(ctrl2.bargeIn('user_spoke_during_thinking'), true);
  resolveSlowThink('迟到的回复');
  await p;
  assert.equal(staleRes.aborted, true);
});

test('Phase 2 VAD & Sentence Splitter: hysteresis prevents spike false-positives & keeps decimals intact', () => {
  const sents = phase2.splitIntoSpeakableSentences('今天圆周率约等于3.14啦。请问老师现在去阿拜多斯吗？Hello! Done.');
  assert.equal(sents.some((s) => s.includes('3.14')), true, 'decimal number must stay whole');
  assert.ok(sents.length >= 3);

  const vad = phase2.createVadDetector({ minRms: 0.03, bargeInRms: 0.05, onsetMs: 180, silenceMs: 500 });
  // Brief 50ms transient spike while assistant speaks should NOT trigger barge_in
  assert.equal(vad.feedFrame(0.08, 1000, true).event, 'none');
  // Sustained human speech >= 180ms triggers barge_in
  assert.equal(vad.feedFrame(0.08, 1100, true).event, 'none');
  assert.equal(vad.feedFrame(0.08, 1200, true).event, 'barge_in');
  // Quiet for >= 500ms emits speech_end
  assert.equal(vad.feedFrame(0.005, 1300, false).event, 'none');
  assert.equal(vad.feedFrame(0.005, 1850, false).event, 'speech_end');
});

test('Phase 2 Live Camera Anti-Repeat: luma delta skip, [NO_CHANGE] block, Jaccard dedup & question override', () => {
  const guard = phase2.createCameraAntiRepeatGuard({ diffThreshold: 0.065, dupThreshold: 0.58 });
  const frameA = new Uint8Array(256).fill(100);
  const frameStatic = new Uint8Array(256).fill(102); // diff = 2/255 ~= 0.0078 < 0.065
  const frameMoved = new Uint8Array(256).fill(190); // diff = 90/255 ~= 0.35 > 0.065

  // Initial frame runs
  assert.equal(guard.shouldAnalyzeFrame({ lumaGrid: frameA }).analyze, true);
  assert.equal(guard.acceptObservation('桌上放着一个粉色的笔记本电脑和咖啡杯。').accepted, true);

  // Unchanged frame in auto mode is skipped BEFORE hitting VLM
  const staticCheck = guard.shouldAnalyzeFrame({ lumaGrid: frameStatic });
  assert.equal(staticCheck.analyze, false);
  assert.equal(staticCheck.reason, 'visual_unchanged');

  // Explicit user question bypasses visual delta guard cleanly
  const askCheck = guard.shouldAnalyzeFrame({ lumaGrid: frameStatic, userQuestion: '笔记本是什么牌子的？' });
  assert.equal(askCheck.analyze, true);
  assert.equal(askCheck.reason, 'user_question');

  // Moved frame runs, but near-duplicate caption is blocked post-VLM
  assert.equal(guard.shouldAnalyzeFrame({ lumaGrid: frameMoved }).analyze, true);
  assert.equal(guard.acceptObservation('[NO_CHANGE]').accepted, false);
  assert.equal(guard.acceptObservation('桌面上依然放着一个粉色的笔记本电脑和咖啡杯。').accepted, false);

  // Truly novel observation succeeds & updates prompt history
  const novel = guard.acceptObservation('老师刚刚拿起一本蓝色的漫画书放到键盘旁边。');
  assert.equal(novel.accepted, true);
  const prompt = guard.buildPrompt({ studentName: '小鸟游星野', userQuestion: '' });
  assert.match(prompt, /\[NO_CHANGE\]/);
  assert.match(prompt, /蓝色的漫画书/);
});

test('Phase 2 Safe Calculator, MCP JSON-RPC/SSE & Strict Approval Policy', () => {
  // Zero eval/Function in agent-mcp.js
  const mcpSrc = fs.readFileSync(path.join(ROOT, 'core', 'agent-mcp.js'), 'utf8');
  assert.ok(!/\beval\s*\(|new\s+Function\b/.test(mcpSrc), 'agent-mcp.js must NEVER use eval or new Function');

  assert.equal(mcp.safeEvaluateMath('(2 + 3) * sqrt(16)').result, 20);
  assert.equal(mcp.safeEvaluateMath('10 / 0').ok, false);
  assert.equal(mcp.safeEvaluateMath('process.exit(1)').ok, false);

  // MCP URL validation allows LAN/localhost while blocking cloud metadata & credentials
  assert.equal(mcp.validateMcpServerUrl('http://127.0.0.1:3001/mcp').ok, true);
  assert.equal(mcp.validateMcpServerUrl('http://192.168.1.9:8080/mcp').ok, true);
  assert.equal(mcp.validateMcpServerUrl('http://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(mcp.validateMcpServerUrl('http://100.100.100.200/').ok, false);
  assert.equal(mcp.validateMcpServerUrl('https://user:pass@mcp.example.com/').ok, false);

  // SSE response parsing
  const sseText = 'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"echo"}]}}\n\n';
  const parsedSse = mcp.parseJsonRpcResponse(sseText, 'text/event-stream');
  assert.equal(parsedSse.ok, true);
  assert.equal(parsedSse.result.tools[0].name, 'echo');

  // Mandatory approval policy checks
  const mcpProposal = { source: 'mcp', serverId: 'local', tool: 'read_file', args: {} };
  assert.equal(mcp.requiresUserApproval(mcpProposal, { trustLowRiskReadOnlyInSession: true }), true, 'MCP always requires approval');

  assert.equal(mcp.requiresUserApproval({ source: 'native', tool: 'clipboard_write', args: { text: 'x' } }, { trustLowRiskReadOnlyInSession: true }), true);
  assert.equal(mcp.requiresUserApproval({ source: 'native', tool: 'termux_shell', args: { command: 'ls' } }, { trustLowRiskReadOnlyInSession: true }), true);
  assert.equal(mcp.requiresUserApproval({ source: 'native', tool: 'calculator', args: { expression: '1+1' } }, { trustLowRiskReadOnlyInSession: false }), true);
  assert.equal(mcp.requiresUserApproval({ source: 'native', tool: 'calculator', args: { expression: '1+1' } }, { trustLowRiskReadOnlyInSession: true }), false);

  // Proposal tag extraction
  const p = mcp.parseAgentProposal('好的老师！[AGENT_TOOL]{"source":"native","tool":"calculator","args":{"expression":"6*7"},"reason":"算一下"}[/AGENT_TOOL]');
  assert.equal(p.hasTool, true);
  assert.equal(p.proposal.tool, 'calculator');
  assert.equal(p.proposal.args.expression, '6*7');
});

test('Phase 2 Security & Host Wiring Parity: clean-room, Termux default-OFF/no-exec, media permission gating', () => {
  assert.equal(brandManifest.EXTENSION_FILES.length, 11);
  assert.equal(brandManifest.EXTENSION_FILES.includes('agent-phase2-extension.js'), true);
  assert.equal(PKG_JSON.build.files.includes('agent-phase2-extension.js'), true);
  assert.equal(agentTools.PHASE2_TOOLS.length, 5);
  assert.equal(agentTools.detectNaturalToolIntent('/call')?.toolId, 'voice_chat');
  assert.equal(agentTools.detectNaturalToolIntent('/camera 看桌面')?.toolId, 'live_camera');

  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
  const buildPagesSrc = fs.readFileSync(path.join(ROOT, 'web', 'build-pages.js'), 'utf8');
  const p2ExtSrc = fs.readFileSync(path.join(ROOT, 'agent-phase2-extension.js'), 'utf8');

  assert.match(mainSrc, /setPermissionRequestHandler/);
  assert.match(mainSrc, /mmt-agent:mcp-request/);
  assert.match(mainSrc, /AGENT_P2_SRC/);
  assert.match(preloadSrc, /mcpRequest/);
  assert.match(buildPagesSrc, /\.\/core\/agent-phase2\.js/);
  assert.match(buildPagesSrc, /\.\/ext\/agent-phase2-extension\.js/);

  // Clean-room check: zero PolyForm / LLM-Hub
  for (const s of [
    fs.readFileSync(path.join(ROOT, 'core', 'agent-phase2.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'core', 'agent-mcp.js'), 'utf8'),
    p2ExtSrc,
  ]) {
    assert.ok(!/PolyForm|LLM-Hub/i.test(s), 'Phase 2 clean-room code must not reference LLM-Hub or PolyForm');
  }

  // Android Termux guard: default OFF & zero Runtime.exec fallback
  const androidToolsPath = path.join(WORKSPACE, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'zakosensei', 'momotalk', 'localai', 'NativeDeviceTools.kt');
  if (fs.existsSync(androidToolsPath)) {
    const androidTools = fs.readFileSync(androidToolsPath, 'utf8');
    assert.ok(!/Runtime\.getRuntime\(\)\.exec|ProcessBuilder/.test(androidTools), 'Android NativeDeviceTools must NEVER execute arbitrary shell via App UID');
    assert.match(androidTools, /!termuxOptIn/);
  }
});
