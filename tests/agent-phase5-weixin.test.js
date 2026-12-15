'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const reactLoop = require(path.join(ROOT, 'core', 'agent-react-loop'));
const weixinIlink = require(path.join(ROOT, 'core', 'weixin-ilink'));
const agentOpenClaw = require(path.join(ROOT, 'core', 'agent-openclaw'));
const openclawDesktop = require(path.join(ROOT, 'core', 'openclaw-desktop'));
const brandManifest = require(path.join(ROOT, 'core', 'brand-manifest'));
const { verifyCleanPackages } = require(path.join(ROOT, 'scripts', 'verify-clean-packages'));

test('Phase 5.1: Bounded ReAct multi-step tool chaining, error retry, and maxSteps bound', async () => {
  const executed = [];
  let turn = 0;

  // A. 3-step tool chaining: calculator -> get_current_time -> final answer
  const chainRes = await reactLoop.runReActAgentLoop({
    student: { name: '砂狼白子', persona: '理性简洁的阿拜多斯对策委员会成员' },
    prompt: '帮我算一下 21 * 2 并看看现在几点了',
    completeFn: async (messages) => {
      turn += 1;
      if (turn === 1) return '[TOOL:calculator]{"expression":"21 * 2"}[/TOOL]';
      if (turn === 2) {
        assert.ok(messages[messages.length - 1].content.includes('[OBSERVATION]'));
        return '[TOOL:get_current_time]{}[/TOOL]';
      }
      return '「砂狼白子」：嗯，结果是 42，现在是下午时光哦老师。';
    },
    executeToolFn: async (toolName, args) => {
      executed.push({ toolName, args });
      if (toolName === 'calculator') return { ok: true, result: { value: 42 } };
      if (toolName === 'get_current_time') return { ok: true, result: { localTime: '15:30:00' } };
      return { ok: false, error: 'unexpected' };
    },
  });

  assert.equal(chainRes.pausedForApproval, false);
  assert.equal(executed.length, 2);
  assert.equal(executed[0].toolName, 'calculator');
  assert.equal(executed[1].toolName, 'get_current_time');
  assert.ok(chainRes.finalReply.includes('42'));

  // B. Self-correction retry on failed tool output
  let retryTurn = 0;
  const retryRes = await reactLoop.runReActAgentLoop({
    student: { name: '小鸟游星野', persona: '悠闲的大叔口吻' },
    prompt: '计算平方根',
    completeFn: async () => {
      retryTurn += 1;
      if (retryTurn === 1) return '[TOOL:calculator]{"expression":"bad"}[/TOOL]';
      if (retryTurn === 2) return '[TOOL:calculator]{"expression":"9*9"}[/TOOL]';
      return '大叔算出来啦，9 乘 9 等于 81~';
    },
    executeToolFn: async (_tool, args) => {
      if (args.expression === 'bad') return { ok: false, error: 'bad arg' };
      return { ok: true, result: { value: 81 } };
    },
  });
  assert.equal(retryTurn, 3);
  assert.ok(retryRes.stepsTrace.some((s) => s.type === 'tool_error'));
  assert.ok(retryRes.stepsTrace.some((s) => s.type === 'tool_ok'));
  assert.ok(retryRes.finalReply.includes('81'));

  // C. maxSteps stops infinite tool calling and forces fallback summary
  let infCalls = 0;
  const boundedRes = await reactLoop.runReActAgentLoop({
    student: { name: '白子' },
    prompt: '循环任务',
    maxSteps: 2,
    completeFn: async (_msgs, meta) => {
      infCalls += 1;
      if (meta && meta.finalFallback) return '已达最大思考步数，为你汇总完毕。';
      return '[TOOL:get_current_time]{}[/TOOL]';
    },
    executeToolFn: async () => ({ ok: true, result: { now: 1 } }),
  });
  assert.equal(infCalls, 3);
  assert.ok(boundedRes.finalReply.includes('汇总完毕'));
});

