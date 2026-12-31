import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CafeAssetManager, disposeObject3D, pickCafeClips, handleFsFileResponse, repairStaticEyeMouth, retargetSharedCafeClips } from './cafe-assets.js';
import {
  GRID_W, GRID_D, CELL_SIZE, HALF_W, HALF_D,
  gridToWorld, worldToGrid, worldToCell, cellCenterWorld,
  getEffectiveSpan, CafeStudentAgent,
} from './cafe-ai.js';

const I18N = {
  'zh-CN': {
    title: 'Schale 3D 咖啡厅',
    starterBadge: '内置试用版',
    packBadge: '外置资源包',
    unitStudents: '人',
    unitItems: '件',
    unitExclusive: '联动',
    mountedPackFmt: '已挂载外置资源包：{dir}（{st} 名学生 / {fn} 件家具）',
    catAll: '全部',
    catSofaChair: '沙发/椅',
    catTable: '桌/吧台',
    catShelfDesk: '书架/展示',
    catCarpetPool: '地毯/泳池',
    catDecor: '装饰/摆件',
    modeBrowse: '观览互动',
    modeEdit: '装修布置',
    layoutCafe: '纯咖啡厅',
    layoutSplit: '分屏桃信',
    btnStudents: '值班学生',
    btnDecor: '装修目录',
    btnPack: '资源包',
    btnClose: '返回桃信',
    loading: '正在布置咖啡厅场景',
    patBtn: '摸头 ♥',
    interactBtn: '找家具互动 ✨',
    chatBtn: '桃信聊天 💬',
    inspectBtn: '动作/表情 🎬',
    followBtn: '跟随镜头 📷',
    inviteBtn: '邀请互动 ✨',
    rotateBtn: '旋转 90°',
    deleteBtn: '收回家具',
    resumeAi: '恢复自由活动',
    stopExclusiveBtn: '结束联动',
    exclusiveTab: '✨ 专属联动',
    exclusivePrefix: '✨ 专属联动：',
    guideTitleMissing: '未找到原外置资源包目录',
    guideTitleStarter: '3D 咖啡厅资源包向导',
    guideDescMissing: '您之前配置的资源目录当前不可访问（可能更换了电脑或移动了文件夹）：',
    guideDescStarter: '当前运行在内置基础模式（含 3 件经典家具，未内置学生模型）。可选择任意包含 .glb 模型的本地文件夹或模型资源包目录，也可直接导入单个 .glb 学生/家具模型。',
    guideBtnSelect: '选择本地模型目录（支持任意 .glb 文件夹）',
    guideBtnPrepare: '新建模型目录（选择保存位置）',
    guideBtnUseStarter: '先用内置试用版体验',
    guideBtnOpenDir: '打开当前模型目录',
    guideBtnImportStu: '导入学生模型 (.glb)',
    guideBtnImportFurn: '导入家具模型 (.glb)',
    guideBtnClearPack: '断开 / 更换目录',
    guidePreparedTip: '当前已关联目录：',
    guidePickWebDir: '选择本机模型文件夹（任意目录 / 无需上传）',
    guideRemotePh: '或填入局域网/远程模型包基础 URL',
    guideSaveRemote: '连接 URL',
    quickPlaceBtn: '放入',
    placementHint: '点击地面网格放置家具 · 右键/ESC 取消 · 按 R 旋转 90°',
    editDragHint: '装修模式：按住家具可在地面拖动移动 · 点击选中按 R 旋转 90°',
    noFurnSlots: '该摆件暂无可用空余互动槽位',
    noAnimClips: '该模型仅含静态网格，已用气泡展示互动',
  },
  'zh-TW': {
    title: 'Schale 3D 咖啡廳',
    starterBadge: '內建試用版',
    packBadge: '外置資源包',
    unitStudents: '人',
    unitItems: '件',
    unitExclusive: '聯動',
    mountedPackFmt: '已掛載外置資源包：{dir}（{st} 名學生 / {fn} 件家具）',
    catAll: '全部',
    catSofaChair: '沙發/椅',
    catTable: '桌/吧台',
    catShelfDesk: '書架/展示',
    catCarpetPool: '地毯/泳池',
    catDecor: '裝飾/擺件',
    modeBrowse: '觀覽互動',
    modeEdit: '裝修佈置',
    layoutCafe: '純咖啡廳',
    layoutSplit: '分欄桃信',
    btnStudents: '值班學生',
    btnDecor: '裝修目錄',
    btnPack: '資源包',
    btnClose: '返回桃信',
    loading: '正在佈置咖啡廳場景',
    patBtn: '摸頭 ♥',
    interactBtn: '找家具互動 ✨',
    chatBtn: '桃信聊天 💬',
    inspectBtn: '動作/表情 🎬',
    followBtn: '跟隨鏡頭 📷',
    inviteBtn: '邀請互動 ✨',
    rotateBtn: '旋轉 90°',
    deleteBtn: '收回家具',
    resumeAi: '恢復自由活動',
    stopExclusiveBtn: '結束連動',
    exclusiveTab: '✨ 專屬連動',
    exclusivePrefix: '✨ 專屬連動：',
    guideTitleMissing: '找不到原外置資源包目錄',
    guideTitleStarter: '3D 咖啡廳資源包精靈',
    guideDescMissing: '您先前設定的資源目錄目前無法存取（可能更換了電腦或移動了資料夾）：',
    guideDescStarter: '目前處於內建基礎模式（含 3 件經典家具，未內建學生模型）。可選擇任意包含 .glb 模型的本機資料夾或模型資源包，亦可直接匯入單一 .glb 學生/家具模型。',
    guideBtnSelect: '選擇本機模型目錄（支援任意 .glb 資料夾）',
    guideBtnPrepare: '新建模型目錄（選擇儲存位置）',
    guideBtnUseStarter: '先用內建試用版體驗',
    guideBtnOpenDir: '開啟目前模型目錄',
    guideBtnImportStu: '匯入學生模型 (.glb)',
    guideBtnImportFurn: '匯入家具模型 (.glb)',
    guideBtnClearPack: '中斷 / 更換目錄',
    guidePreparedTip: '目前已關聯目錄：',
    guidePickWebDir: '選擇本機模型資料夾（任意目錄 / 免上傳）',
    guideRemotePh: '或填入區域網路/遠端資源包網址',
    guideSaveRemote: '連線 URL',
    quickPlaceBtn: '放入',
    placementHint: '點擊地板網格放置家具 · 右鍵/ESC 取消 · R 旋轉 90°',
    editDragHint: '裝修模式：按住家具可在地板拖曳移動 · 點擊選中按 R 旋轉 90°',
    noFurnSlots: '該家具目前沒有空餘互動槽位',
    noAnimClips: '此模型為靜態網格，已改用氣泡互動',
  },
  en: {
    title: 'Schale 3D Cafe',
    starterBadge: 'Starter Pack',
    packBadge: 'External Pack',
    unitStudents: ' students',
    unitItems: ' items',
    unitExclusive: ' scenes',
    mountedPackFmt: 'External pack mounted: {dir} ({st} students / {fn} items)',
    catAll: 'All',
    catSofaChair: 'Sofas & Chairs',
    catTable: 'Tables & Bars',
    catShelfDesk: 'Shelves & Desks',
    catCarpetPool: 'Rugs & Pools',
    catDecor: 'Decor',
    modeBrowse: 'Interact',
    modeEdit: 'Decorate',
    layoutCafe: 'Cafe Only',
    layoutSplit: 'Split Chat',
    btnStudents: 'Roster',
    btnDecor: 'Furniture',
    btnPack: 'Pack',
    btnClose: 'Back to Chat',
    loading: 'Preparing Cafe stage',
    patBtn: 'Headpat ♥',
    interactBtn: 'Use Furniture ✨',
    chatBtn: 'MomoTalk 💬',
    inspectBtn: 'Poses & Mouth 🎬',
    followBtn: 'Follow Cam 📷',
    inviteBtn: 'Invite Here ✨',
    rotateBtn: 'Rotate 90°',
    deleteBtn: 'Remove',
    resumeAi: 'Resume Free Roam',
    stopExclusiveBtn: 'End Scene',
    exclusiveTab: '✨ Exclusive',
    exclusivePrefix: '✨ Exclusive: ',
    guideTitleMissing: 'Resource Pack Folder Missing',
    guideTitleStarter: '3D Cafe Resource Pack Guide',
    guideDescMissing: 'Your previously selected resource folder could not be found (moved folder or new PC):',
    guideDescStarter: 'Running in Built-in Base Mode (3 starter furniture items, no bundled student models). Pick any folder containing .glb models or a local model pack, or import individual .glb files directly.',
    guideBtnSelect: 'Select Local Model Folder (Any .glb Folder)',
    guideBtnPrepare: 'Create Model Folder (Choose Location)',
    guideBtnUseStarter: 'Continue with Built-in Starter',
    guideBtnOpenDir: 'Open Current Folder',
    guideBtnImportStu: 'Import Student (.glb)',
    guideBtnImportFurn: 'Import Furniture (.glb)',
    guideBtnClearPack: 'Disconnect / Change Folder',
    guidePreparedTip: 'Linked model directory:',
    guidePickWebDir: 'Pick Local Folder (Offline / Any Folder)',
    guideRemotePh: 'Or enter local/remote pack URL',
    guideSaveRemote: 'Connect URL',
    quickPlaceBtn: 'Place',
    placementHint: 'Click floor grid to place · Right-click/ESC cancel · R rotate 90°',
    editDragHint: 'Decorate mode: Drag furniture across floor · Click & press R to rotate 90°',
    noFurnSlots: 'No free interaction slots nearby right now',
    noAnimClips: 'Static mesh model — interactive bubble active',
  },
  ja: {
    title: 'シャーレ 3D カフェ',
    starterBadge: '体験版',
    packBadge: '外部パック',
    unitStudents: '名',
    unitItems: '点',
    unitExclusive: '連動',
    mountedPackFmt: '外部パック読込済：{dir}（生徒 {st} 名 / 家具 {fn} 点）',
    catAll: 'すべて',
    catSofaChair: 'ソファ・椅子',
    catTable: 'テーブル・バー',
    catShelfDesk: '棚・デスク',
    catCarpetPool: 'ラグ・プール',
    catDecor: '装飾・小物',
    modeBrowse: '観覧・交流',
    modeEdit: '模様替え',
    layoutCafe: 'カフェのみ',
    layoutSplit: '2画面トーク',
    btnStudents: '生徒管理',
    btnDecor: '家具一覧',
    btnPack: 'パック',
    btnClose: 'トークへ戻る',
    loading: 'カフェを読み込み中',
    patBtn: 'なでなで ♥',
    interactBtn: '家具と交流 ✨',
    chatBtn: 'トークを開く 💬',
    inspectBtn: 'モーション・口 🎬',
    followBtn: 'カメラ追従 📷',
    inviteBtn: 'ここに招待 ✨',
    rotateBtn: '90°回転',
    deleteBtn: '撤去',
    resumeAi: '自由行動に戻す',
    stopExclusiveBtn: '連動終了',
    exclusiveTab: '✨ 専用連動',
    exclusivePrefix: '✨ 専用連動：',
    guideTitleMissing: '外部リソースパックが見つかりません',
    guideTitleStarter: '3D カフェ リソースパック案内',
    guideDescMissing: '以前指定したリソースフォルダが見つかりませんでした：',
    guideDescStarter: '内蔵ベースモード（家具3点のみ、生徒モデル未内蔵）で動作中です。.glb ファイルを含む任意のローカルフォルダを選択、または個別 .glb を直接インポートできます。',
    guideBtnSelect: 'ローカルフォルダを選択（任意の .glb 対応）',
    guideBtnPrepare: '新規モデルフォルダ作成（保存先を選択）',
    guideBtnUseStarter: '体験版のまま続ける',
    guideBtnOpenDir: '現在のフォルダを開く',
    guideBtnImportStu: '生徒モデル追加 (.glb)',
    guideBtnImportFurn: '家具モデル追加 (.glb)',
    guideBtnClearPack: '連携解除 / フォルダ変更',
    guidePreparedTip: '連携中のディレクトリ：',
    guidePickWebDir: 'ローカルフォルダを選択（オフライン対応）',
    guideRemotePh: 'または HTTP パック URL を入力',
    guideSaveRemote: 'URL 接続',
    quickPlaceBtn: '配置',
    placementHint: '床グリッドをクリックして配置 · 右クリック/ESCでキャンセル · Rで90°回転',
    editDragHint: '模様替え中：家具をドラッグして床上で移動 · Rキーで90°回転',
    noFurnSlots: '現在空いている家具スロットがありません',
    noAnimClips: '静止モデルのため吹き出し演出で交流します',
  },
};

const assetMgr = new CafeAssetManager();

function detectInitialTheme() {
  try {
    if (document.documentElement.classList.contains('cafe-dark')) return 'dark';
    const q = new URLSearchParams(window.location.search).get('theme');
    if (q === 'dark' || q === 'light') return q;
    if (localStorage.getItem('mmt_theme_v1') === 'dark') return 'dark';
  } catch {}
  return 'light';
}
const initialTheme = detectInitialTheme();

const state = {
  locale: 'zh-CN',
  theme: initialTheme,
  mode: 'browse', // 'browse' | 'edit'
  layoutMode: 'cafe', // 'cafe' | 'split'
  isDesktop: false,
  rosterCap: 6,
  myStudents: [], // from parent MomoTalk
  customBindings: {}, // mmtStudentId -> modelId
  activeRosterIds: [], // currently spawned student modelIds
  affectionByModel: {}, // modelId -> count
  presets: { 0: null, 1: null, 2: null },
  currentPresetIdx: 0,

  students: new Map(), // modelId -> CafeStudentAgent
  placedFurniture: [], // { uid, furnId, gx, gz, rotSteps, group, meta, slots }
  selectedStudentId: null,
  selectedFurnUid: null,
  followStudentId: null,

  placingFurnId: null,
  placingRotSteps: 0,
  ghostGroup: null,
  ghostValid: false,
  ghostGrid: { gx: 0, gz: 0 },
  hoverCell: null,

  rightDrawer: null, // null | 'decor' | 'roster' | 'inspector'
  decorCategory: 'all',
  decorQuery: '',
  rosterQuery: '',
  packGuideDismissedLocally: false,
  initialized: false,
};

function t(key) {
  const dict = I18N[state.locale] || I18N['zh-CN'];
  return dict[key] || I18N['zh-CN'][key] || key;
}

function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function postParent(payload) {
  if (!window.parent || window.parent === window) return;
  const targetOrigin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '*';
  window.parent.postMessage(payload, targetOrigin);
}

