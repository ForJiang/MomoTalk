import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
if (MeshoptDecoder && MeshoptDecoder.supported) {
  loader.setMeshoptDecoder(MeshoptDecoder);
  Promise.resolve(MeshoptDecoder.ready).catch((err) => {
    console.warn('[Cafe] MeshoptDecoder WASM fallback (v1 uncompressed GLBs remain supported):', err);
  });
}
const texLoader = new THREE.TextureLoader();

// In-browser pending requests when external pack comes from FileSystemDirectoryHandle via parent bridge
const pendingFsRequests = new Map();
let fsReqSeq = 1;

export function handleFsFileResponse(msg) {
  if (!msg || !msg.reqId) return;
  const p = pendingFsRequests.get(msg.reqId);
  if (!p) return;
  pendingFsRequests.delete(msg.reqId);
  clearTimeout(p.timer);
  if (msg.error) p.reject(new Error(msg.error));
  else p.resolve(msg);
}

function requestParentFsFile(relPath, asText = false) {
  return new Promise((resolve, reject) => {
    const reqId = `fs_${fsReqSeq++}`;
    const timer = setTimeout(() => {
      pendingFsRequests.delete(reqId);
      reject(new Error('File read timeout: ' + relPath));
    }, 30000);
    pendingFsRequests.set(reqId, { resolve, reject, timer });
    const targetOrigin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '*';
    window.parent.postMessage({ type: 'mmt-cafe:fs-file-request', reqId, relPath, asText }, targetOrigin);
  });
}

function requestParentFsList() {
  return new Promise((resolve) => {
    const reqId = `fslist_${fsReqSeq++}`;
    const timer = setTimeout(() => {
      pendingFsRequests.delete(reqId);
      resolve({ files: [] });
    }, 20000);
    pendingFsRequests.set(reqId, { resolve, reject: () => resolve({ files: [] }), timer });
    const targetOrigin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '*';
    window.parent.postMessage({ type: 'mmt-cafe:fs-list-request', reqId }, targetOrigin);
  });
}

function makeSlug(rawStem) {
  const raw = String(rawStem || '').trim();
  const ascii = raw.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  if (ascii && ascii.length >= 2 && !/[^\x00-\x7F]/.test(raw)) return ascii;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const h = hash.toString(36).slice(0, 6);
  return ascii ? `${ascii}_${h}` : `model_${h}`;
}

