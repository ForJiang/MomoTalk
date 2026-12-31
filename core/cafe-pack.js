'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const CAFE_PACK_EXTS = new Set(['.glb', '.gltf', '.bin', '.json', '.png', '.jpg', '.jpeg', '.webp']);
const MAX_PACK_SCAN_CACHE = 8;
const packScanCache = new Map();

function setPackScanCache(key, val) {
  if (packScanCache.has(key)) packScanCache.delete(key);
  packScanCache.set(key, val);
  while (packScanCache.size > MAX_PACK_SCAN_CACHE) {
    const oldest = packScanCache.keys().next().value;
    packScanCache.delete(oldest);
  }
}

const packRealpathCache = new Map();
function invalidateCafePackCache(packDir) {
  if (!packDir) {
    packScanCache.clear();
    packRealpathCache.clear();
    return;
  }
  try {
    const res = path.resolve(packDir);
    packScanCache.delete(res);
    packRealpathCache.delete(packDir);
    packRealpathCache.delete(res);
  } catch {
    packScanCache.clear();
    packRealpathCache.clear();
  }
}

function isDirSync(p) {
  try { return !!p && fs.statSync(p).isDirectory(); } catch { return false; }
}

function isFileSync(p) {
  try { return !!p && fs.statSync(p).isFile(); } catch { return false; }
}

function hasStructuredPackMarkers(dir) {
  if (!isDirSync(dir)) return false;
  if (isFileSync(path.join(dir, 'pack.json'))) return true;
  if (isFileSync(path.join(dir, 'all-animation', 'manifest.json'))) return true;
  if (isFileSync(path.join(dir, 'furniture-catalog.json'))) return true;
  if (isDirSync(path.join(dir, 'all-animation')) && isDirSync(path.join(dir, 'cafe'))) return true;
  return false;
}

function hasAnyGlbRecursive(dir, depth = 0, maxDepth = 2) {
  if (!isDirSync(dir) || depth > maxDepth) return false;
  try {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const nm = ent.name;
      if (nm.startsWith('.') || nm === 'interactions' || nm === 'node_modules') continue;
      if (ent.isFile() && /\.glb$/i.test(nm)) return true;
      if (ent.isDirectory() && depth < maxDepth) {
        if (hasAnyGlbRecursive(path.join(dir, nm), depth + 1, maxDepth)) return true;
      }
    }
  } catch {}
  return false;
}

function isValidCafePackDir(dir) {
  if (!isDirSync(dir)) return false;
  if (hasStructuredPackMarkers(dir)) return true;
  if (isFileSync(path.join(dir, 'custom-models.json'))) return true;
  return hasAnyGlbRecursive(dir, 0, 2);
}

function resolveCandidatePackRoot(selectedDir) {
  if (!isDirSync(selectedDir)) return '';
  if (hasStructuredPackMarkers(selectedDir)) return path.resolve(selectedDir);
  const subV2 = path.join(selectedDir, 'BA', 'models-v2');
  if (hasStructuredPackMarkers(subV2)) return path.resolve(subV2);
  const sub1 = path.join(selectedDir, 'BA', 'models');
  if (hasStructuredPackMarkers(sub1)) return path.resolve(sub1);
  const sub2 = path.join(selectedDir, 'models');
  if (hasStructuredPackMarkers(sub2)) return path.resolve(sub2);
  if (isValidCafePackDir(subV2)) return path.resolve(subV2);
  if (isValidCafePackDir(sub1)) return path.resolve(sub1);
  if (isValidCafePackDir(sub2)) return path.resolve(sub2);
  const baseLower = path.basename(selectedDir).toLowerCase();
  if (['all-animation', 'students', 'cafe', 'furniture', 'interactions'].includes(baseLower)) {
    const parent = path.dirname(selectedDir);
    if (hasStructuredPackMarkers(parent)) return path.resolve(parent);
  }
  return path.resolve(selectedDir);
}

