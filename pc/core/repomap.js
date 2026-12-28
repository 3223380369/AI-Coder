'use strict';

// Lightweight repo map: symbol extraction + reference frequency + import graph.
// No native/tree-sitter dependency, so it works on a fresh Windows machine.
const fs = require('fs');
const path = require('path');
const indexCache = require('./index-cache');

const CODE_EXT = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.kts',
  '.cs', '.go', '.rs', '.c', '.cc', '.cpp', '.h', '.hpp', '.php', '.rb',
  '.swift', '.lua', '.vue', '.svelte',
]);

const LANG = {
  '.js': 'JS', '.jsx': 'JSX', '.ts': 'TS', '.tsx': 'TSX', '.mjs': 'JS', '.cjs': 'JS',
  '.py': 'Py', '.java': 'Java', '.kt': 'Kotlin', '.kts': 'Kotlin', '.cs': 'C#',
  '.go': 'Go', '.rs': 'Rust', '.c': 'C', '.cc': 'C++', '.cpp': 'C++', '.h': 'C/C++',
  '.hpp': 'C++', '.php': 'PHP', '.rb': 'Ruby', '.swift': 'Swift', '.lua': 'Lua',
  '.vue': 'Vue', '.svelte': 'Svelte',
};

const RULES = {
  js: [
    [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, 'function'],
    [/^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/, 'class'],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)\s*=>|function)/, 'function'],
    [/^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/, 'function'],
    [/^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/, 'type'],
  ],
  py: [
    [/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*class\s+([A-Za-z_]\w*)/, 'class'],
  ],
  java: [
    [/^\s*(?:public|private|protected|internal|open|abstract|final|static|sealed|data|enum|annotation|interface|class)\s+.*\b(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/, 'class'],
    [/^\s*(?:public|private|protected|internal|static|final|synchronized|abstract|native|override|open|suspend|inline|operator|infix|tailrec|external|actual|expect)\s+[^=;{]*\b([A-Za-z_]\w*)\s*\(/, 'method'],
  ],
  csharp: [
    [/^\s*(?:public|private|protected|internal|static|sealed|abstract|partial|record|interface|class|enum)\s+.*\b(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/, 'class'],
    [/^\s*(?:public|private|protected|internal|static|async|virtual|override|sealed|abstract|extern|unsafe|partial)\s+[^=;{]*\b([A-Za-z_]\w*)\s*\(/, 'method'],
  ],
  go: [
    [/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/, 'function'],
    [/^\s*type\s+([A-Za-z_]\w*)\s+(?:struct|interface)/, 'type'],
  ],
  rust: [
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|union)\s+([A-Za-z_]\w*)/, 'type'],
  ],
  c: [
    [/^\s*(?:static\s+)?(?:inline\s+)?[A-Za-z_][\w<>:*&]*\s+([A-Za-z_]\w*)\s*\([^;]*$/, 'function'],
    [/^\s*(?:typedef\s+)?(?:struct|union|enum)\s+([A-Za-z_]\w*)/, 'type'],
  ],
  cpp: [
    [/^\s*(?:static\s+)?(?:inline\s+)?[A-Za-z_][\w<>:*&]*\s+([A-Za-z_]\w*)\s*\([^;]*$/, 'function'],
    [/^\s*(?:class|struct|enum|union)\s+([A-Za-z_]\w*)/, 'type'],
    [/^\s*(?:namespace)\s+([A-Za-z_]\w*)/, 'namespace'],
  ],
  php: [
    [/^\s*(?:public|private|protected|static|final|abstract)?\s*(?:function)\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:class|interface|trait|enum)\s+([A-Za-z_]\w*)/, 'class'],
  ],
  ruby: [
    [/^\s*(?:def)\s+([A-Za-z_]\w*[?!]?)/, 'function'],
    [/^\s*(?:class|module)\s+([A-Za-z_]\w*)/, 'class'],
  ],
  swift: [
    [/^\s*(?:func)\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:class|struct|enum|protocol|actor)\s+([A-Za-z_]\w*)/, 'type'],
  ],
  lua: [
    [/^\s*(?:local\s+)?function\s+([A-Za-z_]\w*)/, 'function'],
  ],
};

const ROUTE = [
  [/@(?:app|router|blueprint)\.(?:get|post|put|patch|delete|route)\s*\(\s*['"]([^'"]+)['"]/i, 'route'],
  [/\b(?:app|router|server)\.(?:get|post|put|patch|delete|use)\s*\(\s*['"`]([^'"`]+)['"`]/i, 'route'],
  [/@(?:Get|Post|Put|Patch|Delete|Request)Mapping\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']/i, 'route'],
];

const IMPORT_RE = /^\s*(?:import|from|require|using|package|#include)\s*(?:\(|["']|[\w.]*\s+)?([^\s"';,)]+)/;
const IDENT_RE = /[A-Za-z_$][\w$]*/g;
const RESOLVE_EXT = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.cs', '.go', '.rs', '.php', '.rb', '.swift', '.lua', '.vue', '.svelte'];
const VENDOR_PATH = /(?:^|[/\\])(?:assets|vendor|third[_-]?party|generated|dist|build|out|coverage)(?:[/\\]|$)/i;
const MINIFIED_NAME = /(?:\.min|[-.][0-9a-f]{8,}|bundle|worker[-.][A-Za-z0-9_-]{8,})\.[jt]s$/i;

function langOf(ext) {
  return LANG[ext] || ext.replace('.', '').toUpperCase();
}

function isCode(file) {
  return CODE_EXT.has(path.extname(file).toLowerCase());
}

function shouldIndex(file) {
  if (!isCode(file)) return false;
  if (VENDOR_PATH.test(file) || MINIFIED_NAME.test(file)) return false;
  return true;
}

function scanFile(abs) {
  let text;
  try { text = fs.readFileSync(abs, 'utf8'); } catch (_) { return null; }
  const ext = path.extname(abs).toLowerCase();
  const lang = langOf(ext);
  const kind = ({
    '.js': 'js', '.jsx': 'js', '.ts': 'js', '.tsx': 'js', '.mjs': 'js', '.cjs': 'js',
    '.py': 'py', '.java': 'java', '.kt': 'java', '.kts': 'java', '.cs': 'csharp',
    '.go': 'go', '.rs': 'rust', '.c': 'c', '.cc': 'cpp', '.cpp': 'cpp', '.h': 'c',
    '.hpp': 'cpp', '.php': 'php', '.rb': 'ruby', '.swift': 'swift', '.lua': 'lua',
    '.vue': 'js', '.svelte': 'js',
  })[ext] || '';
  const rules = (RULES[kind] || []).concat(ROUTE);
  const lines = text.split(/\r?\n/);
  const symbols = [];
  const imports = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim() || line.length > 500) continue;
    if (/^\s*(?:\/\/|#|\*|--)/.test(line)) continue;
    let matched = false;
    for (const [re, type] of rules) {
      const m = line.match(re);
      if (!m || !m[1]) continue;
      const name = String(m[1]).trim();
      if (!name || seen.has(type + ':' + name)) continue;
      seen.add(type + ':' + name);
      symbols.push({ kind: type, name, line: i + 1, sig: line.trim() });
      matched = true;
      break;
    }
    const im = line.match(IMPORT_RE);
    if (im && im[1]) imports.push({ spec: im[1].replace(/^['"`<]+|['"`>;,)]+$/g, ''), line: i + 1 });
    const req = line.match(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/);
    if (req && req[1]) imports.push({ spec: req[1], line: i + 1 });
    if (!matched && !im) continue;
  }
  const tokens = new Map();
  const re = new RegExp(IDENT_RE.source, 'g');
  let m;
  while ((m = re.exec(text))) tokens.set(m[0], (tokens.get(m[0]) || 0) + 1);
  return { abs, lang, lines: lines.length, symbols, imports, tokens, bytes: Buffer.byteLength(text) };
}

function resolveSpec(fromAbs, spec, fileSet) {
  if (!spec || !/^[./]/.test(spec)) return '';
  const base = path.resolve(path.dirname(fromAbs), spec);
  const candidates = [base, ...RESOLVE_EXT.map(x => base + x), ...RESOLVE_EXT.map(x => path.join(base, 'index' + x))];
  for (const c of candidates) {
    if (fileSet.has(c)) return c;
  }
  return '';
}

function tokensFromQuery(q) {
  const out = [];
  const seen = new Set();
  const text = String(q || '').toLowerCase();
  const re = /[\p{L}\p{N}_$.-]{2,}/gu;
  let m;
  while ((m = re.exec(text))) {
    const t = m[0].replace(/^[.-]+|[.-]+$/g, '');
    if (!t || t.length < 2 || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  // Keep the whole CJK phrase as a weak path hint when the user writes Chinese.
  if (/[\u4e00-\u9fff]/.test(text) && !seen.has(text)) out.push(text);
  return out;
}

function build(root, opts) {
  opts = opts || {};
  const files = Array.isArray(opts.files) ? opts.files : [];
  const fileSet = new Set(files.map(f => path.resolve(f)));
  const scanned = [];
  let cacheInfo = null;
  if (opts.cache === false) {
    for (const f of files) {
      const s = scanFile(f);
      if (s) scanned.push(s);
    }
  } else {
    // 增量：指纹没变就直接复用上次解析结果，只重扫新增和改动过的文件。
    const prior = indexCache.load(root, opts);
    const nextMap = {};
    let reused = 0;
    let rescanned = 0;
    for (const f of files) {
      let st;
      try { st = fs.statSync(f); } catch (_) { continue; }
      const rel = path.relative(root, f).replace(/\\/g, '/');
      const fp = indexCache.fingerprint(st);
      const old = prior.files[rel];
      if (old && old.fp === fp && old.lang) {
        const dec = indexCache.decodeEntry(old, f);
        dec.fp = fp;
        scanned.push(dec);
        nextMap[rel] = old;
        reused++;
        continue;
      }
      const s = scanFile(f);
      if (!s) continue;
      s.fp = fp;
      scanned.push(s);
      nextMap[rel] = indexCache.encodeEntry(s);
      rescanned++;
    }
    const saved = indexCache.save(root, nextMap, opts);
    cacheInfo = { reused, rescanned, hit: prior.hit, saved: !!saved.ok, cacheFile: saved.path, removed: Object.keys(prior.files).filter(k => !nextMap[k]).length };
  }
  const globalFreq = new Map();
  for (const f of scanned) {
    for (const [k, v] of f.tokens) globalFreq.set(k, (globalFreq.get(k) || 0) + v);
    for (const s of f.symbols) s.freq = 0;
  }
  for (const f of scanned) {
    for (const s of f.symbols) s.freq = globalFreq.get(s.name) || 0;
  }
  const inbound = new Map();
  for (const f of scanned) {
    for (const im of f.imports) {
      const to = resolveSpec(f.abs, im.spec, fileSet);
      if (!to) continue;
      inbound.set(to, (inbound.get(to) || 0) + 1);
    }
  }
  const qs = tokensFromQuery(opts.query || '');
  const rows = scanned.map(f => {
    const rel = path.relative(root, f.abs).replace(/\\/g, '/');
    const lower = rel.toLowerCase();
    let score = 0;
    for (const q of qs) {
      if (lower.includes(q)) score += 6;
      for (const s of f.symbols) if (s.name.toLowerCase() === q || s.name.toLowerCase().includes(q)) score += 3;
    }
    for (const s of f.symbols) {
      const freq = globalFreq.get(s.name) || 0;
      // A symbol defined once and never referenced is weak; a shared symbol is strong.
      score += Math.min(freq, 100) * (s.kind === 'import' ? 0.05 : 0.35);
    }
    score += Math.min(inbound.get(f.abs) || 0, 30) * 0.8;
    if (/^(?:test|tests|__tests__|spec)[/\\]|\\.(?:test|spec)\\./.test(rel)) score += 0.8;
    if (/^(?:main|index|app|server|cli)\./.test(path.basename(rel))) score += 1.2;
    if (/^(?:README|package\.json|Cargo\.toml|go\.mod|pom\.xml|build\.gradle)/i.test(path.basename(rel))) score += 1;
    return { file: f, rel, score };
  }).sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));

  const symbolFreq = [];
  for (const f of scanned) for (const s of f.symbols) symbolFreq.push({ name: s.name, kind: s.kind, rel: path.relative(root, f.abs).replace(/\\/g, '/'), freq: globalFreq.get(s.name) || 0, line: s.line });
  symbolFreq.sort((a, b) => b.freq - a.freq || a.name.localeCompare(b.name));

  return { files: scanned.length, symbols: symbolFreq.length, edges: Array.from(inbound.values()).reduce((a, b) => a + b, 0), rows, symbolFreq, cache: cacheInfo };
}

function render(built, opts) {
  const budget = Math.max(1, Number(opts.budget) || 0);
  const totalBudget = Number(opts.totalBudget) > 0 ? Number(opts.totalBudget) : budget;
  const head = [];
  head.push('Repo Map（符号图 + 引用频率 + 导入边）：' + built.files + ' 个代码文件 · ' + built.symbols + ' 个符号 · ' + built.edges + ' 条导入边');
  head.push('预算：' + totalBudget + ' 字符；按查询相关度和全局引用频率排序。');
  const out = head.slice();
  let used = out.join('\n').length;
  // Symbol density adapts to both budget and file count; no fixed per-file cap.
  const perFile = Math.max(2, Math.round(Math.sqrt(budget / Math.max(1, built.files))));
  for (const row of built.rows) {
    const f = row.file;
    const syms = f.symbols
      .filter(s => String(s.name || '').length >= 2 && (Number(s.freq) >= 2 || s.kind === 'function' || s.kind === 'class' || s.kind === 'type' || s.kind === 'route'))
      .sort((a, b) => ((b.freq || 0) - (a.freq || 0)) || a.line - b.line)
      .slice(0, perFile);
    const line = '- ' + row.rel + ' [' + f.lang + ', ' + f.lines + ' 行, score ' + row.score.toFixed(1) + ']';
    const parts = [line];
    for (const s of syms) {
      const text = '  L' + s.line + ' [' + s.kind + '] ' + s.name + (s.freq > 1 ? ' ×' + s.freq : '');
      parts.push(text.length > 260 ? text.slice(0, 260) + '…' : text);
    }
    const block = parts.join('\n');
    if (used + block.length + 2 > budget) {
      if (out.length === head.length) {
        out.push(block.slice(0, Math.max(40, budget - used - 2)) + '\n…（预算不足，已截断；可调大 Repo Map 预算或 ctx）');
      }
      break;
    }
    out.push(block);
    used += block.length + 2;
  }
  if (out.length === head.length) out.push('- 未发现可用代码文件');
  return out.join('\n');
}

module.exports = { CODE_EXT, isCode, shouldIndex, build, render, tokensFromQuery, scanFile };