// ---------------------------------------------------------------------------
// Three.js Scene & Room Setup
// ---------------------------------------------------------------------------
const canvas = document.getElementById('cafe-canvas');
const overlayLayer = document.getElementById('overlay-layer');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const initBgColor = initialTheme === 'dark' ? '#171923' : '#e3f2fd';
renderer.setClearColor(initBgColor, 1);

const scene = new THREE.Scene();
scene.background = new THREE.Color(initBgColor);

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 80);
camera.position.set(5.8, 5.2, 6.2);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1.0;
controls.maxDistance = 15.0;
controls.minPolarAngle = 0.22;
controls.maxPolarAngle = 1.32;
controls.target.set(0, 0.45, 0);
controls.update();

const hemiLight = new THREE.HemisphereLight('#ffffff', '#dfd0bc', 1.65);
hemiLight.position.set(0, 8, 0);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fffaf2', 1.32);
sunLight.position.set(5.6, 8.2, 5.0);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.near = 4.5;
sunLight.shadow.camera.far = 18;
sunLight.shadow.camera.left = -5.2;
sunLight.shadow.camera.right = 5.2;
sunLight.shadow.camera.top = 4.4;
sunLight.shadow.camera.bottom = -4.4;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight('#cde9ff', 0.58);
fillLight.position.set(-4.5, 4.0, -3.5);
scene.add(fillLight);

let floorMesh = null;
let roomGroup = new THREE.Group();
scene.add(roomGroup);

function makeFloorTexture(dark = false) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = dark ? '#2a2730' : '#f8f0e3';
  ctx.fillRect(0, 0, 512, 512);
  const step = 128;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      ctx.fillStyle = dark
        ? ((x + y) % 2 === 0 ? '#322e39' : '#2b2732')
        : ((x + y) % 2 === 0 ? '#faefe0' : '#f2e4cf');
      ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(191,165,134,0.24)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x * step + 1, y * step + 1, step - 2, step - 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

function makeWallTexture(dark = false) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = dark ? '#222129' : '#fffbf4';
  ctx.fillRect(0, 0, 512, 180);
  ctx.fillStyle = dark ? 'rgba(125,211,252,0.08)' : 'rgba(186,230,253,0.16)';
  for (let x = 0; x < 512; x += 32) ctx.fillRect(x, 0, 14, 180);
  ctx.fillStyle = dark ? '#38bdf8' : '#7dd3fc';
  ctx.fillRect(0, 174, 512, 8);
  ctx.fillStyle = dark ? '#2b2a34' : '#e0f2fe';
  ctx.fillRect(0, 182, 512, 74);
  ctx.strokeStyle = dark ? '#3b3a48' : '#bae6fd';
  ctx.lineWidth = 4;
  for (let x = 16; x < 512; x += 64) ctx.strokeRect(x, 194, 48, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2.5, 1);
  return tex;
}

function buildRoomGeometry() {
  disposeObject3D(roomGroup);
  roomGroup.clear();
  const dark = state.theme === 'dark';
  const roomBg = dark ? '#171923' : '#e3f2fd';
  renderer.setClearColor(roomBg, 1);
  scene.background = new THREE.Color(roomBg);
  hemiLight.intensity = dark ? 1.25 : 1.65;

  const rw = GRID_W * CELL_SIZE; // 8m
  const rd = GRID_D * CELL_SIZE; // 6m

  floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(rw, rd),
    new THREE.MeshStandardMaterial({ map: makeFloorTexture(dark), roughness: 0.9, metalness: 0.0 })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  floorMesh.name = 'CafeFloor';
  roomGroup.add(floorMesh);

  const base = new THREE.Mesh(
    new THREE.BoxGeometry(rw + 0.24, 0.18, rd + 0.24),
    new THREE.MeshStandardMaterial({ color: dark ? '#1f1d26' : '#d7c3a8', roughness: 0.9 })
  );
  base.position.y = -0.095;
  base.receiveShadow = true;
  roomGroup.add(base);

  const wallMat = new THREE.MeshStandardMaterial({ map: makeWallTexture(dark), roughness: 0.85 });
  const wallH = 2.65;
  const wallT = 0.14;

  const wLeft = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, rd + wallT), wallMat);
  wLeft.position.set(-HALF_W - wallT / 2, wallH / 2, -wallT / 2);
  wLeft.receiveShadow = true;
  roomGroup.add(wLeft);

  const wBack = new THREE.Mesh(new THREE.BoxGeometry(rw + wallT, wallH, wallT), wallMat);
  wBack.position.set(0, wallH / 2, -HALF_D - wallT / 2);
  wBack.receiveShadow = true;
  roomGroup.add(wBack);

  const frameMat = new THREE.MeshStandardMaterial({ color: dark ? '#cbd5e1' : '#f8fafc', roughness: 0.5 });
  const paneMat = new THREE.MeshBasicMaterial({ color: dark ? '#38598b' : '#bfe7ff' });
  const makeWindow = (w, h) => {
    const grp = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frameMat);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.14, h - 0.14), paneMat);
    pane.position.z = 0.028;
    const mv = new THREE.Mesh(new THREE.BoxGeometry(0.04, h - 0.08, 0.06), frameMat);
    const mh = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, 0.04, 0.06), frameMat);
    grp.add(frame, pane, mv, mh);
    return grp;
  };
  for (const zPos of [-1.4, 1.4]) {
    const win = makeWindow(1.5, 1.15);
    win.rotation.y = Math.PI / 2;
    win.position.set(-HALF_W + 0.01, 1.62, zPos);
    roomGroup.add(win);
  }
  for (const xPos of [-1.8, 1.8]) {
    const win = makeWindow(1.8, 1.15);
    win.position.set(xPos, 1.62, -HALF_D + 0.01);
    roomGroup.add(win);
  }
}

const gridHelperGroup = new THREE.Group();
{
  const gridVerts = [];
  for (let i = 0; i <= GRID_W; i++) {
    const x = -HALF_W + i * CELL_SIZE;
    gridVerts.push(x, 0.014, -HALF_D, x, 0.014, HALF_D);
  }
  for (let j = 0; j <= GRID_D; j++) {
    const z = -HALF_D + j * CELL_SIZE;
    gridVerts.push(-HALF_W, 0.014, z, HALF_W, 0.014, z);
  }
  const gridGeom = new THREE.BufferGeometry();
  gridGeom.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
  const gridLines = new THREE.LineSegments(
    gridGeom,
    new THREE.LineBasicMaterial({ color: '#0284c7', transparent: true, opacity: 0.35 })
  );
  gridHelperGroup.add(gridLines);
}
gridHelperGroup.visible = false;
scene.add(gridHelperGroup);

const selectionRing = new THREE.Mesh(
  new THREE.RingGeometry(0.32, 0.42, 32),
  new THREE.MeshBasicMaterial({ color: '#ec4899', side: THREE.DoubleSide })
);
selectionRing.rotation.x = -Math.PI / 2;
selectionRing.position.y = 0.02;
selectionRing.visible = false;
scene.add(selectionRing);

const dragFootprintMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ color: '#22c55e', transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false })
);
dragFootprintMesh.rotation.x = -Math.PI / 2;
dragFootprintMesh.position.y = 0.018;
dragFootprintMesh.visible = false;
scene.add(dragFootprintMesh);

let viewportW = Math.max(1, window.innerWidth);
let viewportH = Math.max(1, window.innerHeight);
let canvasRect = { left: 0, top: 0, width: viewportW, height: viewportH };

function updateCachedCanvasRect() {
  const r = canvas.getBoundingClientRect();
  if (r && r.width > 0 && r.height > 0) {
    canvasRect = { left: r.left, top: r.top, width: r.width, height: r.height };
  } else {
    canvasRect = { left: 0, top: 0, width: viewportW, height: viewportH };
  }
}

function resizeViewport() {
  viewportW = Math.max(1, window.innerWidth);
  viewportH = Math.max(1, window.innerHeight);
  camera.aspect = viewportW / viewportH;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(viewportW, viewportH, false);
  updateCachedCanvasRect();
}
window.addEventListener('resize', resizeViewport);
resizeViewport();

// ---------------------------------------------------------------------------
// Room Grid, Collision, & Furniture Placement
// ---------------------------------------------------------------------------
let nextFurnUid = 1;
const SHARED_FURN_HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });

async function runWithConcurrency(items, limit, worker) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return [];
  const results = new Array(list.length);
  let cursor = 0;
  const n = Math.max(1, Math.min(limit, list.length));
  await Promise.all(Array.from({ length: n }, async () => {
    while (cursor < list.length) {
      const idx = cursor++;
      results[idx] = await worker(list[idx], idx);
    }
  }));
  return results;
}

function canPlaceFurniture(furnId, gx, gz, rotSteps, ignoreUid = null) {
  const meta = assetMgr.getFurnitureMeta(furnId);
  if (!meta) return false;
  const { w, d } = getEffectiveSpan(meta, rotSteps);
  if (gx < 0 || gz < 0 || gx + w > GRID_W || gz + d > GRID_D) return false;

  const isRug = !!meta.walkable || meta.category === 'carpet';
  for (const item of state.placedFurniture) {
    if (item.uid === ignoreUid) continue;
    const otherRug = !!item.meta.walkable || item.meta.category === 'carpet';
    if (isRug !== otherRug) continue;
    const os = getEffectiveSpan(item.meta, item.rotSteps);
    if (gx < item.gx + os.w && gx + w > item.gx && gz < item.gz + os.d && gz + d > item.gz) {
      return false;
    }
  }
  return true;
}

function isCellWalkable(gx, gz) {
  if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_D) return false;
  for (const item of state.placedFurniture) {
    if (item.meta.walkable || item.meta.category === 'carpet') continue;
    const { w, d } = getEffectiveSpan(item.meta, item.rotSteps);
    if (gx >= item.gx && gx < item.gx + w && gz >= item.gz && gz < item.gz + d) return false;
  }
  return true;
}

function getAllWalkableCells() {
  const cells = [];
  for (let gz = 0; gz < GRID_D; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      if (isCellWalkable(gx, gz)) cells.push({ gx, gz });
    }
  }
  return cells;
}

async function placeFurnitureEntry(entry) {
  const fid = entry.id || entry.typeId;
  const meta = assetMgr.getFurnitureMeta(fid);
  if (!meta) return null;
  let tpl;
  try {
    tpl = await assetMgr.loadFurnitureTemplate(fid);
  } catch (e) {
    console.warn('[Cafe] Skip furniture:', fid, e);
    return null;
  }
  const rotSteps = ((Number(entry.rotSteps ?? Math.round((entry.rotDeg || 0) / 90)) % 4) + 4) % 4;
  const { w, d } = getEffectiveSpan(meta, rotSteps);
  let gx = Math.max(0, Math.min(GRID_W - w, Number(entry.gx) || 0));
  let gz = Math.max(0, Math.min(GRID_D - d, Number(entry.gz) || 0));
  if (!canPlaceFurniture(fid, gx, gz, rotSteps)) {
    if (entry && entry.strictPos) return null;
    // footprint may have grown to cover the mesh: relocate to nearest free spot instead of dropping it
    const alt = findNearestValidGridForFurniture(fid, rotSteps, gx, gz);
    if (!alt) return null;
    gx = alt.gx;
    gz = alt.gz;
  }

  const uid = `furn_${nextFurnUid++}`;
  const group = assetMgr.cloneFurnitureInstance(tpl);
  const { x, z } = gridToWorld(gx, gz, w, d);
  group.position.set(x, 0, z);
  group.rotation.y = (rotSteps * Math.PI) / 2;
  group.userData.furnUid = uid;
  const restTransforms = new Map();
  group.traverse((o) => {
    o.userData.furnUid = uid;
    restTransforms.set(o, {
      pos: o.position.clone(),
      quat: o.quaternion.clone(),
      scale: o.scale.clone(),
    });
  });
  const fsz = Array.isArray(meta.runtimeSize) ? meta.runtimeSize : (Array.isArray(meta.size) ? meta.size : [0.8, 0.8, 0.8]);
  const hitW = Math.max(0.42, Math.min(4.0, Number(fsz[0]) || 0.8));
  const hitH = Math.max(0.36, Math.min(3.5, Number(fsz[1]) || 0.8));
  const hitD = Math.max(0.42, Math.min(4.0, Number(fsz[2]) || 0.8));
  const furnHitBox = new THREE.Mesh(
    new THREE.BoxGeometry(hitW, hitH, hitD),
    SHARED_FURN_HIT_MAT
  );
  furnHitBox.position.y = hitH * 0.5;
  furnHitBox.userData.furnUid = uid;
  furnHitBox.userData.isHitProxy = true;
  group.add(furnHitBox);
  scene.add(group);

  const slots = (meta.interactSlots || []).map((sl) => ({
    ...sl,
    offset: Array.isArray(sl.offset) ? [...sl.offset] : [0, 0, 0.8],
    occupiedBy: null,
  }));

  const anims = tpl.animations || [];
  const clipsByName = new Map();
  for (const clip of anims) clipsByName.set(clip.name, clip);
  const mixer = anims.length ? new THREE.AnimationMixer(group) : null;
  const actionsByName = new Map();

  const placed = {
    uid,
    furnId: fid,
    gx,
    gz,
    rotSteps,
    group,
    hitBox: furnHitBox,
    hasSkinnedMesh: !!tpl.hasSkinnedMesh,
    rootOffset: tpl.rootOffset ? tpl.rootOffset.clone() : new THREE.Vector3(),
    meta,
    slots,
    mixer,
    clipsByName,
    actionsByName,
    idleClipName: tpl.idleClipName || null,
    activeFurnAction: null,
    restTransforms,
    exclusiveOccupiedBy: null,
  };
  if (placed.mixer && placed.idleClipName && placed.clipsByName.has(placed.idleClipName)) {
    const idleAct = getOrCreateFurnAction(placed, placed.idleClipName);
    if (idleAct) {
      idleAct.reset();
      idleAct.enabled = true;
      idleAct.setEffectiveTimeScale(1);
      idleAct.setEffectiveWeight(1);
      idleAct.setLoop(THREE.LoopRepeat, Infinity);
      idleAct.play();
      placed.activeFurnAction = idleAct;
      placed.mixer.update(0);
    }
  }
  state.placedFurniture.push(placed);
  return placed;
}

function getOrCreateFurnAction(furn, clipName) {
  if (!furn || !furn.mixer || !clipName) return null;
  let act = furn.actionsByName?.get(clipName);
  if (!act) {
    const clip = furn.clipsByName?.get(clipName);
    if (!clip) return null;
    act = furn.mixer.clipAction(clip);
    furn.actionsByName.set(clipName, act);
  }
  return act;
}