function looksLikeFurniturePath(relPath, stem) {
  const s = `${relPath || ''} ${stem || ''}`.toLowerCase();
  if (/^(cafe|furniture|furn)\//.test(s)) return true;
  if (/^(all-animation|students)\//.test(s)) return false;
  return /(^|\/)(cafe|furniture|furn|prop)\b/.test(s)
    || /(sofa|chair|table|desk|bed|bench|shelf|lamp|carpet|pool|counter|bar|showcase|stage|tubes|furn|furniture|沙发|椅|桌|床|地毯|柜|摆件|家具)/i.test(s);
}

export class CafeAssetManager {
  constructor() {
    this.packStatus = { state: 'starter-only', packBaseUrl: '', counts: { students: 0, furniture: 3 } };
    this.starterStudents = new Map();
    this.starterFurniture = new Map();
    this.externalStudents = new Map();
    this.externalFurniture = new Map();
    this.localBlobStudents = new Map();
    this.localBlobFurniture = new Map();
    this.studentMapByMmtId = {};
    this.studentMapByNameCn = {};
    this.interactionIndex = { charSidecars: {}, pairs: [], byFurniture: new Map(), byStudent: new Map() };
    this.sidecarCache = new Map();
    this.pendingSidecarLoads = new Map();
    this.defaultLayout = [];

    this.furnitureTemplates = new Map(); // id -> { id, wrapper, rootOffset, meta, animations, idleClipName }
    this.pendingFurnitureLoads = new Map();
    this._liveRigCache = null;
    this._procMouthTex = null;
    this._lastExternalKey = '';
  }

  async getSharedCafeRigFallback() {
    if (this._liveRigCache) return this._liveRigCache;
    if (!this._procMouthTex) {
      this._procMouthTex = createProceduralMouthTexture();
    }
    return {
      mouthTexture: this._procMouthTex,
      templateRestMap: null,
      clips: null,
      baExpr: null,
      procedural: true,
    };
  }

  async loadStarterPack() {
    const resp = await fetch('./starter/starter-pack.json', { cache: 'no-store' });
    if (!resp.ok) throw new Error('Failed to load starter-pack.json');
    const data = await resp.json();
    this.starterStudents.clear();
    this.starterFurniture.clear();
    for (const s of (data.students || [])) {
      this.starterStudents.set(s.modelId, { ...s, source: 'starter' });
    }
    for (const f of (data.furniture || [])) {
      this.starterFurniture.set(f.id, { ...f, source: 'starter' });
    }
    this.defaultLayout = Array.isArray(data.defaultLayout) ? data.defaultLayout : [];
  }

  willExternalPackChange(status) {
    const st = status || { state: 'starter-only', packBaseUrl: '', counts: { students: 0, furniture: 0 } };
    const nextKey = `${st.state}|${st.transport || ''}|${st.packBaseUrl || ''}|${st.packDir || ''}`;
    return nextKey !== this._lastExternalKey;
  }

  async syncPackStatus(status) {
    this.packStatus = status || { state: 'starter-only', packBaseUrl: '', counts: { students: 0, furniture: 0 } };
    const nextExternalKey = `${this.packStatus.state}|${this.packStatus.transport || ''}|${this.packStatus.packBaseUrl || ''}|${this.packStatus.packDir || ''}`;
    if (nextExternalKey !== this._lastExternalKey) {
      this._lastExternalKey = nextExternalKey;
      this._packGen = (this._packGen || 0) + 1;
      for (const [tid, tpl] of [...this.furnitureTemplates.entries()]) {
        if (tpl?.meta?.source === 'external') {
          disposeObject3D(tpl.wrapper);
          this.furnitureTemplates.delete(tid);
        }
      }
      for (const sidecar of this.sidecarCache.values()) {
        if (sidecar && sidecar.clipsByName) sidecar.clipsByName.clear();
      }
      this.sidecarCache.clear();
      if (this._liveRigCache && this._liveRigCache.mouthTexture) {
        try { this._liveRigCache.mouthTexture.dispose(); } catch {}
      }
      this._liveRigCache = null;
    }
    this.externalStudents.clear();
    this.externalFurniture.clear();
    this.studentMapByMmtId = {};
    this.studentMapByNameCn = {};
    this.interactionIndex = { charSidecars: {}, pairs: [], byFurniture: new Map(), byStudent: new Map() };

    if (this.packStatus.state !== 'external-ready') return;

    try {
      let scan = null;
      if (this.packStatus.transport === 'fs-handle') {
        scan = await this.scanFromFsHandle();
      } else if (this.packStatus.packBaseUrl) {
        const base = this.packStatus.packBaseUrl.replace(/\/+$/, '');
        // Desktop & Node Web server expose virtual __scan.json; remote HTTP servers serve pack JSONs
        let loaded = false;
        try {
          const r = await fetch(base + '/__scan.json', { cache: 'no-store' });
          if (r.ok) {
            scan = await r.json();
            loaded = true;
          }
        } catch {}
        if (!loaded) {
          scan = await this.scanFromStaticHttp(base);
        }
      }

      if (scan) {
        for (const s of (scan.students || [])) {
          if (s && s.modelId) this.externalStudents.set(s.modelId, { ...s, source: 'external' });
        }
        for (const f of (scan.furniture || [])) {
          if (f && f.id) this.externalFurniture.set(f.id, { ...f, source: 'external' });
        }
        this.studentMapByMmtId = scan.byMmtId || {};
        this.studentMapByNameCn = scan.byNameCn || {};
        this._buildInteractionLookup(scan.interactions);
      }
    } catch (e) {
      console.warn('[Cafe] External pack scan fallback to starter:', e);
    }
  }

  _buildInteractionLookup(inter) {
    const byF = new Map();
    const byS = new Map();
    const charSidecars = (inter && inter.charSidecars) || {};
    const pairs = (inter && inter.pairs) || [];
    for (const p of pairs) {
      if (!p || !p.furnitureId || !p.studentId) continue;
      if (!byF.has(p.furnitureId)) byF.set(p.furnitureId, []);
      byF.get(p.furnitureId).push(p);
      if (!byS.has(p.studentId)) byS.set(p.studentId, []);
      byS.get(p.studentId).push(p);
    }
    this.interactionIndex = { charSidecars, pairs, byFurniture: byF, byStudent: byS };
  }

  async loadStudentInteractionSidecar(modelId) {
    if (this.sidecarCache.has(modelId)) return this.sidecarCache.get(modelId);
    if (this.pendingSidecarLoads.has(modelId)) return await this.pendingSidecarLoads.get(modelId);

    const sidecarMeta = this.interactionIndex.charSidecars[modelId];
    if (!sidecarMeta || !sidecarMeta.file) return null;

    const gen = this._packGen || 0;
    const promise = (async () => {
      const gltf = await this.loadGlbFromRel('external', sidecarMeta.file);
      const clipsByName = new Map();
      for (const c of (gltf.animations || [])) {
        clipsByName.set(c.name, c);
      }
      const baInter = gltf.parser?.json?.extras?.ba_interactions || {};
      const eventsByClip = baInter.clips || {};
      const defaultTile = baInter.default_tile ?? null;
      if (gltf.scene) disposeObject3D(gltf.scene);
      const entry = { clipsByName, eventsByClip, defaultTile };
      if ((this._packGen || 0) === gen) this.sidecarCache.set(modelId, entry);
      return entry;
    })();
    this.pendingSidecarLoads.set(modelId, promise);
    try {
      return await promise;
    } finally {
      this.pendingSidecarLoads.delete(modelId);
    }
  }

  async scanFromStaticHttp(base) {
    const fetchJson = async (rel) => {
      try {
        const r = await fetch(`${base}/${rel}`, { cache: 'no-store' });
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    };
    const [man, cat, sMap, inter] = await Promise.all([
      fetchJson('all-animation/manifest.json'),
      fetchJson('furniture-catalog.json'),
      fetchJson('student-model-map.json'),
      fetchJson('interactions/index.json'),
    ]);
    const students = [];
    for (const s of ((man && man.students) || [])) {
      if (s && s.status === 'ok' && s.id) {
        const mr = (sMap && sMap.models && sMap.models[s.id]) || {};
        students.push({
          ...mr,
          modelId: s.id,
          glb: mr.glb || ('all-animation/' + s.glb_file),
          glbMb: s.glb_mb || 0,
          animationsCount: s.animations_count || 0,
          hasMouthAtlas: !!s.has_mouth_atlas,
        });
      }
    }
    return {
      students,
      furniture: (cat && cat.items) || [],
      byMmtId: (sMap && sMap.byMmtId) || {},
      byNameCn: (sMap && sMap.byNameCn) || {},
      interactions: inter ? { charSidecars: inter.charSidecars || {}, pairs: inter.pairs || [] } : null,
    };
  }

  async scanFromFsHandle() {
    const readJson = async (rel) => {
      try {
        const res = await requestParentFsFile(rel, true);
        return res && res.text ? JSON.parse(res.text) : null;
      } catch {
        return null;
      }
    };
    const [man, cat, sMap, custom, inter] = await Promise.all([
      readJson('all-animation/manifest.json'),
      readJson('furniture-catalog.json'),
      readJson('student-model-map.json'),
      readJson('custom-models.json'),
      readJson('interactions/index.json'),
    ]);
    const stuMap = new Map();
    const hasManifest = !!(man && Array.isArray(man.students));
    const hasFurnCatalog = !!(cat && Array.isArray(cat.items));
    const fsList = (!hasManifest || !hasFurnCatalog) ? await requestParentFsList() : { files: [] };
    for (const s of ((man && man.students) || [])) {
      if (s && s.status === 'ok' && s.id) {
        const mr = (sMap && sMap.models && sMap.models[s.id]) || {};
        stuMap.set(s.id, {
          ...mr,
          modelId: s.id,
          glb: mr.glb || ('all-animation/' + s.glb_file),
          glbMb: s.glb_mb || 0,
          animationsCount: s.animations_count || 0,
          hasMouthAtlas: !!s.has_mouth_atlas,
        });
      }
    }
    for (const cs of ((custom && custom.students) || [])) {
      if (cs && cs.modelId) stuMap.set(cs.modelId, { ...(stuMap.get(cs.modelId) || {}), ...cs });
    }
    const furnMap = new Map();
    for (const it of ((cat && cat.items) || [])) {
      if (it && it.id) furnMap.set(it.id, it);
    }
    for (const cf of ((custom && custom.furniture) || [])) {
      if (cf && cf.id) furnMap.set(cf.id, { ...(furnMap.get(cf.id) || {}), ...cf });
    }

    // Discover arbitrary .glb files inside the user's selected folder (respecting manifest/catalog curation when present)
    const files = Array.isArray(fsList?.files) ? fsList.files : [];
    for (const f of files) {
      const rel = String(f.relPath || '').replace(/^\/+/, '');
      if (!rel || !/\.glb$/i.test(rel) || rel.startsWith('interactions/')) continue;
      const topDir = rel.includes('/') ? rel.split('/')[0].toLowerCase() : '';
      if (hasManifest && topDir && topDir !== 'all-animation') continue;
      if (hasFurnCatalog && (topDir === 'cafe' || topDir === 'furniture')) continue;
      const parts = rel.split('/');
      const fname = parts[parts.length - 1];
      const stem = fname.replace(/\.glb$/i, '');
      const parent = parts.length >= 2 ? parts[parts.length - 2] : '';
      const rawKey = (parent && !['all-animation', 'students', 'cafe', 'furniture'].includes(parent.toLowerCase())) ? parent : stem;
      const safeId = stuMap.has(rawKey) || furnMap.has(rawKey) ? rawKey : makeSlug(rawKey);
      const isFurn = looksLikeFurniturePath(rel, stem);
      if (isFurn) {
        if (!hasFurnCatalog && !furnMap.has(safeId) && !furnMap.has(rawKey)) {
          furnMap.set(safeId, {
            id: safeId,
            file: rel,
            bytes: Number(f.size) || 0,
            theme: safeId.split('-')[0] || 'custom',
            themeCn: '自定义',
            category: 'decor',
            categoryCn: '摆件',
            name: stem.replace(/_/g, ' '),
            size: [1.0, 0.9, 1.0],
            gridW: 2,
            gridD: 2,
            walkable: false,
            interactSlots: [{ id: 'admire_0', type: 'admire', offset: [0, 0, 0.8], yaw: Math.PI, socialPair: false, emotes: ['✨', '♪'] }],
          });
        }
      } else if (!stuMap.has(safeId) && !stuMap.has(rawKey)) {
        const mr = (sMap && sMap.models && (sMap.models[rawKey] || sMap.models[safeId])) || {};
        stuMap.set(safeId, {
          ...mr,
          modelId: safeId,
          glb: rel,
          glbMb: Number(((Number(f.size) || 0) / 1048576).toFixed(3)),
          animationsCount: mr.animationsCount || 0,
          hasMouthAtlas: mr.hasMouthAtlas !== false,
          nameCn: mr.nameCn || stem.replace(/_/g, ' '),
          nameEn: mr.nameEn || stem.replace(/_/g, ' '),
        });
      }
    }

    return {
      students: [...stuMap.values()],
      furniture: [...furnMap.values()],
      byMmtId: (sMap && sMap.byMmtId) || {},
      byNameCn: (sMap && sMap.byNameCn) || {},
      interactions: inter ? { charSidecars: inter.charSidecars || {}, pairs: inter.pairs || [] } : null,
    };
  }

  registerLocalBlobModel(kind, file, onBeforeDisposeTemplate = null) {
    if (!file || !file.name) return null;
    const rawStem = file.name.replace(/\.glb$/i, '');
    const id = makeSlug(rawStem);
    const displayLabel = rawStem.replace(/_/g, ' ');
    const blobUrl = URL.createObjectURL(file);
    if (kind === 'furniture') {
      const prev = this.localBlobFurniture.get(id);
      if (prev && prev.file && prev.file.startsWith('blob:')) {
        try { URL.revokeObjectURL(prev.file); } catch {}
      }
      const prevTpl = this.furnitureTemplates.get(id);
      if (prevTpl && prevTpl.wrapper) {
        if (typeof onBeforeDisposeTemplate === 'function') {
          try { onBeforeDisposeTemplate(id); } catch {}
        }
        disposeObject3D(prevTpl.wrapper);
      }
      this.furnitureTemplates.delete(id);
      const entry = {
        id,
        file: blobUrl,
        source: 'local-blob',
        bytes: file.size || 0,
        theme: 'custom',
        themeCn: '本地导入',
        category: 'decor',
        categoryCn: '本地家具',
        name: displayLabel,
        size: [1.0, 0.9, 1.0],
        gridW: 2,
        gridD: 2,
        walkable: false,
        interactSlots: [{ id: 'admire_0', type: 'admire', offset: [0, 0, 0.8], yaw: Math.PI, socialPair: false, emotes: ['✨', '♪'] }],
      };
      this.localBlobFurniture.set(id, entry);
      return entry;
    }
    const prev = this.localBlobStudents.get(id);
    if (prev && prev.glb && prev.glb.startsWith('blob:')) {
      try { URL.revokeObjectURL(prev.glb); } catch {}
    }
    const entry = {
      modelId: id,
      glb: blobUrl,
      source: 'local-blob',
      glbMb: Number(((file.size || 0) / 1048576).toFixed(3)),
      animationsCount: 0,
      hasMouthAtlas: true,
      nameCn: displayLabel,
      nameEn: displayLabel,
    };
    this.localBlobStudents.set(id, entry);
    return entry;
  }

  revokeAllLocalBlobs() {
    for (const f of this.localBlobFurniture.values()) {
      if (f && f.file && f.file.startsWith('blob:')) {
        try { URL.revokeObjectURL(f.file); } catch {}
      }
    }
    for (const s of this.localBlobStudents.values()) {
      if (s && s.glb && s.glb.startsWith('blob:')) {
        try { URL.revokeObjectURL(s.glb); } catch {}
      }
    }
  }

  getAllStudents() {
    const merged = new Map(this.starterStudents);
    for (const [k, v] of this.externalStudents.entries()) merged.set(k, v);
    for (const [k, v] of this.localBlobStudents.entries()) merged.set(k, v);
    return [...merged.values()];
  }

  getStudentMeta(modelId) {
    return this.localBlobStudents.get(modelId) || this.externalStudents.get(modelId) || this.starterStudents.get(modelId) || null;
  }

  getAllFurniture() {
    const merged = new Map(this.starterFurniture);
    for (const [k, v] of this.externalFurniture.entries()) merged.set(k, v);
    for (const [k, v] of this.localBlobFurniture.entries()) merged.set(k, v);
    return [...merged.values()];
  }

  getFurnitureMeta(furnId) {
    return this.localBlobFurniture.get(furnId) || this.externalFurniture.get(furnId) || this.starterFurniture.get(furnId) || null;
  }

  resolveModelForMmtStudent(mmtStudent, customBindings = {}) {
    if (!mmtStudent) return null;
    const all = this.getAllStudents();
    const byId = new Map(all.map((s) => [s.modelId, s]));

    // 1. User explicit binding
    const key1 = String(mmtStudent.id ?? '');
    const key2 = String(mmtStudent.studentId ?? '');
    const bound = customBindings[key1] || customBindings[key2];
    if (bound && byId.has(bound)) return byId.get(bound);

    // 2. Match by CN name + skin (e.g. "小鸟游星野（泳装）")
    const rawCn = String(mmtStudent.nameCn || mmtStudent.name || '').replace(/\s+/g, '');
    if (rawCn) {
      if (this.studentMapByNameCn[rawCn] && byId.has(this.studentMapByNameCn[rawCn])) {
        return byId.get(this.studentMapByNameCn[rawCn]);
      }
      const norm = (s) => String(s || '').replace(/\s+/g, '');
      const exact = all.find((s) => norm(s.nameCn) === rawCn || norm(s.nameTw) === rawCn || norm(s.nameJp) === rawCn);
      if (exact) return exact;
    }

    // 3. Match by mmtStudentId
    const baseNumId = String(mmtStudent.studentId || mmtStudent.id || '').split('_')[0];
    const ids = this.studentMapByMmtId[baseNumId];
    if (Array.isArray(ids) && ids.length) {
      for (const mid of ids) {
        if (byId.has(mid)) return byId.get(mid);
      }
    }
    return null;
  }

  async loadGlbFromRel(source, relPath) {
    if (source === 'local-blob') {
      return await loader.loadAsync(relPath);
    }
    if (source === 'starter') {
      const url = `./${relPath.replace(/^\/+/, '')}`;
      return await loader.loadAsync(url);
    }
    if (this.packStatus.transport === 'fs-handle') {
      const res = await requestParentFsFile(relPath, false);
      return await loader.parseAsync(res.buffer, '');
    }
    const base = this.packStatus.packBaseUrl.replace(/\/+$/, '');
    return await loader.loadAsync(`${base}/${relPath.replace(/^\/+/, '')}`);
  }

  async loadStudentGltf(modelId) {
    const meta = this.getStudentMeta(modelId);
    if (!meta) throw new Error('Unknown student model: ' + modelId);
    const gltf = await this.loadGlbFromRel(meta.source, meta.glb);
    if (!this._liveRigCache && Array.isArray(gltf.animations) && gltf.animations.length > 0) {
      let mouthTex = null;
      const templateRestMap = new Map();
      gltf.scene.traverse((obj) => {
        if (obj.name && !templateRestMap.has(obj.name)) {
          templateRestMap.set(obj.name, {
            pos: obj.position.clone(),
            quat: obj.quaternion.clone(),
          });
        }
        if (!mouthTex && obj.isMesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && /_Mouth$/i.test(m.name || '') && m.map) {
              mouthTex = m.map;
              break;
            }
          }
        }
      });
      if (mouthTex && templateRestMap.size > 0) {
        const picked = pickCafeClips(gltf.animations);
        const byName = new Map(gltf.animations.map((c) => [c.name, c]));
        if (byName.get(picked.idle)) {
          this._liveRigCache = {
            mouthTexture: mouthTex.clone(),
            templateRestMap,
            clips: {
              idle: byName.get(picked.idle) || null,
              walk: byName.get(picked.walk) || null,
              reaction: byName.get(picked.reaction) || null,
            },
            baExpr: gltf.parser?.json?.extras?.ba_expressions || null,
          };
        }
      }
    }
    return { meta, gltf };
  }

  async loadFurnitureTemplate(furnId) {
    if (this.furnitureTemplates.has(furnId)) {
      return this.furnitureTemplates.get(furnId);
    }
    if (this.pendingFurnitureLoads.has(furnId)) {
      return await this.pendingFurnitureLoads.get(furnId);
    }
    const loadGen = this._packGen || 0;
    const promise = (async () => {
      const meta = this.getFurnitureMeta(furnId);
      if (!meta) throw new Error('Unknown furniture: ' + furnId);
      let gltf = null;
      let root = null;
      if (meta.procedural && !meta.file) {
        root = createProceduralFurniture(meta.procedural);
      } else {
        gltf = await this.loadGlbFromRel(meta.source, meta.file);
        root = gltf.scene;
      }
      if (meta.source === 'external' && (this._packGen || 0) !== loadGen) {
        if (root) disposeObject3D(root);
        throw new Error('External pack changed during furniture load: ' + furnId);
      }
      root.updateMatrixWorld(true);

      // Filter stray duplicate roots far from origin
      if (root.children.length > 1) {
        const origins = [];
        for (const ch of root.children) {
          const b = new THREE.Box3().setFromObject(ch);
          const c = b.getCenter(new THREE.Vector3());
          origins.push({ ch, dist: Math.hypot(c.x, c.z) });
        }
        const minDist = Math.min(...origins.map((o) => o.dist));
        if (minDist < 1.2) {
          for (const o of origins) {
            if (o.dist > 2.4) o.ch.visible = false;
          }
        }
      }

      const skinnedBaseNames = new Set();
      root.traverse((obj) => {
        if (!obj.isSkinnedMesh) return;
        const n = (obj.name || '').toLowerCase();
        if (n) {
          skinnedBaseNames.add(n);
          skinnedBaseNames.add(n.replace(/_([1-9])$/, ''));
        }
      });

      const isRug = !!meta.walkable || meta.category === 'carpet';
      root.traverse((obj) => {
        if (!obj.isMesh) return;
        if (obj.isSkinnedMesh) obj.frustumCulled = false;
        const nm = (obj.name || '').toLowerCase();
        if (!obj.isSkinnedMesh && skinnedBaseNames.size > 0) {
          const nmBase = nm.replace(/_([1-9])$/, '');
          if (skinnedBaseNames.has(nm) || skinnedBaseNames.has(nmBase)) {
            obj.visible = false;
            return;
          }
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const hasPlaceholder = nm.startsWith('fx_')
          || nm.includes('water_wave')
          || nm === 'plane001'
          || nm === 'cone001'
          || mats.some((m) => m && ((m.name === 'Lit' && !m.map) || m.name.startsWith('FX_MAT_')));
        if (hasPlaceholder) {
          obj.visible = false;
          return;
        }
        obj.castShadow = !isRug;
        obj.receiveShadow = true;
        for (const m of mats) {
          if (!m) continue;
          if (isRug) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = -1;
          }
        }
      });

      // Compute visible Box3 for true grounding & interaction slot distance calibration
      root.updateMatrixWorld(true);
      const visBox = new THREE.Box3();
      root.traverse((obj) => {
        if (!obj.isMesh || !obj.visible) return;
        let cur = obj;
        let vis = true;
        while (cur) {
          if (!cur.visible) { vis = false; break; }
          cur = cur.parent;
        }
        if (vis) visBox.expandByObject(obj);
      });

      const wrapper = new THREE.Group();
      const center = visBox.isEmpty() ? new THREE.Vector3() : visBox.getCenter(new THREE.Vector3());
      const minY = visBox.isEmpty() ? 0 : visBox.min.y;
      const rootOffset = new THREE.Vector3(-center.x, -minY + (isRug ? 0.006 : 0), -center.z);
      root.position.copy(rootOffset);
      wrapper.add(root);
      wrapper.userData.rootOffset = rootOffset;

      // Update live runtime dimensions & calibrate slot distances cleanly outside mesh bbox
      if (!visBox.isEmpty()) {
        const sz = visBox.getSize(new THREE.Vector3());
        const rw = Math.max(0.35, Math.min(4.0, sz.x));
        const rh = Math.max(0.05, Math.min(3.5, sz.y));
        const rd = Math.max(0.35, Math.min(4.0, sz.z));
        meta.runtimeSize = [rw, rh, rd];
        // ceil-ish rounding so the grid footprint always covers the visible mesh (no furniture clipping)
        meta.gridW = Math.max(1, Math.min(8, Math.ceil(rw / 0.5 - 0.15) || 1));
        meta.gridD = Math.max(1, Math.min(8, Math.ceil(rd / 0.5 - 0.15) || 1));
        if (Array.isArray(meta.interactSlots)) {
          const halfW = rw * 0.5;
          const halfD = rd * 0.5;
          for (const sl of meta.interactSlots) {
            if (!sl || !Array.isArray(sl.offset)) continue;
            if (sl.type === 'gather') continue;
            if (Math.abs(sl.offset[2]) > 0.05) {
              const zSign = sl.offset[2] >= 0 ? 1 : -1;
              sl.offset[2] = zSign * Number((halfD + 0.34).toFixed(3));
            } else if (Math.abs(sl.offset[0]) > 0.05) {
              const xSign = sl.offset[0] >= 0 ? 1 : -1;
              sl.offset[0] = xSign * Number((halfW + 0.34).toFixed(3));
            }
          }
        }
      }

      const anims = (gltf && gltf.animations) || [];
      const idleClip = meta.idleClip
        || (anims.find((a) => /_idle$/i.test(a.name))?.name)
        || null;

      let hasSkinnedMesh = false;
      wrapper.traverse((o) => { if (o.isSkinnedMesh) hasSkinnedMesh = true; });

      const tpl = {
        id: furnId,
        wrapper,
        hasSkinnedMesh,
        rootOffset: rootOffset.clone(),
        meta,
        animations: anims,
        idleClipName: idleClip,
      };
      this.furnitureTemplates.set(furnId, tpl);
      return tpl;
    })();

    this.pendingFurnitureLoads.set(furnId, promise);
    try {
      return await promise;
    } finally {
      this.pendingFurnitureLoads.delete(furnId);
    }
  }

  cloneFurnitureInstance(tpl) {
    return tpl.hasSkinnedMesh ? SkeletonUtils.clone(tpl.wrapper) : tpl.wrapper.clone(true);
  }

  disposeAll() {
    this.revokeAllLocalBlobs();
    for (const tpl of this.furnitureTemplates.values()) {
      if (tpl && tpl.wrapper) disposeObject3D(tpl.wrapper);
    }
    this.furnitureTemplates.clear();
    for (const sidecar of this.sidecarCache.values()) {
      if (sidecar && sidecar.clipsByName) sidecar.clipsByName.clear();
    }
    this.sidecarCache.clear();
    if (this._liveRigCache && this._liveRigCache.mouthTexture) {
      try { this._liveRigCache.mouthTexture.dispose(); } catch {}
    }
    this._liveRigCache = null;
    if (this._procMouthTex) {
      try { this._procMouthTex.dispose(); } catch {}
      this._procMouthTex = null;
    }
  }
}

export function disposeObject3D(root) {
  if (!root) return;
  const seenGeom = new Set();
  const seenSkel = new Set();
  const seenTex = new Set();
  const seenMat = new Set();
  root.traverse((obj) => {
    if (obj.userData && obj.userData.isHitProxy) return;
    if (obj.geometry && !seenGeom.has(obj.geometry) && typeof obj.geometry.dispose === 'function') {
      seenGeom.add(obj.geometry);
      try { obj.geometry.dispose(); } catch {}
    }
    if (obj.isSkinnedMesh && obj.skeleton && !seenSkel.has(obj.skeleton) && typeof obj.skeleton.dispose === 'function') {
      seenSkel.add(obj.skeleton);
      try { obj.skeleton.dispose(); } catch {}
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || seenMat.has(m)) continue;
      seenMat.add(m);
      for (const k of Object.keys(m)) {
        const val = m[k];
        if (val && val.isTexture && !seenTex.has(val)) {
          seenTex.add(val);
          try { val.dispose(); } catch {}
        }
      }
      try { m.dispose(); } catch {}
    }
  });
}