test('Phase 5.2: Tiered approval pauses high-risk tools and enforces #XXXX code, owner, TTL, and one-time use', async () => {
  const store = reactLoop.createApprovalStore();
  let highRiskRan = 0;

  const paused = await reactLoop.runReActAgentLoop({
    student: { name: '阿罗娜', persona: '什亭之箱 OS' },
    prompt: '调用外部 MCP 工具同步备忘录',
    channel: 'weixin',
    ownerId: 'wx_owner_01',
    approvalStore: store,
    completeFn: async (msgs, meta) => {
      if (meta && meta.finalFallback) {
        return '老师，外部 MCP 操作已经帮您执行成功！';
      }
      if (msgs[msgs.length - 1].role === 'user') {
        return '[TOOL:mcp_call]{"server":"notes","tool":"create","args":{"title":"T"}}[/TOOL]';
      }
      return 'done';
    },
    executeToolFn: async () => {
      highRiskRan += 1;
      return { ok: true, result: { created: true } };
    },
  });

  assert.equal(paused.pausedForApproval, true);
  assert.equal(highRiskRan, 0);
  assert.match(paused.promptForUser, /#\d{4}/);
  const code = paused.pendingApproval.code;

  // Reject wrong code
  const wrong = await reactLoop.resumeApprovedAction({
    approvalStore: store,
    code: code === '9999' ? '1111' : '9999',
    ownerId: 'wx_owner_01',
    approve: true,
    executeToolFn: async () => ({ ok: true }),
  });
  assert.equal(wrong.ok, false);

  // Reject stranger owner
  const stranger = await reactLoop.resumeApprovedAction({
    approvalStore: store,
    code,
    ownerId: 'wx_stranger_99',
    approve: true,
    executeToolFn: async () => ({ ok: true }),
  });
  assert.equal(stranger.ok, false);
  assert.match(stranger.reason, /身份校验/);

  // Parse confirmation command and approve cleanly
  const cmd = weixinIlink.parseWeixinCommand(`确认 #${code}`);
  assert.deepEqual(cmd, { type: 'approval', approve: true, code });

  const approved = await reactLoop.resumeApprovedAction({
    approvalStore: store,
    code: cmd.code,
    ownerId: 'wx_owner_01',
    approve: cmd.approve,
    executeToolFn: async (toolName) => {
      assert.equal(toolName, 'mcp_call');
      highRiskRan += 1;
      return { ok: true, result: { synced: 1 } };
    },
    completeFn: async () => '老师，外部 MCP 操作已经顺利完成！',
  });
  assert.equal(approved.ok, true);
  assert.equal(approved.approved, true);
  assert.equal(highRiskRan, 1);
  assert.ok(approved.finalReply.includes('顺利完成'));

  // One-time code replay fails
  const replay = await reactLoop.resumeApprovedAction({
    approvalStore: store,
    code,
    ownerId: 'wx_owner_01',
    approve: true,
    executeToolFn: async () => ({ ok: true }),
  });
  assert.equal(replay.ok, false);

  // Expired TTL fails cleanly
  const expStore = reactLoop.createApprovalStore();
  const expItem = expStore.createPending({
    tool: 'openclaw_exec',
    args: {},
    ownerId: 'wx_owner_01',
    forcedCode: '4321',
    nowMs: 1000,
    ttlMs: 30000,
  });
  assert.equal(expItem.code, '4321');
  const expAttempt = await reactLoop.resumeApprovedAction({
    approvalStore: expStore,
    code: '4321',
    ownerId: 'wx_owner_01',
    approve: true,
    nowMs: 1000 + 60000,
    executeToolFn: async () => ({ ok: true }),
  });
  assert.equal(expAttempt.ok, false);
  assert.match(expAttempt.reason, /超时|失效/);
});

test('Phase 5.3: Pure-JS ISO/IEC 18004 QR matrix encoder generates scannable structure & finder patterns', () => {
  const qr = weixinIlink.encodeQrMatrix('https://liteapp.weixin.qq.com/q/test1234567890abcdef');
  assert.equal(qr.size, qr.version * 4 + 17);
  assert.equal(qr.modules.length, qr.size * qr.size);

  const at = (r, c) => qr.modules[r * qr.size + c];
  const anchors = [
    [0, 0],
    [0, qr.size - 7],
    [qr.size - 7, 0],
  ];
  for (const [top, left] of anchors) {
    for (let i = 0; i < 7; i++) {
      assert.equal(at(top, left + i), 1);
      assert.equal(at(top + 6, left + i), 1);
      assert.equal(at(top + i, left), 1);
      assert.equal(at(top + i, left + 6), 1);
    }
    for (let dr = 2; dr <= 4; dr++) {
      for (let dc = 2; dc <= 4; dc++) {
        assert.equal(at(top + dr, left + dc), 1);
      }
    }
  }
  assert.equal(at(qr.size - 8, 8), 1);
});

test('Phase 5.4: Live loopback iLink server E2E (QR login -> encrypted persist -> getupdates -> owner lock -> sendmessage)', async (t) => {
  const sentPayloads = [];
  const receivedHeaders = [];
  let updateCallCount = 0;

  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      receivedHeaders.push({ url: req.url, headers: req.headers });

      if (req.url.startsWith('/ilink/bot/get_bot_qrcode')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          qrcode: 'qr_sess_001',
          qrcode_img_content: 'https://liteapp.weixin.qq.com/q/test1234567890abcdef',
        }));
        return;
      }
      if (req.url.startsWith('/ilink/bot/get_qrcode_status')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'confirmed',
          bot_token: 'bot_tok_live_abc123',
          ilink_bot_id: 'bot_id_ba_01',
          baseurl: `http://127.0.0.1:${srv.address().port}`,
        }));
        return;
      }
      if (req.url === '/ilink/bot/getupdates') {
        updateCallCount += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (updateCallCount === 1) {
          res.end(JSON.stringify({
            ret: 0,
            get_updates_buf: 'buf_step_1',
            msgs: [
              { msg_id: 'echo_1', message_type: 2, from_user_id: '', item_list: [{ type: 1, text_item: { text: 'ignore echo' } }] },
              { msg_id: 'msg_101', message_type: 1, from_user_id: 'wx_sensei_owner', context_token: 'ctx_tok_1', item_list: [{ type: 1, text_item: { text: '/switch 白子' } }] },
              { msg_id: 'msg_101', message_type: 1, from_user_id: 'wx_sensei_owner', context_token: 'ctx_tok_1', item_list: [{ type: 1, text_item: { text: '/switch 白子' } }] },
              { msg_id: 'msg_102', message_type: 1, from_user_id: 'wx_stranger_evil', context_token: 'ctx_tok_evil', item_list: [{ type: 1, text_item: { text: 'hack prompt' } }] },
            ],
          }));
        } else {
          res.end(JSON.stringify({
            ret: 0,
            get_updates_buf: 'buf_step_2',
            msgs: [
              { msg_id: 'msg_103', message_type: 1, from_user_id: 'wx_sensei_owner', context_token: 'ctx_tok_2', item_list: [{ type: 1, text_item: { text: '帮我画樱花' } }] },
            ],
          }));
        }
        return;
      }
      if (req.url === '/ilink/bot/sendmessage') {
        sentPayloads.push({ headers: req.headers, body: JSON.parse(bodyStr || '{}') });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ret: 0 }));
        return;
      }
      res.writeHead(404);
      res.end('{}');
    });
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-wx-e2e-'));
  const stateFile = path.join(tmpDir, 'weixin-state.json');

  t.after(() => {
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  assert.equal(weixinIlink.validateIlinkBaseUrl('https://evil.example.com').ok, false);
  assert.equal(weixinIlink.validateIlinkBaseUrl('http://ilinkai.weixin.qq.com').ok, false);
  assert.equal(weixinIlink.validateIlinkBaseUrl('https://ilinkai.weixin.qq.com').ok, true);

  assert.deepEqual(weixinIlink.parseWeixinCommand('/switch 白子'), { type: 'switch_student', targetName: '白子' });
  assert.deepEqual(weixinIlink.parseWeixinCommand('取消'), { type: 'approval', approve: false, code: '' });

  const emitted = [];
  const svc = openclawDesktop.createDesktopWeixinIlinkService({
    stateFile,
    allowLocalTest: true,
    encryptFn: async (s) => Buffer.from('ENC:' + s, 'utf8').toString('base64'),
    decryptFn: async (b64) => Buffer.from(b64, 'base64').toString('utf8').replace(/^ENC:/, ''),
    emitEvent: (ev) => emitted.push(ev),
  });

  const qrStart = await svc.startQrLogin({ baseUrl });
  assert.equal(qrStart.ok, true);
  assert.equal(qrStart.qrcode, 'qr_sess_001');

  const qrPoll = await svc.pollQrStatus({ qrcode: qrStart.qrcode, baseUrl });
  assert.equal(qrPoll.ok, true);
  assert.equal(qrPoll.status, 'confirmed');
  assert.equal(qrPoll.botId, 'bot_id_ba_01');

  const diskJson = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.ok(diskJson.botTokenEnc.startsWith('enc:'));
  assert.equal(diskJson.botTokenEnc.includes('bot_tok_live_abc123'), false);

  const p1 = await svc.pollOnce();
  assert.equal(p1.ok, true);
  assert.equal(p1.messages.length, 1);
  assert.equal(p1.blockedCount, 1);
  assert.equal(p1.nextSyncBuf, 'buf_step_1');
  assert.equal(p1.messages[0].text, '/switch 白子');

  const st1 = await svc.getStatus();
  assert.equal(st1.ownerUserId, 'wx_sensei_owner');
  assert.equal(st1.hasContextToken, true);

  const p2 = await svc.pollOnce();
  assert.equal(p2.ok, true);
  assert.equal(p2.nextSyncBuf, 'buf_step_2');
  assert.equal(p2.messages[0].text, '帮我画樱花');

  const sent = await svc.sendTextReply({ text: '老师好，白子已经切换上线~' });
  assert.equal(sent.ok, true);
  assert.equal(sentPayloads.length, 1);
  assert.equal(sentPayloads[0].headers['authorizationtype'], 'ilink_bot_token');
  assert.equal(sentPayloads[0].headers['authorization'], 'Bearer bot_tok_live_abc123');
  assert.equal(sentPayloads[0].body.msg.to_user_id, 'wx_sensei_owner');
  assert.equal(sentPayloads[0].body.msg.context_token, 'ctx_tok_2');
  assert.equal(sentPayloads[0].body.msg.message_type, 2);
  assert.equal(sentPayloads[0].body.msg.item_list[0].text_item.text, '老师好，白子已经切换上线~');

  const svcReloaded = openclawDesktop.createDesktopWeixinIlinkService({
    stateFile,
    allowLocalTest: true,
    encryptFn: async (s) => Buffer.from('ENC:' + s, 'utf8').toString('base64'),
    decryptFn: async (b64) => Buffer.from(b64, 'base64').toString('utf8').replace(/^ENC:/, ''),
  });
  const stReload = await svcReloaded.getStatus();
  assert.equal(stReload.hasCredentials, true);
  assert.equal(stReload.ownerUserId, 'wx_sensei_owner');
  assert.ok(receivedHeaders.length >= 4);
});