function restoreFurnitureRest(furn) {
  if (!furn || !furn.restTransforms) return;
  for (const [obj, trs] of furn.restTransforms.entries()) {
    obj.position.copy(trs.pos);
    obj.quaternion.copy(trs.quat);
    obj.scale.copy(trs.scale);
  }
  furn.group.updateMatrixWorld(true);
}

function playFurnitureClip(furn, clipName) {
  if (!furn || !furn.mixer || !clipName) return false;
  const act = getOrCreateFurnAction(furn, clipName);
  if (!act) return false;
  furn.mixer.stopAllAction();
  restoreFurnitureRest(furn);
  act.reset();
  act.enabled = true;
  act.setEffectiveTimeScale(1);
  act.setEffectiveWeight(1);
  act.setLoop(THREE.LoopOnce, 1);
  act.clampWhenFinished = true;
  act.play();
  furn.activeFurnAction = act;
  furn.mixer.update(0);
  return true;
}

function resetFurnitureIdle(furn) {
  if (!furn || !furn.mixer) return;
  furn.mixer.stopAllAction();
  furn.activeFurnAction = null;
  restoreFurnitureRest(furn);
  if (furn.idleClipName) {
    const idleAct = getOrCreateFurnAction(furn, furn.idleClipName);
    if (idleAct) {
      idleAct.reset();
      idleAct.enabled = true;
      idleAct.setEffectiveTimeScale(1);
      idleAct.setEffectiveWeight(1);
      idleAct.setLoop(THREE.LoopRepeat, Infinity);
      idleAct.play();
      furn.activeFurnAction = idleAct;
    }
  }
  furn.mixer.update(0);
}

async function triggerExclusiveInteraction(furnItem, pair, opts = {}) {
  if (!furnItem || !pair) return false;
  cancelFurnitureDrag(true);
  if (state.mode === 'edit') {
    state.mode = 'browse';
    await setPlacingFurniture(null);
  }
  if (furnItem.exclusiveOccupiedBy && furnItem.exclusiveOccupiedBy !== pair.studentId) {
    const prev = state.students.get(furnItem.exclusiveOccupiedBy);
    if (prev) prev.exitExclusiveInteraction();
  }
  let st = state.students.get(pair.studentId);
  if (!st) {
    if (!assetMgr.getStudentMeta(pair.studentId)) return false;
    if (state.students.size >= state.rosterCap) {
      const victim = [...state.students.values()].find((s) => s.stateName !== 'exclusive_interact' && s.modelId !== state.selectedStudentId)
        || [...state.students.values()].find((s) => s.stateName !== 'exclusive_interact');
      if (victim) dismissStudent(victim.modelId);
    }
    st = await spawnStudent(pair.studentId);
    persistStateToParent();
  }
  if (!st) return false;
  state.selectedStudentId = st.modelId;
  state.selectedFurnUid = null;
  updateSelectionRing();
  const ok = st.inviteToExclusiveInteraction(furnItem, pair, opts);
  renderAllUI();
  return ok;
}

function disposePlacedFurniture(f) {
  if (!f) return;
  if (f.mixer) {
    try { f.mixer.stopAllAction(); } catch {}
    try { f.mixer.uncacheRoot(f.group); } catch {}
  }
  if (f.hitBox && f.hitBox.geometry) {
    try { f.hitBox.geometry.dispose(); } catch {}
  }
  if (f.hasSkinnedMesh && f.group) {
    const seenSkel = new Set();
    f.group.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton && !seenSkel.has(o.skeleton) && typeof o.skeleton.dispose === 'function') {
        seenSkel.add(o.skeleton);
        try { o.skeleton.dispose(); } catch {}
      }
    });
  }
  if (f.group) scene.remove(f.group);
}

function clearPlacedFurniture() {
  cancelFurnitureDrag(false);
  for (const st of state.students.values()) st.releaseSlot();
  for (const f of state.placedFurniture) {
    disposePlacedFurniture(f);
  }
  state.placedFurniture = [];
  state.selectedFurnUid = null;
}

function purgePlacedFurnitureWhere(pred) {
  const victims = state.placedFurniture.filter(pred);
  if (victims.length) {
    if (dragState && pred(dragState.furn)) cancelFurnitureDrag(false);
    const victimUids = new Set(victims.map((f) => f.uid));
    for (const st of state.students.values()) {
      if (victimUids.has(st.reservedFurnUid) || victimUids.has(st.exclusiveFurnUid)) {
        st.releaseSlot();
        st.stateName = 'idle';
        if (st.clips.idle) st.playClip(st.clips.idle);
      }
    }
    state.placedFurniture = state.placedFurniture.filter((f) => !victimUids.has(f.uid));
    for (const f of victims) disposePlacedFurniture(f);
    if (state.selectedFurnUid && victimUids.has(state.selectedFurnUid)) {
      state.selectedFurnUid = null;
      updateSelectionRing();
    }
  }
}

function purgePlacedExternalFurniture() {
  purgePlacedFurnitureWhere((f) => f?.meta?.source === 'external');
  if (state.ghostGroup && state.placingFurnId) {
    const pm = assetMgr.getFurnitureMeta(state.placingFurnId);
    if (!pm || pm.source === 'external') {
      disposeGhostGroup(state.ghostGroup);
      state.ghostGroup = null;
      state.placingFurnId = null;
    }
  }
}

function purgePlacedFurnitureById(furnId) {
  purgePlacedFurnitureWhere((f) => f.furnId === furnId);
  if (state.ghostGroup && state.placingFurnId === furnId) {
    disposeGhostGroup(state.ghostGroup);
    state.ghostGroup = null;
    state.placingFurnId = null;
  }
}

let applyLayoutSeq = 0;
async function applyLayout(layoutList, { suppressUI = false } = {}) {
  const seq = ++applyLayoutSeq;
  clearPlacedFurniture();
  const list = Array.isArray(layoutList) && layoutList.length ? layoutList : assetMgr.defaultLayout;
  const uniqueIds = [...new Set(list.map((e) => e && (e.id || e.typeId)).filter(Boolean))];
  await runWithConcurrency(uniqueIds, 4, (fid) => assetMgr.loadFurnitureTemplate(fid).catch(() => null));
  if (seq !== applyLayoutSeq) return;
  for (const entry of list) {
    if (seq !== applyLayoutSeq) return;
    await placeFurnitureEntry(entry);
  }
  if (seq !== applyLayoutSeq) return;
  ensureStudentsOutsideFurniture();
  persistStateToParent();
  if (!suppressUI) renderAllUI();
}

function serializeLayout() {
  return state.placedFurniture.map(({ furnId, gx, gz, rotSteps }) => ({
    id: furnId,
    gx,
    gz,
    rotSteps,
  }));
}

function ensureStudentsOutsideFurniture() {
  const walkable = getAllWalkableCells();
  if (!walkable.length) return;
  for (const stu of state.students.values()) {
    if (stu.stateName === 'exclusive_interact') continue;
    const c = worldToCell(stu.container.position.x, stu.container.position.z);
    if (!isCellWalkable(c.gx, c.gz)) {
      const nearest = walkable.slice().sort((a, b) => {
        const pa = cellCenterWorld(a.gx, a.gz);
        const pb = cellCenterWorld(b.gx, b.gz);
        return Math.hypot(pa.x - stu.container.position.x, pa.z - stu.container.position.z)
          - Math.hypot(pb.x - stu.container.position.x, pb.z - stu.container.position.z);
      })[0];
      const pos = cellCenterWorld(nearest.gx, nearest.gz);
      stu.container.position.set(pos.x, 0, pos.z);
      stu.releaseSlot();
      stu.waypoints = [];
      stu.stateName = 'idle';
      stu.playClip(stu.clips.idle);
    }
  }
}

function updateSelectionRing() {
  if (state.selectedFurnUid) {
    const f = state.placedFurniture.find((x) => x.uid === state.selectedFurnUid);
    if (f) {
      const { w, d } = getEffectiveSpan(f.meta, f.rotSteps);
      const { x, z } = gridToWorld(f.gx, f.gz, w, d);
      selectionRing.position.set(x, 0.02, z);
      selectionRing.scale.set(Math.max(w, d), Math.max(w, d), 1);
      selectionRing.visible = true;
      return;
    }
  }
  selectionRing.visible = false;
}

function rotateSelectedOrPlacing() {
  if (dragState?.active) {
    const nextRot = (dragState.furn.rotSteps + 1) % 4;
    dragState.furn.rotSteps = nextRot;
    dragState.furn.group.rotation.y = (nextRot * Math.PI) / 2;
    updateDragPreviewAtWorld(dragState.furn.group.position.x, dragState.furn.group.position.z);
    renderActionBars();
    return true;
  }
  if (state.placingFurnId) {
    state.placingRotSteps = (state.placingRotSteps + 1) % 4;
    updateGhostPreview();
    return true;
  }
  if (state.selectedFurnUid) {
    const item = state.placedFurniture.find((f) => f.uid === state.selectedFurnUid);
    if (!item) return false;
    const nextRot = (item.rotSteps + 1) % 4;
    if (canPlaceFurniture(item.furnId, item.gx, item.gz, nextRot, item.uid)) {
      for (const st of state.students.values()) {
        if (st.reservedFurnUid === item.uid || st.exclusiveFurnUid === item.uid) {
          st.releaseSlot();
          st.stateName = 'idle';
          if (st.clips.idle) st.playClip(st.clips.idle);
        }
      }
      item.rotSteps = nextRot;
      const { w, d } = getEffectiveSpan(item.meta, nextRot);
      const { x, z } = gridToWorld(item.gx, item.gz, w, d);
      item.group.position.set(x, 0, z);
      item.group.rotation.y = (nextRot * Math.PI) / 2;
      updateSelectionRing();
      ensureStudentsOutsideFurniture();
      persistStateToParent();
      renderActionBars();
      return true;
    }
  }
  return false;
}

function removeSelectedFurniture() {
  if (!state.selectedFurnUid) return false;
  cancelFurnitureDrag(false);
  const idx = state.placedFurniture.findIndex((f) => f.uid === state.selectedFurnUid);
  if (idx < 0) return false;
  const [removed] = state.placedFurniture.splice(idx, 1);
  for (const st of state.students.values()) {
    if (st.reservedFurnUid === removed.uid || st.exclusiveFurnUid === removed.uid) {
      st.releaseSlot();
      st.stateName = 'idle';
      if (st.clips.idle) st.playClip(st.clips.idle);
    }
  }
  disposePlacedFurniture(removed);
  state.selectedFurnUid = null;
  updateSelectionRing();
  persistStateToParent();
  renderAllUI();
  return true;
}

function disposeGhostGroup(ghost) {
  if (!ghost) return;
  const seenMat = new Set();
  const seenSkel = new Set();
  ghost.traverse((o) => {
    if (o.isMesh && o.material && o.material.userData?.isGhostMat && !seenMat.has(o.material)) {
      seenMat.add(o.material);
      try { o.material.dispose(); } catch {}
    }
    if (o.isSkinnedMesh && o.skeleton && !seenSkel.has(o.skeleton) && typeof o.skeleton.dispose === 'function') {
      seenSkel.add(o.skeleton);
      try { o.skeleton.dispose(); } catch {}
    }
  });
  scene.remove(ghost);
}

let placingSeq = 0;
async function setPlacingFurniture(furnId) {
  const seq = ++placingSeq;
  state.placingFurnId = furnId || null;
  state.placingRotSteps = 0;
  state.selectedFurnUid = null;
  updateSelectionRing();
  if (state.ghostGroup) {
    disposeGhostGroup(state.ghostGroup);
    state.ghostGroup = null;
  }
  if (furnId) {
    try {
      const tpl = await assetMgr.loadFurnitureTemplate(furnId);
      if (seq !== placingSeq || state.placingFurnId !== furnId || state.mode !== 'edit') return;
      const ghost = assetMgr.cloneFurnitureInstance(tpl);
      const ghostMat = new THREE.MeshBasicMaterial({ color: '#22c55e', transparent: true, opacity: 0.48 });
      ghostMat.userData.isGhostMat = true;
      ghost.traverse((o) => {
        if (o.isMesh) {
          o.material = ghostMat;
          o.castShadow = false;
        }
      });
      ghost.visible = false;
      scene.add(ghost);
      state.ghostGroup = ghost;
    } catch {}
  }
  updatePlacementHint();
  if (state.rightDrawer === 'decor') {
    const listWrap = document.getElementById('decor-list-container');
    if (listWrap) {
      listWrap.querySelectorAll('[data-fid]').forEach((card) => {
        card.classList.toggle('active', card.dataset.fid === state.placingFurnId);
      });
    } else {
      renderDecorDrawer();
    }
  }
}

function updatePlacementHint() {
  const hint = document.getElementById('placement-hint');
  if (!hint) return;
  const active = state.mode === 'edit';
  hint.classList.toggle('visible', active);
  if (active) hint.textContent = state.placingFurnId ? t('placementHint') : t('editDragHint');
}

function findNearestValidGridForFurniture(furnId, rotSteps = 0, nearGx = null, nearGz = null) {
  const meta = assetMgr.getFurnitureMeta(furnId);
  if (!meta) return null;
  const { w, d } = getEffectiveSpan(meta, rotSteps);
  const cx = nearGx != null ? nearGx : Math.floor((GRID_W - w) / 2);
  const cz = nearGz != null ? nearGz : Math.floor((GRID_D - d) / 2);
  const cands = [];
  for (let gx = 0; gx <= GRID_W - w; gx++) {
    for (let gz = 0; gz <= GRID_D - d; gz++) {
      if (canPlaceFurniture(furnId, gx, gz, rotSteps)) {
        cands.push({ gx, gz, dist: Math.hypot(gx - cx, gz - cz) });
      }
    }
  }
  cands.sort((a, b) => a.dist - b.dist);
  return cands[0] || null;
}

async function quickPlaceFurnitureById(furnId) {
  const pos = findNearestValidGridForFurniture(furnId, 0);
  if (!pos) return null;
  const placed = await placeFurnitureEntry({ id: furnId, gx: pos.gx, gz: pos.gz, rotSteps: 0 });
  if (!placed) return null;
  await setPlacingFurniture(null);
  state.selectedFurnUid = placed.uid;
  state.selectedStudentId = null;
  ensureStudentsOutsideFurniture();
  updateSelectionRing();
  persistStateToParent();
  renderAllUI();
  return placed;
}