export function pickCafeClips(animations) {
  const names = (animations || []).map((c) => c.name);
  const findClip = (pats) => {
    for (const p of pats) {
      const hit = names.find((n) => p.test(n));
      if (hit) return hit;
    }
    return names[0] || '';
  };
  return {
    idle: findClip([/_Cafe_Idle$/i, /Cafe_Idle/i, /_Formation_Idle$/i, /_Idle$/i, /Idle/i]),
    walk: findClip([/_Cafe_Walk$/i, /Cafe_Walk/i, /_Move_Ing$/i, /_Walk$/i, /Walk|Run/i]),
    reaction: findClip([/_Cafe_Reaction$/i, /Cafe_Reaction/i, /_Victory_Start$/i, /Reaction|Victory/i]),
    names,
  };
}

/**
 * Runtime self-healing for legacy static BA student GLBs whose *_EyeMouth primitive
 * still contains the 32 mouth triangles mapped to the blank UV[0..0.26, 0..0.26] corner.
 * Splits those mouth triangles into a sibling *_Mouth mesh bound to the same skeleton
 * with an independent Character_Mouth texture instance.
 */
export function repairStaticEyeMouth(targetRoot, sharedMouthTexture, defaultTile = 401) {
  if (!targetRoot || !sharedMouthTexture || !sharedMouthTexture.image) return { repaired: false };

  let alreadyHasMouth = false;
  const candidates = [];
  targetRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m && /_Mouth$/i.test(m.name || '') && m.map) {
        alreadyHasMouth = true;
      }
    }
    if (!Array.isArray(obj.material)) {
      const mat = obj.material;
      if (mat && /_EyeMouth$/i.test(mat.name || '') && !/_Mouth$/i.test(mat.name || '')) {
        candidates.push({ obj, mat });
      }
    }
  });
  if (alreadyHasMouth || candidates.length === 0) return { repaired: false };

  for (const { obj: eyeMesh, mat: origMat } of candidates) {
    const geom = eyeMesh.geometry;
    const uvAttr = geom.getAttribute('uv');
    const posAttr = geom.getAttribute('position');
    if (!uvAttr || !posAttr) continue;

    const indexAttr = geom.getIndex();
    const srcIndices = indexAttr ? indexAttr.array : null;
    const triVertexCount = srcIndices ? srcIndices.length : posAttr.count;
    const isMouthVert = (vi) => uvAttr.getX(vi) < 0.26 && (1.0 - uvAttr.getY(vi)) < 0.26;

    const eyeIndices = [];
    const mouthIndices = [];
    for (let i = 0; i + 2 < triVertexCount; i += 3) {
      const i0 = srcIndices ? srcIndices[i] : i;
      const i1 = srcIndices ? srcIndices[i + 1] : i + 1;
      const i2 = srcIndices ? srcIndices[i + 2] : i + 2;
      if (isMouthVert(i0) && isMouthVert(i1) && isMouthVert(i2)) {
        mouthIndices.push(i0, i1, i2);
      } else {
        eyeIndices.push(i0, i1, i2);
      }
    }
    if (mouthIndices.length === 0) continue;

    if (eyeIndices.length > 0) {
      const eyeGeom = geom.clone();
      eyeGeom.setIndex(eyeIndices);
      eyeGeom.clearGroups();
      eyeMesh.geometry = eyeGeom;
    } else {
      eyeMesh.visible = false;
    }

    const mouthGeom = geom.clone();
    mouthGeom.setIndex(mouthIndices);
    mouthGeom.clearGroups();

    const mouthUvArr = new Float32Array(uvAttr.array);
    if (eyeMesh.geometry !== geom) {
      geom.dispose();
    }
    const row0 = Math.floor(defaultTile / 100);
    const col0 = defaultTile % 100;
    const offX = col0 / 8;
    const offY = row0 / 8;
    const uniqueMouthVerts = new Set(mouthIndices);
    for (const vi of uniqueMouthVerts) {
      const u0 = uvAttr.getX(vi);
      const v0 = uvAttr.getY(vi);
      const vUnity = 1.0 - v0;
      mouthUvArr[vi * 2] = u0 * 0.5 + offX;
      mouthUvArr[vi * 2 + 1] = 1.0 - (vUnity * 0.5 + offY);
    }
    mouthGeom.setAttribute('uv', new THREE.BufferAttribute(mouthUvArr, 2));

    const mouthTex = new THREE.Texture(sharedMouthTexture.image);
    mouthTex.colorSpace = THREE.SRGBColorSpace;
    mouthTex.flipY = false;
    mouthTex.wrapS = THREE.RepeatWrapping;
    mouthTex.wrapT = THREE.RepeatWrapping;
    mouthTex.offset.set(0, 0);
    mouthTex.needsUpdate = true;

    const mouthMat = new THREE.MeshStandardMaterial({
      name: `${origMat.name || 'EyeMouth'}_Mouth`,
      map: mouthTex,
      transparent: true,
      depthWrite: false,
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    let mouthMesh;
    if (eyeMesh.isSkinnedMesh && eyeMesh.skeleton) {
      mouthMesh = new THREE.SkinnedMesh(mouthGeom, mouthMat);
      mouthMesh.bind(eyeMesh.skeleton, eyeMesh.bindMatrix.clone());
    } else {
      mouthMesh = new THREE.Mesh(mouthGeom, mouthMat);
    }
    mouthMesh.name = `${eyeMesh.name || 'EyeMouth'}_Mouth`;
    mouthMesh.position.copy(eyeMesh.position);
    mouthMesh.quaternion.copy(eyeMesh.quaternion);
    mouthMesh.scale.copy(eyeMesh.scale);
    mouthMesh.castShadow = false;
    mouthMesh.receiveShadow = true;
    mouthMesh.frustumCulled = false;
    mouthMesh.renderOrder = 1;
    (eyeMesh.parent || targetRoot).add(mouthMesh);

    return {
      repaired: true,
      mouthMatName: mouthMat.name,
      mouthMap: mouthTex,
      mouthMesh,
      defaultTile,
    };
  }
  return { repaired: false };
}

export function createProceduralFurniture(kind) {
  const grp = new THREE.Group();
  grp.name = `Procedural_${kind || 'decor'}`;
  const addBox = (w, h, d, color, x, y, z, opts = {}) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.65,
      metalness: opts.metalness ?? 0.05,
      transparent: !!opts.transparent,
      opacity: opts.opacity ?? 1,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    if (opts.ry) mesh.rotation.y = opts.ry;
    mesh.castShadow = !opts.noShadow;
    mesh.receiveShadow = true;
    grp.add(mesh);
    return mesh;
  };
  const addCyl = (rt, rb, h, seg, color, x, y, z, opts = {}) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.55,
      metalness: opts.metalness ?? 0.05,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    grp.add(mesh);
    return mesh;
  };

  if (kind === 'sofa') {
    for (const lx of [-0.42, 0.42]) {
      for (const lz of [-0.24, 0.24]) addCyl(0.035, 0.025, 0.12, 10, '#8d6e63', lx, 0.06, lz);
    }
    addBox(1.02, 0.22, 0.64, '#5b9bd5', 0, 0.22, 0);
    addBox(0.92, 0.08, 0.54, '#e0f2fe', 0, 0.36, 0.03);
    addBox(1.02, 0.48, 0.15, '#4a88c7', 0, 0.48, -0.24);
    addBox(0.13, 0.34, 0.64, '#4a88c7', -0.45, 0.39, 0);
    addBox(0.13, 0.34, 0.64, '#4a88c7', 0.45, 0.39, 0);
    addBox(0.24, 0.22, 0.1, '#fda4af', -0.24, 0.47, -0.1, { ry: 0.22 });
    addBox(0.24, 0.22, 0.1, '#fde047', 0.24, 0.47, -0.1, { ry: -0.22 });
    return grp;
  }

  if (kind === 'table') {
    for (const lx of [-0.56, 0.56]) {
      for (const lz of [-0.34, 0.34]) addBox(0.08, 0.52, 0.08, '#c69c72', lx, 0.26, lz);
    }
    addBox(1.38, 0.07, 0.9, '#fff7ed', 0, 0.54, 0, { roughness: 0.45 });
    addBox(0.56, 0.015, 0.56, '#bae6fd', 0, 0.582, 0, { ry: Math.PI / 4, noShadow: true });
    addCyl(0.055, 0.045, 0.12, 12, '#ffffff', 0.0, 0.65, 0.0);
    addCyl(0.08, 0.015, 0.08, 10, '#f472b6', 0.0, 0.74, 0.0);
    addCyl(0.05, 0.04, 0.08, 12, '#fef3c7', -0.22, 0.63, 0.14);
    addCyl(0.05, 0.04, 0.08, 12, '#dbeafe', 0.22, 0.63, -0.14);
    return grp;
  }

  // Showcase display cabinet with pastries
  addBox(0.98, 0.32, 0.64, '#f5d0a9', 0, 0.16, 0);
  addBox(0.94, 0.58, 0.6, '#bae6fd', 0, 0.61, 0, { transparent: true, opacity: 0.36, roughness: 0.18, noShadow: true });
  for (const px of [-0.46, 0.46]) {
    for (const pz of [-0.29, 0.29]) addBox(0.04, 0.62, 0.04, '#e2e8f0', px, 0.61, pz);
  }
  addBox(1.0, 0.06, 0.66, '#f5d0a9', 0, 0.93, 0);
  addBox(0.86, 0.03, 0.52, '#ffffff', 0, 0.48, 0);
  addBox(0.86, 0.03, 0.52, '#ffffff', 0, 0.72, 0);
  addCyl(0.07, 0.05, 0.09, 10, '#f472b6', -0.22, 0.54, 0.05);
  addCyl(0.07, 0.05, 0.09, 10, '#fcd34d', 0.0, 0.54, -0.05);
  addCyl(0.07, 0.05, 0.09, 10, '#93c5fd', 0.24, 0.54, 0.05);
  addCyl(0.08, 0.08, 0.08, 12, '#fda4af', -0.16, 0.78, 0);
  addCyl(0.08, 0.08, 0.08, 12, '#a7f3d0', 0.16, 0.78, 0);
  return grp;
}