function initPackDirectory(targetDir) {
  const target = path.resolve(targetDir);
  const existedBefore = isValidCafePackDir(target);
  fs.mkdirSync(path.join(target, 'all-animation'), { recursive: true });
  fs.mkdirSync(path.join(target, 'cafe'), { recursive: true });
  const packJson = path.join(target, 'pack.json');
  if (!fs.existsSync(packJson)) {
    fs.writeFileSync(packJson, JSON.stringify({
      version: 1,
      name: 'Blue Archive Cafe External Resource Pack',
      generatedAt: new Date().toISOString(),
      paths: {
        students: 'all-animation',
        studentsManifest: 'all-animation/manifest.json',
        furniture: 'cafe',
        furnitureCatalog: 'furniture-catalog.json',
        studentModelMap: 'student-model-map.json',
        interactions: 'interactions',
      },
      counts: { students: 0, animatedStudents: 0, matchedStudents: 0, furniture: 0 },
    }, null, 2), 'utf8');
  }
  const readmePath = path.join(target, 'README.txt');
  if (!fs.existsSync(readmePath)) {
    fs.writeFileSync(readmePath, [
      'MomoTalk 3D Cafe External Resource Pack Directory (BA/models)',
      '',
      'Directory layout:',
      '  all-animation/<student_id>/<student_id>.glb   (exported animated students)',
      '  cafe/<furniture_id>/<furniture_id>.glb        (textured cafe furniture)',
      '  pack.json / furniture-catalog.json / student-model-map.json',
      '',
      'You can drop additional .glb files here or use the "Import Models" button inside MomoTalk.',
    ].join('\n'), 'utf8');
  }
  invalidateCafePackCache(target);
  return { ok: true, packDir: target, created: !existedBefore };
}

function safeResolvePackFile(packRoot, relUrlPath) {
  if (!packRoot || !relUrlPath) return { ok: false, reason: 'empty' };
  const raw = String(relUrlPath);
  if (raw.includes('\0') || raw.includes('\\')) return { ok: false, reason: 'invalid_chars' };
  let decoded;
  try { decoded = decodeURIComponent(raw); } catch { return { ok: false, reason: 'bad_uri' }; }
  if (decoded.includes('\0') || decoded.includes('\\')) return { ok: false, reason: 'invalid_chars' };
  const stripped = decoded.replace(/^\/+/, '');
  if (!stripped) return { ok: false, reason: 'empty' };
  const parts = stripped.split('/');
  for (const seg of parts) {
    if (!seg || seg === '.' || seg === '..' || seg.includes(':')) {
      return { ok: false, reason: 'traversal' };
    }
  }
  const ext = path.extname(parts[parts.length - 1]).toLowerCase();
  if (!CAFE_PACK_EXTS.has(ext)) return { ok: false, reason: 'ext_not_allowed' };
  let packReal;
  try { packReal = fs.realpathSync(packRoot); } catch { return { ok: false, reason: 'missing_root' }; }
  const packPrefix = packReal.endsWith(path.sep) ? packReal : packReal + path.sep;
  const candidate = path.resolve(packReal, ...parts);
  if (!candidate.startsWith(packPrefix)) return { ok: false, reason: 'escape' };
  if (!fs.existsSync(candidate)) return { ok: false, reason: 'not_found', candidate };
  let candReal;
  try { candReal = fs.realpathSync(candidate); } catch { return { ok: false, reason: 'not_found' }; }
  if (!candReal.startsWith(packPrefix)) return { ok: false, reason: 'symlink_escape' };
  try {
    if (!fs.statSync(candReal).isFile()) return { ok: false, reason: 'not_file' };
  } catch { return { ok: false, reason: 'not_found' }; }
  return { ok: true, filePath: candReal, ext };
}