function updateGhostPreview() {
  if (!state.ghostGroup || !state.hoverCell || !state.placingFurnId) return;
  const meta = assetMgr.getFurnitureMeta(state.placingFurnId);
  if (!meta) return;
  const { w, d } = getEffectiveSpan(meta, state.placingRotSteps);
  const gx = Math.max(0, Math.min(GRID_W - w, state.hoverCell.gx));
  const gz = Math.max(0, Math.min(GRID_D - d, state.hoverCell.gz));
  const ok = canPlaceFurniture(state.placingFurnId, gx, gz, state.placingRotSteps);
  const { x, z } = gridToWorld(gx, gz, w, d);
  state.ghostValid = ok;
  state.ghostGrid = { gx, gz };
  state.ghostGroup.visible = true;
  state.ghostGroup.position.set(x, 0.008, z);
  state.ghostGroup.rotation.y = (state.placingRotSteps * Math.PI) / 2;
  state.ghostGroup.traverse((o) => {
    if (o.isMesh && o.material) o.material.color.set(ok ? '#22c55e' : '#ef4444');
  });
}

// ---------------------------------------------------------------------------
// Student Roster Management & Spawning
// ---------------------------------------------------------------------------
function resolveDisplayName(meta) {
  if (state.locale === 'zh-TW') return meta.nameTw || meta.nameCn || meta.modelId;
  if (state.locale === 'ja') return meta.nameJp || meta.nameCn || meta.modelId;
  if (state.locale === 'en') return meta.nameEn || meta.modelId;
  return meta.nameCn || meta.modelId;
}

const studentLoadQueue = new Set();

async function spawnStudent(modelId, { suppressUI = false } = {}) {
  if (state.students.has(modelId) || studentLoadQueue.has(modelId)) return state.students.get(modelId) || null;
  const meta = assetMgr.getStudentMeta(modelId);
  if (!meta) return null;
  const spawnPackGen = assetMgr._packGen || 0;
  const isExtMeta = meta.source === 'external';
  studentLoadQueue.add(modelId);
  try {
    const { gltf } = await assetMgr.loadStudentGltf(modelId);
    if (isExtMeta && (assetMgr._packGen || 0) !== spawnPackGen) {
      if (gltf && gltf.scene) disposeObject3D(gltf.scene);
      return null;
    }
    let hasMouthMat = false;
    let hasEyeMouthMat = false;
    gltf.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        const mn = m.name || '';
        if (/_Mouth$/i.test(mn) && m.map) hasMouthMat = true;
        if (/_EyeMouth$/i.test(mn) && !/_Mouth$/i.test(mn)) hasEyeMouthMat = true;
      }
    });
    const needsMouthRepair = !hasMouthMat && hasEyeMouthMat;
    const needsClips = !Array.isArray(gltf.animations) || gltf.animations.length === 0;
    let repairedMouth = false;
    let usingFallbackClips = false;
    let syntheticBaExpr = null;
    let extraMouthEventsByClip = null;
    if (needsMouthRepair || needsClips) {
      const sharedFallback = await assetMgr.getSharedCafeRigFallback();
      if (needsMouthRepair && sharedFallback?.mouthTexture) {
        const rep = repairStaticEyeMouth(gltf.scene, sharedFallback.mouthTexture, 401);
        if (rep?.repaired) {
          repairedMouth = true;
          syntheticBaExpr = {
            mouth_material_name: rep.mouthMatName,
            mouth_texture_name: 'Character_Mouth',
            cols: 8,
            rows: 8,
            default_tile: rep.defaultTile,
            default_row: Math.floor(rep.defaultTile / 100),
            default_col: rep.defaultTile % 100,
            animations: {},
          };
        }
      }
      if (needsClips && sharedFallback) {
        const retargeted = retargetSharedCafeClips(gltf.scene, sharedFallback);
        if (retargeted?.clips?.length) {
          gltf.animations = retargeted.clips;
          usingFallbackClips = true;
          extraMouthEventsByClip = retargeted.mouthEventsByClip;
          if (!syntheticBaExpr && !gltf.parser?.json?.extras?.ba_expressions) {
            syntheticBaExpr = {
              cols: 8,
              rows: 8,
              default_tile: 401,
              default_row: 4,
              default_col: 1,
              animations: {},
            };
          }
          if (!meta.animationsCount) meta.animationsCount = gltf.animations.length;
        }
      }
    }
    if (isExtMeta && (assetMgr._packGen || 0) !== spawnPackGen) {
      if (gltf && gltf.scene) disposeObject3D(gltf.scene);
      return null;
    }
    const clips = pickCafeClips(gltf.animations);
    const agent = new CafeStudentAgent({
      modelId,
      meta,
      clips,
      gltf,
      repairedMouth,
      usingFallbackClips,
      syntheticBaExpr,
      extraMouthEventsByClip,
      displayName: resolveDisplayName(meta),
      affection: state.affectionByModel[modelId] || 0,
      hooks: {
        getPlacedFurniture: () => state.placedFurniture,
        isCellWalkable,
        getAllWalkableCells,
        getStudentById: (id) => state.students.get(id) || null,
        getAllStudents: () => state.students.values(),
        spawnHearts: (st) => spawnHeartsForStudent(st),
        onUpdateUI: () => renderActionBars(),
        loadStudentInteractionSidecar: (mid) => assetMgr.loadStudentInteractionSidecar(mid),
        playFurnitureClip,
        resetFurnitureIdle,
      },
    });
    const walkable = getAllWalkableCells();
    const pick = walkable.length ? walkable[Math.floor(Math.random() * walkable.length)] : { gx: 6, gz: 8 };
    const world = cellCenterWorld(pick.gx, pick.gz);
    agent.container.position.set(world.x, 0, world.z);
    scene.add(agent.container);
    state.students.set(modelId, agent);
    if (!state.activeRosterIds.includes(modelId)) state.activeRosterIds.push(modelId);
    if (!state.selectedStudentId) state.selectedStudentId = modelId;
    if (!suppressUI) renderAllUI();
    return agent;
  } catch (e) {
    console.warn('[Cafe] Failed spawning student:', modelId, e);
    return null;
  } finally {
    studentLoadQueue.delete(modelId);
  }
}

function dismissStudent(modelId) {
  const st = state.students.get(modelId);
  if (!st) return;
  st.releaseSlot();
  if (st.mixer) {
    try { st.mixer.stopAllAction(); } catch {}
    try { st.mixer.uncacheRoot(st.modelRoot); } catch {}
  }
  scene.remove(st.container);
  disposeObject3D(st.container);
  state.students.delete(modelId);
  state.activeRosterIds = state.activeRosterIds.filter((id) => id !== modelId);
  if (state.selectedStudentId === modelId) {
    state.selectedStudentId = state.activeRosterIds[0] || null;
  }
  if (state.followStudentId === modelId) state.followStudentId = null;
  persistStateToParent();
  renderAllUI();
}

async function syncInitialRoster({ suppressUI = false } = {}) {
  // Determine which students to spawn: saved roster -> myStudents matches -> starter students
  let targets = (state.activeRosterIds || []).filter((id) => assetMgr.getStudentMeta(id));
  if (!targets.length && state.myStudents.length) {
    const matched = [];
    for (const ms of state.myStudents) {
      const m = assetMgr.resolveModelForMmtStudent(ms, state.customBindings);
      if (m && !matched.includes(m.modelId)) matched.push(m.modelId);
      if (matched.length >= state.rosterCap) break;
    }
    targets = matched;
  }
  if (!targets.length) {
    targets = assetMgr.getAllStudents().slice(0, Math.min(2, state.rosterCap)).map((s) => s.modelId);
  }
  targets = targets.slice(0, state.rosterCap);
  state.activeRosterIds = [...targets];
  // Start animated models slightly ahead in queue so _liveRigCache warms for any static model
  const ordered = targets.slice().sort((a, b) => {
    const aa = (assetMgr.getStudentMeta(a)?.animationsCount || 0) > 0 ? 1 : 0;
    const ba = (assetMgr.getStudentMeta(b)?.animationsCount || 0) > 0 ? 1 : 0;
    return ba - aa;
  });
  await runWithConcurrency(ordered, 6, (mid) => spawnStudent(mid, { suppressUI: true }));
  state.selectedStudentId = targets.find((id) => state.students.has(id)) || state.selectedStudentId || null;
  if (!suppressUI) renderAllUI();
}

// ---------------------------------------------------------------------------
// 2D Overlay: Speech Bubbles & Hearts
// ---------------------------------------------------------------------------
const studentBubbleEls = new Map();
const tempVec3 = new THREE.Vector3();

function projectToScreen(worldPos) {
  tempVec3.copy(worldPos).project(camera);
  if (tempVec3.z > 1) return null;
  return {
    x: (tempVec3.x * 0.5 + 0.5) * viewportW,
    y: (-tempVec3.y * 0.5 + 0.5) * viewportH,
  };
}

function spawnHeartsForStudent(st) {
  const pos = projectToScreen(st.getLiveHeadWorldPos(true));
  if (!pos) return;
  for (let i = 0; i < 4; i++) {
    const h = document.createElement('div');
    h.className = 'heart-float';
    h.textContent = i % 2 === 0 ? '♥' : '♪';
    h.style.left = `${pos.x + (Math.random() - 0.5) * 44}px`;
    h.style.top = `${pos.y - 10 + (Math.random() - 0.5) * 16}px`;
    overlayLayer.appendChild(h);
    setTimeout(() => h.remove(), 1100);
  }
}

function updateOverlays() {
  const now = performance.now();
  for (const [mid, el] of studentBubbleEls.entries()) {
    if (!state.students.has(mid)) {
      el.remove();
      studentBubbleEls.delete(mid);
    }
  }
  for (const st of state.students.values()) {
    let el = studentBubbleEls.get(st.modelId);
    const active = st.bubbleText && now < st.bubbleUntil;
    if (!active) {
      if (el && el.style.display !== 'none') el.style.display = 'none';
      continue;
    }
    const screenPos = projectToScreen(st.getLiveHeadWorldPos(false));
    if (!screenPos) {
      if (el && el.style.display !== 'none') el.style.display = 'none';
      continue;
    }
    if (!el) {
      el = document.createElement('div');
      el.className = 'speech-bubble';
      el.style.left = '0px';
      el.style.top = '0px';
      overlayLayer.appendChild(el);
      studentBubbleEls.set(st.modelId, el);
    }
    if (el.style.display !== 'block') el.style.display = 'block';
    const rx = Math.round(screenPos.x);
    const ry = Math.round(Math.max(58, screenPos.y - 10));
    if (el.__lastX !== rx || el.__lastY !== ry) {
      el.__lastX = rx;
      el.__lastY = ry;
      el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
    }
    if (el.__lastText !== st.bubbleText) {
      el.__lastText = st.bubbleText;
      el.textContent = st.bubbleText;
    }
  }
}

// ---------------------------------------------------------------------------
// Mouse / Raycasting Interaction (Drag-safe 6px threshold)
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const planeHit = new THREE.Vector3();

let pointerDownPos = null;
let dragState = null;

function setPointerFromEvent(e) {
  const rect = canvasRect;
  pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
}

function updateDragPreviewAtWorld(rawX, rawZ) {
  if (!dragState) return;
  const furn = dragState.furn;
  const { w, d } = getEffectiveSpan(furn.meta, furn.rotSteps);
  const minX = -HALF_W + (w * CELL_SIZE) / 2;
  const maxX = HALF_W - (w * CELL_SIZE) / 2;
  const minZ = -HALF_D + (d * CELL_SIZE) / 2;
  const maxZ = HALF_D - (d * CELL_SIZE) / 2;
  const cx = Math.max(minX, Math.min(maxX, rawX));
  const cz = Math.max(minZ, Math.min(maxZ, rawZ));
  const { gx, gz } = worldToGrid(cx, cz, w, d);
  const ok = canPlaceFurniture(furn.furnId, gx, gz, furn.rotSteps, furn.uid);
  dragState.targetGx = gx;
  dragState.targetGz = gz;
  dragState.valid = ok;

  furn.group.position.set(cx, 0.04, cz);
  const snap = gridToWorld(gx, gz, w, d);
  dragFootprintMesh.position.set(snap.x, 0.018, snap.z);
  dragFootprintMesh.scale.set(w * CELL_SIZE, d * CELL_SIZE, 1);
  dragFootprintMesh.material.color.set(ok ? '#22c55e' : '#ef4444');
  dragFootprintMesh.visible = true;

  selectionRing.position.set(cx, 0.024, cz);
  selectionRing.scale.set(Math.max(w, d), Math.max(w, d), 1);
  selectionRing.material.color.set(ok ? '#22c55e' : '#ef4444');
  selectionRing.visible = true;
}

function finishFurnitureDrag(commit = true) {
  if (!dragState) return false;
  const ds = dragState;
  dragState = null;
  pointerDownPos = null;
  controls.enabled = true;
  canvas.classList.remove('dragging-furn');
  dragFootprintMesh.visible = false;
  selectionRing.material.color.set('#ec4899');
  try { canvas.releasePointerCapture(ds.pointerId); } catch {}

  if (ds.active) {
    if (commit && ds.valid) {
      ds.furn.gx = ds.targetGx;
      ds.furn.gz = ds.targetGz;
      const { w, d } = getEffectiveSpan(ds.furn.meta, ds.furn.rotSteps);
      const { x, z } = gridToWorld(ds.furn.gx, ds.furn.gz, w, d);
      ds.furn.group.position.set(x, 0, z);
      ds.furn.group.rotation.y = (ds.furn.rotSteps * Math.PI) / 2;
      ensureStudentsOutsideFurniture();
      updateSelectionRing();
      persistStateToParent();
      renderActionBars();
    } else {
      ds.furn.gx = ds.startGx;
      ds.furn.gz = ds.startGz;
      ds.furn.rotSteps = ds.startRotSteps;
      ds.furn.group.position.set(ds.startWorldX, 0, ds.startWorldZ);
      ds.furn.group.rotation.y = (ds.startRotSteps * Math.PI) / 2;
      updateSelectionRing();
      renderActionBars();
    }
  } else {
    updateSelectionRing();
    renderActionBars();
  }
  return true;
}

function cancelFurnitureDrag(revert = true) {
  return finishFurnitureDrag(!revert);
}

const _pickSphere = new THREE.Sphere();

