import * as THREE from 'three';

export const GRID_W = 16;
export const GRID_D = 12;
export const CELL_SIZE = 0.5;
export const HALF_W = (GRID_W * CELL_SIZE) / 2; // 4.0m -> [-4, +4]
export const HALF_D = (GRID_D * CELL_SIZE) / 2; // 3.0m -> [-3, +3]

export const LIPSYNC_SEQ = [401, 502, 706, 500, 700, 300, 706, 502];

export function secureRandom() {
  const value = new Uint32Array(1);
  globalThis.crypto.getRandomValues(value);
  return value[0] / 0x100000000;
}

const _groundTmp = new THREE.Vector3();
const _headPosOut = new THREE.Vector3();

export function gridToWorld(gx, gz, spanW, spanD) {
  return {
    x: -HALF_W + (gx + spanW / 2) * CELL_SIZE,
    z: -HALF_D + (gz + spanD / 2) * CELL_SIZE,
  };
}

export function worldToGrid(wx, wz, spanW, spanD) {
  const fx = (wx + HALF_W) / CELL_SIZE - spanW / 2;
  const fz = (wz + HALF_D) / CELL_SIZE - spanD / 2;
  return {
    gx: Math.max(0, Math.min(GRID_W - spanW, Math.round(fx))),
    gz: Math.max(0, Math.min(GRID_D - spanD, Math.round(fz))),
  };
}

export function worldToCell(wx, wz) {
  const gx = Math.max(0, Math.min(GRID_W - 1, Math.floor((wx + HALF_W) / CELL_SIZE)));
  const gz = Math.max(0, Math.min(GRID_D - 1, Math.floor((wz + HALF_D) / CELL_SIZE)));
  return { gx, gz };
}

export function cellCenterWorld(gx, gz) {
  return {
    x: -HALF_W + (gx + 0.5) * CELL_SIZE,
    z: -HALF_D + (gz + 0.5) * CELL_SIZE,
  };
}

export function getEffectiveSpan(meta, rotSteps) {
  const r = ((rotSteps % 4) + 4) % 4;
  const gw = Math.max(1, Number(meta?.gridW) || 2);
  const gd = Math.max(1, Number(meta?.gridD) || 2);
  return r % 2 === 1 ? { w: gd, d: gw } : { w: gw, d: gd };
}

export function normalizeAngleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const _ASTAR_CELLS = GRID_W * GRID_D;
const _astarG = new Float32Array(_ASTAR_CELLS);
const _astarF = new Float32Array(_ASTAR_CELLS);
const _astarParent = new Int16Array(_ASTAR_CELLS);
const _astarState = new Uint8Array(_ASTAR_CELLS); // 0=unseen, 1=open, 2=closed
const _astarOpen = new Int16Array(_ASTAR_CELLS);
const _ASTAR_DIRS = [
  1, 0, 1,
  -1, 0, 1,
  0, 1, 1,
  0, -1, 1,
  1, 1, 1.4142135,
  1, -1, 1.4142135,
  -1, 1, 1.4142135,
  -1, -1, 1.4142135,
];

/**
 * Lightweight 8-directional A* on the 16x12 grid, preventing diagonal corner clipping.
 * Uses flat module-level TypedArrays (192 cells) for zero-allocation pathfinding.
 */
export function findGridPath(startCell, goalCell, isWalkableFn) {
  const clampCell = (c) => ({
    gx: Math.max(0, Math.min(GRID_W - 1, c.gx)),
    gz: Math.max(0, Math.min(GRID_D - 1, c.gz)),
  });
  let start = clampCell(startCell);
  let goal = clampCell(goalCell);

  const findNearestWalkable = (origin) => {
    if (isWalkableFn(origin.gx, origin.gz)) return origin;
    for (let r = 1; r <= 6; r++) {
      let best = null;
      let bestD = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = origin.gx + dx;
          const nz = origin.gz + dz;
          if (nx < 0 || nz < 0 || nx >= GRID_W || nz >= GRID_D) continue;
          if (isWalkableFn(nx, nz)) {
            const d = dx * dx + dz * dz;
            if (d < bestD) { bestD = d; best = { gx: nx, gz: nz }; }
          }
        }
      }
      if (best) return best;
    }
    return origin;
  };

  start = findNearestWalkable(start);
  goal = findNearestWalkable(goal);
  if (start.gx === goal.gx && start.gz === goal.gz) return [];

  _astarState.fill(0);
  const startIdx = start.gz * GRID_W + start.gx;
  const goalIdx = goal.gz * GRID_W + goal.gx;
  _astarG[startIdx] = 0;
  _astarF[startIdx] = Math.hypot(goal.gx - start.gx, goal.gz - start.gz);
  _astarParent[startIdx] = -1;
  _astarState[startIdx] = 1;
  _astarOpen[0] = startIdx;
  let openLen = 1;

  let iter = 0;
  while (openLen > 0 && iter++ < 400) {
    let bestPos = 0;
    let curIdx = _astarOpen[0];
    let bestF = _astarF[curIdx];
    for (let i = 1; i < openLen; i++) {
      const idx = _astarOpen[i];
      const f = _astarF[idx];
      if (f < bestF) {
        bestF = f;
        curIdx = idx;
        bestPos = i;
      }
    }
    if (curIdx === goalIdx) {
      const path = [];
      let p = curIdx;
      while (p >= 0 && p !== startIdx) {
        const pgx = p % GRID_W;
        const pgz = (p / GRID_W) | 0;
        path.push(cellCenterWorld(pgx, pgz));
        p = _astarParent[p];
      }
      path.reverse();
      return path;
    }
    _astarOpen[bestPos] = _astarOpen[--openLen];
    _astarState[curIdx] = 2;

    const cgx = curIdx % GRID_W;
    const cgz = (curIdx / GRID_W) | 0;
    const curG = _astarG[curIdx];
    for (let d = 0; d < 24; d += 3) {
      const dx = _ASTAR_DIRS[d];
      const dz = _ASTAR_DIRS[d + 1];
      const nx = cgx + dx;
      const nz = cgz + dz;
      if (nx < 0 || nz < 0 || nx >= GRID_W || nz >= GRID_D) continue;
      const nIdx = nz * GRID_W + nx;
      if (_astarState[nIdx] === 2) continue;
      if (!isWalkableFn(nx, nz)) continue;
      if (dx !== 0 && dz !== 0) {
        if (!isWalkableFn(cgx + dx, cgz) || !isWalkableFn(cgx, cgz + dz)) continue;
      }
      const g = curG + _ASTAR_DIRS[d + 2];
      if (_astarState[nIdx] === 0 || g < _astarG[nIdx]) {
        _astarG[nIdx] = g;
        _astarF[nIdx] = g + Math.hypot(goal.gx - nx, goal.gz - nz);
        _astarParent[nIdx] = curIdx;
        if (_astarState[nIdx] === 0) {
          _astarState[nIdx] = 1;
          _astarOpen[openLen++] = nIdx;
        }
      }
    }
  }
  return [cellCenterWorld(goal.gx, goal.gz)];
}