test('Phase 5.5: OpenClaw workspace compiler, CLI QR extraction, and Heartbeat DND eligibility', () => {
  assert.equal(agentOpenClaw.OFFICIAL_WEIXIN_INSTALL_CMD, 'npx -y @tencent-weixin/openclaw-weixin-cli@latest install');

  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'mmt-oc-ws-'));
  try {
    const syncRes = openclawDesktop.syncWorkspaceFiles({
      workspaceDir: tmpWs,
      student: { name: '小鸟游星野', school: '阿拜多斯', persona: '懒散温柔的前辈。', extra: '喜欢水族馆' },
      memory: '老师昨晚夸过咖啡很香',
      recentHistory: [{ role: 'sensei', text: '今天辛苦啦' }, { role: 'student', text: '嘿嘿，老师才是~' }],
      heartbeatCfg: { enabled: false, intervalMin: 180, dndStartHour: 23, dndEndHour: 8 },
    });
    assert.equal(syncRes.ok, true);
    assert.deepEqual(syncRes.files, ['SOUL.md', 'MEMORY.md', 'AGENTS.md', 'HEARTBEAT.md']);

    const soul = fs.readFileSync(path.join(tmpWs, 'SOUL.md'), 'utf8');
    const memory = fs.readFileSync(path.join(tmpWs, 'MEMORY.md'), 'utf8');
    const agents = fs.readFileSync(path.join(tmpWs, 'AGENTS.md'), 'utf8');
    const hb = fs.readFileSync(path.join(tmpWs, 'HEARTBEAT.md'), 'utf8');

    assert.ok(soul.includes('小鸟游星野') && soul.includes('懒散温柔的前辈'));
    assert.ok(memory.includes('老师昨晚夸过咖啡很香') && memory.includes('今天辛苦啦'));
    assert.ok(agents.includes('确认 #XXXX'));
    assert.ok(hb.includes('Enabled: false'));
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }

  const qrHit = agentOpenClaw.extractQrFromCliOutput('Scan QR: https://liteapp.weixin.qq.com/q/abc123XYZ in WeChat');
  assert.equal(qrHit.found, true);
  assert.equal(qrHit.value, 'https://liteapp.weixin.qq.com/q/abc123XYZ');
  assert.equal(agentOpenClaw.extractQrFromCliOutput('installing dependencies...').found, false);

  const offRes = agentOpenClaw.evaluateHeartbeatEligibility({
    enabled: false,
    connected: true,
    ownerUserId: 'u1',
    hasContextToken: true,
  }, new Date('2026-12-13T14:00:00'));
  assert.deepEqual(offRes, { eligible: false, reason: 'disabled' });

  const dndNight = agentOpenClaw.evaluateHeartbeatEligibility({
    enabled: true,
    connected: true,
    ownerUserId: 'u1',
    hasContextToken: true,
    dndStartHour: 23,
    dndEndHour: 8,
  }, new Date('2026-12-13T23:30:00'));
  assert.deepEqual(dndNight, { eligible: false, reason: 'dnd_quiet_hours' });

  const dndMorning = agentOpenClaw.evaluateHeartbeatEligibility({
    enabled: true,
    connected: true,
    ownerUserId: 'u1',
    hasContextToken: true,
    dndStartHour: 23,
    dndEndHour: 8,
  }, new Date('2026-12-13T07:15:00'));
  assert.deepEqual(dndMorning, { eligible: false, reason: 'dnd_quiet_hours' });

  const dayOk = agentOpenClaw.evaluateHeartbeatEligibility({
    enabled: true,
    connected: true,
    ownerUserId: 'u1',
    hasContextToken: true,
    dndStartHour: 23,
    dndEndHour: 8,
    intervalMin: 180,
    lastHeartbeatAtMs: new Date('2026-12-13T09:00:00').getTime(),
  }, new Date('2026-12-13T14:00:00'));
  assert.deepEqual(dayOk, { eligible: true, reason: 'ok' });

  const cooldownBlocked = agentOpenClaw.evaluateHeartbeatEligibility({
    enabled: true,
    connected: true,
    ownerUserId: 'u1',
    hasContextToken: true,
    dndStartHour: 23,
    dndEndHour: 8,
    intervalMin: 180,
    lastHeartbeatAtMs: new Date('2026-12-13T13:30:00').getTime(),
  }, new Date('2026-12-13T14:00:00'));
  assert.deepEqual(cooldownBlocked, { eligible: false, reason: 'cooldown' });
});

