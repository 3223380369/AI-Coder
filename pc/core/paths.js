'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

function appRoot() {
  return path.resolve(__dirname, '..');
}

function exists(p) {
  try { return !!p && fs.existsSync(p); } catch (_) { return false; }
}

function isDir(p) {
  try { return exists(p) && fs.statSync(p).isDirectory(); } catch (_) { return false; }
}

function expand(input) {
  let p = String(input || '').trim();
  if (!p) return '';
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) p = path.join(os.homedir(), p.slice(2));
  p = p.replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (m, name) => process.env[name] || m);
  p = p.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, name) => process.env[name] || m);
  if (!path.isAbsolute(p)) p = path.join(appRoot(), p);
  return path.resolve(p);
}

function workspaceCandidates(settings, dataDir) {
  settings = settings || {};
  const out = [];
  const add = (raw, source) => {
    const p = expand(raw);
    if (!p) return;
    if (!out.some(x => x.path.toLowerCase() === p.toLowerCase())) out.push({ path: p, source });
  };
  add(settings.workspace, '设置');
  add(process.env.AICODER_WORKSPACE, 'AICODER_WORKSPACE');
  add(path.join(dataDir || appRoot(), 'workspace'), '数据目录');
  add(path.join(appRoot(), 'workspace'), '随包工作区');
  return out;
}

function resolveWorkspace(settings, dataDir) {
  const configured = expand(settings && settings.workspace);
  const candidates = workspaceCandidates(settings, dataDir);
  const hit = candidates.find(x => isDir(x.path));
  const fallback = path.join(dataDir || appRoot(), 'workspace');
  const effective = hit ? hit.path : fallback;
  return {
    configured,
    configuredExists: !!configured && isDir(configured),
    effective,
    source: hit ? hit.source : '新建数据目录',
    fallbackUsed: !!configured && (!hit || hit.path !== configured),
    candidates: candidates.map(x => ({ path: x.path, source: x.source, exists: isDir(x.path) })),
  };
}

function modelDirInfo(settings, dataDir) {
  settings = settings || {};
  const raw = Array.from(new Set((settings.modelDirs || [])
    .concat(String(process.env.AICODER_MODEL_DIRS || '').split(path.delimiter))
    .concat([path.join(dataDir || appRoot(), 'models')])));
  const dirs = raw.map(expand).filter(Boolean);
  const items = dirs.map(p => ({ path: p, exists: isDir(p) }));
  return { items, existing: items.filter(x => x.exists).map(x => x.path), missing: items.filter(x => !x.exists).map(x => x.path) };
}

function info(p) {
  try {
    const st = fs.statSync(p);
    return { path: p, exists: true, dir: st.isDirectory(), size: st.size };
  } catch (_) { return { path: p, exists: false, dir: false, size: 0 }; }
}

module.exports = { appRoot, expand, exists, isDir, workspaceCandidates, resolveWorkspace, modelDirInfo, info };