/**
 * Procedural 8x8 anime mouth atlas (CanvasTexture, flipY = false) with zero copyrighted files.
 */
export function createProceduralMouthTexture() {
  const size = 512;
  const cell = size / 8;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const drawTile = (row, col, shape) => {
    const x0 = col * cell;
    const y0 = (7 - row) * cell;
    const cx = x0 + cell * 0.5;
    const cy = y0 + cell * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 2, y0 + 2, cell - 4, cell - 4);
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#5c2d38';
    ctx.lineWidth = 3.2;

    if (shape === 'laugh') {
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy - 5);
      ctx.lineTo(cx + 14, cy - 5);
      ctx.quadraticCurveTo(cx + 12, cy + 12, cx, cy + 12);
      ctx.quadraticCurveTo(cx - 12, cy + 12, cx - 14, cy - 5);
      ctx.closePath();
      ctx.fillStyle = '#d96b7e';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy + 7, 8, 3.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#fca5a5';
      ctx.fill();
    } else if (shape === 'open') {
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1, 10, 8, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#d96b7e';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy + 5, 6, 3, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#fca5a5';
      ctx.fill();
    } else if (shape === 'o') {
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1, 6.5, 7.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#d96b7e';
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'cat') {
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy);
      ctx.quadraticCurveTo(cx - 6, cy + 6, cx, cy);
      ctx.quadraticCurveTo(cx + 6, cy + 6, cx + 12, cy);
      ctx.stroke();
    } else if (shape === 'smile') {
      ctx.beginPath();
      ctx.arc(cx, cy - 5, 11, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy + 1);
      ctx.quadraticCurveTo(cx, cy + 3, cx + 8, cy + 1);
      ctx.stroke();
    }
    ctx.restore();
  };

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const tile = r * 100 + c;
      if (tile === 706 || tile === 700 || tile === 603) drawTile(r, c, 'laugh');
      else if (tile === 604 || tile === 500 || tile === 502) drawTile(r, c, 'open');
      else if (tile === 404 || tile === 704) drawTile(r, c, 'o');
      else if (tile === 506) drawTile(r, c, 'cat');
      else if (tile === 300 || tile === 402 || tile === 401) drawTile(r, c, 'smile');
      else drawTile(r, c, 'neutral');
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build 100% procedural Idle / Walk / Reaction Bip001 clips using rest-pose post-multiplied
 * local joint axes so static Bip001 models animate naturally with zero external IP files.
 */