/**
 * Compute world transform of a furniture interaction slot.
 */
export function getSlotWorldTransform(placedItem, slot) {
  const yaw = (placedItem.rotSteps * Math.PI) / 2;
  const ox = Number(slot.offset?.[0]) || 0;
  const oy = Number(slot.offset?.[1]) || 0;
  const oz = Number(slot.offset?.[2]) || 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const wx = placedItem.group.position.x + ox * cos + oz * sin;
  const wz = placedItem.group.position.z - ox * sin + oz * cos;
  return {
    x: Math.max(-HALF_W + 0.35, Math.min(HALF_W - 0.35, wx)),
    y: oy,
    z: Math.max(-HALF_D + 0.35, Math.min(HALF_D - 0.35, wz)),
    yaw: yaw + (Number(slot.yaw) || 0),
  };
}

function clipHasScaleJump(clip) {
  if (!clip) return false;
  if (!clip.userData) clip.userData = {};
  if (typeof clip.userData._hasScaleJump === 'boolean') return clip.userData._hasScaleJump;
  let jump = false;
  const tracks = clip.tracks || [];
  for (let i = 0; i < tracks.length && !jump; i++) {
    const tr = tracks[i];
    if (tr && tr.name && tr.name.endsWith('.scale') && tr.values) {
      const vals = tr.values;
      for (let j = 0; j < vals.length; j++) {
        if (vals[j] > 5) { jump = true; break; }
      }
    }
  }
  clip.userData._hasScaleJump = jump;
  return jump;
}

/**
 * Student entity with autonomous A*, Layer 1 Universal Furniture Interactions,
 * social pair dialogue, head-pat reactions, and MomoTalk live 8Hz voice lip-sync.
 */
export class CafeStudentAgent {
  static disposeSharedHitProxy() {
    if (CafeStudentAgent._sharedHitGeom) {
      try { CafeStudentAgent._sharedHitGeom.dispose(); } catch {}
      CafeStudentAgent._sharedHitGeom = null;
    }
    if (CafeStudentAgent._sharedHitMat) {
      try { CafeStudentAgent._sharedHitMat.dispose(); } catch {}
      CafeStudentAgent._sharedHitMat = null;
    }
  }

  constructor(opts) {
    this.modelId = opts.modelId;
    this.meta = opts.meta;
    this.clips = opts.clips;
    this.gltf = opts.gltf;
    this.hooks = opts.hooks; // { getPlacedFurniture, isCellWalkable, getAllWalkableCells, getStudentById, spawnHearts, onUpdateUI }

    this.displayName = opts.displayName || opts.meta.nameCn || opts.modelId;
    this.shortName = opts.shortName || this.displayName.replace(/（.*?）|\(.*?\)/g, '');

    this.container = new THREE.Group();
    this.container.name = `Student_${this.modelId}`;
    this.modelRoot = this.gltf.scene;
    this.repairedMouth = !!opts.repairedMouth;
    this.usingFallbackClips = !!opts.usingFallbackClips;
    const rawBaExpr = this.gltf.parser?.json?.extras?.ba_expressions || opts.syntheticBaExpr || null;
    if (rawBaExpr && opts.extraMouthEventsByClip) {
      this.baExpr = {
        ...rawBaExpr,
        animations: { ...(rawBaExpr.animations || {}) },
      };
      for (const [k, evs] of Object.entries(opts.extraMouthEventsByClip)) {
        if (!this.baExpr.animations[k]) {
          this.baExpr.animations[k] = { mouth_events: evs };
        }
      }
    } else {
      this.baExpr = rawBaExpr;
    }
    this.container.add(this.modelRoot);

    this.mixer = new THREE.AnimationMixer(this.modelRoot);
    this.clipsByName = new Map();
    this.actionsByName = new Map();
    for (const c of (this.gltf.animations || [])) {
      this.clipsByName.set(c.name, c);
    }
    this.activeAction = null;
    this.activeClipName = '';
    this.restTransforms = new Map();

    this.mouthMap = null;
    this.mouthPrimMesh = null;
    this.eyeMouthMesh = null;
    this._headBone = null;
    this.bodyMeshes = [];
    this.weaponObjects = [];
    this.tubeObjects = [];
    this.detachedPropObjects = [];

    // AI state machine: 'idle' | 'walk' | 'approach_slot' | 'interact' | 'approach_exclusive' | 'exclusive_interact' | 'pat_reaction' | 'talking' | 'manual_clip'
    this.stateName = 'idle';
    this.stateTimer = 1.6 + secureRandom() * 2.2;
    this.waypoints = [];
    this.targetYaw = (secureRandom() - 0.5) * 1.8;
    this.container.rotation.y = this.targetYaw;

    this.reservedFurnUid = null;
    this.reservedSlotId = null;
    this.interactSlot = null;
    this.interactSettleY = 0;

    // Phase 2: official BA exclusive furniture-character interaction state
    this.disableGrounding = false;
    this.exclusiveFurnUid = null;
    this.exclusivePair = null;
    this.exclusiveAction = null;
    this.exclusiveEvents = null;
    this.exclusiveDefaultTile = this.baExpr?.default_tile ?? 401;
    this.exclusiveDuration = 0;
    this.exclusiveLastTile = null;
    this.exclusiveEntering = false;

    this.mouthMode = 'auto'; // 'auto' | 'manual' | 'lipsync' | 'exclusive'
    this.currentTile = this.baExpr?.default_tile ?? 401;
    this.lipSyncAcc = 0;
    this.lipSyncIdx = 0;
    this.socialPairUntil = 0;

    this.affection = Number(opts.affection) || 0;
    this.bubbleText = '';
    this.bubbleUntil = 0;
    this.externalTalking = false;
    this.preTalkState = 'idle';

    // Forgiving invisible hit cylinder for mouse picking & head-pats (shared geometry/material)
    if (!CafeStudentAgent._sharedHitGeom) {
      CafeStudentAgent._sharedHitGeom = new THREE.CylinderGeometry(0.34, 0.34, 1.06, 12);
      CafeStudentAgent._sharedHitMat = new THREE.MeshBasicMaterial({ visible: false });
    }
    this.hitCylinder = new THREE.Mesh(
      CafeStudentAgent._sharedHitGeom,
      CafeStudentAgent._sharedHitMat
    );
    this.hitCylinder.position.y = 0.53;
    this.hitCylinder.userData.studentId = this.modelId;
    this.hitCylinder.userData.isHitProxy = true;
    this.container.add(this.hitCylinder);

    this._initMeshes();
    this.playClip(this.clips.idle, true);
  }