async function safeResolvePackFileAsync(packRoot, relUrlPath, opts = {}) {
  if (!packRoot || !relUrlPath) return { ok: false, reason: 'empty' };
  const raw = String(relUrlPath);
  if (raw.includes('\0') || raw.includes('\\')) return { ok: false, reason: 'invalid_chars' };
  let decoded;
  if (opts && opts.alreadyDecoded) {
    decoded = raw;
  } else {
    try { decoded = decodeURIComponent(raw); } catch { return { ok: false, reason: 'bad_uri' }; }
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return { ok: false, reason: 'invalid_chars' };
  const stripped = decoded.replace(/^\/+/, '');
  if (!stripped) return { ok: false, reason: 'empty' };
  const parts = stripped.split('/');
  for (const seg of parts) {
    if (!seg || seg === '.' || seg === '..' || seg.includes(':')) {
      return { ok: false, reason: 'traversal' };
    }
  }
  const ext = path.extname(parts[parts.length - 1]).toLowerCase();
  if (!CAFE_PACK_EXTS.has(ext)) return { ok: false, reason: 'ext_not_allowed' };
  let packReal = packRealpathCache.get(packRoot);
  if (!packReal) {
    try {
      packReal = await fsp.realpath(packRoot);
      if (packRealpathCache.size > 16) packRealpathCache.clear();
      packRealpathCache.set(packRoot, packReal);
    } catch {
      return { ok: false, reason: 'missing_root' };
    }
  }
  const packPrefix = packReal.endsWith(path.sep) ? packReal : packReal + path.sep;
  const candidate = path.resolve(packReal, ...parts);
  if (!candidate.startsWith(packPrefix)) return { ok: false, reason: 'escape' };
  let candReal;
  try {
    candReal = await fsp.realpath(candidate);
  } catch (e) {
    return { ok: false, reason: e && e.code === 'ENOENT' ? 'not_found' : 'forbidden', candidate };
  }
  if (!candReal.startsWith(packPrefix)) return { ok: false, reason: 'symlink_escape' };
  try {
    const st = await fsp.stat(candReal);
    if (!st.isFile()) return { ok: false, reason: 'not_file' };
    return { ok: true, filePath: candReal, ext, size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { ok: false, reason: 'not_found' };
  }
}

function makeSafeModelSlug(rawStem) {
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

function looksLikeFurnitureEntry(entry) {
  const target = `${entry.relFile || ''} ${entry.displayName || ''}`.toLowerCase();
  return /(^|\/)(cafe|furniture|furn|prop)\b/.test(target)
    || /(sofa|chair|table|desk|bed|bench|shelf|lamp|carpet|pool|counter|bar|showcase|stage|tubes|furn|furniture|沙发|椅|桌|床|地毯|柜|摆件|家具)/i.test(target);
}

const FINGERPRINT_REL_PATHS = [
  '',
  'pack.json',
  'student-model-map.json',
  'custom-models.json',
  'furniture-catalog.json',
  'all-animation',
  'all-animation/manifest.json',
  'students',
  'cafe',
  'furniture',
  'interactions/index.json',
];

function computeFingerprintSync(packRoot) {
  const parts = [];
  for (const rel of FINGERPRINT_REL_PATHS) {
    const p = rel ? path.join(packRoot, rel) : packRoot;
    try {
      const st = fs.statSync(p);
      parts.push(`${rel}:${Math.trunc(st.mtimeMs)}:${st.size}`);
    } catch {
      parts.push(`${rel}:-`);
    }
  }
  return parts.join('|');
}

async function computeFingerprintAsync(packRoot) {
  const stats = await Promise.all(FINGERPRINT_REL_PATHS.map(async (rel) => {
    const p = rel ? path.join(packRoot, rel) : packRoot;
    try {
      const st = await fsp.stat(p);
      return `${rel}:${Math.trunc(st.mtimeMs)}:${st.size}`;
    } catch {
      return `${rel}:-`;
    }
  }));
  return stats.join('|');
}

function scanSubdirGlbsSync(dirPath, relPrefix, depth = 0, maxDepth = 2, skipDirs = null, knownIds = null) {
  const out = [];
  if (!isDirSync(dirPath) || depth > maxDepth) return out;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    // Hoisted out of loop: eliminates O(N^2) entries.filter() per GLB
    let glbFileCount = 0;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].isFile() && /\.glb$/i.test(entries[i].name)) glbFileCount++;
    }
    const singleGlbInDir = glbFileCount === 1;

    for (const ent of entries) {
      const nm = ent.name;
      if (nm.startsWith('.') || nm === 'interactions' || nm === 'node_modules') continue;
      if (skipDirs && skipDirs.has(nm.toLowerCase())) continue;
      if (depth === 0 && ent.isDirectory() && knownIds && knownIds.has(nm)) continue;
      if (ent.isFile() && /\.glb$/i.test(nm)) {
        const stem = path.basename(nm, path.extname(nm));
        const relFile = relPrefix ? `${relPrefix}/${nm}` : nm;
        const parentFolder = relPrefix ? path.basename(relPrefix) : '';
        const baseId = (depth > 0 && parentFolder && parentFolder !== 'all-animation' && parentFolder !== 'students' && parentFolder !== 'cafe' && parentFolder !== 'furniture')
          ? (stem === parentFolder || singleGlbInDir ? parentFolder : `${parentFolder}_${stem}`)
          : stem;
        out.push({
          id: makeSafeModelSlug(baseId),
          rawId: baseId,
          displayName: stem,
          relFile,
          bytes: fs.statSync(path.join(dirPath, nm)).size,
        });
      } else if (ent.isDirectory() && depth < maxDepth) {
        const nextPrefix = relPrefix ? `${relPrefix}/${nm}` : nm;
        out.push(...scanSubdirGlbsSync(path.join(dirPath, nm), nextPrefix, depth + 1, maxDepth, null, null));
      }
    }
  } catch {}
  return out;
}