export function buildProceduralCafeClips(targetRoot) {
  if (!targetRoot) return null;
  const nodeMap = new Map();
  targetRoot.traverse((o) => {
    if (o.name && !nodeMap.has(o.name)) nodeMap.set(o.name, o);
  });
  const getBone = (...names) => names.map((n) => nodeMap.get(n)).find(Boolean) || null;
  const pelvis = getBone('Bip001_Pelvis', 'Bip001 Pelvis');
  const spine = getBone('Bip001_Spine', 'Bip001 Spine');
  if (!pelvis || !spine) return null;

  const rootBone = getBone('Bip001');
  const spine1 = getBone('Bip001_Spine1', 'Bip001 Spine1');
  const head = getBone('Bip001_Head', 'Bip001 Head');
  const lUpper = getBone('Bip001_L_UpperArm', 'Bip001 L UpperArm');
  const lFore = getBone('Bip001_L_Forearm', 'Bip001 L Forearm');
  const rUpper = getBone('Bip001_R_UpperArm', 'Bip001 R UpperArm');
  const rFore = getBone('Bip001_R_Forearm', 'Bip001 R Forearm');
  const lThigh = getBone('Bip001_L_Thigh', 'Bip001 L Thigh');
  const lCalf = getBone('Bip001_L_Calf', 'Bip001 L Calf');
  const rThigh = getBone('Bip001_R_Thigh', 'Bip001 R Thigh');
  const rCalf = getBone('Bip001_R_Calf', 'Bip001 R Calf');

  const d2r = Math.PI / 180;
  const axArmLDown = new THREE.Vector3(0.84, 0.52, -0.14).normalize();
  const axArmRDown = new THREE.Vector3(-0.85, -0.51, -0.12).normalize();
  const axZNeg = new THREE.Vector3(0, 0, -1);
  const axZPos = new THREE.Vector3(0, 0, 1);
  const axNod = new THREE.Vector3(0.73, -0.13, 0.67).normalize();
  const axSpine = new THREE.Vector3(0, 1, 0);

  const qSeqTrack = (bone, times, fnQuatAt) => {
    if (!bone) return null;
    const base = bone.quaternion.clone();
    const vals = new Float32Array(times.length * 4);
    for (let i = 0; i < times.length; i++) {
      const q = fnQuatAt(base, i, times[i]);
      vals[i * 4] = q.x; vals[i * 4 + 1] = q.y; vals[i * 4 + 2] = q.z; vals[i * 4 + 3] = q.w;
    }
    return new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, new Float32Array(times), vals);
  };
  const bobTrack = (bone, times, dys) => {
    if (!bone) return null;
    const vals = new Float32Array(times.length * 3);
    for (let i = 0; i < times.length; i++) {
      vals[i * 3] = bone.position.x;
      vals[i * 3 + 1] = bone.position.y + dys[i];
      vals[i * 3 + 2] = bone.position.z;
    }
    return new THREE.VectorKeyframeTrack(`${bone.name}.position`, new Float32Array(times), vals);
  };
  const qRot = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, deg * d2r);
  const makeClip = (name, dur, maybeTracks) => new THREE.AnimationClip(name, dur, maybeTracks.filter(Boolean));

  const tIdle = [0, 0.5, 1.0, 1.5, 2.0];
  const idleArmDown = [72, 74, 72, 70, 72];
  const idleClip = makeClip('__shared_Cafe_Idle', 2.0, [
    qSeqTrack(lUpper, tIdle, (b, i) => b.clone().multiply(qRot(axArmLDown, idleArmDown[i]))),
    qSeqTrack(rUpper, tIdle, (b, i) => b.clone().multiply(qRot(axArmRDown, idleArmDown[i]))),
    qSeqTrack(lFore, tIdle, (b) => b.clone().multiply(qRot(axZNeg, 18))),
    qSeqTrack(rFore, tIdle, (b) => b.clone().multiply(qRot(axZNeg, 18))),
    qSeqTrack(spine, tIdle, (b, i) => b.clone().multiply(qRot(axSpine, [0, 2, 0, -2, 0][i]))),
    qSeqTrack(head, tIdle, (b, i) => b.clone().multiply(qRot(axNod, [0, 3, 1, -2, 0][i]))),
    bobTrack(rootBone, tIdle, [0, 0.008, 0.014, 0.006, 0]),
  ]);

  const tWalk = [0, 0.24, 0.48, 0.72, 0.96];
  const walkSwing = [24, 0, -24, 0, 24];
  const walkClip = makeClip('__shared_Cafe_Walk', 0.96, [
    qSeqTrack(lUpper, tWalk, (b, i) => b.clone().multiply(qRot(axArmLDown, 74)).multiply(qRot(axZPos, walkSwing[i]))),
    qSeqTrack(rUpper, tWalk, (b, i) => b.clone().multiply(qRot(axArmRDown, 74)).multiply(qRot(axZNeg, walkSwing[i]))),
    qSeqTrack(lFore, tWalk, (b) => b.clone().multiply(qRot(axZNeg, 24))),
    qSeqTrack(rFore, tWalk, (b) => b.clone().multiply(qRot(axZNeg, 24))),
    qSeqTrack(lThigh, tWalk, (b, i) => b.clone().multiply(qRot(axZNeg, walkSwing[i]))),
    qSeqTrack(rThigh, tWalk, (b, i) => b.clone().multiply(qRot(axZPos, walkSwing[i]))),
    qSeqTrack(lCalf, tWalk, (b, i) => b.clone().multiply(qRot(axZNeg, [6, 26, 8, 4, 6][i]))),
    qSeqTrack(rCalf, tWalk, (b, i) => b.clone().multiply(qRot(axZNeg, [8, 4, 6, 26, 8][i]))),
    bobTrack(rootBone, tWalk, [0, 0.022, 0, 0.022, 0]),
  ]);

  const tReact = [0, 0.35, 0.75, 1.25, 1.8];
  const reactClip = makeClip('__shared_Cafe_Reaction', 1.8, [
    qSeqTrack(lUpper, tReact, (b, i) => b.clone().multiply(qRot(axArmLDown, [72, 48, 56, 48, 72][i]))),
    qSeqTrack(rUpper, tReact, (b, i) => b.clone().multiply(qRot(axArmRDown, [72, 48, 56, 48, 72][i]))),
    qSeqTrack(lFore, tReact, (b, i) => b.clone().multiply(qRot(axZNeg, [18, 36, 28, 36, 18][i]))),
    qSeqTrack(rFore, tReact, (b, i) => b.clone().multiply(qRot(axZNeg, [18, 36, 28, 36, 18][i]))),
    qSeqTrack(spine1, tReact, (b, i) => b.clone().multiply(qRot(axNod, [0, 8, -4, 6, 0][i]))),
    qSeqTrack(head, tReact, (b, i) => b.clone().multiply(qRot(axNod, [0, 12, -6, 9, 0][i]))),
    bobTrack(rootBone, tReact, [0, 0.045, 0.015, 0.04, 0]),
  ]);

  return {
    clips: [idleClip, walkClip, reactClip],
    mouthEventsByClip: {
      __shared_Cafe_Idle: [{ time: 0.0, tile: 401 }],
      __shared_Cafe_Walk: [{ time: 0.0, tile: 300 }],
      __shared_Cafe_Reaction: [{ time: 0.0, tile: 706 }, { time: 0.9, tile: 604 }],
    },
  };
}