  _initMeshes() {
    const mouthMatName = this.baExpr?.mouth_material_name || '';
    const hideRe = /^(fx_|water_wave|plane\d*|cone\d*|ex_decoy|.*tank.*|.*peroro.*)/i;
    const weaponRe = /(_weapon|^weapon)/i;
    const tubeRe = /(tube|float)/i;

    this.modelRoot.traverse((obj) => {
      this.restTransforms.set(obj, {
        pos: obj.position.clone(),
        quat: obj.quaternion.clone(),
        scale: obj.scale.clone(),
      });
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      obj.userData.studentId = this.modelId;

      const nm = obj.name || '';
      const pnm = obj.parent?.name || '';
      if (hideRe.test(nm) || hideRe.test(pnm)) {
        obj.visible = false;
        return;
      }
      if (weaponRe.test(nm) || weaponRe.test(pnm)) {
        obj.visible = false;
        this.weaponObjects.push(obj);
        return;
      }
      const keepBodyRe = /(halo|body|head|face|hair|eyemouth|mouth|tube|float)/i;
      if (
        (this.usingFallbackClips || this.clipsByName.size === 0)
        && obj.isSkinnedMesh
        && obj.skeleton
        && !keepBodyRe.test(nm)
        && !keepBodyRe.test(pnm)
      ) {
        const hasBipBody = obj.skeleton.bones.some((b) => /^Bip001($|[\s_])/i.test(b.name || '') && !/weapon/i.test(b.name || ''));
        if (!hasBipBody) {
          obj.visible = false;
          this.detachedPropObjects.push(obj);
          return;
        }
      }
      if (tubeRe.test(nm) || tubeRe.test(pnm)) {
        this.tubeObjects.push(obj);
      } else {
        this.bodyMeshes.push(obj);
      }

      const isDecalMesh = /(_mouth|_eyemouth|eyemouth|halo|glass)/i.test(nm)
        || (Array.isArray(obj.material) ? obj.material : [obj.material]).some((m) => m && (m.transparent || /(_Mouth|_EyeMouth|Halo)/i.test(m.name || '')));
      obj.castShadow = !isDecalMesh;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (mat.name === mouthMatName || mat.name.endsWith('_Mouth')) {
          this.mouthMap = mat.map || null;
          if (this.mouthMap) {
            this.mouthMap.wrapS = THREE.RepeatWrapping;
            this.mouthMap.wrapT = THREE.RepeatWrapping;
          }
          if (!this.mouthPrimMesh) this.mouthPrimMesh = obj;
        } else if (mat.name.endsWith('_EyeMouth')) {
          if (!this.eyeMouthMesh) this.eyeMouthMesh = obj;
        }
      }
    });
  }

  restoreRest() {
    for (const [obj, trs] of this.restTransforms.entries()) {
      obj.position.copy(trs.pos);
      obj.quaternion.copy(trs.quat);
      obj.scale.copy(trs.scale);
    }
    this.modelRoot.updateMatrixWorld(true);
  }

  getOrCreateAction(clipName) {
    if (!clipName) return null;
    let act = this.actionsByName.get(clipName);
    if (!act) {
      const clip = this.clipsByName.get(clipName);
      if (!clip) return null;
      act = this.mixer.clipAction(clip);
      this.actionsByName.set(clipName, act);
    }
    return act;
  }

  playClip(clipName, immediate = false, loopOnce = false) {
    const nextAction = this.getOrCreateAction(clipName);
    if (!nextAction) return;
    const prevAction = this.activeAction;

    // Detect cross-scale regime changes cleanly before blending
    let sameRegime = !!(prevAction && prevAction !== nextAction && !immediate);
    if (sameRegime) {
      const prevClip = prevAction.getClip();
      const nextClip = nextAction.getClip();
      if (clipHasScaleJump(prevClip) !== clipHasScaleJump(nextClip)) sameRegime = false;
    }

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(1);
    nextAction.setEffectiveWeight(1);
    const once = loopOnce || clipName === this.clips.reaction;
    nextAction.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    nextAction.clampWhenFinished = once;

    if (sameRegime) {
      prevAction.enabled = true;
      nextAction.play();
      prevAction.crossFadeTo(nextAction, 0.22, false);
    } else {
      this.mixer.stopAllAction();
      this.restoreRest();
      nextAction.play();
    }

    this.activeAction = nextAction;
    this.activeClipName = clipName;
    this.mixer.update(0);

    const isWalking = /walk|move/i.test(clipName);
    for (const o of this.tubeObjects) o.visible = !isWalking;

    this.calibrateFloorGrounding();
    if (this.mouthMode === 'auto') this.updateAutoMouth();
  }

  calibrateFloorGrounding() {
    if (!this.modelRoot || this.disableGrounding) return;
    this.modelRoot.position.y = 0;
    this.container.updateMatrixWorld(true);

    let minWorldY = Infinity;
    for (const mesh of this.bodyMeshes) {
      if (!mesh.visible || !mesh.isSkinnedMesh || !mesh.skeleton) continue;
      mesh.skeleton.update();
      const posAttr = mesh.geometry?.getAttribute('position');
      if (!posAttr) continue;
      const step = Math.max(1, Math.floor(posAttr.count / 80));
      for (let i = 0; i < posAttr.count; i += step) {
        _groundTmp.set(0, 0, 0);
        mesh.getVertexPosition(i, _groundTmp);
        _groundTmp.applyMatrix4(mesh.matrixWorld);
        if (Number.isFinite(_groundTmp.y) && _groundTmp.y < minWorldY) minWorldY = _groundTmp.y;
      }
    }
    if (Number.isFinite(minWorldY)) {
      const shift = Math.max(-0.35, Math.min(0.45, -minWorldY));
      this.modelRoot.position.y = shift + this.interactSettleY;
      this.container.updateMatrixWorld(true);
    }
  }

  applyMouthTile(tile) {
    const t = Number(tile) || 0;
    const row = Math.floor(t / 100);
    const col = t % 100;
    this.currentTile = t;
    const cols = this.baExpr?.cols || 8;
    const rows = this.baExpr?.rows || 8;
    const r0 = this.baExpr?.default_row ?? 4;
    const c0 = this.baExpr?.default_col ?? 1;

    if (this.mouthMap && this._appliedMouthTile !== t) {
      this._appliedMouthTile = t;
      this.mouthMap.offset.set((col - c0) / cols, -(row - r0) / rows);
    }
  }

  updateAutoMouth() {
    if (!this.baExpr || !this.activeClipName || !this.activeAction) return;
    const events = this.baExpr.animations?.[this.activeClipName]?.mouth_events || [];
    if (!events.length) {
      const def = this.baExpr.default_tile ?? 401;
      if (this.currentTile !== def) this.applyMouthTile(def);
      return;
    }
    const dur = Math.max(0.01, this.activeAction.getClip().duration);
    const t = this.activeAction.time % dur;
    let chosen = events[0].tile;
    for (let i = 0; i < events.length; i++) {
      if (events[i].time <= t + 1e-4) chosen = events[i].tile;
      else break;
    }
    if (this.currentTile !== chosen) this.applyMouthTile(chosen);
  }

  getLiveHeadWorldPos(forceMatrixUpdate = false) {
    if (forceMatrixUpdate) this.container.updateMatrixWorld(true);
    const mesh = this.eyeMouthMesh || this.mouthPrimMesh;
    if (mesh && mesh.isSkinnedMesh && mesh.skeleton) {
      if (!this._headBone) {
        this._headBone = mesh.skeleton.bones.find((b) => b.name === 'Bip001 Head' || b.name.endsWith('Head')) || null;
      }
      if (this._headBone) {
        this._headBone.getWorldPosition(_headPosOut);
        _headPosOut.y += 0.24;
        return _headPosOut;
      }
    }
    _headPosOut.copy(this.container.position);
    _headPosOut.y += 0.88;
    return _headPosOut;
  }

  showBubble(text, durationSec = 4.2) {
    this.bubbleText = String(text || '').trim();
    this.bubbleUntil = performance.now() + durationSec * 1000;
  }

  releaseSlot() {
    if (this.exclusiveFurnUid || this.stateName === 'approach_exclusive' || this.stateName === 'exclusive_interact') {
      this.exitExclusiveInteraction({ skipPlayIdle: true, reposition: true });
    }
    if (!this.reservedFurnUid) return;
    const furn = this.hooks.getPlacedFurniture().find((f) => f.uid === this.reservedFurnUid);
    if (furn && Array.isArray(furn.slots)) {
      for (const sl of furn.slots) {
        if (sl.occupiedBy === this.modelId) sl.occupiedBy = null;
      }
    }
    this.reservedFurnUid = null;
    this.reservedSlotId = null;
    this.interactSlot = null;
    if (this.interactSettleY !== 0) {
      this.interactSettleY = 0;
      this.calibrateFloorGrounding();
    }
  }

  /**
   * Exit an official Phase 2 exclusive character-furniture interaction cleanly:
   * resets furniture mixer to Idle/rest pose, restores floor grounding, moves to
   * a walkable cell if standing inside the furniture footprint, and resumes idle.
   */
  exitExclusiveInteraction({ skipPlayIdle = false, reposition = true } = {}) {
    const wasExclusive = !!(
      this.exclusiveFurnUid
      || this.stateName === 'approach_exclusive'
      || this.stateName === 'exclusive_interact'
    );
    if (!wasExclusive) return;

    const furnUid = this.exclusiveFurnUid;
    this.exclusiveFurnUid = null;
    this.exclusivePair = null;
    this.exclusiveAction = null;
    this.exclusiveEvents = null;
    this.exclusiveDuration = 0;
    this.exclusiveLastTile = null;
    this.exclusiveEntering = false;
    this.waypoints = [];

    if (furnUid) {
      const furn = this.hooks.getPlacedFurniture().find((f) => f.uid === furnUid);
      if (furn) {
        if (furn.exclusiveOccupiedBy === this.modelId) {
          furn.exclusiveOccupiedBy = null;
        }
        this.hooks.resetFurnitureIdle?.(furn);
      }
    }

    this.disableGrounding = false;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.restoreRest();
    }

    if (reposition) {
      const curCell = worldToCell(this.container.position.x, this.container.position.z);
      if (!this.hooks.isCellWalkable(curCell.gx, curCell.gz) || Math.abs(this.container.position.y) > 0.001) {
        const walkable = this.hooks.getAllWalkableCells();
        if (walkable.length) {
          const nearest = walkable.slice().sort((a, b) => {
            const pa = cellCenterWorld(a.gx, a.gz);
            const pb = cellCenterWorld(b.gx, b.gz);
            return Math.hypot(pa.x - this.container.position.x, pa.z - this.container.position.z)
              - Math.hypot(pb.x - this.container.position.x, pb.z - this.container.position.z);
          })[0];
          const pos = cellCenterWorld(nearest.gx, nearest.gz);
          this.container.position.set(pos.x, 0, pos.z);
        } else {
          this.container.position.set(0, 0, 0);
        }
      } else {
        this.container.position.y = 0;
      }
      this.calibrateFloorGrounding();
    }

    this.mouthMode = 'auto';
    if (!skipPlayIdle) {
      this.stateName = 'idle';
      this.stateTimer = 1.5 + secureRandom() * 1.8;
      if (this.clips.idle) this.playClip(this.clips.idle, true);
    }
    this.hooks.onUpdateUI?.();
  }

  _pickApproachWorld(furnItem) {
    const slots = Array.isArray(furnItem?.slots) ? furnItem.slots : [];
    for (const sl of slots) {
      const tf = getSlotWorldTransform(furnItem, sl);
      const c = worldToCell(tf.x, tf.z);
      if (this.hooks.isCellWalkable(c.gx, c.gz)) {
        return { x: tf.x, z: tf.z, cell: c };
      }
    }
    const walkable = this.hooks.getAllWalkableCells();
    if (walkable.length) {
      const fx = furnItem.group.position.x;
      const fz = furnItem.group.position.z;
      const nearest = walkable.slice().sort((a, b) => {
        const pa = cellCenterWorld(a.gx, a.gz);
        const pb = cellCenterWorld(b.gx, b.gz);
        return Math.hypot(pa.x - fx, pa.z - fz) - Math.hypot(pb.x - fx, pb.z - fz);
      })[0];
      const w = cellCenterWorld(nearest.gx, nearest.gz);
      return { x: w.x, z: w.z, cell: nearest };
    }
    return { x: furnItem.group.position.x, z: furnItem.group.position.z, cell: worldToCell(furnItem.group.position.x, furnItem.group.position.z) };
  }

  /**
   * Walk to a furniture item and launch its official Dual-AnimationMixer exclusive interaction.
   */
  inviteToExclusiveInteraction(furnItem, pair, { instant = false } = {}) {
    if (!furnItem || !pair || pair.studentId !== this.modelId) return false;
    if (furnItem.exclusiveOccupiedBy && furnItem.exclusiveOccupiedBy !== this.modelId) return false;

    this.releaseSlot();
    this.waypoints = [];
    furnItem.exclusiveOccupiedBy = this.modelId;
    this.exclusiveFurnUid = furnItem.uid;
    this.exclusivePair = pair;
    this.exclusiveEntering = false;

    // Pre-warm character interaction sidecar while walking to furniture
    this.hooks.loadStudentInteractionSidecar?.(this.modelId)?.catch(() => {});

    if (instant) {
      this.stateName = 'approach_exclusive';
      this._beginExclusiveInteraction();
      return true;
    }

    const approach = this._pickApproachWorld(furnItem);
    const startCell = worldToCell(this.container.position.x, this.container.position.z);
    const path = findGridPath(startCell, approach.cell, this.hooks.isCellWalkable);
    path.push({ x: approach.x, z: approach.z, isExclusiveGoal: true });
    this.waypoints = path;
    this.stateName = 'approach_exclusive';
    this.mouthMode = 'auto';
    if (this.clips.walk) this.playClip(this.clips.walk);
    this.hooks.onUpdateUI?.();
    return true;
  }

  async _beginExclusiveInteraction() {
    if (this.exclusiveEntering) return;
    this.exclusiveEntering = true;
    const targetFurnUid = this.exclusiveFurnUid;
    const pair = this.exclusivePair;
    try {
      const furn = this.hooks.getPlacedFurniture().find((f) => f.uid === targetFurnUid);
      if (!furn || !pair || this.stateName !== 'approach_exclusive' || this.exclusiveFurnUid !== targetFurnUid) {
        this.exitExclusiveInteraction();
        return;
      }

      const sidecar = await this.hooks.loadStudentInteractionSidecar?.(this.modelId);
      // Re-validate in case the user cancelled/patted while sidecar loaded
      const stillFurn = this.hooks.getPlacedFurniture().find((f) => f.uid === targetFurnUid);
      if (
        !stillFurn
        || this.exclusiveFurnUid !== targetFurnUid
        || this.stateName !== 'approach_exclusive'
        || !sidecar?.clipsByName?.has(pair.studentClip)
      ) {
        this.exitExclusiveInteraction();
        return;
      }

      const clip = sidecar.clipsByName.get(pair.studentClip);

      // Align student root to furniture Unity prefab origin (0,0,0) in world space
      stillFurn.group.updateMatrixWorld(true);
      const originWorld = (stillFurn.rootOffset ? stillFurn.rootOffset.clone() : new THREE.Vector3())
        .applyMatrix4(stillFurn.group.matrixWorld);
      const rotY = stillFurn.group.rotation.y;

      this.disableGrounding = true;
      this.modelRoot.position.y = 0;
      this.container.position.set(originWorld.x, originWorld.y, originWorld.z);
      this.container.rotation.y = rotY;
      this.targetYaw = rotY;

      for (const o of this.tubeObjects) o.visible = true;

      this.mixer.stopAllAction();
      this.restoreRest();
      const action = this.mixer.clipAction(clip);
      action.reset();
      action.enabled = true;
      action.setEffectiveTimeScale(1);
      action.setEffectiveWeight(1);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();

      const clipMeta = sidecar.eventsByClip?.[pair.studentClip] || null;
      this.activeAction = action;
      this.activeClipName = pair.studentClip;
      this.exclusiveAction = action;
      this.exclusiveEvents = clipMeta;
      this.exclusiveDefaultTile = sidecar.defaultTile ?? this.baExpr?.default_tile ?? 401;
      this.exclusiveDuration = Math.max(clip.duration || 0, Number(pair.duration) || 0, 1.0);
      this.exclusiveLastTile = null;
      this.stateName = 'exclusive_interact';
      this.mouthMode = 'exclusive';

      // Frame-lock Dual AnimationMixer at t = 0
      this.mixer.update(0);
      this.hooks.playFurnitureClip?.(stillFurn, pair.furnitureClip);
      this._applyExclusiveMouthAtTime(0);

      this.showBubble('✨ 专属互动中~ ♪', 3.6);
      this.hooks.spawnHearts?.(this);
      this.hooks.onUpdateUI?.();
    } catch (e) {
      console.warn('[Cafe] Failed exclusive interaction:', this.modelId, e);
      this.exitExclusiveInteraction();
    } finally {
      this.exclusiveEntering = false;
    }
  }

  _applyExclusiveMouthAtTime(tCur) {
    const evs = this.exclusiveEvents?.mouth_events;
    let targetTile = this.exclusiveDefaultTile;
    if (Array.isArray(evs) && evs.length) {
      for (const ev of evs) {
        if (ev.time <= tCur + 0.015) targetTile = ev.tile;
        else break;
      }
    }
    if (targetTile !== this.exclusiveLastTile) {
      this.exclusiveLastTile = targetTile;
      this.applyMouthTile(targetTile);
    }
  }

  /**
   * Direct player invitation or AI decision to interact with a specific placed furniture item.
   */
  inviteToFurniture(furnItem, preferredSlotId = null) {
    if (!furnItem || !Array.isArray(furnItem.slots) || !furnItem.slots.length) return false;
    let slot = preferredSlotId
      ? furnItem.slots.find((s) => s.id === preferredSlotId && (!s.occupiedBy || s.occupiedBy === this.modelId))
      : null;
    if (!slot) {
      slot = furnItem.slots.find((s) => !s.occupiedBy);
    }
    if (!slot) return false;

    this.releaseSlot();
    slot.occupiedBy = this.modelId;
    this.reservedFurnUid = furnItem.uid;
    this.reservedSlotId = slot.id;
    this.interactSlot = slot;

    const worldSlot = getSlotWorldTransform(furnItem, slot);
    const startCell = worldToCell(this.container.position.x, this.container.position.z);
    const goalCell = worldToCell(worldSlot.x, worldSlot.z);
    const path = findGridPath(startCell, goalCell, this.hooks.isCellWalkable);
    path.push({ x: worldSlot.x, z: worldSlot.z, yaw: worldSlot.yaw, isFinalSlot: true });
    this.waypoints = path;
    this.stateName = 'approach_slot';
    this.mouthMode = 'auto';
    if (this.clips.walk) this.playClip(this.clips.walk);
    this.hooks.onUpdateUI?.();
    return true;
  }

  _pickNextAction() {
    const allPlaced = this.hooks.getPlacedFurniture();
    // Phase 2: prioritize free placed furniture that has an official exclusive interaction with this student
    const exclusiveCands = [];
    for (const f of allPlaced) {
      if (f.exclusiveOccupiedBy) continue;
      const exList = f.meta?.exclusiveInteractions;
      if (!Array.isArray(exList)) continue;
      for (const p of exList) {
        if (p && p.studentId === this.modelId) exclusiveCands.push({ furn: f, pair: p });
      }
    }
    if (exclusiveCands.length > 0 && secureRandom() < 0.58) {
      const pick = exclusiveCands[Math.floor(secureRandom() * exclusiveCands.length)];
      if (this.inviteToExclusiveInteraction(pick.furn, pick.pair)) return;
    }

    const furnitureList = allPlaced.filter((f) => Array.isArray(f.slots) && f.slots.some((s) => !s.occupiedBy));

    // 68% chance pick a furniture interaction slot (preferring ones that already have a partner!)
    if (furnitureList.length > 0 && secureRandom() < 0.68) {
      const weighted = furnitureList.slice().sort((a, b) => {
        const aPartner = a.slots.some((s) => s.occupiedBy && s.socialPair) ? 1 : 0;
        const bPartner = b.slots.some((s) => s.occupiedBy && s.socialPair) ? 1 : 0;
        return bPartner - aPartner;
      });
      const pool = weighted[0].slots.some((s) => s.occupiedBy && s.socialPair)
        ? weighted[0]
        : furnitureList[Math.floor(secureRandom() * furnitureList.length)];
      if (this.inviteToFurniture(pool)) return;
    }

    // Else pick a walkable random floor tile via A*
    const cells = this.hooks.getAllWalkableCells();
    if (!cells.length) {
      this.stateTimer = 2.0;
      return;
    }
    const cur = this.container.position;
    const far = cells.filter((c) => {
      const p = cellCenterWorld(c.gx, c.gz);
      return Math.hypot(p.x - cur.x, p.z - cur.z) > 1.2;
    });
    const chosen = (far.length ? far : cells)[Math.floor(secureRandom() * (far.length ? far.length : cells.length))];
    const startCell = worldToCell(cur.x, cur.z);
    const path = findGridPath(startCell, chosen, this.hooks.isCellWalkable);
    if (!path.length) {
      this.stateTimer = 1.8;
      return;
    }
    this.waypoints = path;
    this.stateName = 'walk';
    this.mouthMode = 'auto';
    if (this.clips.walk) this.playClip(this.clips.walk);
  }

  _beginSlotInteraction() {
    const furn = this.hooks.getPlacedFurniture().find((f) => f.uid === this.reservedFurnUid);
    if (!furn || !this.interactSlot) {
      this.releaseSlot();
      this.stateName = 'idle';
      this.stateTimer = 1.5;
      this.playClip(this.clips.idle);
      return;
    }

    const slot = this.interactSlot;
    const tf = getSlotWorldTransform(furn, slot);
    this.container.position.set(tf.x, 0, tf.z);
    this.targetYaw = tf.yaw;

    // Phase 2 hook: exclusive official BA animation check goes here
    this.stateName = 'interact';
    this.stateTimer = 5.5 + secureRandom() * 4.5;
    this.interactSettleY = slot.type === 'lounge' ? -0.05 : 0;

    // Choose clip + mouth + emote
    const partnerSlot = slot.socialPair
      ? furn.slots.find((s) => s.id !== slot.id && s.occupiedBy && s.occupiedBy !== this.modelId)
      : null;

    if (partnerSlot) {
      const partner = this.hooks.getStudentById(partnerSlot.occupiedBy);
      if (partner) {
        const dx = partner.container.position.x - this.container.position.x;
        const dz = partner.container.position.z - this.container.position.z;
        this.targetYaw = Math.atan2(dx, dz);
        partner.targetYaw = Math.atan2(-dx, -dz);
        this.socialPairUntil = performance.now() + 4500;
        this.mouthMode = 'lipsync';
        partner.socialPairUntil = performance.now() + 4500;
        partner.mouthMode = 'lipsync';
        this.showBubble(`💬 和 ${partner.shortName} 闲聊中~`, 3.8);
        partner.showBubble('♥ 哈哈，确实呢♪', 3.6);
      }
      this.playClip(this.clips.idle, false);
    } else if (slot.type === 'lounge') {
      this.mouthMode = 'manual';
      this.playClip(this.clips.idle, false);
      this.applyMouthTile(300);
      this.showBubble(`${slot.emotes?.[0] || '💤'} 稍微歇一会儿…`, 3.4);
    } else if (slot.type === 'tea' || slot.type === 'admire') {
      this.mouthMode = 'manual';
      if (this.clips.reaction) {
        this.playClip(this.clips.reaction, false, true);
      } else {
        this.playClip(this.clips.idle, false);
      }
      this.applyMouthTile(604);
      this.showBubble(`${slot.emotes?.[0] || '☕'} 真不错呢♪`, 3.5);
    } else {
      this.mouthMode = 'manual';
      if (this.clips.reaction) {
        this.playClip(this.clips.reaction, false, true);
      } else {
        this.playClip(this.clips.idle, false);
      }
      this.applyMouthTile(502);
      this.showBubble(`${slot.emotes?.[0] || '📖'} 仔细看看…`, 3.2);
    }
    // playClip() already calls calibrateFloorGrounding() with the updated interactSettleY
    this.hooks.onUpdateUI?.();
  }

  triggerPat(customLine = '') {
    this.releaseSlot();
    this.waypoints = [];
    this.stateName = 'pat_reaction';
    this.affection += 1;

    if (this.clips.reaction) {
      this.playClip(this.clips.reaction, false, true);
      this.stateTimer = Math.max(1.8, (this.clipsByName.get(this.clips.reaction)?.duration || 2.5));
    } else {
      this.playClip(this.clips.idle, false);
      this.stateTimer = 2.0;
    }

    this.mouthMode = 'manual';
    const happyTiles = [706, 604, 506, 300];
    this.applyMouthTile(happyTiles[this.affection % happyTiles.length]);
    this.showBubble(customLine || '嘿嘿，老师摸头好舒服呀 ♥', 3.6);
    this.hooks.spawnHearts?.(this);
    this.hooks.onUpdateUI?.();
  }

  setExternalTalking(speaking, text = '') {
    if (speaking) {
      if (this.stateName !== 'talking') {
        this.preTalkState = this.stateName;
      }
      this.externalTalking = true;
      this.releaseSlot();
      this.waypoints = [];
      this.stateName = 'talking';
      this.mouthMode = 'lipsync';
      if (this.clips.idle) this.playClip(this.clips.idle, false);
      if (text) this.showBubble(text, 6.0);
    } else {
      this.externalTalking = false;
      if (this.stateName === 'talking') {
        this.stateName = 'idle';
        this.stateTimer = 1.6;
        this.mouthMode = 'manual';
        this.applyMouthTile(300);
      }
    }
  }

  playManualInspectorClip(clipName) {
    this.releaseSlot();
    this.waypoints = [];
    this.stateName = 'manual_clip';
    this.stateTimer = 9999;
    this.mouthMode = 'auto';
    this.playClip(clipName, false, false);
    this.hooks.onUpdateUI?.();
  }

  resumeAutoAI() {
    if (this.stateName === 'manual_clip') {
      this.stateName = 'idle';
      this.stateTimer = 1.2;
      this.mouthMode = 'auto';
      this.playClip(this.clips.idle, false);
      this.hooks.onUpdateUI?.();
    }
  }

  /**
   * Invisible "air walls": keep students inside the room, out of solid furniture
   * footprints, and softly separated from each other (no body clipping).
   */
  _resolveCollisions(dt) {
    if (this.stateName === 'exclusive_interact' || this.exclusiveEntering) return;
    const pos = this.container.position;
    const R = 0.17;

    // 1. Room boundary walls
    const lim = (v, half) => Math.max(-half + R + 0.06, Math.min(half - R - 0.06, v));
    pos.x = lim(pos.x, HALF_W);
    pos.z = lim(pos.z, HALF_D);

    // 2. Solid furniture footprints (skip the furniture this student is deliberately using)
    const list = this.hooks.getPlacedFurniture?.() || [];
    for (const f of list) {
      if (!f || !f.meta || !f.group) continue;
      if (f.meta.walkable || f.meta.category === 'carpet') continue;
      if (f.uid === this.reservedFurnUid || f.uid === this.exclusiveFurnUid) continue;
      const span = getEffectiveSpan(f.meta, f.rotSteps);
      const cx = f.group.position.x;
      const cz = f.group.position.z;
      const hx = (span.w * CELL_SIZE) / 2 - 0.02;
      const hz = (span.d * CELL_SIZE) / 2 - 0.02;
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const ox = Math.abs(dx) - hx;
      const oz = Math.abs(dz) - hz;
      if (ox >= R || oz >= R) continue;
      if (ox < 0 && oz < 0) {
        // centre is inside the box: eject along the shallowest axis
        if (-ox < -oz) pos.x = cx + Math.sign(dx || 1) * (hx + R);
        else pos.z = cz + Math.sign(dz || 1) * (hz + R);
      } else if (ox > 0 && oz > 0) {
        const d = Math.hypot(ox, oz);
        if (d < R) {
          const k = (R - d) / (d || 1);
          pos.x += Math.sign(dx) * ox * k;
          pos.z += Math.sign(dz) * oz * k;
        }
      } else if (ox >= 0) {
        pos.x = cx + Math.sign(dx || 1) * (hx + R);
      } else {
        pos.z = cz + Math.sign(dz || 1) * (hz + R);
      }
    }

    // 3. Student-to-student soft separation
    if (this.stateName === 'interact') return;
    const others = this.hooks.getAllStudents?.() || [];
    const minDist = 0.36;
    for (const o of others) {
      if (!o || o === this) continue;
      if (o.stateName === 'exclusive_interact' || o.stateName === 'interact') continue;
      const op = o.container.position;
      let dx = pos.x - op.x;
      let dz = pos.z - op.z;
      const d = Math.hypot(dx, dz);
      if (d >= minDist) continue;
      if (d < 1e-4) { dx = (this.modelId < o.modelId ? 1 : -1); dz = 0; }
      const nd = Math.hypot(dx, dz);
      const push = (minDist - d) * 0.5 * Math.min(1, dt * 8 + 0.15);
      pos.x += (dx / nd) * push;
      pos.z += (dz / nd) * push;
      op.x = lim(op.x - (dx / nd) * push, HALF_W);
      op.z = lim(op.z - (dz / nd) * push, HALF_D);
    }
    pos.x = lim(pos.x, HALF_W);
    pos.z = lim(pos.z, HALF_D);
  }

  update(dt, pauseWalking = false) {
    this._updateCore(dt, pauseWalking);
    if (pauseWalking) return;
    const isMoving = this.stateName === 'walk' || this.stateName === 'approach_slot' || this.stateName === 'approach_exclusive';
    if (isMoving) {
      this._resolveCollisions(dt);
    } else {
      this._idleColAcc = (this._idleColAcc || 0) + dt;
      if (this._idleColAcc >= 0.25) {
        this._idleColAcc = 0;
        this._resolveCollisions(dt);
      }
    }
  }

  _updateCore(dt, pauseWalking = false) {
    if (this.mixer) {
      this.mixer.update(dt);
      if (this.stateName === 'exclusive_interact' && this.exclusiveAction) {
        const tCur = this.exclusiveAction.time;
        this._applyExclusiveMouthAtTime(tCur);
        if (!pauseWalking && tCur >= this.exclusiveDuration - 0.03) {
          this.exitExclusiveInteraction();
          return;
        }
      } else if (this.mouthMode === 'auto') {
        this.updateAutoMouth();
      }
    }

    if (this.mouthMode === 'lipsync') {
      this.lipSyncAcc += dt;
      if (this.lipSyncAcc >= 0.125) {
        this.lipSyncAcc -= 0.125;
        if (this.lipSyncAcc > 0.125) this.lipSyncAcc = 0;
        this.lipSyncIdx = (this.lipSyncIdx + 1) % LIPSYNC_SEQ.length;
        this.applyMouthTile(LIPSYNC_SEQ[this.lipSyncIdx]);
      }
    }

    if (this.stateName === 'exclusive_interact') {
      return;
    }

    // Smooth yaw turn
    const diff = normalizeAngleDiff(this.container.rotation.y, this.targetYaw);
    this.container.rotation.y += diff * Math.min(1, dt * 8);

    const now = performance.now();
    if (this.stateName === 'interact' && this.socialPairUntil > 0 && now > this.socialPairUntil) {
      this.socialPairUntil = 0;
      if (!this.externalTalking && this.mouthMode === 'lipsync') {
        this.mouthMode = 'manual';
        this.applyMouthTile(300);
      }
    }

    if (pauseWalking || this.stateName === 'manual_clip' || this.stateName === 'talking') {
      return;
    }

    if (this.stateName === 'walk' || this.stateName === 'approach_slot' || this.stateName === 'approach_exclusive') {
      if (this.exclusiveEntering) return;
      const wp = this.waypoints[0];
      if (!wp) {
        if (this.stateName === 'approach_exclusive') {
          this._beginExclusiveInteraction();
        } else if (this.stateName === 'approach_slot') {
          this._beginSlotInteraction();
        } else {
          this.stateName = 'idle';
          this.stateTimer = 2.0 + secureRandom() * 2.5;
          if (this.clips.idle) this.playClip(this.clips.idle);
        }
        return;
      }
      const cur = this.container.position;
      const dx = wp.x - cur.x;
      const dz = wp.z - cur.z;
      const dist = Math.hypot(dx, dz);
      const speed = 0.88;
      if (dist < 0.06) {
        cur.x = wp.x;
        cur.z = wp.z;
        this.waypoints.shift();
        if (wp.isExclusiveGoal || wp.isFinalSlot || this.waypoints.length === 0) {
          if (this.stateName === 'approach_exclusive') {
            this.waypoints = [];
            this._beginExclusiveInteraction();
          } else if (this.stateName === 'approach_slot') {
            this._beginSlotInteraction();
          } else {
            this.stateName = 'idle';
            this.stateTimer = 2.0 + secureRandom() * 2.6;
            if (this.clips.idle) this.playClip(this.clips.idle);
          }
        }
      } else {
        this.targetYaw = Math.atan2(dx, dz);
        const step = Math.min(dist, speed * dt);
        cur.x += (dx / dist) * step;
        cur.z += (dz / dist) * step;
      }
      return;
    }

    this.stateTimer -= dt;
    if (this.stateTimer <= 0) {
      if (this.stateName === 'pat_reaction' || this.stateName === 'interact') {
        this.releaseSlot();
        this.stateName = 'idle';
        this.stateTimer = 1.6 + secureRandom() * 2.0;
        this.mouthMode = 'auto';
        if (this.clips.idle) this.playClip(this.clips.idle);
        this.hooks.onUpdateUI?.();
      } else if (this.stateName === 'idle') {
        this._pickNextAction();
      }
    }
  }
}