async function scanSubdirGlbsAsync(dirPath, relPrefix, depth = 0, maxDepth = 2, skipDirs = null, knownIds = null) {
  const out = [];
  if (depth > maxDepth) return out;
  let entries;
  try {
    entries = (await fsp.readdir(dirPath, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return out;
  }
  let glbFileCount = 0;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].isFile() && /\.glb$/i.test(entries[i].name)) glbFileCount++;
  }
  const singleGlbInDir = glbFileCount === 1;

  const glbFiles = [];
  const subDirs = [];
  for (const ent of entries) {
    const nm = ent.name;
    if (nm.startsWith('.') || nm === 'interactions' || nm === 'node_modules') continue;
    if (skipDirs && skipDirs.has(nm.toLowerCase())) continue;
    if (depth === 0 && ent.isDirectory() && knownIds && knownIds.has(nm)) continue;
    if (ent.isFile() && /\.glb$/i.test(nm)) glbFiles.push(nm);
    else if (ent.isDirectory() && depth < maxDepth) subDirs.push(nm);
  }

  const parentFolder = relPrefix ? path.basename(relPrefix) : '';
  const STAT_BATCH = 16;
  for (let i = 0; i < glbFiles.length; i += STAT_BATCH) {
    const slice = glbFiles.slice(i, i + STAT_BATCH);
    const items = await Promise.all(slice.map(async (nm) => {
      try {
        const st = await fsp.stat(path.join(dirPath, nm));
        const stem = path.basename(nm, path.extname(nm));
        const relFile = relPrefix ? `${relPrefix}/${nm}` : nm;
        const baseId = (depth > 0 && parentFolder && parentFolder !== 'all-animation' && parentFolder !== 'students' && parentFolder !== 'cafe' && parentFolder !== 'furniture')
          ? (stem === parentFolder || singleGlbInDir ? parentFolder : `${parentFolder}_${stem}`)
          : stem;
        return {
          id: makeSafeModelSlug(baseId),
          rawId: baseId,
          displayName: stem,
          relFile,
          bytes: st.size,
        };
      } catch {
        return null;
      }
    }));
    for (const it of items) if (it) out.push(it);
  }

  const DIR_BATCH = 8;
  for (let i = 0; i < subDirs.length; i += DIR_BATCH) {
    const slice = subDirs.slice(i, i + DIR_BATCH);
    const nested = await Promise.all(slice.map((nm) => {
      const nextPrefix = relPrefix ? `${relPrefix}/${nm}` : nm;
      return scanSubdirGlbsAsync(path.join(dirPath, nm), nextPrefix, depth + 1, maxDepth, null, null);
    }));
    for (const sub of nested) out.push(...sub);
  }
  return out;
}