function filterStudentsByRay(ray) {
  const out = [];
  for (const s of state.students.values()) {
    if (!s || !s.container || !s.container.visible) continue;
    if (s.stateName === 'exclusive_interact') {
      out.push(s.container);
      continue;
    }
    _pickSphere.center.set(s.container.position.x, s.container.position.y + 0.65, s.container.position.z);
    _pickSphere.radius = 1.35;
    if (ray.intersectsSphere(_pickSphere)) out.push(s.container);
  }
  return out;
}

function filterFurnitureByRay(ray) {
  const out = [];
  for (const f of state.placedFurniture) {
    if (!f || !f.group || !f.group.visible) continue;
    const fsz = Array.isArray(f.meta?.runtimeSize) ? f.meta.runtimeSize : (Array.isArray(f.meta?.size) ? f.meta.size : [1, 1, 1]);
    const w = Number(fsz[0]) || 1;
    const h = Number(fsz[1]) || 1;
    const d = Number(fsz[2]) || 1;
    _pickSphere.center.set(f.group.position.x, h * 0.5, f.group.position.z);
    _pickSphere.radius = Math.hypot(w, h, d) * 0.75 + (f.exclusiveOccupiedBy ? 1.6 : 0.5);
    if (ray.intersectsSphere(_pickSphere)) out.push(f.group);
  }
  return out;
}

function pickFurnitureFast(ray) {
  const boxes = [];
  const noProxyTargets = [];
  for (const f of state.placedFurniture) {
    if (!f || !f.group || !f.group.visible) continue;
    if (f.hitBox) boxes.push(f.hitBox);
    else noProxyTargets.push(f.group);
  }
  if (boxes.length) {
    const fastHits = raycaster.intersectObjects(boxes, false);
    if (fastHits.length) return fastHits;
  }
  return noProxyTargets.length ? raycaster.intersectObjects(noProxyTargets, true).filter((h) => isPickableObject(h.object)) : [];
}

function pickStudentFast(ray) {
  const proxies = [];
  const exclusiveTargets = [];
  for (const s of state.students.values()) {
    if (!s || !s.container || !s.container.visible) continue;
    if (s.stateName === 'exclusive_interact') {
      exclusiveTargets.push(s.container);
    } else if (s.hitCylinder) {
      proxies.push(s.hitCylinder);
    }
  }
  const fastHits = proxies.length ? raycaster.intersectObjects(proxies, false) : [];
  if (!exclusiveTargets.length) return fastHits;
  const exHits = raycaster.intersectObjects(exclusiveTargets, true).filter((h) => isPickableObject(h.object));
  if (!fastHits.length) return exHits;
  if (!exHits.length) return fastHits;
  return fastHits.concat(exHits).sort((a, b) => a.distance - b.distance);
}

canvas.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY, button: e.button };
  if (state.mode === 'edit' && !state.placingFurnId && e.button === 0) {
    setPointerFromEvent(e);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = pickFurnitureFast(raycaster.ray);
    if (hits.length) {
      const fuid = findUserDataKey(hits[0].object, 'furnUid');
      const furn = fuid ? state.placedFurniture.find((f) => f.uid === fuid) : null;
      if (furn && raycaster.ray.intersectPlane(floorPlane, planeHit)) {
        controls.enabled = false;
        e.stopPropagation();
        try { canvas.setPointerCapture(e.pointerId); } catch {}
        state.selectedFurnUid = fuid;
        state.selectedStudentId = null;
        updateSelectionRing();
        renderActionBars();
        dragState = {
          furn,
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startGx: furn.gx,
          startGz: furn.gz,
          startRotSteps: furn.rotSteps,
          startWorldX: furn.group.position.x,
          startWorldZ: furn.group.position.z,
          grabOffsetX: furn.group.position.x - planeHit.x,
          grabOffsetZ: furn.group.position.z - planeHit.z,
          active: false,
          valid: true,
          targetGx: furn.gx,
          targetGz: furn.gz,
        };
      }
    }
  }
}, { capture: true });

canvas.addEventListener('pointermove', (e) => {
  if (dragState) {
    if (!dragState.active && Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY) > 4) {
      dragState.active = true;
      canvas.classList.add('dragging-furn');
      for (const st of state.students.values()) {
        if (st.reservedFurnUid === dragState.furn.uid || st.exclusiveFurnUid === dragState.furn.uid) {
          st.releaseSlot();
          st.stateName = 'idle';
          if (st.clips.idle) st.playClip(st.clips.idle);
        }
      }
    }
    if (dragState.active) {
      setPointerFromEvent(e);
      camera.updateMatrixWorld(true);
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(floorPlane, planeHit)) {
        updateDragPreviewAtWorld(planeHit.x + dragState.grabOffsetX, planeHit.z + dragState.grabOffsetZ);
      }
    }
    return;
  }
  if (state.mode !== 'edit' || !state.placingFurnId) return;
  setPointerFromEvent(e);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(pointerNdc, camera);
  if (raycaster.ray.intersectPlane(floorPlane, planeHit)) {
    const meta = assetMgr.getFurnitureMeta(state.placingFurnId);
    if (!meta) return;
    const { w, d } = getEffectiveSpan(meta, state.placingRotSteps);
    state.hoverCell = worldToGrid(planeHit.x, planeHit.z, w, d);
    updateGhostPreview();
  }
});

canvas.addEventListener('pointercancel', () => cancelFurnitureDrag(true));
window.addEventListener('blur', () => cancelFurnitureDrag(true));
window.addEventListener('pointerup', (e) => {
  if (dragState && e.target !== canvas) finishFurnitureDrag(true);
});

canvas.addEventListener('contextmenu', (e) => {
  if (state.mode === 'edit' && state.placingFurnId) {
    e.preventDefault();
    setPlacingFurniture(null);
  }
});

function findUserDataKey(obj, key) {
  for (let cur = obj; cur; cur = cur.parent) {
    if (cur.userData && cur.userData[key]) return cur.userData[key];
  }
  return null;
}

function isPickableObject(obj) {
  if (!obj) return false;
  if (obj.userData?.isHitProxy) {
    return !!(obj.parent && obj.parent.visible);
  }
  for (let cur = obj; cur; cur = cur.parent) {
    if (!cur.visible) return false;
  }
  return true;
}

canvas.addEventListener('pointerup', async (e) => {
  if (dragState) {
    finishFurnitureDrag(true);
    return;
  }
  if (!pointerDownPos) return;
  const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  const btn = pointerDownPos.button;
  pointerDownPos = null;
  if (moved > 10 || btn !== 0) return;

  setPointerFromEvent(e);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(pointerNdc, camera);

  if (state.mode === 'edit') {
    if (state.placingFurnId) {
      if (state.hoverCell && state.ghostValid) {
        const placed = await placeFurnitureEntry({
          id: state.placingFurnId,
          gx: state.ghostGrid.gx,
          gz: state.ghostGrid.gz,
          rotSteps: state.placingRotSteps,
          strictPos: true,
        });
        if (placed) {
          updateGhostPreview();
          ensureStudentsOutsideFurniture();
          persistStateToParent();
          renderAllUI();
        }
      }
      return;
    }
    const hits = pickFurnitureFast(raycaster.ray);
    state.selectedFurnUid = hits.length ? findUserDataKey(hits[0].object, 'furnUid') : null;
    state.selectedStudentId = null;
    updateSelectionRing();
    renderActionBars();
    return;
  }

  // Browse / Interact Mode: prioritize visible student hit/mesh, then visible furniture mesh
  const stuHits = pickStudentFast(raycaster.ray);
  if (stuHits.length) {
    const sid = findUserDataKey(stuHits[0].object, 'studentId');
    if (sid && state.students.has(sid)) {
      state.selectedStudentId = sid;
      state.selectedFurnUid = null;
      updateSelectionRing();
      const st = state.students.get(sid);
      st.triggerPat();
      state.affectionByModel[sid] = st.affection;
      persistStateToParent();
      renderActionBars();
      if (state.rightDrawer === 'inspector') renderInspectorDrawer();
      return;
    }
  }

  const furnHits = pickFurnitureFast(raycaster.ray);
  if (furnHits.length) {
    const fuid = findUserDataKey(furnHits[0].object, 'furnUid');
    if (fuid) {
      state.selectedFurnUid = fuid;
      state.selectedStudentId = null;
      updateSelectionRing();
      renderActionBars();
      return;
    }
  }

  state.selectedFurnUid = null;
  state.selectedStudentId = null;
  updateSelectionRing();
  renderActionBars();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    if (state.mode === 'edit') rotateSelectedOrPlacing();
  } else if (e.key === 'Escape') {
    if (dragState) cancelFurnitureDrag(true);
    else if (state.placingFurnId) setPlacingFurniture(null);
    else if (state.rightDrawer) toggleDrawer(null);
  }
});

// ---------------------------------------------------------------------------
// Persistence & Parent Sync
// ---------------------------------------------------------------------------
let saveTimer = null;
function flushPersistStateToParent() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const payload = {
    layout: serializeLayout(),
    presets: state.presets,
    activeRosterIds: state.activeRosterIds,
    rosterCap: state.rosterCap,
    customBindings: state.customBindings,
    affectionByModel: state.affectionByModel,
  };
  postParent({ type: 'mmt-cafe:save-state', data: payload });
}
function persistStateToParent() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const payload = {
      layout: serializeLayout(),
      presets: state.presets,
      activeRosterIds: state.activeRosterIds,
      rosterCap: state.rosterCap,
      customBindings: state.customBindings,
      affectionByModel: state.affectionByModel,
    };
    postParent({ type: 'mmt-cafe:save-state', data: payload });
  }, 150);
}

// ---------------------------------------------------------------------------
// UI Rendering
// ---------------------------------------------------------------------------
function renderTopBar() {
  document.getElementById('cafe-title').textContent = t('title');
  const stCount = assetMgr.getAllStudents().length;
  const fCount = assetMgr.getAllFurniture().length;
  const exCount = assetMgr.packStatus?.counts?.exclusivePairs
    || assetMgr.getAllFurniture().reduce((sum, f) => sum + ((f.exclusiveInteractions && f.exclusiveInteractions.length) || 0), 0);
  const isExt = assetMgr.packStatus.state === 'external-ready';
  const badge = document.getElementById('pack-status-badge');
  badge.className = 'pack-pill ' + (isExt ? 'ext' : 'starter');
  badge.textContent = `${isExt ? t('packBadge') : t('starterBadge')} · ${stCount}${t('unitStudents')} / ${fCount}${t('unitItems')}${isExt && exCount ? ` / ${exCount}${t('unitExclusive')}` : ''}`;

  const btnBrowse = document.getElementById('btn-mode-browse');
  const btnEdit = document.getElementById('btn-mode-edit');
  btnBrowse.textContent = t('modeBrowse');
  btnEdit.textContent = t('modeEdit');
  btnBrowse.classList.toggle('active', state.mode === 'browse');
  btnEdit.classList.toggle('active', state.mode === 'edit');
  canvas.classList.toggle('mode-edit', state.mode === 'edit');
  gridHelperGroup.visible = state.mode === 'edit';

  const btnSplit = document.getElementById('btn-toggle-split');
  btnSplit.textContent = state.layoutMode === 'split' ? t('layoutCafe') : t('layoutSplit');
  btnSplit.classList.toggle('active', state.layoutMode === 'split');
  updatePlacementHint();

  document.getElementById('btn-open-roster').textContent = t('btnStudents');
  document.getElementById('btn-open-decor').textContent = t('btnDecor');
  document.getElementById('btn-open-pack').textContent = t('btnPack');
  document.getElementById('btn-close-cafe').textContent = t('btnClose');
}

