<div align="center">

# MomoTalk Desktop

**《蔚蓝档案》桃信桌面版 — AI 聊天 · 图片识别 · 角色克隆语音**

**Blue Archive MomoTalk Desktop — AI Chat · Image Recognition · Voice Cloning**

ForJiang · GPL-3.0

</div>

---

English intro at the bottom: [English](#english)

将网页版 MomoTalk(桃信)打造为开箱即用的跨平台桌面应用（macOS / Windows）,并加入完整的本地 AI 能力:

- **AI 自动回复** — 本地模型目前暂仅支持 Ollama（默认 `qwen2.5:7b`，也兼容已拉取的 `qwen2.5:1.5b` 等），同时兼容 DeepSeek / OpenAI 等云端 API，模型下拉直选
- **原作人设** — 30 余位核心学生内置贴合原作的性格与口癖(星野的大叔腔、白子的沉默、未花的"诶嘿嘿☆"……),自动匹配无需配置;支持每学生自定义人设与长期记忆
- **图片识别** — 发送图片,AI 会先"看图"再回复(支持本地视觉模型 qwen2.5vl:3b 或独立的视觉 API 端点)
- **角色克隆语音** — 四引擎:系统 TTS / VoiceStudio / GPT-SoVITS / RVC 变声;每位学生自动分配不同音色与音高,RVC 引擎下可为每位学生分配不同音色模型
- **四语界面** — 简体中文 / 繁體中文 / English / 日本語,学生名字同步官方译名
- **桌面体验** — 图片收发(按钮/粘贴/拖拽)、AI 回复配图、聊天长图导出、备份(自选位置)、四语、窗口置顶……支持本地推理,数据不出本机

免安装立即体验网页版：https://forjiang.github.io/MomoTalk

## 安装

| 平台 | 安装包 | 部署脚本 |
|---|---|---|
| macOS(Apple Silicon) | `MomoTalk-*-arm64.dmg` | `setup-momotalk.command` |
| Windows 10/11 x64 | `MomoTalk-*-windows-x64.exe` | `setup-momotalk.bat` |

从 [Releases](https://github.com/ForJiang/MomoTalk/releases) 下载对应安装包与部署脚本。部署指南见应用内自带指南（菜单 文件 → 新电脑部署指南 / 更多 → 教程 / `build/docs/deploy-guide.pdf`）。

> **macOS 首次打开提示说明**：未配置 Apple 开发者证书公证的 `.dmg` 安装后，若首次打开提示“已损坏”或“无法验证开发者”，请在拖入 `/Applications` 后在终端执行一次 `xattr -cr /Applications/MomoTalk.app` 再打开。

### 本地模型安装（目前暂仅支持 Ollama）

1. 前往 Ollama 官网下载并安装：<https://ollama.com/download>（Windows 也可在 PowerShell 运行 `winget install Ollama.Ollama`），安装后启动并保持后台运行。
2. 在终端远程拉取模型：
   ```bash
   ollama pull qwen2.5:7b    # 默认推荐聊天模型
   ollama pull qwen2.5:1.5b  # 轻量聊天模型（低内存/显存设备推荐）
   ollama pull qwen2.5vl:3b  # 图片识别视觉模型（可选）
   ollama list               # 查看已下载模型
   ```
3. 打开 MomoTalk → 更多 → 通用设置 → 连接，保持 `http://127.0.0.1:11434/v1`（API Key 留空），点「拉取」或「测试」即可对话。

也可配合 Release 附带的部署脚本使用:

- `setup-momotalk.command` / `.bat` — 新电脑一键部署(Ollama + 模型 + 语音服务)
- `make-migration-pack.command` / `.bat` — 在旧电脑生成迁移包,离线搬运全部模型与配置

## 从源码构建

```bash
git clone https://github.com/ForJiang/MomoTalk.git
cd MomoTalk
npm install          # 国内网络建议: export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
npm test             # 运行单元测试（node --test）
npm run dist         # 产出 dist/MomoTalk-*.dmg
```

## 目录结构

```
├── main.js              # Electron 主进程(本地服务/窗口/菜单/自检)
├── preload.js           # 安全桥接(语音代理/加密/图片/Shell)
├── mmt-locale.js        # 四语词典 + T() 接管 + 学生名本地化
├── voice-extension.js   # 四引擎语音(系统/VoiceStudio/GPT-SoVITS/RVC)
├── ai-extension.js      # AI 自动回复(人设库/图片识别/长期记忆)
├── mmt-features.js      # 桌面特性扩展(部署指南/Demo 模式/我的头像/瓷贴)
├── tests/               # Node 单元测试
├── www/                 # 界面快照(见 NOTICE)
└── build/               # 图标与部署指南 PDF
```

## 许可证与致谢

- 本项目新增代码以 [GPL-3.0-or-later](./LICENSE) 发布
- 基于 [zakosensei/MomoTalk](https://github.com/zakosensei/MomoTalk) 构建 —— 见 [NOTICE.md](./NOTICE.md)
- 《蔚蓝档案》相关素材版权归 NEXON Games / Yostar 所有,本项目为非商业同人作品,与官方无关

<div align="center">

**ForJiang** · [forjiang.github.io](https://forjiang.github.io)

</div>

---

## English

**MomoTalk Desktop** turns the web MomoTalk (桃信) into a ready-to-use cross-platform desktop app (macOS / Windows) with full local or cloud AI:

- **AI auto-reply** — local chat currently supports Ollama (default `qwen2.5:7b`, auto-detects installed local models such as `qwen2.5:1.5b`), plus cloud OpenAI / DeepSeek compatible APIs, with a model dropdown
- **Canon personas** — 30+ core students with personalities and speech quirks matching the original (Hoshino's uncle tone, Shiroko's silence, Mika's "えへへ☆"…), matched automatically; per-student custom personas and long-term memory
- **Image recognition** — send an image and the AI "looks" before replying (via local vision model `qwen2.5vl:3b` or a dedicated vision API endpoint)
- **Character voice cloning** — four engines: system TTS / VoiceStudio / GPT-SoVITS / RVC; each student gets an auto-assigned voice and pitch, and under the RVC engine a per-student voice model
- **4-language UI** — 简体中文 / 繁體中文 / English / 日本語, student names following official translations
- **Desktop experience** — image send/receive (button / paste / drag), AI reply images, long-screenshot export, backups to a folder you choose, always-on-top… all inference can run locally so data stays on your machine

### Install

Download the installer and deployment scripts for your OS from [Releases](https://github.com/ForJiang/MomoTalk/releases). First-time setup is also documented in **More → Tutorials** inside the app and in the deployment guide (`File → Deployment Guide` / `build/docs/deploy-guide.pdf`):

> **macOS Gatekeeper note**: If an unsigned macOS build shows "damaged" or "cannot be verified" on first launch after moving `MomoTalk.app` to `/Applications`, run `xattr -cr /Applications/MomoTalk.app` once in Terminal and reopen it.

#### Local Model Setup (Ollama)

1. Download and install Ollama from <https://ollama.com/download> (or on Windows run `winget install Ollama.Ollama`), and keep it running in the background.
2. Pull models from a terminal:
   ```bash
   ollama pull qwen2.5:7b    # recommended default chat model
   ollama pull qwen2.5:1.5b  # lightweight chat model
   ollama pull qwen2.5vl:3b  # optional vision model
   ollama list
   ```
3. In MomoTalk, open **More → General → Connection**, keep `http://127.0.0.1:11434/v1` (API Key empty), and click **Fetch** / **Test**.

Release helper scripts:

- `setup-momotalk.command` / `.bat` — one-click setup on a new machine (Ollama + models + voice services)
- `make-migration-pack.command` / `.bat` — build a migration pack on the old machine to move all models and settings offline

### Build from source

```bash
git clone https://github.com/ForJiang/MomoTalk.git
cd MomoTalk
npm install
npm test        # run unit tests (node --test)
npm run dist    # produces dist/MomoTalk-*.dmg
```

### License & credits

- New code in this project is released under [GPL-3.0-or-later](./LICENSE)
- Built on [zakosensei/MomoTalk](https://github.com/zakosensei/MomoTalk) — see [NOTICE.md](./NOTICE.md)
- Blue Archive names and assets are © NEXON Games / Yostar; this is an unaffiliated, non-commercial fan project

**ForJiang** · [forjiang.github.io](https://forjiang.github.io)