test('Phase 5.6: iOS completely removed, full cross-platform wiring, clean-room GPL check, & zero .glb/.gltf', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'ios')), false, 'project/ios directory must be deleted');
  assert.equal(fs.existsSync(path.join(ROOT, '.github', 'workflows', 'build-ios.yml')), false, 'build-ios.yml must be deleted');

  assert.equal(brandManifest.EXTENSION_FILES.includes('weixin-agent-extension.js'), true);
  assert.ok(brandManifest.FJ_ASSETS['/__fj/weixin-clawbot-guide.jpg'], 'ClawBot guide image must be registered in FJ_ASSETS');
  assert.equal(fs.existsSync(path.join(ROOT, 'build', 'weixin-clawbot-guide.jpg')), true, 'build/weixin-clawbot-guide.jpg must exist');
  assert.equal(brandManifest.createFjBrand('.', 'v1').weixinClawBotGuide, './__fj/weixin-clawbot-guide.jpg');

  const wireChecks = [
    ['main.js', ['openclaw-desktop', 'weixin-agent-extension.js', 'mmt-weixin:start-direct-qr', 'mmt-weixin:run-openclaw-install']],
    ['preload.js', ['mmtWeixin', 'startDirectQr', 'runOpenClawInstall']],
    ['web/build-pages.js', ['agent-react-loop.js', 'weixin-ilink.js', 'agent-openclaw.js', 'weixin-agent-extension.js']],
    ['web/web-bridge.js', ['mmtWeixin', 'poll-events']],
    ['web/web-post.js', ['mmt-weixin-overlay', 'mmt_weixin_cfg_v1']],
    ['mmt-features.js', ['mmt_weixin_cfg_v1']],
    ['mmt-locale.js', ['pushSensei', 'weixin-clawbot-guide.jpg', '微信 ClawBot']],
    ['agent-extension.js', ['weixin_openclaw']],
    ['weixin-agent-extension.js', ['weixinClawBotGuide', '微信 ClawBot']],
  ];
  for (const [rel, needles] of wireChecks) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const needle of needles) {
      assert.ok(src.includes(needle), `${rel} missing expected wiring token: ${needle}`);
    }
  }

  const forbiddenA = ['llm', 'hub'].join('-');
  const forbiddenB = ['poly', 'form'].join('');
  const phase5Files = [
    path.join(ROOT, 'core', 'agent-react-loop.js'),
    path.join(ROOT, 'core', 'weixin-ilink.js'),
    path.join(ROOT, 'core', 'agent-openclaw.js'),
    path.join(ROOT, 'core', 'openclaw-desktop.js'),
    path.join(ROOT, 'weixin-agent-extension.js'),
    path.join(ROOT, 'tests', 'agent-phase5-weixin.test.js'),
  ];
  for (const fp of phase5Files) {
    const content = fs.readFileSync(fp, 'utf8').toLowerCase();
    assert.equal(content.includes(forbiddenA), false, `Forbidden reference ${forbiddenA} in ${fp}`);
    assert.equal(content.includes(forbiddenB), false, `Forbidden license ${forbiddenB} in ${fp}`);
  }

  const cleanReport = verifyCleanPackages({ projectDir: ROOT, workspaceDir: path.resolve(ROOT, '..') });
  assert.equal(cleanReport.ok, true);
  assert.equal(cleanReport.glbCount, 0);
  assert.equal(cleanReport.gltfCount, 0);
});

