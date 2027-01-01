<div align="center">

# MomoTalk · 桃信（跨平台全能版）

**《蔚蓝档案》桃信多端应用 — AI 角色对话 · 拟真主动发信 · 3D 咖啡厅 · 内置 Ollama 镜像配置 · 视觉识图 · 四引擎克隆语音 · 浅/深色模式**

**Blue Archive MomoTalk — Cross-Platform App (Windows / macOS / Android / Web)**

[![Online Demo](https://img.shields.io/badge/Live%20Demo-forjiang.github.io%2FMomoTalk-f08a9c?style=flat-square)](https://forjiang.github.io/MomoTalk/)
[![Releases](https://img.shields.io/github/v/release/ForJiang/MomoTalk?style=flat-square&color=d46880)](https://github.com/ForJiang/MomoTalk/releases)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg?style=flat-square)](./LICENSE)

**在线免安装体验（Web 版，默认开启 Demo 模式）**：[https://forjiang.github.io/MomoTalk/](https://forjiang.github.io/MomoTalk/)

</div>

---

English version at the bottom: [English](#english)

## ✨ 核心特性

### 1. 完整桃信创作与对话体验
- **全学生库 & 多形态会话**：支持搜索并添加全量学生与换装形态，同一学生支持创建多个独立会话，支持消息编辑、拆分、合并、上移/下移、表情差分、回复选项框、好感故事框、旁白 1/2。
- **自定义学生专属入口**：在 **更多 → 添加自定义学生** 中上传头像、创建并管理自定义角色，自动分配唯一编号并同步到聊天列表。
- **动画播放与聊天长图**：支持消息回放动画与一键导出高清聊天长图；可在 **更多 → 消息播放** 精细调节打字动画时长（700ms–2000ms）并实时预览。
- **Demo 创作模式**：网页版首次访问默认启用 Demo 模式（自动准备示例学生与演示对话），支持手动切换老师/学生身份扮演双方进行创作与回放；随时可在 **更多** 中一键切换回 AI 模式。

### 2. AI 自动回复、拟真主动发信、原作人设与长期记忆
- **本地模型与云端 API 双支持**：
  - **本地 Ollama 一键检测与国内外双源安装（Windows / macOS）**：点击 **更多 → AI 对话 → 连接 → 拉取** 弹出引导窗口，自动检测本机是否已安装 Ollama 与现有本地模型：
    - 已有本地模型时：自动默认选用已有模型并一键切换；
    - 未安装 Ollama 或尚无模型时：支持填写自定义模型名（留空默认 `qwen2.5:7b`），内置**中国大陆镜像加速开关**（默认启用 `gh-proxy` 安装镜像与 27 项 ModelScope GGUF 模型映射，亦可自由切换 Ollama 官方源），校验模型存在后自动安装、拉取并配置本地聊天。
  - **云端 API 兼容**：支持 DeepSeek、OpenAI、Moonshot、OpenRouter 等任意 OpenAI `/v1/chat/completions` 兼容接口；API Key 经系统钥匙串 / Android Keystore / WebCrypto 非提取 AES-GCM 加密持久化，不以明文落盘。
  - > **说明**：本地模型对话功能安卓版本暂时无法使用。Android 端请在 **AI 对话 → 连接** 中填写云端 OpenAI 兼容 API。
- **31 套原作人设 & 对话内实时补充设定**：内置 31 条核心学生与形态（28 名基础角色 + 3 种换装/特殊形态）的原作性格与口癖自动匹配；在任意聊天展开栏点击 **「学生人设」** 可随时编辑基础人设与补充当前情境设定，即时注入对话上下文，避免角色出戏。
- **拟真随机主动发信**：在 **AI 对话 → 真实互动** 中（添加学生且模型就绪后可见）开启「像真人一样随机发消息」，开启前弹出额外 Token 消耗确认提示；支持 3 档频率（偶尔 / 适中 / 活跃）、7 时段生活感引导、单学生连续 2 条未回防刷屏与未读角标提醒。
- **图片识别与长期记忆**：发送本地图片/粘贴/拖拽图片后，AI 可先看图再回复（支持本地 `qwen2.5vl:3b` 或独立云端视觉模型）；长对话保留最近 24 条并自动滚动总结更早内容（每次增量合并至多 1,200 字），可在「学生人设」弹窗随时查看或一键清除。

### 3. 轻量化 3D Schale 咖啡厅（Desktop / Web）

咖啡厅默认关闭。在 **更多 → AI 与扩展 → 咖啡厅** 中打开「启用咖啡厅」，即可从底部导航或聊天菜单进入。关闭后保留已有模型和布置。
- **开箱即用与外置资源包挂载**：内置零二进制程序化基础家具试玩场景；支持在桌面端挂载本地 `BA/models` / `BA/models-v2`（Meshopt 压缩）模型包或直接导入 `.glb` 模型，Web 端支持 `FileSystemDirectoryHandle` 本地文件夹直读与远程 HTTP 模型包。
- **分屏互动与语音/聊天联动**：支持单独浏览、编辑拖拽放置与与聊天页并排分屏（展开栏点击 **「去咖啡厅见TA」**）；支持 8 向 A* 寻路、专属家具双人联动、聊天新气泡同步头顶展示以及随语音合成触发的 8Hz 嘴型同步。

### 4. 四引擎角色语音朗读与变声
- 在 **更多 → 语音设置** 中支持四种引擎无缝切换，支持自动朗读最新学生消息（新消息到来时自动中断前段语音，避免重叠堆积）、0.5x–2.0x 语速与单句试听：
  1. **系统 TTS**（默认开箱可用，按学生自动分配差异化音色与音高）
  2. **VoiceStudio**（按角色名自动匹配或自动注册克隆音色）
  3. **GPT-SoVITS**（支持为每位学生配置独立参考音频与提示文本）
  4. **RVC 变声后处理**（支持为每位学生绑定独立 `.pth` 音色模型与变调）

### 5. 跨平台外观、多语言与数据安全
- **浅色 / 深色模式同步**：支持顶栏快捷按钮与 **更多 → 外观与语言 → 外观模式** 一键切换，采用中性深灰配色方案（优化 iPhone OLED / 原彩显示防偏绿），同步适配 Windows、macOS、Android 原生状态栏/导航栏与 Web 端。
- **四语界面**：支持 **简体中文 / 繁體中文 / English / 日本語**，学生名称同步切换官方译名。
- **隐私本地化与统一 v5 全量备份**：所有聊天记录、头像与配置均保存在本地设备，不收集不上传；桌面与 Web 端全量备份均输出统一 v5 JSON（含 `mmtWebStorage` 扩展人设、音色与咖啡厅状态），支持直接拖拽导入恢复。

---

## 📦 下载与安装

前往 [GitHub Releases](https://github.com/ForJiang/MomoTalk/releases) 下载对应平台安装包：

| 平台 | 发行包 | 说明 |
| :--- | :--- | :--- |
| **Windows (x64)** | `MomoTalk-*-windows-x64.exe` | Windows 10/11 安装程序，内置 Ollama PowerShell 安装命令 |
| **macOS (Apple Silicon)** | `MomoTalk-*-arm64.dmg` | macOS arm64 安装镜像，内置 Ollama Shell 安装命令 |
| **Linux (x64)** | `MomoTalk-*-linux-x64.AppImage` | Linux AppImage 便携版（适配 Wayland / KDE / GNOME），内置 Ollama Shell 安装命令 |
| **Android** | `MomoTalk-*-android.apk` | 原生 WebView 封装版（支持系统 TTS、深浅色状态栏；本地模型暂不可用，支持云端 API） |
| **Web 纯网页版** | `MomoTalk-*-web.zip` | 静态部署包（附零依赖可选 `server.js` 本地无 CORS 代理），或直接访问 [在线版](https://forjiang.github.io/MomoTalk/) |

> **macOS 首次打开提示说明**：未公证的 `.dmg` 拖入 `/Applications` 后，若系统提示「已损坏」或「无法验证开发者」，请在终端执行一次：
> ```bash
> xattr -cr /Applications/MomoTalk.app
> ```

---

## 🤖 本地 Ollama 快速配置

1. **推荐（桌面端应用内一键配置）**：打开 MomoTalk → **更多 → AI 对话 → 连接**，保持 `http://127.0.0.1:11434/v1`（API Key 留空），点击 **「拉取」** 按弹窗引导即可自动检测现有模型，或一键安装 Ollama 并拉取指定模型（留空默认 `qwen2.5:7b`；国内网络可保持勾选「国内镜像加速」）。
2. **应用内置的官方安装命令**：
   - **Windows (PowerShell)**：
     ```powershell
     irm https://ollama.com/install.ps1 | iex
     ```
   - **macOS (Terminal)**：
     ```bash
     curl -fsSL https://ollama.com/install.sh | sh
     ```
3. **常用模型推荐**：
   ```bash
   ollama pull qwen2.5:7b    # 默认推荐聊天模型
   ollama pull qwen2.5:1.5b  # 低显存/轻量化聊天模型
   ollama pull qwen2.5vl:3b  # 本地图片识别视觉模型（可选）
   ```

> **提示**：本地模型对话功能安卓版本暂时无法使用。

---

## 🛠 从源码运行与构建

```bash
git clone https://github.com/ForJiang/MomoTalk.git
cd MomoTalk
npm install              # 国内网络可选: export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
npm test                 # 运行 Node 单元测试与回归测试
npm run test:e2e         # 运行 CDP 行为与 3D 咖啡厅压测测试（需本机浏览器与外部 Web/模型包）
npm run bench            # 运行本地性能基准与 15% 门禁比对
npm run selftest         # 启动 Electron 自测模式
npm run sync:web         # 同步扩展与资源至同级 Web/ 目录（另支持 sync:android / sync:pages / sync:check）
npm start                # 启动桌面开发预览
npm run dist:win         # 构建 Windows x64 NSIS 安装程序
npm run dist:mac         # 构建 macOS arm64 DMG
npm run dist:linux       # 构建 Linux x64 AppImage & 解包版
node web/build-pages.js _web_dist  # 构建纯网页静态产物
```

---

## 📁 目录结构

```text
├── main.js               # Electron 主进程（本地令牌静态服务、CSP、safeStorage、Ollama 编排、咖啡厅宿主 IPC）
├── preload.js            # 渲染进程安全桥接（7 组 contextBridge API）
├── core/                 # 无头共享核心（brand-manifest / cafe-pack / ollama-catalog / SSRF+DNS proxy）
├── mmt-locale.js         # 四语词典、浅/深色 OLED 主题引擎、#99 测试角色过滤、__mmtChatState 状态适配、品牌注入
├── ai-extension.js       # AI 自动回复、31 套原作人设与补充设定、识图、长期记忆、随机主动发信、Ollama 弹窗
├── voice-extension.js    # 四引擎语音系统（系统 TTS / VoiceStudio / GPT-SoVITS / RVC）与口型状态广播
├── mmt-features.js       # 特性扩展（部署指南浮层、Demo 模式、自定义我的头像、分组赞助弹窗、展开瓷贴、备份恢复兼容）
├── cafe-extension.js     # 3D 咖啡厅宿主桥接（底栏/瓷贴入口、分屏布局、postMessage 校验与语音/气泡联动）
├── web/                  # 纯网页版桥接与静态站点打包（web-bridge.js / web-post.js / build-pages.js）
├── scripts/              # 多端同步与 SHA-256 零漂移校验（sync-targets.js）
├── tools/bench/          # 无头 CDP 性能基准与基线门禁工具
├── tests/                # Node 单元测试、安全与缺陷回归、CDP 咖啡厅测试套件
├── www/                  # 上游 MomoTalk 前端界面资源（含自定义学生与增量渲染补丁）及 www/cafe/ 3D 前端
└── build/                # 应用图标、作者/贡献者资源与 PDF 部署指南
```

---

## 👥 开发者与致谢

- **主要开发者**：[ForJiang](https://forjiang.github.io)
- **贡献者**：[星野白夜](https://hoshinoshiroya.uk)（[GitHub](https://github.com/hoshinohatsuka)）
- **网页版原作**：[zakosensei/MomoTalk](https://github.com/zakosensei/MomoTalk)（详见 [NOTICE.md](./NOTICE.md)）
- **开源协议**：本项目新增代码以 [GPL-3.0-or-later](./LICENSE) 协议发布。《蔚蓝档案》相关素材版权归 NEXON Games / Yostar 所有，本项目为非商业同人作品，与官方无关。

---

## English

**MomoTalk** brings Blue Archive's MomoTalk messaging studio to **Windows, macOS, Android, and Web** with built-in AI roleplay, realistic proactive messaging, lightweight 3D Schale Cafe, local Ollama automation (with China mirror support), vision understanding, four-engine voice cloning, and synchronized Light/Dark mode.

- **Try Online (Web, Demo Mode enabled by default)**: https://forjiang.github.io/MomoTalk/
- **Downloads**: Grab installers and packages for Windows (`x64 .exe`), macOS (`arm64 .dmg`), Android (`.apk`), and Web (`.zip`) from [Releases](https://github.com/ForJiang/MomoTalk/releases).

### Highlights
- **One-Click Local Ollama Setup (Windows & macOS)**: Click **Fetch** under **More → AI chat → Connection** to auto-detect Ollama and existing local models, verify a model name against ModelScope / Ollama's registry (defaults to `qwen2.5:7b`), install Ollama using official OS commands or optional China `gh-proxy` mirrors, pull the model, and auto-configure local chat.
  - *Note: Local model chat is currently unavailable on Android. Android users can connect any cloud OpenAI-compatible API (DeepSeek, OpenAI, Moonshot, etc.).*
- **31 Canon Personas, Proactive Messaging, Vision & Long-Term Memory**: 31 built-in personas (28 students + 3 alternate forms), per-chat persona & supplemental context editor inside every chat's expanded tile bar, realistic random proactive messaging with token-usage confirmation, vision recognition (`qwen2.5vl:3b` or cloud multimodal API), and automatic rolling long-term memory summarization.
- **Lightweight 3D Schale Cafe (Desktop & Web)**: Built-in procedural starter furniture, external `BA/models` / `BA/models-v2` Meshopt GLB pack loading (or Web `FileSystemDirectoryHandle`), split-screen chat integration, 8-direction A* student AI, and 8Hz voice lip-sync.
- **4-Engine Voice Synthesis**: System TTS, VoiceStudio, GPT-SoVITS, and RVC voice conversion under **More → Voice**.
- **Organized Settings & Privacy First**: Clean Light/Dark theme tuned for OLED screens, 4 languages (`简体中文`, `繁體中文`, `English`, `日本語`), unified v5 JSON full backup & drag-drop restore, OS keychain / Android Keystore / non-extractable WebCrypto AES-GCM API key encryption, SSRF/DNS-rebinding proxy guards, and CSP headers.

### Build from Source
```bash
git clone https://github.com/ForJiang/MomoTalk.git
cd MomoTalk
npm install
npm test
npm run dist:win   # or: npm run dist:mac
```

Licensed under [GPL-3.0-or-later](./LICENSE). Built upon [zakosensei/MomoTalk](https://github.com/zakosensei/MomoTalk). Non-commercial fan project; Blue Archive assets belong to NEXON Games / Yostar.