/**
 * Retarget shared BA Bip001 Cafe Idle / Walk / Reaction clips onto static student GLBs
 * that share compatible Bip001 rest poses, falling back to procedural Bip001 clips
 * when no external live rig is cached.
 */
export function retargetSharedCafeClips(targetRoot, sharedFallback) {
  if (!targetRoot) return null;
  if (!sharedFallback?.templateRestMap || !sharedFallback?.clips) {
    return buildProceduralCafeClips(targetRoot);
  }

  const targetNodeMap = new Map();
  targetRoot.traverse((o) => {
    if (o.name && !targetNodeMap.has(o.name)) targetNodeMap.set(o.name, o);
  });

  const hasPelvis = targetNodeMap.has('Bip001_Pelvis') || targetNodeMap.has('Bip001 Pelvis');
  const hasSpine = targetNodeMap.has('Bip001_Spine') || targetNodeMap.has('Bip001 Spine');
  if (!hasPelvis || !hasSpine) return null;

  let alignedBipCount = 0;
  for (const [name, targetNode] of targetNodeMap.entries()) {
    if (!/^Bip001($|[\s_])/i.test(name)) continue;
    const tplRest = sharedFallback.templateRestMap.get(name);
    if (!tplRest) continue;
    if (Math.abs(targetNode.quaternion.dot(tplRest.quat)) >= 0.90) {
      alignedBipCount++;
    }
  }
  if (alignedBipCount < 20) return null;

  const skipBoneRe = /(weapon|eye|eyeblow|eyebrow|mouth|hair|skirt|ribbon|tail|ear|cos|icecream|bag|prop)/i;
  const clipSpecs = [
    ['idle', sharedFallback.clips.idle, '__shared_Cafe_Idle'],
    ['walk', sharedFallback.clips.walk, '__shared_Cafe_Walk'],
    ['reaction', sharedFallback.clips.reaction, '__shared_Cafe_Reaction'],
  ];

  const synthesized = [];
  const mouthEventsByClip = {};

  for (const [, tplClip, outName] of clipSpecs) {
    if (!tplClip || !Array.isArray(tplClip.tracks)) continue;
    const tracks = [];
    for (const tr of tplClip.tracks) {
      const dotIdx = tr.name.lastIndexOf('.');
      if (dotIdx <= 0) continue;
      const nodeName = tr.name.slice(0, dotIdx);
      const prop = tr.name.slice(dotIdx + 1);
      if (!/^Bip001($|[\s_])/i.test(nodeName) || skipBoneRe.test(nodeName)) continue;

      const targetNode = targetNodeMap.get(nodeName);
      const tplRest = sharedFallback.templateRestMap.get(nodeName);
      if (!targetNode || !tplRest) continue;
      if (Math.abs(targetNode.quaternion.dot(tplRest.quat)) < 0.90) continue;

      if (prop === 'quaternion') {
        tracks.push(tr.clone());
      } else if (prop === 'position' && nodeName === 'Bip001') {
        const times = new Float32Array(tr.times);
        const vals = new Float32Array(tr.values.length);
        const dx0 = targetNode.position.x - tplRest.pos.x;
        const dy0 = targetNode.position.y - tplRest.pos.y;
        const dz0 = targetNode.position.z - tplRest.pos.z;
        for (let i = 0; i + 2 < vals.length; i += 3) {
          vals[i] = tr.values[i] + dx0;
          vals[i + 1] = tr.values[i + 1] + dy0;
          vals[i + 2] = tr.values[i + 2] + dz0;
        }
        tracks.push(new THREE.VectorKeyframeTrack(tr.name, times, vals));
      }
    }
    if (tracks.length > 0) {
      synthesized.push(new THREE.AnimationClip(outName, tplClip.duration, tracks));
      mouthEventsByClip[outName] = (sharedFallback.baExpr?.animations?.[tplClip.name]?.mouth_events || []).map((ev) => ({ ...ev }));
    }
  }

  if (synthesized.length === 0) return null;
  return { clips: synthesized, mouthEventsByClip };
}