function assembleScanResult({ packJson, studentMap, man, customMeta, cat, interactionsIdx, discoveredAllAnim, discoveredStudents, discoveredCafe, discoveredFurn, discoveredLoose }) {
  const stuById = new Map();
  const hasManifest = !!(man && Array.isArray(man.students));
  if (hasManifest) {
    for (const s of man.students) {
      if (s && s.status === 'ok' && s.id) {
        const mapRec = (studentMap && studentMap.models && studentMap.models[s.id]) || {};
        stuById.set(s.id, {
          ...mapRec,
          modelId: s.id,
          glb: mapRec.glb || ('all-animation/' + s.glb_file),
          glbMb: s.glb_mb || 0,
          animationsCount: s.animations_count || 0,
          hasMouthAtlas: !!s.has_mouth_atlas,
        });
      }
    }
  }

  const addDiscoveredStudent = (extra) => {
    const key = stuById.has(extra.rawId) ? extra.rawId : extra.id;
    if (!stuById.has(key)) {
      const mapRec = (studentMap && studentMap.models && (studentMap.models[extra.rawId] || studentMap.models[key])) || {};
      const pretty = mapRec.nameCn || extra.displayName || key.replace(/_/g, ' ');
      stuById.set(key, {
        ...mapRec,
        modelId: key,
        glb: extra.relFile,
        glbMb: Number((extra.bytes / 1048576).toFixed(3)),
        animationsCount: mapRec.animationsCount || 0,
        hasMouthAtlas: mapRec.hasMouthAtlas !== false,
        nameCn: pretty,
        nameEn: mapRec.nameEn || extra.displayName || key.replace(/_/g, ' '),
      });
    }
  };

  for (const extra of discoveredAllAnim) addDiscoveredStudent(extra);
  for (const extra of discoveredStudents) addDiscoveredStudent(extra);

  for (const cs of ((customMeta && customMeta.students) || [])) {
    if (cs && cs.modelId) {
      stuById.set(cs.modelId, { ...(stuById.get(cs.modelId) || {}), ...cs });
    }
  }

  const furnById = new Map();
  const hasFurnCatalog = !!(cat && Array.isArray(cat.items));
  if (hasFurnCatalog) {
    for (const it of cat.items) {
      if (it && it.id) furnById.set(it.id, it);
    }
  }
  for (const cf of ((customMeta && customMeta.furniture) || [])) {
    if (cf && cf.id) {
      furnById.set(cf.id, { ...(furnById.get(cf.id) || {}), ...cf });
    }
  }

  const addDiscoveredFurniture = (extra) => {
    const key = furnById.has(extra.rawId) ? extra.rawId : extra.id;
    if (!furnById.has(key)) {
      furnById.set(key, {
        id: key,
        file: extra.relFile,
        bytes: extra.bytes,
        theme: key.split('-')[0] || 'custom',
        themeCn: '自定义',
        category: 'decor',
        categoryCn: '摆件',
        name: extra.displayName || key,
        size: [1.0, 0.9, 1.0],
        gridW: 2,
        gridD: 2,
        walkable: false,
        interactSlots: [{ id: 'admire_0', type: 'admire', offset: [0, 0, 0.8], yaw: Math.PI, socialPair: false, emotes: ['✨', '♪'] }],
      });
    }
  };

  for (const extra of discoveredCafe) addDiscoveredFurniture(extra);
  for (const extra of discoveredFurn) addDiscoveredFurniture(extra);
  for (const loose of discoveredLoose) {
    if (looksLikeFurnitureEntry(loose)) addDiscoveredFurniture(loose);
    else addDiscoveredStudent(loose);
  }

  const students = [...stuById.values()];
  const furniture = [...furnById.values()];
  const exclusivePairs = furniture.reduce((n, f) => n + ((f.exclusiveInteractions && f.exclusiveInteractions.length) || 0), 0)
    || ((interactionsIdx && interactionsIdx.counts && interactionsIdx.counts.pairs) || 0);

  return {
    pack: packJson,
    students,
    furniture,
    studentMap,
    interactions: interactionsIdx ? {
      charSidecars: interactionsIdx.charSidecars || {},
      pairs: interactionsIdx.pairs || [],
      counts: interactionsIdx.counts || {},
    } : null,
    counts: {
      students: students.length,
      furniture: furniture.length,
      exclusivePairs,
    },
  };
}

