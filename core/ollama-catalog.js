'use strict';

const OLLAMA_INSTALL_CMD_MAC_OFFICIAL = 'curl -fsSL https://ollama.com/install.sh | sh';
const OLLAMA_INSTALL_CMD_WIN_OFFICIAL = 'irm https://ollama.com/install.ps1 | iex';
const OLLAMA_CN_MIRROR_BASES = Object.freeze([
  'https://hk.gh-proxy.org/https://github.com/ollama/ollama/releases/latest/download',
  'https://gh-proxy.org/https://github.com/ollama/ollama/releases/latest/download',
  'https://gh-proxy.com/https://github.com/ollama/ollama/releases/latest/download',
]);
const OLLAMA_CN_SH_MIRRORS = Object.freeze([
  'https://hk.gh-proxy.org/https://raw.githubusercontent.com/ollama/ollama/main/scripts/install.sh',
  'https://gh-proxy.org/https://raw.githubusercontent.com/ollama/ollama/main/scripts/install.sh',
  'https://gh-proxy.com/https://raw.githubusercontent.com/ollama/ollama/main/scripts/install.sh',
]);

const buildOllamaWinInstallCmd = (baseUrl) => `$env:OLLAMA_DOWNLOAD_URL='${baseUrl}'; irm '${baseUrl}/install.ps1' | iex`;
const buildOllamaMacInstallCmd = (shUrl, baseUrl) =>
  `tmp="$(mktemp)" && curl -fsSL '${shUrl}' -o "$tmp" && [ -s "$tmp" ] && sed 's|https://ollama.com/download|${baseUrl}|g' "$tmp" > "$tmp.sh" && sh "$tmp.sh"; rc=$?; rm -f "$tmp" "$tmp.sh"; exit $rc`;
const OLLAMA_INSTALL_CMD_WIN = buildOllamaWinInstallCmd(OLLAMA_CN_MIRROR_BASES[1]);
const OLLAMA_INSTALL_CMD_MAC = buildOllamaMacInstallCmd(OLLAMA_CN_SH_MIRRORS[1], OLLAMA_CN_MIRROR_BASES[1]);

const DEFAULT_OLLAMA_MODEL = 'qwen2.5:7b';
const OLLAMA_MODEL_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}(:[a-zA-Z0-9][a-zA-Z0-9._-]{0,63})?$/;

const CHINA_OLLAMA_MIRROR_MAP = Object.freeze({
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
});

function validateOllamaModelName(raw) {
  const trimmed = String(raw == null ? '' : raw).trim();
  const full = trimmed || DEFAULT_OLLAMA_MODEL;
  if (!OLLAMA_MODEL_RE.test(full) || full.includes('..') || full.startsWith('/') || full.endsWith('/')) {
    return { valid: false, full, repo: '', tag: '' };
  }
  const colonIdx = full.indexOf(':');
  const repo = colonIdx >= 0 ? full.slice(0, colonIdx) : full;
  const tag = colonIdx >= 0 ? full.slice(colonIdx + 1) : 'latest';
  if (!repo || !tag) return { valid: false, full, repo: '', tag: '' };
  return { valid: true, full, repo, tag };
}

function resolveOllamaMirrorTarget(rawModel, useChinaMirror = true) {
  const parsed = validateOllamaModelName(rawModel);
  if (!parsed.valid) {
    return { valid: false, requested: parsed.full, pullModel: parsed.full, aliasModel: parsed.full, viaMirror: false, registry: 'ollama' };
  }
  if (/^modelscope\.cn\//i.test(parsed.full)) {
    return { valid: true, requested: parsed.full, pullModel: parsed.full, aliasModel: parsed.full, viaMirror: true, registry: 'modelscope' };
  }
  if (useChinaMirror) {
    const key1 = parsed.full.toLowerCase();
    const key2 = parsed.tag === 'latest' ? parsed.repo.toLowerCase() : '';
    const mapped = CHINA_OLLAMA_MIRROR_MAP[key1] || (key2 ? CHINA_OLLAMA_MIRROR_MAP[key2] : '');
    if (mapped) {
      return { valid: true, requested: parsed.full, pullModel: mapped, aliasModel: parsed.full, viaMirror: true, registry: 'modelscope' };
    }
  }
  return { valid: true, requested: parsed.full, pullModel: parsed.full, aliasModel: parsed.full, viaMirror: false, registry: 'ollama' };
}