function renderActionBars() {
  const bar = document.getElementById('quick-action-bar');
  bar.innerHTML = '';

  if (state.selectedStudentId && state.students.has(state.selectedStudentId)) {
    const st = state.students.get(state.selectedStudentId);
    const stateLabel = st.stateName === 'exclusive_interact'
      ? '✨ 专属联动中'
      : (st.stateName === 'approach_exclusive'
        ? '前往专属家具'
        : (st.stateName === 'interact'
          ? '互动中'
          : (st.stateName === 'walk' || st.stateName === 'approach_slot' ? '走动中' : '闲逛')));
    const isExclusive = st.stateName === 'exclusive_interact' || st.stateName === 'approach_exclusive';
    const card = document.createElement('div');
    card.className = 'action-pill-card';
    card.innerHTML = `
      <div class="ap-head">
        <strong>${escHtml(st.displayName)}</strong>
        <span class="ap-sub">♥ ${Number(st.affection) || 0} · ${escHtml(stateLabel)}</span>
      </div>
      <div class="ap-btns">
        <button type="button" class="ap-btn primary" data-act="pat">${escHtml(t('patBtn'))}</button>
        <button type="button" class="ap-btn" data-act="interact">${escHtml(t('interactBtn'))}</button>
        ${isExclusive ? `<button type="button" class="ap-btn active" data-act="stop-ex">${escHtml(t('stopExclusiveBtn'))}</button>` : ''}
        <button type="button" class="ap-btn" data-act="chat">${escHtml(t('chatBtn'))}</button>
        <button type="button" class="ap-btn" data-act="inspect">${escHtml(t('inspectBtn'))}</button>
        <button type="button" class="ap-btn ${state.followStudentId === st.modelId ? 'active' : ''}" data-act="follow">${escHtml(t('followBtn'))}</button>
      </div>
    `;
    card.querySelector('[data-act="pat"]').onclick = () => {
      st.triggerPat();
      state.affectionByModel[st.modelId] = st.affection;
      persistStateToParent();
    };
    card.querySelector('[data-act="interact"]').onclick = () => {
      // Prefer a placed furniture with an official exclusive interaction for this student
      for (const f of state.placedFurniture) {
        if (f.exclusiveOccupiedBy) continue;
        const pair = (f.meta?.exclusiveInteractions || []).find((p) => p.studentId === st.modelId);
        if (pair) {
          st.inviteToExclusiveInteraction(f, pair);
          return;
        }
      }
      const avail = state.placedFurniture.filter((f) => f.slots.some((s) => !s.occupiedBy));
      if (!avail.length) { st.showBubble(t('noFurnSlots'), 2.6); return; }
      const pick = avail[Math.floor(Math.random() * avail.length)];
      st.inviteToFurniture(pick);
    };
    const stopExBtn = card.querySelector('[data-act="stop-ex"]');
    if (stopExBtn) {
      stopExBtn.onclick = () => st.exitExclusiveInteraction();
    }
    card.querySelector('[data-act="chat"]').onclick = () => {
      state.layoutMode = 'split';
      renderTopBar();
      postParent({
        type: 'mmt-cafe:open-chat',
        modelId: st.modelId,
        mmtStudentId: st.meta.mmtStudentId || null,
        nameCn: st.meta.nameCn || st.displayName,
      });
    };
    card.querySelector('[data-act="inspect"]').onclick = () => toggleDrawer('inspector');
    card.querySelector('[data-act="follow"]').onclick = () => {
      state.followStudentId = state.followStudentId === st.modelId ? null : st.modelId;
      renderActionBars();
    };
    bar.appendChild(card);
    return;
  }

  if (state.selectedFurnUid) {
    const f = state.placedFurniture.find((x) => x.uid === state.selectedFurnUid);
    if (!f) return;
    const occ = f.slots.filter((s) => s.occupiedBy).length;
    const free = Math.max(0, f.slots.length - occ);
    const inRoom = [...state.students.values()];
    const exList = Array.isArray(f.meta.exclusiveInteractions) ? f.meta.exclusiveInteractions : [];
    const exButtonsHtml = exList.map((pair, idx) => {
      const sMeta = assetMgr.getStudentMeta(pair.studentId);
      const stuLabel = sMeta ? resolveDisplayName(sMeta) : pair.studentId;
      return `<button type="button" class="ap-btn exclusive-btn" data-ex-idx="${idx}">${escHtml(t('exclusivePrefix'))}${escHtml(stuLabel)}</button>`;
    }).join('');

    const card = document.createElement('div');
    card.className = 'action-pill-card';
    card.innerHTML = `
      <div class="ap-head">
        <strong>${escHtml(f.meta.name || f.furnId)}</strong>
        <span class="ap-sub">槽位 ${occ}/${f.slots.length}${f.exclusiveOccupiedBy ? ' · ✨ 专属联动中' : ''}</span>
      </div>
      <div class="ap-btns">
        ${exButtonsHtml}
        ${f.exclusiveOccupiedBy ? `<button type="button" class="ap-btn active" data-act="stop-ex">${escHtml(t('stopExclusiveBtn'))}</button>` : ''}
        ${free > 0 && inRoom.length > 0 ? `<button type="button" class="ap-btn primary" data-act="invite">${escHtml(t('inviteBtn'))}</button>` : ''}
        ${state.mode === 'edit' ? `<button type="button" class="ap-btn" data-act="rot">${escHtml(t('rotateBtn'))}</button>` : ''}
        ${state.mode === 'edit' ? `<button type="button" class="ap-btn danger" data-act="del">${escHtml(t('deleteBtn'))}</button>` : ''}
      </div>
    `;
    card.querySelectorAll('[data-ex-idx]').forEach((btn) => {
      const idx = Number(btn.dataset.exIdx);
      const pair = exList[idx];
      if (!pair) return;
      btn.onclick = () => triggerExclusiveInteraction(f, pair);
    });
    const stopFurnEx = card.querySelector('[data-act="stop-ex"]');
    if (stopFurnEx) {
      stopFurnEx.onclick = () => {
        const occStu = f.exclusiveOccupiedBy ? state.students.get(f.exclusiveOccupiedBy) : null;
        if (occStu) occStu.exitExclusiveInteraction();
        else {
          f.exclusiveOccupiedBy = null;
          resetFurnitureIdle(f);
          renderActionBars();
        }
      };
    }
    const invBtn = card.querySelector('[data-act="invite"]');
    if (invBtn) {
      invBtn.onclick = () => {
        const idleCand = inRoom.find((s) => s.reservedFurnUid !== f.uid) || inRoom[0];
        if (idleCand && !idleCand.inviteToFurniture(f)) {
          idleCand.showBubble(t('noFurnSlots'), 2.4);
        }
      };
    }
    const rotBtn = card.querySelector('[data-act="rot"]');
    if (rotBtn) rotBtn.onclick = () => rotateSelectedOrPlacing();
    const delBtn = card.querySelector('[data-act="del"]');
    if (delBtn) delBtn.onclick = () => removeSelectedFurniture();
    bar.appendChild(card);
  }
}

function toggleDrawer(name) {
  state.rightDrawer = state.rightDrawer === name ? null : name;
  const drawer = document.getElementById('right-drawer');
  drawer.classList.toggle('open', !!state.rightDrawer);
  if (state.rightDrawer === 'decor') renderDecorDrawer();
  else if (state.rightDrawer === 'roster') renderRosterDrawer();
  else if (state.rightDrawer === 'inspector') renderInspectorDrawer();
}

let localGlbInput = null;
let pendingLocalGlbKind = 'student';

function ensureLocalGlbInput() {
  if (localGlbInput) return localGlbInput;
  localGlbInput = document.createElement('input');
  localGlbInput.type = 'file';
  localGlbInput.accept = '.glb';
  localGlbInput.multiple = true;
  localGlbInput.id = 'cafe-local-glb-input';
  localGlbInput.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
  localGlbInput.addEventListener('change', async () => {
    const files = [...(localGlbInput.files || [])].filter((f) => /\.glb$/i.test(f.name));
    localGlbInput.value = '';
    if (!files.length) return;
    const ids = [];
    for (const f of files) {
      const entry = assetMgr.registerLocalBlobModel(
        pendingLocalGlbKind,
        f,
        pendingLocalGlbKind === 'furniture' ? purgePlacedFurnitureById : null
      );
      if (entry) ids.push(pendingLocalGlbKind === 'furniture' ? entry.id : entry.modelId);
    }
    if (ids.length) {
      await handleNewlyImportedModels(pendingLocalGlbKind, ids);
    }
  });
  document.body.appendChild(localGlbInput);
  return localGlbInput;
}

function openLocalGlbFilePicker(kind = 'student') {
  const targetKind = kind === 'furniture' ? 'furniture' : 'student';
  if (state.isDesktop) {
    postParent({ type: 'mmt-cafe:pack-action', action: 'import-files', kind: targetKind });
    return;
  }
  pendingLocalGlbKind = targetKind;
  ensureLocalGlbInput().click();
}

async function handleNewlyImportedModels(kind, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  document.getElementById('pack-guide-modal')?.classList.remove('open');
  if (kind === 'furniture') {
    state.mode = 'edit';
    await quickPlaceFurnitureById(ids[0]);
    if (state.rightDrawer !== 'decor') toggleDrawer('decor');
    else renderDecorDrawer();
  } else {
    let firstSpawned = null;
    for (const mid of ids) {
      if (state.students.has(mid)) {
        dismissStudent(mid);
      }
      if (state.students.size >= state.rosterCap) {
        const victim = state.activeRosterIds.find((id) => id !== firstSpawned?.modelId) || state.activeRosterIds[0];
        if (victim) dismissStudent(victim);
      }
      const spawned = await spawnStudent(mid);
      if (spawned && !firstSpawned) firstSpawned = spawned;
    }
    if (firstSpawned) {
      state.selectedStudentId = firstSpawned.modelId;
      state.selectedFurnUid = null;
      state.followStudentId = firstSpawned.modelId;
      firstSpawned.showBubble('✨ 新模型导入成功，老师请多指教~ ♪', 3.6);
      updateSelectionRing();
      persistStateToParent();
    }
    renderAllUI();
  }
}

function renderDecorDrawer() {
  if (state.rightDrawer !== 'decor') return;
  const body = document.getElementById('drawer-body');
  document.getElementById('drawer-title').textContent = t('btnDecor');
  const allF = assetMgr.getAllFurniture();
  const cats = [
    ['all', t('catAll')],
    ['exclusive', t('exclusiveTab')],
    ['sofa_chair', t('catSofaChair')],
    ['table', t('catTable')],
    ['shelf_desk', t('catShelfDesk')],
    ['carpet_pool', t('catCarpetPool')],
    ['decor', t('catDecor')],
  ];
  const getExclusiveStudentNames = (f) => {
    const ex = f.exclusiveInteractions;
    if (!Array.isArray(ex) || !ex.length) return [];
    return ex.map((p) => {
      const m = assetMgr.getStudentMeta(p.studentId);
      return m ? resolveDisplayName(m) : p.studentId;
    });
  };
  const matchCat = (f) => {
    if (state.decorCategory === 'all') return true;
    if (state.decorCategory === 'exclusive') return Array.isArray(f.exclusiveInteractions) && f.exclusiveInteractions.length > 0;
    if (state.decorCategory === 'sofa_chair') return ['sofa', 'chair', 'bed', 'tube'].includes(f.category);
    if (state.decorCategory === 'table') return ['table', 'counter', 'bar'].includes(f.category);
    if (state.decorCategory === 'shelf_desk') return ['shelf', 'desk', 'showcase', 'stand', 'tv'].includes(f.category);
    if (state.decorCategory === 'carpet_pool') return ['carpet', 'pool', 'stage'].includes(f.category);
    return !['sofa', 'chair', 'bed', 'tube', 'table', 'counter', 'bar', 'shelf', 'desk', 'showcase', 'stand', 'tv', 'carpet', 'pool', 'stage'].includes(f.category);
  };

  if (!body.querySelector('#decor-list-container')) {
    body.innerHTML = `
      <div class="drawer-import-bar">
        <button type="button" class="mini-btn primary" id="btn-decor-import-glb">${t('guideBtnImportFurn')}</button>
      </div>
      <div class="preset-bar">
        ${[0, 1, 2].map((i) => `<button type="button" class="mini-btn" data-preset="${i}">方案${i + 1}</button>`).join('')}
        <button type="button" class="mini-btn primary" id="btn-save-preset">存当前</button>
        <button type="button" class="mini-btn" id="btn-reset-layout">默认</button>
      </div>
      <input type="text" class="drawer-search" id="decor-search-input" placeholder="搜索家具名称、主题或分类…" />
      <div class="cat-tabs" id="decor-cat-tabs">
        ${cats.map(([cid, lbl]) => `<button type="button" class="cat-tab" data-cat="${cid}">${lbl}</button>`).join('')}
      </div>
      <div class="furn-list" id="decor-list-container"></div>
    `;
    body.querySelector('#btn-decor-import-glb').onclick = () => openLocalGlbFilePicker('furniture');
    const searchEl = body.querySelector('#decor-search-input');
    searchEl.value = state.decorQuery;
    searchEl.oninput = (e) => {
      state.decorQuery = e.target.value;
      renderDecorDrawer();
    };
    body.querySelectorAll('[data-cat]').forEach((b) => {
      b.onclick = () => { state.decorCategory = b.dataset.cat; renderDecorDrawer(); };
    });
    body.querySelectorAll('[data-preset]').forEach((b) => {
      b.onclick = async () => {
        const idx = Number(b.dataset.preset);
        state.currentPresetIdx = idx;
        if (state.presets[idx]) await applyLayout(state.presets[idx]);
        else renderDecorDrawer();
      };
    });
    body.querySelector('#btn-save-preset').onclick = () => {
      state.presets[state.currentPresetIdx] = serializeLayout();
      persistStateToParent();
      renderDecorDrawer();
    };
    body.querySelector('#btn-reset-layout').onclick = () => applyLayout(assetMgr.defaultLayout);
  }

  body.querySelectorAll('[data-preset]').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.preset) === state.currentPresetIdx);
  });
  body.querySelectorAll('#decor-cat-tabs [data-cat]').forEach((b) => {
    b.classList.toggle('active', b.dataset.cat === state.decorCategory);
  });

  const q = state.decorQuery.trim().toLowerCase();
  const filtered = allF.filter((f) => {
    if (!matchCat(f)) return false;
    if (!q) return true;
    const exText = (f.exclusiveInteractions || []).map((p) => {
      const m = assetMgr.getStudentMeta(p.studentId);
      return `${p.studentId} ${m ? resolveDisplayName(m) : ''}`;
    }).join(' ');
    const hay = `${f.name || ''} ${f.id} ${f.themeCn || ''} ${exText}`.toLowerCase();
    return hay.includes(q);
  });

  const listWrap = body.querySelector('#decor-list-container');
  listWrap.innerHTML = filtered.slice(0, 100).map((f) => {
    const exNames = getExclusiveStudentNames(f);
    const fidEsc = escHtml(f.id);
    return `
      <div class="furn-card ${state.placingFurnId === f.id ? 'active' : ''}" data-fid="${fidEsc}">
        <div class="fc-main">
          <div class="fc-name">${escHtml(f.name || f.id)}</div>
          <div class="fc-meta">${Number(f.gridW) || 1}×${Number(f.gridD) || 1}格 · 槽位 ${(f.interactSlots || []).length} ${f.isAnimated ? '· 动态' : ''} ${f.isStarter ? '· 内置' : ''}</div>
          ${exNames.length ? `<div class="fc-exclusive">✨ 联动：${escHtml(exNames.join(' / '))}</div>` : ''}
        </div>
        <div class="fc-row-actions">
          <button type="button" class="mini-btn primary" data-quick-place="${fidEsc}">${escHtml(t('quickPlaceBtn'))}</button>
        </div>
      </div>
    `;
  }).join('') || '<div class="empty-note">未找到匹配的家具</div>';

  listWrap.querySelectorAll('[data-fid]').forEach((b) => {
    b.onclick = async () => {
      if (state.mode !== 'edit') {
        state.mode = 'edit';
        renderTopBar();
      }
      const next = state.placingFurnId === b.dataset.fid ? null : b.dataset.fid;
      await setPlacingFurniture(next);
    };
  });
  listWrap.querySelectorAll('[data-quick-place]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      await quickPlaceFurnitureById(b.dataset.quickPlace);
    };
  });
}

