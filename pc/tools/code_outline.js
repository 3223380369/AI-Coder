'use strict';

const fs = require('fs');
const path = require('path');
const { inside, walk } = require('./_common');

const CODE_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.cs', '.go', '.rs', '.c', '.cc', '.cpp', '.h', '.hpp', '.php', '.rb', '.swift', '.lua']);

function langOf(ext) {
  return ({
    '.js': 'js', '.jsx': 'js', '.ts': 'ts', '.tsx': 'ts', '.mjs': 'js', '.cjs': 'js',
    '.py': 'py', '.java': 'java', '.kt': 'kotlin', '.cs': 'csharp', '.go': 'go', '.rs': 'rust',
    '.c': 'c', '.cc': 'cpp', '.cpp': 'cpp', '.h': 'c', '.hpp': 'cpp', '.php': 'php', '.rb': 'ruby',
    '.swift': 'swift', '.lua': 'lua',
  })[ext] || 'code';
}

const RULES = {
  js: [
    [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, 'function'],
    [/^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/, 'class'],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)\s*=>|function)/, 'function'],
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
    [/^\s*(?:function)\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:local\s+)?function\s+([A-Za-z_]\w*)/, 'function'],
  ],
};

const ROUTE = [
  [/@(?:app|router|blueprint)\.(?:get|post|put|patch|delete|route)\s*\(\s*['"]([^'"]+)['"]/i, 'route'],
  [/\b(?:app|router|server)\.(?:get|post|put|patch|delete|use)\s*\(\s*['"`]([^'"`]+)['"`]/i, 'route'],
  [/@(?:Get|Post|Put|Patch|Delete|Request)Mapping\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']/i, 'route'],
];

function scanFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return null; }
  if (text.length > 1024 * 1024) text = text.slice(0, 1024 * 1024);
  const ext = path.extname(file).toLowerCase();
  const lang = langOf(ext);
  const rules = (RULES[lang] || []).concat(ROUTE);
  const lines = text.split(/\r?\n/);
  const symbols = [];
  for (let i = 0; i < lines.length && symbols.length < 200; i++) {
    const line = lines[i];
    if (!line || line.length > 400) continue;
    if (/^\s*(?:\/\/|#|\*|--)/.test(line)) continue;
    for (const [re, kind] of rules) {
      const m = line.match(re);
      if (m && m[1]) {
        symbols.push({ kind, name: m[1], line: i + 1 });
        break;
      }
    }
    const im = line.match(/^\s*(?:import|from|require|using|package|#include)\s*(?:\(|["']|[\w.]*\s+)?([^\s"';]+)/);
    if (im && symbols.length < 200) symbols.push({ kind: 'import', name: im[1].replace(/[;,)]$/, ''), line: i + 1 });
  }
  return { file, lang, lines: lines.length, symbols };
}

module.exports = {
  name: 'code_outline',
  description: '静态解析代码结构：函数、类、类型、路由、导入和行号。支持 JS/TS/Python/Java/Kotlin/C#/Go/Rust/C/C++/PHP/Ruby/Swift/Lua；只读，不执行。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的文件或目录，默认 .' },
      ext: { type: 'string', description: '可选扩展名过滤，如 .js 或 js,py' },
      max_files: { type: 'integer', description: '最多扫描文件数，默认 80' },
    },
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace || '.');
    const target = inside(ws, args.path || '.');
    const setCap = Number(ctx.settings && ctx.settings.codeMaxFiles);
    const maxFiles = Math.max(1, Number(args.max_files) || (setCap > 0 ? setCap : Number.MAX_SAFE_INTEGER));
    let files = [];
    try {
      if (fs.statSync(target).isDirectory()) files = walk(target, { limit: 4000, depth: 16 });
      else files = [target];
    } catch (e) { return { ok: false, output: e.message }; }
    const exts = String(args.ext || '').split(/[, ]+/).filter(Boolean).map(x => x.startsWith('.') ? x : '.' + x);
    files = files.filter(f => CODE_EXT.has(path.extname(f).toLowerCase()) && (!exts.length || exts.includes(path.extname(f).toLowerCase()))).slice(0, maxFiles);
    if (!files.length) return { ok: false, output: '没有找到可解析的代码文件' };

    const results = files.map(scanFile).filter(Boolean);
    const total = results.reduce((n, r) => n + r.symbols.length, 0);
    const lines = ['解析 ' + results.length + ' 个文件，' + total + ' 个符号'];
    for (const r of results) {
      if (!r.symbols.length) continue;
      lines.push('', path.relative(ws, r.file) + '  [' + r.lang + ', ' + r.lines + ' 行]');
      for (const s of r.symbols.slice(0, 40)) lines.push('  ' + s.line + '  [' + s.kind + '] ' + s.name);
      if (r.symbols.length > 40) lines.push('  … 其余 ' + (r.symbols.length - 40) + ' 个省略');
    }
    return { ok: true, output: lines.join('\n').slice(0, 24000) };
  },
};
