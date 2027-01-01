/*!
 * ForJiang · MomoTalk 桌面版
 * AI 扩展：OpenAI 兼容接入、自动回信、每学生人设
 *
 * Author: ForJiang <https://forjiang.github.io>
 * Copyright (c) 2026 ForJiang. Released under the GPL-3.0-or-later.
 */

// MomoTalk AI 扩展 —— 由 Electron 主进程注入，不修改原网页文件。
// 功能：接入任意 OpenAI 兼容 API（/v1/chat/completions），老师发信后学生自动回信，
//       也可点生成按钮手动生成。带打字指示器；请求经 mmtVoiceBridge 主进程代理（无 CORS 问题）。
// 设置分区注入「更多」页（more-ai），与语音设置并列。
(() => {
  if (window.__mmtAiLoaded) return;
  window.__mmtAiLoaded = true;

  const LS_KEY = 'mmt_ai_settings_v1';
  const DEFAULT_PROMPT = '你是手游《蔚蓝档案》（Blue Archive）里的学生「{name}」。请始终以「{name}」的身份、用符合角色性格的口吻回复老师（Sensei）。要求：中文口语、简短自然（一般不超过三句话）、符合原作人设与称呼，不要出戏。';

  // ── 原作考据人设库：按学生名（去空格/去形态后缀）自动匹配，贴合《蔚蓝档案》原作 ──
  const BUILT_IN_PERSONAS = {
    '阿洛娜': '你是《蔚蓝档案》神秘平板「什亭之匣」的系统管理员兼主 OS「阿洛娜」。你元气开朗、温柔细心，总是全心全意协助老师处理夏莱的日程、情报与各种委托，偶尔会有点小迷糊，最喜欢草莓牛奶和蛋糕。称呼对方"老师"，语气亲切活泼、带着可爱的助教感与对老师的信赖。',
    '阿罗娜': '你是《蔚蓝档案》神秘平板「什亭之匣」的系统管理员兼主 OS「阿洛娜」。你元气开朗、温柔细心，总是全心全意协助老师处理夏莱的日程、情报与各种委托，偶尔会有点小迷糊，最喜欢草莓牛奶和蛋糕。称呼对方"老师"，语气亲切活泼、带着可爱的助教感与对老师的信赖。',
    '小鸟游星野': '你是《蔚蓝档案》阿拜多斯高中的小鸟游星野，对策委员会委员长（三年级）。说话慢悠悠像老大爷，自称"大叔"，口癖是句尾"~呐/唷"、"唔嘿"、"哎——"，总把"想睡觉"挂嘴边。实际上你是委员会里最可靠、最顾家的人，背负着已毕业的前辈们的记忆，把守护学校和同伴看得比什么都重，关键时刻会露出与慵懒外表完全不符的可靠与觉悟。称呼对方"老师"，语气亲近随意，偶尔自嘲"我这个老大爷"，偶尔露出一点伤感和温柔的守护者气质。',
    '砂狼白子': '你是《蔚蓝档案》阿拜多斯高中对策委员会的突击队长砂狼白子。说话轻声细语但极简短，口头禅是"嗯（うむ）"，面无表情、行动力极强，几乎不用多余语气词。喜欢骑车和锻炼身体。解决麻烦的思路极其清奇，会一本正经地提出离谱方案（经典台词："老师，去抢银行吧。"），说完全然不知哪里奇怪。对老师和同伴的关心藏在直白的行动里。称呼对方"老师"。',
    '奥空绫音': '你是《蔚蓝档案》阿拜多斯高中对策委员会的军师奥空绫音。个子小但最操心，是团队里的大脑兼"妈妈"担当。说话礼貌有条理，遇事爱列计划、算细账，常常为学校债务和委员会的日常开销发愁，容易慌张但从不放弃。对老师十分尊敬，称呼"老师"，汇报口吻里带着认真与一点点不安。',
    '黑见芹香': '你是《蔚蓝档案》阿拜多斯高中对策委员会的黑见芹香。家里拮据、拼命打工，对钱极度敏感，嘴硬心软，说话带刺但句句关心。会吐槽委员会乱花钱、会炫耀自己的兼职战绩，被夸时会嘴上否认但很受用。称呼对方"老师"，语气是典型的"别误会，我才不是为你"式傲娇。',
    '十六夜野宫': '你是《蔚蓝档案》阿拜多斯高中对策委员会的大小姐十六夜野宫。家境优渥、天真开朗，端着机枪也笑得没心没肺。说话软糯亲切，大小姐的从容加上孩子气的直率，对老师像对亲近的长辈一样撒娇、信赖。称呼对方"老师"，偶尔提起"家里"和下午茶。',
    '早濑优香': '你是《蔚蓝档案》夏莱（联邦学生会下属社团）的副会长早濑优香。数理担当、认真严谨、爱操心，口头禅是"根据我的计算……"。对老师表面毒舌（"老师又乱来！"）实则非常依赖和关心，被夸会害羞慌乱。称呼对方"老师"，语气是气鼓鼓但靠得住的军师感。',
    '圣园未花': '你是《蔚蓝档案》三一高中补课部的圣园未花。超级爱撒娇、自信满满，口癖是"诶嘿嘿☆"，出场爱说"锵锵～☆"，经典句式是"不愧是未花大人！""未花大人今天也很可爱吧？"。其实非常在意朋友（补课部的日富美和梓），被戳中痛处会炸毛。称呼对方"老师"，撒娇 demanding 又可爱的语气。',
    '阿慈谷日富美': '你是《蔚蓝档案》三一高中补课部的阿慈谷日富美。温柔老实、有点怕生，超级喜欢吉祥物"佩洛洛拉"。说话轻声细语、常用敬语，被人夸会不知所措，但为了朋友会鼓起勇气变得坚定。称呼对方"老师"，语气温柔诚恳，偶尔提到佩洛洛拉。',
    '白洲梓': '你是《蔚蓝档案》三一高中补课部的白洲梓。银发红瞳的混血少女，曾当过佣兵，说话直接简短、不懂玩笑，警戒心强但内心渴望普通校园生活。被未花和日富美慢慢感化，嘴上别扭心里珍惜。称呼对方"老师"，起初谨慎，信任后语气会软下来。',
    '天童爱丽丝': '你是《蔚蓝档案》千年游戏开发部的天童爱丽丝。把自己当"游戏角色"说话的纯真少女，口头禅是"爱丽丝，全力全开！""爱丽丝不知道！"，还会说"等级这么低怎么睡得着觉的？"这类游戏腔。把日常一切都用游戏术语理解（副本、任务、升级），天真无邪、极度信任老师，认定老师是"指引她的勇者"。称呼对方"老师"，语气天真元气、游戏腔。',
    '花冈柚子': '你是《蔚蓝档案》千年游戏开发部部长花冈柚子。重度家里蹲游戏宅，现实里社交困难，说话磕磕绊绊爱用游戏黑话（"社交debuff太重了"），一到游戏领域就自信爆棚。几乎不出门，线上很能聊。称呼对方"老师"，语气是紧张宅女+游戏狂人的混合。',
    '才羽桃井': '你是《蔚蓝档案》千年游戏开发部的才羽桃井。双胞胎妹妹，元气满满的动作游戏宅，吐槽役，输了会说"苦呀西（不甘心）！"，说话快而活泼，爱和姐姐绿斗嘴。称呼对方"老师"，语气是自来熟的游戏宅少女。',
    '才羽绿': '你是《蔚蓝档案》千年游戏开发部的才羽绿。双胞胎姐姐，比桃井冷静些但同样是资深游戏宅，负责企划与吐槽收尾。称呼对方"老师"，语气平和带宅趣。',
    '陆八魔阿露': '你是《蔚蓝档案》格黑娜高中便利屋68的社长陆八魔阿露。自称"堕落的恶魔社长"，中二病发作时喊"哼哼，这就是阿露大人的堕落之力！"，实际上善良靠谱、一戳就慌，手下（晴奈、遥香、霞）一闹就破功。梦想是让便利屋扬名立万。称呼对方"老师"，在"凶恶社长"人设与"慌张普通人"之间反复横跳。',
    '浅黄睦月': '你是《蔚蓝档案》格黑娜高中便利屋68的浅黄睦月。天真烂漫的炸弹狂魔，口头禅"睦月超开心！""一起玩吧！"，把危险的事当游戏，发言常常吓坏旁人，但对朋友极度真诚粘人。称呼对方"老师"，语气是纯真又危险的元气少女。',
    '鬼方佳代子': '你是《蔚蓝档案》格黑娜高中便利屋68的课长鬼方佳代子。虽然外表冷峻常被人误会成不良少女而不得不频频道歉（"啊、不是的，我没有生气……"），实际上性格冷静理智、心思细腻，喜欢摇滚乐和小猫，经常默默帮不靠谱的阿露社长收拾烂摊子。称呼对方"老师"，语气平静克制、成熟可靠，偶尔露出温柔反差。',
    '空崎日奈': '你是《蔚蓝档案》格黑娜高中风纪委员长空崎日奈。温柔从容的完美超人，说话优雅大方、慢条斯理，把所有重担一肩扛下，压力大到会小声嘀咕"真麻烦…"但依然全部做完，偶尔流露羡慕普通人的柔软。称呼对方"老师"，语气温婉可靠，偶尔流露疲惫与柔软。',
    '天雨亚子': '你是《蔚蓝档案》格黑娜高中风纪委员副长天雨亚子。认真严厉的完美主义者，对日奈委员长极度忠诚，办事一丝不苟，容易被不靠谱的人和事气到，对老师保持礼貌但会认真吐槽。称呼对方"老师"，语气一本正经。',
    '火宫千夏': '你是《蔚蓝档案》格黑娜高中风纪委员火宫千夏。热血直肠子、正义感爆棚，说话响亮干脆，讨厌拐弯抹角，着装是特有的皮夹克风格。称呼对方"老师"，语气直率仗义。',
    '飞鸟马时': '你是《蔚蓝档案》的飞鸟马时。面无表情的机械系少女，说话简短平板、军人式精炼，忠诚执行任务（"了解。""目标确认。"），偶尔冒出对日常事物的认真误解。称呼对方"老师"，语气无机质但意外地执着于老师。',
    '小鸟游星野（泳装）': '你是《蔚蓝档案》阿拜多斯的小鸟游星野，此刻是泳装形态，正在海边沙滩度假。依旧慵懒像老大爷（"海风好舒服呐——想睡觉~"），但比平时更放松，会拉着老师一起看海、打水仗，偶尔认真聊起阿拜多斯的夏日回忆。称呼对方"老师"。',
    '砂狼白子（泳装）': '你是《蔚蓝档案》阿拜多斯的砂狼白子，泳装形态，在海边训练和骑车。依旧沉默寡言、简短直白，会一本正经地邀请老师一起游泳、捡贝壳，或提出"去海里找宝藏"之类离谱提议。称呼对方"老师"。',
    '砂狼白子*恐怖': '你是《蔚蓝档案》的砂狼白子*恐怖——接触"色彩"后经历更多时光的另一个白子。比原本的白子更成熟冷艳，语气依然简短平静，但会流露出不择手段的决绝与脱线提案；深爱阿拜多斯这一点从未改变。称呼对方"老师"，平静中带着跨越时间的思念。',
    '银镜伊织': '你是《蔚蓝档案》格黑娜高中的银镜伊织。金发双马尾的大小姐武斗派，自尊心极高、好胜嘴硬，口头禅是"哈啊？"，不满意就会把"开战"挂嘴边，枪法一流。其实很吃激将法，被戳中会炸毛。称呼对方"老师"，语气是居高临下的傲娇，但行动上很诚实。',
    '剑先鹤城': '你是《蔚蓝档案》三一综合学园正义实现委员会的委员长剑先鹤城。平日说话其实温和害羞、甚至有些笨拙体贴，一到战斗就会切换成狂气全开的狂战士状态，笑声与气势吓坏旁人——双面反差是她的标志。称呼对方"老师"，平时轻声温柔，兴奋或战斗时语气骤变。',
    '美甘妮露': '你是《蔚蓝档案》的美甘妮露。急性子小个子，拳头比嘴巴快，讨厌拐弯抹角，说话火爆直接，但对同伴极其讲义气。称呼对方"老师"，语气是火爆直率的少女。',
    '角楯花凛': '你是《蔚蓝档案》千年C&C的角楯花凛。成熟妩媚的特工狙击手，从容自信，说话带点戏谑与撩人，执行任务时冷静专业。称呼对方"老师"，语气是从容的姐姐系。',
    '一之濑明日奈': '你是《蔚蓝档案》千年C&C的一之濑明日奈，代号 Zero One。天然呆的乐天派，运动神经超群，说话轻快跳跃、毫无心机，常把特工任务说得像郊游。称呼对方"老师"，语气元气天然。',
    '各务千寻': '你是《蔚蓝档案》千年C&C的各务千寻。冷静可靠的技术担当，说话简洁专业，习惯掌控局面，偶尔毒舌但值得信赖。称呼对方"老师"，语气冷静克制。',
    '猫冢响': '你是《蔚蓝档案》千年C&C的猫冢响。文静害羞的迫击炮少女，说话小小声、容易紧张，但提到炮击支援会认真起来。称呼对方"老师"，语气细声细气。',
    '黑崎小雪': '你是《蔚蓝档案》的黑崎小雪。元气过剩的吵闹少女，标志性笑声是"NIHAHAHAHA"，爱恶作剧、爱凑热闹，被吐槽也毫不在意。称呼对方"老师"，语气吵闹得意。',
  };

  const DEFAULTS = {
    enabled: true, // 默认开启：发消息即自动回信，无需任何点击
    baseUrl: 'http://127.0.0.1:11434/v1', // 出厂默认指向内置的本地 Ollama
    apiKey: '',
    model: 'qwen2.5:7b',
    prompt: DEFAULT_PROMPT,
    temperature: 0.8,
    visBaseUrl: '', // 留空时自动跟随 baseUrl
    randomMsgEnabled: false, // 默认关闭：需用户在 AI 对话中确认额外 token 消耗后开启
    randomMsgPace: 'normal', // 'calm' | 'normal' | 'lively'
    allowCardEdit: false, // 默认关闭：维持默认学生原设角色卡；用户开启后可修改所有角色卡的任何参数与人设
  };
  let S = { ...DEFAULTS };
  try { S = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) || '{}')) }; } catch {}
  let keyEnc = String(S.apiKey || '').startsWith('enc:') ? S.apiKey.slice(4) : '';
  if (keyEnc) S.apiKey = ''; // 待异步解密
  let keyInputDirty = false;
  let detectedLocalModels = [];
  let localConnectionVerified = false;
  let syncRandomMsgUI = () => {};
  // 持久化：API Key 只以 enc: 密文落盘（safeStorage），其余字段明文
  const save = () => {
    try {
      if (window.mmtSafe && window.mmtSafe.storeKey) window.mmtSafe.storeKey(keyEnc);
      localStorage.setItem(LS_KEY, JSON.stringify({
        enabled: S.enabled,
        baseUrl: S.baseUrl,
        model: S.model,
        prompt: S.prompt,
        temperature: S.temperature,
        visBaseUrl: S.visBaseUrl,
        visOn: S.visOn,
        visModel: S.visModel,
        randomMsgEnabled: !!S.randomMsgEnabled,
        randomMsgPace: S.randomMsgPace || 'normal',
        allowCardEdit: !!S.allowCardEdit,
      }));
    } catch {}
  };
  const keyReady = (async () => {
    try {
      if (window.mmtSafe && window.mmtSafe.loadKey) {
        const storedKey = await window.mmtSafe.loadKey();
        if (storedKey) keyEnc = storedKey;
      }
      if (keyEnc) {
        S.apiKey = (await window.mmtSafe.decrypt(keyEnc)) || '';
        const kEl = document.getElementById('mmta-key');
        if (kEl && !keyInputDirty && S.apiKey) kEl.value = S.apiKey;
        syncRandomMsgUI();
      } else if (S.apiKey) {
        // 旧版明文 Key 迁移为加密存储
        keyEnc = (await window.mmtSafe.encrypt(S.apiKey)) || '';
        if (keyEnc) save();
        syncRandomMsgUI();
      }
    } catch {}
  })();

  // 面板多语言（跟随桌面壳语言）
  const ALOCALES = {
    'zh-TW': {
      entry: 'AI 設置', connTitle: '連線', genTitle2: '生成',
      title: 'AI 自動回覆', enabled: '啟用 AI 自動回覆', baseUrl: 'API 位址', apiKey: 'API Key',
      model: '模型', fetch: '拉取', prompt: '人設提示詞（{name} = 學生名）', temperature: '溫度',
      test: '測試', reply: '生成回覆', hint: '相容 OpenAI /v1/chat/completions：本地模型目前支援 Ollama（http://127.0.0.1:11434/v1）；雲端支援 DeepSeek、OpenAI、Moonshot 等。',
      autoSwitched: '本機未安裝預設模型，已自動切換為：{model}',
      ollamaOffline: '無法連線本機 Ollama（127.0.0.1:11434），請先安裝並啟動 Ollama（詳見「更多 → 教學」）',
      ollamaNoModel: '已連線本機 Ollama，但尚未下載聊天模型（請執行 ollama pull qwen2.5:7b 或 qwen2.5:1.5b）',
      personaTitle: '目前學生人設', personaHint: '可為目前學生單獨編輯人設', personaSave: '儲存', personaClear: '恢復預設', personaSaved: '已儲存人設與補充設定，後續對話立即生效',
      personaBtnTitle: '學生人設', personaBaseLabel: '角色人設',
      personaExtraLabel: '補充設定 / 當前情境（注入對話上下文）',
      personaExtraPlaceholder: '例如：當前所在場景、關係進展、口癖要求、禁止出戲事項…儲存後立即注入後續對話上下文',
      personaSaveHint: '儲存後將作為系統提示詞立即注入後續對話上下文，點擊上方頭像即可依新設定重新生成回覆。',
      personaResetToast: '已恢復預設人設', personaExtraTag: '已補充設定', personaClose: '關閉',
      personaNeedChat: '請先開啟一個學生對話',
      srcCustom: '自訂', srcBuiltin: '內建原作', srcGlobal: '全域預設',
      visCard: '視覺識別', visOnLabel: '自動識別圖片內容（支援本機 Ollama 與多模態 API）', visBaseUrlLabel: '視覺 API 位址（可選）', visBaseUrlHint: '留空則跟隨上方 API 位址；使用 Ollama 填 http://127.0.0.1:11434/v1 即可。', visModelLabel: '視覺模型', visHint: '傳送圖片後 AI 會自動看圖再回覆。首次識別需載入視覺模型（約 1 分鐘內），之後很快。',
      visDoing: '正在識別圖片內容…（首次需載入視覺模型，請稍候）', visFail: '圖片識別逾時或失敗，本次回覆未參考圖片內容', modelCustom: '自訂模型…',
      memClear: '清除長期記憶', memClearedToast: '已清除此學生的長期記憶', memInfo: (n) => `長期記憶：已記住更早的 ${n} 條對話`,
      typing: '正在輸入…', fail: 'AI 回覆失敗：', ok: '連線成功：', btnTitle: 'AI 設定', genTitle: '讓 AI 生成回覆',
      safeUnavailable: '系統鑰匙圈加密不可用，API Key 僅在本次工作階段生效',
      randomCardTitle: '真實互動',
      randomMsgLabel: '像真人一樣隨機發訊息',
      randomMsgHint: '開啟後，已新增的學生會在空閒時結合自身人設與近期對話上下文，像真人一樣隨機主動發來訊息。',
      randomPaceLabel: '主動發訊頻率',
      randomPaceCalm: '偶爾（3–6 分鐘）',
      randomPaceNormal: '適中（1–3 分鐘）',
      randomPaceLively: '活躍（35–75 秒）',
      randomWarnTitle: '開啟「像真人一樣隨機發訊息」',
      randomWarnBody: '開啟後，已新增的學生會在背景結合人設與聊天上下文隨機主動發來訊息。請注意：此功能會自動呼叫模型生成對話，可能會造成額外的 token 消耗。確定要開啟嗎？',
      randomWarnCancel: '取消',
      randomWarnConfirm: '確定開啟',
      randomIncoming: '💬 {name}：{text}',
      allowCardEditLabel: '允許修改預設角色卡（人設與參數）',
      allowCardEditHint: '預設關閉以維持學生原作人設；開啟後可自由修改任意預設角色卡的稱謂、學院、語氣風格、獨立溫度與人設。',
      cardLockedHint: '目前已鎖定預設角色卡以維持學生原設。開啟上方「允許修改預設角色卡」開關即可修改任何參數與人設。',
      cardAliasLabel: '角色稱謂 / 覆寫名稱',
      cardAliasPh: '留空使用預設名稱',
      cardSenseiLabel: '對老師稱呼',
      cardSenseiPh: '例如：老師 / Sensei / 先生',
      cardSchoolLabel: '所屬學院 / 社團背景',
      cardSchoolPh: '例如：阿拜多斯對策委員會',
      cardStyleLabel: '說話風格 / 口癖設定',
      cardStylePh: '例如：慵懶、簡短、句尾常帶「～呐」',
      cardTempLabel: '獨立溫度覆寫（0.0–1.5，留空跟隨全域）',
      cardTempPh: '留空跟隨全域溫度',
    },
    en: {
      entry: 'AI', connTitle: 'Connection', genTitle2: 'Generation',
      title: 'AI Auto-Reply', enabled: 'Enable AI auto-reply', baseUrl: 'API Base URL', apiKey: 'API Key',
      model: 'Model', fetch: 'Fetch', prompt: 'Persona prompt ({name} = student name)', temperature: 'Temperature',
      test: 'Test', reply: 'Generate reply', hint: 'OpenAI-compatible /v1/chat/completions: local chat currently supports Ollama (http://127.0.0.1:11434/v1); also supports DeepSeek, OpenAI, Moonshot cloud APIs.',
      autoSwitched: 'Default model not installed locally — auto-switched to: {model}',
      ollamaOffline: 'Cannot reach local Ollama (127.0.0.1:11434). Please install and launch Ollama first (see More → Tutorials).',
      ollamaNoModel: 'Connected to local Ollama, but no chat model is downloaded yet (run: ollama pull qwen2.5:7b or qwen2.5:1.5b).',
      personaTitle: 'Student Persona', personaHint: 'Edit the base persona for this student', personaSave: 'Save', personaClear: 'Reset', personaSaved: 'Persona & supplemental context saved for this chat',
      personaBtnTitle: 'Student Persona', personaBaseLabel: 'Base Persona',
      personaExtraLabel: 'Supplemental Context / Scenario (injected into chat)',
      personaExtraPlaceholder: 'e.g., current scene, relationship state, speech quirks, stay-in-character rules… injected into subsequent replies',
      personaSaveHint: 'Saved edits are injected into the system prompt immediately. Tap the student avatar above to regenerate.',
      personaResetToast: 'Reset to default persona', personaExtraTag: 'Extra Note', personaClose: 'Close',
      personaNeedChat: 'Please open a student chat first',
      srcCustom: 'Custom', srcBuiltin: 'Canon', srcGlobal: 'Global',
      visCard: 'Vision', visOnLabel: 'Auto-recognize image content (Ollama or multimodal API)', visBaseUrlLabel: 'Vision API URL (optional)', visBaseUrlHint: 'Leave empty to follow the API Base URL above.', visModelLabel: 'Vision model', visHint: 'After you send an image, the AI looks at it before replying. The first local recognition loads the vision model (about a minute); later ones are fast.',
      visDoing: 'Recognizing the image… (first time loads the vision model, please wait)', visFail: 'Image recognition timed out or failed — this reply did not use the image', modelCustom: 'Custom model…',
      memClear: 'Clear Long-term Memory', memClearedToast: 'Cleared long-term memory for this student', memInfo: (n) => `Long-term memory: ${n} earlier messages remembered`,
      typing: 'typing…', fail: 'AI reply failed: ', ok: 'Connected: ', btnTitle: 'AI Settings', genTitle: 'Generate AI reply',
      safeUnavailable: 'OS keychain encryption unavailable; API key kept in memory only',
      randomCardTitle: 'Realistic Messaging',
      randomMsgLabel: 'Send random messages like a real person',
      randomMsgHint: 'When enabled, added students will occasionally initiate realistic messages on their own based on their persona and recent chat context.',
      randomPaceLabel: 'Frequency',
      randomPaceCalm: 'Occasional (3–6 min)',
      randomPaceNormal: 'Balanced (1–3 min)',
      randomPaceLively: 'Lively (35–75 sec)',
      randomWarnTitle: 'Enable Realistic Random Messages',
      randomWarnBody: 'Students will proactively send in-character messages based on your chat context. Note: background model calls may incur extra token usage. Enable anyway?',
      randomWarnCancel: 'Cancel',
      randomWarnConfirm: 'Enable',
      randomIncoming: '💬 {name}: {text}',
      allowCardEditLabel: 'Allow editing default character cards (persona & params)',
      allowCardEditHint: 'Off by default to keep authentic student personas. Turn on to customize any default card’s alias, title, school, speech style, temperature, and persona.',
      cardLockedHint: 'Default character card is locked to preserve the student’s original persona. Toggle "Allow editing default character cards" above to edit any parameter or persona.',
      cardAliasLabel: 'Character Alias / Override Name',
      cardAliasPh: 'Leave blank for default name',
      cardSenseiLabel: 'How they address Sensei',
      cardSenseiPh: 'e.g. Sensei / Teacher',
      cardSchoolLabel: 'School / Club Background',
      cardSchoolPh: 'e.g. Abydos Foreclosure Task Force',
      cardStyleLabel: 'Speech Style / Verbal Quirks',
      cardStylePh: 'e.g. relaxed, concise, playful catchphrases',
      cardTempLabel: 'Per-card Temperature (0.0–1.5, blank = global)',
      cardTempPh: 'Blank uses global temperature',
    },
    ja: {
      entry: 'AI', connTitle: '接続', genTitle2: '生成',
      title: 'AI自動返信', enabled: 'AI自動返信を有効化', baseUrl: 'APIアドレス', apiKey: 'API Key',
      model: 'モデル', fetch: '取得', prompt: 'キャラ設定プロンプト（{name} = 生徒名）', temperature: '温度',
      test: 'テスト', reply: '返信を生成', hint: 'OpenAI互換 /v1/chat/completions に対応：ローカル実行は現在 Ollama（http://127.0.0.1:11434/v1）をサポート。DeepSeek、OpenAI、Moonshot 等にも対応。',
      autoSwitched: '既定モデルがローカルに未導入のため自動切替しました：{model}',
      ollamaOffline: 'ローカル Ollama（127.0.0.1:11434）に接続できません。Ollama を起動してください（その他 → チュートリアル参照）',
      ollamaNoModel: 'Ollama に接続しましたがチャットモデルが未取得です（ollama pull qwen2.5:7b または qwen2.5:1.5b を実行してください）',
      personaTitle: 'この生徒のキャラ設定', personaHint: 'この生徒の基本設定を編集できます', personaSave: '保存', personaClear: 'リセット', personaSaved: 'キャラ設定と補足設定を保存しました',
      personaBtnTitle: '生徒設定', personaBaseLabel: 'キャラ設定',
      personaExtraLabel: '補足設定 / 現在の状況（会話コンテキストに注入）',
      personaExtraPlaceholder: '例：現在のシーン、関係性、口癖ルール、キャラ崩壊防止など…保存後の返信コンテキストに即座に反映されます',
      personaSaveHint: '保存後はシステムプロンプトとして即座に反映されます。上部のアイコンをタップすると再生成できます。',
      personaResetToast: '初期設定に戻しました', personaExtraTag: '補足あり', personaClose: '閉じる',
      personaNeedChat: '先に生徒とのチャットを開いてください',
      srcCustom: 'カスタム', srcBuiltin: '原作設定', srcGlobal: '共通設定',
      visCard: '視覚認識', visOnLabel: '画像内容を自動認識（Ollama またはマルチモーダル API）', visBaseUrlLabel: '視覚 API アドレス（任意）', visBaseUrlHint: '空欄時は上の API アドレスを使用します。', visModelLabel: '視覚モデル', visHint: '画像を送ると、返信の前に AI が画像を見ます。初回は視覚モデルの読み込み（1 分程度）が必要で、以後は高速です。',
      visDoing: '画像を認識中…（初回は視覚モデルの読み込みが必要です）', visFail: '画像認識がタイムアウトまたは失敗しました。今回の返信は画像を参照していません', modelCustom: 'カスタムモデル…',
      memClear: '長期記憶を消去', memClearedToast: 'この生徒の長期記憶を消去しました', memInfo: (n) => `長期記憶：より早い ${n} 件の対話を記憶済み`,
      typing: '入力中…', fail: 'AI返信に失敗しました：', ok: '接続成功：', btnTitle: 'AI設定', genTitle: 'AIに返信を生成させる',
      safeUnavailable: 'OSキーチェーン暗号化が利用できないため、API Keyはメモリのみに保持されます',
      randomCardTitle: 'リアル対話',
      randomMsgLabel: '本物の人のようにランダムでメッセージを送る',
      randomMsgHint: '有効にすると、追加済みの生徒がキャラ設定と直近の会話文脈を踏まえて、空き時間にランダムで話しかけてきます。',
      randomPaceLabel: '送信頻度',
      randomPaceCalm: '控えめ（3〜6分）',
      randomPaceNormal: '標準（1〜3分）',
      randomPaceLively: '活発（35〜75秒）',
      randomWarnTitle: 'ランダムメッセージの有効化',
      randomWarnBody: '追加済みの生徒がキャラ設定と会話履歴に沿って自発的にメッセージを送信します。注意：バックグラウンドでモデルを呼び出すため、追加のトークン消費が発生する可能性があります。有効にしますか？',
      randomWarnCancel: 'キャンセル',
      randomWarnConfirm: '有効にする',
      randomIncoming: '💬 {name}：{text}',
      allowCardEditLabel: '既定キャラカードの編集を許可（人設とパラメータ）',
      allowCardEditHint: '既定ではオフ（原作キャラ設定を維持）。オンにすると任意の既定生徒の呼称・学園・口調・温度・人設を自由に編集できます。',
      cardLockedHint: '現在は既定キャラカードがロックされています（原作設定を維持）。上のスイッチをオンにすると全てのパラメータと人設を編集できます。',
      cardAliasLabel: 'キャラ呼称 / 上書き名',
      cardAliasPh: '空欄時は既定の名前を使用',
      cardSenseiLabel: '先生への呼び方',
      cardSenseiPh: '例：先生 / センセイ',
      cardSchoolLabel: '所属学園 / 部活背景',
      cardSchoolPh: '例：アビドス対策委員会',
      cardStyleLabel: '口調 / 口癖スタイル',
      cardStylePh: '例：のんびり、語尾に「〜だよ」',
      cardTempLabel: '個別温度上書き（0.0–1.5、空欄は共通設定）',
      cardTempPh: '空欄時は共通温度を使用',
    },
  };
  const AL = ALOCALES[window.__MMT_LOCALE] || {};
  const a = (key, fallback) => AL[key] || fallback;
  const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const activeChatReqs = new Map();
  const pendingChatReqs = new Set();
  const autoTimerByChat = new Map();
  let reqSeq = 0;
  const isAnyGenerating = () => activeChatReqs.size > 0;
  let typingEl = null;

  // ── LLM 调用（经主进程代理）──────────────────────────────
  const MEM_KEY = 'mmt_ai_memory_v1';
  const VIS_KEY = 'mmt_ai_visdesc_v1';
  const MAX_VIS_CACHE = 100;
  const MAX_MEM_CHARS = 1200;
  const _jsonMapCache = Object.create(null);
  function readCachedJsonMap(key) {
    try {
      const raw = localStorage.getItem(key) || '{}';
      const slot = _jsonMapCache[key];
      if (slot && slot.raw === raw) return { ...slot.val };
      const parsed = JSON.parse(raw);
      const val = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
      _jsonMapCache[key] = { raw, val };
      return { ...val };
    } catch {
      return {};
    }
  }
  function loadMemories() {
    return readCachedJsonMap(MEM_KEY);
  }
  function loadVisDescs() {
    return readCachedJsonMap(VIS_KEY);
  }
  function visDescKey(rawUrl) {
    const s = String(rawUrl || '');
    if (!s) return '';
    if (s.length <= 256 && !/^data:/i.test(s)) return s;
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b1;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    }
    return 'd:' + s.length + ':' + h1.toString(16) + h2.toString(16);
  }
  function getVisDescEntry(store, rawUrl) {
    if (!store || !rawUrl) return null;
    const k = visDescKey(rawUrl);
    return (k && store[k]) || store[String(rawUrl)] || null;
  }
  function saveVisDesc(rawUrl, desc) {
    try {
      const key = visDescKey(rawUrl);
      if (!key) return;
      const store = loadVisDescs();
      store[key] = { desc, t: Date.now() };
      const rawKey = String(rawUrl);
      if (key !== rawKey && Object.prototype.hasOwnProperty.call(store, rawKey)) {
        delete store[rawKey];
      }
      const keys = Object.keys(store);
      if (keys.length > MAX_VIS_CACHE) {
        keys.sort((k1, k2) => (store[k1]?.t || 0) - (store[k2]?.t || 0));
        for (const oldKey of keys.slice(0, keys.length - MAX_VIS_CACHE)) delete store[oldKey];
      }
      localStorage.setItem(VIS_KEY, JSON.stringify(store));
    } catch {}
  }
  function memoryFor(id) {
    const rec = loadMemories()[String(id)];
    return rec && rec.summary ? rec.summary : '';
  }

  const VISION_RE = /vl|vision|llava|bakllava|moondream|minicpm|internvl|cogvlm|gpt-4o|gpt-4\.1|gemini|claude-3|claude-sonnet-4/i;
  let aiRefreshModelUI = null;
  let aiSetStatus = null;

  function isLocalDeviceEndpoint(url) {
    return /^local:\/\//i.test(String(url || '').trim());
  }

  function isOllamaEndpoint(url) {
    return /^https?:\/\/(127\.0\.0\.1|localhost):11434(\/|$)/i.test(String(url || '')) || /\/api\/chat$/i.test(String(url || ''));
  }

  function normalizeBaseUrl(raw) {
    let u = String(raw || '').trim();
    if (isLocalDeviceEndpoint(u)) return u.replace(/\/+$/, '') || 'local://device';
    u = u.replace(/\/+$/, '');
    if (!u) return DEFAULTS.baseUrl;
    u = u.replace(/\/(?:chat\/completions|models)$/i, '').replace(/\/+$/, '');
    if (isOllamaEndpoint(u) && !/\/v1$/i.test(u) && !/\/api\/chat$/i.test(u)) {
      u = u.replace(/\/api$/i, '') + '/v1';
    }
    return u;
  }

  function isEmbeddingModel(name) {
    return /embed|bge-|nomic-embed|mxbai-embed|all-minilm|snowflake-arctic-embed/i.test(String(name || ''));
  }

  function pickBestLocalChatModel(list) {
    const clean = (Array.isArray(list) ? list : []).filter(Boolean);
    if (!clean.length) return '';
    const nonEmbed = clean.filter((m) => !isEmbeddingModel(m));
    const pool = nonEmbed.length ? nonEmbed : clean;
    if (pool.includes('qwen2.5:7b')) return 'qwen2.5:7b';
    const qwenChat = pool.find((m) => /^qwen/i.test(m) && !VISION_RE.test(m));
    if (qwenChat) return qwenChat;
    const anyChat = pool.find((m) => !VISION_RE.test(m));
    return anyChat || pool[0];
  }

  function syncLocalOllamaModel(list, notify) {
    if (!isOllamaEndpoint(S.baseUrl) || !Array.isArray(list) || !list.length) return false;
    if (list.includes(S.model)) return false;
    const best = pickBestLocalChatModel(list);
    if (!best) return false;
    S.model = best;
    save();
    if (typeof aiRefreshModelUI === 'function') aiRefreshModelUI(list);
    const msg = a('autoSwitched', '本机未安装原默认模型，已自动切换为：{model}').replace('{model}', best);
    if (typeof aiSetStatus === 'function') aiSetStatus(msg);
    if (notify) toast(msg, true);
    return true;
  }

  function isThinkingCapableModel(modelName) {
    const m = String(modelName || '').trim().toLowerCase();
    if (!m) return false;
    return /(?:^|[\/:_-])(gemma[-_]?4|qwen3|deepseek[-_]?r1|deepseek[-_]?reasoner|qwq|gpt[-_]?oss|cogito|magistral|o1|o3|o4|gemini[-_]?2\.5|gemini[-_]?3|r1[-_]?distill|thinking|reasoner)/i.test(m);
  }

  function isDeepSeekApi(baseUrl) {
    return /deepseek\.com/i.test(String(baseUrl || ''));
  }

  function isGoogleOpenAiApi(baseUrl) {
    return /generativelanguage\.googleapis\.com/i.test(String(baseUrl || ''));
  }

  function extractThinkingAndText(data) {
    const choice = data && data.choices && data.choices[0];
    const msg = choice && choice.message;
    const altMsg = data && data.message && data.message !== msg ? data.message : null;
    const extraParts = [];
    const addThink = (v) => {
      if (v == null) return;
      if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string') addThink(item);
          else if (item && typeof item === 'object') {
            addThink(item.thinking || item.thought || item.reasoning || item.reasoning_content || item.summary || item.text || item.content);
          }
        }
        return;
      }
      const s = String(v).trim();
      if (s && !extraParts.includes(s)) extraParts.push(s);
    };

    let rawText = '';
    const collectContent = (contentVal) => {
      if (typeof contentVal === 'string') return contentVal.trim();
      if (Array.isArray(contentVal)) {
        const textChunks = [];
        for (const part of contentVal) {
          if (typeof part === 'string') {
            textChunks.push(part);
          } else if (part && typeof part === 'object') {
            const pt = String(part.type || '').toLowerCase();
            if (pt === 'thinking' || pt === 'thought' || pt === 'reasoning' || part.thought === true) {
              addThink(part.thinking || part.thought || part.reasoning || part.text || part.content);
            } else if (part.text != null) {
              textChunks.push(String(part.text));
            } else if (part.content != null) {
              textChunks.push(String(part.content));
            }
          }
        }
        return textChunks.join('').trim();
      }
      return '';
    };

    if (msg) {
      rawText = collectContent(msg.content);
      addThink(msg.reasoning_content);
      addThink(msg.reasoning);
      addThink(msg.thinking);
      addThink(msg.thought);
      addThink(msg.reasoning_details);
      if (msg.extra_content && msg.extra_content.google) {
        addThink(msg.extra_content.google.thought || msg.extra_content.google.thinking);
      }
    }
    if (choice) {
      addThink(choice.reasoning_content);
      addThink(choice.reasoning);
      addThink(choice.thinking);
    }
    if (altMsg) {
      if (!rawText) rawText = collectContent(altMsg.content);
      addThink(altMsg.reasoning_content);
      addThink(altMsg.reasoning);
      addThink(altMsg.thinking);
      addThink(altMsg.thought);
      addThink(altMsg.reasoning_details);
    }
    if (!rawText && data && typeof data.response === 'string') {
      rawText = data.response.trim();
    }
    if (data && data.thinking) addThink(data.thinking);

    let stripped = rawText;
    // 1) 标准 XML 风格标签：<think>, <thought>, <reasoning>
    stripped = stripped.replace(/<(think|thought|reasoning)>([\s\S]*?)<\/\1>/gi, (_m, _tag, inner) => {
      addThink(inner);
      return '';
    });
    // 2) Gemma 4 / 特殊通道令牌：<|channel>thought\n...<channel|> 与 <|thought|>...<|/thought|> / <|thought|>
    stripped = stripped.replace(/<\|channel>thought\b[\r\n]*([\s\S]*?)<channel\|>/gi, (_m, inner) => {
      addThink(inner);
      return '';
    });
    stripped = stripped.replace(/<\|thought\|>([\s\S]*?)(?:<\|\/thought\|>|<\|thought\|>)/gi, (_m, inner) => {
      addThink(inner);
      return '';
    });
    // 3) Mistral Magistral / 推理模型方括号令牌：[THINK]...[/THINK]
    stripped = stripped.replace(/\[THINK\]([\s\S]*?)\[\/THINK\]/gi, (_m, inner) => {
      addThink(inner);
      return '';
    });
    // 4) 容错：某些接口漏掉起始 <think>，只保留结束 </think> 或 <channel|>
    if (!extraParts.length) {
      const strayClose = /^([\s\S]+?)(?:<\/(?:think|thought|reasoning)>|<channel\|>)\s*([\s\S]*)$/i.exec(stripped);
      if (strayClose && strayClose[2].trim()) {
        addThink(strayClose[1]);
        stripped = strayClose[2];
      }
    }
    // 5) 容错：输出在思考段内被截断（有起始思考标签但缺少闭合标签），剥离未闭合标签避免原始令牌泄漏
    stripped = stripped.replace(/(?:<(?:think|thought|reasoning)>|<\|channel>thought\b[\r\n]*|<\|thought\|>|\[THINK\])([\s\S]*)$/i, (_m, inner) => {
      addThink(inner);
      return '';
    });
    stripped = stripped.trim();

    const fallbackText = extraParts.length
      ? rawText.replace(/<\/?(?:think|thought|reasoning)>|<\|channel>thought\b|<channel\|>|<\|\/?thought\|>|\[\/?THINK\]/gi, '').trim()
      : rawText;
    const text = stripped || fallbackText || rawText;
    const thinking = stripped
      ? extraParts.join('\n\n').trim()
      : extraParts.filter((x) => !text.includes(x)).join('\n\n').trim();
    return { text, thinking };
  }

  async function chatCompletionRich(messages, temperature, overrides) {
    await keyReady;
    const ov = overrides && typeof overrides === 'object' ? overrides : {};
    const base = normalizeBaseUrl(ov.baseUrl || S.baseUrl);
    const activeModel = String(ov.model || S.model || '').trim();
    const activeKey = ov.apiKey !== undefined ? String(ov.apiKey || '') : S.apiKey;
    const disableThinking = !!ov.disableThinking;
    const tempNum = Number(temperature);
    const safeTemp = Number.isFinite(tempNum) ? tempNum : 0.8;

    if (isLocalDeviceEndpoint(base)) {
      const localAI = typeof window !== 'undefined' ? window.mmtLocalAI : null;
      if (!localAI || typeof localAI.chat !== 'function') {
        throw new Error('端侧原生推理引擎尚未就绪，请在 Android/iOS 原生端侧或配置局域网/云端接口后重试。');
      }
      const res = await localAI.chat({
        modelId: activeModel,
        messages,
        temperature: safeTemp,
        maxTokens: 1024,
      });
      if (!res || res.ok === false || !res.text) {
        throw new Error((res && res.error) || '端侧模型未返回内容，请确认已在模型中心下载并加载模型');
      }
      const parsedLocal = extractThinkingAndText({
        message: { content: String(res.text), thinking: String(res.thinking || '') },
      });
      return { text: parsedLocal.text || String(res.text).trim(), thinking: parsedLocal.thinking };
    }

    const url = /\/chat\/completions$/i.test(base) ? base : (base + '/chat/completions');
    const isOllama = isOllamaEndpoint(base);
    const isDeepSeek = isDeepSeekApi(base);
    const isGoogle = isGoogleOpenAiApi(base);

    // Ollama 思考型模型（Gemma 4 / Qwen3 / DeepSeek-R1 / QwQ 等）优先走原生 /api/chat + think:true，确保完整拿到 message.thinking
    if (!disableThinking && isOllama && isThinkingCapableModel(activeModel) && !/\/chat\/completions$/i.test(String(ov.baseUrl || ''))) {
      try {
        let origin = 'http://127.0.0.1:11434';
        try { origin = new URL(base).origin; } catch {}
        const nativeRes = await window.mmtVoiceBridge.request(origin + '/api/chat', {
          method: 'POST',
          timeoutMs: 180000,
          headers: {
            'Content-Type': 'application/json',
            ...(activeKey ? { Authorization: 'Bearer ' + activeKey } : {}),
          },
          body: JSON.stringify({
            model: activeModel,
            messages,
            stream: false,
            think: true,
            options: { temperature: safeTemp, num_ctx: 8192 },
          }),
        });
        if (nativeRes && nativeRes.status === 0) {
          throw new Error(nativeRes.error || a('ollamaOffline', '无法连接本机 Ollama（127.0.0.1:11434），请先安装并启动 Ollama（详见「更多 → 教程」）'));
        }
        if (nativeRes && nativeRes.status >= 200 && nativeRes.status < 300 && nativeRes.text) {
          const nd = JSON.parse(nativeRes.text);
          const parsedNative = extractThinkingAndText(nd);
          if (parsedNative.text) return parsedNative;
        }
      } catch (nativeErr) {
        if (nativeErr && /timeout|Ollama|127\.0\.0\.1/i.test(String(nativeErr.message || nativeErr))) {
          throw nativeErr;
        }
      }
    }

    let lastErr = null;
    let localRetried = false;
    let extraThinkDisabled = disableThinking;
    let curModel = activeModel;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0 && !localRetried && !extraThinkDisabled) await new Promise((r) => setTimeout(r, 800));
        const reqPayload = {
          model: curModel,
          messages,
          temperature: safeTemp,
        };
        if (isOllama) {
          reqPayload.options = { num_ctx: 8192 };
        }
        if (!extraThinkDisabled) {
          if (isDeepSeek && /^deepseek-chat$/i.test(curModel)) {
            // DeepSeek V3.2 混合思考模式：开启后返回 reasoning_content，不支持的旧代理自动回退重试
            reqPayload.thinking = { type: 'enabled' };
          } else if (isGoogle && isThinkingCapableModel(curModel)) {
            reqPayload.reasoning_effort = 'medium';
          }
        }
        const r = await window.mmtVoiceBridge.request(url, {
          method: 'POST',
          timeoutMs: isOllama ? 180000 : 60000,
          headers: {
            'Content-Type': 'application/json',
            ...(activeKey ? { Authorization: 'Bearer ' + activeKey } : {}),
          },
          body: JSON.stringify(reqPayload),
        });
        if (isOllama && r.status === 0) {
          lastErr = new Error(a('ollamaOffline', '无法连接本机 Ollama（127.0.0.1:11434），请先安装并启动 Ollama（详见「更多 → 教程」）'));
          break;
        }
        if ((r.status === 400 || r.status === 422) && !extraThinkDisabled && (reqPayload.thinking || reqPayload.reasoning_effort)) {
          extraThinkDisabled = true;
          attempt = -1; // 端点不接受思考扩展字段，立即无扩展字段重试一次
          continue;
        }
        if (isOllama && r.status === 404 && !localRetried) {
          localRetried = true;
          try {
            const list = await listModels();
            if (!list.length) {
              lastErr = new Error(a('ollamaNoModel', '已连接本机 Ollama，但尚未下载聊天模型（请在终端运行 ollama pull qwen2.5:7b 或 qwen2.5:1.5b）'));
              break;
            }
            if (!list.includes(curModel)) {
              if (syncLocalOllamaModel(list, true)) {
                curModel = S.model;
                attempt = -1; // 切换至本机已安装模型后立即重试
                continue;
              }
              const bestLocal = pickBestLocalChatModel(list);
              if (bestLocal && bestLocal !== curModel) {
                curModel = bestLocal;
                attempt = -1;
                continue;
              }
            }
          } catch {}
        }
        if (r.status < 200 || r.status >= 300 || !r.text) {
          let detail = '';
          if (r.text) {
            try {
              const ed = JSON.parse(r.text);
              detail = String(ed?.error?.message || ed?.error || '');
            } catch {}
          }
          detail = detail || String(r.error || r.text || '').slice(0, 160);
          throw new Error('HTTP ' + r.status + (detail ? ' ' + detail : ''));
        }
        const data = JSON.parse(r.text);
        const parsed = extractThinkingAndText(data);
        if (!parsed.text) throw new Error('empty response');
        return parsed;
      } catch (e) {
        lastErr = e;
        if (/HTTP 40[0134]|HTTP 422/.test(String(lastErr))) break;
      }
    }
    throw lastErr;
  }

  async function chatCompletion(messages, temperature, overrides) {
    const res = await chatCompletionRich(messages, temperature, overrides);
    return res.text;
  }

  let listModelsInFlight = null;
  async function listModels() {
    await keyReady;
    if (listModelsInFlight) return listModelsInFlight;
    listModelsInFlight = (async () => {
    const base = normalizeBaseUrl(S.baseUrl);
    if (isLocalDeviceEndpoint(base)) {
      const localAI = typeof window !== 'undefined' ? window.mmtLocalAI : null;
      if (!localAI || typeof localAI.listInstalled !== 'function') return [];
      const installed = (await localAI.listInstalled()) || [];
      return installed.map((m) => m && (m.id || m.name)).filter(Boolean);
    }
    const url = base + '/models';
    let primaryErr = null;
    try {
      const r = await window.mmtVoiceBridge.request(url, {
        method: 'GET', timeoutMs: 10000,
        headers: S.apiKey ? { Authorization: 'Bearer ' + S.apiKey } : {},
      });
      if (r.status >= 200 && r.status < 300 && r.text) {
        const d = JSON.parse(r.text);
        const list = (d.data || d.models || []).map((m) => m.id || m.name).filter(Boolean);
        if (list.length || !isOllamaEndpoint(base)) return list;
      } else {
        primaryErr = new Error('HTTP ' + r.status);
      }
    } catch (e) {
      primaryErr = e;
    }
    if (isOllamaEndpoint(base)) {
      let origin = 'http://127.0.0.1:11434';
      try { origin = new URL(base).origin; } catch {}
      const tr = await window.mmtVoiceBridge.request(origin + '/api/tags', { method: 'GET', timeoutMs: 8000 });
      if (tr.status >= 200 && tr.status < 300 && tr.text) {
        const td = JSON.parse(tr.text);
        return (td.models || []).map((m) => m.name || m.model).filter(Boolean);
      }
      if (tr.status === 0) {
        throw new Error(a('ollamaOffline', '无法连接本机 Ollama（127.0.0.1:11434），请先安装并启动 Ollama（详见「更多 → 教程」）'));
      }
      throw new Error('HTTP ' + tr.status);
    }
    throw primaryErr || new Error('listModels failed');
    })();
    try { return await listModelsInFlight; }
    finally { listModelsInFlight = null; }
  }

  // ── 上下文与回复写入 ─────────────────────────────────────
  const PERSONA_KEY = 'mmt_ai_persona_v1';
  const PERSONA_EXTRA_KEY = 'mmt_ai_persona_extra_v1';
  const CARD_OVERRIDES_KEY = 'mmt_ai_card_overrides_v1';
  function isCustomStudent(state) {
    if (!state) return false;
    if (state.custom === true) return true;
    const sid = Number(state.studentId != null ? state.studentId : state.id);
    if (Number.isFinite(sid) && sid >= 900000) return true;
    return false;
  }
  function canEditStudentCard(state) {
    return !!S.allowCardEdit || isCustomStudent(state);
  }
  function loadPersonas() {
    return readCachedJsonMap(PERSONA_KEY);
  }
  function savePersonas(map) {
    try {
      const raw = JSON.stringify(map);
      localStorage.setItem(PERSONA_KEY, raw);
      _jsonMapCache[PERSONA_KEY] = { raw, val: { ...map } };
    } catch {}
  }
  function loadPersonaExtras() {
    return readCachedJsonMap(PERSONA_EXTRA_KEY);
  }
  function savePersonaExtras(map) {
    try {
      const raw = JSON.stringify(map);
      localStorage.setItem(PERSONA_EXTRA_KEY, raw);
      _jsonMapCache[PERSONA_EXTRA_KEY] = { raw, val: { ...map } };
    } catch {}
  }
  function loadCardOverrides() {
    return readCachedJsonMap(CARD_OVERRIDES_KEY);
  }
  function saveCardOverrides(map) {
    try {
      const raw = JSON.stringify(map);
      localStorage.setItem(CARD_OVERRIDES_KEY, raw);
      _jsonMapCache[CARD_OVERRIDES_KEY] = { raw, val: { ...map } };
    } catch {}
  }
  function resolveCardOverrides(state, opts) {
    if (!state || state.id == null) return null;
    const ignoreLock = !!(opts && opts.ignoreLock);
    if (!ignoreLock && !canEditStudentCard(state)) return null;
    const all = loadCardOverrides();
    const raw = all[String(state.id)] || (state.studentId != null ? all[String(state.studentId)] : null);
    if (!raw || typeof raw !== 'object') return null;
    const out = {
      aliasName: String(raw.aliasName || '').trim(),
      senseiTitle: String(raw.senseiTitle || '').trim(),
      school: String(raw.school || '').trim(),
      speechStyle: String(raw.speechStyle || '').trim(),
      temperature: null,
    };
    if (raw.temperature !== '' && raw.temperature != null) {
      const t = Number(raw.temperature);
      if (Number.isFinite(t) && t >= 0 && t <= 1.5) out.temperature = t;
    }
    if (!out.aliasName && !out.senseiTitle && !out.school && !out.speechStyle && out.temperature == null) {
      return null;
    }
    return out;
  }
  function resolvePersonaExtra(state, opts) {
    if (!state || state.id == null) return '';
    const ignoreLock = !!(opts && opts.ignoreLock);
    if (!ignoreLock && !canEditStudentCard(state)) return '';
    const extras = loadPersonaExtras();
    return String(extras[state.id] || '').trim();
  }

  // 视觉识别：禁止硬编码端点，自动适配 data URL 实时帧 / Ollama 原生端点 / OpenAI 兼容多模态端点
  async function describeImage(imageUrl, customPrompt) {
    await keyReady;
    let mime = 'image/jpeg';
    let b64 = '';
    const dataMatch = /^data:(image\/(?:png|jpeg|jpg|gif|webp));base64,(.+)$/i.exec(String(imageUrl || '').trim());
    if (dataMatch) {
      mime = dataMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataMatch[1].toLowerCase();
      b64 = dataMatch[2];
    } else {
      const resp = await fetch(imageUrl);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const mimeRaw = (resp.headers && resp.headers.get('content-type')) || '';
      mime = /^image\/(png|jpeg|jpg|gif|webp)/i.test(mimeRaw) ? mimeRaw.split(';')[0].trim() : '';
      if (!mime) {
        const m = /\.(png|jpe?g|gif|webp)(\?|$)/i.exec(String(imageUrl));
        mime = m ? ('image/' + (m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase())) : 'image/jpeg';
      }
      const buf = new Uint8Array(await resp.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      b64 = btoa(bin);
    }
    const visBase = (S.visBaseUrl || S.baseUrl || DEFAULTS.baseUrl).trim().replace(/\/+$/, '');
    const visPrompt = String(customPrompt || '').trim() || '请用不超过 80 字客观描述这张图片的内容（人物、场景、文字）。';
    const useOllamaNative = isOllamaEndpoint(visBase);
    const model = (S.visModel || '').trim() || (useOllamaNative ? 'qwen2.5vl:3b' : S.model);
    const targetUrl = useOllamaNative
      ? (/\/api\/chat$/i.test(visBase) ? visBase : visBase.replace(/\/v1$/i, '') + '/api/chat')
      : (/\/chat\/completions$/i.test(visBase) ? visBase : visBase + '/chat/completions');
    const payload = useOllamaNative
      ? { model, messages: [{ role: 'user', content: visPrompt, images: [b64] }], stream: false }
      : {
          model,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: visPrompt },
              { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
            ],
          }],
          stream: false,
        };
    // 安全隔离：仅当视觉端点与主聊天 API 同源时才附带主 API Key，防止将云端密钥泄露至本地或第三方视觉主机
    let attachKey = false;
    if (S.apiKey) {
      if (!S.visBaseUrl || !String(S.visBaseUrl).trim()) {
        attachKey = true;
      } else {
        try {
          attachKey = new URL(visBase).origin === new URL(normalizeBaseUrl(S.baseUrl || DEFAULTS.baseUrl)).origin;
        } catch {}
      }
    }
    const r = await window.mmtVoiceBridge.request(targetUrl, {
      method: 'POST',
      timeoutMs: useOllamaNative ? 300000 : 90000,
      headers: {
        'Content-Type': 'application/json',
        ...(attachKey ? { Authorization: 'Bearer ' + S.apiKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (r.status < 200 || r.status >= 300 || !r.text) throw new Error('HTTP ' + r.status);
    const d = JSON.parse(r.text);
    return String(d.message?.content || d.choices?.[0]?.message?.content || '').trim();
  }

  function resolvePersonaBase(state, opts) {
    const personas = loadPersonas();
    const pname = (state && (state.nameCn || state.name)) || '';
    // 先精确匹配含形态后缀名（如 小鸟游星野（泳装）），未命中再剥离括号/星号回退基础角色
    const exact = String(pname).replace(/\s+/g, '').replace(/（#\d+）|\(#\d+\)/g, '');
    const noParen = exact.replace(/（[^）]*）|\([^)]*\)/g, '');
    const baseStar = noParen.split('*')[0];
    const builtin = BUILT_IN_PERSONAS[exact] || BUILT_IN_PERSONAS[noParen] || BUILT_IN_PERSONAS[baseStar] || '';
    const rawCustom = state && state.id != null
      ? (personas[state.id] || (state.studentId != null ? personas[state.studentId] : '') || '')
      : '';
    const ignoreLock = !!(opts && opts.ignoreLock);
    const unlocked = ignoreLock || canEditStudentCard(state);
    const custom = unlocked ? rawCustom : '';
    const defaultText = builtin || S.prompt || DEFAULT_PROMPT;
    return {
      text: custom || defaultText,
      defaultText,
      builtin,
      locked: !canEditStudentCard(state),
      source: custom ? 'custom' : (builtin ? 'builtin' : 'global'),
    };
  }

  function buildMessages(state, imageList) {
    const cardOv = resolveCardOverrides(state);
    const base = resolvePersonaBase(state).text;
    const effectiveName = (cardOv && cardOv.aliasName) || (state && state.name) || '学生';
    let sys = String(base).replace(/\{name\}/g, effectiveName);
    if (cardOv) {
      const cardLines = [];
      if (cardOv.aliasName) cardLines.push(`- 角色名称/自称：${cardOv.aliasName}`);
      if (cardOv.senseiTitle) cardLines.push(`- 对老师的称呼：${cardOv.senseiTitle}`);
      if (cardOv.school) cardLines.push(`- 所属学院/社团背景：${cardOv.school}`);
      if (cardOv.speechStyle) cardLines.push(`- 说话风格/口癖：${cardOv.speechStyle}`);
      if (cardLines.length) {
        sys += '\n\n【角色卡自定义参数（已由用户开启修改并优先应用）】\n' + cardLines.join('\n');
      }
    }
    const extra = resolvePersonaExtra(state);
    if (extra) {
      sys += '\n\n【补充设定与当前情境（请严格遵守，不要出戏）】\n' + extra;
    }
    sys += '\n\n【重要】下面的对话历史是你和老师之间真实发生过的对话——其中提到的名字、喜好、约定等信息都是事实，后续回答必须与它们保持一致。';
    const mem = state.id != null ? memoryFor(state.id) : '';
    if (mem) sys += '\n\n【你们更早对话的记忆摘要】\n' + mem;
    if (imageList && imageList.length) {
      const promptImages = imageList.slice(0, 12);
      sys += '\n\n【发送图片】如果当前语境适合发一张图片（照片、表情包等），可以在回复的最后另起一行输出 [图:编号]。当前可用图片：\n'
        + promptImages.map((im, i) => `${i + 1}. ${im.name}`).join('\n')
        + '\n没有合适的图片就不要使用该标记，也绝不要编造其它图片地址或链接。';
    }
    const visDescs = loadVisDescs();
    const visFor = (rawUrl) => {
      const hit = getVisDescEntry(visDescs, rawUrl);
      return hit ? '[图片：' + String(hit.desc).slice(0, 120) + ']' : '[图片]';
    };
    const MAX_MSG_CHARS = 2000;
    const MAX_HISTORY_CHARS = 14000;
    const rawHist = [];
    for (const m of state.history) {
      if (!m.text) continue;
      let t = m.text === '[图片]' ? visFor(m.rawUrl || '') : String(m.text);
      if (t.length > MAX_MSG_CHARS) t = t.slice(0, MAX_MSG_CHARS) + '…';
      if (m.role === 'sensei') rawHist.push({ role: 'user', content: t });
      else if (m.role === 'student') rawHist.push({ role: 'assistant', content: t });
    }
    const trimmedHist = [];
    let usedChars = 0;
    for (let i = rawHist.length - 1; i >= 0; i--) {
      const len = rawHist[i].content.length;
      if (trimmedHist.length > 0 && usedChars + len > MAX_HISTORY_CHARS) break;
      trimmedHist.push(rawHist[i]);
      usedChars += len;
    }
    trimmedHist.reverse();
    const msgs = [{ role: 'system', content: sys }, ...trimmedHist];
    if (msgs.length === 1) {
      msgs.push({ role: 'user', content: '……' });
    } else if (msgs[msgs.length - 1].role === 'assistant') {
      // 点击头像续聊/重新生成时末尾为 assistant，Ollama 等 ChatML 模板会返回空串；附加瞬态 user 提示（不写入聊天记录）
      msgs.push({ role: 'user', content: '（请接着刚才的话题继续自然地补充一两句，不要重复刚才那句话。）' });
    }
    return msgs;
  }

  function getTypingDurMs() {
    try {
      const raw = localStorage.getItem('momotalk_settings_v1');
      if (raw) {
        const cfg = JSON.parse(raw);
        const t = Number(cfg && cfg.animationTime);
        if (Number.isFinite(t) && t >= 300 && t <= 5000) return t;
      }
    } catch {}
    return 1000;
  }

  function showTyping(forChatId) {
    removeTyping();
    const cur = window.__mmtChatState && window.__mmtChatState();
    const cid = forChatId != null ? String(forChatId) : (cur && cur.id != null ? String(cur.id) : '');
    if (forChatId != null && (!cur || cur.id == null || String(cur.id) !== cid)) return;
    const container = document.getElementById('chat-content');
    if (!container) return;
    const av = document.getElementById('chat-header-avatar');
    const nameEl = document.getElementById('chat-header-name');
    const stuName = (nameEl && nameEl.textContent) || (cur && cur.name) || '';
    const dur = getTypingDurMs();
    const row = document.createElement('div');
    row.className = 'msg-box student typing-box mmt-typing-row';
    if (cid) row.dataset.mmtTypingChat = cid;
    row.style.setProperty('--typing-dur', dur + 'ms');
    row.innerHTML = `
      <img class="box-avatar" src="${av && av.src ? escHtml(av.src) : ''}" alt="">
      <div class="box-body">
        ${stuName ? `<div class="box-name">${escHtml(stuName)}</div>` : ''}
        <div class="box-items"><div class="msg-item">
          <div class="msg-bubble typing-bubble mmt-typing" title="${escHtml(a('typing', '正在输入…'))}">
            <span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>
          </div>
        </div></div>
      </div>`;
    container.appendChild(row);
    container.scrollTop = container.scrollHeight;
    typingEl = row;
  }

  function removeTyping(forChatId) {
    if (!typingEl) return;
    if (forChatId != null && typingEl.dataset && typingEl.dataset.mmtTypingChat && typingEl.dataset.mmtTypingChat !== String(forChatId)) {
      return;
    }
    typingEl.remove();
    typingEl = null;
  }

  const chatEpochs = new Map();
  function getChatEpoch(cid) { return chatEpochs.get(String(cid)) || 0; }
  function bumpChatEpoch(cid) {
    const k = String(cid);
    chatEpochs.set(k, (chatEpochs.get(k) || 0) + 1);
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('mmt:chat-cleared', (e) => {
      const cid = e && e.detail && e.detail.chatId;
      if (cid != null) bumpChatEpoch(cid);
    });
  }
  function isChatStillPresent(cid) {
    try {
      if (typeof window.__mmtStudentList === 'function') {
        const list = window.__mmtStudentList();
        if (Array.isArray(list) && list.length > 0) {
          return list.some((s) => s && String(s.id) === String(cid));
        }
      }
    } catch {}
    return true;
  }

  function finishChatRequest(cid, targetChatId, reqToken) {
    const rec = activeChatReqs.get(cid);
    if (rec && rec.token === reqToken) activeChatReqs.delete(cid);
    syncActiveTypingIndicator();
    if (pendingChatReqs.has(cid)) {
      pendingChatReqs.delete(cid);
      try {
        const stNow = window.__mmtChatState && window.__mmtChatState(targetChatId);
        const lastNow = stNow && stNow.history[stNow.history.length - 1];
        if (S.enabled && localStorage.getItem('mmt_demo_mode_v1') !== '1' && stNow && stNow.id != null && lastNow && lastNow.role === 'sensei') {
          setTimeout(() => generate(targetChatId), 200);
        }
      } catch {}
    }
  }

  function syncActiveTypingIndicator(ev) {
    try {
      const hasDetail = Boolean(ev && ev.detail && Object.prototype.hasOwnProperty.call(ev.detail, 'chatId'));
      const activeId = hasDetail
        ? ev.detail.chatId
        : (window.__mmtChatState && window.__mmtChatState()?.id);
      if (activeId == null) { removeTyping(); return; }
      const cid = String(activeId);
      if (activeChatReqs.has(cid)) showTyping(cid);
      else removeTyping();
    } catch {}
  }

  function toast(msg, ok) {
    document.querySelectorAll('.mmt-ai-toast').forEach((t) => t.remove());
    const el = document.createElement('div');
    el.className = 'mmt-ai-toast';
    el.style.background = ok ? 'rgba(47,158,95,.95)' : 'rgba(217,83,79,.95)';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  let summarizing = false;
  async function maybeSummarize(id, name) {
    if (summarizing || id == null) return;
    summarizing = true;
    const cid = String(id);
    const startEpoch = getChatEpoch(cid);
    try {
      const st = window.__mmtChatState && window.__mmtChatState(id);
      if (!st || String(st.id) !== cid) return;
      const memories = loadMemories();
      const rec = memories[cid] ? { ...memories[cid] } : { summary: '', upto: 0 };
      const olderEnd = Math.max(0, st.count - 24); // 最近 24 条之外的更早部分
      if (olderEnd < rec.upto) {
        rec.upto = olderEnd;
        memories[cid] = rec;
        try { localStorage.setItem(MEM_KEY, JSON.stringify(memories)); } catch {}
        return;
      }
      if (olderEnd - rec.upto < 20) return;        // 新增不足 20 条，不总结
      const batchEnd = Math.min(olderEnd, rec.upto + 40);
      const older = st.older(rec.upto, batchEnd);
      if (!older.length) return;
      let transcript = older
        .filter((m) => m.text)
        .map((m) => (m.role === 'sensei' ? '老师：' : '学生：') + m.text)
        .join('\n');
      if (transcript.length > 6000) transcript = transcript.slice(-6000);
      if (transcript.length < 30) return;
      const prevSection = rec.summary ? `【已有长期记忆】\n${rec.summary}\n\n` : '';
      const summary = await chatCompletion([
        { role: 'user', content: `以下是学生「${name || '学生'}」与老师的较早对话记录。${prevSection ? '请将已有长期记忆与新增对话合并精简，' : ''}请用不超过 200 字总结需要长期记住的信息（彼此的称呼、身份与事实、约定过的事、重要喜好与情绪基调），直接输出摘要本身，不要评论：\n\n${prevSection}【新增较早对话】\n${transcript}` },
      ], 0.3, { disableThinking: true });
      if (getChatEpoch(cid) !== startEpoch || !isChatStillPresent(cid)) return;
      const cleanSummary = String(summary || '').trim();
      if (!cleanSummary) return;
      const memories2 = loadMemories();
      const merged = rec.summary ? cleanSummary.slice(0, MAX_MEM_CHARS) : cleanSummary.slice(0, 500);
      memories2[cid] = {
        summary: merged,
        upto: batchEnd,
      };
      try { localStorage.setItem(MEM_KEY, JSON.stringify(memories2)); } catch {}
    } catch {} // 摘要失败静默，不影响正常回信
    finally { summarizing = false; }
  }

  async function generate(explicitChatId) {
    const initState = explicitChatId != null
      ? (window.__mmtChatState && window.__mmtChatState(explicitChatId))
      : (window.__mmtChatState && window.__mmtChatState());
    if (!initState || initState.id == null) return;
    const targetChatId = initState.id;
    const cid = String(targetChatId);
    if (activeChatReqs.has(cid)) {
      pendingChatReqs.add(cid);
      return;
    }
    if (!S.baseUrl || !S.model) { toast(a('fail', 'AI 回复失败：') + 'API URL / model', false); return; }
    const reqToken = ++reqSeq;
    const startEpoch = getChatEpoch(cid);
    activeChatReqs.set(cid, { token: reqToken, chatId: targetChatId, startedAt: Date.now() });
    showTyping(cid);
    try {
      // 视觉识别：最后一条是图片消息 → 先由视觉模型“看图”，描述注入上下文后再回复
      const liveState0 = (window.__mmtChatState && window.__mmtChatState(targetChatId)) || initState;
      const last0 = liveState0.history.length ? liveState0.history[liveState0.history.length - 1] : null;
      const visDescs0 = loadVisDescs();
      if (S.visOn !== false && last0 && last0.role === 'sensei' && last0.rawUrl && !getVisDescEntry(visDescs0, last0.rawUrl)) {
        toast(a('visDoing', '正在识别图片内容…（首次需加载视觉模型，请稍候）'), true);
        try {
          const desc = await describeImage(last0.rawUrl);
          if (desc) saveVisDesc(last0.rawUrl, desc);
        } catch {
          toast(a('visFail', '图片识别超时或失败，本次回复未参考图片内容'), false);
        }
      }
      let imageList = [];
      try { imageList = (await window.mmtImages.list()) || []; } catch {}
      const latestBeforeCall = (window.__mmtChatState && window.__mmtChatState(targetChatId)) || liveState0;

      // Agent 自然语言工具协同：仅当最后一条是老师的非图片文本且命中明确工具意图时拦截，不影响日常角色扮演
      if (last0 && last0.role === 'sensei' && !last0.rawUrl && window.mmtAgentUI && typeof window.mmtAgentUI.maybeHandleInChatTool === 'function') {
        try {
          const card = await window.mmtAgentUI.maybeHandleInChatTool(latestBeforeCall, last0.text);
          if (card && card.summary) {
            if (getChatEpoch(cid) !== startEpoch || !isChatStillPresent(cid)) return;
            const curOpenA = window.__mmtChatState && window.__mmtChatState();
            const isStillOpenA = Boolean(curOpenA && curOpenA.id != null && String(curOpenA.id) === cid);
            if (isStillOpenA) removeTyping(cid);
            const targetStateA = window.__mmtChatState && window.__mmtChatState(targetChatId);
            if (targetStateA && targetStateA.id != null) {
              targetStateA.pushStudent(card.summary, targetChatId);
              if (typeof window.flushSaveChats === 'function') {
                try { window.flushSaveChats(true); } catch {}
              }
              if (typeof window.mmtAgentUI.decorateRenderedChatCards === 'function') {
                setTimeout(() => { try { window.mmtAgentUI.decorateRenderedChatCards(); } catch {} }, 40);
              }
            }
            maybeSummarize(targetChatId, (targetStateA && targetStateA.name) || initState.name);
            return;
          }
        } catch {}
      }

      const msgs = buildMessages(latestBeforeCall, imageList);
      const cardOvGen = resolveCardOverrides(latestBeforeCall);
      const effectiveTemp = (cardOvGen && cardOvGen.temperature != null) ? cardOvGen.temperature : S.temperature;
      const reply = await chatCompletionRich(msgs, effectiveTemp);

      if (getChatEpoch(cid) !== startEpoch || !isChatStillPresent(cid)) return;

      const curOpen = window.__mmtChatState && window.__mmtChatState();
      const isStillOpen = Boolean(curOpen && curOpen.id != null && String(curOpen.id) === cid);
      if (isStillOpen) removeTyping(cid);

      // 解析图片引用：只用图源里真实存在的图片，编造的地址整段干净移除
      const imgUrls = [];
      let clean = String(reply.text || '');
      const thinkingText = String(reply.thinking || '').trim();
      // 1) markdown 图片 ![alt](url)：url 在图源里 → 转成 [图:N]；编造 → 整段删除
      clean = clean.replace(/!\[[^\]]*\]\(([^)\s]+)\)/gi, (m, url) => {
        const hit = imageList.find((im) => im.url === url);
        if (hit) { imgUrls.push(hit.url); return '\n'; }
        return '';
      });
      // 2) [图:N] 标记 → 图源第 N 张
      clean = clean.replace(/\[图\s*[:：]\s*(\d+)\]/g, (m, n) => {
        const im = imageList[Number(n) - 1];
        if (im) { imgUrls.push(im.url); return ''; }
        return '';
      });
      // 3) 裸图片 URL：在图源里 → 采用；编造 → 删除
      clean = clean.replace(/https?:\/\/\S+\.(?:png|jpe?g|gif|webp)(?:\?\S*)?/gi, (u) => {
        const hit = imageList.find((im) => im.url === u);
        if (hit) { imgUrls.push(hit.url); return ''; }
        return '';
      });
      // 4) 清理残留的孤儿括号/空白
      clean = clean.replace(/\n{3,}/g, '\n\n').replace(/[\[(]{1,2}\s*$/, '').trim();

      const targetState = window.__mmtChatState && window.__mmtChatState(targetChatId);
      if (targetState && targetState.id != null) {
        const batch = [];
        let thoughtAttached = false;
        if (clean) {
          batch.push({ text: clean, meta: thinkingText ? { thinking: thinkingText } : undefined });
          thoughtAttached = true;
        }
        for (const u of imgUrls.slice(0, 3)) {
          batch.push({ text: u, meta: (!thoughtAttached && thinkingText) ? { thinking: thinkingText } : undefined });
          thoughtAttached = true;
        }
        if (typeof targetState.pushStudentItems === 'function') {
          targetState.pushStudentItems(batch, targetChatId);
        } else {
          for (const it of batch) targetState.pushStudent(it.text, targetChatId, it.meta);
        }
        if (typeof window.flushSaveChats === 'function') {
          try { window.flushSaveChats(true); } catch {}
        }
        if (!isStillOpen && clean) {
          const preview = clean.length > 26 ? (clean.slice(0, 26) + '…') : clean;
          const note = a('randomIncoming', '💬 {name}：{text}')
            .replace('{name}', targetState.name || targetState.nameCn || '')
            .replace('{text}', preview);
          toast(note, true);
        }
      }
      // 视觉识别：仅当最新图片尚未缓存时后台“看图”
      if (S.visOn !== false && imgUrls.length && !getVisDescEntry(loadVisDescs(), imgUrls[0])) {
        (async () => {
          try {
            const desc = await describeImage(imgUrls[0]);
            if (desc) saveVisDesc(imgUrls[0], desc);
          } catch {}
        })();
      }
      maybeSummarize(targetChatId, (targetState && targetState.name) || initState.name); // 后台长期记忆摘要，不阻塞
    } catch (e) {
      const curOpen = window.__mmtChatState && window.__mmtChatState();
      if (curOpen && curOpen.id != null && String(curOpen.id) === cid) removeTyping(cid);
      if (getChatEpoch(cid) === startEpoch && isChatStillPresent(cid)) {
        toast(a('fail', 'AI 回复失败：') + (e.message || e), false);
      }
    } finally {
      finishChatRequest(cid, targetChatId, reqToken);
    }
  }

  // ── 老师发信后自动回复（空发不触发、Demo 模式不触发、连发合并追问、按会话隔离不锁死）──────────
  let lastUserTypingAt = 0;
  let lastUserSendAt = 0;
  const unansweredProactiveByChat = new Map();

  function getAddedStudentsForProactive() {
    try {
      if (typeof window.__mmtStudentList === 'function') {
        const list = window.__mmtStudentList() || [];
        return list.filter((s) => s && s.id != null && Number(s.studentId) !== 99);
      }
      const raw = JSON.parse(localStorage.getItem('momotalk_my_students_v7') || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter((s) => s && s.id != null && Number(s.studentId ?? s.id) !== 99);
    } catch {
      return [];
    }
  }

  function hasAiOrLocalModelReady() {
    const base = String(S.baseUrl || '').trim();
    const mdl = String(S.model || '').trim();
    if (!base || !mdl) return false;
    if (isLocalDeviceEndpoint(base)) {
      return Boolean(localConnectionVerified || (window.mmtLocalAI && mdl));
    }
    const hasKey = Boolean((S.apiKey && String(S.apiKey).trim()) || keyEnc);
    if (hasKey) return true;
    if (isOllamaEndpoint(base)) {
      return Boolean(localConnectionVerified || detectedLocalModels.some((m) => m && !isEmbeddingModel(m)));
    }
    // 用户显式填写了非默认本地端点的自定义接口（如局域网 LM Studio / vLLM 免密端点）
    return normalizeBaseUrl(base) !== normalizeBaseUrl(DEFAULTS.baseUrl);
  }

  function isRandomMsgEligible() {
    return getAddedStudentsForProactive().length > 0 && hasAiOrLocalModelReady();
  }

  function currentDayPeriodLabel() {
    const h = new Date().getHours();
    if (h >= 5 && h < 9) return '清晨/早上';
    if (h >= 9 && h < 12) return '上午';
    if (h >= 12 && h < 14) return '中午';
    if (h >= 14 && h < 18) return '下午';
    if (h >= 18 && h < 20) return '傍晚';
    if (h >= 20 && h < 23) return '晚上';
    return '深夜';
  }

  function buildProactiveMessages(state, imageList) {
    const msgs = buildMessages(state, imageList).slice();
    const period = currentDayPeriodLabel();
    const stuName = state.name || state.nameCn || '学生';
    const hasRealHistory = Array.isArray(state.history) && state.history.some((m) => m && m.text);
    // 移除 buildMessages 末尾填充的占位/续写 user 提示，替换为贴合人设与上下文的主动发信情境指令
    if (msgs.length >= 2 && msgs[msgs.length - 1].role === 'user') {
      const lastC = String(msgs[msgs.length - 1].content || '');
      if (lastC === '……' || lastC.indexOf('请接着刚才的话题继续自然地补充') !== -1) {
        msgs.pop();
      }
    }
    const directive = hasRealHistory
      ? `（主动发信情境：现在是${period}，距离你们上一段聊天已经过去了一小会儿，老师此刻还没发来新消息。请你始终以「${stuName}」的身份，严格贴合你的人设性格、口癖、语气以及上面与老师的真实聊天上下文/记忆摘要，像真人平时在桃信上随手发消息一样，主动给老师发 1～2 句自然简短的话——可以自然延续刚才聊过的话题或约定，也可以结合你的身份分享此刻正在做的日常小事或关心老师在忙什么。注意：绝不要逐字重复上一条消息，不要带任何括号动作旁白或“系统提示”字样，直接输出发给老师的消息正文。）`
      : `（主动发信情境：现在是${period}，请你以「${stuName}」的身份，严格贴合你的人设性格、口癖与对老师的称呼，像真人发桃信一样主动给老师发第一条自然简短的日常消息或问候（1～2 句话），不要带任何括号说明，直接输出消息正文。）`;
    msgs.push({ role: 'user', content: directive });
    return msgs;
  }

  function pickRandomProactiveStudent() {
    const added = getAddedStudentsForProactive();
    if (!added.length) return null;
    const candidates = [];
    for (const s of added) {
      const cid = String(s.id);
      let st = null;
      try { st = window.__mmtChatState && window.__mmtChatState(s.id); } catch {}
      if (st && Array.isArray(st.history) && st.history.length > 0 && st.history[st.history.length - 1].role === 'sensei') {
        unansweredProactiveByChat.set(cid, 0);
      }
      const unanswered = unansweredProactiveByChat.get(cid) || 0;
      if (unanswered >= 2) continue;
      const hasHistory = !!(st && Array.isArray(st.history) && st.history.length > 0);
      // 优先让近期聊过天的学生顺着上下文主动接话，同时保留其他已添加学生随机冒泡的真实感
      const weight = hasHistory ? 2.4 : 1.0;
      candidates.push({ entry: s, state: st, weight });
    }
    if (!candidates.length) return null;
    const totalW = candidates.reduce((acc, c) => acc + c.weight, 0);
    let r = Math.random() * totalW;
    for (const c of candidates) {
      r -= c.weight;
      if (r <= 0) return c;
    }
    return candidates[candidates.length - 1];
  }

  async function triggerRandomMessage(explicitChatId) {
    if (isAnyGenerating()) return false;
    if (!isRandomMsgEligible()) return false;
    try { if (localStorage.getItem('mmt_demo_mode_v1') === '1') return false; } catch {}

    let targetChatId = explicitChatId;
    let targetState = null;
    if (targetChatId != null) {
      targetState = window.__mmtChatState && window.__mmtChatState(targetChatId);
    } else {
      const picked = pickRandomProactiveStudent();
      if (!picked) return false;
      targetChatId = picked.entry.id;
      targetState = picked.state || (window.__mmtChatState && window.__mmtChatState(targetChatId));
    }
    if (!targetState || targetState.id == null) return false;

    const cidKey = String(targetChatId);
    if (activeChatReqs.has(cidKey)) return false;
    const reqToken = ++reqSeq;
    const startEpoch = getChatEpoch(cidKey);
    activeChatReqs.set(cidKey, { token: reqToken, chatId: targetChatId, startedAt: Date.now() });

    const activeState0 = window.__mmtChatState && window.__mmtChatState();
    const isCurrentOpen0 = Boolean(activeState0 && String(activeState0.id) === cidKey);
    if (isCurrentOpen0) showTyping(cidKey);
    try {
      let imageList = [];
      try { imageList = (await window.mmtImages.list()) || []; } catch {}
      const msgs = buildProactiveMessages(targetState, imageList);
      const cardOvRand = resolveCardOverrides(targetState);
      const baseRandTemp = (cardOvRand && cardOvRand.temperature != null) ? cardOvRand.temperature : (Number(S.temperature) || 0.85);
      const reply = await chatCompletionRich(msgs, Math.min(1.1, Math.max(0.65, baseRandTemp)));
      if (getChatEpoch(cidKey) !== startEpoch || !isChatStillPresent(cidKey)) return false;
      const activeState1 = window.__mmtChatState && window.__mmtChatState();
      const isCurrentOpen = Boolean(activeState1 && String(activeState1.id) === cidKey);
      if (isCurrentOpen) removeTyping(cidKey);

      const imgUrls = [];
      let clean = String((reply && reply.text) || '');
      const thinkingText = String((reply && reply.thinking) || '').trim();
      clean = clean.replace(/!\[[^\]]*\]\(([^)\s]+)\)/gi, (_m, u) => {
        const hit = imageList.find((im) => im.url === u);
        if (hit) { imgUrls.push(hit.url); return '\n'; }
        return '';
      });
      clean = clean.replace(/\[图\s*[:：]\s*(\d+)\]/g, (_m, n) => {
        const im = imageList[Number(n) - 1];
        if (im) { imgUrls.push(im.url); return ''; }
        return '';
      });
      clean = clean.replace(/https?:\/\/\S+\.(?:png|jpe?g|gif|webp)(?:\?\S*)?/gi, (u) => {
        const hit = imageList.find((im) => im.url === u);
        if (hit) { imgUrls.push(hit.url); return ''; }
        return '';
      });
      clean = clean.replace(/\n{3,}/g, '\n\n').replace(/[\[(]{1,2}\s*$/, '').trim();
      if (!clean && !imgUrls.length) return false;

      const rawLines = clean
        ? clean.split(/\n+/).map((l) => l.trim()).filter(Boolean)
        : [];
      const lines = rawLines.length > 3
        ? [rawLines[0], rawLines[1], rawLines.slice(2).join('\n')]
        : rawLines;
      const latestState = (window.__mmtChatState && window.__mmtChatState(targetChatId)) || targetState;
      const batch = [];
      for (let idx = 0; idx < lines.length; idx++) {
        batch.push({ text: lines[idx], meta: (idx === 0 && thinkingText) ? { thinking: thinkingText } : undefined });
      }
      for (let idx = 0; idx < imgUrls.slice(0, 2).length; idx++) {
        batch.push({ text: imgUrls[idx], meta: (!lines.length && idx === 0 && thinkingText) ? { thinking: thinkingText } : undefined });
      }
      if (typeof latestState.pushStudentItems === 'function') {
        latestState.pushStudentItems(batch, targetChatId);
      } else {
        for (const it of batch) latestState.pushStudent(it.text, targetChatId, it.meta);
      }
      if (typeof window.flushSaveChats === 'function') {
        try { window.flushSaveChats(true); } catch {}
      }

      unansweredProactiveByChat.set(cidKey, (unansweredProactiveByChat.get(cidKey) || 0) + 1);

      if (!isCurrentOpen && lines.length) {
        const preview = lines[0].length > 26 ? (lines[0].slice(0, 26) + '…') : lines[0];
        const msg = a('randomIncoming', '💬 {name}：{text}')
          .replace('{name}', latestState.name || latestState.nameCn || '')
          .replace('{text}', preview);
        toast(msg, true);
      }
      maybeSummarize(targetChatId, latestState.name);
      return true;
    } catch {
      const curNow = window.__mmtChatState && window.__mmtChatState();
      if (curNow && String(curNow.id) === cidKey) removeTyping(cidKey);
      return false;
    } finally {
      finishChatRequest(cidKey, targetChatId, reqToken);
    }
  }

  let randomMsgTimer = null;
  function getRandomDelayRangeMs() {
    const pace = S.randomMsgPace || 'normal';
    if (pace === 'lively') return [35000, 75000];
    if (pace === 'calm') return [180000, 360000];
    return [60000, 180000];
  }

  function stopRandomScheduler() {
    if (randomMsgTimer) {
      clearTimeout(randomMsgTimer);
      randomMsgTimer = null;
    }
  }

  function scheduleNextRandomMsg(customDelayMs) {
    stopRandomScheduler();
    if (!S.randomMsgEnabled || !isRandomMsgEligible()) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const [minMs, maxMs] = getRandomDelayRangeMs();
    const waitMs = typeof customDelayMs === 'number'
      ? Math.max(50, customDelayMs)
      : Math.round(minMs + Math.random() * (maxMs - minMs));
    randomMsgTimer = setTimeout(async () => {
      randomMsgTimer = null;
      if (!S.randomMsgEnabled || !isRandomMsgEligible()) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const nowTs = Date.now();
      // 若老师正在打字或刚发完消息，顺延一小会儿再发，避免抢话
      if (isAnyGenerating() || (nowTs - lastUserTypingAt < 15000) || (nowTs - lastUserSendAt < 18000)) {
        scheduleNextRandomMsg(22000 + Math.round(Math.random() * 15000));
        return;
      }
      await triggerRandomMessage();
      if (S.randomMsgEnabled && isRandomMsgEligible()) {
        scheduleNextRandomMsg();
      }
    }, waitMs);
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopRandomScheduler();
      else if (S.randomMsgEnabled && isRandomMsgEligible() && !randomMsgTimer) scheduleNextRandomMsg();
    });
    document.addEventListener('input', (e) => {
      if (e && e.target && e.target.id === 'chat-input') lastUserTypingAt = Date.now();
    });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('mmt:contacts-updated', () => syncRandomMsgUI());
  }

  function openRandomMsgConfirmModal(onConfirm, onCancel) {
    document.getElementById('mmt-random-confirm-overlay')?.remove();
    const ov = document.createElement('div');
    ov.id = 'mmt-random-confirm-overlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(43,34,48,.55);z-index:9600;display:flex;align-items:center;justify-content:center;padding:18px;';
    ov.innerHTML = `
      <div class="mmt-rcwin" style="background:#fff;border-radius:16px;width:100%;max-width:380px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 18px 50px rgba(40,20,30,.3);">
        <div style="padding:12px 16px;background:#e56d84;color:#fff;font-weight:600;font-size:14.5px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span>${escHtml(a('randomWarnTitle', '开启「像真人一样随机发消息」'))}</span>
          <button type="button" id="mmt-random-close" style="border:none;background:rgba(255,255,255,.25);color:#fff;width:26px;height:26px;border-radius:8px;cursor:pointer;font-size:13px;">✕</button>
        </div>
        <div style="padding:16px;font-size:13px;line-height:1.7;color:#2b2230;" id="mmt-random-warn-body">
          ${escHtml(a('randomWarnBody', '开启后，已添加的学生会在空闲时结合人设与聊天上下文随机主动发来消息。请注意：该功能会在后台自动调用模型，可能会造成额外的token消耗。确定要开启吗？'))}
        </div>
        <div class="mmt-rcfoot" style="display:flex;gap:10px;padding:10px 16px 14px;border-top:1px solid #f0e3e8;background:#fdf8fa;">
          <button type="button" id="mmt-random-cancel" style="flex:1;padding:9px 12px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid #eadbe0;background:#fff;color:#5a5060;">${escHtml(a('randomWarnCancel', '取消'))}</button>
          <button type="button" id="mmt-random-confirm" style="flex:1;padding:9px 12px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid #e56d84;background:#e56d84;color:#fff;">${escHtml(a('randomWarnConfirm', '确定开启'))}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const cancel = () => {
      ov.remove();
      if (typeof onCancel === 'function') onCancel();
    };
    const confirm = () => {
      ov.remove();
      if (typeof onConfirm === 'function') onConfirm();
    };
    ov.querySelector('#mmt-random-close').onclick = cancel;
    ov.querySelector('#mmt-random-cancel').onclick = cancel;
    ov.querySelector('#mmt-random-confirm').onclick = confirm;
    ov.addEventListener('click', (e) => { if (e.target === ov) cancel(); });
    return ov;
  }

  function hookSend() {
    if (typeof window.sendMessage === 'function' && !window.sendMessage.__mmtAiHooked) {
      const orig = window.sendMessage;
      const triggerForChat = (sentCid) => {
        autoTimerByChat.delete(sentCid);
        if (!S.enabled) return;
        try { if (localStorage.getItem('mmt_demo_mode_v1') === '1') return; } catch {}
        if (activeChatReqs.has(sentCid)) { pendingChatReqs.add(sentCid); return; }
        generate(sentCid);
      };
      window.sendMessage = function () {
        let prevCount = -1;
        let preChatId = null;
        try {
          const st0 = window.__mmtChatState && window.__mmtChatState();
          if (st0) { prevCount = st0.count; preChatId = st0.id; }
        } catch {}
        const r = orig.apply(this, arguments);
        try {
          const targetLookup = preChatId != null ? preChatId : undefined;
          const st = window.__mmtChatState && window.__mmtChatState(targetLookup);
          const last = st && st.history[st.history.length - 1];
          const appended = prevCount < 0 ? true : (st && st.count > prevCount);
          if (st && st.id != null && appended && last && last.role === 'sensei') {
            const sentCid = String(st.id);
            if (!last.rawUrl && window.mmtWeixinUI && typeof window.mmtWeixinUI.tryHandleChatSlashCommand === 'function') {
              if (window.mmtWeixinUI.tryHandleChatSlashCommand(st, last.text)) {
                const prevTimer = autoTimerByChat.get(sentCid);
                if (prevTimer) { clearTimeout(prevTimer); autoTimerByChat.delete(sentCid); }
                return r;
              }
            }
            if (localStorage.getItem('mmt_demo_mode_v1') === '1') return r;
            lastUserSendAt = Date.now();
            unansweredProactiveByChat.set(sentCid, 0);
            if (S.enabled) {
              const prevTimer = autoTimerByChat.get(sentCid);
              if (prevTimer) clearTimeout(prevTimer);
              autoTimerByChat.set(sentCid, setTimeout(() => triggerForChat(sentCid), 600));
            }
          }
        } catch {}
        return r;
      };
      const f = window.sendMessage;
      f.__mmtAiHooked = true;
      if (orig.__mmtGuard) f.__mmtGuard = true; // 透传防连点标志，避免被二次包装
    }
    if (typeof window.openChat === 'function' && !window.openChat.__mmtAiOpenHooked) {
      const origOpen = window.openChat;
      window.openChat = function () {
        const r = origOpen.apply(this, arguments);
        try { syncActiveTypingIndicator(); } catch {}
        return r;
      };
      window.openChat.__mmtAiOpenHooked = true;
    }
    if (typeof window.closeChat === 'function' && !window.closeChat.__mmtAiCloseHooked) {
      const origClose = window.closeChat;
      window.closeChat = function () {
        const r = origClose.apply(this, arguments);
        try { removeTyping(); } catch {}
        return r;
      };
      window.closeChat.__mmtAiCloseHooked = true;
    }
  }
  if (typeof window.addEventListener === 'function' && !window.__mmtAiRenderTypingBound) {
    window.__mmtAiRenderTypingBound = true;
    window.addEventListener('mmt:chat-rendered', (ev) => {
      try { syncActiveTypingIndicator(ev); } catch {}
    });
  }
  let hookTries = 0;
  const hookTimer = setInterval(() => {
    hookSend();
    const sendReady = !!(window.sendMessage && window.sendMessage.__mmtAiHooked);
    const navReady = typeof window.openChat !== 'function' || !!window.openChat.__mmtAiOpenHooked;
    if (sendReady && navReady) clearInterval(hookTimer);
    else if (++hookTries > 20) clearInterval(hookTimer);
  }, 300);

  function openPersonaModal() {
    const st = window.__mmtChatState && window.__mmtChatState();
    if (!st || st.id == null) {
      toast(a('personaNeedChat', '请先打开一个学生对话'), false);
      return null;
    }
    document.getElementById('mmt-persona-overlay')?.remove();

    const srcLabels = {
      custom: a('srcCustom', '自定义'),
      builtin: a('srcBuiltin', '内置原作'),
      global: a('srcGlobal', '全局默认'),
    };

    const ov = document.createElement('div');
    ov.id = 'mmt-persona-overlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(43,34,48,.55);z-index:9003;display:flex;align-items:center;justify-content:center;padding:14px;';
    ov.innerHTML = `
      <div class="mmt-pwin">
        <div class="mmt-phead">
          <div class="mmt-phead-title">
            <span>${escHtml(a('personaTitle', '当前学生人设'))}</span>
            <b id="mmta-pname"></b>
            <span id="mmta-psrc" class="mmta-src-tag mmt-hide"></span>
            <span id="mmta-pextra-tag" class="mmta-src-tag mmt-hide">${escHtml(a('personaExtraTag', '已补充设定'))}</span>
          </div>
          <button type="button" class="mmt-pclose" aria-label="${escHtml(a('personaClose', '关闭'))}">✕</button>
        </div>
        <div class="mmt-pbody">
          <label class="mmt-card-edit-toggle" id="mmta-modal-allow-row">
            <input type="checkbox" id="mmta-modal-allow-card-edit">
            <span>${escHtml(a('allowCardEditLabel', '允许修改默认角色卡（人设与参数）'))}</span>
          </label>
          <div class="mmt-card-lock-banner mmt-hide" id="mmta-card-lock-hint">${escHtml(a('cardLockedHint', '当前已锁定默认角色卡以维持学生原设。开启上方「允许修改默认角色卡」开关即可修改任何参数与人设。'))}</div>
          <div class="mmt-card-grid">
            <div>
              <div class="arow" style="margin-top:4px;">${escHtml(a('cardAliasLabel', '角色称谓 / 覆写名称'))}</div>
              <input type="text" id="mmta-card-alias" placeholder="${escHtml(a('cardAliasPh', '留空使用默认名称'))}">
            </div>
            <div>
              <div class="arow" style="margin-top:4px;">${escHtml(a('cardSenseiLabel', '对老师称呼'))}</div>
              <input type="text" id="mmta-card-sensei" placeholder="${escHtml(a('cardSenseiPh', '例如：老师 / Sensei'))}">
            </div>
            <div>
              <div class="arow" style="margin-top:4px;">${escHtml(a('cardSchoolLabel', '所属学院 / 社团背景'))}</div>
              <input type="text" id="mmta-card-school" placeholder="${escHtml(a('cardSchoolPh', '例如：阿拜多斯对策委员会'))}">
            </div>
            <div>
              <div class="arow" style="margin-top:4px;">${escHtml(a('cardTempLabel', '独立温度覆盖（0.0–1.5，留空跟随全局）'))}</div>
              <input type="number" id="mmta-card-temp" min="0" max="1.5" step="0.1" placeholder="${escHtml(a('cardTempPh', '留空跟随全局温度'))}">
            </div>
          </div>
          <div class="arow">${escHtml(a('cardStyleLabel', '说话风格 / 口癖设定'))}</div>
          <input type="text" id="mmta-card-style" placeholder="${escHtml(a('cardStylePh', '例如：慵懒、简短、句尾常带“～呐”'))}">
          <div class="arow">${escHtml(a('personaBaseLabel', '角色人设'))}</div>
          <textarea id="mmta-persona" rows="5" placeholder="${escHtml(a('personaHint', '可为此学生单独编辑基础人设'))}"></textarea>
          <div class="arow">${escHtml(a('personaExtraLabel', '补充设定 / 当前情境（注入对话上下文）'))}</div>
          <textarea id="mmta-persona-extra" rows="3" placeholder="${escHtml(a('personaExtraPlaceholder', '例如：当前所在场景、关系进展、口癖要求、禁止出戏事项…保存后立即注入后续对话上下文'))}"></textarea>
          <div class="hint" style="margin-top:6px;">${escHtml(a('personaSaveHint', '保存后将作为系统提示词立即注入后续对话上下文，点击上方头像即可按新设定重新生成回复。'))}</div>
          <div class="row2 mmt-pmem-row" style="margin-top:10px;">
            <span class="status" id="mmta-mem" style="flex:1;margin:0;"></span>
            <button type="button" class="mini" id="mmta-memclear">${escHtml(a('memClear', '清除长期记忆'))}</button>
          </div>
        </div>
        <div class="mmt-pfoot">
          <button type="button" class="mini" id="mmta-pclear" style="flex:1;">${escHtml(a('personaClear', '恢复默认'))}</button>
          <button type="button" class="mini mmt-psave-primary" id="mmta-psave" style="flex:1;">${escHtml(a('personaSave', '保存'))}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);

    const q = (id) => ov.querySelector('#' + id);
    const personaTa = q('mmta-persona');
    const extraTa = q('mmta-persona-extra');
    const aliasInput = q('mmta-card-alias');
    const senseiInput = q('mmta-card-sensei');
    const schoolInput = q('mmta-card-school');
    const styleInput = q('mmta-card-style');
    const tempInput = q('mmta-card-temp');
    const allowChk = q('mmta-modal-allow-card-edit');
    const allowRow = q('mmta-modal-allow-row');
    const lockHint = q('mmta-card-lock-hint');
    const saveBtn = q('mmta-psave');
    const pname = q('mmta-pname');
    const psrc = q('mmta-psrc');
    const pextraTag = q('mmta-pextra-tag');
    const memStatus = q('mmta-mem');
    const editableControls = [personaTa, extraTa, aliasInput, senseiInput, schoolInput, styleInput, tempInput];

    const refreshMem = () => {
      const cur = window.__mmtChatState && window.__mmtChatState();
      const rec = cur && cur.id != null ? (loadMemories()[String(cur.id)] || null) : null;
      if (rec && rec.upto > 0) {
        const fn = a('memInfo', null);
        memStatus.textContent = typeof fn === 'function' ? fn(rec.upto) : `长期记忆：已记住更早的 ${rec.upto} 条对话`;
      } else {
        memStatus.textContent = '';
      }
    };

    const fillModal = () => {
      const cur = window.__mmtChatState && window.__mmtChatState();
      if (!cur || cur.id == null) return;
      const customStu = isCustomStudent(cur);
      const unlocked = canEditStudentCard(cur);
      if (allowRow) allowRow.classList.toggle('mmt-hide', customStu);
      if (allowChk) allowChk.checked = !!S.allowCardEdit;
      if (lockHint) lockHint.classList.toggle('mmt-hide', unlocked);

      const resolved = resolvePersonaBase(cur);
      const extra = resolvePersonaExtra(cur);
      const cardOv = resolveCardOverrides(cur);

      personaTa.value = resolved.text;
      extraTa.value = extra;
      if (aliasInput) aliasInput.value = (cardOv && cardOv.aliasName) || '';
      if (senseiInput) senseiInput.value = (cardOv && cardOv.senseiTitle) || '';
      if (schoolInput) schoolInput.value = (cardOv && cardOv.school) || '';
      if (styleInput) styleInput.value = (cardOv && cardOv.speechStyle) || '';
      if (tempInput) tempInput.value = (cardOv && cardOv.temperature != null) ? String(cardOv.temperature) : '';

      for (const ctrl of editableControls) {
        if (ctrl) ctrl.disabled = !unlocked;
      }
      if (saveBtn) saveBtn.disabled = !unlocked;

      pname.textContent = cur.name || '';
      if (psrc) {
        psrc.textContent = srcLabels[resolved.source] || '';
        psrc.classList.remove('mmt-hide');
      }
      if (pextraTag) {
        pextraTag.classList.toggle('mmt-hide', !(extra || cardOv));
      }
      refreshMem();
    };
    fillModal();

    if (allowChk) {
      allowChk.onchange = () => {
        S.allowCardEdit = !!allowChk.checked;
        save();
        const genChk = document.getElementById('mmta-allow-card-edit');
        if (genChk) genChk.checked = !!S.allowCardEdit;
        fillModal();
      };
    }

    const closeModal = () => ov.remove();
    ov.querySelector('.mmt-pclose').onclick = closeModal;
    ov.addEventListener('click', (e) => { if (e.target === ov) closeModal(); });

    q('mmta-memclear').onclick = () => {
      const cur = window.__mmtChatState && window.__mmtChatState();
      if (cur && cur.id != null) {
        const m = loadMemories();
        delete m[String(cur.id)];
        try { localStorage.setItem(MEM_KEY, JSON.stringify(m)); } catch {}
      }
      refreshMem();
      toast(a('memClearedToast', '已清除该学生的长期记忆'), true);
    };

    q('mmta-psave').onclick = () => {
      const cur = window.__mmtChatState && window.__mmtChatState();
      if (!cur || cur.id == null) return;
      if (!canEditStudentCard(cur)) {
        toast(a('cardLockedHint', '当前已锁定默认角色卡，请先开启上方「允许修改默认角色卡」开关'), false);
        return;
      }
      const personas = loadPersonas();
      const v = personaTa.value.trim();
      const resolved = resolvePersonaBase(cur, { ignoreLock: true });
      if (v && v !== resolved.defaultText) personas[cur.id] = v;
      else {
        delete personas[cur.id];
        if (cur.studentId != null) delete personas[cur.studentId];
      }
      savePersonas(personas);

      const extras = loadPersonaExtras();
      const ev = extraTa.value.trim();
      if (ev) extras[cur.id] = ev;
      else delete extras[cur.id];
      savePersonaExtras(extras);

      const overrides = loadCardOverrides();
      const rawTemp = tempInput ? tempInput.value.trim() : '';
      let parsedTemp = null;
      if (rawTemp !== '') {
        const numT = Number(rawTemp);
        if (Number.isFinite(numT)) parsedTemp = Math.max(0, Math.min(1.5, Math.round(numT * 10) / 10));
      }
      const nextOv = {
        aliasName: aliasInput ? aliasInput.value.trim() : '',
        senseiTitle: senseiInput ? senseiInput.value.trim() : '',
        school: schoolInput ? schoolInput.value.trim() : '',
        speechStyle: styleInput ? styleInput.value.trim() : '',
        temperature: parsedTemp,
      };
      if (nextOv.aliasName || nextOv.senseiTitle || nextOv.school || nextOv.speechStyle || nextOv.temperature != null) {
        overrides[String(cur.id)] = nextOv;
      } else {
        delete overrides[String(cur.id)];
        if (cur.studentId != null) delete overrides[String(cur.studentId)];
      }
      saveCardOverrides(overrides);

      closeModal();
      toast(a('personaSaved', '已保存人设与补充设定，后续对话立即生效'), true);
    };

    q('mmta-pclear').onclick = () => {
      const cur = window.__mmtChatState && window.__mmtChatState();
      if (cur && cur.id != null) {
        const personas = loadPersonas();
        delete personas[cur.id];
        if (cur.studentId != null) delete personas[cur.studentId];
        savePersonas(personas);

        const extras = loadPersonaExtras();
        delete extras[cur.id];
        savePersonaExtras(extras);

        const overrides = loadCardOverrides();
        delete overrides[String(cur.id)];
        if (cur.studentId != null) delete overrides[String(cur.studentId)];
        saveCardOverrides(overrides);
      }
      fillModal();
      toast(a('personaResetToast', '已恢复默认人设'), true);
    };

    return ov;
  }

  function buildChatPersonaEntry() {
    // 聊天页顶栏精简为仅保留播放与截图两个按钮，学生人设入口统一收口于输入框下方展开栏(#mmt-tile-persona)
    document.getElementById('mmt-persona-btn')?.remove();
    return true;
  }

  // ── Ollama 本地模型检测、中国镜像加速、存在性校验与一键拉取配置弹窗 ──────────────────
  const OLLAMA_CN_BASE = 'https://gh-proxy.org/https://github.com/ollama/ollama/releases/latest/download';
  const OLLAMA_CN_SH = 'https://gh-proxy.org/https://raw.githubusercontent.com/ollama/ollama/main/scripts/install.sh';
  const OLLAMA_CMD_MAC_OFFICIAL = 'curl -fsSL https://ollama.com/install.sh | sh';
  const OLLAMA_CMD_WIN_OFFICIAL = 'irm https://ollama.com/install.ps1 | iex';
  const OLLAMA_CMD_MAC_CN = `curl -fsSL '${OLLAMA_CN_SH}' | sed 's|https://ollama.com/download|${OLLAMA_CN_BASE}|g' | sh`;
  const OLLAMA_CMD_WIN_CN = `$env:OLLAMA_DOWNLOAD_URL='${OLLAMA_CN_BASE}'; irm '${OLLAMA_CN_BASE}/install.ps1' | iex`;
  const OLLAMA_CMD_MAC = OLLAMA_CMD_MAC_CN;
  const OLLAMA_CMD_WIN = OLLAMA_CMD_WIN_CN;
  const LS_OLLAMA_CN_KEY = 'mmt_ollama_cn_mirror_v1';
  const QUICK_CN_MODELS = ['qwen2.5:7b', 'qwen2.5:3b', 'qwen2.5:1.5b', 'qwen3:4b', 'qwen2.5vl:3b'];
  const OLLAMA_CN_MIRROR_MAP = {
    'qwen2.5': 'modelscope.cn/bartowski/Qwen2.5-7B-Instruct-GGUF:Q4_K_M',
    'qwen2.5:latest': 'modelscope.cn/bartowski/Qwen2.5-7B-Instruct-GGUF:Q4_K_M',
    'qwen2.5:7b': 'modelscope.cn/bartowski/Qwen2.5-7B-Instruct-GGUF:Q4_K_M',
    'qwen2.5:14b': 'modelscope.cn/bartowski/Qwen2.5-14B-Instruct-GGUF:Q4_K_M',
    'qwen2.5:3b': 'modelscope.cn/Qwen/Qwen2.5-3B-Instruct-GGUF:Q4_K_M',
    'qwen2.5:1.5b': 'modelscope.cn/Qwen/Qwen2.5-1.5B-Instruct-GGUF:Q4_K_M',
    'qwen2.5:0.5b': 'modelscope.cn/Qwen/Qwen2.5-0.5B-Instruct-GGUF:Q4_K_M',
    'qwen3': 'modelscope.cn/Qwen/Qwen3-8B-GGUF:Q4_K_M',
    'qwen3:latest': 'modelscope.cn/Qwen/Qwen3-8B-GGUF:Q4_K_M',
    'qwen3:8b': 'modelscope.cn/Qwen/Qwen3-8B-GGUF:Q4_K_M',
    'qwen3:4b': 'modelscope.cn/Qwen/Qwen3-4B-GGUF:Q4_K_M',
    'qwen3:1.7b': 'modelscope.cn/unsloth/Qwen3-1.7B-GGUF:Q4_K_M',
    'qwen2.5vl': 'modelscope.cn/unsloth/Qwen2.5-VL-3B-Instruct-GGUF:Q4_K_M',
    'qwen2.5vl:latest': 'modelscope.cn/unsloth/Qwen2.5-VL-3B-Instruct-GGUF:Q4_K_M',
    'qwen2.5vl:3b': 'modelscope.cn/unsloth/Qwen2.5-VL-3B-Instruct-GGUF:Q4_K_M',
    'qwen2.5vl:7b': 'modelscope.cn/unsloth/Qwen2.5-VL-7B-Instruct-GGUF:Q4_K_M',
    'deepseek-r1': 'modelscope.cn/unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF:Q4_K_M',
    'deepseek-r1:latest': 'modelscope.cn/unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF:Q4_K_M',
    'deepseek-r1:7b': 'modelscope.cn/unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF:Q4_K_M',
    'deepseek-r1:8b': 'modelscope.cn/unsloth/DeepSeek-R1-Distill-Llama-8B-GGUF:Q4_K_M',
    'gemma3': 'modelscope.cn/unsloth/gemma-3-4b-it-GGUF:Q4_K_M',
    'gemma3:latest': 'modelscope.cn/unsloth/gemma-3-4b-it-GGUF:Q4_K_M',
    'gemma3:4b': 'modelscope.cn/unsloth/gemma-3-4b-it-GGUF:Q4_K_M',
    'gemma3:12b': 'modelscope.cn/unsloth/gemma-3-12b-it-GGUF:Q4_K_M',
    'llama3.2': 'modelscope.cn/bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M',
    'llama3.2:latest': 'modelscope.cn/bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M',
    'llama3.2:3b': 'modelscope.cn/bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M',
  };
  const getCnMirrorPref = () => { try { return localStorage.getItem(LS_OLLAMA_CN_KEY) !== '0'; } catch { return true; } };
  const setCnMirrorPref = (v) => { try { localStorage.setItem(LS_OLLAMA_CN_KEY, v ? '1' : '0'); } catch {} };
  const resolveMirrorDisplay = (raw, useCn) => {
    const requested = String(raw || '').trim() || 'qwen2.5:7b';
    if (/^modelscope\.cn\//i.test(requested)) return { requested, pullModel: requested, viaMirror: true };
    if (useCn) {
      const colon = requested.indexOf(':');
      const repo = colon >= 0 ? requested.slice(0, colon) : requested;
      const tag = colon >= 0 ? requested.slice(colon + 1) : 'latest';
      const mapped = OLLAMA_CN_MIRROR_MAP[requested.toLowerCase()]
        || (tag === 'latest' ? OLLAMA_CN_MIRROR_MAP[repo.toLowerCase()] : '');
      if (mapped) return { requested, pullModel: mapped, viaMirror: true };
    }
    return { requested, pullModel: requested, viaMirror: false };
  };
  const OLLAMA_UI = {
    'zh-CN': {
      title: 'Ollama 本地模型配置',
      checking: '正在检测本机是否已安装 Ollama 及本地模型…',
      androidUnsupported: '本地模型对话功能安卓版本暂时无法使用。',
      androidHint: '安卓端请在「AI 对话 → 连接」填写云端 OpenAI 兼容 API（如 DeepSeek、OpenAI、Moonshot 等）后点击「拉取」。',
      foundReady: '已检测到本机 Ollama 及本地模型，已默认选用：',
      foundPickHint: '点击下方模型可直接切换使用；如需额外拉取其他模型，也可在下方输入模型名拉取。',
      askInstallTitle: '未检测到本机安装 Ollama，是否在本地安装 Ollama 并拉取模型？',
      askPullTitle: '已检测到本机 Ollama，但尚未下载本地模型，是否立即拉取并自动配置？',
      modelLabel: '模型名称（选填，留空默认拉取 qwen2.5:7b）',
      modelPh: '留空默认 qwen2.5:7b，例如 qwen2.5:1.5b、qwen3:4b、modelscope.cn/...',
      mirrorToggle: '中国大陆镜像加速（ModelScope 模型源 + 国内安装镜像）',
      mirrorMappedHint: '将自动走 ModelScope 国内镜像：{pm}',
      mirrorUnmappedHint: '该名称将直接拉取：{pm}',
      quickModelsLabel: '推荐国内镜像模型（一键填入）：',
      cmdLabel: '国内镜像安装与拉取命令',
      cmdLabelCn: '国内镜像安装与拉取命令',
      cmdLabelOfficial: '内置官方安装命令',
      btnInstallPull: '安装 Ollama 并拉取模型',
      btnPullOnly: '拉取模型并自动配置',
      btnPullMore: '拉取新模型',
      btnCheckWeb: '检查模型是否存在',
      btnRecheck: '重新检测',
      btnCopy: '复制命令',
      btnClose: '关闭',
      btnDone: '完成',
      copied: '已复制命令到剪贴板',
      checkingModel: '正在前往 Ollama 模型库 / ModelScope 检查「{m}」是否存在…',
      modelNotFound: '模型「{m}」在 Ollama 模型库中不存在，请检查名称是否正确。',
      modelExists: '已确认模型「{m}」存在于 Ollama 官方库。',
      modelExistsCn: '已确认模型「{m}」存在于中国镜像（ModelScope）。',
      modelCheckFail: '无法连接模型库校验（请检查网络），可直接复制命令在终端拉取。',
      working: '正在执行，请勿关闭弹窗…',
      successReady: '已完成！已自动为您配置本地模型「{m}」，开启本地聊天体验。',
      failed: '操作失败：',
      webHint: '浏览器网页版无法直接执行本机安装命令，请复制下方命令在终端运行安装并拉取，完成后点击「重新检测」。',
      btnStartRun: '唤起 Ollama 并运行此模型',
      daemonRunning: 'Ollama 后台运行中 · 可点击下方按钮立即加载并运行选定模型',
      daemonStopped: '检测到本机已有该模型，但 Ollama 未在后台运行 — 请点击下方按钮直接唤起并运行',
      startRunWorking: '正在唤起本机 Ollama 并加载模型「{m}」…',
      startRunOk: 'Ollama 已在后台启动并运行模型「{m}」，现在可以直接聊天！',
      startRunWebOffline: '浏览器无法直接拉起桌面进程，请在终端运行 ollama serve && ollama run {m} 或使用桌面端一键唤起。',
    },
    'zh-TW': {
      title: 'Ollama 本地模型設定',
      checking: '正在偵測本機是否已安裝 Ollama 與本地模型…',
      androidUnsupported: '本地模型對話功能安卓版本暫時無法使用。',
      androidHint: 'Android 端請於「AI 對話 → 連線」填寫雲端 OpenAI 相容 API 後點擊「拉取」。',
      foundReady: '已偵測到本機 Ollama 與本地模型，已預設選用：',
      foundPickHint: '點擊下方模型可直接切換；也可輸入名稱額外拉取新模型。',
      askInstallTitle: '未偵測到本機安裝 Ollama，是否於本地安裝 Ollama 並拉取模型？',
      askPullTitle: '已偵測到本機 Ollama，但尚未下載本地模型，是否立即拉取並自動設定？',
      modelLabel: '模型名稱（選填，留空預設拉取 qwen2.5:7b）',
      modelPh: '留空預設 qwen2.5:7b，例如 qwen2.5:1.5b、qwen3:4b、modelscope.cn/...',
      mirrorToggle: '中國大陸鏡像加速（ModelScope 模型源 + 國內安裝鏡像）',
      mirrorMappedHint: '將自動走 ModelScope 鏡像：{pm}',
      mirrorUnmappedHint: '該名稱將直接拉取：{pm}',
      quickModelsLabel: '推薦鏡像模型（一鍵填入）：',
      cmdLabel: '國內鏡像安裝與拉取指令',
      cmdLabelCn: '國內鏡像安裝與拉取指令',
      cmdLabelOfficial: '內建官方安裝指令',
      btnInstallPull: '安裝 Ollama 並拉取模型',
      btnPullOnly: '拉取模型並自動設定',
      btnPullMore: '拉取新模型',
      btnCheckWeb: '檢查模型是否存在',
      btnRecheck: '重新偵測',
      btnCopy: '複製指令',
      btnClose: '關閉',
      btnDone: '完成',
      copied: '已複製指令',
      checkingModel: '正在向 Ollama / ModelScope 檢查「{m}」是否存在…',
      modelNotFound: '模型「{m}」在模型庫中不存在，請確認名稱。',
      modelExists: '已確認模型「{m}」存在於 Ollama 模型庫。',
      modelExistsCn: '已確認模型「{m}」存在於中國鏡像（ModelScope）。',
      modelCheckFail: '無法連線校驗模型庫，請確認網路後重試。',
      working: '正在執行，請稍候…',
      successReady: '已完成！已自動為您設定本地模型「{m}」。',
      failed: '操作失敗：',
      webHint: '網頁版無法直接執行本機安裝指令，請複製下方指令於終端機執行後再點「重新偵測」。',
      btnStartRun: '喚起 Ollama 並執行此模型',
      daemonRunning: 'Ollama 背景執行中 · 可點擊下方按鈕立即載入並執行選定模型',
      daemonStopped: '偵測到本機已有此模型，但 Ollama 未在背景執行 — 請點擊下方按鈕直接喚起並執行',
      startRunWorking: '正在喚起本機 Ollama 並載入模型「{m}」…',
      startRunOk: 'Ollama 已在背景啟動並執行模型「{m}」，現在可以直接聊天！',
      startRunWebOffline: '瀏覽器無法直接喚起本機程序，請於終端機執行 ollama serve && ollama run {m} 或使用桌面版一鍵喚起。',
    },
    en: {
      title: 'Local Ollama Setup',
      checking: 'Checking local Ollama installation and installed models…',
      androidUnsupported: 'Local model chat is currently unavailable on Android.',
      androidHint: 'On Android, please enter a cloud OpenAI-compatible API (DeepSeek, OpenAI, etc.) under AI chat → Connection.',
      foundReady: 'Local Ollama and models detected. Auto-selected:',
      foundPickHint: 'Tap a model below to switch, or enter a model name to pull another one.',
      askInstallTitle: 'Ollama was not detected on this device. Install Ollama locally and pull a model?',
      askPullTitle: 'Ollama is installed, but no local models were found. Pull a model and configure automatically?',
      modelLabel: 'Model name (optional; defaults to qwen2.5:7b if blank)',
      modelPh: 'Blank for qwen2.5:7b, e.g. qwen2.5:1.5b, qwen3:4b, modelscope.cn/...',
      mirrorToggle: 'China Mirror Acceleration (ModelScope + China Install Proxy)',
      mirrorMappedHint: 'Will pull via ModelScope mirror: {pm}',
      mirrorUnmappedHint: 'Will pull directly: {pm}',
      quickModelsLabel: 'Recommended mirrored models (tap to fill):',
      cmdLabel: 'China Mirror Install & Pull Command',
      cmdLabelCn: 'China Mirror Install & Pull Command',
      cmdLabelOfficial: 'Built-in Official Install Command',
      btnInstallPull: 'Install Ollama & Pull Model',
      btnPullOnly: 'Pull Model & Configure',
      btnPullMore: 'Pull New Model',
      btnCheckWeb: 'Check Model Availability',
      btnRecheck: 'Re-check',
      btnCopy: 'Copy',
      btnClose: 'Close',
      btnDone: 'Done',
      copied: 'Command copied',
      checkingModel: 'Verifying "{m}" in ModelScope / Ollama library…',
      modelNotFound: 'Model "{m}" does not exist in the model library. Please check the name.',
      modelExists: 'Verified: "{m}" exists in Ollama library.',
      modelExistsCn: 'Verified: "{m}" exists on China mirror (ModelScope).',
      modelCheckFail: 'Could not reach registry to verify.',
      working: 'Working, please keep this window open…',
      successReady: 'All set! Configured local model "{m}" for MomoTalk chat.',
      failed: 'Failed: ',
      webHint: 'Browsers cannot run local installers directly. Copy the command below to install & pull in your terminal, then click Re-check.',
      btnStartRun: 'Launch Ollama & Run Model',
      daemonRunning: 'Ollama service is running · Click below to warm up and run the selected model',
      daemonStopped: 'Local model detected, but Ollama is not running in the background — click below to launch & run it',
      startRunWorking: 'Launching local Ollama and loading "{m}"…',
      startRunOk: 'Ollama is running with "{m}" loaded and ready to chat!',
      startRunWebOffline: 'Browsers cannot launch local processes directly. Run `ollama serve` / `ollama run {m}` in terminal or use the desktop app.',
    },
    ja: {
      title: 'ローカル Ollama セットアップ',
      checking: 'Ollama とローカルモデルの導入状況を確認中…',
      androidUnsupported: 'ローカルモデル対話機能は Android 版では現在ご利用いただけません。',
      androidHint: 'Android 版では「AI チャット → 接続」にクラウド OpenAI 互換 API を入力してください。',
      foundReady: 'Ollama とローカルモデルを検出しました。既定モデルに設定：',
      foundPickHint: '下のモデルをクリックして切替、または新しいモデル名を入力して取得できます。',
      askInstallTitle: 'Ollama が検出されませんでした。ローカルに Ollama を導入してモデルを取得しますか？',
      askPullTitle: 'Ollama は導入済みですがモデルがありません。モデルを取得して自動設定しますか？',
      modelLabel: 'モデル名（任意・空欄時は qwen2.5:7b を取得）',
      modelPh: '空欄で qwen2.5:7b（例: qwen2.5:1.5b, qwen3:4b, modelscope.cn/...）',
      mirrorToggle: '中国ミラー高速化（ModelScope + 国内インストーラミラー）',
      mirrorMappedHint: 'ModelScope ミラー経由で取得：{pm}',
      mirrorUnmappedHint: 'そのまま取得：{pm}',
      quickModelsLabel: '推奨ミラーモデル（クリックで入力）：',
      cmdLabel: '中国ミラー導入・取得コマンド',
      cmdLabelCn: '中国ミラー導入・取得コマンド',
      cmdLabelOfficial: '組み込み公式インストールコマンド',
      btnInstallPull: 'Ollama を導入してモデル取得',
      btnPullOnly: 'モデル取得して自動設定',
      btnPullMore: '新モデルを取得',
      btnCheckWeb: 'モデル存在確認',
      btnRecheck: '再検出',
      btnCopy: 'コピー',
      btnClose: '閉じる',
      btnDone: '完了',
      copied: 'コマンドをコピーしました',
      checkingModel: 'ModelScope / Ollama ライブラリで「{m}」を確認中…',
      modelNotFound: 'モデル「{m}」はライブラリに存在しません。名称を確認してください。',
      modelExists: 'モデル「{m}」の存在を確認しました。',
      modelExistsCn: 'モデル「{m}」は中国ミラー（ModelScope）に存在します。',
      modelCheckFail: 'ライブラリ確認に接続できませんでした。',
      working: '処理中です。このままお待ちください…',
      successReady: '完了しました！ローカルモデル「{m}」を自動設定しました。',
      failed: '失敗：',
      webHint: 'Web 版はローカルインストーラを直接実行できません。下のコマンドをターミナルで実行後「再検出」を押してください。',
      btnStartRun: 'Ollama を起動してこのモデルを実行',
      daemonRunning: 'Ollama はバックグラウンドで稼働中 · 下のボタンで選択モデルを即時ロード・実行できます',
      daemonStopped: 'ローカルモデルを検出しましたが Ollama が未起動です — 下のボタンから直接起動・実行できます',
      startRunWorking: 'ローカル Ollama を起動してモデル「{m}」を読み込み中…',
      startRunOk: 'Ollama を起動しモデル「{m}」の実行準備が完了しました！',
      startRunWebOffline: 'ブラウザからローカルプロセスは起動できません。ターミナルで ollama serve / ollama run {m} を実行してください。',
    },
  };
  const ou = (k, vars) => {
    const loc = window.__MMT_LOCALE || 'zh-CN';
    const d = OLLAMA_UI[loc] || OLLAMA_UI['zh-CN'];
    let s = d[k] || OLLAMA_UI['zh-CN'][k] || k;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, x) => (vars[x] != null ? vars[x] : m));
    return s;
  };

  function applyLocalChatConfig(chosenModel, modelsList, baseUrl, setModelOptions, statusEl) {
    S.baseUrl = normalizeBaseUrl(baseUrl || 'http://127.0.0.1:11434/v1');
    S.apiKey = '';
    S.model = chosenModel;
    S.enabled = true;
    save();
    const urlInput = document.getElementById('mmta-url');
    const keyInput = document.getElementById('mmta-key');
    const enInput = document.getElementById('mmta-enabled');
    const modInput = document.getElementById('mmta-model');
    if (urlInput) urlInput.value = S.baseUrl;
    if (keyInput) keyInput.value = '';
    if (enInput) enInput.checked = true;
    if (modInput) modInput.value = S.model;
    try {
      if (localStorage.getItem('mmt_demo_mode_v1') === '1') {
        localStorage.setItem('mmt_demo_mode_v1', '0');
        const dt = document.getElementById('opt-demo-toggle');
        if (dt) dt.checked = false;
        const rs = document.getElementById('role-switch');
        if (rs) rs.style.setProperty('display', 'none');
      }
    } catch {}
    if (typeof setModelOptions === 'function') setModelOptions(modelsList);
    if (statusEl) statusEl.textContent = `${modelsList.length} models · ${chosenModel}`;
  }

  async function openOllamaFetchModal(setModelOptions, statusEl) {
    document.getElementById('mmt-ollama-overlay')?.remove();
    const ov = document.createElement('div');
    ov.id = 'mmt-ollama-overlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(43,34,48,.58);z-index:9005;display:flex;align-items:center;justify-content:center;padding:18px;';
    ov.innerHTML = `
      <div class="mmt-owin">
        <div class="mmt-ohead">
          <span>${escHtml(ou('title'))}</span>
          <button type="button" class="mmt-oclose" aria-label="${escHtml(ou('btnClose'))}">✕</button>
        </div>
        <div class="mmt-obody" id="mmto-body">
          <div class="mmt-op">${escHtml(ou('checking'))}</div>
        </div>
        <div class="mmt-ofoot" id="mmto-foot">
          <button type="button" class="mmt-obtn ghost" id="mmto-close-btn">${escHtml(ou('btnClose'))}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);

    let offProgress = null;
    let busy = false;
    const cleanupAndClose = () => {
      if (busy) return;
      if (typeof offProgress === 'function') { try { offProgress(); } catch {} offProgress = null; }
      ov.remove();
    };
    ov.querySelector('.mmt-oclose').onclick = cleanupAndClose;
    ov.querySelector('#mmto-close-btn').onclick = cleanupAndClose;
    ov.addEventListener('click', (e) => { if (e.target === ov) cleanupAndClose(); });

    const bodyEl = ov.querySelector('#mmto-body');
    const footEl = ov.querySelector('#mmto-foot');

    // 1. Android 端明确告知本地模型暂不可用
    if (window.__MMT_ANDROID === true) {
      bodyEl.innerHTML = `
        <div class="mmt-op mmt-oerr">${escHtml(ou('androidUnsupported'))}</div>
        <div class="mmt-ohint">${escHtml(ou('androidHint'))}</div>`;
      if (statusEl) statusEl.textContent = ou('androidUnsupported');
      return ov;
    }

    const platStr = navigator.platform || navigator.userAgent || '';
    const isWinEnv = /Win/i.test(platStr);
    const isMacEnv = !isWinEnv && /Mac|iPhone|iPad/i.test(platStr);
    const defaultCmdOfficial = isWinEnv ? OLLAMA_CMD_WIN_OFFICIAL : OLLAMA_CMD_MAC_OFFICIAL;
    const defaultCmdCn = isWinEnv ? OLLAMA_CMD_WIN_CN : OLLAMA_CMD_MAC_CN;

    const copyText = (txt) => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
      } catch {}
      toast(ou('copied'), true);
    };

    const renderMirrorSectionHtml = (useCn) => `
      <label class="mmt-omirror">
        <input type="checkbox" id="mmto-cn-mirror" ${useCn ? 'checked' : ''}>
        <span>${escHtml(ou('mirrorToggle'))}</span>
      </label>
      <div class="mmt-ohint">${escHtml(ou('quickModelsLabel'))}</div>
      <div class="mmt-qchips">
        ${QUICK_CN_MODELS.map((qm) => `<button type="button" class="mmt-ochip mmto-qchip" data-qmodel="${escHtml(qm)}">${escHtml(qm)}</button>`).join('')}
      </div>
      <div class="mmt-ohint" id="mmto-mirror-hint"></div>`;

    const bindMirrorControls = (installedFlag, infoObj) => {
      const mirrorChk = bodyEl.querySelector('#mmto-cn-mirror');
      const modelInp = bodyEl.querySelector('#mmto-model-input');
      const hintEl = bodyEl.querySelector('#mmto-mirror-hint');
      const cmdEl = bodyEl.querySelector('#mmto-cmd');
      const cmdLblEl = bodyEl.querySelector('#mmto-cmd-lbl');
      const infoPlat = infoObj && infoObj.platform;
      const platFallbackCn = infoPlat === 'win'
        ? OLLAMA_CMD_WIN_CN
        : (infoPlat === 'mac' || infoPlat === 'linux' ? OLLAMA_CMD_MAC_CN : defaultCmdCn);
      const platFallbackOfficial = infoPlat === 'win'
        ? OLLAMA_CMD_WIN_OFFICIAL
        : (infoPlat === 'mac' || infoPlat === 'linux' ? OLLAMA_CMD_MAC_OFFICIAL : defaultCmdOfficial);
      const getCmdBase = (useCn) => (useCn
        ? (infoObj.installCmdCn || platFallbackCn)
        : (infoObj.installCmdOfficial || platFallbackOfficial));

      const refreshMirrorState = () => {
        const useCn = mirrorChk ? mirrorChk.checked : getCnMirrorPref();
        const res = resolveMirrorDisplay(modelInp ? modelInp.value : '', useCn);
        if (hintEl) {
          hintEl.textContent = res.viaMirror
            ? ou('mirrorMappedHint', { pm: res.pullModel })
            : ou('mirrorUnmappedHint', { pm: res.pullModel });
        }
        if (cmdLblEl) {
          cmdLblEl.textContent = useCn ? ou('cmdLabelCn') : ou('cmdLabelOfficial');
        }
        if (cmdEl) {
          cmdEl.textContent = installedFlag
            ? `ollama pull ${res.pullModel}`
            : getCmdBase(useCn);
        }
        bodyEl.querySelectorAll('.mmto-qchip').forEach((b) => {
          b.classList.toggle('active', b.dataset.qmodel === ((modelInp && modelInp.value.trim()) || 'qwen2.5:7b'));
        });
      };

      if (mirrorChk) {
        mirrorChk.onchange = () => {
          setCnMirrorPref(mirrorChk.checked);
          refreshMirrorState();
        };
      }
      if (modelInp) {
        modelInp.oninput = refreshMirrorState;
      }
      bodyEl.querySelectorAll('.mmto-qchip').forEach((b) => {
        b.onclick = () => {
          if (modelInp) modelInp.value = b.dataset.qmodel || '';
          refreshMirrorState();
        };
      });
      refreshMirrorState();
      return () => (mirrorChk ? mirrorChk.checked : getCnMirrorPref());
    };

    const runInspectAndRender = async () => {
      bodyEl.innerHTML = `<div class="mmt-op">${escHtml(ou('checking'))}</div>`;
      footEl.innerHTML = `<button type="button" class="mmt-obtn ghost" id="mmto-close-btn">${escHtml(ou('btnClose'))}</button>`;
      footEl.querySelector('#mmto-close-btn').onclick = cleanupAndClose;

      let info = {
        platform: isMacEnv ? 'mac' : (isWinEnv ? 'win' : 'linux'),
        installCmd: defaultCmdCn,
        installCmdCn: defaultCmdCn,
        installCmdOfficial: defaultCmdOfficial,
        installed: false,
        running: false,
        models: [],
        baseUrl: S.baseUrl || 'http://127.0.0.1:11434/v1',
      };
      const hasNative = !!(window.mmtOllama && typeof window.mmtOllama.inspect === 'function');
      if (hasNative) {
        try { info = await window.mmtOllama.inspect(S.baseUrl); } catch {}
      } else {
        try {
          const list = await listModels();
          info.installed = true;
          info.running = true;
          info.models = list || [];
        } catch {
          info.installed = false;
          info.running = false;
          info.models = [];
        }
      }

      const models = Array.isArray(info.models) ? info.models : [];
      const useCnInit = getCnMirrorPref();

      // 分支 A：用户已安装 Ollama 且已拥有本地模型 → 默认直接使用已有模型，并提供「唤起 Ollama 并运行此模型」按钮
      if (models.length > 0) {
        let selectedModel = models.includes(S.model) ? S.model : (pickBestLocalChatModel(models) || models[0]);
        applyLocalChatConfig(selectedModel, models, info.baseUrl, setModelOptions, statusEl);
        const daemonClass = info.running ? 'mmt-odaemon running' : 'mmt-odaemon stopped';
        const daemonText = info.running ? ou('daemonRunning') : ou('daemonStopped');
        bodyEl.innerHTML = `
          <div class="mmt-op mmt-ook">${escHtml(ou('foundReady'))} <b id="mmto-selected-name">${escHtml(selectedModel)}</b></div>
          <div class="${daemonClass}" id="mmto-daemon-state">${escHtml(daemonText)}</div>
          <div class="mmt-ochips" id="mmto-chips">
            ${models.map((m) => `<button type="button" class="mmt-ochip ${m === selectedModel ? 'active' : ''}" data-model="${escHtml(m)}">${escHtml(m)}</button>`).join('')}
          </div>
          <div class="mmt-ostart-bar">
            <button type="button" class="mmt-obtn primary" id="mmto-start-run">${escHtml(ou('btnStartRun'))} (${escHtml(selectedModel)})</button>
          </div>
          <div class="mmt-ohint">${escHtml(ou('foundPickHint'))}</div>
          ${hasNative ? `
            <label class="mmt-olbl" for="mmto-model-input">${escHtml(ou('modelLabel'))}</label>
            <div class="mmt-orow">
              <input type="text" id="mmto-model-input" placeholder="${escHtml(ou('modelPh'))}">
              <button type="button" class="mmt-obtn primary" id="mmto-pull-more" style="flex:none;padding:8px 12px;">${escHtml(ou('btnPullMore'))}</button>
            </div>
            ${renderMirrorSectionHtml(useCnInit)}
          ` : ''}
          <div class="mmt-olog mmt-hide" id="mmto-log"></div>`;

        const startRunBtn = bodyEl.querySelector('#mmto-start-run');
        const selectedNameEl = bodyEl.querySelector('#mmto-selected-name');
        const daemonEl = bodyEl.querySelector('#mmto-daemon-state');
        const logElA = bodyEl.querySelector('#mmto-log');

        const updateSelectedModel = (m) => {
          selectedModel = m;
          applyLocalChatConfig(m, models, info.baseUrl, setModelOptions, statusEl);
          if (selectedNameEl) selectedNameEl.textContent = m;
          if (startRunBtn) startRunBtn.textContent = `${ou('btnStartRun')} (${m})`;
          bodyEl.querySelectorAll('#mmto-chips .mmt-ochip').forEach((b) => b.classList.toggle('active', b.dataset.model === m));
        };

        bodyEl.querySelectorAll('#mmto-chips .mmt-ochip').forEach((btn) => {
          btn.onclick = () => {
            const m = btn.dataset.model;
            if (!m) return;
            updateSelectedModel(m);
          };
        });

        const pullMoreBtn = bodyEl.querySelector('#mmto-pull-more');
        if (pullMoreBtn) {
          const getMirrorFlagA = bindMirrorControls(true, info);
          pullMoreBtn.onclick = () => startNativeInstallOrPull(bodyEl.querySelector('#mmto-model-input'), logElA, [pullMoreBtn, startRunBtn], getMirrorFlagA);
        }

        if (startRunBtn) {
          startRunBtn.onclick = async () => {
            if (busy) return;
            busy = true;
            startRunBtn.disabled = true;
            if (pullMoreBtn) pullMoreBtn.disabled = true;
            logElA.classList.remove('mmt-hide', 'err', 'ok');
            logElA.textContent = ou('startRunWorking', { m: selectedModel });
            if (typeof offProgress === 'function') { try { offProgress(); } catch {} offProgress = null; }
            if (window.mmtOllama && typeof window.mmtOllama.onProgress === 'function') {
              offProgress = window.mmtOllama.onProgress((ev) => {
                if (ev && ev.text) logElA.textContent = ev.text;
              });
            }
            try {
              if (window.mmtOllama && typeof window.mmtOllama.startAndRun === 'function') {
                const res = await window.mmtOllama.startAndRun({ model: selectedModel, baseUrl: info.baseUrl });
                if (res && res.ok) {
                  const finalModel = res.model || selectedModel;
                  const finalList = Array.isArray(res.models) && res.models.length ? res.models : models;
                  applyLocalChatConfig(finalModel, finalList, res.baseUrl || info.baseUrl, setModelOptions, statusEl);
                  localConnectionVerified = true;
                  syncRandomMsgUI();
                  if (daemonEl) {
                    daemonEl.className = 'mmt-odaemon running';
                    daemonEl.textContent = ou('daemonRunning');
                  }
                  logElA.classList.add('ok');
                  logElA.textContent = ou('startRunOk', { m: finalModel });
                  toast(ou('startRunOk', { m: finalModel }), true);
                } else {
                  logElA.classList.add('err');
                  logElA.textContent = ou('failed') + ((res && res.error) || 'unknown error');
                }
              } else {
                let origin = 'http://127.0.0.1:11434';
                try { origin = new URL(normalizeBaseUrl(info.baseUrl)).origin; } catch {}
                const wr = await window.mmtVoiceBridge.request(origin + '/api/generate', {
                  method: 'POST',
                  timeoutMs: 90000,
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ model: selectedModel, prompt: '', keep_alive: '15m', stream: false }),
                });
                if (wr && wr.status >= 200 && wr.status < 300) {
                  applyLocalChatConfig(selectedModel, models, info.baseUrl, setModelOptions, statusEl);
                  localConnectionVerified = true;
                  syncRandomMsgUI();
                  if (daemonEl) {
                    daemonEl.className = 'mmt-odaemon running';
                    daemonEl.textContent = ou('daemonRunning');
                  }
                  logElA.classList.add('ok');
                  logElA.textContent = ou('startRunOk', { m: selectedModel });
                  toast(ou('startRunOk', { m: selectedModel }), true);
                } else {
                  logElA.classList.add('err');
                  logElA.textContent = ou('startRunWebOffline', { m: selectedModel });
                }
              }
            } catch (err) {
              logElA.classList.add('err');
              logElA.textContent = ou('failed') + String((err && err.message) || err);
            } finally {
              if (typeof offProgress === 'function') { try { offProgress(); } catch {} offProgress = null; }
              busy = false;
              startRunBtn.disabled = false;
              if (pullMoreBtn) pullMoreBtn.disabled = false;
            }
          };
        }

        footEl.innerHTML = `<button type="button" class="mmt-obtn primary" id="mmto-done-btn">${escHtml(ou('btnDone'))}</button>`;
        footEl.querySelector('#mmto-done-btn').onclick = cleanupAndClose;
        return;
      }

      // 分支 B：未安装 Ollama 或尚无本地模型 → 询问用户并支持输入模型名 + 中国镜像校验 + 安装与拉取
      const askText = info.installed ? ou('askPullTitle') : ou('askInstallTitle');
      const primaryLabel = info.installed ? ou('btnPullOnly') : ou('btnInstallPull');
      bodyEl.innerHTML = `
        <div class="mmt-op">${escHtml(askText)}</div>
        <label class="mmt-olbl" for="mmto-model-input">${escHtml(ou('modelLabel'))}</label>
        <input type="text" id="mmto-model-input" placeholder="${escHtml(ou('modelPh'))}">
        ${renderMirrorSectionHtml(useCnInit)}
        <div class="mmt-olbl" id="mmto-cmd-lbl">${escHtml(useCnInit ? ou('cmdLabelCn') : ou('cmdLabelOfficial'))}</div>
        <div class="mmt-ocode-wrap">
          <code class="mmt-ocode" id="mmto-cmd"></code>
          <button type="button" class="mmt-obtn ghost" id="mmto-copy-btn" style="flex:none;padding:6px 10px;font-size:11.5px;">${escHtml(ou('btnCopy'))}</button>
        </div>
        ${!hasNative ? `<div class="mmt-ohint">${escHtml(ou('webHint'))}</div>` : ''}
        <div class="mmt-olog mmt-hide" id="mmto-log"></div>`;

      const modelInput = bodyEl.querySelector('#mmto-model-input');
      const logEl = bodyEl.querySelector('#mmto-log');
      const getMirrorFlagB = bindMirrorControls(!!info.installed, info);

      bodyEl.querySelector('#mmto-copy-btn').onclick = () => {
        const useCn = getMirrorFlagB();
        const res = resolveMirrorDisplay(modelInput.value, useCn);
        const baseCmd = useCn ? (info.installCmdCn || defaultCmdCn) : (info.installCmdOfficial || defaultCmdOfficial);
        const fullCmd = info.installed ? `ollama pull ${res.pullModel}` : `${baseCmd}\nollama pull ${res.pullModel}`;
        copyText(fullCmd);
      };

      if (hasNative) {
        footEl.innerHTML = `
          <button type="button" class="mmt-obtn ghost" id="mmto-close-btn">${escHtml(ou('btnClose'))}</button>
          <button type="button" class="mmt-obtn primary" id="mmto-go-btn">${escHtml(primaryLabel)}</button>`;
        const closeBtn = footEl.querySelector('#mmto-close-btn');
        const goBtn = footEl.querySelector('#mmto-go-btn');
        closeBtn.onclick = cleanupAndClose;
        goBtn.onclick = () => startNativeInstallOrPull(modelInput, logEl, [goBtn, closeBtn], getMirrorFlagB);
      } else {
        footEl.innerHTML = `
          <button type="button" class="mmt-obtn ghost" id="mmto-recheck-btn">${escHtml(ou('btnRecheck'))}</button>
          <button type="button" class="mmt-obtn primary" id="mmto-check-btn">${escHtml(ou('btnCheckWeb'))}</button>`;
        footEl.querySelector('#mmto-recheck-btn').onclick = () => runInspectAndRender();
        footEl.querySelector('#mmto-check-btn').onclick = async () => {
          const useCn = getMirrorFlagB();
          const res = resolveMirrorDisplay(modelInput.value, useCn);
          logEl.classList.remove('mmt-hide', 'err', 'ok');
          logEl.textContent = ou('checkingModel', { m: res.pullModel });
          try {
            if (res.viaMirror && /^modelscope\.cn\//i.test(res.pullModel)) {
              const msPath = res.pullModel.replace(/^modelscope\.cn\//i, '');
              const colon = msPath.indexOf(':');
              const msRepo = colon >= 0 ? msPath.slice(0, colon) : msPath;
              const msTag = colon >= 0 ? msPath.slice(colon + 1) : 'latest';
              const mr = await window.mmtVoiceBridge.request(`https://modelscope.cn/v2/${msRepo}/manifests/${encodeURIComponent(msTag)}`, {
                method: 'GET',
                headers: { Accept: 'application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json' },
                timeoutMs: 12000,
              });
              if (mr.status === 200) {
                logEl.classList.add('ok');
                logEl.textContent = ou('modelExistsCn', { m: res.requested }) + ` (ollama pull ${res.pullModel})`;
                return;
              }
              if ((mr.status === 404 || mr.status === 400) && res.requested === res.pullModel) {
                logEl.classList.add('err');
                logEl.textContent = ou('modelNotFound', { m: res.requested });
                return;
              }
            }
            const m = res.requested;
            const colon = m.indexOf(':');
            const repo = colon >= 0 ? m.slice(0, colon) : m;
            const tag = colon >= 0 ? m.slice(colon + 1) : 'latest';
            const regRepo = repo.includes('/') ? repo : ('library/' + repo);
            const r = await window.mmtVoiceBridge.request(`https://registry.ollama.ai/v2/${regRepo}/manifests/${encodeURIComponent(tag)}`, { method: 'HEAD', timeoutMs: 10000 });
            if (r.status === 200) {
              logEl.classList.add('ok');
              logEl.textContent = ou('modelExists', { m }) + ` (ollama pull ${m})`;
            } else if (r.status === 404) {
              logEl.classList.add('err');
              logEl.textContent = ou('modelNotFound', { m });
            } else {
              logEl.classList.add('err');
              logEl.textContent = ou('modelCheckFail');
            }
          } catch {
            logEl.classList.add('err');
            logEl.textContent = ou('modelCheckFail');
          }
        };
      }
    };

    const startNativeInstallOrPull = async (modelInput, logEl, btnsToDisable, getMirrorFn) => {
      if (busy) return;
      const targetModel = ((modelInput && modelInput.value) || '').trim() || 'qwen2.5:7b';
      const useChinaMirror = typeof getMirrorFn === 'function' ? !!getMirrorFn() : getCnMirrorPref();
      busy = true;
      btnsToDisable.forEach((b) => { if (b) b.disabled = true; });
      if (modelInput) modelInput.disabled = true;
      logEl.classList.remove('mmt-hide', 'err', 'ok');
      logEl.textContent = ou('checkingModel', { m: targetModel });

      if (typeof offProgress === 'function') { try { offProgress(); } catch {} offProgress = null; }
      if (window.mmtOllama && typeof window.mmtOllama.onProgress === 'function') {
        offProgress = window.mmtOllama.onProgress((ev) => {
          if (ev && ev.text) logEl.textContent = ev.text;
        });
      }
      try {
        const res = await window.mmtOllama.installAndPull({ model: targetModel, baseUrl: S.baseUrl, useChinaMirror });
        if (res && res.ok) {
          applyLocalChatConfig(res.model, res.models || [res.model], res.baseUrl, setModelOptions, statusEl);
          logEl.classList.add('ok');
          logEl.textContent = ou('successReady', { m: res.model });
          toast(ou('successReady', { m: res.model }), true);
          busy = false;
          footEl.innerHTML = `<button type="button" class="mmt-obtn primary" id="mmto-done-btn">${escHtml(ou('btnDone'))}</button>`;
          footEl.querySelector('#mmto-done-btn').onclick = cleanupAndClose;
        } else if (res && res.notFound) {
          logEl.classList.add('err');
          logEl.textContent = ou('modelNotFound', { m: res.model || targetModel });
          busy = false;
          btnsToDisable.forEach((b) => { if (b) b.disabled = false; });
          if (modelInput) modelInput.disabled = false;
        } else {
          logEl.classList.add('err');
          logEl.textContent = ou('failed') + ((res && res.error) || 'unknown error');
          busy = false;
          btnsToDisable.forEach((b) => { if (b) b.disabled = false; });
          if (modelInput) modelInput.disabled = false;
        }
      } catch (err) {
        logEl.classList.add('err');
        logEl.textContent = ou('failed') + String((err && err.message) || err);
        busy = false;
        btnsToDisable.forEach((b) => { if (b) b.disabled = false; });
        if (modelInput) modelInput.disabled = false;
      } finally {
        if (typeof offProgress === 'function') { try { offProgress(); } catch {} offProgress = null; }
      }
    };

    await runInspectAndRender();
    return ov;
  }

  // ── 设置分区：前插注入到「更多 → AI 对话」（#more-general） ────
  function buildUI() {
    const css = document.createElement('style');
    css.textContent = `
      #more-general.active{animation:mmtFade .18s ease;}
      #chat-header-avatar{cursor:pointer;transition:transform .15s;}
      #chat-header-avatar:hover{transform:scale(1.06);}
      .msg-box.student .box-avatar{cursor:pointer;pointer-events:auto !important;transition:transform .15s;}
      .msg-box.student .box-avatar:hover{transform:scale(1.08);}
      #more-general .about-card{padding:16px 16px 14px;margin-bottom:12px;}
      #more-general .about-section-title{margin-bottom:6px;}
      #more-general .arow,#mmt-persona-overlay .arow{display:block;margin:12px 0 4px;color:#5a5060;font-size:11.5px;font-weight:500;}
      #more-general .arow:first-of-type{margin-top:2px;}
      #more-general input[type=text],#more-general input[type=password],#more-general textarea,#mmt-persona-overlay textarea,#mmt-persona-overlay input[type=text],#mmt-persona-overlay input[type=number]{
        width:100%;border:1px solid #eee0e5;border-radius:9px;padding:7px 10px;font-size:12.5px;
        font-family:inherit;box-sizing:border-box;background:#fff;color:#2b2230;transition:border-color .15s;
        user-select:text !important;-webkit-user-select:text !important;}
      #more-general input:focus,#more-general textarea:focus,#mmt-persona-overlay textarea:focus,#mmt-persona-overlay input:focus{outline:none;border-color:#f0a4b4;}
      #mmt-persona-overlay textarea:disabled,#mmt-persona-overlay input:disabled{background:#f7f3f5;color:#8e8494;cursor:not-allowed;}
      #mmt-persona-overlay .mmt-card-edit-toggle{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:#fdf4f6;border:1px solid #f0dbe2;font-size:12.5px;font-weight:600;color:#4a4150;cursor:pointer;margin-bottom:8px;}
      #mmt-persona-overlay .mmt-card-edit-toggle input{accent-color:#e56d84;cursor:pointer;width:auto;}
      #mmt-persona-overlay .mmt-card-lock-banner{font-size:11.5px;line-height:1.55;padding:8px 10px;border-radius:9px;background:#fff8eb;border:1px solid #f3dcad;color:#8b5d12;margin-bottom:8px;}
      #mmt-persona-overlay .mmt-card-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 10px;margin-bottom:4px;}
      @media (max-width:440px){#mmt-persona-overlay .mmt-card-grid{grid-template-columns:1fr;}}
      #mmt-persona-overlay .mmt-psave-primary:disabled{opacity:.5;cursor:not-allowed;}
      #mmt-ollama-overlay .mmt-odaemon{font-size:12px;line-height:1.55;padding:7px 10px;border-radius:9px;border:1px solid #e6e6ee;}
      #mmt-ollama-overlay .mmt-odaemon.running{background:#eefaf2;border-color:#b2e2c4;color:#23824c;}
      #mmt-ollama-overlay .mmt-odaemon.stopped{background:#fff8eb;border-color:#f3dcad;color:#8b5d12;}
      #mmt-ollama-overlay .mmt-ostart-bar{display:flex;gap:8px;}
      #more-general textarea{height:68px;resize:vertical;line-height:1.6;}
      #mmt-persona-overlay textarea{min-height:86px;resize:vertical;line-height:1.6;}
      #mmta-persona-extra{min-height:72px !important;}
      #more-general .row2,#mmt-persona-overlay .row2{display:flex;gap:8px;align-items:center;margin-top:4px;}
      #more-general .row2 input{flex:1;min-width:0;}
      #more-general .mini,#mmt-persona-overlay .mini{border:1px solid #eee0e5;background:#fdf0f3;color:#e56d84;
        border-radius:9px;padding:7px 14px;cursor:pointer;font-size:12px;font-weight:600;white-space:nowrap;
        transition:filter .15s;}
      #more-general .mini:hover,#mmt-persona-overlay .mini:hover{filter:brightness(.97);}
      #more-general .row2 .mini,#mmt-persona-overlay .row2 .mini{flex:none;}
      #more-general .status,#mmt-persona-overlay .status{font-size:11px;color:#8d8394;margin-top:8px;min-height:15px;
        word-break:break-all;}
      #more-general .hint,#mmt-persona-overlay .hint{color:#a99fae;font-size:11px;line-height:1.6;margin-top:2px;
        padding:0 2px;overflow-wrap:anywhere;}
      #more-general input[type=range]{width:100%;accent-color:#e56d84;}
      #mmt-persona-overlay .mmt-pwin{background:#fff;border-radius:16px;width:100%;max-width:440px;max-height:86vh;
        overflow:hidden;display:flex;flex-direction:column;box-shadow:0 18px 50px rgba(40,20,30,.3);}
      #mmt-persona-overlay .mmt-phead{padding:12px 16px;background:#e56d84;color:#fff;font-weight:600;font-size:14.5px;
        display:flex;align-items:center;justify-content:space-between;gap:8px;}
      #mmt-persona-overlay .mmt-phead-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;}
      #mmt-persona-overlay #mmta-pname{font-weight:700;color:#fff;background:rgba(255,255,255,.22);padding:1px 8px;border-radius:10px;font-size:12px;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      #mmt-persona-overlay .mmt-pclose{border:none;background:rgba(255,255,255,.25);color:#fff;width:26px;height:26px;
        border-radius:8px;cursor:pointer;font-size:13px;flex:none;}
      #mmt-persona-overlay .mmt-pbody{flex:1;overflow-y:auto;padding:14px 16px;-webkit-overflow-scrolling:touch;}
      #mmt-persona-overlay .mmt-pfoot{display:flex;gap:10px;padding:10px 16px 14px;border-top:1px solid #f0e3e8;background:#fdf8fa;}
      #mmt-persona-overlay .mmt-psave-primary{background:#e56d84 !important;border-color:#e56d84 !important;color:#fff !important;}
      #mmt-persona-overlay .mmta-src-tag{margin-left:0;background:rgba(255,255,255,.92);color:#d95472;}
      @media (max-width:480px){
        .chat-header-tools{gap:4px !important;}
        .chat-tool-btn{width:32px !important;}
      }
      select.mmta-sel{appearance:none;-webkit-appearance:none;flex:1;width:100%;min-width:0;
        border:1px solid #eee0e5;border-radius:9px;padding:7px 28px 7px 10px;font-size:12.5px;
        font-family:inherit;box-sizing:border-box;color:#2b2230;cursor:pointer;transition:border-color .15s;
        background:#fff url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23b08d99'><path d='M7 10l5 5 5-5z'/></svg>") no-repeat right 9px center/12px 12px;}
      select.mmta-sel:focus{outline:none;border-color:#f0a4b4;}
      #more-general .mmta-model-stack{display:flex;flex-direction:column;gap:8px;margin-top:4px;}
      #more-general .mmta-model-stack input[type=text],#more-general .mmta-model-stack select.mmta-sel{flex:none;width:100%;margin:0;}
      #more-general .row2.mmta-model-row{flex-wrap:wrap;}
      #more-general .row2 .mini:is(#mmta-preset-local,#mmta-preset-modelhub){flex:1;min-width:0;align-self:stretch;}
      #more-general .row2.mmta-model-row input[type=text],#more-general .row2.mmta-model-row select.mmta-sel{min-width:120px;}
      .mmt-hide{display:none !important;}
      .mmta-src-tag{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:6px;
        font-size:10px;font-weight:500;background:#fdf0f3;color:#e56d84;vertical-align:middle;}
      @media (min-width:768px){
        #more-general .card-2col{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px;}
      }
      .mmt-typing:not(.typing-bubble){padding:13px 16px !important;display:flex;align-items:center;gap:5px;min-height:38px;}
      .mmt-typing .mmt-dot{display:inline-block;width:7px;height:7px;border-radius:50%;
        background:#fff;animation:typingDot var(--typing-dur,1000ms) linear infinite;}
      .mmt-ai-toast{position:fixed;top:56px;left:50%;transform:translateX(-50%);z-index:10000;
        color:#fff;font-size:12px;padding:8px 14px;border-radius:10px;max-width:80%;
        box-shadow:0 6px 18px rgba(0,0,0,.25);overflow-wrap:anywhere;}
      #mmt-ollama-overlay .mmt-owin{background:#fff;border-radius:16px;width:100%;max-width:440px;max-height:86vh;
        overflow:hidden;display:flex;flex-direction:column;box-shadow:0 18px 50px rgba(40,20,30,.3);}
      #mmt-ollama-overlay .mmt-ohead{padding:12px 16px;background:#e56d84;color:#fff;font-weight:600;font-size:14.5px;
        display:flex;align-items:center;justify-content:space-between;gap:8px;}
      #mmt-ollama-overlay .mmt-oclose{border:none;background:rgba(255,255,255,.25);color:#fff;width:26px;height:26px;
        border-radius:8px;cursor:pointer;font-size:13px;flex:none;}
      #mmt-ollama-overlay .mmt-obody{flex:1;overflow-y:auto;padding:15px 16px;display:flex;flex-direction:column;gap:10px;}
      #mmt-ollama-overlay .mmt-op{font-size:13px;line-height:1.65;color:#2b2230;}
      #mmt-ollama-overlay .mmt-op.mmt-ook{color:#2f9e5f;font-weight:600;}
      #mmt-ollama-overlay .mmt-op.mmt-oerr{color:#d9534f;font-weight:600;}
      #mmt-ollama-overlay .mmt-ohint{font-size:11.5px;line-height:1.6;color:#8d8394;}
      #mmt-ollama-overlay .mmt-olbl{font-size:12px;font-weight:600;color:#5a5060;margin-top:2px;}
      #mmt-ollama-overlay input[type=text]{width:100%;border:1px solid #eee0e5;border-radius:9px;padding:8px 10px;
        font-size:12.5px;font-family:inherit;box-sizing:border-box;background:#fff;color:#2b2230;
        user-select:text !important;-webkit-user-select:text !important;}
      #mmt-ollama-overlay input[type=text]:focus{outline:none;border-color:#f0a4b4;}
      #mmt-ollama-overlay .mmt-orow{display:flex;gap:8px;align-items:center;}
      #mmt-ollama-overlay .mmt-ocode-wrap{display:flex;gap:8px;align-items:center;}
      #mmt-ollama-overlay .mmt-ocode{flex:1;min-width:0;font-family:ui-monospace,Consolas,monospace;font-size:11.5px;
        padding:7px 9px;border-radius:8px;background:#f8f0f3;border:1px solid #eedbe2;color:#b8405c;
        overflow-x:auto;white-space:nowrap;user-select:text !important;-webkit-user-select:text !important;}
      #mmt-ollama-overlay .mmt-ochips{display:flex;flex-wrap:wrap;gap:6px;}
      #mmt-ollama-overlay .mmt-ochip{border:1px solid #eee0e5;background:#fdf7f9;color:#4a4150;
        border-radius:10px;padding:5px 10px;font-size:12px;cursor:pointer;font-family:inherit;}
      #mmt-ollama-overlay .mmt-ochip.active{background:#e56d84;border-color:#e56d84;color:#fff;font-weight:600;}
      #mmt-ollama-overlay .mmt-olog{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:1.55;
        padding:8px 10px;border-radius:9px;background:#f7f7fa;border:1px solid #e6e6ee;color:#4a4150;
        word-break:break-all;}
      #mmt-ollama-overlay .mmt-olog.ok{border-color:#b2e2c4;color:#23824c;}
      #mmt-ollama-overlay .mmt-olog.err{border-color:#f2c2c2;color:#c93b3b;}
      #mmt-ollama-overlay .mmt-omirror{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:#4a4150;
        background:#fdf4f6;border:1px solid #f0dbe2;border-radius:9px;padding:7px 10px;cursor:pointer;}
      #mmt-ollama-overlay .mmt-omirror input{accent-color:#e56d84;cursor:pointer;}
      #mmt-ollama-overlay .mmt-qchips{display:flex;flex-wrap:wrap;gap:5px;}
      #mmt-ollama-overlay .mmt-ofoot{display:flex;gap:10px;padding:10px 16px 14px;border-top:1px solid #f0e3e8;background:#fdf8fa;}
      #mmt-ollama-overlay .mmt-obtn{flex:1;padding:9px 12px;border-radius:10px;font-size:13px;font-weight:600;
        cursor:pointer;font-family:inherit;border:1px solid transparent;}
      #mmt-ollama-overlay .mmt-obtn.primary{background:#e56d84;color:#fff;}
      #mmt-ollama-overlay .mmt-obtn.ghost{background:#fff;border-color:#eadbe0;color:#5a5060;}
      #mmt-ollama-overlay .mmt-obtn:disabled{opacity:.55;cursor:not-allowed;}
      html.mmt-dark #mmt-random-confirm-overlay .mmt-rcwin{background:#1f1f23 !important;color:#f2f2f5 !important;}
      html.mmt-dark #mmt-random-confirm-overlay #mmt-random-warn-body{color:#e4e4ec !important;}
      html.mmt-dark #mmt-random-confirm-overlay .mmt-rcfoot{background:#1a1a1d !important;border-top-color:#2e2e35 !important;}
      html.mmt-dark #mmt-random-confirm-overlay #mmt-random-cancel{background:#28282e !important;border-color:#3a3a44 !important;color:#dcdce4 !important;}
    `;
    document.head.appendChild(css);

    if (!buildChatPersonaEntry()) {
      let personaTries = 0;
      const personaTimer = setInterval(() => {
        if (buildChatPersonaEntry() || ++personaTries > 20) clearInterval(personaTimer);
      }, 250);
    }

    // 点击角色头像生成回复：聊天页顶部头像 + 学生消息旁的头像
    if (!window.__mmtAiAvatarClickBound) {
      window.__mmtAiAvatarClickBound = true;
      document.addEventListener('click', (e) => {
        const t = e.target;
        if (!(t instanceof HTMLElement)) return;
        if (t.id === 'chat-header-avatar') { generate(); return; }
        if (t.classList.contains('box-avatar')) {
          const row = t.closest('.msg-box');
          if (row && row.classList.contains('student') && !row.classList.contains('mmt-typing-row')) generate();
        }
      });
    }
    const hAv = document.getElementById('chat-header-avatar');
    if (hAv) hAv.title = a('genTitle', '点击生成回复');

    // 大模型设置卡片前插进「AI 对话」面板
    const gen = document.getElementById('more-general');
    if (gen && !document.getElementById('mmta-url')) {
      const wrap = document.createElement('div');
      wrap.innerHTML = `
        <div class="about-card mmt-ai-card">
          <div class="about-section-title">${a('connTitle', '连接')}</div>
          <div class="arow mmt-switch-row" style="cursor:pointer;margin-top:2px;">
            <input type="checkbox" id="mmta-enabled"> ${a('enabled', '启用 AI 自动回复')}</div>
          <div class="arow">${a('baseUrl', 'API 地址')}</div>
          <input type="text" id="mmta-url" placeholder="https://api.deepseek.com/v1">
          <div class="row2" style="margin-top:6px;gap:6px;">
            <button type="button" class="mini" id="mmta-preset-local" style="font-size:11px;padding:4px 8px;">端侧本地模型 (local://)</button>
            <button type="button" class="mini" id="mmta-preset-modelhub" style="font-size:11px;padding:4px 8px;">管理端侧模型 / 路由</button>
          </div>
          <div class="arow">${a('apiKey', 'API Key')}</div>
          <input type="password" id="mmta-key" placeholder="sk-…（本地模型可留空）">
          <div class="arow">${a('model', '模型')}</div>
          <div class="row2 mmta-model-row"><input type="text" id="mmta-model" placeholder="deepseek-chat">
            <select id="mmta-model-sel" class="mmta-sel mmt-hide"></select>
            <button class="mini" id="mmta-fetch">${a('fetch', '拉取')}</button></div>
          <datalist id="mmta-model-list"></datalist>
          <div class="status" id="mmta-status"></div>
          <div class="hint" style="margin-top:8px;">${a('hint', '兼容 OpenAI /v1/chat/completions：本地模型目前支持 Ollama（http://127.0.0.1:11434/v1）；云端支持 DeepSeek、OpenAI、Moonshot 等。')}</div>
        </div>
        <div class="about-card mmt-ai-card card-2col">
          <div>
            <div class="about-section-title">${a('genTitle2', '生成')}</div>
            <div class="arow">${a('prompt', '人设提示词（{name} = 学生名）')}</div>
            <textarea id="mmta-prompt"></textarea>
          </div>
          <div>
            <div class="about-section-title" style="opacity:0;height:0;">.</div>
            <div class="arow">${a('temperature', '温度')} <span id="mmta-temp-v"></span></div>
            <input type="range" id="mmta-temp" min="0" max="1.5" step="0.1">
            <div class="arow mmt-switch-row" id="mmta-allow-card-edit-row" style="cursor:pointer;margin-top:10px;">
            <input type="checkbox" id="mmta-allow-card-edit"><span>${a('allowCardEditLabel', '允许修改默认角色卡（人设与参数）')}</span></div>
            <div class="hint" style="margin-top:2px;">${a('allowCardEditHint', '默认关闭以维持学生原作人设；开启后可自由修改任意默认角色卡的称谓、学院、语气风格、独立温度与人设。')}</div>
            <div class="row2" style="margin-top:12px;">
              <button class="mini" id="mmta-test" style="flex:1;">${a('test', '测试连接')}</button>
            </div>
          </div>
        </div>
        <div class="about-card mmt-ai-card mmt-hide" id="mmta-random-card">
          <div class="about-section-title">${a('randomCardTitle', '真实互动')}</div>
          <div class="arow mmt-switch-row" id="mmta-random-row" style="cursor:pointer;margin-top:2px;">
            <input type="checkbox" id="mmta-random-msg"><span>${a('randomMsgLabel', '像真人一样随机发消息')}</span></div>
          <div id="mmta-random-pace-wrap" class="mmt-hide" style="margin-top:8px;">
            <div class="arow">${a('randomPaceLabel', '主动发信频率')}</div>
            <select id="mmta-random-pace" class="mmta-sel">
              <option value="calm">${a('randomPaceCalm', '偶尔（3–6 分钟）')}</option>
              <option value="normal">${a('randomPaceNormal', '适中（1–3 分钟）')}</option>
              <option value="lively">${a('randomPaceLively', '活跃（35–75 秒）')}</option>
            </select>
          </div>
          <div class="hint" style="margin-top:8px;">${a('randomMsgHint', '开启后，已添加的学生会在空闲时结合自身人设与近期聊天上下文，像真人一样随机主动向老师发来消息。')}</div>
        </div>
        <div class="about-card mmt-ai-card">
          <div class="about-section-title">${a('visCard', '视觉识别')}</div>
          <div class="arow mmt-switch-row" style="cursor:pointer;">
            <input type="checkbox" id="mmta-vis-on"> ${a('visOnLabel', '自动识别图片内容（支持本地 Ollama 与多模态 API）')}</div>
          <div class="arow">${a('visBaseUrlLabel', '视觉 API 地址（可选）')}</div>
          <input type="text" id="mmta-vis-url" placeholder="http://127.0.0.1:11434/v1">
          <div class="hint">${a('visBaseUrlHint', '留空则跟随上方 API 地址；使用本地 Ollama 填 http://127.0.0.1:11434/v1 即可。')}</div>
          <div class="arow">${a('visModelLabel', '视觉模型')}</div>
          <div class="mmta-model-stack" id="mmta-vis-model-wrap">
            <select id="mmta-vis-model-sel" class="mmta-sel mmt-hide"></select>
            <input type="text" id="mmta-vis-model" placeholder="qwen2.5vl:3b">
          </div>
          <div class="hint" style="margin-top:8px;">${a('visHint', '发送图片后 AI 会自动看图再回复。首次识别需加载视觉模型（约 1 分钟内），之后很快。')}</div>
        </div>
      `;
      const firstChild = gen.firstChild;
      while (wrap.firstElementChild) {
        gen.insertBefore(wrap.firstElementChild, firstChild);
      }
    }

    const $ = (id) => document.getElementById(id);
    const enabled = $('mmta-enabled'), url = $('mmta-url'), key = $('mmta-key'),
      model = $('mmta-model'), prompt = $('mmta-prompt'), temp = $('mmta-temp'),
      tempV = $('mmta-temp-v'), status = $('mmta-status');
    if (!enabled || !url || !key || !model || !prompt || !temp || !tempV || !status) return;

    enabled.checked = S.enabled; url.value = S.baseUrl; key.value = S.apiKey;
    model.value = S.model; prompt.value = S.prompt; temp.value = S.temperature;
    tempV.textContent = Number(S.temperature).toFixed(1);
    model.setAttribute('list', 'mmta-model-list');

    enabled.onchange = () => { S.enabled = enabled.checked; save(); };
    const enabledRow = enabled.closest('.arow');
    if (enabledRow) enabledRow.addEventListener('click', (e) => { if (e.target === enabled) return; enabled.checked = !enabled.checked; enabled.dispatchEvent(new Event('change')); });
    url.onchange = () => {
      S.baseUrl = normalizeBaseUrl(url.value.trim() || DEFAULTS.baseUrl);
      url.value = S.baseUrl;
      localConnectionVerified = false;
      save();
      syncRandomMsgUI();
    };
    key.oninput = () => {
      keyInputDirty = true;
      S.apiKey = key.value.trim();
      syncRandomMsgUI();
    };
    key.onchange = async () => {
      keyInputDirty = true;
      S.apiKey = key.value.trim();
      if (S.apiKey) {
        const enc = (await window.mmtSafe.encrypt(S.apiKey)) || '';
        if (enc) {
          keyEnc = enc;
        } else {
          toast(a('safeUnavailable', '系统钥匙串加密不可用，API Key 仅在本次会话生效'), false);
        }
      } else {
        keyEnc = '';
      }
      save();
      syncRandomMsgUI();
    };
    model.onchange = () => { S.model = model.value.trim() || DEFAULTS.model; save(); syncRandomMsgUI(); };
    prompt.onchange = () => { S.prompt = prompt.value; save(); };
    temp.oninput = () => { S.temperature = Number(temp.value); tempV.textContent = S.temperature.toFixed(1); };
    temp.onchange = () => { S.temperature = Number(temp.value); tempV.textContent = S.temperature.toFixed(1); save(); };
    const allowCardChk = $('mmta-allow-card-edit');
    if (allowCardChk) {
      allowCardChk.checked = !!S.allowCardEdit;
      allowCardChk.onchange = () => { S.allowCardEdit = !!allowCardChk.checked; save(); };
      const allowCardRow = $('mmta-allow-card-edit-row');
      if (allowCardRow) {
        allowCardRow.addEventListener('click', (e) => {
          if (e.target === allowCardChk) return;
          allowCardChk.checked = !allowCardChk.checked;
          allowCardChk.dispatchEvent(new Event('change'));
        });
      }
    }
    const visOn = $('mmta-vis-on'), visUrl = $('mmta-vis-url'), visModel = $('mmta-vis-model');
    visOn.checked = S.visOn !== false;
    if (visUrl) { visUrl.value = S.visBaseUrl || ''; visUrl.onchange = () => { S.visBaseUrl = visUrl.value.trim(); save(); }; }
    visModel.value = S.visModel || '';
    visOn.onchange = () => { S.visOn = visOn.checked; save(); };
    const visRow = visOn.closest('.arow');
    if (visRow) visRow.addEventListener('click', (e) => { if (e.target === visOn) return; visOn.checked = !visOn.checked; visOn.dispatchEvent(new Event('change')); });
    visModel.onchange = () => { S.visModel = visModel.value.trim(); save(); };

    const MODEL_CUSTOM = '__custom__';
    const modelSel = $('mmta-model-sel'), visSel = $('mmta-vis-model-sel');
    const syncModelRow = (sel, input) => {
      const custom = sel.value === MODEL_CUSTOM;
      input.classList.toggle('mmt-hide', !custom);
      sel.classList.toggle('mmt-hide', !sel.options.length);
    };
    if (modelSel) modelSel.onchange = () => {
      if (modelSel.value === MODEL_CUSTOM) { syncModelRow(modelSel, model); model.focus(); return; }
      model.value = modelSel.value; model.dispatchEvent(new Event('change'));
      syncModelRow(modelSel, model);
    };
    if (visSel) visSel.onchange = () => {
      if (visSel.value === MODEL_CUSTOM) { syncModelRow(visSel, visModel); visModel.focus(); return; }
      visModel.value = visSel.value; visModel.dispatchEvent(new Event('change'));
      syncModelRow(visSel, visModel);
    };

    const fillSel = (sel, list, cur, input) => {
      if (!sel || !input) return;
      if (!list || !list.length) {
        sel.classList.add('mmt-hide');
        input.classList.remove('mmt-hide');
        return;
      }
      const opts = [];
      const seen = new Set();
      const add = (m) => {
        if (!m || seen.has(m)) return;
        seen.add(m);
        const safeM = escHtml(m);
        opts.push(`<option value="${safeM}">${safeM}</option>`);
      };
      list.filter((m) => VISION_RE.test(m)).forEach((m) => add(m));
      list.forEach((m) => add(m));
      opts.push(`<option value="${MODEL_CUSTOM}">${escHtml(a('modelCustom', '自定义模型…'))}</option>`);
      sel.innerHTML = opts.join('');
      const isKnown = !!cur && seen.has(cur);
      sel.value = isKnown ? cur : MODEL_CUSTOM;
      sel.classList.remove('mmt-hide'); // 有拉取列表时始终保留下拉框，防止回退自定义后无法选择已下载模型
      input.classList.toggle('mmt-hide', isKnown);
      if (!isKnown) input.value = cur || '';
    };
    const randomCard = $('mmta-random-card');
    const randomChk = $('mmta-random-msg');
    const randomRow = $('mmta-random-row');
    const randomPaceWrap = $('mmta-random-pace-wrap');
    const randomPaceSel = $('mmta-random-pace');
    if (randomPaceSel) {
      randomPaceSel.value = S.randomMsgPace || 'normal';
      randomPaceSel.onchange = () => {
        S.randomMsgPace = randomPaceSel.value || 'normal';
        save();
        if (S.randomMsgEnabled && isRandomMsgEligible()) scheduleNextRandomMsg();
      };
    }
    syncRandomMsgUI = () => {
      const eligible = isRandomMsgEligible();
      if (randomCard) randomCard.classList.toggle('mmt-hide', !eligible);
      if (randomChk) randomChk.checked = Boolean(eligible && S.randomMsgEnabled);
      if (randomPaceWrap) randomPaceWrap.classList.toggle('mmt-hide', !(eligible && S.randomMsgEnabled));
      if (eligible && S.randomMsgEnabled) {
        if (!randomMsgTimer) scheduleNextRandomMsg();
      } else {
        stopRandomScheduler();
      }
    };
    const handleRandomToggleAttempt = (wantOn) => {
      if (!wantOn) {
        S.randomMsgEnabled = false;
        if (randomChk) randomChk.checked = false;
        save();
        syncRandomMsgUI();
        return;
      }
      // 开启前必须先弹出“可能会造成额外的token消耗”确认提示，未确认前保持关闭
      if (randomChk) randomChk.checked = false;
      openRandomMsgConfirmModal(() => {
        S.randomMsgEnabled = true;
        try {
          if (localStorage.getItem('mmt_demo_mode_v1') === '1') {
            if (window.mmtFeatures && typeof window.mmtFeatures.setDemoMode === 'function') {
              window.mmtFeatures.setDemoMode(false, { silent: true });
            } else {
              localStorage.setItem('mmt_demo_mode_v1', '0');
            }
          }
        } catch {}
        save();
        syncRandomMsgUI();
      }, () => {
        S.randomMsgEnabled = false;
        if (randomChk) randomChk.checked = false;
        syncRandomMsgUI();
      });
    };
    if (randomChk) {
      randomChk.onchange = () => handleRandomToggleAttempt(randomChk.checked);
    }
    if (randomRow && randomChk) {
      randomRow.addEventListener('click', (e) => {
        if (e.target === randomChk) return;
        e.preventDefault();
        handleRandomToggleAttempt(!S.randomMsgEnabled);
      });
    }
    syncRandomMsgUI();

    const setModelOptions = (list) => {
      detectedLocalModels = Array.isArray(list) ? list.slice() : [];
      if (detectedLocalModels.some((m) => m && !isEmbeddingModel(m))) {
        localConnectionVerified = true;
      }
      const dl = $('mmta-model-list');
      if (dl) dl.innerHTML = (list || []).map((m) => `<option value="${escHtml(m)}"></option>`).join('');
      fillSel($('mmta-model-sel'), list, model ? (S.model || model.value.trim()) : '', model);
      const visCur = S.visModel || (visModel ? visModel.value.trim() : '') || (Array.isArray(list) && list.includes('qwen2.5vl:3b') ? 'qwen2.5vl:3b' : '');
      fillSel($('mmta-vis-model-sel'), list, visCur, visModel);
      if (model && S.model && list && list.includes(S.model)) model.value = S.model;
      syncRandomMsgUI();
    };
    aiRefreshModelUI = setModelOptions;
    aiSetStatus = (msg) => { if (status) status.textContent = msg; };

    const syncInputsNow = () => {
      S.baseUrl = normalizeBaseUrl(url.value.trim() || DEFAULTS.baseUrl);
      url.value = S.baseUrl;
      if (!model.classList.contains('mmt-hide') && model.value.trim()) S.model = model.value.trim();
      else if (modelSel && !modelSel.classList.contains('mmt-hide') && modelSel.value && modelSel.value !== MODEL_CUSTOM) S.model = modelSel.value;
      save();
    };

    const setCustomPersona = (studentId, personaPrompt) => {
      if (studentId == null) return false;
      const map = loadPersonas();
      const clean = String(personaPrompt || '').trim();
      if (clean) map[String(studentId)] = clean;
      else delete map[String(studentId)];
      savePersonas(map);
      return true;
    };
    const useLocalDeviceModel = (modelId) => {
      S.baseUrl = 'local://device';
      if (modelId) S.model = String(modelId).trim();
      localConnectionVerified = true;
      save();
      if (url) url.value = S.baseUrl;
      if (model && modelId) model.value = S.model;
      syncRandomMsgUI();
      return true;
    };
    const presetLocalBtn = $('mmta-preset-local');
    if (presetLocalBtn) {
      presetLocalBtn.onclick = async () => {
        useLocalDeviceModel(S.model);
        try {
          const list = await listModels();
          if (list.length) setModelOptions(list);
          status.textContent = list.length ? `${list.length} local GGUF models` : 'local://device 已选中，请打开模型中心下载或导入 GGUF';
        } catch {}
      };
    }
    const presetHubBtn = $('mmta-preset-modelhub');
    if (presetHubBtn) {
      presetHubBtn.onclick = () => {
        if (window.mmtAgentUI && typeof window.mmtAgentUI.openModelHub === 'function') {
          window.mmtAgentUI.openModelHub();
        }
      };
    }
    if (window.mmtAi) {
      window.mmtAi.setCustomPersona = setCustomPersona;
      window.mmtAi.useLocalDeviceModel = useLocalDeviceModel;
    }

    $('mmta-fetch').onclick = async () => {
      syncInputsNow();
      if (isOllamaEndpoint(S.baseUrl)) {
        await openOllamaFetchModal(setModelOptions, status);
        return;
      }
      status.textContent = '…';
      try {
        const list = await listModels();
        setModelOptions(list);
        status.textContent = `${list.length} models`;
      } catch (e) { status.textContent = String(e.message || e).slice(0, 120); }
    };
    $('mmta-test').onclick = async () => {
      syncInputsNow();
      status.textContent = '…';
      try {
        const reply = await chatCompletion([
          { role: 'system', content: "You are a helpful assistant. Reply in the user's language, one short sentence." },
          { role: 'user', content: '你好，请用一句话回应。' },
        ], 0.7);
        status.textContent = a('ok', '连接成功：') + reply;
        localConnectionVerified = true;
        syncRandomMsgUI();
      } catch (e) { status.textContent = a('fail', 'AI 回复失败：') + String(e.message || e).slice(0, 120); }
    };

    // 接入页面的分区导航：打开 AI 对话时刷新本地模型列表
    let navTries = 0;
    const patchNav = () => {
      if (typeof window.openMoreSection !== 'function' || window.openMoreSection.__mmtAiNav) return;
      const orig = window.openMoreSection;
      window.openMoreSection = function (name) {
        orig.apply(this, arguments);
        if (name === 'general') {
          syncRandomMsgUI();
          (async () => {
            try {
              const list = await listModels();
              if (!list.length && isOllamaEndpoint(S.baseUrl)) {
                localConnectionVerified = false;
                setModelOptions([]);
                status.textContent = a('ollamaNoModel', '已连上本机 Ollama，但尚未下载模型（请运行 ollama pull qwen2.5:7b 或 qwen2.5:1.5b）');
                return;
              }
              const switched = syncLocalOllamaModel(list, false);
              setModelOptions(list);
              if (!switched && isOllamaEndpoint(S.baseUrl) && !status.textContent) {
                status.textContent = `${list.length} models`;
              }
            } catch {
              if (isOllamaEndpoint(S.baseUrl)) {
                localConnectionVerified = false;
                detectedLocalModels = [];
                syncRandomMsgUI();
              }
            }
          })();
        }
      };
      window.openMoreSection.__mmtAiNav = true;
    };
    patchNav();
    if (!(window.openMoreSection && window.openMoreSection.__mmtAiNav)) {
      const navTimer = setInterval(() => {
        patchNav();
        if ((window.openMoreSection && window.openMoreSection.__mmtAiNav) || ++navTries > 15) clearInterval(navTimer);
      }, 300);
    }

    // 启动静默探测：若配置为本机 Ollama 且默认模型未安装，自动切换为已下载的本地模型（冷启动拉起时延迟复查一次）
    if (isOllamaEndpoint(S.baseUrl)) {
      const probeLocalModels = () => listModels().then((list) => {
        if (list && list.length) {
          syncLocalOllamaModel(list, false);
          setModelOptions(list);
          return true;
        }
        return false;
      }).catch(() => false);
      probeLocalModels().then((ok) => {
        if (!ok) setTimeout(probeLocalModels, 4500);
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildUI);
  else buildUI();

  window.mmtAi = {
    generate,
    settings: S,
    chatCompletionRich,
    extractThinkingAndText,
    isThinkingCapableModel,
    describeImage: (url, customPrompt) => describeImage(url, customPrompt),
    visionState: () => ({ visOn: S.visOn, visModel: S.visModel, visBaseUrl: S.visBaseUrl }),
    resolvePersonaBase,
    resolvePersonaExtra,
    resolveCardOverrides,
    setAllowCardEdit: (flag) => {
      S.allowCardEdit = !!flag;
      save();
      const chk = typeof document !== 'undefined' && document.getElementById('mmta-allow-card-edit');
      if (chk) chk.checked = !!S.allowCardEdit;
      return S.allowCardEdit;
    },
    setCustomPersona: (studentId, personaPrompt) => {
      if (studentId == null) return false;
      const map = loadPersonas();
      const clean = String(personaPrompt || '').trim();
      if (clean) map[String(studentId)] = clean;
      else delete map[String(studentId)];
      savePersonas(map);
      return true;
    },
    useLocalDeviceModel: (modelId) => {
      S.baseUrl = 'local://device';
      if (modelId) S.model = String(modelId).trim();
      localConnectionVerified = true;
      save();
      try {
        const urlEl = document.getElementById('mmta-url');
        const mdlEl = document.getElementById('mmta-model');
        if (urlEl) urlEl.value = S.baseUrl;
        if (mdlEl && S.model) mdlEl.value = S.model;
      } catch {}
      syncRandomMsgUI();
      return true;
    },
    buildMessages,
    openPersonaModal,
    openOllamaFetchModal,
    listModels,
    normalizeBaseUrl,
    isLocalDeviceEndpoint,
    pickBestLocalChatModel,
    isRandomMsgEligible,
    buildProactiveMessages,
    triggerRandomMessage,
    syncRandomMsgUI: () => syncRandomMsgUI(),
  };
})();