function renderRosterDrawer() {
  if (state.rightDrawer !== 'roster') return;
  const body = document.getElementById('drawer-body');
  document.getElementById('drawer-title').textContent = t('btnStudents');
  const allS = assetMgr.getAllStudents();

  if (!body.querySelector('#roster-list-container')) {
    body.innerHTML = `
      <div class="drawer-import-bar">
        <button type="button" class="mini-btn primary" id="btn-roster-import-glb">${t('guideBtnImportStu')}</button>
      </div>
      <div class="roster-cap-row">
        <span>在场 <strong id="roster-present-val">${state.students.size}</strong> / 上限</span>
        <input type="range" min="1" max="10" value="${state.rosterCap}" id="roster-cap-range" />
        <strong id="roster-cap-val">${state.rosterCap}</strong>
      </div>
      <input type="text" class="drawer-search" id="roster-search-input" placeholder="搜索已导入的学生姓名或模型编号…" />
      <div id="roster-mmt-section"></div>
      <div class="sec-label" id="roster-lib-label"></div>
      <div class="stu-list" id="roster-list-container"></div>
    `;
    body.querySelector('#btn-roster-import-glb').onclick = () => openLocalGlbFilePicker('student');
    body.querySelector('#roster-cap-range').oninput = (e) => {
      state.rosterCap = Math.max(1, Math.min(10, Number(e.target.value) || 6));
      body.querySelector('#roster-cap-val').textContent = state.rosterCap;
      persistStateToParent();
    };
    const rSearch = body.querySelector('#roster-search-input');
    rSearch.value = state.rosterQuery;
    rSearch.oninput = (e) => {
      state.rosterQuery = e.target.value;
      renderRosterDrawer();
    };
  }

  body.querySelector('#roster-present-val').textContent = state.students.size;
  body.querySelector('#roster-cap-range').value = state.rosterCap;
  body.querySelector('#roster-cap-val').textContent = state.rosterCap;

  const q = state.rosterQuery.trim().toLowerCase();
  const filtered = allS.filter((s) => !q || `${s.nameCn || ''} ${s.nameEn || ''} ${s.nameJp || ''} ${s.modelId}`.toLowerCase().includes(q));
  body.querySelector('#roster-lib-label').textContent = `可用 3D 学生库 (${filtered.length} / ${allS.length})`;

  const listWrap = body.querySelector('#roster-list-container');
  listWrap.innerHTML = filtered.slice(0, 90).map((s) => {
    const active = state.students.has(s.modelId);
    const sel = active && state.selectedStudentId === s.modelId;
    const midEsc = escHtml(s.modelId);
    return `
      <div class="stu-row ${active ? 'in-room' : ''} ${sel ? 'selected' : ''}">
        <div class="sr-info" style="cursor:pointer" data-select-stu="${midEsc}" title="${active ? '点击选中并在场景聚焦' : '点击邀请并选中'}">
          <div class="sr-name">${escHtml(resolveDisplayName(s))}</div>
          <div class="sr-meta">${midEsc} · 动作 ${Number(s.animationsCount) || 0} ${s.isStarter ? '· 内置试用' : ''}</div>
        </div>
        <button type="button" class="mini-btn ${active ? 'danger' : 'primary'}" data-toggle-stu="${midEsc}">
          ${active ? '请离' : '邀请'}
        </button>
      </div>
    `;
  }).join('') || (allS.length === 0
    ? '<div class="empty-note">当前未内置学生模型，请点击上方「导入学生模型 (.glb)」或在「资源包」中关联本地模型目录</div>'
    : '<div class="empty-note">未找到匹配的学生</div>');

  listWrap.querySelectorAll('[data-select-stu]').forEach((el) => {
    el.onclick = async () => {
      const mid = el.dataset.selectStu;
      if (!state.students.has(mid)) {
        if (state.students.size >= state.rosterCap) {
          const oldest = state.activeRosterIds[0];
          if (oldest) dismissStudent(oldest);
        }
        await spawnStudent(mid);
        persistStateToParent();
      }
      if (state.students.has(mid)) {
        state.mode = 'browse';
        state.selectedStudentId = mid;
        state.selectedFurnUid = null;
        state.followStudentId = mid;
        updateSelectionRing();
        renderAllUI();
      }
    };
  });

  listWrap.querySelectorAll('[data-toggle-stu]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const mid = b.dataset.toggleStu;
      if (state.students.has(mid)) {
        dismissStudent(mid);
      } else {
        if (state.students.size >= state.rosterCap) {
          const oldest = state.activeRosterIds[0];
          if (oldest) dismissStudent(oldest);
        }
        await spawnStudent(mid);
        persistStateToParent();
      }
      renderRosterDrawer();
    };
  });

  const mmtSec = body.querySelector('#roster-mmt-section');
  if (state.myStudents.length) {
    mmtSec.innerHTML = `<div class="sec-label">桃信通讯录联动 (${state.myStudents.length})</div><div class="mmt-link-list"></div>`;
    const mmtWrap = mmtSec.querySelector('.mmt-link-list');
    for (const ms of state.myStudents.slice(0, 12)) {
      const resolved = assetMgr.resolveModelForMmtStudent(ms, state.customBindings);
      const row = document.createElement('div');
      row.className = 'mmt-link-row';
      const inRoom = resolved && state.students.has(resolved.modelId);
      row.innerHTML = `
        <span class="ml-name">${escHtml(ms.name || ms.nameCn)}</span>
        <span class="ml-model">${resolved ? escHtml(resolved.modelId) : '未匹配'}</span>
        <button type="button" class="mini-btn ${inRoom ? 'danger' : 'primary'}">${resolved ? (inRoom ? '请离' : '上场') : '绑定'}</button>
      `;
      row.querySelector('button').onclick = async () => {
        if (resolved) {
          if (state.students.has(resolved.modelId)) dismissStudent(resolved.modelId);
          else {
            if (state.students.size >= state.rosterCap && state.activeRosterIds[0]) dismissStudent(state.activeRosterIds[0]);
            await spawnStudent(resolved.modelId);
            persistStateToParent();
          }
          renderRosterDrawer();
        } else {
          const first = state.selectedStudentId || allS[0]?.modelId;
          if (first) {
            state.customBindings[String(ms.id)] = first;
            persistStateToParent();
            renderRosterDrawer();
          }
        }
      };
      mmtWrap.appendChild(row);
    }
  } else {
    mmtSec.innerHTML = '';
  }
}

function renderInspectorDrawer() {
  if (state.rightDrawer !== 'inspector') return;
  const body = document.getElementById('drawer-body');
  document.getElementById('drawer-title').textContent = t('inspectBtn');
  const st = state.students.get(state.selectedStudentId);
  if (!st) {
    body.innerHTML = '<div class="empty-note">请先点击场景中的一名学生</div>';
    return;
  }
  const clipNames = st.clips.names || [];
  body.innerHTML = `
    <div class="insp-head">
      <strong>${escHtml(st.displayName)}</strong>
      <button type="button" class="mini-btn" id="btn-resume-ai">${escHtml(t('resumeAi'))}</button>
    </div>
    ${(st.repairedMouth || st.usingFallbackClips) ? '<div class="insp-repair-note">⚡ 静态模型已自动修复嘴型并套用通用动作；如需角色专属动画，请导入 <code>all-animation/</code> 下的活体 .glb</div>' : ''}
    <div class="sec-label">嘴型控制模式</div>
    <div class="preset-bar">
      <button type="button" class="mini-btn ${st.mouthMode === 'auto' ? 'active' : ''}" data-mm="auto">随动作</button>
      <button type="button" class="mini-btn ${st.mouthMode === 'manual' ? 'active' : ''}" data-mm="manual">手动固定</button>
      <button type="button" class="mini-btn ${st.mouthMode === 'lipsync' ? 'active' : ''}" data-mm="lipsync">8Hz说话</button>
    </div>
    <div class="sec-label">64格嘴型图集 (当前 ${Number(st.currentTile) || 0})</div>
    <div class="mouth-quick-row">
      ${[[401, '默认'], [706, '大笑'], [604, '元气'], [506, '波浪'], [502, '惊呼'], [300, '微笑']].map(([tl, nm]) =>
        `<button type="button" class="mini-btn ${st.currentTile === tl ? 'active' : ''}" data-tile="${tl}">${tl} ${nm}</button>`
      ).join('')}
    </div>
    <div class="sec-label">全部动画 (${clipNames.length})</div>
    <div class="clip-list">
      ${clipNames.length ? clipNames.map((cn) => `<button type="button" class="clip-btn ${st.activeClipName === cn ? 'active' : ''}" data-clip="${escHtml(cn)}">${escHtml(cn)}</button>`).join('') : `<div class="empty-note">${escHtml(t('noAnimClips'))}</div>`}
    </div>
  `;
  body.querySelector('#btn-resume-ai').onclick = () => { st.resumeAutoAI(); renderInspectorDrawer(); };
  body.querySelectorAll('[data-mm]').forEach((b) => {
    b.onclick = () => { st.mouthMode = b.dataset.mm; renderInspectorDrawer(); };
  });
  body.querySelectorAll('[data-tile]').forEach((b) => {
    b.onclick = () => { st.mouthMode = 'manual'; st.applyMouthTile(Number(b.dataset.tile)); renderInspectorDrawer(); };
  });
  body.querySelectorAll('[data-clip]').forEach((b) => {
    b.onclick = () => { st.playManualInspectorClip(b.dataset.clip); renderInspectorDrawer(); };
  });
}

function renderOnboardingModal(forceOpen = false) {
  const modal = document.getElementById('pack-guide-modal');
  const st = assetMgr.packStatus;
  const isMissing = st.state === 'missing';
  const isStarter = st.state === 'starter-only';
  const shouldAuto = isMissing || (isStarter && !st.dismissedGuide && !state.packGuideDismissedLocally);

  if (!forceOpen && !shouldAuto) {
    modal.classList.remove('open');
    return;
  }
  modal.classList.add('open');

  document.getElementById('pgm-title').textContent = isMissing ? t('guideTitleMissing') : t('guideTitleStarter');
  document.getElementById('pgm-desc').textContent = isMissing
    ? `${t('guideDescMissing')} ${st.configuredDir || ''}`
    : (st.state === 'external-ready'
      ? t('mountedPackFmt')
          .replace('{dir}', st.packDir || st.packBaseUrl || (state.locale === 'en' ? 'Local Folder' : '本地文件夹'))
          .replace('{st}', String(st.counts?.students || assetMgr.getAllStudents().length))
          .replace('{fn}', String(st.counts?.furniture || assetMgr.getAllFurniture().length))
      : t('guideDescStarter'));

  const extraBox = document.getElementById('pgm-extra-actions');
  const dirShown = st.justPreparedDir || st.packDir || '';
  const hasExt = st.state === 'external-ready' || !!st.justPreparedDir;
  extraBox.style.display = 'flex';
  extraBox.innerHTML = `
    ${hasExt && dirShown ? `<div class="pgm-path-box">${escHtml(t('guidePreparedTip'))} <code>${escHtml(dirShown)}</code></div>` : ''}
    <div class="pgm-row-btns">
      <button type="button" class="pgm-btn" id="pgm-imp-stu">${escHtml(t('guideBtnImportStu'))}</button>
      <button type="button" class="pgm-btn" id="pgm-imp-furn">${escHtml(t('guideBtnImportFurn'))}</button>
      ${hasExt && state.isDesktop ? `<button type="button" class="pgm-btn" id="pgm-open-dir">${escHtml(t('guideBtnOpenDir'))}</button>` : ''}
      ${hasExt ? `<button type="button" class="pgm-btn" id="pgm-clear-pack">${escHtml(t('guideBtnClearPack'))}</button>` : ''}
    </div>
    ${!state.isDesktop ? `
      <div class="pgm-web-row">
        <div class="pgm-remote-wrap">
          <input type="text" id="pgm-remote-url" placeholder="${escHtml(t('guideRemotePh'))}" value="${escHtml(st.remoteUrl || '')}" />
          <button type="button" class="pgm-btn" id="pgm-remote-go">${escHtml(t('guideSaveRemote'))}</button>
        </div>
      </div>
    ` : ''}
  `;
  extraBox.querySelector('#pgm-imp-stu')?.addEventListener('click', () => openLocalGlbFilePicker('student'));
  extraBox.querySelector('#pgm-imp-furn')?.addEventListener('click', () => openLocalGlbFilePicker('furniture'));
  extraBox.querySelector('#pgm-open-dir')?.addEventListener('click', () => postParent({ type: 'mmt-cafe:pack-action', action: 'open-dir' }));
  extraBox.querySelector('#pgm-clear-pack')?.addEventListener('click', () => postParent({ type: 'mmt-cafe:pack-action', action: 'clear-pack' }));
  extraBox.querySelector('#pgm-remote-go')?.addEventListener('click', () => {
    const url = extraBox.querySelector('#pgm-remote-url').value.trim();
    postParent({ type: 'mmt-cafe:pack-action', action: 'set-remote-url', url });
  });

  document.getElementById('pgm-btn-select').textContent = state.isDesktop ? t('guideBtnSelect') : t('guidePickWebDir');
  document.getElementById('pgm-btn-prepare').textContent = t('guideBtnPrepare');
  document.getElementById('pgm-btn-starter').textContent = t('guideBtnUseStarter');
}

function renderAllUI() {
  renderTopBar();
  renderActionBars();
  if (state.rightDrawer === 'decor') renderDecorDrawer();
  else if (state.rightDrawer === 'roster') renderRosterDrawer();
  else if (state.rightDrawer === 'inspector') renderInspectorDrawer();
}

// Wire top controls
document.getElementById('btn-mode-browse').onclick = async () => {
  cancelFurnitureDrag(true);
  state.mode = 'browse';
  await setPlacingFurniture(null);
  state.selectedFurnUid = null;
  updateSelectionRing();
  renderAllUI();
};
document.getElementById('btn-mode-edit').onclick = () => {
  state.mode = 'edit';
  state.selectedStudentId = null;
  state.followStudentId = null;
  renderAllUI();
  if (!state.rightDrawer) toggleDrawer('decor');
};
document.getElementById('btn-toggle-split').onclick = () => {
  const next = state.layoutMode === 'split' ? 'cafe' : 'split';
  state.layoutMode = next;
  renderTopBar();
  postParent({ type: 'mmt-cafe:set-layout-mode', mode: next });
};
document.getElementById('btn-open-roster').onclick = () => toggleDrawer('roster');
document.getElementById('btn-open-decor').onclick = () => toggleDrawer('decor');
document.getElementById('btn-open-pack').onclick = () => renderOnboardingModal(true);
document.getElementById('pack-status-badge').onclick = () => renderOnboardingModal(true);
document.getElementById('btn-close-cafe').onclick = () => postParent({ type: 'mmt-cafe:close-cafe' });
document.getElementById('drawer-close-btn').onclick = () => toggleDrawer(null);

document.getElementById('pgm-close').onclick = () => {
  state.packGuideDismissedLocally = true;
  document.getElementById('pack-guide-modal').classList.remove('open');
};
document.getElementById('pgm-btn-select').onclick = () => {
  postParent({ type: 'mmt-cafe:pack-action', action: state.isDesktop ? 'select-dir' : 'pick-web-dir' });
};
document.getElementById('pgm-btn-prepare').onclick = () => {
  postParent({ type: 'mmt-cafe:pack-action', action: 'prepare-dir' });
};
document.getElementById('pgm-btn-starter').onclick = () => {
  state.packGuideDismissedLocally = true;
  document.getElementById('pack-guide-modal').classList.remove('open');
  postParent({ type: 'mmt-cafe:pack-action', action: 'dismiss-guide', flag: true });
};

// ---------------------------------------------------------------------------
// Parent Message Handler
// ---------------------------------------------------------------------------
let queuedFocusStudent = null;