async function checkOllamaModelExists(rawModel, fetchImpl, opts = {}) {
  const useChinaMirror = opts.useChinaMirror !== false;
  const target = resolveOllamaMirrorTarget(rawModel, useChinaMirror);
  if (!target.valid) {
    return { ok: false, exists: false, model: target.requested, pullModel: target.pullModel, viaMirror: false, reason: 'invalid' };
  }
  const doFetch = fetchImpl || fetch;

  if (target.registry === 'modelscope') {
    const msPath = target.pullModel.replace(/^modelscope\.cn\//i, '');
    const colon = msPath.indexOf(':');
    const msRepo = colon >= 0 ? msPath.slice(0, colon) : msPath;
    const msTag = colon >= 0 ? msPath.slice(colon + 1) : 'latest';
    const msUrl = `https://modelscope.cn/v2/${msRepo}/manifests/${encodeURIComponent(msTag)}`;
    try {
      // ModelScope OCI 接口仅响应 GET，HEAD 会返回 404
      const mr = await doFetch(msUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json',
          'User-Agent': 'ollama/0.12.0',
        },
        signal: AbortSignal.timeout(12000),
      });
      try { if (mr && mr.body && typeof mr.body.cancel === 'function') await mr.body.cancel(); } catch {}
      if (mr.status === 200) {
        return { ok: true, exists: true, model: target.requested, pullModel: target.pullModel, viaMirror: true, registry: 'modelscope' };
      }
      if ((mr.status === 404 || mr.status === 400) && target.requested === target.pullModel) {
        return { ok: true, exists: false, model: target.requested, pullModel: target.pullModel, viaMirror: true, registry: 'modelscope' };
      }
    } catch {}
  }

  const parsed = validateOllamaModelName(target.requested);
  const regRepo = parsed.repo.includes('/') ? parsed.repo : ('library/' + parsed.repo);
  const manifestUrl = `https://registry.ollama.ai/v2/${regRepo}/manifests/${encodeURIComponent(parsed.tag)}`;
  try {
    const r = await doFetch(manifestUrl, {
      method: 'HEAD',
      headers: { Accept: 'application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json' },
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 200) return { ok: true, exists: true, model: target.requested, pullModel: target.requested, viaMirror: false, registry: 'ollama' };
    if (r.status === 404) return { ok: true, exists: false, model: target.requested, pullModel: target.requested, viaMirror: false, registry: 'ollama' };
  } catch {}
  try {
    const pageUrl = parsed.repo.includes('/')
      ? `https://ollama.com/${parsed.repo}`
      : `https://ollama.com/library/${encodeURIComponent(parsed.repo)}`;
    const r2 = await doFetch(pageUrl, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
    if (r2.status === 200) return { ok: true, exists: true, model: target.requested, pullModel: target.requested, viaMirror: false, registry: 'ollama' };
    if (r2.status === 404) return { ok: true, exists: false, model: target.requested, pullModel: target.requested, viaMirror: false, registry: 'ollama' };
    return { ok: false, exists: false, model: target.requested, pullModel: target.requested, viaMirror: false, networkError: true, error: 'HTTP ' + r2.status };
  } catch (e) {
    return { ok: false, exists: false, model: target.requested, pullModel: target.requested, viaMirror: false, networkError: true, error: String((e && e.message) || e) };
  }
}

module.exports = {
  OLLAMA_INSTALL_CMD_MAC_OFFICIAL,
  OLLAMA_INSTALL_CMD_WIN_OFFICIAL,
  OLLAMA_CN_MIRROR_BASES,
  OLLAMA_CN_SH_MIRRORS,
  buildOllamaWinInstallCmd,
  buildOllamaMacInstallCmd,
  OLLAMA_INSTALL_CMD_WIN,
  OLLAMA_INSTALL_CMD_MAC,
  DEFAULT_OLLAMA_MODEL,
  CHINA_OLLAMA_MIRROR_MAP,
  validateOllamaModelName,
  resolveOllamaMirrorTarget,
  checkOllamaModelExists,
};
