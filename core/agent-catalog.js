/*!
 * ForJiang · MomoTalk Agent Model Catalog & Mirror Resolver
 * Browser + Node UMD pure module (GPL-3.0-or-later, clean-room implementation)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MmtAgentCatalog = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIRROR_SOURCES = Object.freeze([
    { id: 'modelscope', label: 'ModelScope (魔搭社区 · 国内高速)', labelEn: 'ModelScope (China Mirror)' },
    { id: 'hf-mirror', label: 'HF-Mirror (hf-mirror.com)', labelEn: 'HF-Mirror (hf-mirror.com)' },
    { id: 'huggingface', label: 'HuggingFace (huggingface.co)', labelEn: 'HuggingFace Official' },
  ]);

  /**
   * Curated mobile & desktop open-weight model catalog.
   * Phase 1 models run on-device via llama.cpp (Android/iOS) or Ollama (Desktop).
   * Phase 2-4 entries declare upcoming runtime targets transparently.
   */
  const MODEL_CATALOG = Object.freeze([
    {
      id: 'qwen2.5-0.5b-instruct-q4',
      name: 'Qwen2.5-0.5B-Instruct (Q4_K_M)',
      family: 'Qwen2.5',
      category: 'llm',
      phase: 1,
      quant: 'Q4_K_M',
      sizeMB: 410,
      minRamGB: 4,
      ramTier: '4gb',
      format: 'gguf',
      sha256: '',
      hfRepo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
      hfFile: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
      modelscopeRepo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
      modelscopeFile: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
      license: 'Apache-2.0',
      description: '超轻量极速对话模型，适合 4GB 内存手机或快速日常闲聊/短译。',
      capabilities: ['chat', 'writing_aid', 'translate'],
    },
    {
      id: 'qwen2.5-1.5b-instruct-q4',
      name: 'Qwen2.5-1.5B-Instruct (Q4_K_M)',
      family: 'Qwen2.5',
      category: 'llm',
      phase: 1,
      quant: 'Q4_K_M',
      sizeMB: 1080,
      minRamGB: 4,
      ramTier: '4gb',
      format: 'gguf',
      sha256: '',
      hfRepo: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
      hfFile: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
      modelscopeRepo: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
      modelscopeFile: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
      license: 'Apache-2.0',
      description: '移动端甜点级主力模型：中英日多语稳健，兼顾角色扮演与写作/反诈分析。',
      capabilities: ['chat', 'writing_aid', 'translate', 'scam_detector', 'custom_ai_persona'],
    },
    {
      id: 'qwen2.5-coder-1.5b-q4',
      name: 'Qwen2.5-Coder-1.5B-Instruct (Q4_K_M)',
      family: 'Qwen2.5-Coder',
      category: 'code',
      phase: 1,
      quant: 'Q4_K_M',
      sizeMB: 1080,
      minRamGB: 4,
      ramTier: '4gb',
      format: 'gguf',
      sha256: '',
      hfRepo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
      hfFile: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
      modelscopeRepo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
      modelscopeFile: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
      license: 'Apache-2.0',
      description: '专精 HTML/CSS/JS/Python 代码生成与纠错，适配 CodeCanvas 沙盒预览。',
      capabilities: ['code_sandbox', 'chat'],
    },
    {
      id: 'qwen2.5-3b-instruct-q4',
      name: 'Qwen2.5-3B-Instruct (Q4_K_M)',
      family: 'Qwen2.5',
      category: 'llm',
      phase: 1,
      quant: 'Q4_K_M',
      sizeMB: 2050,
      minRamGB: 6,
      ramTier: '6gb',
      format: 'gguf',
      sha256: '',
      hfRepo: 'Qwen/Qwen2.5-3B-Instruct-GGUF',
      hfFile: 'qwen2.5-3b-instruct-q4_k_m.gguf',
      modelscopeRepo: 'Qwen/Qwen2.5-3B-Instruct-GGUF',
      modelscopeFile: 'qwen2.5-3b-instruct-q4_k_m.gguf',
      license: 'Apache-2.0',
      description: '6GB+ 手机均衡旗舰：工具调用遵循率高，写作与长上下文稳定。',
      capabilities: ['chat', 'writing_aid', 'translate', 'scam_detector', 'code_sandbox', 'custom_ai_persona'],
    },
    {
      id: 'gemma-2-2b-it-q4',
      name: 'Gemma-2-2B-IT (Q4_K_M)',
      family: 'Gemma-2',
      category: 'translate',
      phase: 1,
      quant: 'Q4_K_M',
      sizeMB: 1630,
      minRamGB: 6,
      ramTier: '6gb',
      format: 'gguf',
      sha256: '',
      hfRepo: 'bartowski/gemma-2-2b-it-GGUF',
      hfFile: 'gemma-2-2b-it-Q4_K_M.gguf',
      modelscopeRepo: 'LLM-Research/gemma-2-2b-it-GGUF',
      modelscopeFile: 'gemma-2-2b-it-Q4_K_M.gguf',
      license: 'Gemma-Terms',
      description: '英/日/欧多语翻译与日常对话表现细腻。',
      capabilities: ['chat', 'translate', 'writing_aid'],
    },
    {
      id: 'qwen2.5-vl-3b-q4',
      name: 'Qwen2.5-VL-3B-Instruct (Q4_K_M)',
      family: 'Qwen2.5-VL',
      category: 'vlm',
      phase: 1,
      quant: 'Q4_K_M',
      sizeMB: 2400,
      minRamGB: 8,
      ramTier: '8gb',
      format: 'gguf',
      sha256: '',
      hfRepo: 'Qwen/Qwen2.5-VL-3B-Instruct-GGUF',
      hfFile: 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
      modelscopeRepo: 'Qwen/Qwen2.5-VL-3B-Instruct-GGUF',
      modelscopeFile: 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
      license: 'Apache-2.0',
      description: '8GB+ 多模态识图/OCR（需配套 mmproj；桌面 Ollama 或移动端后续视觉接入）。',
      capabilities: ['chat', 'vision', 'scam_detector'],
    },
    {
      id: 'qwen2.5-7b-instruct-q4',
      name: 'Qwen2.5-7B-Instruct (Q4_K_M)',
      family: 'Qwen2.5',
      category: 'llm',
      phase: 1,
      quant: 'Q4_K_M',
      sizeMB: 4680,
      minRamGB: 10,
      ramTier: '12gb',
      format: 'gguf',
      sha256: '',
      hfRepo: 'Qwen/Qwen2.5-7B-Instruct-GGUF',
      hfFile: 'qwen2.5-7b-instruct-q4_k_m.gguf',
      modelscopeRepo: 'Qwen/Qwen2.5-7B-Instruct-GGUF',
      modelscopeFile: 'qwen2.5-7b-instruct-q4_k_m.gguf',
      license: 'Apache-2.0',
      description: '12GB+ 高端机 / 桌面旗舰模型：人设贴合度、复杂推理与代码能力最强。',
      capabilities: ['chat', 'writing_aid', 'translate', 'scam_detector', 'code_sandbox', 'custom_ai_persona'],
    },
    // Phase 2-4 Catalog Placeholders
    {
      id: 'whisper-tiny-q5',
      name: 'Whisper-Tiny (whisper.cpp Q5_1)',
      family: 'Whisper',
      category: 'asr',
      phase: 2,
      quant: 'Q5_1',
      sizeMB: 31,
      minRamGB: 4,
      ramTier: '4gb',
      format: 'bin',
      sha256: '',
      hfRepo: 'ggerganov/whisper.cpp',
      hfFile: 'ggml-tiny-q5_1.bin',
      modelscopeRepo: '',
      modelscopeFile: '',
      license: 'MIT',
      description: '[Phase 2] 端侧实时听写与语音聊天 ASR 引擎模型。',
      capabilities: ['dictation', 'voice_chat'],
    },
    {
      id: 'sherpa-vits-zh-en',
      name: 'Sherpa-ONNX VITS (ZH/EN)',
      family: 'Sherpa-ONNX',
      category: 'tts',
      phase: 2,
      quant: 'FP16',
      sizeMB: 115,
      minRamGB: 4,
      ramTier: '4gb',
      format: 'onnx',
      sha256: '',
      hfRepo: 'csukuangfj/vits-melo-tts-zh_en',
      hfFile: 'model.onnx',
      modelscopeRepo: '',
      modelscopeFile: '',
      license: 'Apache-2.0',
      description: '[Phase 2] 离线中英文本朗读引擎模型。',
      capabilities: ['tts', 'voice_chat'],
    },
    {
      id: 'realesrgan-x4-onnx',
      name: 'Real-ESRGAN x4plus (ONNX)',
      family: 'Real-ESRGAN',
      category: 'image',
      phase: 3,
      quant: 'FP16',
      sizeMB: 64,
      minRamGB: 6,
      ramTier: '6gb',
      format: 'onnx',
      sha256: '',
      hfRepo: '',
      hfFile: '',
      modelscopeRepo: '',
      modelscopeFile: '',
      license: 'BSD-3-Clause',
      description: '[Phase 3] 端侧图像超分辨率 2x/4x 放大。',
      capabilities: ['image_upscale'],
    },
    {
      id: 'lama-inpaint-onnx',
      name: 'LaMa-Inpaint (ONNX)',
      family: 'LaMa',
      category: 'image',
      phase: 3,
      quant: 'FP16',
      sizeMB: 196,
      minRamGB: 6,
      ramTier: '6gb',
      format: 'onnx',
      sha256: '',
      hfRepo: '',
      hfFile: '',
      modelscopeRepo: '',
      modelscopeFile: '',
      license: 'Apache-2.0',
      description: '[Phase 3] 端侧物体消除 / 蒙版修复。',
      capabilities: ['object_eraser'],
    },
    {
      id: 'u2net-rembg-onnx',
      name: 'MODNet / U2Net (ONNX)',
      family: 'U2Net',
      category: 'image',
      phase: 3,
      quant: 'FP16',
      sizeMB: 25,
      minRamGB: 4,
      ramTier: '4gb',
      format: 'onnx',
      sha256: '',
      hfRepo: '',
      hfFile: '',
      modelscopeRepo: '',
      modelscopeFile: '',
      license: 'Apache-2.0',
      description: '[Phase 3] 端侧人物/主体背景移除与透明 PNG 抠图。',
      capabilities: ['bg_remove'],
    },
    {
      id: 'stable-audio-open-small',
      name: 'Stable Audio Open Small',
      family: 'StableAudio',
      category: 'music',
      phase: 4,
      quant: 'Q4',
      sizeMB: 620,
      minRamGB: 8,
      ramTier: '8gb',
      format: 'onnx',
      sha256: '',
      hfRepo: 'stabilityai/stable-audio-open-small',
      hfFile: 'model.safetensors',
      modelscopeRepo: '',
      modelscopeFile: '',
      license: 'Stability-Community',
      description: '[Phase 4] 角色端侧短音频/BGM 配乐生成。',
      capabilities: ['music_gen'],
    },
    {
      id: 'sd-turbo-gguf',
      name: 'SD-Turbo / Klein-4B (sd.cpp)',
      family: 'StableDiffusion',
      category: 'video',
      phase: 4,
      quant: 'Q4_K',
      sizeMB: 2100,
      minRamGB: 8,
      ramTier: '8gb',
      format: 'gguf',
      sha256: '',
      hfRepo: '',
      hfFile: '',
      modelscopeRepo: '',
      modelscopeFile: '',
      license: 'MIT',
      description: '[Phase 4] 角色插画生图与视频帧/叙事短片生成（支持局域网桌面 ComfyUI 协同）。',
      capabilities: ['image_gen', 'video_gen'],
    },
  ]);

  function getModelById(id) {
    const key = String(id || '').trim();
    return MODEL_CATALOG.find((m) => m.id === key) || null;
  }

  function isValidSha256Hex(hex) {
    return /^[a-f0-9]{64}$/i.test(String(hex || '').trim());
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let idx = 0;
    let v = n;
    while (v >= 1024 && idx < units.length - 1) {
      v /= 1024;
      idx++;
    }
    return (v >= 10 || idx === 0 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[idx];
  }

  function encodeRepoPath(pathStr) {
    return String(pathStr || '')
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
  }

  /**
   * Build ordered HTTPS download candidates based on the user's preferred mirror.
   * Returned objects specify `{ mirror, url }`.
   */
  function resolveDownloadUrls(modelEntry, preferredMirror = 'modelscope') {
    if (!modelEntry || typeof modelEntry !== 'object') return [];
    const pref = String(preferredMirror || 'modelscope').toLowerCase();
    const candidates = [];

    const addModelScope = () => {
      if (modelEntry.modelscopeRepo && modelEntry.modelscopeFile) {
        candidates.push({
          mirror: 'modelscope',
          url: `https://modelscope.cn/models/${encodeRepoPath(modelEntry.modelscopeRepo)}/resolve/master/${encodeRepoPath(modelEntry.modelscopeFile)}`,
        });
      }
    };
    const addHfMirror = () => {
      if (modelEntry.hfRepo && modelEntry.hfFile) {
        candidates.push({
          mirror: 'hf-mirror',
          url: `https://hf-mirror.com/${encodeRepoPath(modelEntry.hfRepo)}/resolve/main/${encodeRepoPath(modelEntry.hfFile)}`,
        });
      }
    };
    const addHuggingFace = () => {
      if (modelEntry.hfRepo && modelEntry.hfFile) {
        candidates.push({
          mirror: 'huggingface',
          url: `https://huggingface.co/${encodeRepoPath(modelEntry.hfRepo)}/resolve/main/${encodeRepoPath(modelEntry.hfFile)}`,
        });
      }
    };

    if (pref === 'huggingface') {
      addHuggingFace();
      addHfMirror();
      addModelScope();
    } else if (pref === 'hf-mirror') {
      addHfMirror();
      addModelScope();
      addHuggingFace();
    } else {
      addModelScope();
      addHfMirror();
      addHuggingFace();
    }
    return candidates;
  }

  /**
   * Rank Phase 1 (or filtered) models by fit for device RAM in GB.
   */
  function recommendModelsForRam(totalRamGB, category, opts = {}) {
    const ram = Number(totalRamGB) > 0 ? Number(totalRamGB) : 6;
    const includeFuture = Boolean(opts && opts.includeFuture);
    return MODEL_CATALOG.filter((m) => {
      if (!includeFuture && m.phase !== 1) return false;
      if (category && m.category !== category) return false;
      return true;
    })
      .map((m) => ({
        ...m,
        fitsRam: m.minRamGB <= ram,
        recommended: m.phase === 1 && m.minRamGB <= ram && (ram >= 8 ? m.minRamGB >= 4 : m.sizeMB <= 2100),
      }))
      .sort((a, b) => {
        if (a.fitsRam !== b.fitsRam) return a.fitsRam ? -1 : 1;
        return b.sizeMB - a.sizeMB;
      });
  }

  return {
    MIRROR_SOURCES,
    MODEL_CATALOG,
    getModelById,
    isValidSha256Hex,
    formatBytes,
    resolveDownloadUrls,
    recommendModelsForRam,
  };
});
