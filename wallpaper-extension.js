/*!
 * ForJiang · MomoTalk 聊天壁纸引擎（Wallpaper Engine 体验版）
 * 支持 PNG / JPG / WebP / GIF / AVIF / MP4 / WebM 壁纸与动态视频导入、
 * 实时画质/构图/透视调参、双层 A/B 无缝转场与定时轮播，支持按学生独立配置与全局预设。
 */
(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__mmtWallpaperLoaded) return;
  window.__mmtWallpaperLoaded = true;

  const CFG_LS_KEY = 'mmt_wallpaper_cfg_v1';
  const DB_NAME = 'mmt_wallpaper_db_v1';
  const DB_VERSION = 2;
  const STORE_NAME = 'assets';
  const META_STORE_NAME = 'assets_meta';
  const BLOB_STORE_NAME = 'assets_blobs';

  const I18N = {
    'zh-CN': {
      btnTitle: '壁纸设置',
      btnShort: '壁纸',
      studioTitle: '壁纸引擎',
      scopeChat: '当前学生',
      scopeGlobal: '全局默认',
      importBtn: '导入壁纸/视频',
      peekBtn: '透视微调',
      peekExit: '返回面板',
      closeBtn: '关闭',
      turnOffWp: '关闭壁纸',
      applyGlobal: '应用到全局',
      appliedGlobal: '已应用到全局默认壁纸配置',
      tabLibrary: '壁纸库',
      tabVisual: '画面调节',
      tabVideo: '视频控制',
      tabSlideshow: '定时轮播',
      filterAll: '全部',
      filterImage: '静态图',
      filterGif: '动图',
      filterVideo: '视频',
      searchPh: '搜索壁纸名称…',
      sortNewest: '最新导入',
      sortName: '名称排序',
      sortSize: '文件大小',
      clearLibrary: '清空素材库',
      clearConfirm: '确定清空所有已导入的壁纸与视频吗？此操作无法撤销。',
      confirmOk: '确认清空',
      cancelBtn: '取消',
      dropHint: '拖入或点击导入 PNG / JPG / WebP / GIF / AVIF / MP4 / WebM',
      emptyLib: '还没有导入壁纸或视频。\n点击右上角「导入壁纸/视频」，或直接把文件拖到这里。',
      noMatch: '没有符合筛选条件的壁纸',
      storageUsage: '已存 {count} 项 · {size}',
      unsupportedFile: '不支持的文件格式：{name}（仅支持 PNG/JPG/WebP/GIF/AVIF/MP4/WebM）',
      importedCount: '成功导入 {n} 个壁纸素材',
      idbUnavailable: '当前环境不支持本地壁纸库存储（IndexedDB 不可用）',
      autoplayMutedFallback: '浏览器限制了带声音自动播放，已自动保持静音',
      addToQueue: '加入轮播',
      inQueue: '已在队列',
      renameTip: '重命名',
      deleteTip: '删除',
      fitLabel: '填充方式',
      fitCover: '填充裁切',
      fitContain: '完整适应',
      fitFill: '拉伸铺满',
      fitCenter: '居中原寸',
      scaleLabel: '画面缩放',
      posXLabel: '水平焦点 (X)',
      posYLabel: '垂直焦点 (Y)',
      blurLabel: '背景模糊',
      brightnessLabel: '亮度',
      contrastLabel: '对比度',
      saturationLabel: '饱和度',
      dimLabel: '暗色压暗遮罩',
      bubbleOpacityLabel: '聊天气泡不透明度',
      glassBarsLabel: '顶栏与输入栏毛玻璃效果',
      parallaxLabel: '鼠标微动视差',
      resetVisualBtn: '重置画面参数',
      dragPreviewHint: '在上方预览框按住拖拽可直接调整构图焦点',
      videoPausedLabel: '暂停动态壁纸 / 轮播',
      videoMutedLabel: '静音播放',
      volumeLabel: '视频音量',
      rateLabel: '播放倍速',
      pauseHiddenLabel: '切后台或退出聊天时自动暂停',
      videoStaticNotice: '当前壁纸为静态图片；导入并选中 MP4 / WebM 视频后可实时控制音频与倍速。',
      slideshowEnableLabel: '启用定时自动轮播',
      orderLabel: '轮播顺序',
      orderSeq: '顺序循环',
      orderShuffle: '随机播放',
      transitionLabel: '切换转场特效',
      trFade: '交叉淡入淡出',
      trBlurFade: '柔焦淡入',
      trSlide: '平滑滑动',
      trZoom: '微距缩放',
      trNone: '立即切换',
      transitionMsLabel: '转场时长',
      intervalLabel: '轮播时间间隔',
      unitSec: '秒',
      unitMin: '分',
      unitHour: '时',
      advanceVideoEndLabel: '视频播放完后自动切下一条',
      playlistTitle: '轮播队列',
      playlistEmpty: '队列为空，勾选上方卡片即可加入定时轮播',
      addAllQueue: '全部加入',
      clearQueue: '清空队列',
      prevBtn: '上一张',
      nextBtn: '下一张',
      pauseBtn: '暂停',
      playBtn: '继续',
      nextIn: '{s} 后切换',
      slideshowPaused: '轮播已暂停',
      slideshowSingle: '单张壁纸固定展示中',
      wallpaperOffState: '当前未开启壁纸',
      moveLeft: '前移',
      moveRight: '后移',
      removeQueue: '移出',
      noChatWarning: '打开任意学生对话即可实时预览并按该学生单独配置壁纸',
      cropTitle: '裁切壁纸',
      cropBatchHint: '第 {idx}/{total} 张',
      cropSubHint: '拖拽选区或边角调大小 · 默认贴合当前聊天框比例，9:16 竖图也能精准取景',
      cropRatioChat: '聊天框比例',
      cropRatioFree: '自由比例',
      cropAlignTop: '靠上(人物)',
      cropAlignCenter: '居中',
      cropAlignFull: '全图',
      cropInfoFmt: '原图 {ow}×{oh} → 裁切 {cw}×{ch}',
      cropConfirmBtn: '确认裁切',
      cropUseOrigBtn: '使用原图',
      cropCancelBtn: '跳过',
      cropCloseBtn: '取消',
      cropTip: '裁切取景',
      croppedSaved: '已更新裁切后的壁纸',
      cropAnimSkipHint: '动图与视频保留完整动态，已跳过静态裁切',
    },
    'zh-TW': {
      btnTitle: '桌布設定',
      btnShort: '桌布',
      studioTitle: '桌布引擎',
      scopeChat: '目前學生',
      scopeGlobal: '全域預設',
      importBtn: '匯入桌布/影片',
      peekBtn: '透視微調',
      peekExit: '返回面板',
      closeBtn: '關閉',
      turnOffWp: '關閉桌布',
      applyGlobal: '套用至全域',
      appliedGlobal: '已套用至全域預設桌布設定',
      tabLibrary: '桌布庫',
      tabVisual: '畫面調整',
      tabVideo: '影片控制',
      tabSlideshow: '定時輪播',
      filterAll: '全部',
      filterImage: '靜態圖',
      filterGif: '動圖',
      filterVideo: '影片',
      searchPh: '搜尋桌布名稱…',
      sortNewest: '最新匯入',
      sortName: '名稱排序',
      sortSize: '檔案大小',
      clearLibrary: '清空素材庫',
      clearConfirm: '確定清空所有已匯入的桌布與影片嗎？此操作無法復原。',
      confirmOk: '確認清空',
      cancelBtn: '取消',
      dropHint: '拖入或點擊匯入 PNG / JPG / WebP / GIF / AVIF / MP4 / WebM',
      emptyLib: '還沒有匯入桌布或影片。\n點擊右上角「匯入桌布/影片」，或直接把檔案拖到這裡。',
      noMatch: '沒有符合篩選條件的桌布',
      storageUsage: '已存 {count} 項 · {size}',
      unsupportedFile: '不支援的檔案格式：{name}（僅支援 PNG/JPG/WebP/GIF/AVIF/MP4/WebM）',
      importedCount: '成功匯入 {n} 個桌布素材',
      idbUnavailable: '目前環境不支援本機桌布庫儲存（IndexedDB 不可用）',
      autoplayMutedFallback: '瀏覽器限制了有聲自動播放，已自動保持靜音',
      addToQueue: '加入輪播',
      inQueue: '已在佇列',
      renameTip: '重新命名',
      deleteTip: '刪除',
      fitLabel: '填滿方式',
      fitCover: '填滿裁切',
      fitContain: '完整適應',
      fitFill: '拉伸鋪滿',
      fitCenter: '置中原寸',
      scaleLabel: '畫面縮放',
      posXLabel: '水平焦點 (X)',
      posYLabel: '垂直焦點 (Y)',
      blurLabel: '背景模糊',
      brightnessLabel: '亮度',
      contrastLabel: '對比度',
      saturationLabel: '飽和度',
      dimLabel: '暗色壓暗遮罩',
      bubbleOpacityLabel: '聊天氣泡不透明度',
      glassBarsLabel: '頂欄與輸入欄毛玻璃效果',
      parallaxLabel: '滑鼠微動視差',
      resetVisualBtn: '重設畫面參數',
      dragPreviewHint: '在上方預覽框按住拖曳可直接調整構圖焦點',
      videoPausedLabel: '暫停動態桌布 / 輪播',
      videoMutedLabel: '靜音播放',
      volumeLabel: '影片音量',
      rateLabel: '播放倍速',
      pauseHiddenLabel: '切背景或離開聊天時自動暫停',
      videoStaticNotice: '目前桌布為靜態圖片；匯入並選取 MP4 / WebM 影片後可即時控制音訊與倍速。',
      slideshowEnableLabel: '啟用定時自動輪播',
      orderLabel: '輪播順序',
      orderSeq: '順序循環',
      orderShuffle: '隨機播放',
      transitionLabel: '切換轉場特效',
      trFade: '交叉淡入淡出',
      trBlurFade: '柔焦淡入',
      trSlide: '平滑滑動',
      trZoom: '微距縮放',
      trNone: '立即切換',
      transitionMsLabel: '轉場時長',
      intervalLabel: '輪播時間間隔',
      unitSec: '秒',
      unitMin: '分',
      unitHour: '時',
      advanceVideoEndLabel: '影片播完後自動切下一條',
      playlistTitle: '輪播佇列',
      playlistEmpty: '佇列為空，勾選上方卡片即可加入定時輪播',
      addAllQueue: '全部加入',
      clearQueue: '清空佇列',
      prevBtn: '上一張',
      nextBtn: '下一張',
      pauseBtn: '暫停',
      playBtn: '繼續',
      nextIn: '{s} 後切換',
      slideshowPaused: '輪播已暫停',
      slideshowSingle: '單張桌布固定顯示中',
      wallpaperOffState: '目前未開啟桌布',
      moveLeft: '前移',
      moveRight: '後移',
      removeQueue: '移出',
      noChatWarning: '開啟任意學生對話即可即時預覽並依學生單獨設定桌布',
      cropTitle: '裁切桌布',
      cropBatchHint: '第 {idx}/{total} 張',
      cropSubHint: '拖曳選區或邊角調整大小 · 預設貼合目前聊天框比例，9:16 直圖也能精準取景',
      cropRatioChat: '聊天框比例',
      cropRatioFree: '自由比例',
      cropAlignTop: '靠上(人物)',
      cropAlignCenter: '置中',
      cropAlignFull: '全圖',
      cropInfoFmt: '原圖 {ow}×{oh} → 裁切 {cw}×{ch}',
      cropConfirmBtn: '確認裁切',
      cropUseOrigBtn: '使用原圖',
      cropCancelBtn: '略過',
      cropCloseBtn: '取消',
      cropTip: '裁切取景',
      croppedSaved: '已更新裁切後的桌布',
      cropAnimSkipHint: '動圖與影片保留完整動態，已略過靜態裁切',
    },
    en: {
      btnTitle: 'Wallpaper Settings',
      btnShort: 'Wallpaper',
      studioTitle: 'Wallpaper Engine',
      scopeChat: 'This Student',
      scopeGlobal: 'Global Default',
      importBtn: 'Import Media',
      peekBtn: 'Peek Adjust',
      peekExit: 'Back to Studio',
      closeBtn: 'Close',
      turnOffWp: 'Disable Wallpaper',
      applyGlobal: 'Apply to Global',
      appliedGlobal: 'Applied current wallpaper setup as Global Default',
      tabLibrary: 'Library',
      tabVisual: 'Visuals',
      tabVideo: 'Video',
      tabSlideshow: 'Slideshow',
      filterAll: 'All',
      filterImage: 'Images',
      filterGif: 'GIF',
      filterVideo: 'Videos',
      searchPh: 'Search wallpapers…',
      sortNewest: 'Newest',
      sortName: 'Name',
      sortSize: 'Size',
      clearLibrary: 'Clear Library',
      clearConfirm: 'Delete all imported wallpaper images and videos? This cannot be undone.',
      confirmOk: 'Clear All',
      cancelBtn: 'Cancel',
      dropHint: 'Drop or click to import PNG / JPG / WebP / GIF / AVIF / MP4 / WebM',
      emptyLib: 'No wallpapers imported yet.\nClick "Import Media" above or drag & drop files here.',
      noMatch: 'No matching wallpapers found',
      storageUsage: '{count} item(s) · {size}',
      unsupportedFile: 'Unsupported file: {name} (allowed: PNG/JPG/WebP/GIF/AVIF/MP4/WebM)',
      importedCount: 'Imported {n} wallpaper(s)',
      idbUnavailable: 'Local media storage (IndexedDB) is unavailable in this environment',
      autoplayMutedFallback: 'Browser blocked unmuted autoplay; kept muted automatically',
      addToQueue: 'Queue',
      inQueue: 'Queued',
      renameTip: 'Rename',
      deleteTip: 'Delete',
      fitLabel: 'Alignment',
      fitCover: 'Cover',
      fitContain: 'Contain',
      fitFill: 'Stretch',
      fitCenter: 'Center',
      scaleLabel: 'Scale',
      posXLabel: 'Position X',
      posYLabel: 'Position Y',
      blurLabel: 'Background Blur',
      brightnessLabel: 'Brightness',
      contrastLabel: 'Contrast',
      saturationLabel: 'Saturation',
      dimLabel: 'Dimming Scrim',
      bubbleOpacityLabel: 'Bubble Opacity',
      glassBarsLabel: 'Frosted Header & Input Bar',
      parallaxLabel: 'Cursor Parallax',
      resetVisualBtn: 'Reset Visuals',
      dragPreviewHint: 'Drag inside the preview above to pan focus X / Y',
      videoPausedLabel: 'Pause Video / Slideshow',
      videoMutedLabel: 'Mute Audio',
      volumeLabel: 'Volume',
      rateLabel: 'Playback Speed',
      pauseHiddenLabel: 'Auto-pause when hidden / away',
      videoStaticNotice: 'Select an MP4 / WebM wallpaper to adjust audio volume and playback speed.',
      slideshowEnableLabel: 'Enable Timed Slideshow',
      orderLabel: 'Playback Order',
      orderSeq: 'Sequential',
      orderShuffle: 'Shuffle',
      transitionLabel: 'Transition Effect',
      trFade: 'Crossfade',
      trBlurFade: 'Blur Fade',
      trSlide: 'Slide',
      trZoom: 'Zoom Fade',
      trNone: 'Instant',
      transitionMsLabel: 'Transition Duration',
      intervalLabel: 'Switch Interval',
      unitSec: 's',
      unitMin: 'm',
      unitHour: 'h',
      advanceVideoEndLabel: 'Advance when video ends',
      playlistTitle: 'Slideshow Queue',
      playlistEmpty: 'Queue is empty. Check cards above to add wallpapers to rotation.',
      addAllQueue: 'Queue All',
      clearQueue: 'Clear Queue',
      prevBtn: 'Prev',
      nextBtn: 'Next',
      pauseBtn: 'Pause',
      playBtn: 'Play',
      nextIn: 'Next in {s}',
      slideshowPaused: 'Paused',
      slideshowSingle: 'Pinned single wallpaper',
      wallpaperOffState: 'Wallpaper disabled',
      moveLeft: 'Move earlier',
      moveRight: 'Move later',
      removeQueue: 'Remove',
      noChatWarning: 'Open any student chat to preview live and customize per-student wallpapers',
      cropTitle: 'Crop Wallpaper',
      cropBatchHint: '{idx} / {total}',
      cropSubHint: 'Drag frame or handles to compose · Matches chat ratio by default so 9:16 art frames cleanly',
      cropRatioChat: 'Chat Ratio',
      cropRatioFree: 'Free',
      cropAlignTop: 'Upper (Face)',
      cropAlignCenter: 'Center',
      cropAlignFull: 'Full Image',
      cropInfoFmt: 'Source {ow}×{oh} → Crop {cw}×{ch}',
      cropConfirmBtn: 'Apply Crop',
      cropUseOrigBtn: 'Use Original',
      cropCancelBtn: 'Skip',
      cropCloseBtn: 'Cancel',
      cropTip: 'Crop image',
      croppedSaved: 'Cropped wallpaper saved',
      cropAnimSkipHint: 'Animated GIF/WebP & videos skip static crop to keep motion',
    },
    ja: {
      btnTitle: '壁紙設定',
      btnShort: '壁紙',
      studioTitle: '壁紙エンジン',
      scopeChat: 'この生徒',
      scopeGlobal: '全体デフォルト',
      importBtn: '壁紙・動画を追加',
      peekBtn: '透過調整',
      peekExit: 'パネルに戻る',
      closeBtn: '閉じる',
      turnOffWp: '壁紙をオフ',
      applyGlobal: '全体に適用',
      appliedGlobal: '現在の設定を全体デフォルトに保存しました',
      tabLibrary: 'ライブラリ',
      tabVisual: '画質・配置',
      tabVideo: '動画設定',
      tabSlideshow: 'スライドショー',
      filterAll: 'すべて',
      filterImage: '静止画',
      filterGif: 'GIF',
      filterVideo: '動画',
      searchPh: '壁紙を検索…',
      sortNewest: '新しい順',
      sortName: '名前順',
      sortSize: 'サイズ順',
      clearLibrary: 'すべて削除',
      clearConfirm: 'インポートした壁紙と動画をすべて削除しますか？元に戻せません。',
      confirmOk: '削除する',
      cancelBtn: 'キャンセル',
      dropHint: 'PNG / JPG / WebP / GIF / AVIF / MP4 / WebM をドロップまたは選択',
      emptyLib: '壁紙がまだありません。\n右上の「壁紙・動画を追加」またはドラッグ＆ドロップで追加できます。',
      noMatch: '条件に一致する壁紙がありません',
      storageUsage: '{count} 件 · {size}',
      unsupportedFile: '非対応形式です：{name}（PNG/JPG/WebP/GIF/AVIF/MP4/WebM のみ）',
      importedCount: '{n} 件の壁紙を追加しました',
      idbUnavailable: 'ローカルメディア保存（IndexedDB）が利用できません',
      autoplayMutedFallback: 'ブラウザ制限によりミュート再生を維持しました',
      addToQueue: 'キュー追加',
      inQueue: '登録済み',
      renameTip: '名前変更',
      deleteTip: '削除',
      fitLabel: '表示モード',
      fitCover: 'カバー切抜き',
      fitContain: '全体収める',
      fitFill: '引き伸ばし',
      fitCenter: '中央原寸',
      scaleLabel: '拡大率',
      posXLabel: '横位置 (X)',
      posYLabel: '縦位置 (Y)',
      blurLabel: '背景ぼかし',
      brightnessLabel: '明るさ',
      contrastLabel: 'コントラスト',
      saturationLabel: '彩度',
      dimLabel: '暗さオーバーレイ',
      bubbleOpacityLabel: '吹き出し不透明度',
      glassBarsLabel: '上下バーのすりガラス効果',
      parallaxLabel: 'マウス視差効果',
      resetVisualBtn: '画質をリセット',
      dragPreviewHint: '上のプレビューをドラッグして焦点を微調整できます',
      videoPausedLabel: '動画・切替を一時停止',
      videoMutedLabel: 'ミュート',
      volumeLabel: '音量',
      rateLabel: '再生速度',
      pauseHiddenLabel: '非表示・退出時に自動一時停止',
      videoStaticNotice: 'MP4 / WebM 動画を選択すると音量と再生速度を調整できます。',
      slideshowEnableLabel: '自動タイマー切替を有効化',
      orderLabel: '再生順序',
      orderSeq: '順番',
      orderShuffle: 'シャッフル',
      transitionLabel: '切替トランジション',
      trFade: 'クロスフェード',
      trBlurFade: 'ブラーフェード',
      trSlide: 'スライド',
      trZoom: 'ズーム',
      trNone: '即時切替',
      transitionMsLabel: '切替時間',
      intervalLabel: '切替間隔',
      unitSec: '秒',
      unitMin: '分',
      unitHour: '時間',
      advanceVideoEndLabel: '動画終了時に次へ切替',
      playlistTitle: 'プレイリスト',
      playlistEmpty: 'キューが空です。上のカードのチェックで追加できます。',
      addAllQueue: 'すべて追加',
      clearQueue: 'キュー空に',
      prevBtn: '前へ',
      nextBtn: '次へ',
      pauseBtn: '停止',
      playBtn: '再生',
      nextIn: '{s} 後切替',
      slideshowPaused: '一時停止中',
      slideshowSingle: '単一壁紙を表示中',
      wallpaperOffState: '壁紙オフ',
      moveLeft: '左へ',
      moveRight: '右へ',
      removeQueue: '外す',
      noChatWarning: '生徒とのトークを開くとリアルタイム調整と個別設定が可能です',
      cropTitle: '壁紙を切り抜く',
      cropBatchHint: '{idx}/{total} 枚目',
      cropSubHint: '枠や角をドラッグして調整 · トーク画面比率に自動合わせ（縦長9:16も綺麗に配置）',
      cropRatioChat: 'トーク比率',
      cropRatioFree: '自由',
      cropAlignTop: '上寄せ(人物)',
      cropAlignCenter: '中央',
      cropAlignFull: '全体',
      cropInfoFmt: '元画像 {ow}×{oh} → 切抜 {cw}×{ch}',
      cropConfirmBtn: '切り抜いて保存',
      cropUseOrigBtn: '元画像を使う',
      cropCancelBtn: 'スキップ',
      cropCloseBtn: 'キャンセル',
      cropTip: '切り抜き',
      croppedSaved: '切り抜き後の壁紙を保存しました',
      cropAnimSkipHint: 'アニメーション・動画は動きを保つため切り抜きをスキップしました',
    },
  };

  function locKey() {
    const k = window.__MMT_LOCALE;
    return I18N[k] ? k : 'zh-CN';
  }
  function wt(key, vars) {
    const dict = I18N[locKey()] || I18N['zh-CN'];
    let out = dict[key] || I18N['zh-CN'][key] || key;
    if (vars) {
      out = String(out).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
    }
    return out;
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }
  function fmtBytes(n) {
    const b = Math.max(0, Number(n) || 0);
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + String(r).padStart(2, '0');
  }
  function fmtCountdown(secFloat) {
    const s = Math.max(0, Math.ceil(secFloat));
    if (s < 60) return s + wt('unitSec');
    if (s < 3600) {
      const m = Math.floor(s / 60);
      const r = s % 60;
      return r ? `${m}${wt('unitMin')}${r}${wt('unitSec')}` : `${m}${wt('unitMin')}`;
    }
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m ? `${h}${wt('unitHour')}${m}${wt('unitMin')}` : `${h}${wt('unitHour')}`;
  }

  // ── 纯逻辑与安全校验函数（导出供测试复用）──
  const EXT_MAP = Object.freeze({
    png: { kind: 'image', ext: 'png', badge: 'PNG', mime: 'image/png', isAnimated: false },
    jpg: { kind: 'image', ext: 'jpg', badge: 'JPG', mime: 'image/jpeg', isAnimated: false },
    jpeg: { kind: 'image', ext: 'jpg', badge: 'JPG', mime: 'image/jpeg', isAnimated: false },
    webp: { kind: 'image', ext: 'webp', badge: 'WEBP', mime: 'image/webp', isAnimated: false },
    gif: { kind: 'image', ext: 'gif', badge: 'GIF', mime: 'image/gif', isAnimated: true },
    avif: { kind: 'image', ext: 'avif', badge: 'AVIF', mime: 'image/avif', isAnimated: false },
    mp4: { kind: 'video', ext: 'mp4', badge: 'MP4', mime: 'video/mp4', isAnimated: true },
    webm: { kind: 'video', ext: 'webm', badge: 'WEBM', mime: 'video/webm', isAnimated: true },
  });
  const MIME_TO_KEY = Object.freeze({
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  });

  function classifyMediaFile(file) {
    if (!file) return null;
    const rawName = String(file.name || '').trim();
    const mExt = rawName.toLowerCase().match(/\.([a-z0-9]{2,8})$/);
    const ext = mExt ? mExt[1] : '';
    const rawMime = String(file.type || '').split(';')[0].trim().toLowerCase();

    if (
      rawMime === 'image/svg+xml' ||
      rawMime.startsWith('text/') ||
      rawMime.includes('html') ||
      rawMime.includes('script')
    ) {
      return null;
    }

    const byExt = EXT_MAP[ext] || null;
    const byMime = MIME_TO_KEY[rawMime] ? EXT_MAP[MIME_TO_KEY[rawMime]] : null;

    if (byExt) {
      if (rawMime && rawMime !== 'application/octet-stream') {
        if (byMime && byMime.kind !== byExt.kind) return null;
        if (!byMime) return null;
      }
      return { ...byExt };
    }
    if (!ext && byMime) return { ...byMime };
    return null;
  }

  function isAnimatedWebpBytes(bytes) {
    if (!bytes || bytes.length < 21) return false;
    // RIFF....WEBP
    if (
      bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46 ||
      bytes[8] !== 0x57 || bytes[9] !== 0x45 || bytes[10] !== 0x42 || bytes[11] !== 0x50
    ) {
      return false;
    }
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const tag = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
      if (tag === 'VP8X' && pos + 8 < bytes.length && (bytes[pos + 8] & 0x02) !== 0) {
        return true;
      }
      if (tag === 'ANIM' || tag === 'ANMF') return true;
      const chunkLen = (bytes[pos + 4]) | (bytes[pos + 5] << 8) | (bytes[pos + 6] << 16) | ((bytes[pos + 7] << 24) >>> 0);
      const next = pos + 8 + (chunkLen >>> 0) + (chunkLen & 1);
      if (next <= pos + 8 || next > bytes.length + 128) break;
      pos = next;
    }
    return false;
  }

  async function inspectStaticOrAnimated(file, info) {
    if (!info || info.kind !== 'image' || info.ext !== 'webp' || !file || typeof file.slice !== 'function') {
      return info;
    }
    try {
      const slice = file.slice(0, 128);
      if (!slice || typeof slice.arrayBuffer !== 'function') return info;
      const buf = await slice.arrayBuffer();
      if (isAnimatedWebpBytes(new Uint8Array(buf))) {
        return { ...info, isAnimated: true };
      }
    } catch {}
    return info;
  }

  function computeChatViewportAspect() {
    try {
      const chatPage = document.getElementById('chat-page');
      if (chatPage && typeof chatPage.getBoundingClientRect === 'function') {
        const r = chatPage.getBoundingClientRect();
        if (r && r.width > 40 && r.height > 40) return r.width / r.height;
      }
      const chatArea = document.querySelector && document.querySelector('.chat-area');
      if (chatArea && typeof chatArea.getBoundingClientRect === 'function') {
        const r2 = chatArea.getBoundingClientRect();
        if (r2 && r2.width > 40 && r2.height > 40) return r2.width / r2.height;
      }
      if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
        return Math.max(0.45, Math.min(2.4, (window.innerWidth * 0.65) / window.innerHeight));
      }
    } catch {}
    return 16 / 10;
  }

  function computeInitialCropRect(imgW, imgH, targetAspect, focusY = 0.28) {
    const iw = Number(imgW);
    const ih = Number(imgH);
    if (!(iw > 0 && ih > 0)) return { x: 0, y: 0, w: 1, h: 1 };
    const ta = Number(targetAspect);
    if (!(ta > 0 && Number.isFinite(ta))) return { x: 0, y: 0, w: 1, h: 1 };

    const imgAspect = iw / ih;
    const f = Math.max(0, Math.min(1, Number.isFinite(focusY) ? focusY : 0.28));
    if (imgAspect >= ta) {
      const w = Math.max(0.04, Math.min(1, ta / imgAspect));
      return { x: (1 - w) / 2, y: 0, w, h: 1 };
    }
    const h = Math.max(0.04, Math.min(1, imgAspect / ta));
    const y = (1 - h) * f;
    return { x: 0, y: Math.max(0, Math.min(1 - h, y)), w: 1, h };
  }

  function clampCropRect(rect, targetAspect, imgW, imgH, mode = 'box', minFrac = 0.08) {
    const iw = Number(imgW) > 0 ? Number(imgW) : 1000;
    const ih = Number(imgH) > 0 ? Number(imgH) : 1000;
    const r = (rect && typeof rect === 'object') ? rect : { x: 0, y: 0, w: 1, h: 1 };
    const minF = Math.min(0.4, Math.max(0.02, Number(minFrac) || 0.08));

    let x = Number.isFinite(r.x) ? r.x : 0;
    let y = Number.isFinite(r.y) ? r.y : 0;
    let w = Number.isFinite(r.w) ? r.w : 1;
    let h = Number.isFinite(r.h) ? r.h : 1;

    if (mode === 'move') {
      w = Math.max(minF, Math.min(1, w));
      h = Math.max(minF, Math.min(1, h));
      x = Math.max(0, Math.min(1 - w, x));
      y = Math.max(0, Math.min(1 - h, y));
      return { x, y, w, h };
    }

    const ta = Number(targetAspect);
    if (!(ta > 0 && Number.isFinite(ta))) {
      w = Math.max(minF, Math.min(1, w));
      h = Math.max(minF, Math.min(1, h));
      x = Math.max(0, Math.min(1 - w, x));
      y = Math.max(0, Math.min(1 - h, y));
      return { x, y, w, h };
    }

    const normRatio = (ta * ih) / iw;
    x = Math.max(0, Math.min(1 - minF, x));
    y = Math.max(0, Math.min(1 - minF, y));
    w = Math.max(minF, Math.min(1, w));
    h = w / normRatio;

    if (h < minF) {
      h = Math.min(1, minF);
      w = h * normRatio;
    }
    if (w > 1) {
      w = 1;
      h = w / normRatio;
    }
    if (h > 1) {
      h = 1;
      w = h * normRatio;
    }
    if (x + w > 1) {
      if (mode === 'resize-fixed') {
        w = Math.max(minF, 1 - x);
        h = w / normRatio;
      } else {
        x = Math.max(0, 1 - w);
      }
    }
    if (y + h > 1) {
      if (mode === 'resize-fixed') {
        h = Math.max(minF, 1 - y);
        w = h * normRatio;
      } else {
        y = Math.max(0, 1 - h);
      }
    }
    x = Math.max(0, Math.min(1 - w, x));
    y = Math.max(0, Math.min(1 - h, y));
    return { x, y, w, h };
  }

  function cropRectToPixels(rect, imgW, imgH, maxDim = 3840) {
    const iw = Math.max(1, Math.round(Number(imgW) || 1));
    const ih = Math.max(1, Math.round(Number(imgH) || 1));
    const r = rect || { x: 0, y: 0, w: 1, h: 1 };
    const sx = Math.max(0, Math.min(iw - 1, Math.round((Number(r.x) || 0) * iw)));
    const sy = Math.max(0, Math.min(ih - 1, Math.round((Number(r.y) || 0) * ih)));
    const sw = Math.max(1, Math.min(iw - sx, Math.round((Number(r.w) || 1) * iw)));
    const sh = Math.max(1, Math.min(ih - sy, Math.round((Number(r.h) || 1) * ih)));
    const cap = Math.max(64, Math.round(Number(maxDim) || 3840));
    const scale = Math.max(sw, sh) > cap ? (cap / Math.max(sw, sh)) : 1;
    const dw = Math.max(1, Math.round(sw * scale));
    const dh = Math.max(1, Math.round(sh * scale));
    return { sx, sy, sw, sh, dw, dh };
  }

  const DEFAULT_CONFIG = Object.freeze({
    enabled: false,
    activeId: null,
    playlist: [],
    slideshowEnabled: false,
    intervalSec: 30,
    order: 'sequential',
    transition: 'fade',
    transitionMs: 700,
    advanceOnVideoEnd: false,
    fit: 'cover',
    scale: 100,
    posX: 50,
    posY: 50,
    blur: 0,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    dim: 18,
    bubbleOpacity: 94,
    glassBars: true,
    parallax: 0,
    paused: false,
    muted: true,
    volume: 50,
    playbackRate: 1,
    pauseWhenHidden: true,
  });

  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function clampConfig(raw) {
    const r = (raw && typeof raw === 'object') ? raw : {};
    const validFit = r.fit === 'contain' || r.fit === 'fill' || r.fit === 'center' ? r.fit : 'cover';
    const validOrder = r.order === 'shuffle' ? 'shuffle' : 'sequential';
    const validTr = ['fade', 'blur-fade', 'slide', 'zoom', 'none'].includes(r.transition) ? r.transition : 'fade';
    const plRaw = Array.isArray(r.playlist) ? r.playlist : [];
    const seen = new Set();
    const playlist = [];
    for (const id of plRaw) {
      const s = typeof id === 'string' ? id.trim() : '';
      if (s && !seen.has(s)) {
        seen.add(s);
        playlist.push(s);
      }
    }
    return {
      enabled: !!r.enabled,
      activeId: typeof r.activeId === 'string' && r.activeId.trim() ? r.activeId.trim() : null,
      playlist,
      slideshowEnabled: !!r.slideshowEnabled,
      intervalSec: Math.round(clampNum(r.intervalSec, 3, 86400, DEFAULT_CONFIG.intervalSec)),
      order: validOrder,
      transition: validTr,
      transitionMs: Math.round(clampNum(r.transitionMs, 0, 2000, DEFAULT_CONFIG.transitionMs)),
      advanceOnVideoEnd: !!r.advanceOnVideoEnd,
      fit: validFit,
      scale: Math.round(clampNum(r.scale, 100, 150, DEFAULT_CONFIG.scale)),
      posX: Math.round(clampNum(r.posX, 0, 100, DEFAULT_CONFIG.posX)),
      posY: Math.round(clampNum(r.posY, 0, 100, DEFAULT_CONFIG.posY)),
      blur: clampNum(r.blur, 0, 20, DEFAULT_CONFIG.blur),
      brightness: Math.round(clampNum(r.brightness, 30, 150, DEFAULT_CONFIG.brightness)),
      contrast: Math.round(clampNum(r.contrast, 50, 150, DEFAULT_CONFIG.contrast)),
      saturation: Math.round(clampNum(r.saturation, 0, 200, DEFAULT_CONFIG.saturation)),
      dim: Math.round(clampNum(r.dim, 0, 80, DEFAULT_CONFIG.dim)),
      bubbleOpacity: Math.round(clampNum(r.bubbleOpacity, 60, 100, DEFAULT_CONFIG.bubbleOpacity)),
      glassBars: r.glassBars === undefined ? true : !!r.glassBars,
      parallax: Math.round(clampNum(r.parallax, 0, 20, DEFAULT_CONFIG.parallax)),
      paused: !!r.paused,
      muted: r.muted === undefined ? true : !!r.muted,
      volume: Math.round(clampNum(r.volume, 0, 100, DEFAULT_CONFIG.volume)),
      playbackRate: Math.round(clampNum(r.playbackRate, 0.25, 2, DEFAULT_CONFIG.playbackRate) * 100) / 100,
      pauseWhenHidden: r.pauseWhenHidden === undefined ? true : !!r.pauseWhenHidden,
    };
  }

  function pickNextIndex(len, currentIdx, order, randFn) {
    if (!Number.isFinite(len) || len <= 0) return -1;
    if (len === 1) return 0;
    const validCur = Number.isInteger(currentIdx) && currentIdx >= 0 && currentIdx < len ? currentIdx : -1;
    if (order === 'shuffle') {
      const fn = typeof randFn === 'function' ? randFn : Math.random;
      const r = Math.min(0.999999, Math.max(0, Number(fn()) || 0));
      if (validCur >= 0) {
        const step = Math.floor(r * (len - 1));
        return (validCur + 1 + step) % len;
      }
      return Math.floor(r * len);
    }
    return (validCur + 1) % len;
  }

  function pickPrevIndex(len, currentIdx) {
    if (!Number.isFinite(len) || len <= 0) return -1;
    if (len === 1) return 0;
    const validCur = Number.isInteger(currentIdx) && currentIdx >= 0 && currentIdx < len ? currentIdx : 0;
    return (validCur - 1 + len) % len;
  }

  function parseConfigStore(rawStr) {
    let parsed = null;
    try { parsed = typeof rawStr === 'string' ? JSON.parse(rawStr || '{}') : rawStr; } catch {}
    const src = (parsed && typeof parsed === 'object') ? parsed : {};
    const out = {
      version: 1,
      global: clampConfig(src.global),
      byChat: {},
    };
    if (src.byChat && typeof src.byChat === 'object') {
      for (const [cid, val] of Object.entries(src.byChat)) {
        if (!cid || !val || typeof val !== 'object') continue;
        const cfg = clampConfig(val);
        out.byChat[cid] = {
          useGlobal: val.useGlobal === undefined ? true : !!val.useGlobal,
          ...cfg,
        };
      }
    }
    return out;
  }

  function resolveEffectiveConfig(store, chatId) {
    const s = store || { version: 1, global: clampConfig(), byChat: {} };
    if (!chatId) {
      return { scope: 'global', useGlobal: true, config: clampConfig(s.global) };
    }
    const entry = s.byChat && s.byChat[String(chatId)];
    if (entry && entry.useGlobal === false) {
      return { scope: 'chat', useGlobal: false, config: clampConfig(entry) };
    }
    return { scope: 'chat', useGlobal: true, config: clampConfig(s.global) };
  }

  function loadStore() {
    try {
      return parseConfigStore(localStorage.getItem(CFG_LS_KEY) || '{}');
    } catch {
      return parseConfigStore('{}');
    }
  }
  let saveStoreTimer = null;
  function saveStore(store, immediate = true) {
    if (saveStoreTimer) {
      clearTimeout(saveStoreTimer);
      saveStoreTimer = null;
    }
    if (!immediate) {
      saveStoreTimer = setTimeout(() => {
        saveStoreTimer = null;
        try { localStorage.setItem(CFG_LS_KEY, JSON.stringify(store)); } catch {}
      }, 200);
      return;
    }
    try {
      localStorage.setItem(CFG_LS_KEY, JSON.stringify(store));
    } catch {}
  }

  // ── IndexedDB 媒体仓（v2 拆分 assets_meta / assets_blobs，列举与重命名不再反序列化多 MB 视频）──
  let dbPromise = null;
  function hasIndexedDB() {
    return typeof indexedDB !== 'undefined' && indexedDB && typeof indexedDB.open === 'function';
  }
  function extractMetaRecord(v) {
    const o = v || {};
    return {
      id: o.id,
      name: o.name,
      kind: o.kind,
      ext: o.ext,
      badge: o.badge,
      mime: o.mime,
      isAnimated: !!o.isAnimated,
      size: o.size || 0,
      width: o.width || 0,
      height: o.height || 0,
      duration: o.duration || 0,
      createdAt: o.createdAt || 0,
      thumbBlob: o.thumbBlob || null,
    };
  }
  function openDb() {
    if (!hasIndexedDB()) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return false;
        settled = true;
        resolve(val);
        return true;
      };
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          const tx = ev.target.transaction;
          let metaStore;
          if (!db.objectStoreNames.contains(META_STORE_NAME)) {
            metaStore = db.createObjectStore(META_STORE_NAME, { keyPath: 'id' });
            metaStore.createIndex('byCreatedAt', 'createdAt', { unique: false });
          } else {
            metaStore = tx.objectStore(META_STORE_NAME);
          }
          let blobStore;
          if (!db.objectStoreNames.contains(BLOB_STORE_NAME)) {
            blobStore = db.createObjectStore(BLOB_STORE_NAME, { keyPath: 'id' });
          } else {
            blobStore = tx.objectStore(BLOB_STORE_NAME);
          }
          // 从 v1 单表平滑迁移至 v2 拆分表（仅全部写入成功才删除旧表，避免半迁移丢图）
          if (db.objectStoreNames.contains(STORE_NAME)) {
            try {
              const oldStore = tx.objectStore(STORE_NAME);
              let migrationErrors = 0;
              const curReq = oldStore.openCursor();
              curReq.onerror = () => { migrationErrors += 1; };
              curReq.onsuccess = (ce) => {
                const cursor = ce.target.result;
                if (!cursor) {
                  if (migrationErrors === 0) {
                    try { db.deleteObjectStore(STORE_NAME); } catch {}
                  }
                  return;
                }
                const rec = cursor.value || {};
                if (rec.id) {
                  try {
                    const p1 = metaStore.put(extractMetaRecord(rec));
                    if (p1) p1.onerror = () => { migrationErrors += 1; };
                  } catch { migrationErrors += 1; }
                  if (rec.blob) {
                    try {
                      const p2 = blobStore.put({ id: rec.id, blob: rec.blob });
                      if (p2) p2.onerror = () => { migrationErrors += 1; };
                    } catch { migrationErrors += 1; }
                  }
                }
                cursor.continue();
              };
            } catch {}
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          if (!finish(db)) {
            try { db.close(); } catch {}
            return;
          }
          if (db) {
            db.onclose = () => { dbPromise = null; };
            db.onversionchange = () => {
              try { db.close(); } catch {}
              dbPromise = null;
            };
          }
        };
        req.onerror = () => { dbPromise = null; finish(null); };
        req.onblocked = () => { dbPromise = null; finish(null); };
      } catch {
        dbPromise = null;
        finish(null);
      }
    });
    return dbPromise;
  }

  function hasSplitStores(db) {
    return !!(db && db.objectStoreNames && db.objectStoreNames.contains(META_STORE_NAME) && db.objectStoreNames.contains(BLOB_STORE_NAME));
  }

  async function dbPutAsset(asset) {
    const db = await openDb();
    if (!db || !asset || !asset.id) return false;
    return new Promise((resolve) => {
      try {
        if (hasSplitStores(db)) {
          const tx = db.transaction([META_STORE_NAME, BLOB_STORE_NAME], 'readwrite');
          tx.objectStore(META_STORE_NAME).put(extractMetaRecord(asset));
          if (asset.blob) tx.objectStore(BLOB_STORE_NAME).put({ id: asset.id, blob: asset.blob });
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } else {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(asset);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        }
      } catch {
        resolve(false);
      }
    });
  }

  async function dbUpdateAssetMeta(id, patch) {
    if (!id) return false;
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const targetStore = hasSplitStores(db) ? META_STORE_NAME : STORE_NAME;
        const tx = db.transaction(targetStore, 'readwrite');
        const st = tx.objectStore(targetStore);
        const getReq = st.get(id);
        getReq.onsuccess = () => {
          const rec = getReq.result;
          if (!rec) { resolve(false); return; }
          st.put(Object.assign({}, rec, patch || {}));
        };
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function dbGetAsset(id) {
    if (!id) return null;
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        if (hasSplitStores(db)) {
          const tx = db.transaction([META_STORE_NAME, BLOB_STORE_NAME], 'readonly');
          let meta = null;
          let blobRec = null;
          tx.objectStore(META_STORE_NAME).get(id).onsuccess = (ev) => { meta = ev.target.result || null; };
          tx.objectStore(BLOB_STORE_NAME).get(id).onsuccess = (ev) => { blobRec = ev.target.result || null; };
          tx.oncomplete = () => {
            if (!meta) { resolve(null); return; }
            resolve(Object.assign({}, meta, { blob: blobRec ? blobRec.blob : null }));
          };
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } else {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        }
      } catch {
        resolve(null);
      }
    });
  }

  async function dbListAssetsMeta() {
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const targetStore = hasSplitStores(db) ? META_STORE_NAME : STORE_NAME;
        const tx = db.transaction(targetStore, 'readonly');
        tx.onerror = () => resolve([]);
        tx.onabort = () => resolve([]);
        const st = tx.objectStore(targetStore);
        if (typeof st.getAll === 'function' && hasSplitStores(db)) {
          const req = st.getAll();
          req.onsuccess = (ev) => {
            const arr = Array.isArray(ev.target.result) ? ev.target.result : [];
            resolve(arr.map(extractMetaRecord));
          };
          req.onerror = () => resolve([]);
          return;
        }
        const out = [];
        const req = typeof st.openCursor === 'function' ? st.openCursor() : st.getAll();
        req.onsuccess = (ev) => {
          const res = ev.target.result;
          if (typeof st.openCursor === 'function') {
            if (!res) { resolve(out); return; }
            out.push(extractMetaRecord(res.value));
            res.continue();
          } else {
            const arr = Array.isArray(res) ? res : [];
            for (const v of arr) out.push(extractMetaRecord(v));
            resolve(out);
          }
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  async function dbDeleteAsset(id) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        if (hasSplitStores(db)) {
          const tx = db.transaction([META_STORE_NAME, BLOB_STORE_NAME], 'readwrite');
          tx.objectStore(META_STORE_NAME).delete(id);
          tx.objectStore(BLOB_STORE_NAME).delete(id);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } else {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(id);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        }
      } catch {
        resolve(false);
      }
    });
  }

  async function dbClearAssets() {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        if (hasSplitStores(db)) {
          const tx = db.transaction([META_STORE_NAME, BLOB_STORE_NAME], 'readwrite');
          tx.objectStore(META_STORE_NAME).clear();
          tx.objectStore(BLOB_STORE_NAME).clear();
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } else {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).clear();
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        }
      } catch {
        resolve(false);
      }
    });
  }

  function makeUrl(blob) {
    if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
    try { return URL.createObjectURL(blob); } catch { return ''; }
  }
  function dropUrl(url) {
    if (!url || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
    try { URL.revokeObjectURL(url); } catch {}
  }

  async function extractMetaAndThumb(file, info) {
    let width = 0;
    let height = 0;
    let duration = 0;
    let thumbBlob = null;
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document.createElement !== 'function') {
      return { width, height, duration, thumbBlob };
    }
    const tempUrl = makeUrl(file);
    if (!tempUrl) return { width, height, duration, thumbBlob };
    try {
      if (info.kind === 'image') {
        await new Promise((resolve) => {
          const img = new Image();
          let finished = false;
          let tid = null;
          const done = () => {
            if (finished) return;
            finished = true;
            if (tid) { clearTimeout(tid); tid = null; }
            img.onload = null;
            img.onerror = null;
            resolve();
          };
          img.onload = async () => {
            width = img.naturalWidth || 0;
            height = img.naturalHeight || 0;
            try {
              const maxW = 320;
              const ratio = width > maxW ? (maxW / width) : 1;
              const cw = Math.max(1, Math.round((width || 320) * ratio));
              const ch = Math.max(1, Math.round((height || 180) * ratio));
              const cvs = document.createElement('canvas');
              cvs.width = cw;
              cvs.height = ch;
              const ctx = cvs.getContext && cvs.getContext('2d');
              if (ctx) {
                ctx.drawImage(img, 0, 0, cw, ch);
                await new Promise((r2) => {
                  if (typeof cvs.toBlob === 'function') cvs.toBlob((b) => { thumbBlob = b || null; r2(); }, 'image/webp', 0.8);
                  else r2();
                });
              }
              cvs.width = 0;
              cvs.height = 0;
            } catch {}
            done();
          };
          img.onerror = done;
          img.src = tempUrl;
          tid = setTimeout(done, 2500);
        });
      } else if (info.kind === 'video') {
        await new Promise((resolve) => {
          const v = document.createElement('video');
          let finished = false;
          let tid = null;
          let fallbackTid = null;
          const done = () => {
            if (finished) return;
            finished = true;
            if (tid) { clearTimeout(tid); tid = null; }
            if (fallbackTid) { clearTimeout(fallbackTid); fallbackTid = null; }
            try {
              v.onloadedmetadata = null;
              v.onseeked = null;
              v.onloadeddata = null;
              v.onerror = null;
              v.pause(); v.removeAttribute('src'); v.load();
            } catch {}
            resolve();
          };
          v.muted = true;
          v.playsInline = true;
          v.preload = 'metadata';
          v.onloadedmetadata = () => {
            width = v.videoWidth || 0;
            height = v.videoHeight || 0;
            duration = Number.isFinite(v.duration) ? v.duration : 0;
            try {
              v.currentTime = Math.min(0.4, (duration || 1) * 0.1);
            } catch {}
          };
          const capture = async () => {
            try {
              width = v.videoWidth || width;
              height = v.videoHeight || height;
              const maxW = 320;
              const ratio = width > maxW ? (maxW / width) : 1;
              const cw = Math.max(1, Math.round((width || 320) * ratio));
              const ch = Math.max(1, Math.round((height || 180) * ratio));
              const cvs = document.createElement('canvas');
              cvs.width = cw;
              cvs.height = ch;
              const ctx = cvs.getContext && cvs.getContext('2d');
              if (ctx && width && height) {
                ctx.drawImage(v, 0, 0, cw, ch);
                await new Promise((r2) => {
                  if (typeof cvs.toBlob === 'function') cvs.toBlob((b) => { thumbBlob = b || null; r2(); }, 'image/webp', 0.8);
                  else r2();
                });
              }
              cvs.width = 0;
              cvs.height = 0;
            } catch {}
            done();
          };
          v.onseeked = capture;
          v.onloadeddata = () => { fallbackTid = setTimeout(() => { if (!finished) capture(); }, 180); };
          v.onerror = done;
          v.src = tempUrl;
          tid = setTimeout(done, 4000);
        });
      }
    } finally {
      dropUrl(tempUrl);
    }
    return { width, height, duration, thumbBlob };
  }

  // ── 轻提示 Toast ──
  function toast(msg, ok = true) {
    try {
      document.querySelectorAll('.mmt-wp-toast').forEach((n) => n.remove());
      const el = document.createElement('div');
      el.className = 'mmt-wp-toast' + (ok ? '' : ' err');
      el.textContent = String(msg || '');
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3400);
    } catch {}
  }

  // ── 全局运行状态 ──
  let store = loadStore();
  let libraryMeta = []; // metadata list without large blobs
  const thumbUrls = new Map(); // id -> objectURL
  let currentChatId = null;
  let editScope = 'chat'; // 'chat' | 'global'
  let overlayOpen = false;
  let peekMode = false;
  let activeInspectorTab = 'visual'; // 'visual' | 'video' | 'slideshow'
  let activeMobileTab = 'library'; // 'library' | 'visual' | 'slideshow' (on < 780px)
  let libFilter = 'all'; // 'all' | 'image' | 'gif' | 'video'
  let libQuery = '';
  let libSort = 'newest'; // 'newest' | 'name' | 'size'
  let confirmClearMode = false;
  let renamingId = null;
  let hoverPreviewUrl = '';
  let hoverPreviewId = null;

  // Stage A/B slots
  let activeSlot = 'a';
  let loadedAssetId = null;
  let loadedSlot = null;
  const slotState = {
    a: { url: '', mediaEl: null, kind: '' },
    b: { url: '', mediaEl: null, kind: '' },
  };
  let backdropUrl = '';
  let loadSeq = 0;
  let swapCleanupTimer = null;

  // Slideshow timer state
  let remainingMs = 0;
  let slideshowLastTick = 0;
  let slideshowInterval = null;
  let slideshowIntervalMs = 0;
  let hiddenPaused = false;
  let parallaxRaf = 0;
  let targetPx = 0;
  let targetPy = 0;

  // ── 注入样式 ──
  function ensureStyles() {
    if (document.getElementById('mmt-wp-style')) return;
    const st = document.createElement('style');
    st.id = 'mmt-wp-style';
    st.textContent = `
      .chat-tool-btn.wp-active { background: rgba(255, 255, 255, 0.36); }
      .mmt-wp-stage {
        position: absolute; inset: 0; z-index: 0; overflow: hidden;
        pointer-events: none; background: transparent;
      }
      .mmt-wp-backdrop {
        display: none;
        position: absolute; inset: -24px; background-size: cover; background-position: center;
        filter: blur(26px) brightness(0.72) saturate(1.15); transform: scale(1.12);
        opacity: 0; transition: opacity 0.35s ease; pointer-events: none; z-index: 0;
      }
      .mmt-wp-backdrop.visible { display: block; opacity: 1; }
      .mmt-wp-slot {
        position: absolute; inset: 0; z-index: 1; pointer-events: none;
        opacity: 0;
      }
      .mmt-wp-slot.active { opacity: 1; z-index: 2; }
      .mmt-wp-slot.leaving { z-index: 1; will-change: opacity, transform; }
      .mmt-wp-media {
        width: 100%; height: 100%; display: block;
        transform-origin: center center;
        filter: var(--mmt-wp-filter, none);
        transform: var(--mmt-wp-transform, translate3d(0,0,0) scale(1));
        object-position: var(--mmt-wp-pos, 50% 50%);
        object-fit: var(--mmt-wp-fit, cover);
      }
      .mmt-wp-media.fit-center {
        object-fit: none;
      }
      .mmt-wp-scrim {
        position: absolute; inset: 0; z-index: 3; pointer-events: none;
        background: rgba(0, 0, 0, var(--mmt-wp-dim, 0.18));
        transition: background-color 0.15s linear;
      }

      /* 聊天层透明与毛玻璃氛围（严格局限 #chat-page.mmt-has-wp） */
      #chat-page.mmt-has-wp { background: #141720 !important; }
      html #chat-page.mmt-has-wp .chat-content,
      html.mmt-dark #chat-page.mmt-has-wp .chat-content {
        background: transparent !important; background-color: transparent !important;
        position: relative; z-index: 5;
      }
      #chat-page.mmt-has-wp .playback-bar { position: relative; z-index: 19; }
      #chat-page.mmt-has-wp .chat-input-area { position: relative; z-index: 20; }

      html #chat-page.mmt-has-wp.mmt-wp-glass .chat-header,
      html.mmt-dark #chat-page.mmt-has-wp.mmt-wp-glass .chat-header {
        background: rgba(240, 138, 156, 0.78) !important;
        backdrop-filter: blur(14px) saturate(1.3);
        -webkit-backdrop-filter: blur(14px) saturate(1.3);
        border-bottom: 1px solid rgba(255, 255, 255, 0.16);
      }
      html.mmt-dark #chat-page.mmt-has-wp.mmt-wp-glass .chat-header {
        background: rgba(198, 93, 117, 0.76) !important;
      }
      html #chat-page.mmt-has-wp.mmt-wp-glass .chat-input-area {
        background: rgba(255, 255, 255, 0.80) !important;
        backdrop-filter: blur(14px) saturate(1.25);
        -webkit-backdrop-filter: blur(14px) saturate(1.25);
        border-top: 1px solid rgba(0, 0, 0, 0.06);
      }
      html.mmt-dark #chat-page.mmt-has-wp.mmt-wp-glass .chat-input-area {
        background: rgba(24, 24, 28, 0.80) !important;
        border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
      }

      /* 气泡透明调节 + 壁纸上可读性提升 */
      #chat-page.mmt-has-wp .box-name {
        color: #f8fafc !important;
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.65);
      }
      #chat-page.mmt-has-wp .narration1,
      html.mmt-dark #chat-page.mmt-has-wp .narration1 {
        background: rgba(15, 18, 28, 0.42) !important;
        color: rgba(245, 248, 255, 0.92) !important;
        text-shadow: 0 1px 4px rgba(0, 0, 0, 0.72);
      }
      html #chat-page.mmt-has-wp .msg-bubble,
      html.mmt-dark #chat-page.mmt-has-wp .msg-bubble,
      html #chat-page.mmt-has-wp .typing-bubble,
      html.mmt-dark #chat-page.mmt-has-wp .typing-bubble {
        background: color-mix(in srgb, var(--student-bubble) var(--mmt-wp-bubble-pct, 94%), transparent) !important;
      }
      html #chat-page.mmt-has-wp .msg-box.sensei .msg-bubble,
      html.mmt-dark #chat-page.mmt-has-wp .msg-box.sensei .msg-bubble {
        background: color-mix(in srgb, var(--sensei-bubble) var(--mmt-wp-bubble-pct, 94%), transparent) !important;
      }
      #chat-page.mmt-has-wp .msg-box.student .box-items > .msg-item:first-child .msg-bubble::before,
      #chat-page.mmt-has-wp .typing-box .typing-bubble::before {
        border-right-color: color-mix(in srgb, var(--student-bubble) var(--mmt-wp-bubble-pct, 94%), transparent);
      }
      #chat-page.mmt-has-wp .msg-box.sensei .box-items > .msg-item:first-child .msg-bubble::before {
        border-left-color: color-mix(in srgb, var(--sensei-bubble) var(--mmt-wp-bubble-pct, 94%), transparent);
      }

      /* Toast */
      .mmt-wp-toast {
        position: fixed; top: 56px; left: 50%; transform: translateX(-50%);
        z-index: 10050; background: rgba(34, 160, 96, 0.95); color: #fff;
        font-size: 12px; font-weight: 600; padding: 8px 14px; border-radius: 10px;
        max-width: 86%; box-shadow: 0 6px 20px rgba(0,0,0,0.28); pointer-events: none;
      }
      .mmt-wp-toast.err { background: rgba(220, 58, 58, 0.95); }

      /* ── Wallpaper Engine 风格 Studio 弹窗 ── */
      #mmt-wp-overlay {
        position: fixed; inset: 0; z-index: 9200;
        background: rgba(14, 16, 24, 0.56); backdrop-filter: blur(6px);
        display: none; align-items: center; justify-content: center; padding: 14px;
        font-family: inherit;
      }
      #mmt-wp-overlay.open { display: flex; }
      #mmt-wp-overlay.mmt-wp-peek {
        background: transparent; backdrop-filter: none;
        align-items: flex-end; justify-content: flex-end; pointer-events: none;
        padding: 14px 14px calc(68px + env(safe-area-inset-bottom));
      }
      .mmt-wp-win {
        width: min(980px, 100%); height: min(690px, 92vh);
        background: rgba(252, 252, 255, 0.96); color: #1e293b;
        border: 1px solid rgba(148, 163, 184, 0.35); border-radius: 16px;
        box-shadow: 0 24px 64px rgba(10, 14, 26, 0.36);
        display: flex; flex-direction: column; overflow: hidden;
        position: relative;
      }
      html.mmt-dark .mmt-wp-win {
        background: rgba(20, 22, 31, 0.96); color: #f1f5f9;
        border-color: rgba(148, 163, 184, 0.18);
      }
      #mmt-wp-overlay.mmt-wp-peek .mmt-wp-win {
        display: none;
      }
      .mmt-wp-peek-hud {
        display: none; width: min(340px, calc(100vw - 28px)); pointer-events: auto;
        background: rgba(20, 23, 33, 0.88); color: #f1f5f9;
        backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 14px;
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.42);
        padding: 10px 12px; flex-direction: column; gap: 8px;
      }
      #mmt-wp-overlay.mmt-wp-peek .mmt-wp-peek-hud { display: flex; }
      .mmt-wp-peek-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        font-size: 12px; font-weight: 700;
      }
      .mmt-wp-peek-row {
        display: grid; grid-template-columns: 74px 1fr 38px; align-items: center; gap: 8px;
        font-size: 11px;
      }
      .mmt-wp-peek-row input[type=range] { width: 100%; accent-color: #f08a9c; }

      .mmt-wp-win.drag-over::after {
        content: attr(data-drop-hint);
        position: absolute; inset: 10px; z-index: 40; border-radius: 12px;
        border: 2px dashed #f08a9c; background: rgba(240, 138, 156, 0.16);
        backdrop-filter: blur(4px); color: #f08a9c; font-weight: 700; font-size: 15px;
        display: flex; align-items: center; justify-content: center; text-align: center; padding: 20px;
      }

      /* 顶栏 */
      .mmt-wp-topbar {
        display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
        padding: 10px 14px; border-bottom: 1px solid rgba(148, 163, 184, 0.22);
        background: rgba(248, 250, 252, 0.88); flex-shrink: 0;
      }
      html.mmt-dark .mmt-wp-topbar { background: rgba(26, 29, 40, 0.92); }
      .mmt-wp-brand { display: flex; align-items: center; gap: 7px; font-size: 14px; font-weight: 700; color: #e56d84; }
      .mmt-wp-brand svg { width: 18px; height: 18px; fill: currentColor; }
      .mmt-wp-seg {
        display: inline-flex; padding: 2px; border-radius: 10px;
        background: rgba(148, 163, 184, 0.18); gap: 2px;
      }
      .mmt-wp-seg button {
        border: none; background: transparent; color: inherit; font-size: 11.5px; font-weight: 600;
        padding: 4px 9px; border-radius: 8px; cursor: pointer; opacity: 0.78; font-family: inherit;
      }
      .mmt-wp-seg button.active { background: #e56d84; color: #fff; opacity: 1; }
      .mmt-wp-top-spacer { flex: 1; min-width: 8px; }
      .mmt-wp-btn {
        border: 1px solid rgba(148, 163, 184, 0.34); background: rgba(255, 255, 255, 0.72);
        color: inherit; border-radius: 9px; padding: 5px 10px; font-size: 12px; font-weight: 600;
        cursor: pointer; display: inline-flex; align-items: center; gap: 5px; font-family: inherit;
        transition: filter 0.12s, background 0.12s;
      }
      html.mmt-dark .mmt-wp-btn { background: rgba(39, 43, 58, 0.9); border-color: rgba(148, 163, 184, 0.24); }
      .mmt-wp-btn:hover { filter: brightness(0.96); }
      .mmt-wp-btn.primary { background: #e56d84; color: #fff; border-color: #e56d84; }
      .mmt-wp-btn.danger { color: #ef4444; border-color: rgba(239, 68, 68, 0.4); }
      .mmt-wp-btn.icon-only { padding: 5px 8px; }

      .mmt-wp-mob-tabs {
        display: none; gap: 4px; padding: 6px 12px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.18); flex-shrink: 0;
      }
      .mmt-wp-mob-tabs button {
        flex: 1; border: none; background: rgba(148, 163, 184, 0.14); color: inherit;
        border-radius: 8px; padding: 6px 8px; font-size: 12px; font-weight: 600; cursor: pointer;
      }
      .mmt-wp-mob-tabs button.active { background: #e56d84; color: #fff; }

      /* 主体分栏 */
      .mmt-wp-main {
        flex: 1; min-height: 0; display: grid; grid-template-columns: 1.35fr 1fr; overflow: hidden;
      }
      .mmt-wp-lib-col {
        display: flex; flex-direction: column; min-height: 0; padding: 10px 12px;
        border-right: 1px solid rgba(148, 163, 184, 0.2); overflow: hidden;
      }
      .mmt-wp-toolbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
      .mmt-wp-search {
        flex: 1; min-width: 120px; padding: 5px 10px; border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.35); background: rgba(255, 255, 255, 0.72);
        color: inherit; font-size: 12px; outline: none; font-family: inherit;
      }
      html.mmt-dark .mmt-wp-search { background: rgba(30, 34, 48, 0.9); }
      .mmt-wp-select {
        padding: 5px 8px; border-radius: 8px; border: 1px solid rgba(148, 163, 184, 0.35);
        background: rgba(255, 255, 255, 0.8); color: inherit; font-size: 11.5px; font-family: inherit;
      }
      html.mmt-dark .mmt-wp-select { background: rgba(30, 34, 48, 0.95); }
      .mmt-wp-chips { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 8px; align-items: center; }
      .mmt-wp-chip {
        border: 1px solid rgba(148, 163, 184, 0.28); background: transparent; color: inherit;
        border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 600; cursor: pointer;
      }
      .mmt-wp-chip.active { background: #e56d84; color: #fff; border-color: #e56d84; }
      .mmt-wp-usage { margin-left: auto; font-size: 11px; opacity: 0.7; }

      .mmt-wp-grid {
        flex: 1; min-height: 0; overflow-y: auto;
        display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 9px; align-content: start; padding-right: 2px;
      }
      .mmt-wp-empty {
        grid-column: 1 / -1; border: 2px dashed rgba(148, 163, 184, 0.32); border-radius: 12px;
        padding: 36px 16px; text-align: center; font-size: 12.5px; line-height: 1.7; opacity: 0.76;
        white-space: pre-line; cursor: pointer;
      }
      .mmt-wp-card {
        border: 2px solid transparent; border-radius: 10px; overflow: hidden;
        background: rgba(148, 163, 184, 0.12); cursor: pointer; display: flex; flex-direction: column;
        transition: border-color 0.14s, transform 0.12s;
      }
      .mmt-wp-card:hover { transform: translateY(-1px); border-color: rgba(229, 109, 132, 0.55); }
      .mmt-wp-card.active { border-color: #e56d84; box-shadow: 0 0 0 2px rgba(229, 109, 132, 0.22); }
      .mmt-wp-thumb-wrap {
        position: relative; width: 100%; aspect-ratio: 16 / 10; background: #0f131d; overflow: hidden;
      }
      .mmt-wp-thumb-img, .mmt-wp-thumb-hover-vid {
        position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block;
      }
      .mmt-wp-badge {
        position: absolute; left: 5px; top: 5px; padding: 1px 6px; border-radius: 6px;
        background: rgba(15, 19, 29, 0.78); color: #fff; font-size: 10px; font-weight: 700;
      }
      .mmt-wp-meta-pill {
        position: absolute; right: 5px; bottom: 5px; padding: 1px 6px; border-radius: 6px;
        background: rgba(15, 19, 29, 0.75); color: #e2e8f0; font-size: 10px;
      }
      .mmt-wp-card-foot {
        padding: 6px 7px; display: flex; flex-direction: column; gap: 4px;
      }
      .mmt-wp-card-title-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
      .mmt-wp-card-name {
        flex: 1; min-width: 0; font-size: 11.5px; font-weight: 600;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .mmt-wp-rename-input {
        flex: 1; min-width: 0; font-size: 11px; padding: 2px 5px; border-radius: 5px;
        border: 1px solid #e56d84; background: #fff; color: #111;
      }
      html.mmt-dark .mmt-wp-rename-input { background: #1e2230; color: #f8fafc; }
      .mmt-wp-card-actions { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
      .mmt-wp-qcheck {
        display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; cursor: pointer;
        user-select: none;
      }
      .mmt-wp-mini-btns { display: flex; gap: 4px; }
      .mmt-wp-mini-ico {
        border: none; background: rgba(148, 163, 184, 0.2); color: inherit;
        border-radius: 5px; width: 22px; height: 20px; font-size: 11px; cursor: pointer;
        display: inline-flex; align-items: center; justify-content: center;
      }
      .mmt-wp-mini-ico.del:hover { background: rgba(239, 68, 68, 0.25); color: #ef4444; }

      /* 右侧检查器 */
      .mmt-wp-insp-col {
        display: flex; flex-direction: column; min-height: 0; padding: 10px 12px; overflow: hidden;
      }
      .mmt-wp-preview-box {
        position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden;
        background: #141720; border: 1px solid rgba(148, 163, 184, 0.28); cursor: grab;
        flex-shrink: 0; touch-action: none;
      }
      .mmt-wp-preview-box:active { cursor: grabbing; }
      .mmt-wp-preview-media {
        width: 100%; height: 100%; display: block; pointer-events: none;
      }
      .mmt-wp-preview-scrim {
        position: absolute; inset: 0; pointer-events: none;
      }
      .mmt-wp-preview-bubbles {
        position: absolute; inset: 8px; pointer-events: none; display: flex;
        flex-direction: column; justify-content: flex-end; gap: 5px;
      }
      .mmt-wp-pb {
        max-width: 72%; padding: 4px 8px; border-radius: 9px; font-size: 10px; color: #fff;
      }
      .mmt-wp-pb.stu { align-self: flex-start; background: var(--student-bubble, #4c5a6e); }
      .mmt-wp-pb.sen { align-self: flex-end; background: var(--sensei-bubble, #4b8ac9); }
      .mmt-wp-preview-hint {
        font-size: 10.5px; opacity: 0.72; margin: 5px 0 7px; text-align: center;
      }

      .mmt-wp-tabs { display: flex; gap: 4px; margin-bottom: 8px; flex-shrink: 0; }
      .mmt-wp-tabs button {
        flex: 1; border: 1px solid rgba(148, 163, 184, 0.24); background: transparent; color: inherit;
        border-radius: 8px; padding: 5px 6px; font-size: 11.5px; font-weight: 600; cursor: pointer;
      }
      .mmt-wp-tabs button.active { background: #e56d84; color: #fff; border-color: #e56d84; }

      .mmt-wp-insp-body {
        flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 9px;
        padding-right: 3px;
      }
      .mmt-wp-field { display: flex; flex-direction: column; gap: 3px; }
      .mmt-wp-field-head { display: flex; justify-content: space-between; font-size: 11.5px; font-weight: 600; }
      .mmt-wp-field-val { opacity: 0.78; font-variant-numeric: tabular-nums; }
      .mmt-wp-field input[type=range] { width: 100%; accent-color: #e56d84; cursor: pointer; }
      .mmt-wp-row-toggle {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 600;
      }
      .mmt-wp-row-toggle input[type=checkbox] { accent-color: #e56d84; width: 16px; height: 16px; cursor: pointer; }
      .mmt-wp-presets { display: flex; flex-wrap: wrap; gap: 4px; }
      .mmt-wp-presets button {
        border: 1px solid rgba(148, 163, 184, 0.3); background: transparent; color: inherit;
        border-radius: 7px; padding: 3px 8px; font-size: 11px; cursor: pointer;
      }
      .mmt-wp-presets button.active { background: #e56d84; color: #fff; border-color: #e56d84; }
      .mmt-wp-custom-int { display: flex; gap: 6px; align-items: center; margin-top: 4px; }
      .mmt-wp-custom-int input {
        width: 74px; padding: 4px 7px; border-radius: 7px; border: 1px solid rgba(148, 163, 184, 0.35);
        background: rgba(255,255,255,0.75); color: inherit; font-size: 12px;
      }
      html.mmt-dark .mmt-wp-custom-int input { background: rgba(30,34,48,0.9); }

      /* 底部 Dock 播放列表 */
      .mmt-wp-dock {
        border-top: 1px solid rgba(148, 163, 184, 0.22); padding: 8px 12px;
        background: rgba(248, 250, 252, 0.88); display: flex; flex-direction: column; gap: 6px; flex-shrink: 0;
      }
      html.mmt-dark .mmt-wp-dock { background: rgba(26, 29, 40, 0.94); }
      .mmt-wp-dock-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; }
      .mmt-wp-progress-wrap {
        flex: 1; min-width: 90px; height: 6px; border-radius: 999px;
        background: rgba(148, 163, 184, 0.24); overflow: hidden;
      }
      .mmt-wp-progress-fill { height: 100%; background: #e56d84; width: 0%; transition: width 0.22s linear; }
      .mmt-wp-queue-strip {
        display: flex; gap: 7px; overflow-x: auto; padding-bottom: 2px; align-items: center; min-height: 48px;
      }
      .mmt-wp-qitem {
        position: relative; flex-shrink: 0; width: 78px; border-radius: 8px; overflow: hidden;
        border: 2px solid transparent; background: #141720; cursor: pointer;
      }
      .mmt-wp-qitem.active { border-color: #e56d84; }
      .mmt-wp-qitem img { width: 100%; height: 42px; object-fit: cover; display: block; }
      .mmt-wp-qbar {
        display: flex; justify-content: space-between; background: rgba(15, 19, 29, 0.85); color: #fff;
        font-size: 10px; padding: 1px 3px;
      }
      .mmt-wp-qbar button {
        border: none; background: transparent; color: #e2e8f0; font-size: 10px; cursor: pointer; padding: 0 2px;
      }

      /* 转场动画关键帧 */
      @keyframes wpFadeIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes wpBlurIn { from { opacity: 0; filter: blur(18px); transform: scale(1.03); } to { opacity: 1; filter: blur(0); transform: scale(1); } }
      @keyframes wpSlideIn { from { opacity: 0; transform: translateX(32px); } to { opacity: 1; transform: translateX(0); } }
      @keyframes wpZoomIn { from { opacity: 0; transform: scale(1.07); } to { opacity: 1; transform: scale(1); } }

      @media (max-width: 779px) {
        .mmt-wp-mob-tabs { display: flex; }
        .mmt-wp-main { grid-template-columns: 1fr; }
        .mmt-wp-lib-col { border-right: none; display: none; }
        .mmt-wp-insp-col { display: none; }
        .mmt-wp-win[data-mob-tab="library"] .mmt-wp-lib-col { display: flex; }
        .mmt-wp-win[data-mob-tab="visual"] .mmt-wp-insp-col,
        .mmt-wp-win[data-mob-tab="slideshow"] .mmt-wp-insp-col { display: flex; }
      }

      /* 静态壁纸交互裁切弹窗 */
      #mmt-wp-crop-overlay {
        position: fixed; inset: 0; z-index: 9700;
        background: rgba(9, 12, 20, 0.86); backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center; padding: 14px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .mmt-wp-crop-win {
        width: min(920px, 100%); max-height: calc(100vh - 28px);
        display: flex; flex-direction: column; border-radius: 14px;
        background: #171b27; border: 1px solid rgba(255, 255, 255, 0.14);
        color: #eef2ff; overflow: hidden; box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
      }
      .mmt-wp-crop-head {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 12px 16px; border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      .mmt-wp-crop-title {
        display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; min-width: 0;
      }
      .mmt-wp-crop-batch {
        font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 999px;
        background: rgba(229, 109, 132, 0.22); color: #ff9bb0; flex-shrink: 0;
      }
      .mmt-wp-crop-fname {
        font-size: 12px; color: #94a3b8; font-weight: 400;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .mmt-wp-crop-toolbar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
        padding: 9px 16px; background: #131722; border-bottom: 1px solid rgba(255, 255, 255, 0.07);
      }
      .mmt-wp-crop-pill {
        border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.04);
        color: #cbd5e1; border-radius: 8px; padding: 5px 10px; font-size: 12px; cursor: pointer;
        transition: all 0.14s ease;
      }
      .mmt-wp-crop-pill:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
      .mmt-wp-crop-pill.active {
        background: #e56d84; border-color: #e56d84; color: #fff; font-weight: 600;
      }
      .mmt-wp-crop-sep {
        width: 1px; height: 18px; background: rgba(255, 255, 255, 0.12); margin: 0 4px;
      }
      .mmt-wp-crop-stage {
        flex: 1; min-height: 240px; max-height: 56vh; background: #0b0e16;
        display: flex; align-items: center; justify-content: center;
        padding: 18px; overflow: hidden; user-select: none; touch-action: none;
      }
      .mmt-wp-crop-host {
        position: relative; display: inline-block; line-height: 0; overflow: hidden;
        border-radius: 6px; box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
      }
      .mmt-wp-crop-img {
        display: block; max-width: min(840px, calc(100vw - 72px)); max-height: min(460px, 49vh);
        width: auto; height: auto; pointer-events: none;
      }
      .mmt-wp-crop-sel {
        position: absolute; border: 2px solid #f472b6;
        box-shadow: 0 0 0 9999px rgba(7, 9, 15, 0.72);
        cursor: move; box-sizing: border-box;
      }
      .mmt-wp-crop-grid {
        position: absolute; inset: 0; pointer-events: none;
        background-image:
          linear-gradient(to right, rgba(255,255,255,0.28) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(255,255,255,0.28) 1px, transparent 1px);
        background-size: 33.3333% 33.3333%;
      }
      .mmt-wp-crop-h {
        position: absolute; width: 12px; height: 12px; border-radius: 3px;
        background: #fff; border: 2px solid #e56d84; box-sizing: border-box;
      }
      .mmt-wp-crop-h[data-h="nw"] { left: -6px; top: -6px; cursor: nwse-resize; }
      .mmt-wp-crop-h[data-h="ne"] { right: -6px; top: -6px; cursor: nesw-resize; }
      .mmt-wp-crop-h[data-h="sw"] { left: -6px; bottom: -6px; cursor: nesw-resize; }
      .mmt-wp-crop-h[data-h="se"] { right: -6px; bottom: -6px; cursor: nwse-resize; }
      .mmt-wp-crop-h[data-h="n"] { left: 50%; top: -6px; margin-left: -6px; cursor: ns-resize; }
      .mmt-wp-crop-h[data-h="s"] { left: 50%; bottom: -6px; margin-left: -6px; cursor: ns-resize; }
      .mmt-wp-crop-h[data-h="w"] { left: -6px; top: 50%; margin-top: -6px; cursor: ew-resize; }
      .mmt-wp-crop-h[data-h="e"] { right: -6px; top: 50%; margin-top: -6px; cursor: ew-resize; }
      .mmt-wp-crop-meta {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
        padding: 8px 16px; font-size: 12px; color: #94a3b8;
        background: #141823; border-top: 1px solid rgba(255, 255, 255, 0.07);
      }
      .mmt-wp-crop-foot {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 11px 16px; border-top: 1px solid rgba(255, 255, 255, 0.08);
      }
      .mmt-wp-crop-foot-right { display: flex; gap: 8px; flex-wrap: wrap; }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  // ── 当前会话识别（兼容原生 currentStudentId + __mmtChatState）──
  function readCurrentChatId() {
    try {
      if (typeof window.__mmtChatState === 'function') {
        const st = window.__mmtChatState();
        if (st && st.id) return String(st.id);
      }
      if (typeof currentStudentId !== 'undefined' && currentStudentId) return String(currentStudentId);
    } catch {}
    return null;
  }

  function currentStudentLabel() {
    try {
      if (typeof window.__mmtChatState === 'function') {
        const st = window.__mmtChatState();
        if (st && st.name) return String(st.name);
      }
    } catch {}
    const nm = document.getElementById('chat-header-name');
    return nm ? String(nm.textContent || '').trim() : '';
  }

  function effectiveConfig(chatId = currentChatId) {
    return resolveEffectiveConfig(store, chatId).config;
  }

  function getConfigForEditScope() {
    if (editScope === 'chat' && currentChatId) {
      const entry = store.byChat[currentChatId];
      if (entry && entry.useGlobal === false) return clampConfig(entry);
    }
    return clampConfig(store.global);
  }

  function mutateActiveConfig(mutator, { reRenderMedia = false, resetTimer = false, debounceSave = false } = {}) {
    if (editScope === 'chat' && currentChatId) {
      const base = getConfigForEditScope();
      const next = clampConfig({ ...base, ...mutator(base) });
      store.byChat[currentChatId] = { useGlobal: false, ...next };
    } else {
      const base = clampConfig(store.global);
      store.global = clampConfig({ ...base, ...mutator(base) });
    }
    saveStore(store, !debounceSave);
    syncAfterConfigChange({ reRenderMedia, resetTimer });
  }

  // 按当前聊天实际生效的作用域（全局 or 当前学生独立）更新，用于轮播切图与自动静音回退，避免篡改 editScope 对应配置
  function mutateEffectiveConfig(mutator, { reRenderMedia = false, resetTimer = false } = {}) {
    const resolved = resolveEffectiveConfig(store, currentChatId);
    if (!resolved.useGlobal && currentChatId) {
      const base = clampConfig(resolved.config);
      const next = clampConfig({ ...base, ...mutator(base) });
      store.byChat[currentChatId] = { useGlobal: false, ...next };
    } else {
      const base = clampConfig(store.global);
      store.global = clampConfig({ ...base, ...mutator(base) });
    }
    saveStore(store, true);
    syncAfterConfigChange({ reRenderMedia, resetTimer });
  }

  // ── 顶部入口按钮（融入播放与截图左侧，保持 100% 统一圆角胶囊风格）──
  function ensureChatButton() {
    const tools = document.querySelector('.chat-header-tools');
    if (!tools) return false;
    let btn = document.getElementById('btn-wallpaper');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-wallpaper';
      btn.className = 'chat-tool-btn';
      btn.title = wt('btnTitle');
      btn.setAttribute('aria-label', wt('btnTitle'));
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M5 4h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Zm0 2a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1H5Zm3.5 2.5a1.75 1.75 0 1 1 0 3.5 1.75 1.75 0 0 1 0-3.5ZM6.2 16.5l3.6-4.2 2.5 2.8 2.1-2.3 3.4 3.7H6.2Z"/>' +
        '</svg><span id="btn-wallpaper-text"></span>';
      btn.addEventListener('click', () => openStudio());
      const playBtn = document.getElementById('btn-play');
      if (playBtn && playBtn.parentElement === tools) {
        tools.insertBefore(btn, playBtn);
      } else {
        tools.appendChild(btn);
      }
    }
    const txt = btn.querySelector('#btn-wallpaper-text');
    if (txt) txt.textContent = wt('btnShort');
    const cfg = effectiveConfig();
    btn.classList.toggle('wp-active', !!(cfg.enabled && cfg.activeId));
    return true;
  }

  // ── 双层 A/B 渲染舞台（#mmt-wp-stage）──
  function ensureStage() {
    const chatPage = document.getElementById('chat-page');
    if (!chatPage) return null;
    let stage = document.getElementById('mmt-wp-stage');
    if (!stage) {
      stage = document.createElement('div');
      stage.id = 'mmt-wp-stage';
      stage.className = 'mmt-wp-stage';
      stage.setAttribute('aria-hidden', 'true');
      stage.innerHTML =
        '<div class="mmt-wp-backdrop" id="mmt-wp-backdrop"></div>' +
        '<div class="mmt-wp-slot" data-slot="a"></div>' +
        '<div class="mmt-wp-slot" data-slot="b"></div>' +
        '<div class="mmt-wp-scrim" id="mmt-wp-scrim"></div>';
      if (chatPage.firstChild) chatPage.insertBefore(stage, chatPage.firstChild);
      else chatPage.appendChild(stage);
    }
    return stage;
  }

  function clearSlot(slotName) {
    const stage = document.getElementById('mmt-wp-stage');
    const slotEl = stage ? stage.querySelector(`.mmt-wp-slot[data-slot="${slotName}"]`) : null;
    const st = slotState[slotName];
    if (st.mediaEl && st.kind === 'video') {
      try { st.mediaEl.pause(); st.mediaEl.removeAttribute('src'); st.mediaEl.load(); } catch {}
    }
    if (st.url) dropUrl(st.url);
    st.url = '';
    st.mediaEl = null;
    st.kind = '';
    if (slotEl) {
      slotEl.innerHTML = '';
      slotEl.className = 'mmt-wp-slot';
      if (slotEl.style) slotEl.style.animation = '';
    }
  }

  function clearAllStage({ keepChatPageClass = false } = {}) {
    loadSeq++;
    if (swapCleanupTimer) { clearTimeout(swapCleanupTimer); swapCleanupTimer = null; }
    clearSlot('a');
    clearSlot('b');
    loadedAssetId = null;
    loadedSlot = null;
    if (backdropUrl) { dropUrl(backdropUrl); backdropUrl = ''; }
    const bd = document.getElementById('mmt-wp-backdrop');
    if (bd) {
      bd.classList.remove('visible');
      if (bd.style) bd.style.backgroundImage = '';
    }
    const chatPage = document.getElementById('chat-page');
    if (chatPage && chatPage.classList && !keepChatPageClass) {
      chatPage.classList.remove('mmt-has-wp', 'mmt-wp-glass');
    }
  }

  function applyMediaParamsOnly(cfg) {
    const chatPage = document.getElementById('chat-page');
    const isOn = !!(cfg.enabled && cfg.activeId && loadedAssetId);
    if (chatPage && chatPage.classList) {
      chatPage.classList.toggle('mmt-has-wp', isOn);
      chatPage.classList.toggle('mmt-wp-glass', isOn && cfg.glassBars);
    }
    const stage = document.getElementById('mmt-wp-stage');
    if (!stage) return;

    const filterCss = [
      cfg.blur > 0 ? `blur(${cfg.blur}px)` : '',
      cfg.brightness !== 100 ? `brightness(${cfg.brightness}%)` : '',
      cfg.contrast !== 100 ? `contrast(${cfg.contrast}%)` : '',
      cfg.saturation !== 100 ? `saturate(${cfg.saturation}%)` : '',
    ].filter(Boolean).join(' ') || 'none';

    const minScale = cfg.parallax > 0 ? (1 + cfg.parallax * 0.022) : 1;
    const effScale = Math.max(cfg.scale / 100, minScale);
    const tx = cfg.parallax > 0 ? (targetPx * cfg.parallax * 0.11).toFixed(2) + '%' : '0%';
    const ty = cfg.parallax > 0 ? (targetPy * cfg.parallax * 0.11).toFixed(2) + '%' : '0%';

    if (stage.style && typeof stage.style.setProperty === 'function') {
      stage.style.setProperty('--mmt-wp-filter', filterCss);
      stage.style.setProperty('--mmt-wp-transform', `translate3d(${tx},${ty},0) scale(${effScale.toFixed(4)})`);
      stage.style.setProperty('--mmt-wp-pos', `${cfg.posX}% ${cfg.posY}%`);
      stage.style.setProperty('--mmt-wp-fit', cfg.fit === 'center' ? 'none' : cfg.fit);
      stage.style.setProperty('--mmt-wp-dim', String((cfg.dim / 100).toFixed(3)));
    }
    if (chatPage && chatPage.style && typeof chatPage.style.setProperty === 'function') {
      chatPage.style.setProperty('--mmt-wp-bubble-pct', `${cfg.bubbleOpacity}%`);
    }

    for (const sName of ['a', 'b']) {
      const el = slotState[sName].mediaEl;
      if (!el) continue;
      if (el.classList) el.classList.toggle('fit-center', cfg.fit === 'center');
      if (sName === activeSlot && slotState[sName].kind === 'video') {
        applyVideoPlaybackState(el, cfg);
      }
    }

    const bd = document.getElementById('mmt-wp-backdrop');
    if (bd && bd.classList) {
      const needBd = isOn && cfg.fit === 'contain';
      if (!needBd && backdropUrl) {
        dropUrl(backdropUrl);
        backdropUrl = '';
        if (bd.style) bd.style.backgroundImage = '';
      } else if (needBd && !backdropUrl && loadedAssetId) {
        const metaHit = libraryMeta.find((x) => x.id === loadedAssetId);
        if (metaHit && metaHit.thumbBlob) {
          backdropUrl = makeUrl(metaHit.thumbBlob);
          if (bd.style) bd.style.backgroundImage = backdropUrl ? `url("${backdropUrl}")` : '';
        }
      }
      bd.classList.toggle('visible', needBd && !!backdropUrl);
    }
  }

  function applyVideoPlaybackState(videoEl, cfg) {
    if (!videoEl) return;
    const shouldPause = !!cfg.paused || (cfg.pauseWhenHidden && hiddenPaused) || !currentChatId;
    videoEl.muted = !!cfg.muted;
    videoEl.volume = Math.min(1, Math.max(0, cfg.volume / 100));
    try { videoEl.playbackRate = clampNum(cfg.playbackRate, 0.25, 2, 1); } catch {}
    const shouldLoop = !(cfg.slideshowEnabled && cfg.advanceOnVideoEnd && cfg.playlist.length > 1);
    videoEl.loop = shouldLoop;

    if (shouldPause) {
      try { if (!videoEl.paused) videoEl.pause(); } catch {}
    } else if (typeof videoEl.play === 'function') {
      try {
        const p = videoEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            if (!videoEl.muted) {
              videoEl.muted = true;
              mutateEffectiveConfig(() => ({ muted: true }));
              toast(wt('autoplayMutedFallback'), false);
              try { videoEl.play().catch(() => {}); } catch {}
            }
          });
        }
      } catch {}
    }
  }

  async function renderStageMedia(cfg) {
    const seq = ++loadSeq;
    const chatPage = document.getElementById('chat-page');
    if (!chatPage || !currentChatId || !cfg.enabled || !cfg.activeId) {
      clearAllStage();
      return;
    }
    const stage = ensureStage();
    if (!stage) return;

    if (loadedAssetId === cfg.activeId && loadedSlot && slotState[loadedSlot].mediaEl) {
      applyMediaParamsOnly(cfg);
      return;
    }

    const asset = await dbGetAsset(cfg.activeId);
    if (seq !== loadSeq) return;
    if (!asset || !asset.blob) {
      clearAllStage();
      return;
    }

    const nextSlot = activeSlot === 'a' ? 'b' : 'a';
    clearSlot(nextSlot);
    const nextEl = stage.querySelector(`.mmt-wp-slot[data-slot="${nextSlot}"]`);
    const prevEl = stage.querySelector(`.mmt-wp-slot[data-slot="${activeSlot}"]`);
    if (!nextEl) return;

    const url = makeUrl(asset.blob);
    if (!url) return;
    slotState[nextSlot].url = url;
    slotState[nextSlot].kind = asset.kind;

    let mediaEl;
    if (asset.kind === 'video') {
      mediaEl = document.createElement('video');
      mediaEl.playsInline = true;
      mediaEl.setAttribute('playsinline', '');
      mediaEl.muted = !!cfg.muted;
      mediaEl.preload = 'auto';
      mediaEl.onended = () => {
        const c = effectiveConfig();
        if (c.slideshowEnabled && c.advanceOnVideoEnd && c.playlist.length > 1) {
          stepPlaylist(1);
        }
      };
    } else {
      mediaEl = document.createElement('img');
      mediaEl.alt = '';
    }
    mediaEl.className = 'mmt-wp-media' + (cfg.fit === 'center' ? ' fit-center' : '');
    slotState[nextSlot].mediaEl = mediaEl;
    nextEl.appendChild(mediaEl);

    await new Promise((resolve) => {
      let done = false;
      let tid = null;
      const fin = () => {
        if (done) return;
        done = true;
        if (tid) { clearTimeout(tid); tid = null; }
        resolve();
      };
      if (asset.kind === 'video') {
        mediaEl.addEventListener('loadeddata', fin, { once: true });
        mediaEl.addEventListener('canplay', fin, { once: true });
        mediaEl.addEventListener('error', fin, { once: true });
        mediaEl.src = url;
        tid = setTimeout(fin, 1800);
      } else {
        mediaEl.onload = () => {
          if (typeof mediaEl.decode === 'function') {
            mediaEl.decode().then(fin).catch(fin);
          } else fin();
        };
        mediaEl.onerror = fin;
        mediaEl.src = url;
        tid = setTimeout(fin, 1500);
      }
    });

    if (seq !== loadSeq) {
      // 仅当 nextSlot 仍属于本次加载时才清空槽位，避免误杀并发启动的新壁纸
      if (slotState[nextSlot].url === url) {
        clearSlot(nextSlot);
      } else {
        if (asset.kind === 'video') {
          try { mediaEl.pause(); mediaEl.removeAttribute('src'); mediaEl.load(); } catch {}
        }
        dropUrl(url);
      }
      return;
    }

    // 柔焦衬底（仅在 contain 模式需要时创建与解码，避免 cover 模式下额外 GPU 层与内存占用）
    const bd = document.getElementById('mmt-wp-backdrop');
    if (bd) {
      if (backdropUrl) { dropUrl(backdropUrl); backdropUrl = ''; }
      if (cfg.fit === 'contain') {
        backdropUrl = asset.thumbBlob ? makeUrl(asset.thumbBlob) : (asset.kind === 'image' ? makeUrl(asset.blob) : '');
      }
      if (bd.style) bd.style.backgroundImage = backdropUrl ? `url("${backdropUrl}")` : '';
    }

    const oldSlot = activeSlot;
    activeSlot = nextSlot;
    loadedSlot = nextSlot;
    loadedAssetId = asset.id;

    applyMediaParamsOnly(cfg);

    const dur = cfg.transition === 'none' ? 0 : cfg.transitionMs;
    if (prevEl && prevEl !== nextEl) {
      const oldMediaEl = slotState[oldSlot] && slotState[oldSlot].mediaEl;
      if (oldMediaEl && slotState[oldSlot].kind === 'video') {
        oldMediaEl.onended = null;
        try { oldMediaEl.muted = true; } catch {}
      }
      prevEl.className = 'mmt-wp-slot leaving';
    }
    nextEl.className = 'mmt-wp-slot active';

    if (nextEl.style) {
      if (dur > 0) {
        const animName = {
          fade: 'wpFadeIn',
          'blur-fade': 'wpBlurIn',
          slide: 'wpSlideIn',
          zoom: 'wpZoomIn',
        }[cfg.transition] || 'wpFadeIn';
        nextEl.style.animation = `${animName} ${dur}ms ease forwards`;
      } else {
        nextEl.style.animation = '';
      }
    }

    if (swapCleanupTimer) clearTimeout(swapCleanupTimer);
    swapCleanupTimer = setTimeout(() => {
      if (oldSlot !== activeSlot) clearSlot(oldSlot);
    }, Math.max(40, dur + 60));
  }

  // ── 定时轮播控制器 ──
  function resetSlideshowTimer(cfg = effectiveConfig()) {
    remainingMs = Math.max(3, cfg.intervalSec) * 1000;
    slideshowLastTick = Date.now();
  }

  function stepPlaylist(dir = 1) {
    const cfg = effectiveConfig();
    if (!cfg.playlist.length) return;
    const curIdx = cfg.playlist.indexOf(cfg.activeId);
    const nextIdx = dir < 0
      ? pickPrevIndex(cfg.playlist.length, curIdx)
      : pickNextIndex(cfg.playlist.length, curIdx, cfg.order);
    const nextId = cfg.playlist[nextIdx];
    if (!nextId) return;
    mutateEffectiveConfig(() => ({ enabled: true, activeId: nextId }), { reRenderMedia: true, resetTimer: true });
  }

  function isSlideshowActive(cfg = effectiveConfig()) {
    return Boolean(
      currentChatId &&
      cfg.enabled &&
      cfg.slideshowEnabled &&
      Array.isArray(cfg.playlist) &&
      cfg.playlist.length > 1 &&
      !cfg.paused &&
      !(cfg.pauseWhenHidden && hiddenPaused)
    );
  }

  function stopSlideshowLoop() {
    if (slideshowInterval) {
      clearInterval(slideshowInterval);
      slideshowInterval = null;
      slideshowIntervalMs = 0;
    }
  }

  function syncSlideshowLoop(cfg = effectiveConfig()) {
    if (!isSlideshowActive(cfg)) {
      stopSlideshowLoop();
      return;
    }
    const desiredMs = overlayOpen ? 500 : 1000;
    if (slideshowInterval && slideshowIntervalMs === desiredMs) return;
    stopSlideshowLoop();
    slideshowLastTick = Date.now();
    slideshowIntervalMs = desiredMs;
    slideshowInterval = setInterval(() => {
      const nowTs = Date.now();
      const dt = Math.max(0, nowTs - slideshowLastTick);
      slideshowLastTick = nowTs;

      const curCfg = effectiveConfig();
      if (!isSlideshowActive(curCfg)) {
        stopSlideshowLoop();
        return;
      }
      remainingMs -= dt;
      if (remainingMs <= 0) {
        stepPlaylist(1);
      }
      if (overlayOpen) updateDockCountdownUI(curCfg);
    }, desiredMs);
  }

  let windowBlurred = false;

  function computeHiddenState() {
    const docHidden = typeof document.visibilityState === 'string' && document.visibilityState === 'hidden';
    const rootCls = document.documentElement && document.documentElement.classList;
    const cafeFullOpen = !!(rootCls && rootCls.contains('mmt-cafe-open') && !rootCls.contains('mmt-cafe-split'));
    const noChat = !currentChatId;
    return docHidden || windowBlurred || cafeFullOpen || noChat;
  }

  function refreshVisibilityPause() {
    const nextHidden = computeHiddenState();
    const cfg = effectiveConfig();
    if (nextHidden !== hiddenPaused) {
      hiddenPaused = nextHidden;
      if (currentChatId && cfg.enabled && cfg.activeId) {
        applyMediaParamsOnly(cfg);
      }
    }
    syncSlideshowLoop(cfg);
  }

  // ── 鼠标微动视差监听（按需挂载，仅更新 --mmt-wp-transform，零全聊天样式重算）──
  let parallaxBound = false;
  let parallaxConfigCache = { scale: 100, parallax: 0 };
  const onParallaxMouseMove = (e) => {
    if (!currentChatId || parallaxConfigCache.parallax <= 0) return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    targetPx = (e.clientX / w - 0.5) * 2;
    targetPy = (e.clientY / h - 0.5) * 2;
    if (parallaxRaf || typeof requestAnimationFrame !== 'function') return;
    parallaxRaf = requestAnimationFrame(() => {
      parallaxRaf = 0;
      const stage = document.getElementById('mmt-wp-stage');
      if (!stage || !stage.style || !currentChatId || parallaxConfigCache.parallax <= 0) return;
      const p = parallaxConfigCache.parallax;
      const minScale = 1 + p * 0.022;
      const effScale = Math.max(parallaxConfigCache.scale / 100, minScale);
      const tx = (targetPx * p * 0.11).toFixed(2) + '%';
      const ty = (targetPy * p * 0.11).toFixed(2) + '%';
      stage.style.setProperty('--mmt-wp-transform', `translate3d(${tx},${ty},0) scale(${effScale.toFixed(4)})`);
    });
  };
  function syncParallaxBinding(cfg = effectiveConfig()) {
    parallaxConfigCache = { scale: cfg.scale || 100, parallax: cfg.parallax || 0 };
    const shouldBind = Boolean(currentChatId && cfg.enabled && cfg.activeId && cfg.parallax > 0);
    if (shouldBind && !parallaxBound && typeof window.addEventListener === 'function') {
      window.addEventListener('mousemove', onParallaxMouseMove, { passive: true });
      parallaxBound = true;
    } else if (!shouldBind && parallaxBound && typeof window.removeEventListener === 'function') {
      window.removeEventListener('mousemove', onParallaxMouseMove);
      parallaxBound = false;
    }
  }
  function bindParallax() {
    syncParallaxBinding();
  }

  // ── Studio 弹窗 UI ──
  function getThumbUrl(asset) {
    if (!asset || !asset.thumbBlob) return '';
    if (thumbUrls.has(asset.id)) return thumbUrls.get(asset.id);
    const u = makeUrl(asset.thumbBlob);
    if (u) thumbUrls.set(asset.id, u);
    return u;
  }

  function revokeAllThumbUrls() {
    for (const u of thumbUrls.values()) dropUrl(u);
    thumbUrls.clear();
  }

  let hoverPreviewTimer = null;
  let hoverPreviewGen = 0;
  function dropHoverPreview() {
    hoverPreviewGen += 1;
    if (hoverPreviewTimer) { clearTimeout(hoverPreviewTimer); hoverPreviewTimer = null; }
    try {
      document.querySelectorAll('.mmt-wp-thumb-hover-vid').forEach((v) => {
        try { v.pause(); v.removeAttribute('src'); v.load(); } catch {}
        v.remove();
      });
    } catch {}
    if (hoverPreviewUrl) { dropUrl(hoverPreviewUrl); hoverPreviewUrl = ''; }
    hoverPreviewId = null;
  }

  let cropModalOpen = false;
  let activeCropAbort = null;

  function canUseCropModal() {
    if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return false;
    try {
      const cvs = document.createElement('canvas');
      if (!cvs || typeof cvs.toBlob !== 'function') return false;
    } catch {
      return false;
    }
    return typeof Image !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
  }

  async function exportCroppedBlob(img, rect, info) {
    const natW = img.naturalWidth || 0;
    const natH = img.naturalHeight || 0;
    if (!(natW > 0 && natH > 0)) return null;
    const px = cropRectToPixels(rect, natW, natH, 3840);
    const cvs = document.createElement('canvas');
    cvs.width = px.dw;
    cvs.height = px.dh;
    try {
      const ctx = cvs.getContext && cvs.getContext('2d');
      if (!ctx || typeof cvs.toBlob !== 'function') return null;
      ctx.drawImage(img, px.sx, px.sy, px.sw, px.sh, 0, 0, px.dw, px.dh);

      const srcMime = String((info && info.mime) || '').toLowerCase();
      let targetMime = 'image/webp';
      let quality = 0.94;
      if (srcMime === 'image/png') {
        targetMime = 'image/png';
        quality = undefined;
      } else if (srcMime === 'image/jpeg') {
        targetMime = 'image/jpeg';
      }

      const toBlobAsync = (m, q) => new Promise((resolve) => {
        try {
          cvs.toBlob((b) => resolve(b || null), m, q);
        } catch {
          resolve(null);
        }
      });

      let outBlob = await toBlobAsync(targetMime, quality);
      if (!outBlob && targetMime !== 'image/png') {
        outBlob = await toBlobAsync('image/png', undefined);
      }
      if (!outBlob) return null;

      const realMime = String(outBlob.type || targetMime).toLowerCase();
      const mappedKey = MIME_TO_KEY[realMime] || (info && info.ext) || 'png';
      const outInfo = EXT_MAP[mappedKey] ? { ...EXT_MAP[mappedKey] } : {
        kind: 'image',
        ext: mappedKey,
        badge: mappedKey.toUpperCase(),
        mime: realMime,
        isAnimated: false,
      };
      return { blob: outBlob, info: outInfo };
    } finally {
      cvs.width = 0;
      cvs.height = 0;
    }
  }

  function openCropModal({ blob, name, info, batchIndex = 0, batchTotal = 0, allowOriginal = true }) {
    if (!canUseCropModal() || !blob) {
      return Promise.resolve({ action: allowOriginal ? 'original' : 'cancel' });
    }
    if (typeof activeCropAbort === 'function') {
      try { activeCropAbort(); } catch {}
      activeCropAbort = null;
    }
    const existing = document.getElementById('mmt-wp-crop-overlay');
    if (existing) existing.remove();

    const tempUrl = makeUrl(blob);
    if (!tempUrl) {
      return Promise.resolve({ action: allowOriginal ? 'original' : 'cancel' });
    }

    return new Promise((resolve) => {
      cropModalOpen = true;
      const chatAspect = computeChatViewportAspect();
      const presets = [
        { key: 'chat', label: wt('cropRatioChat'), aspect: chatAspect },
        { key: 'free', label: wt('cropRatioFree'), aspect: 0 },
        { key: '16:9', label: '16:9', aspect: 16 / 9 },
        { key: '4:3', label: '4:3', aspect: 4 / 3 },
        { key: '1:1', label: '1:1', aspect: 1 },
        { key: '9:16', label: '9:16', aspect: 9 / 16 },
      ];

      let activePreset = 'chat';
      let currentAspect = chatAspect;
      let natW = 0;
      let natH = 0;
      let rect = { x: 0, y: 0, w: 1, h: 1 };
      let drag = null;
      let settled = false;

      const ov = document.createElement('div');
      ov.id = 'mmt-wp-crop-overlay';
      ov.innerHTML = `
        <div class="mmt-wp-crop-win" role="dialog" aria-modal="true">
          <div class="mmt-wp-crop-head">
            <div class="mmt-wp-crop-title">
              <span>${escHtml(wt('cropTitle'))}</span>
              ${batchTotal > 1 ? `<span class="mmt-wp-crop-batch">${escHtml(wt('cropBatchHint', { idx: batchIndex, total: batchTotal }))}</span>` : ''}
              <span class="mmt-wp-crop-fname" title="${escHtml(name || '')}">${escHtml(name || '')}</span>
            </div>
            <button type="button" class="mmt-wp-btn icon-only" id="mmt-wp-crop-x">✕</button>
          </div>
          <div class="mmt-wp-crop-toolbar" id="mmt-wp-crop-bar">
            ${presets.map((p) => `<button type="button" class="mmt-wp-crop-pill${p.key === 'chat' ? ' active' : ''}" data-preset="${p.key}">${escHtml(p.label)}</button>`).join('')}
            <span class="mmt-wp-crop-sep"></span>
            <button type="button" class="mmt-wp-crop-pill" data-align="top">${escHtml(wt('cropAlignTop'))}</button>
            <button type="button" class="mmt-wp-crop-pill" data-align="center">${escHtml(wt('cropAlignCenter'))}</button>
            <button type="button" class="mmt-wp-crop-pill" data-align="full">${escHtml(wt('cropAlignFull'))}</button>
          </div>
          <div class="mmt-wp-crop-stage">
            <div class="mmt-wp-crop-host" id="mmt-wp-crop-host">
              <img class="mmt-wp-crop-img" id="mmt-wp-crop-img" alt="">
              <div class="mmt-wp-crop-sel" id="mmt-wp-crop-sel" style="display:none;">
                <div class="mmt-wp-crop-grid"></div>
                <span class="mmt-wp-crop-h" data-h="nw"></span>
                <span class="mmt-wp-crop-h" data-h="n"></span>
                <span class="mmt-wp-crop-h" data-h="ne"></span>
                <span class="mmt-wp-crop-h" data-h="w"></span>
                <span class="mmt-wp-crop-h" data-h="e"></span>
                <span class="mmt-wp-crop-h" data-h="sw"></span>
                <span class="mmt-wp-crop-h" data-h="s"></span>
                <span class="mmt-wp-crop-h" data-h="se"></span>
              </div>
            </div>
          </div>
          <div class="mmt-wp-crop-meta">
            <span id="mmt-wp-crop-size">-</span>
            <span>${escHtml(wt('cropSubHint'))}</span>
          </div>
          <div class="mmt-wp-crop-foot">
            <button type="button" class="mmt-wp-btn" id="mmt-wp-crop-cancel">${escHtml(wt(allowOriginal ? 'cropCancelBtn' : 'cropCloseBtn'))}</button>
            <div class="mmt-wp-crop-foot-right">
              ${allowOriginal ? `<button type="button" class="mmt-wp-btn" id="mmt-wp-crop-orig">${escHtml(wt('cropUseOrigBtn'))}</button>` : ''}
              <button type="button" class="mmt-wp-btn primary" id="mmt-wp-crop-ok">${escHtml(wt('cropConfirmBtn'))}</button>
            </div>
          </div>
        </div>
      `;

      const imgEl = ov.querySelector('#mmt-wp-crop-img');
      const hostEl = ov.querySelector('#mmt-wp-crop-host');
      const selEl = ov.querySelector('#mmt-wp-crop-sel');
      const sizeEl = ov.querySelector('#mmt-wp-crop-size');
      const okBtn = ov.querySelector('#mmt-wp-crop-ok');

      const updatePresetButtons = () => {
        ov.querySelectorAll('button[data-preset]').forEach((b) => {
          b.classList.toggle('active', b.dataset.preset === activePreset);
        });
      };

      const renderSelection = () => {
        if (!(natW > 0 && natH > 0)) return;
        selEl.style.display = 'block';
        selEl.style.left = (rect.x * 100).toFixed(3) + '%';
        selEl.style.top = (rect.y * 100).toFixed(3) + '%';
        selEl.style.width = (rect.w * 100).toFixed(3) + '%';
        selEl.style.height = (rect.h * 100).toFixed(3) + '%';
        const px = cropRectToPixels(rect, natW, natH, 3840);
        sizeEl.textContent = wt('cropInfoFmt', { ow: natW, oh: natH, cw: px.sw, ch: px.sh });
      };

      const finish = (result) => {
        if (settled) return;
        settled = true;
        cropModalOpen = false;
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        dropUrl(tempUrl);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        resolve(result);
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          finish({ action: 'cancel' });
        }
      };

      const onPointerMove = (e) => {
        if (!drag || !(natW > 0 && natH > 0)) return;
        const dx = (e.clientX - drag.startX) / drag.boxW;
        const dy = (e.clientY - drag.startY) / drag.boxH;
        const sr = drag.startRect;
        const minF = 0.08;

        if (drag.kind === 'move') {
          rect = clampCropRect(
            { x: sr.x + dx, y: sr.y + dy, w: sr.w, h: sr.h },
            currentAspect,
            natW,
            natH,
            'move',
            minF
          );
          renderSelection();
          return;
        }

        const hnd = drag.handle;
        if (!(currentAspect > 0)) {
          let left = sr.x;
          let top = sr.y;
          let right = sr.x + sr.w;
          let bottom = sr.y + sr.h;
          if (hnd.includes('w')) left = Math.max(0, Math.min(right - minF, sr.x + dx));
          if (hnd.includes('e')) right = Math.min(1, Math.max(left + minF, sr.x + sr.w + dx));
          if (hnd.includes('n')) top = Math.max(0, Math.min(bottom - minF, sr.y + dy));
          if (hnd.includes('s')) bottom = Math.min(1, Math.max(top + minF, sr.y + sr.h + dy));
          rect = { x: left, y: top, w: right - left, h: bottom - top };
          renderSelection();
          return;
        }

        const normRatio = (currentAspect * natH) / natW;
        const right = sr.x + sr.w;
        const bottom = sr.y + sr.h;
        const minW = Math.max(minF, minF * normRatio);
        let nx = sr.x;
        let ny = sr.y;
        let nw = sr.w;
        let nh = sr.h;

        if (hnd === 'se') {
          const maxW = Math.min(1 - sr.x, (1 - sr.y) * normRatio);
          nw = Math.max(minW, Math.min(maxW, sr.w + dx));
          nh = nw / normRatio;
        } else if (hnd === 'sw') {
          const maxW = Math.min(right, (1 - sr.y) * normRatio);
          nw = Math.max(minW, Math.min(maxW, sr.w - dx));
          nh = nw / normRatio;
          nx = right - nw;
        } else if (hnd === 'ne') {
          const maxW = Math.min(1 - sr.x, bottom * normRatio);
          nw = Math.max(minW, Math.min(maxW, sr.w + dx));
          nh = nw / normRatio;
          ny = bottom - nh;
        } else if (hnd === 'nw') {
          const maxW = Math.min(right, bottom * normRatio);
          nw = Math.max(minW, Math.min(maxW, sr.w - dx));
          nh = nw / normRatio;
          nx = right - nw;
          ny = bottom - nh;
        } else if (hnd === 'e' || hnd === 'w') {
          const rawW = hnd === 'e' ? (sr.w + dx) : (sr.w - dx);
          const maxW = hnd === 'e' ? Math.min(1 - sr.x, normRatio) : Math.min(right, normRatio);
          nw = Math.max(minW, Math.min(maxW, rawW));
          nh = nw / normRatio;
          nx = hnd === 'w' ? (right - nw) : sr.x;
          ny = Math.max(0, Math.min(1 - nh, (sr.y + sr.h / 2) - nh / 2));
        } else if (hnd === 's' || hnd === 'n') {
          const rawH = hnd === 's' ? (sr.h + dy) : (sr.h - dy);
          const maxH = hnd === 's' ? Math.min(1 - sr.y, 1 / normRatio) : Math.min(bottom, 1 / normRatio);
          nh = Math.max(minF, Math.min(maxH, rawH));
          nw = nh * normRatio;
          ny = hnd === 'n' ? (bottom - nh) : sr.y;
          nx = Math.max(0, Math.min(1 - nw, (sr.x + sr.w / 2) - nw / 2));
        }
        rect = clampCropRect({ x: nx, y: ny, w: nw, h: nh }, currentAspect, natW, natH, 'resize-fixed', minF);
        renderSelection();
      };

      const onPointerUp = () => {
        drag = null;
      };

      selEl.addEventListener('pointerdown', (e) => {
        if (!(natW > 0 && natH > 0)) return;
        const box = hostEl.getBoundingClientRect();
        if (!(box.width > 10 && box.height > 10)) return;
        e.preventDefault();
        const hEl = e.target && e.target.closest ? e.target.closest('.mmt-wp-crop-h') : null;
        drag = {
          kind: hEl ? 'handle' : 'move',
          handle: hEl ? hEl.dataset.h : '',
          startX: e.clientX,
          startY: e.clientY,
          startRect: { ...rect },
          boxW: box.width,
          boxH: box.height,
        };
      });

      ov.querySelector('#mmt-wp-crop-bar').addEventListener('click', (e) => {
        const b = e.target && e.target.closest ? e.target.closest('button') : null;
        if (!b || !(natW > 0 && natH > 0)) return;
        if (b.dataset.preset) {
          activePreset = b.dataset.preset;
          const found = presets.find((p) => p.key === activePreset);
          currentAspect = found ? found.aspect : 0;
          rect = computeInitialCropRect(natW, natH, currentAspect, 0.28);
          updatePresetButtons();
          renderSelection();
        } else if (b.dataset.align === 'top') {
          rect = computeInitialCropRect(natW, natH, currentAspect, 0.12);
          renderSelection();
        } else if (b.dataset.align === 'center') {
          rect = computeInitialCropRect(natW, natH, currentAspect, 0.5);
          renderSelection();
        } else if (b.dataset.align === 'full') {
          activePreset = 'free';
          currentAspect = 0;
          rect = { x: 0, y: 0, w: 1, h: 1 };
          updatePresetButtons();
          renderSelection();
        }
      });

      ov.querySelector('#mmt-wp-crop-x').onclick = () => finish({ action: 'cancel' });
      ov.querySelector('#mmt-wp-crop-cancel').onclick = () => finish({ action: 'cancel' });
      const origBtn = ov.querySelector('#mmt-wp-crop-orig');
      if (origBtn) origBtn.onclick = () => finish({ action: 'original' });
      okBtn.onclick = async () => {
        if (!(natW > 0 && natH > 0)) {
          finish({ action: allowOriginal ? 'original' : 'cancel' });
          return;
        }
        okBtn.disabled = true;
        try {
          const exported = await exportCroppedBlob(imgEl, rect, info);
          if (exported && exported.blob) {
            finish({ action: 'cropped', blob: exported.blob, info: exported.info });
          } else {
            finish({ action: allowOriginal ? 'original' : 'cancel' });
          }
        } catch {
          finish({ action: allowOriginal ? 'original' : 'cancel' });
        }
      };
      activeCropAbort = () => finish({ action: 'cancel' });

      imgEl.onload = () => {
        natW = imgEl.naturalWidth || 0;
        natH = imgEl.naturalHeight || 0;
        if (!(natW > 0 && natH > 0)) {
          finish({ action: allowOriginal ? 'original' : 'cancel' });
          return;
        }
        rect = computeInitialCropRect(natW, natH, currentAspect, 0.28);
        renderSelection();
      };
      imgEl.onerror = () => finish({ action: allowOriginal ? 'original' : 'cancel' });

      document.body.appendChild(ov);
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      imgEl.src = tempUrl;
    });
  }

  async function reCropAssetById(id) {
    if (!id || !canUseCropModal()) return false;
    const full = await dbGetAsset(id);
    if (!full || !full.blob || full.kind !== 'image' || full.isAnimated) return false;
    const baseInfo = EXT_MAP[full.ext] || {
      kind: 'image',
      ext: full.ext || 'png',
      badge: full.badge || 'PNG',
      mime: full.mime || 'image/png',
      isAnimated: false,
    };
    const res = await openCropModal({
      blob: full.blob,
      name: full.name,
      info: baseInfo,
      allowOriginal: false,
    });
    if (!res || res.action !== 'cropped' || !res.blob) return false;

    const outInfo = res.info || baseInfo;
    const meta = await extractMetaAndThumb(res.blob, outInfo);
    full.blob = res.blob;
    full.size = Number(res.blob.size) || 0;
    full.ext = outInfo.ext;
    full.mime = outInfo.mime;
    full.badge = outInfo.badge;
    full.width = meta.width;
    full.height = meta.height;
    full.thumbBlob = meta.thumbBlob;
    const ok = await dbPutAsset(full);
    if (!ok) return false;

    const oldTu = thumbUrls.get(id);
    if (oldTu) { dropUrl(oldTu); thumbUrls.delete(id); }
    libraryMeta = await dbListAssetsMeta();
    if (loadedAssetId === id) loadedAssetId = null;
    syncAfterConfigChange({ reRenderMedia: true });
    if (overlayOpen) renderStudioContent();
    toast(wt('croppedSaved'), true);
    return true;
  }

  async function importFiles(fileList, opts = {}) {
    const files = Array.from(fileList || []);
    if (!files.length) return [];
    const db = await openDb();
    if (!db) {
      toast(wt('idbUnavailable'), false);
      return [];
    }

    const prepared = [];
    let staticTotal = 0;
    for (const file of files) {
      let info = classifyMediaFile(file);
      if (!info) {
        toast(wt('unsupportedFile', { name: file && file.name ? file.name : '' }), false);
        continue;
      }
      info = await inspectStaticOrAnimated(file, info);
      if (info.kind === 'image' && !info.isAnimated) staticTotal += 1;
      prepared.push({ file, info });
    }

    const allowCrop = !(opts && opts.skipCrop) && canUseCropModal();
    const addedIds = [];
    let failedCount = 0;
    let staticIdx = 0;

    for (const entry of prepared) {
      let workingBlob = entry.file;
      let workingInfo = entry.info;
      const cleanName = String(entry.file.name || ('Wallpaper.' + workingInfo.ext)).replace(/\.[^.]+$/, '') || 'Wallpaper';

      if (workingInfo.kind === 'image' && !workingInfo.isAnimated && allowCrop) {
        staticIdx += 1;
        const cropRes = await openCropModal({
          blob: entry.file,
          name: cleanName,
          info: workingInfo,
          batchIndex: staticIdx,
          batchTotal: staticTotal,
          allowOriginal: true,
        });
        if (!cropRes || cropRes.action === 'cancel') {
          continue;
        }
        if (cropRes.action === 'cropped' && cropRes.blob) {
          workingBlob = cropRes.blob;
          workingInfo = cropRes.info || workingInfo;
        }
      }

      const meta = await extractMetaAndThumb(workingBlob, workingInfo);
      const id = 'wp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      const asset = {
        id,
        name: cleanName,
        kind: workingInfo.kind,
        ext: workingInfo.ext,
        badge: workingInfo.badge,
        mime: workingInfo.mime,
        isAnimated: !!workingInfo.isAnimated,
        size: Number(workingBlob.size) || 0,
        width: meta.width,
        height: meta.height,
        duration: meta.duration,
        createdAt: Date.now(),
        blob: workingBlob,
        thumbBlob: meta.thumbBlob,
      };
      const ok = await dbPutAsset(asset);
      if (ok) addedIds.push(id);
      else failedCount += 1;
    }
    if (addedIds.length) {
      libraryMeta = await dbListAssetsMeta();
      const firstId = addedIds[0];
      mutateActiveConfig((base) => {
        const nextList = base.playlist.slice();
        for (const id of addedIds) {
          if (!nextList.includes(id)) nextList.push(id);
        }
        return {
          enabled: true,
          activeId: firstId,
          playlist: nextList,
          slideshowEnabled: addedIds.length > 1 ? true : base.slideshowEnabled,
        };
      }, { reRenderMedia: true, resetTimer: true });
      toast(wt('importedCount', { n: addedIds.length }), true);
    }
    if (failedCount > 0) {
      toast(`有 ${failedCount} 个壁纸写入失败（可能超出浏览器本地存储配额）`, false);
    }
    if (overlayOpen) renderStudioContent();
    return addedIds;
  }

  function filteredLibrary() {
    let arr = libraryMeta.slice();
    if (libFilter === 'image') arr = arr.filter((x) => x.kind === 'image' && !x.isAnimated);
    else if (libFilter === 'gif') arr = arr.filter((x) => x.isAnimated && x.kind === 'image');
    else if (libFilter === 'video') arr = arr.filter((x) => x.kind === 'video');
    if (libQuery) {
      const q = libQuery.toLowerCase();
      arr = arr.filter((x) => String(x.name || '').toLowerCase().includes(q) || String(x.badge || '').toLowerCase().includes(q));
    }
    if (libSort === 'name') arr.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    else if (libSort === 'size') arr.sort((a, b) => (b.size || 0) - (a.size || 0));
    else arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return arr;
  }

  function buildStudioOverlay() {
    let ov = document.getElementById('mmt-wp-overlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'mmt-wp-overlay';
    ov.innerHTML = `
      <div class="mmt-wp-win" id="mmt-wp-win" data-mob-tab="library">
        <div class="mmt-wp-topbar">
          <div class="mmt-wp-brand">
            <svg viewBox="0 0 24 24"><path d="M5 4h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Zm0 2a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1H5Zm3.5 2.5a1.75 1.75 0 1 1 0 3.5 1.75 1.75 0 0 1 0-3.5ZM6.2 16.5l3.6-4.2 2.5 2.8 2.1-2.3 3.4 3.7H6.2Z"/></svg>
            <span id="mmt-wp-title"></span>
          </div>
          <div class="mmt-wp-seg" id="mmt-wp-scope-seg">
            <button type="button" data-scope="chat" id="mmt-wp-scope-chat"></button>
            <button type="button" data-scope="global" id="mmt-wp-scope-global"></button>
          </div>
          <div class="mmt-wp-top-spacer"></div>
          <button type="button" class="mmt-wp-btn primary" id="mmt-wp-import-btn"></button>
          <button type="button" class="mmt-wp-btn" id="mmt-wp-peek-btn"></button>
          <button type="button" class="mmt-wp-btn icon-only" id="mmt-wp-top-mute" title="Mute"></button>
          <button type="button" class="mmt-wp-btn icon-only" id="mmt-wp-top-pause" title="Pause"></button>
          <button type="button" class="mmt-wp-btn" id="mmt-wp-close-btn">✕</button>
        </div>
        <div class="mmt-wp-mob-tabs" id="mmt-wp-mob-tabs">
          <button type="button" data-mob="library" class="active" id="mmt-wp-mob-lib"></button>
          <button type="button" data-mob="visual" id="mmt-wp-mob-vis"></button>
          <button type="button" data-mob="slideshow" id="mmt-wp-mob-ss"></button>
        </div>
        <div class="mmt-wp-main">
          <div class="mmt-wp-lib-col">
            <div class="mmt-wp-toolbar">
              <input type="text" class="mmt-wp-search" id="mmt-wp-search">
              <select class="mmt-wp-select" id="mmt-wp-sort"></select>
              <button type="button" class="mmt-wp-btn danger" id="mmt-wp-clear-btn"></button>
            </div>
            <div id="mmt-wp-clear-confirm" style="display:none;margin-bottom:8px;padding:8px 10px;border-radius:9px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);font-size:12px;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"></div>
            <div class="mmt-wp-chips" id="mmt-wp-chips"></div>
            <div class="mmt-wp-grid" id="mmt-wp-grid"></div>
          </div>
          <div class="mmt-wp-insp-col">
            <div class="mmt-wp-preview-box" id="mmt-wp-preview-box">
              <div class="mmt-wp-preview-scrim" id="mmt-wp-preview-scrim"></div>
              <div class="mmt-wp-preview-bubbles">
                <div class="mmt-wp-pb stu">Sensei~</div>
                <div class="mmt-wp-pb sen">Wallpaper Engine Ready!</div>
              </div>
            </div>
            <div class="mmt-wp-preview-hint" id="mmt-wp-preview-hint"></div>
            <div class="mmt-wp-tabs" id="mmt-wp-insp-tabs">
              <button type="button" data-tab="visual" class="active" id="mmt-wp-tab-visual"></button>
              <button type="button" data-tab="video" id="mmt-wp-tab-video"></button>
              <button type="button" data-tab="slideshow" id="mmt-wp-tab-ss"></button>
            </div>
            <div class="mmt-wp-insp-body" id="mmt-wp-insp-body"></div>
          </div>
        </div>
        <div class="mmt-wp-dock">
          <div class="mmt-wp-dock-head" id="mmt-wp-dock-head"></div>
          <div class="mmt-wp-queue-strip" id="mmt-wp-queue-strip"></div>
        </div>
      </div>
      <div class="mmt-wp-peek-hud" id="mmt-wp-peek-hud"></div>
      <input type="file" id="mmt-wp-file-input" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.avif,.mp4,.webm,image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm" style="display:none">
    `;
    document.body.appendChild(ov);

    const win = ov.querySelector('#mmt-wp-win');
    win.setAttribute('data-drop-hint', wt('dropHint'));

    ov.addEventListener('click', (e) => {
      if (e.target === ov && !peekMode) closeStudio();
    });

    const fi = ov.querySelector('#mmt-wp-file-input');
    fi.addEventListener('change', (e) => {
      if (e.target && e.target.files && e.target.files.length) {
        importFiles(e.target.files);
      }
      if (e.target) try { e.target.value = ''; } catch {}
    });

    ov.querySelector('#mmt-wp-import-btn').addEventListener('click', () => fi.click());
    ov.querySelector('#mmt-wp-close-btn').addEventListener('click', () => closeStudio());
    ov.querySelector('#mmt-wp-peek-btn').addEventListener('click', () => {
      peekMode = !peekMode;
      ov.classList.toggle('mmt-wp-peek', peekMode);
      renderPeekHud();
    });
    ov.querySelector('#mmt-wp-top-mute').addEventListener('click', () => {
      const cur = getConfigForEditScope();
      mutateActiveConfig(() => ({ muted: !cur.muted }));
      renderStudioChrome();
    });
    ov.querySelector('#mmt-wp-top-pause').addEventListener('click', () => {
      const cur = getConfigForEditScope();
      mutateActiveConfig(() => ({ paused: !cur.paused }));
      renderStudioChrome();
    });

    // 作用域切换
    ov.querySelector('#mmt-wp-scope-seg').addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('button[data-scope]') : null;
      if (!b) return;
      const next = b.dataset.scope;
      if (next === 'chat' && !currentChatId) {
        toast(wt('noChatWarning'), false);
        return;
      }
      editScope = next;
      if (next === 'chat' && currentChatId && !store.byChat[currentChatId]) {
        store.byChat[currentChatId] = { useGlobal: false, ...clampConfig(store.global) };
        saveStore(store);
        syncAfterConfigChange({ reRenderMedia: true, resetTimer: true });
      } else if (next === 'chat' && currentChatId && store.byChat[currentChatId]?.useGlobal) {
        store.byChat[currentChatId].useGlobal = false;
        saveStore(store);
        syncAfterConfigChange({ reRenderMedia: true, resetTimer: true });
      }
      renderStudioContent();
    });

    // 窄屏 Tab 切换
    ov.querySelector('#mmt-wp-mob-tabs').addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('button[data-mob]') : null;
      if (!b) return;
      activeMobileTab = b.dataset.mob;
      if (activeMobileTab === 'slideshow') activeInspectorTab = 'slideshow';
      else if (activeMobileTab === 'visual' && activeInspectorTab === 'slideshow') activeInspectorTab = 'visual';
      win.setAttribute('data-mob-tab', activeMobileTab);
      renderStudioChrome();
      renderInspector();
    });

    // 检查器子页签
    ov.querySelector('#mmt-wp-insp-tabs').addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('button[data-tab]') : null;
      if (!b) return;
      activeInspectorTab = b.dataset.tab;
      renderStudioChrome();
      renderInspector();
    });

    // 搜索与排序
    const searchEl = ov.querySelector('#mmt-wp-search');
    searchEl.addEventListener('input', () => {
      libQuery = searchEl.value.trim();
      renderLibraryGrid();
    });
    const sortEl = ov.querySelector('#mmt-wp-sort');
    sortEl.addEventListener('change', () => {
      libSort = sortEl.value;
      renderLibraryGrid();
    });

    ov.querySelector('#mmt-wp-clear-btn').addEventListener('click', () => {
      confirmClearMode = !confirmClearMode;
      renderClearConfirm();
    });

    // 缩略图预览框鼠标/触摸拖拽焦点 posX / posY（节流写盘，禁止 60Hz 重建整块 Inspector DOM）
    const pbox = ov.querySelector('#mmt-wp-preview-box');
    let pDragging = false;
    const updatePreviewPos = (clientX, clientY, commit) => {
      const rect = pbox.getBoundingClientRect ? pbox.getBoundingClientRect() : null;
      if (!rect || !rect.width || !rect.height) return;
      const x = Math.round(clampNum(((clientX - rect.left) / rect.width) * 100, 0, 100, 50));
      const y = Math.round(clampNum(((clientY - rect.top) / rect.height) * 100, 0, 100, 50));
      mutateActiveConfig(() => ({ posX: x, posY: y }), { debounceSave: !commit });
      updateMiniPreview();
      if (commit && activeInspectorTab === 'visual') renderInspector();
    };
    pbox.addEventListener('pointerdown', (e) => {
      pDragging = true;
      updatePreviewPos(e.clientX, e.clientY, false);
    });
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('pointermove', (e) => {
        if (pDragging) updatePreviewPos(e.clientX, e.clientY, false);
      });
      const stopPreviewDrag = () => {
        if (!pDragging) return;
        pDragging = false;
        saveStore(store, true);
        if (activeInspectorTab === 'visual') renderInspector();
      };
      window.addEventListener('pointerup', stopPreviewDrag);
      window.addEventListener('pointercancel', stopPreviewDrag);
      window.addEventListener('blur', stopPreviewDrag);
    }

    // Capture-phase 拦截文件拖拽，避免透传给 mmt-locale.js 把壁纸当聊天图片发出去（放行队列卡片内部排序拖拽）
    const isInternalQueueDrag = (e) => Boolean(e.dataTransfer && e.dataTransfer.types && [...e.dataTransfer.types].includes('text/x-mmt-wp-qidx'));
    const stopAndReset = (e) => {
      e.preventDefault();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      if (typeof window.__mmtResetDrag === 'function') window.__mmtResetDrag();
    };
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('dragenter', (e) => {
        if (!overlayOpen || isInternalQueueDrag(e)) return;
        stopAndReset(e);
        win.classList.add('drag-over');
      }, true);
      document.addEventListener('dragover', (e) => {
        if (!overlayOpen || isInternalQueueDrag(e)) return;
        stopAndReset(e);
        win.classList.add('drag-over');
      }, true);
      document.addEventListener('dragleave', (e) => {
        if (!overlayOpen) return;
        if (e.target === ov) win.classList.remove('drag-over');
      }, true);
      document.addEventListener('drop', (e) => {
        if (!overlayOpen) return;
        win.classList.remove('drag-over');
        if (isInternalQueueDrag(e)) return;
        stopAndReset(e);
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) importFiles(files);
      }, true);

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlayOpen && !cropModalOpen) {
          if (peekMode) {
            peekMode = false;
            ov.classList.remove('mmt-wp-peek');
          } else {
            closeStudio();
          }
          e.preventDefault();
        }
      });
    }

    return ov;
  }

  function renderStudioChrome() {
    const ov = document.getElementById('mmt-wp-overlay');
    if (!ov) return;
    const cfg = getConfigForEditScope();
    ov.querySelector('#mmt-wp-title').textContent = wt('studioTitle');
    const scChat = ov.querySelector('#mmt-wp-scope-chat');
    const scGlobal = ov.querySelector('#mmt-wp-scope-global');
    const stuLabel = currentStudentLabel();
    scChat.textContent = stuLabel ? `${wt('scopeChat')} (${stuLabel})` : wt('scopeChat');
    scGlobal.textContent = wt('scopeGlobal');
    scChat.classList.toggle('active', editScope === 'chat' && !!currentChatId);
    scGlobal.classList.toggle('active', editScope === 'global' || !currentChatId);

    ov.querySelector('#mmt-wp-import-btn').textContent = '＋ ' + wt('importBtn');
    ov.querySelector('#mmt-wp-peek-btn').textContent = peekMode ? wt('peekExit') : wt('peekBtn');
    ov.querySelector('#mmt-wp-top-mute').textContent = cfg.muted ? '🔇' : '🔊';
    ov.querySelector('#mmt-wp-top-pause').textContent = cfg.paused ? '▶' : '⏸';
    ov.querySelector('#mmt-wp-close-btn').textContent = wt('closeBtn');
    ov.querySelector('#mmt-wp-preview-hint').textContent = wt('dragPreviewHint');

    ov.querySelector('#mmt-wp-mob-lib').textContent = wt('tabLibrary');
    ov.querySelector('#mmt-wp-mob-vis').textContent = wt('tabVisual');
    ov.querySelector('#mmt-wp-mob-ss').textContent = wt('tabSlideshow');
    ov.querySelectorAll('#mmt-wp-mob-tabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mob === activeMobileTab);
    });

    ov.querySelector('#mmt-wp-tab-visual').textContent = wt('tabVisual');
    ov.querySelector('#mmt-wp-tab-video').textContent = wt('tabVideo');
    ov.querySelector('#mmt-wp-tab-ss').textContent = wt('tabSlideshow');
    ov.querySelectorAll('#mmt-wp-insp-tabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === activeInspectorTab);
    });

    ov.querySelector('#mmt-wp-search').placeholder = wt('searchPh');
    const sortEl = ov.querySelector('#mmt-wp-sort');
    if (!sortEl.querySelector('option')) {
      sortEl.innerHTML =
        `<option value="newest">${escHtml(wt('sortNewest'))}</option>` +
        `<option value="name">${escHtml(wt('sortName'))}</option>` +
        `<option value="size">${escHtml(wt('sortSize'))}</option>`;
    }
    sortEl.value = libSort;
    ov.querySelector('#mmt-wp-clear-btn').textContent = wt('clearLibrary');
  }

  function renderClearConfirm() {
    const ov = document.getElementById('mmt-wp-overlay');
    const box = ov ? ov.querySelector('#mmt-wp-clear-confirm') : null;
    if (!box) return;
    if (!confirmClearMode) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    box.style.display = 'flex';
    box.innerHTML =
      `<span>${escHtml(wt('clearConfirm'))}</span>` +
      `<div style="display:flex;gap:6px;">` +
      `<button type="button" class="mmt-wp-btn" id="mmt-wp-clear-no">${escHtml(wt('cancelBtn'))}</button>` +
      `<button type="button" class="mmt-wp-btn danger" id="mmt-wp-clear-yes">${escHtml(wt('confirmOk'))}</button>` +
      `</div>`;
    box.querySelector('#mmt-wp-clear-no').onclick = () => { confirmClearMode = false; renderClearConfirm(); };
    box.querySelector('#mmt-wp-clear-yes').onclick = async () => {
      confirmClearMode = false;
      await dbClearAssets();
      for (const u of thumbUrls.values()) dropUrl(u);
      thumbUrls.clear();
      libraryMeta = [];
      store.global.activeId = null;
      store.global.enabled = false;
      store.global.playlist = [];
      for (const cid of Object.keys(store.byChat)) {
        store.byChat[cid].activeId = null;
        store.byChat[cid].enabled = false;
        store.byChat[cid].playlist = [];
      }
      saveStore(store);
      syncAfterConfigChange({ reRenderMedia: true, resetTimer: true });
      renderStudioContent();
    };
  }

  function renderLibraryGrid() {
    const ov = document.getElementById('mmt-wp-overlay');
    if (!ov) return;
    const chips = ov.querySelector('#mmt-wp-chips');
    const totalBytes = libraryMeta.reduce((acc, a) => acc + (a.size || 0), 0);
    chips.innerHTML = [
      ['all', wt('filterAll')],
      ['image', wt('filterImage')],
      ['gif', wt('filterGif')],
      ['video', wt('filterVideo')],
    ].map(([k, lbl]) => (
      `<button type="button" class="mmt-wp-chip${libFilter === k ? ' active' : ''}" data-filter="${k}">${escHtml(lbl)}</button>`
    )).join('') + `<span class="mmt-wp-usage">${escHtml(wt('storageUsage', { count: libraryMeta.length, size: fmtBytes(totalBytes) }))}</span>`;
    chips.querySelectorAll('.mmt-wp-chip').forEach((b) => {
      b.onclick = () => { libFilter = b.dataset.filter; renderLibraryGrid(); };
    });

    const grid = ov.querySelector('#mmt-wp-grid');
    const list = filteredLibrary();
    const cfg = getConfigForEditScope();

    if (!list.length) {
      grid.innerHTML = `<div class="mmt-wp-empty">${escHtml(libraryMeta.length ? wt('noMatch') : wt('emptyLib'))}</div>`;
      const emp = grid.querySelector('.mmt-wp-empty');
      if (emp && !libraryMeta.length) {
        emp.onclick = () => ov.querySelector('#mmt-wp-file-input').click();
      }
      return;
    }

    grid.innerHTML = '';
    for (const item of list) {
      const card = document.createElement('div');
      const isActive = cfg.enabled && cfg.activeId === item.id;
      const inQueue = cfg.playlist.includes(item.id);
      card.className = 'mmt-wp-card' + (isActive ? ' active' : '');

      const tUrl = getThumbUrl(item);
      const resText = item.kind === 'video' && item.duration
        ? fmtDuration(item.duration)
        : (item.width && item.height ? `${item.width}×${item.height}` : fmtBytes(item.size));

      card.innerHTML = `
        <div class="mmt-wp-thumb-wrap">
          ${tUrl ? `<img class="mmt-wp-thumb-img" src="${escHtml(tUrl)}" alt="">` : ''}
          <span class="mmt-wp-badge">${escHtml(item.badge || item.ext.toUpperCase())}</span>
          <span class="mmt-wp-meta-pill">${escHtml(resText)}</span>
        </div>
        <div class="mmt-wp-card-foot">
          <div class="mmt-wp-card-title-row"></div>
          <div class="mmt-wp-card-actions">
            <label class="mmt-wp-qcheck">
              <input type="checkbox" ${inQueue ? 'checked' : ''}>
              <span>${escHtml(inQueue ? wt('inQueue') : wt('addToQueue'))}</span>
            </label>
            <div class="mmt-wp-mini-btns">
              ${item.kind === 'image' && !item.isAnimated ? `<button type="button" class="mmt-wp-mini-ico crop" title="${escHtml(wt('cropTip'))}">✂</button>` : ''}
              <button type="button" class="mmt-wp-mini-ico ren" title="${escHtml(wt('renameTip'))}">✎</button>
              <button type="button" class="mmt-wp-mini-ico del" title="${escHtml(wt('deleteTip'))}">🗑</button>
            </div>
          </div>
        </div>
      `;

      const titleRow = card.querySelector('.mmt-wp-card-title-row');
      if (renamingId === item.id) {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'mmt-wp-rename-input';
        inp.value = item.name || '';
        inp.maxLength = 60;
        let renameCommitted = false;
        const commitRename = async () => {
          if (renameCommitted) return;
          renameCommitted = true;
          const val = inp.value.trim();
          renamingId = null;
          if (val && val !== item.name) {
            await dbUpdateAssetMeta(item.id, { name: val });
            const hit = libraryMeta.find((x) => x.id === item.id);
            if (hit) hit.name = val;
          }
          renderLibraryGrid();
        };
        inp.onclick = (ev) => ev.stopPropagation();
        inp.onkeydown = (ev) => {
          if (ev.key === 'Enter') commitRename();
          if (ev.key === 'Escape') { ev.stopPropagation(); renameCommitted = true; renamingId = null; renderLibraryGrid(); }
        };
        inp.onblur = commitRename;
        titleRow.appendChild(inp);
        setTimeout(() => inp.focus(), 10);
      } else {
        const nm = document.createElement('div');
        nm.className = 'mmt-wp-card-name';
        nm.textContent = item.name || item.id;
        nm.title = item.name || '';
        titleRow.appendChild(nm);
      }

      // 悬停视频卡片自动静音预览（220ms 防抖避免快速划过时连读多 MB 视频）
      if (item.kind === 'video') {
        const tw = card.querySelector('.mmt-wp-thumb-wrap');
        tw.addEventListener('mouseenter', () => {
          if (hoverPreviewId === item.id) return;
          dropHoverPreview();
          const gen = hoverPreviewGen;
          hoverPreviewId = item.id;
          hoverPreviewTimer = setTimeout(async () => {
            hoverPreviewTimer = null;
            if (gen !== hoverPreviewGen || !overlayOpen || hoverPreviewId !== item.id || !tw.isConnected) return;
            const full = await dbGetAsset(item.id);
            if (!full || !full.blob || gen !== hoverPreviewGen || !overlayOpen || hoverPreviewId !== item.id || !tw.isConnected) return;
            hoverPreviewUrl = makeUrl(full.blob);
            if (!hoverPreviewUrl) return;
            const v = document.createElement('video');
            v.className = 'mmt-wp-thumb-hover-vid';
            v.muted = true;
            v.loop = true;
            v.playsInline = true;
            v.src = hoverPreviewUrl;
            tw.appendChild(v);
            try { v.play().catch(() => {}); } catch {}
          }, 220);
        });
        tw.addEventListener('mouseleave', () => {
          dropHoverPreview();
        });
      }

      card.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('.mmt-wp-card-actions, .mmt-wp-rename-input')) return;
        mutateActiveConfig(() => ({ enabled: true, activeId: item.id }), { reRenderMedia: true, resetTimer: true });
        renderLibraryGrid();
        updateMiniPreview();
        renderDock();
      });

      const qchk = card.querySelector('.mmt-wp-qcheck input');
      qchk.addEventListener('click', (e) => e.stopPropagation());
      qchk.addEventListener('change', () => {
        mutateActiveConfig((base) => {
          const next = base.playlist.slice();
          if (qchk.checked && !next.includes(item.id)) next.push(item.id);
          else if (!qchk.checked) {
            const i = next.indexOf(item.id);
            if (i >= 0) next.splice(i, 1);
          }
          return { playlist: next };
        });
        renderLibraryGrid();
        renderDock();
      });

      const cropBtn = card.querySelector('.mmt-wp-mini-ico.crop');
      if (cropBtn) {
        cropBtn.onclick = (e) => {
          e.stopPropagation();
          reCropAssetById(item.id);
        };
      }
      card.querySelector('.mmt-wp-mini-ico.ren').onclick = (e) => {
        e.stopPropagation();
        renamingId = item.id;
        renderLibraryGrid();
      };
      card.querySelector('.mmt-wp-mini-ico.del').onclick = async (e) => {
        e.stopPropagation();
        await dbDeleteAsset(item.id);
        const tu = thumbUrls.get(item.id);
        if (tu) { dropUrl(tu); thumbUrls.delete(item.id); }
        libraryMeta = libraryMeta.filter((x) => x.id !== item.id);
        const scrub = (cfgObj) => {
          if (!cfgObj) return;
          if (Array.isArray(cfgObj.playlist)) {
            cfgObj.playlist = cfgObj.playlist.filter((x) => x !== item.id);
          }
          if (cfgObj.activeId === item.id) {
            cfgObj.activeId = cfgObj.playlist[0] || null;
            if (!cfgObj.activeId) cfgObj.enabled = false;
          }
        };
        scrub(store.global);
        for (const cid of Object.keys(store.byChat)) scrub(store.byChat[cid]);
        saveStore(store);
        syncAfterConfigChange({ reRenderMedia: true, resetTimer: true });
        renderStudioContent();
      };

      grid.appendChild(card);
    }
  }

  function updateMiniPreview() {
    const ov = document.getElementById('mmt-wp-overlay');
    const pbox = ov ? ov.querySelector('#mmt-wp-preview-box') : null;
    if (!pbox) return;
    const cfg = getConfigForEditScope();
    const activeMeta = libraryMeta.find((x) => x.id === cfg.activeId) || null;
    const tUrl = activeMeta ? getThumbUrl(activeMeta) : '';

    let img = pbox.querySelector('.mmt-wp-preview-media');
    if (cfg.enabled && tUrl) {
      if (!img) {
        img = document.createElement('img');
        img.className = 'mmt-wp-preview-media';
        pbox.insertBefore(img, pbox.firstChild);
      }
      if (img.getAttribute('src') !== tUrl) img.setAttribute('src', tUrl);
      img.style.objectFit = cfg.fit === 'center' ? 'none' : cfg.fit;
      img.style.objectPosition = `${cfg.posX}% ${cfg.posY}%`;
      img.style.transform = `scale(${(cfg.scale / 100).toFixed(2)})`;
      img.style.filter = [
        cfg.blur > 0 ? `blur(${Math.min(12, cfg.blur * 0.6)}px)` : '',
        `brightness(${cfg.brightness}%)`,
        `contrast(${cfg.contrast}%)`,
        `saturate(${cfg.saturation}%)`,
      ].join(' ');
    } else if (img) {
      img.remove();
    }

    const scrim = pbox.querySelector('#mmt-wp-preview-scrim');
    if (scrim) scrim.style.background = `rgba(0,0,0,${(cfg.dim / 100).toFixed(2)})`;
    pbox.querySelectorAll('.mmt-wp-pb').forEach((b) => {
      b.style.opacity = String(cfg.bubbleOpacity / 100);
    });
  }

  function makeSliderField(label, valueText, min, max, step, val, onInput) {
    const wrap = document.createElement('div');
    wrap.className = 'mmt-wp-field';
    wrap.innerHTML = `
      <div class="mmt-wp-field-head">
        <span>${escHtml(label)}</span>
        <span class="mmt-wp-field-val">${escHtml(valueText)}</span>
      </div>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${val}">
    `;
    const inp = wrap.querySelector('input');
    const vEl = wrap.querySelector('.mmt-wp-field-val');
    inp.addEventListener('input', () => {
      const txt = onInput(Number(inp.value));
      if (txt != null) vEl.textContent = txt;
      updateMiniPreview();
    });
    inp.addEventListener('change', () => { saveStore(store, true); });
    return wrap;
  }

  function makeToggleField(label, checked, onChange) {
    const row = document.createElement('label');
    row.className = 'mmt-wp-row-toggle';
    row.innerHTML = `<span>${escHtml(label)}</span><input type="checkbox" ${checked ? 'checked' : ''}>`;
    row.querySelector('input').addEventListener('change', (e) => {
      onChange(!!e.target.checked);
      updateMiniPreview();
    });
    return row;
  }

  function renderInspector() {
    const ov = document.getElementById('mmt-wp-overlay');
    const body = ov ? ov.querySelector('#mmt-wp-insp-body') : null;
    if (!body) return;
    body.innerHTML = '';
    const cfg = getConfigForEditScope();

    if (activeInspectorTab === 'visual') {
      // 填充方式
      const fitField = document.createElement('div');
      fitField.className = 'mmt-wp-field';
      fitField.innerHTML = `<div class="mmt-wp-field-head"><span>${escHtml(wt('fitLabel'))}</span></div><div class="mmt-wp-presets"></div>`;
      const fitBtns = fitField.querySelector('.mmt-wp-presets');
      for (const [k, lbl] of [['cover', wt('fitCover')], ['contain', wt('fitContain')], ['fill', wt('fitFill')], ['center', wt('fitCenter')]]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cfg.fit === k ? 'active' : '';
        b.textContent = lbl;
        b.onclick = () => { mutateActiveConfig(() => ({ fit: k })); renderInspector(); updateMiniPreview(); };
        fitBtns.appendChild(b);
      }
      body.appendChild(fitField);

      body.appendChild(makeSliderField(wt('scaleLabel'), cfg.scale + '%', 100, 150, 1, cfg.scale, (n) => {
        mutateActiveConfig(() => ({ scale: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('posXLabel'), cfg.posX + '%', 0, 100, 1, cfg.posX, (n) => {
        mutateActiveConfig(() => ({ posX: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('posYLabel'), cfg.posY + '%', 0, 100, 1, cfg.posY, (n) => {
        mutateActiveConfig(() => ({ posY: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('blurLabel'), cfg.blur + 'px', 0, 20, 0.5, cfg.blur, (n) => {
        mutateActiveConfig(() => ({ blur: n }), { debounceSave: true });
        return n + 'px';
      }));
      body.appendChild(makeSliderField(wt('brightnessLabel'), cfg.brightness + '%', 30, 150, 1, cfg.brightness, (n) => {
        mutateActiveConfig(() => ({ brightness: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('contrastLabel'), cfg.contrast + '%', 50, 150, 1, cfg.contrast, (n) => {
        mutateActiveConfig(() => ({ contrast: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('saturationLabel'), cfg.saturation + '%', 0, 200, 1, cfg.saturation, (n) => {
        mutateActiveConfig(() => ({ saturation: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('dimLabel'), cfg.dim + '%', 0, 80, 1, cfg.dim, (n) => {
        mutateActiveConfig(() => ({ dim: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('bubbleOpacityLabel'), cfg.bubbleOpacity + '%', 60, 100, 1, cfg.bubbleOpacity, (n) => {
        mutateActiveConfig(() => ({ bubbleOpacity: n }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('parallaxLabel'), String(cfg.parallax), 0, 20, 1, cfg.parallax, (n) => {
        mutateActiveConfig(() => ({ parallax: n }), { debounceSave: true });
        return String(n);
      }));
      body.appendChild(makeToggleField(wt('glassBarsLabel'), cfg.glassBars, (v) => {
        mutateActiveConfig(() => ({ glassBars: v }));
      }));

      const rst = document.createElement('button');
      rst.type = 'button';
      rst.className = 'mmt-wp-btn';
      rst.style.alignSelf = 'flex-start';
      rst.textContent = wt('resetVisualBtn');
      rst.onclick = () => {
        mutateActiveConfig(() => ({
          fit: 'cover', scale: 100, posX: 50, posY: 50,
          blur: 0, brightness: 100, contrast: 100, saturation: 100,
          dim: 18, bubbleOpacity: 94, glassBars: true, parallax: 0,
        }));
        renderInspector();
        updateMiniPreview();
      };
      body.appendChild(rst);
    } else if (activeInspectorTab === 'video') {
      const curMeta = libraryMeta.find((x) => x.id === cfg.activeId);
      if (!curMeta || curMeta.kind !== 'video') {
        const note = document.createElement('div');
        note.style.cssText = 'font-size:11.5px;padding:8px 10px;border-radius:8px;background:rgba(148,163,184,0.14);opacity:0.85;line-height:1.5;';
        note.textContent = wt('videoStaticNotice');
        body.appendChild(note);
      }
      body.appendChild(makeToggleField(wt('videoPausedLabel'), cfg.paused, (v) => {
        mutateActiveConfig(() => ({ paused: v }));
        renderStudioChrome();
      }));
      body.appendChild(makeToggleField(wt('videoMutedLabel'), cfg.muted, (v) => {
        mutateActiveConfig(() => ({ muted: v }));
        renderStudioChrome();
      }));
      body.appendChild(makeSliderField(wt('volumeLabel'), cfg.volume + '%', 0, 100, 1, cfg.volume, (n) => {
        mutateActiveConfig((base) => ({ volume: n, muted: n === 0 ? true : (n > 0 ? false : base.muted) }), { debounceSave: true });
        return n + '%';
      }));
      body.appendChild(makeSliderField(wt('rateLabel'), cfg.playbackRate.toFixed(2) + 'x', 0.25, 2, 0.05, cfg.playbackRate, (n) => {
        const rounded = Math.round(n * 100) / 100;
        mutateActiveConfig(() => ({ playbackRate: rounded }), { debounceSave: true });
        return rounded.toFixed(2) + 'x';
      }));
      body.appendChild(makeToggleField(wt('pauseHiddenLabel'), cfg.pauseWhenHidden, (v) => {
        mutateActiveConfig(() => ({ pauseWhenHidden: v }));
      }));
    } else {
      body.appendChild(makeToggleField(wt('slideshowEnableLabel'), cfg.slideshowEnabled, (v) => {
        mutateActiveConfig(() => ({ slideshowEnabled: v }), { reRenderMedia: true, resetTimer: true });
        renderDock();
      }));

      // 轮播顺序
      const ordField = document.createElement('div');
      ordField.className = 'mmt-wp-field';
      ordField.innerHTML = `<div class="mmt-wp-field-head"><span>${escHtml(wt('orderLabel'))}</span></div><div class="mmt-wp-presets"></div>`;
      for (const [k, lbl] of [['sequential', wt('orderSeq')], ['shuffle', wt('orderShuffle')]]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cfg.order === k ? 'active' : '';
        b.textContent = lbl;
        b.onclick = () => { mutateActiveConfig(() => ({ order: k })); renderInspector(); };
        ordField.querySelector('.mmt-wp-presets').appendChild(b);
      }
      body.appendChild(ordField);

      // 转场特效
      const trField = document.createElement('div');
      trField.className = 'mmt-wp-field';
      trField.innerHTML = `<div class="mmt-wp-field-head"><span>${escHtml(wt('transitionLabel'))}</span></div><div class="mmt-wp-presets"></div>`;
      for (const [k, lbl] of [['fade', wt('trFade')], ['blur-fade', wt('trBlurFade')], ['slide', wt('trSlide')], ['zoom', wt('trZoom')], ['none', wt('trNone')]]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cfg.transition === k ? 'active' : '';
        b.textContent = lbl;
        b.onclick = () => { mutateActiveConfig(() => ({ transition: k })); renderInspector(); };
        trField.querySelector('.mmt-wp-presets').appendChild(b);
      }
      body.appendChild(trField);

      body.appendChild(makeSliderField(wt('transitionMsLabel'), cfg.transitionMs + 'ms', 0, 2000, 50, cfg.transitionMs, (n) => {
        mutateActiveConfig(() => ({ transitionMs: n }), { debounceSave: true });
        return n + 'ms';
      }));

      // 时间间隔快捷预设 + 自定义
      const intField = document.createElement('div');
      intField.className = 'mmt-wp-field';
      intField.innerHTML = `<div class="mmt-wp-field-head"><span>${escHtml(wt('intervalLabel'))}</span><span class="mmt-wp-field-val">${escHtml(fmtCountdown(cfg.intervalSec))}</span></div><div class="mmt-wp-presets"></div>`;
      const pWrap = intField.querySelector('.mmt-wp-presets');
      for (const [sec, lbl] of [[10, '10s'], [30, '30s'], [60, '1m'], [300, '5m'], [900, '15m'], [1800, '30m'], [3600, '1h']]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cfg.intervalSec === sec ? 'active' : '';
        b.textContent = lbl;
        b.onclick = () => {
          mutateActiveConfig(() => ({ intervalSec: sec }), { resetTimer: true });
          renderInspector();
          renderDock();
        };
        pWrap.appendChild(b);
      }
      const customWrap = document.createElement('div');
      customWrap.className = 'mmt-wp-custom-int';
      const numInp = document.createElement('input');
      numInp.type = 'number';
      numInp.min = '3';
      numInp.max = '86400';
      const unitSel = document.createElement('select');
      unitSel.className = 'mmt-wp-select';
      unitSel.innerHTML =
        `<option value="1">${escHtml(wt('unitSec'))}</option>` +
        `<option value="60">${escHtml(wt('unitMin'))}</option>` +
        `<option value="3600">${escHtml(wt('unitHour'))}</option>`;
      if (cfg.intervalSec % 3600 === 0) {
        unitSel.value = '3600';
        numInp.value = String(cfg.intervalSec / 3600);
      } else if (cfg.intervalSec % 60 === 0) {
        unitSel.value = '60';
        numInp.value = String(cfg.intervalSec / 60);
      } else {
        unitSel.value = '1';
        numInp.value = String(cfg.intervalSec);
      }
      const applyCustomInt = () => {
        const mult = Number(unitSel.value) || 1;
        const raw = Number(numInp.value) || 30;
        const sec = Math.round(clampNum(raw * mult, 3, 86400, 30));
        mutateActiveConfig(() => ({ intervalSec: sec }), { resetTimer: true });
        intField.querySelector('.mmt-wp-field-val').textContent = fmtCountdown(sec);
        pWrap.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
        renderDock();
      };
      numInp.addEventListener('change', applyCustomInt);
      unitSel.addEventListener('change', applyCustomInt);
      customWrap.append(numInp, unitSel);
      intField.appendChild(customWrap);
      body.appendChild(intField);

      body.appendChild(makeToggleField(wt('advanceVideoEndLabel'), cfg.advanceOnVideoEnd, (v) => {
        mutateActiveConfig(() => ({ advanceOnVideoEnd: v }));
      }));
    }
  }

  function updateDockCountdownUI(cfg = effectiveConfig()) {
    const ov = document.getElementById('mmt-wp-overlay');
    if (!ov) return;
    const statusEl = ov.querySelector('#mmt-wp-dock-status');
    const fillEl = ov.querySelector('#mmt-wp-dock-fill');
    if (!statusEl || !fillEl) return;
    if (!cfg.enabled || !cfg.activeId) {
      statusEl.textContent = wt('wallpaperOffState');
      fillEl.style.width = '0%';
      return;
    }
    if (!cfg.slideshowEnabled || cfg.playlist.length <= 1) {
      statusEl.textContent = wt('slideshowSingle');
      fillEl.style.width = '100%';
      return;
    }
    if (cfg.paused) {
      statusEl.textContent = wt('slideshowPaused');
      return;
    }
    const totalMs = Math.max(3, cfg.intervalSec) * 1000;
    const pct = Math.min(100, Math.max(0, ((totalMs - remainingMs) / totalMs) * 100));
    statusEl.textContent = wt('nextIn', { s: fmtCountdown(remainingMs / 1000) });
    fillEl.style.width = pct.toFixed(1) + '%';
  }

  function renderDock() {
    const ov = document.getElementById('mmt-wp-overlay');
    if (!ov) return;
    const head = ov.querySelector('#mmt-wp-dock-head');
    const strip = ov.querySelector('#mmt-wp-queue-strip');
    const cfg = getConfigForEditScope();

    head.innerHTML = `
      <strong>${escHtml(wt('playlistTitle'))} (${cfg.playlist.length})</strong>
      <div class="mmt-wp-progress-wrap"><div class="mmt-wp-progress-fill" id="mmt-wp-dock-fill"></div></div>
      <span id="mmt-wp-dock-status" style="min-width:86px;text-align:right;font-variant-numeric:tabular-nums;"></span>
      <button type="button" class="mmt-wp-btn" id="mmt-wp-prev">${escHtml(wt('prevBtn'))}</button>
      <button type="button" class="mmt-wp-btn" id="mmt-wp-playpause">${escHtml(cfg.paused ? wt('playBtn') : wt('pauseBtn'))}</button>
      <button type="button" class="mmt-wp-btn" id="mmt-wp-next">${escHtml(wt('nextBtn'))}</button>
      <button type="button" class="mmt-wp-btn" id="mmt-wp-qall">${escHtml(wt('addAllQueue'))}</button>
      <button type="button" class="mmt-wp-btn" id="mmt-wp-qclr">${escHtml(wt('clearQueue'))}</button>
      <button type="button" class="mmt-wp-btn" id="mmt-wp-apply-global">${escHtml(wt('applyGlobal'))}</button>
      <button type="button" class="mmt-wp-btn danger" id="mmt-wp-disable">${escHtml(wt('turnOffWp'))}</button>
    `;
    head.querySelector('#mmt-wp-prev').onclick = () => { stepPlaylist(-1); renderDock(); renderLibraryGrid(); updateMiniPreview(); };
    head.querySelector('#mmt-wp-next').onclick = () => { stepPlaylist(1); renderDock(); renderLibraryGrid(); updateMiniPreview(); };
    head.querySelector('#mmt-wp-playpause').onclick = () => {
      mutateActiveConfig((b) => ({ paused: !b.paused }));
      renderDock();
      renderStudioChrome();
    };
    head.querySelector('#mmt-wp-qall').onclick = () => {
      const ids = libraryMeta.map((x) => x.id);
      mutateActiveConfig((b) => ({
        playlist: ids,
        activeId: b.activeId || ids[0] || null,
        enabled: ids.length ? true : b.enabled,
      }), { reRenderMedia: true });
      renderStudioContent();
    };
    head.querySelector('#mmt-wp-qclr').onclick = () => {
      mutateActiveConfig(() => ({ playlist: [], slideshowEnabled: false }));
      renderDock();
      renderLibraryGrid();
    };
    head.querySelector('#mmt-wp-apply-global').onclick = () => {
      const src = getConfigForEditScope();
      store.global = clampConfig(src);
      if (currentChatId && store.byChat[currentChatId]) {
        store.byChat[currentChatId] = { useGlobal: true, ...clampConfig(src) };
      }
      saveStore(store);
      editScope = 'global';
      syncAfterConfigChange({ reRenderMedia: true, resetTimer: true });
      toast(wt('appliedGlobal'), true);
      renderStudioContent();
    };
    head.querySelector('#mmt-wp-disable').onclick = () => {
      mutateActiveConfig(() => ({ enabled: false }), { reRenderMedia: true });
      renderStudioContent();
    };

    strip.innerHTML = '';
    if (!cfg.playlist.length) {
      const emp = document.createElement('div');
      emp.style.cssText = 'font-size:11.5px;opacity:0.7;';
      emp.textContent = wt('playlistEmpty');
      strip.appendChild(emp);
      updateDockCountdownUI(cfg);
      return;
    }

    const byId = new Map(libraryMeta.map((x) => [x.id, x]));
    let dragFromIdx = -1;
    cfg.playlist.forEach((id, idx) => {
      const item = byId.get(id);
      if (!item) return;
      const q = document.createElement('div');
      q.className = 'mmt-wp-qitem' + (cfg.enabled && cfg.activeId === id ? ' active' : '');
      q.draggable = true;
      const tUrl = getThumbUrl(item);
      q.innerHTML = `
        ${tUrl ? `<img src="${escHtml(tUrl)}" alt="">` : '<div style="height:42px;"></div>'}
        <div class="mmt-wp-qbar">
          <button type="button" class="ql" title="${escHtml(wt('moveLeft'))}">‹</button>
          <button type="button" class="qd" title="${escHtml(wt('removeQueue'))}">×</button>
          <button type="button" class="qr" title="${escHtml(wt('moveRight'))}">›</button>
        </div>
      `;
      q.addEventListener('dragstart', (ev) => {
        dragFromIdx = idx;
        if (ev.dataTransfer) {
          ev.dataTransfer.setData('text/x-mmt-wp-qidx', String(idx));
          ev.dataTransfer.effectAllowed = 'move';
        }
      });
      q.addEventListener('dragover', (ev) => {
        ev.preventDefault();
      });
      q.addEventListener('drop', (ev) => {
        ev.preventDefault();
        const from = ev.dataTransfer ? Number(ev.dataTransfer.getData('text/x-mmt-wp-qidx')) : dragFromIdx;
        if (!Number.isInteger(from) || from < 0 || from === idx) return;
        mutateActiveConfig((b) => {
          const arr = b.playlist.slice();
          const [moved] = arr.splice(from, 1);
          arr.splice(idx, 0, moved);
          return { playlist: arr };
        });
        renderDock();
      });
      q.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('button')) return;
        mutateActiveConfig(() => ({ enabled: true, activeId: id }), { reRenderMedia: true, resetTimer: true });
        renderStudioContent();
      });
      q.querySelector('.ql').onclick = () => {
        if (idx <= 0) return;
        mutateActiveConfig((b) => {
          const arr = b.playlist.slice();
          [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
          return { playlist: arr };
        });
        renderDock();
      };
      q.querySelector('.qr').onclick = () => {
        if (idx >= cfg.playlist.length - 1) return;
        mutateActiveConfig((b) => {
          const arr = b.playlist.slice();
          [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
          return { playlist: arr };
        });
        renderDock();
      };
      q.querySelector('.qd').onclick = () => {
        mutateActiveConfig((b) => ({ playlist: b.playlist.filter((x) => x !== id) }));
        renderDock();
        renderLibraryGrid();
      };
      strip.appendChild(q);
    });
    updateDockCountdownUI(cfg);
  }

  function renderPeekHud() {
    const ov = document.getElementById('mmt-wp-overlay');
    const hud = ov ? ov.querySelector('#mmt-wp-peek-hud') : null;
    if (!hud || !peekMode) return;
    const cfg = getConfigForEditScope();
    hud.innerHTML = `
      <div class="mmt-wp-peek-head">
        <span>${escHtml(wt('peekBtn'))}</span>
        <div style="display:flex;gap:5px;">
          <button type="button" class="mmt-wp-btn icon-only" id="mmt-wp-pk-prev">◀</button>
          <button type="button" class="mmt-wp-btn icon-only" id="mmt-wp-pk-pause">${cfg.paused ? '▶' : '⏸'}</button>
          <button type="button" class="mmt-wp-btn icon-only" id="mmt-wp-pk-next">▶</button>
          <button type="button" class="mmt-wp-btn primary" id="mmt-wp-pk-back">${escHtml(wt('peekExit'))}</button>
        </div>
      </div>
      <div class="mmt-wp-peek-row">
        <span>${escHtml(wt('dimLabel'))}</span>
        <input type="range" id="mmt-wp-pk-dim" min="0" max="80" value="${cfg.dim}">
        <span id="mmt-wp-pk-dim-v">${cfg.dim}%</span>
      </div>
      <div class="mmt-wp-peek-row">
        <span>${escHtml(wt('blurLabel'))}</span>
        <input type="range" id="mmt-wp-pk-blur" min="0" max="20" step="0.5" value="${cfg.blur}">
        <span id="mmt-wp-pk-blur-v">${cfg.blur}px</span>
      </div>
      <div class="mmt-wp-peek-row">
        <span>${escHtml(wt('brightnessLabel'))}</span>
        <input type="range" id="mmt-wp-pk-br" min="30" max="150" value="${cfg.brightness}">
        <span id="mmt-wp-pk-br-v">${cfg.brightness}%</span>
      </div>
      <div class="mmt-wp-peek-row">
        <span>${escHtml(wt('bubbleOpacityLabel'))}</span>
        <input type="range" id="mmt-wp-pk-bo" min="60" max="100" value="${cfg.bubbleOpacity}">
        <span id="mmt-wp-pk-bo-v">${cfg.bubbleOpacity}%</span>
      </div>
    `;
    hud.querySelector('#mmt-wp-pk-back').onclick = () => {
      peekMode = false;
      ov.classList.remove('mmt-wp-peek');
      renderStudioContent();
    };
    hud.querySelector('#mmt-wp-pk-prev').onclick = () => stepPlaylist(-1);
    hud.querySelector('#mmt-wp-pk-next').onclick = () => stepPlaylist(1);
    hud.querySelector('#mmt-wp-pk-pause').onclick = () => {
      mutateActiveConfig((b) => ({ paused: !b.paused }));
      renderPeekHud();
    };
    const bindPk = (id, vid, unit, fn) => {
      const inp = hud.querySelector(id);
      const valEl = hud.querySelector(vid);
      inp.addEventListener('input', () => {
        const n = Number(inp.value);
        valEl.textContent = n + unit;
        mutateActiveConfig(() => fn(n), { debounceSave: true });
      });
      inp.addEventListener('change', () => { saveStore(store, true); });
    };
    bindPk('#mmt-wp-pk-dim', '#mmt-wp-pk-dim-v', '%', (n) => ({ dim: n }));
    bindPk('#mmt-wp-pk-blur', '#mmt-wp-pk-blur-v', 'px', (n) => ({ blur: n }));
    bindPk('#mmt-wp-pk-br', '#mmt-wp-pk-br-v', '%', (n) => ({ brightness: n }));
    bindPk('#mmt-wp-pk-bo', '#mmt-wp-pk-bo-v', '%', (n) => ({ bubbleOpacity: n }));
  }

  function renderStudioContent() {
    renderStudioChrome();
    renderClearConfirm();
    renderLibraryGrid();
    updateMiniPreview();
    renderInspector();
    renderDock();
    if (peekMode) renderPeekHud();
  }

  async function openStudio() {
    ensureStyles();
    currentChatId = readCurrentChatId();
    editScope = currentChatId ? 'chat' : 'global';

    const ov = buildStudioOverlay();
    overlayOpen = true;
    peekMode = false;
    if (ov.style) ov.style.display = '';
    ov.classList.remove('mmt-wp-peek');
    ov.classList.add('open');
    syncSlideshowLoop();
    libraryMeta = await dbListAssetsMeta();
    renderStudioContent();
  }

  function closeStudio() {
    overlayOpen = false;
    peekMode = false;
    renamingId = null;
    confirmClearMode = false;
    saveStore(store, true);
    dropHoverPreview();
    const ov = document.getElementById('mmt-wp-overlay');
    if (ov) {
      ov.classList.remove('open', 'mmt-wp-peek');
      const grid = ov.querySelector('#mmt-wp-grid');
      if (grid) grid.innerHTML = '';
      const qStrip = ov.querySelector('#mmt-wp-queue-strip');
      if (qStrip) qStrip.innerHTML = '';
    }
    revokeAllThumbUrls();
    libraryMeta = [];
    syncSlideshowLoop();
  }

  // ── 状态同步总调度 ──
  function syncAfterConfigChange({ reRenderMedia = false, resetTimer = false } = {}) {
    const cfg = effectiveConfig();
    if (resetTimer) resetSlideshowTimer(cfg);
    ensureChatButton();
    if (!currentChatId || !cfg.enabled || !cfg.activeId) {
      clearAllStage();
    } else if (reRenderMedia || loadedAssetId !== cfg.activeId) {
      renderStageMedia(cfg);
    } else {
      applyMediaParamsOnly(cfg);
    }
    syncParallaxBinding(cfg);
    syncSlideshowLoop(cfg);
  }

  function onChatOpened(chatId) {
    currentChatId = chatId ? String(chatId) : readCurrentChatId();
    refreshVisibilityPause();
    const cfg = effectiveConfig();
    resetSlideshowTimer(cfg);
    ensureChatButton();
    if (currentChatId && cfg.enabled && cfg.activeId) {
      renderStageMedia(cfg);
    } else {
      clearAllStage();
    }
    syncParallaxBinding(cfg);
    syncSlideshowLoop(cfg);
  }

  function onChatClosed() {
    currentChatId = null;
    refreshVisibilityPause();
    clearAllStage();
    stopSlideshowLoop();
    syncParallaxBinding(DEFAULT_CONFIG);
    ensureChatButton();
    if (overlayOpen) closeStudio();
  }

  // ── 对外 API + 测试桩 ──
  window.mmtWallpaper = {
    open: openStudio,
    close: closeStudio,
    importFiles,
    stepPlaylist,
    refresh: () => syncAfterConfigChange({ reRenderMedia: true }),
    getConfig: () => effectiveConfig(),
    _util: {
      EXT_MAP,
      DEFAULT_CONFIG,
      classifyMediaFile,
      isAnimatedWebpBytes,
      computeInitialCropRect,
      clampCropRect,
      cropRectToPixels,
      clampConfig,
      pickNextIndex,
      pickPrevIndex,
      parseConfigStore,
      resolveEffectiveConfig,
    },
  };

  function bootstrap() {
    ensureStyles();
    ensureChatButton();
    currentChatId = readCurrentChatId();
    hiddenPaused = computeHiddenState();
    resetSlideshowTimer();
    syncSlideshowLoop();
    bindParallax();

    if (currentChatId) onChatOpened(currentChatId);

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('mmt:chat-opened', (e) => {
        onChatOpened(e && e.detail ? e.detail.chatId : null);
      });
      window.addEventListener('mmt:chat-closed', () => onChatClosed());
      window.addEventListener('blur', () => { windowBlurred = true; refreshVisibilityPause(); });
      window.addEventListener('focus', () => { windowBlurred = false; refreshVisibilityPause(); });
      window.addEventListener('pagehide', () => {
        saveStore(store, true);
        dropHoverPreview();
        revokeAllThumbUrls();
        clearAllStage();
      });
    }
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', refreshVisibilityPause);
    }
    if (typeof MutationObserver === 'function' && document.documentElement) {
      try {
        const obs = new MutationObserver(() => refreshVisibilityPause());
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
      } catch {}
    }

    // 轻量一次性自检等待（若工具栏尚未挂载，轮询至就绪后立即停止）
    if (!document.getElementById('btn-wallpaper')) {
      let tries = 0;
      const t = setInterval(() => {
        if (ensureChatButton() || ++tries > 30) clearInterval(t);
      }, 250);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
  else bootstrap();
})();