async function handleFocusStudentMessage(msg) {
  if (!msg) return;
  const m = assetMgr.resolveModelForMmtStudent({ id: msg.mmtStudentId, name: msg.studentName, nameCn: msg.studentName }, state.customBindings);
  if (!m) return;
  if (!state.students.has(m.modelId)) {
    if (state.students.size >= state.rosterCap && state.activeRosterIds[0]) dismissStudent(state.activeRosterIds[0]);
    await spawnStudent(m.modelId);
    persistStateToParent();
  }
  state.selectedStudentId = m.modelId;
  state.followStudentId = m.modelId;
  const st = state.students.get(m.modelId);
  if (st) st.showBubble('老师，我在咖啡厅等你哟~ ♪', 3.5);
  renderAllUI();
}

async function handleParentInit(msg) {
  const prevTheme = state.theme;
  state.locale = msg.locale || 'zh-CN';
  state.theme = msg.theme === 'dark' ? 'dark' : 'light';
  state.isDesktop = !!(msg.packStatus && msg.packStatus.isDesktop);
  state.layoutMode = msg.layoutMode || 'cafe';
  state.myStudents = Array.isArray(msg.myStudents) ? msg.myStudents : [];
  if (msg.focusStudent) queuedFocusStudent = msg.focusStudent;

  const saved = msg.savedState || {};
  if (saved.presets) state.presets = saved.presets;
  if (Array.isArray(saved.activeRosterIds)) state.activeRosterIds = saved.activeRosterIds;
  if (saved.rosterCap) state.rosterCap = Math.max(1, Math.min(10, Number(saved.rosterCap)));
  if (saved.customBindings) state.customBindings = saved.customBindings;
  if (saved.affectionByModel) state.affectionByModel = saved.affectionByModel;

  document.documentElement.classList.toggle('cafe-dark', state.theme === 'dark');
  if (!state.initialized || state.theme !== prevTheme) {
    buildRoomGeometry();
  }

  if (assetMgr.willExternalPackChange(msg.packStatus)) {
    purgePlacedExternalFurniture();
  }
  if (!state.initialized) {
    document.getElementById('loading-text').textContent = t('loading');
    await Promise.all([
      assetMgr.loadStarterPack(),
      assetMgr.syncPackStatus(msg.packStatus),
    ]);
  } else {
    await assetMgr.syncPackStatus(msg.packStatus);
  }

  if (!state.initialized) {
    await applyLayout(saved.layout || assetMgr.defaultLayout, { suppressUI: true });
    await syncInitialRoster({ suppressUI: true });
    renderAllUI();
    controls.update();
    renderer.render(scene, camera);
    updateOverlays();
    document.getElementById('loading-screen').classList.add('hidden');
    state.initialized = true;
    scheduleAnimate();
  } else {
    renderAllUI();
  }
  if (queuedFocusStudent) {
    const targetFocus = queuedFocusStudent;
    queuedFocusStudent = null;
    await handleFocusStudentMessage(targetFocus);
  }
  renderOnboardingModal(false);
}

let parentMsgChain = Promise.resolve();
window.addEventListener('message', (e) => {
  if (e.source !== window.parent) return;
  const expectedOrigin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '';
  if (expectedOrigin && e.origin !== expectedOrigin) return;
  const msg = e.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'mmt-cafe:fs-file-response' || msg.type === 'mmt-cafe:fs-list-response') {
    handleFsFileResponse(msg);
    return;
  }
  if (msg.type === 'mmt-cafe:voice-state') {
    const nm = String(msg.studentName || '').replace(/\s+/g, '');
    for (const st of state.students.values()) {
      const m1 = String(st.meta.nameCn || st.displayName).replace(/\s+/g, '');
      const m2 = m1.replace(/（.*?）|\(.*?\)/g, '');
      if (!msg.speaking || (nm && (m1 === nm || m2 === nm || m1.includes(nm) || nm.includes(m2)))) {
        st.setExternalTalking(!!msg.speaking, msg.text || '');
      }
    }
    return;
  }
  if (msg.type === 'mmt-cafe:chat-bubble') {
    const nm = String(msg.studentName || '').replace(/\s+/g, '');
    for (const st of state.students.values()) {
      const m1 = String(st.meta.nameCn || st.displayName).replace(/\s+/g, '');
      const m2 = m1.replace(/（.*?）|\(.*?\)/g, '');
      if (nm && (m1 === nm || m2 === nm || m1.includes(nm) || nm.includes(m2))) {
        st.showBubble(msg.text, 5.0);
        break;
      }
    }
    return;
  }
  parentMsgChain = parentMsgChain.then(async () => {
    try {
      if (msg.type === 'mmt-cafe:init') {
        await handleParentInit(msg);
      } else if (msg.type === 'mmt-cafe:pack-status') {
        if (assetMgr.willExternalPackChange(msg.packStatus)) {
          purgePlacedExternalFurniture();
        }
        await assetMgr.syncPackStatus(msg.packStatus);
        renderAllUI();
        renderOnboardingModal(!!msg.keepModalOpen);
        if (Array.isArray(msg.importedIds) && msg.importedIds.length) {
          await handleNewlyImportedModels(msg.importedKind || 'student', msg.importedIds);
        }
      } else if (msg.type === 'mmt-cafe:set-theme') {
        const nextTheme = msg.theme === 'dark' ? 'dark' : 'light';
        if (nextTheme !== state.theme) {
          state.theme = nextTheme;
          document.documentElement.classList.toggle('cafe-dark', state.theme === 'dark');
          buildRoomGeometry();
        }
      } else if (msg.type === 'mmt-cafe:focus-student') {
        if (!state.initialized) {
          queuedFocusStudent = msg;
        } else {
          await handleFocusStudentMessage(msg);
        }
      }
    } catch (err) {
      console.warn('[Cafe] Message handling error:', err);
    }
  });
});

// ---------------------------------------------------------------------------
// Main Render Loop (60 FPS active cap, 30 FPS modal cap, 0 FPS hidden/uninitialized)
// ---------------------------------------------------------------------------
const ACTIVE_FRAME_MS = 1000 / 60;
const MODAL_FRAME_MS = 1000 / 30;
const BLUR_FRAME_MS = 1000 / 20;
const guideModalEl = document.getElementById('pack-guide-modal');
const _followTargetVec = new THREE.Vector3();
let lastTime = performance.now();
let nextFrameDue = 0;
let rafId = null;
let throttleTimerId = null;
let windowBlurred = false;

function cancelScheduledLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (throttleTimerId !== null) {
    clearTimeout(throttleTimerId);
    throttleTimerId = null;
  }
}

function scheduleAnimate(delayMs = 0) {
  if (!state.initialized || document.hidden) return;
  if (rafId !== null || throttleTimerId !== null) return;
  if (delayMs > 4) {
    throttleTimerId = setTimeout(() => {
      throttleTimerId = null;
      if (!document.hidden && state.initialized && rafId === null) {
        rafId = requestAnimationFrame(animate);
      }
    }, Math.round(delayMs));
  } else {
    rafId = requestAnimationFrame(animate);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelScheduledLoop();
  } else {
    lastTime = performance.now();
    nextFrameDue = 0;
    scheduleAnimate();
  }
});
window.addEventListener('blur', () => { windowBlurred = true; });
window.addEventListener('focus', () => {
  windowBlurred = false;
  nextFrameDue = 0;
  scheduleAnimate();
});

let cafePageCleanedUp = false;
const cleanupCafePage = () => {
  if (cafePageCleanedUp) return;
  cafePageCleanedUp = true;
  cancelScheduledLoop();
  flushPersistStateToParent();
  try {
    for (const st of state.students.values()) {
      if (st.mixer) { try { st.mixer.stopAllAction(); } catch {} }
      scene.remove(st.container);
      disposeObject3D(st.container);
    }
    state.students.clear();
    for (const f of state.placedFurniture) disposePlacedFurniture(f);
    state.placedFurniture = [];
    if (state.ghostGroup) { disposeGhostGroup(state.ghostGroup); state.ghostGroup = null; }
    disposeObject3D(roomGroup);
    disposeObject3D(gridHelperGroup);
    disposeObject3D(selectionRing);
    disposeObject3D(dragFootprintMesh);
    try { SHARED_FURN_HIT_MAT.dispose(); } catch {}
    if (typeof CafeStudentAgent.disposeSharedHitProxy === 'function') {
      CafeStudentAgent.disposeSharedHitProxy();
    }
    if (typeof assetMgr.disposeAll === 'function') assetMgr.disposeAll();
    else assetMgr.revokeAllLocalBlobs();
    controls.dispose();
    renderer.dispose();
    if (typeof renderer.forceContextLoss === 'function') renderer.forceContextLoss();
  } catch {}
};
window.addEventListener('pagehide', cleanupCafePage);
window.addEventListener('beforeunload', cleanupCafePage);

function animate(now) {
  rafId = null;
  if (document.hidden || !state.initialized) {
    lastTime = now;
    return;
  }
  const intervalMs = guideModalEl?.classList.contains('open')
    ? MODAL_FRAME_MS
    : (windowBlurred ? BLUR_FRAME_MS : ACTIVE_FRAME_MS);
  if (nextFrameDue > 0 && now < nextFrameDue - 1.2) {
    scheduleAnimate(nextFrameDue - now);
    return;
  }
  nextFrameDue = (nextFrameDue === 0 || now > nextFrameDue + intervalMs)
    ? (now + intervalMs)
    : (nextFrameDue + intervalMs);

  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  for (const f of state.placedFurniture) {
    if (f.mixer && f.activeFurnAction) f.mixer.update(dt);
  }

  for (const st of state.students.values()) {
    st.update(dt, state.mode === 'edit');
  }

  if (state.followStudentId && state.students.has(state.followStudentId)) {
    const pos = state.students.get(state.followStudentId).container.position;
    controls.target.lerp(_followTargetVec.set(pos.x, 0.55, pos.z), 0.08);
  }

  controls.update();
  renderer.render(scene, camera);
  updateOverlays();
  const nextDelay = intervalMs > ACTIVE_FRAME_MS ? Math.max(0, nextFrameDue - performance.now() - 2) : 0;
  scheduleAnimate(nextDelay);
}

window.__mmtCafeDebug = {
  getState: () => state,
  getAssetMgr: () => assetMgr,
  getRendererMemory: () => ({ ...renderer.info.memory, renderedFrames: renderer.info.render.frame }),
  placeFurnitureEntry,
  clearPlacedFurniture,
  triggerExclusiveInteraction,
  focusView: (tx, ty, tz, cx, cy, cz) => {
    controls.target.set(tx, ty, tz);
    camera.position.set(cx, cy, cz);
    controls.update();
    camera.updateMatrixWorld(true);
  },
  projectWorldToClient: (x, y, z) => {
    camera.updateMatrixWorld(true);
    const v = new THREE.Vector3(x, y, z).project(camera);
    const r = canvas.getBoundingClientRect();
    return {
      x: r.left + (v.x * 0.5 + 0.5) * r.width,
      y: r.top + (-v.y * 0.5 + 0.5) * r.height,
    };
  },
  selectFurnitureById: (furnId) => {
    const f = state.placedFurniture.find((x) => x.furnId === furnId);
    if (!f) return null;
    state.selectedStudentId = null;
    state.selectedFurnUid = f.uid;
    updateSelectionRing();
    renderAllUI();
    return f.uid;
  },
  getCameraPos: () => [camera.position.x, camera.position.y, camera.position.z],
  isControlsEnabled: () => controls.enabled,
  getBoneWorldPos: (modelId, boneName) => {
    const st = state.students.get(modelId);
    if (!st) return null;
    st.container.updateMatrixWorld(true);
    const obj = st.modelRoot.getObjectByName(boneName)
      || st.modelRoot.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(boneName));
    if (!obj) return null;
    const v = obj.getWorldPosition(new THREE.Vector3());
    return [v.x, v.y, v.z];
  },
  getSnapshot: () => ({
    mode: state.mode,
    packState: assetMgr.packStatus.state,
    students: [...state.students.values()].map((s) => ({
      modelId: s.modelId,
      stateName: s.stateName,
      activeClipName: s.activeClipName,
      exclusiveTime: s.exclusiveAction ? s.exclusiveAction.time : null,
      mouthTile: s.currentTile,
      repairedMouth: !!s.repairedMouth,
      usingFallbackClips: !!s.usingFallbackClips,
      hasMouthMap: !!s.mouthMap,
      clipCount: s.clips?.names?.length || 0,
      detachedHiddenCount: (s.detachedPropObjects || []).filter((o) => !o.visible).length,
      disableGrounding: s.disableGrounding,
      pos: [s.container.position.x, s.container.position.y, s.container.position.z],
      rotY: s.container.rotation.y,
    })),
    placedFurniture: state.placedFurniture.map((f) => {
      let visibleMeshes = 0;
      let texturedMeshes = 0;
      f.group.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        let vis = true;
        for (let c = o; c; c = c.parent) if (!c.visible) { vis = false; break; }
        if (!vis) return;
        visibleMeshes++;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (mats.some((m) => m && m.map)) texturedMeshes++;
      });
      return {
        uid: f.uid,
        furnId: f.furnId,
        gx: f.gx,
        gz: f.gz,
        rotSteps: f.rotSteps,
        pos: [f.group.position.x, f.group.position.y, f.group.position.z],
        exclusiveOccupiedBy: f.exclusiveOccupiedBy,
        idleClipName: f.idleClipName,
        mixerTime: f.mixer ? f.mixer.time : null,
        activeFurnClip: f.activeFurnAction ? f.activeFurnAction.getClip().name : null,
        activeFurnTime: f.activeFurnAction ? f.activeFurnAction.time : null,
        visibleMeshes,
        texturedMeshes,
      };
    }),
  }),
};

// Notify parent host we are mounted & ready; also self-init standalone if opened directly for testing
postParent({ type: 'mmt-cafe:ready' });
setTimeout(() => {
  if (!state.initialized && window.parent === window) {
    let initLoc = 'zh-CN';
    try {
      const sp = new URLSearchParams(window.location.search).get('locale');
      if (sp && I18N[sp]) initLoc = sp;
      else {
        const ls = localStorage.getItem('mmt_locale');
        if (ls && I18N[ls]) initLoc = ls;
      }
    } catch {}
    handleParentInit({
      locale: initLoc,
      theme: detectInitialTheme(),
      layoutMode: 'cafe',
      packStatus: { state: 'starter-only', packBaseUrl: '', isDesktop: false, dismissedGuide: true },
    });
  }
}, 250);
