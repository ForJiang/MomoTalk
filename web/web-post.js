/*!
 * ForJiang · MomoTalk Web 版
 * 网页端样式微调、Escape 关闭浮层、JSON 拖拽导入与全量备份恢复增强
 */
(function () {
  if (window.__mmtWebPostReady) return;
  window.__mmtWebPostReady = true;

  // 1. 网页端交互样式适配：隐藏仅限桌面置顶开关，允许选择气泡文本与输入框内容
  const style = document.createElement('style');
  style.id = 'mmt-web-style';
  style.textContent = `
    #opt-aot-item { display: none !important; }
    input, textarea, select, .msg-bubble {
      user-select: text !important;
      -webkit-user-select: text !important;
    }
    .contact-list, .chat-content, .more-body {
      -webkit-overflow-scrolling: touch;
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  // 2. Escape 键关闭顶层自定义浮层（与桌面/Android 返回键对齐）
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    const removeIds = [
      'mmt-ollama-overlay',
      'mmt-persona-overlay',
      'mmt-wechat-qr-overlay',
      'mmt-myavatar-overlay',
      'mmt-clear-overlay',
      'mmt-toolbox-overlay',
      'mmt-quickchat-overlay',
      'mmt-modelhub-overlay',
      'mmt-codecanvas-overlay',
      'mmt-pctf-overlay',
      'mmt-tool-writing_aid',
      'mmt-tool-translate',
      'mmt-tool-scam_detector',
      'mmt-dictation-overlay',
      'mmt-voicecall-overlay',
      'mmt-camera-overlay',
      'mmt-ttsreader-overlay',
      'mmt-smartagent-overlay',
      'mmt-upscale-overlay',
      'mmt-rembg-overlay',
      'mmt-eraser-overlay',
      'mmt-mediasearch-overlay',
      'mmt-videomoment-overlay',
      'mmt-imggen-overlay',
      'mmt-musicgen-overlay',
      'mmt-videogen-overlay',
      'mmt-weixin-overlay',
    ];
    for (const id of removeIds) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('settings-tool') && el.style.display !== 'none') {
        if (typeof el._close === 'function') {
          el._close();
        } else {
          const closeBtn = el.querySelector('.mmt-agent-close, #mmto-close, #mmtp-close, [data-close]');
          if (closeBtn && typeof closeBtn.click === 'function') closeBtn.click();
          else el.remove();
        }
        e.preventDefault();
        return;
      }
    }
    const wpOverlay = document.getElementById('mmt-wp-overlay');
    if (wpOverlay && wpOverlay.classList && wpOverlay.classList.contains('open')) {
      const wpClose = wpOverlay.querySelector('#mmt-wp-close, .mmt-wp-close');
      if (wpClose && typeof wpClose.click === 'function') wpClose.click();
      else wpOverlay.classList.remove('open');
      e.preventDefault();
      return;
    }
    const hideIds = ['mmt-deploy-overlay', 'mmt-donate-overlay'];
    for (const id of hideIds) {
      const el = document.getElementById(id);
      if (el && el.style.display !== 'none') {
        el.style.display = 'none';
        e.preventDefault();
        return;
      }
    }
  });

  // 3. 支持拖拽 .json 备份文件到网页任意位置触发导入（优先于图片拖拽拦截）
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    const input = document.getElementById('file-import');
    if (!input || !e.dataTransfer || !e.dataTransfer.files) return;
    const files = Array.prototype.slice.call(e.dataTransfer.files);
    const jsonFile = files.find((f) => f && f.name && f.name.toLowerCase().endsWith('.json'));
    if (!jsonFile) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (typeof window.__mmtResetDrag === 'function') window.__mmtResetDrag();
    else document.body.classList.remove('mmt-dragging');
    try {
      const dt = new DataTransfer();
      dt.items.add(jsonFile);
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
    } catch {}
  }, true);

  // 4. 导入全量备份时一并恢复扩展配置（AI 人设/补充设定/音色映射/自定义头像/3D咖啡厅）
  const RESTORE_ALLOW_PREFIX = [
    'mmt_ai_persona_v1',
    'mmt_ai_persona_extra_v1',
    'mmt_ai_card_overrides_v1',
    'mmt_ai_memory_v1',
    'mmt_voice_map_v1',
    'mmt_gptsovits_map_v1',
    'mmt_voice_settings_v1',
    'mmt_sensei_avatar_v1',
    'mmt_sensei_avatar_show_v1',
    'mmt_demo_mode_v1',
    'mmt_theme_v1',
    'mmt_cafe_state_v1',
    'mmt_cafe_model_bind_v1',
    'mmt_cafe_remote_url_v1',
    'mmt_cafe_guide_dismissed_v1',
    'mmt_wallpaper_cfg_v1',
    'mmt_agent_cfg_v1',
    'mmt_agent_pctf_v1',
    'mmt_agent_mcp_servers_v1',
    'mmt_media_index_v1',
    'mmt_video_index_v1',
    'mmt_weixin_cfg_v1',
  ];
  function isSafeCafeRemoteUrl(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return true;
    if (typeof window.__mmtValidateTargetUrl === 'function') {
      return !window.__mmtValidateTargetUrl(clean, 'GET');
    }
    try {
      const u = new URL(clean);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function restoreMmtStorageSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    for (const key of RESTORE_ALLOW_PREFIX) {
      if (Object.prototype.hasOwnProperty.call(snap, key) && typeof snap[key] === 'string') {
        if (key === 'mmt_cafe_remote_url_v1' && !isSafeCafeRemoteUrl(snap[key])) continue;
        try { localStorage.setItem(key, snap[key]); } catch {}
      }
    }
  }

  let wrapTries = 0;
  function patchImportData() {
    if (typeof window.importData !== 'function') return false;
    if (window.importData.__mmtWebWrap) return true;
    const orig = window.importData;
    window.importData = function (event) {
      const self = this;
      const args = arguments;
      const file = event && event.target && event.target.files && event.target.files[0];
      if (!file) return orig.apply(self, args);
      if (event && event.target) {
        try { event.target.value = ''; } catch {}
      }
      try {
        const reader = new FileReader();
        reader.onload = function (ev) {
          try {
            const parsed = JSON.parse(String((ev && ev.target && ev.target.result) || '{}'));
            if (parsed && parsed.mmtWebStorage) restoreMmtStorageSnapshot(parsed.mmtWebStorage);
          } catch {}
          orig.call(self, { target: { files: [file], value: '' } });
        };
        reader.onerror = function () {
          orig.call(self, { target: { files: [file], value: '' } });
        };
        reader.readAsText(file);
        return;
      } catch {}
      return orig.call(self, { target: { files: [file], value: '' } });
    };
    window.importData.__mmtWebWrap = true;
    return true;
  }
  if (!patchImportData()) {
    const t = setInterval(() => {
      if (patchImportData() || ++wrapTries > 20) clearInterval(t);
    }, 250);
  }

  // 5. 网页版首次访问自动以 Demo 模式初始化示例学生与演示对话（静默执行，不覆盖已有学生列表）
  if (window.__MMT_WEB_DEMO_INIT) {
    let demoTries = 0;
    let demoDone = false;
    let dt = null;
    const tryInitDemo = () => {
      if (demoDone) return true;
      try {
        if (localStorage.getItem('mmt_demo_mode_v1') !== '1') {
          demoDone = true;
          return true;
        }
        const ready = (typeof libraryReady !== 'undefined') ? libraryReady : false;
        if (!ready || !window.mmtFeatures || typeof window.mmtFeatures.setDemoMode !== 'function') return false;
        const hasStudents = (typeof myStudents !== 'undefined') && Array.isArray(myStudents) && myStudents.length > 0;
        if (!hasStudents) {
          window.mmtFeatures.setDemoMode(true, { silent: true });
        } else {
          const rs = document.getElementById('role-switch');
          if (rs) rs.style.removeProperty('display');
        }
        const demoToggle = document.getElementById('opt-demo-toggle');
        if (demoToggle) demoToggle.checked = true;
        demoDone = true;
        if (dt) { clearInterval(dt); dt = null; }
        return true;
      } catch {
        return false;
      }
    };
    if (!tryInitDemo()) {
      const onLibReady = () => {
        if (tryInitDemo() && typeof window.removeEventListener === 'function') {
          window.removeEventListener('mmt:library-ready', onLibReady);
        }
      };
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('mmt:library-ready', onLibReady);
      }
      dt = setInterval(() => {
        if (tryInitDemo() || ++demoTries > 60) {
          clearInterval(dt);
          dt = null;
          if (typeof window.removeEventListener === 'function') {
            window.removeEventListener('mmt:library-ready', onLibReady);
          }
        }
      }, 250);
    }
  }
})();
