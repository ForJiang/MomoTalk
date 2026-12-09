/*!
 * ForJiang · MomoTalk 桌面版
 * 渲染进程安全桥：proxy / shell / images / TTS / safeStorage / Ollama / 3D Cafe IPC
 *
 * Author: ForJiang <https://forjiang.github.io>
 * Copyright (c) 2026 ForJiang. Released under the GPL-3.0-or-later.
 */

// 预加载安全桥：在沙箱渲染进程中暴露受控的 IPC 能力
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mmtVoiceBridge', {
  request: (url, opts) => ipcRenderer.invoke('mmt-voice:request', { url, opts }),
});

contextBridge.exposeInMainWorld('mmtShell', {
  setLocale: (loc) => ipcRenderer.invoke('mmt-shell:set-locale', loc),
  isAlwaysOnTop: () => ipcRenderer.invoke('mmt-shell:is-always-on-top'),
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('mmt-shell:set-always-on-top', flag),
  backupAll: () => ipcRenderer.invoke('mmt-data:backup'),
  clearAll: () => ipcRenderer.invoke('mmt-data:clear-all'),
  openDeployGuide: () => ipcRenderer.invoke('mmt-shell:deploy-guide'),
  setUnread: (count) => ipcRenderer.send('mmt-shell:unread', count),
});

contextBridge.exposeInMainWorld('mmtBackup', {
  getConfig: () => ipcRenderer.invoke('mmt-backup:get-config'),
  selectDir: () => ipcRenderer.invoke('mmt-backup:select-dir'),
  resetDir: () => ipcRenderer.invoke('mmt-backup:reset-dir'),
  openDir: () => ipcRenderer.invoke('mmt-backup:open-dir'),
  writeAutoBackup: (filename, jsonText) => ipcRenderer.invoke('mmt-backup:write', { filename, jsonText }),
});

contextBridge.exposeInMainWorld('mmtImages', {
  save: (dataUrl) => ipcRenderer.invoke('mmt-images:save', dataUrl),
  list: () => ipcRenderer.invoke('mmt-images:list'),
});

contextBridge.exposeInMainWorld('mmtTTSBase', {
  // 系统语音合成出 WAV（RVC 引擎的基础音频）
  synth: (text, rate) => ipcRenderer.invoke('mmt-tts:base', { text, rate }),
});

contextBridge.exposeInMainWorld('mmtSafe', {
  encrypt: (plain) => ipcRenderer.invoke('mmt-safe:encrypt', plain),
  decrypt: (b64) => ipcRenderer.invoke('mmt-safe:decrypt', b64),
  loadKey: () => ipcRenderer.invoke('mmt-safe:load-key'),
  storeKey: (b64) => ipcRenderer.invoke('mmt-safe:store-key', b64),
});

contextBridge.exposeInMainWorld('mmtOllama', {
  inspect: (baseUrl) => ipcRenderer.invoke('mmt-ollama:inspect', { baseUrl }),
  checkModel: (model, opts) => ipcRenderer.invoke('mmt-ollama:check-model', { model, ...(opts || {}) }),
  installAndPull: (opts) => ipcRenderer.invoke('mmt-ollama:install-and-pull', opts || {}),
  onProgress: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const fn = (_e, data) => { try { cb(data); } catch {} };
    ipcRenderer.on('mmt-ollama:progress', fn);
    return () => ipcRenderer.removeListener('mmt-ollama:progress', fn);
  },
});

contextBridge.exposeInMainWorld('mmtCafe', {
  getStatus: () => ipcRenderer.invoke('mmt-cafe:get-status'),
  selectPackDir: () => ipcRenderer.invoke('mmt-cafe:select-pack-dir'),
  prepareModelsDir: (opts) => ipcRenderer.invoke('mmt-cafe:prepare-models-dir', opts || {}),
  openPackDir: () => ipcRenderer.invoke('mmt-cafe:open-pack-dir'),
  importModelFiles: (opts) => ipcRenderer.invoke('mmt-cafe:import-model-files', opts || {}),
  clearPackDir: () => ipcRenderer.invoke('mmt-cafe:clear-pack-dir'),
  setDismissedGuide: (flag) => ipcRenderer.invoke('mmt-cafe:set-dismissed-guide', !!flag),
  setLayoutMode: (mode) => ipcRenderer.invoke('mmt-cafe:set-layout-mode', String(mode || 'chat')),
});
