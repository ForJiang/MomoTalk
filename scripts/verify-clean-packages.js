'use strict';

/**
 * Verifies zero .glb / .gltf 3D model files exist inside synced Web/iOS/Android directories
 * AND inspects ZIP Central Directory entries inside built .apk / .ipa / .zip packages.
 */
const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const WORKSPACE_DIR = path.resolve(PROJECT_DIR, '..');

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

/**
 * Pure-Node ZIP Central Directory entry lister (works on .apk, .zip, .ipa with zero dependencies).
 */
function listZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  const minEocd = 22;
  if (buf.length < minEocd) return [];
  const searchStart = Math.max(0, buf.length - 65557);
  let eocdOff = -1;
  for (let i = buf.length - minEocd; i >= searchStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) return [];
  const totalEntries = buf.readUInt16LE(eocdOff + 10);
  const cdOffset = buf.readUInt32LE(eocdOff + 16);
  const names = [];
  let ptr = cdOffset;
  for (let n = 0; n < totalEntries && ptr + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const nameStart = ptr + 46;
    if (nameStart + nameLen <= buf.length) {
      names.push(buf.toString('utf8', nameStart, nameStart + nameLen));
    }
    ptr = nameStart + nameLen + extraLen + commentLen;
  }
  return names;
}

function isForbiddenModelPath(p) {
  return /\.(glb|gltf)$/i.test(String(p || '').trim());
}

function verifyCleanPackages(opts = {}) {
  const projectDir = opts.projectDir || PROJECT_DIR;
  const workspaceDir = opts.workspaceDir || path.resolve(projectDir, '..');

  const scanDirs = [
    projectDir,
    path.join(workspaceDir, 'Web'),
    path.join(workspaceDir, 'android', 'app', 'src', 'main', 'assets'),
  ];

  const archiveSearchRoots = [
    path.join(workspaceDir, 'android', 'app', 'build', 'outputs', 'apk'),
    path.join(projectDir, 'dist'),
  ];

  const dirViolations = [];
  let scannedFiles = 0;

  for (const d of scanDirs) {
    if (!fs.existsSync(d)) continue;
    const files = walkFiles(d);
    scannedFiles += files.length;
    for (const f of files) {
      if (isForbiddenModelPath(f)) dirViolations.push(f);
    }
  }

  const archiveViolations = [];
  const inspectedArchives = [];
  let totalArchiveEntries = 0;

  for (const r of archiveSearchRoots) {
    if (!fs.existsSync(r)) continue;
    for (const f of walkFiles(r)) {
      if (!/\.(apk|zip|ipa)$/i.test(f)) continue;
      const entries = listZipEntries(f);
      totalArchiveEntries += entries.length;
      inspectedArchives.push({ archive: f, entries: entries.length });
      for (const e of entries) {
        if (isForbiddenModelPath(e)) {
          archiveViolations.push(`${f}!/${e}`);
        }
      }
    }
  }

  return {
    ok: dirViolations.length === 0 && archiveViolations.length === 0,
    glbCount: dirViolations.concat(archiveViolations).filter((x) => /\.glb$/i.test(x)).length,
    gltfCount: dirViolations.concat(archiveViolations).filter((x) => /\.gltf$/i.test(x)).length,
    scannedFiles,
    inspectedArchives,
    totalArchiveEntries,
    violations: dirViolations.concat(archiveViolations),
  };
}

if (require.main === module) {
  const report = verifyCleanPackages();
  console.log(
    `[verify:no-glb] Scanned ${report.scannedFiles} workspace/bundle files and ${report.totalArchiveEntries} entries across ${report.inspectedArchives.length} package(s).`
  );
  for (const a of report.inspectedArchives) {
    console.log(`  - Archive: ${a.archive} (${a.entries} entries)`);
  }
  console.log(`[verify:no-glb] .glb=${report.glbCount}, .gltf=${report.gltfCount}`);
  if (!report.ok) {
    console.error('[verify:no-glb] FORBIDDEN .glb/.gltf FOUND:', report.violations);
    process.exit(1);
  }
}

module.exports = {
  verifyCleanPackages,
  listZipEntries,
};