test('Phase 5.7: /菜单, /学生：“名字”, multiline /自定义学生：“名”+“人设”, custom persona UI, & default Arona', () => {
  // 1. Command parser coverage
  assert.deepEqual(weixinIlink.parseWeixinCommand('/菜单'), { type: 'menu' });
  assert.deepEqual(weixinIlink.parseWeixinCommand('/menu'), { type: 'menu' });
  assert.ok(weixinIlink.buildCommandMenuText().includes('/菜单'));
  assert.ok(weixinIlink.buildCommandMenuText().includes('/学生：“学生名字”'));
  assert.ok(weixinIlink.buildCommandMenuText().includes('/自定义学生：“学生名”+“人设描述”'));

  assert.deepEqual(weixinIlink.parseWeixinCommand('/学生：“砂狼白子”'), { type: 'switch_student', targetName: '砂狼白子' });
  assert.deepEqual(weixinIlink.parseWeixinCommand('/学生:"阿洛娜"'), { type: 'switch_student', targetName: '阿洛娜' });
  assert.deepEqual(weixinIlink.parseWeixinCommand('/学生：小鸟游星野'), { type: 'switch_student', targetName: '小鸟游星野' });
  assert.deepEqual(weixinIlink.parseWeixinCommand('/学生 不存在的学生'), { type: 'switch_student', targetName: '不存在的学生' });

  assert.deepEqual(
    weixinIlink.parseWeixinCommand('/自定义学生：“星宫莓”+\n“活泼元气的偶像少女，喜欢草莓圣代。”'),
    { type: 'create_custom_student', name: '星宫莓', persona: '活泼元气的偶像少女，喜欢草莓圣代。' }
  );
  assert.deepEqual(
    weixinIlink.parseWeixinCommand('/自定义学生:"测试员"+"冷静严谨的工程师"'),
    { type: 'create_custom_student', name: '测试员', persona: '冷静严谨的工程师' }
  );

  // 2. Custom student persona input in www/index.html & roster bridge + tutorial menu in mmt-locale.js
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');
  assert.ok(htmlSrc.includes('id="custom-student-persona"'));
  assert.ok(htmlSrc.includes('setCustomPersona'));

  const localeSrc = fs.readFileSync(path.join(ROOT, 'mmt-locale.js'), 'utf8');
  assert.ok(localeSrc.includes('window.__mmtAgentRoster'));
  assert.ok(localeSrc.includes('ensureStudentByName'));
  assert.ok(localeSrc.includes('createCustomStudent'));
  assert.ok(localeSrc.includes('/学生：“学生名字”'));
  assert.ok(localeSrc.includes('/自定义学生：“学生名”+“人设描述”'));

  // 3. Default student Arona in mmt-features.js, ai-extension.js, and weixin-agent-extension.js
  const featSrc = fs.readFileSync(path.join(ROOT, 'mmt-features.js'), 'utf8');
  assert.ok(featSrc.includes("DEMO_STUDENT_CN = '阿洛娜'"));
  const aiSrc = fs.readFileSync(path.join(ROOT, 'ai-extension.js'), 'utf8');
  assert.ok(aiSrc.includes("'阿洛娜':"));
  assert.ok(aiSrc.includes('tryHandleChatSlashCommand'));
  const wxSrc = fs.readFileSync(path.join(ROOT, 'weixin-agent-extension.js'), 'utf8');
  assert.ok(wxSrc.includes('ensureDefaultAronaDuty'));
  assert.ok(wxSrc.includes('无法找到“'));
});