function tryReadJsonSync(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

async function tryReadJsonAsync(filePath) {
  try { return JSON.parse(await fsp.readFile(filePath, 'utf8')); } catch { return null; }
}

function scanCafePack(packDir, opts = {}) {
  if (!isDirSync(packDir)) return { students: [], furniture: [], studentMap: null, counts: { students: 0, furniture: 0 } };
  const resolvedRoot = path.resolve(packDir);
  const fp = computeFingerprintSync(resolvedRoot);
  if (!opts.noCache) {
    const hit = packScanCache.get(resolvedRoot);
    if (hit && hit.fp === fp) return hit.result;
  }

  const packJson = tryReadJsonSync(path.join(resolvedRoot, 'pack.json'));
  const studentMap = tryReadJsonSync(path.join(resolvedRoot, 'student-model-map.json'));
  const man = tryReadJsonSync(path.join(resolvedRoot, 'all-animation', 'manifest.json'));
  const customMeta = tryReadJsonSync(path.join(resolvedRoot, 'custom-models.json')) || { students: [], furniture: [] };
  const cat = tryReadJsonSync(path.join(resolvedRoot, 'furniture-catalog.json'));
  const interactionsIdx = tryReadJsonSync(path.join(resolvedRoot, 'interactions', 'index.json'));

  const hasManifest = !!(man && Array.isArray(man.students));
  const hasFurnCatalog = !!(cat && Array.isArray(cat.items));
  const knownManifestIds = hasManifest
    ? new Set(man.students.filter((s) => s && s.status === 'ok' && s.id).map((s) => s.id))
    : null;

  // Skip descending into the 318 already-manifested subdirectories while still discovering any newly dropped student folder!
  const discoveredAllAnim = scanSubdirGlbsSync(path.join(resolvedRoot, 'all-animation'), 'all-animation', 0, 2, null, opts.forceWalk ? null : knownManifestIds);
  const discoveredStudents = !hasManifest ? scanSubdirGlbsSync(path.join(resolvedRoot, 'students'), 'students', 0, 2) : [];
  const discoveredCafe = !hasFurnCatalog ? scanSubdirGlbsSync(path.join(resolvedRoot, 'cafe'), 'cafe', 0, 2) : [];
  const discoveredFurn = !hasFurnCatalog ? scanSubdirGlbsSync(path.join(resolvedRoot, 'furniture'), 'furniture', 0, 2) : [];
  const reservedTopDirs = new Set(['all-animation', 'students', 'cafe', 'furniture', 'interactions', 'combat-anims', 'node_modules', '.git']);
  const discoveredLoose = (!hasManifest && !hasFurnCatalog)
    ? scanSubdirGlbsSync(resolvedRoot, '', 0, 2, reservedTopDirs)
    : [];

  const result = assembleScanResult({
    packJson, studentMap, man, customMeta, cat, interactionsIdx,
    discoveredAllAnim, discoveredStudents, discoveredCafe, discoveredFurn, discoveredLoose,
  });
  setPackScanCache(resolvedRoot, { fp, result });
  return result;
}

async function scanCafePackAsync(packDir, opts = {}) {
  if (!packDir) return { students: [], furniture: [], studentMap: null, counts: { students: 0, furniture: 0 } };
  try {
    const st = await fsp.stat(packDir);
    if (!st.isDirectory()) return { students: [], furniture: [], studentMap: null, counts: { students: 0, furniture: 0 } };
  } catch {
    return { students: [], furniture: [], studentMap: null, counts: { students: 0, furniture: 0 } };
  }
  const resolvedRoot = path.resolve(packDir);
  const fp = await computeFingerprintAsync(resolvedRoot);
  if (!opts.noCache) {
    const hit = packScanCache.get(resolvedRoot);
    if (hit && hit.fp === fp) return hit.result;
  }

  const [packJson, studentMap, man, customMetaRaw, cat, interactionsIdx] = await Promise.all([
    tryReadJsonAsync(path.join(resolvedRoot, 'pack.json')),
    tryReadJsonAsync(path.join(resolvedRoot, 'student-model-map.json')),
    tryReadJsonAsync(path.join(resolvedRoot, 'all-animation', 'manifest.json')),
    tryReadJsonAsync(path.join(resolvedRoot, 'custom-models.json')),
    tryReadJsonAsync(path.join(resolvedRoot, 'furniture-catalog.json')),
    tryReadJsonAsync(path.join(resolvedRoot, 'interactions', 'index.json')),
  ]);
  const customMeta = customMetaRaw || { students: [], furniture: [] };

  const hasManifest = !!(man && Array.isArray(man.students));
  const hasFurnCatalog = !!(cat && Array.isArray(cat.items));
  const knownManifestIds = hasManifest
    ? new Set(man.students.filter((s) => s && s.status === 'ok' && s.id).map((s) => s.id))
    : null;

  const reservedTopDirs = new Set(['all-animation', 'students', 'cafe', 'furniture', 'interactions', 'combat-anims', 'node_modules', '.git']);
  const [discoveredAllAnim, discoveredStudents, discoveredCafe, discoveredFurn, discoveredLoose] = await Promise.all([
    scanSubdirGlbsAsync(path.join(resolvedRoot, 'all-animation'), 'all-animation', 0, 2, null, opts.forceWalk ? null : knownManifestIds),
    !hasManifest ? scanSubdirGlbsAsync(path.join(resolvedRoot, 'students'), 'students', 0, 2) : Promise.resolve([]),
    !hasFurnCatalog ? scanSubdirGlbsAsync(path.join(resolvedRoot, 'cafe'), 'cafe', 0, 2) : Promise.resolve([]),
    !hasFurnCatalog ? scanSubdirGlbsAsync(path.join(resolvedRoot, 'furniture'), 'furniture', 0, 2) : Promise.resolve([]),
    (!hasManifest && !hasFurnCatalog) ? scanSubdirGlbsAsync(resolvedRoot, '', 0, 2, reservedTopDirs) : Promise.resolve([]),
  ]);

  const result = assembleScanResult({
    packJson, studentMap, man, customMeta, cat, interactionsIdx,
    discoveredAllAnim, discoveredStudents, discoveredCafe, discoveredFurn, discoveredLoose,
  });
  setPackScanCache(resolvedRoot, { fp, result });
  return result;
}

module.exports = {
  CAFE_PACK_EXTS,
  isDirSync,
  isFileSync,
  hasStructuredPackMarkers,
  hasAnyGlbRecursive,
  isValidCafePackDir,
  resolveCandidatePackRoot,
  initPackDirectory,
  safeResolvePackFile,
  safeResolvePackFileAsync,
  makeSafeModelSlug,
  looksLikeFurnitureEntry,
  scanCafePack,
  scanCafePackAsync,
  invalidateCafePackCache,
};
