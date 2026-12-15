'use strict';

const fs = require('fs');
const path = require('path');
const store = require('../core/store');
const { inside, walk } = require('./_common');

const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.kts', '.go', '.rs', '.c', '.cc', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb', '.swift', '.vue', '.svelte', '.json', '.md', '.yml', '.yaml', '.toml', '.xml', '.html', '.css', '.scss', '.less', '.sql', '.sh', '.ps1', '.gradle', '.properties', '.txt']);

function langOf(ext) {
  return ({ '.js': 'JS', '.jsx': 'JSX', '.ts': 'TS', '.tsx': 'TSX', '.mjs': 'JS', '.cjs': 'JS', '.py': 'Py', '.java': 'Java', '.kt': 'Kotlin', '.kts': 'Kotlin', '.go': 'Go', '.rs': 'Rust', '.c': 'C', '.cc': 'C++', '.cpp': 'C++', '.h': 'C/C++', '.hpp': 'C++', '.cs': 'C#', '.php': 'PHP', '.rb': 'Ruby', '.swift': 'Swift', '.vue': 'Vue', '.svelte': 'Svelte', '.json': 'JSON', '.md': 'MD', '.yml': 'YAML', '.yaml': 'YAML', '.toml': 'TOML', '.xml': 'XML', '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.less': 'LESS', '.sql': 'SQL', '.sh': 'Shell', '.ps1': 'PowerShell', '.gradle': 'Gradle', '.properties': 'Properties', '.txt': 'Text' })[ext] || ext.replace('.', '').toUpperCase();
}

function symbols(text, ext) {
  const out = [];
  const add = (kind, name) => {
    const n = String(name || '').trim();
    if (!n || out.some(x => x.name === n)) return;
    out.push({ kind, name: n });
  };
  if (/\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte)$/i.test(ext)) {
    let m;
    const re = /(?:export\s+)?(?:default\s+)?(?:async\s+)?(class|function|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
    while ((m = re.exec(text)) && out.length < 18) add(m[1], m[2]);
    const re2 = /(?:^|\n)\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
    while ((m = re2.exec(text)) && out.length < 24) {
      if (!['if', 'for', 'while', 'switch', 'catch', 'function', 'with'].includes(m[1])) add('fn', m[1]);
    }
  } else if (/\.py$/i.test(ext)) {
    const re = /(?:^|\n)\s*(class|def|async\s+def)\s+([A-Za-z_][\w]*)/g;
    let m;
    while ((m = re.exec(text)) && out.length < 22) add(m[1].replace(/\s+/g, ' '), m[2]);
  } else if (/\.(java|kt|kts|cs|php|rb|swift|go|rs|c|cc|cpp|h|hpp)$/i.test(ext)) {
    const re = /(?:^|\n)\s*(?:public\s+|private\s+|protected\s+|static\s+|final\s+|async\s+|export\s+)*(class|interface|enum|struct|trait|func|fn|function|def|void|int|string)\s+([A-Za-z_][\w]*)/g;
    let m;
    while ((m = re.exec(text)) && out.length < 22) add(m[1], m[2]);
  }
  return out;
}

function packageInfo(root) {
  const p = path.join(root, 'package.json');
  if (!fs.existsSync(p)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    return {
      name: j.name || '', version: j.version || '',
      scripts: j.scripts && typeof j.scripts === 'object' ? Object.keys(j.scripts).slice(0, 20) : [],
      deps: Object.keys(j.dependencies || {}).length,
      devDeps: Object.keys(j.devDependencies || {}).length,
    };
  } catch (_) { return null; }
}

module.exports = {
  name: 'project_index',
  description: '扫描工作区生成项目地图：文件树、语言、行数、关键类/函数、package 脚本、测试与入口线索。适合接手陌生项目、跨文件重构和长任务开始前先定位，不读二进制，不执行命令。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '相对工作区的子目录，根目录用 .' },
      max_files: { type: 'integer', description: '可选，最多索引文件数；0 表示按设置/不限制' },
    },
    required: [],
  },
  async run(args, ctx) {
    const ws = ctx.workspace || store.workspace();
    const root = inside(ws, String(args.path || '.'));
    if (!fs.existsSync(root)) return { ok: false, output: '目录不存在：' + String(args.path || '.') };
    const settings = ctx.settings || store.getSettings();
    const limit = args.max_files != null ? Number(args.max_files)
      : (Number(settings.codeMaxFiles) > 0 ? Number(settings.codeMaxFiles) : 0);
    const files = walk(root, { limit, depth: 20 }).filter(f => TEXT_EXT.has(path.extname(f).toLowerCase()));
    const pkg = packageInfo(root);
    const rows = [];
    let totalLines = 0;
    let shown = 0;
    const langs = {};
    const tests = [];
    const entries = [];
    for (const abs of files) {
      let st;
      try { st = fs.statSync(abs); } catch (_) { continue; }
      const capMb = Number(settings.readCapMb);
      if (capMb > 0 && st.size > capMb * 1024 * 1024) continue;
      let text = '';
      try { text = fs.readFileSync(abs, 'utf8'); } catch (_) { continue; }
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      const ext = path.extname(abs).toLowerCase();
      const lines = text.split(/\r?\n/).length;
      totalLines += lines;
      langs[langOf(ext)] = (langs[langOf(ext)] || 0) + 1;
      if (/^(test|tests|__tests__|spec)\//i.test(rel) || /(?:\.test|\.spec)\./i.test(rel)) tests.push(rel);
      if (/^(main|index|app|server|cli)\.(js|ts|py|go|java|rs|kt)$/i.test(path.basename(rel)) || /package\.json$|requirements\.txt$|pyproject\.toml$|go\.mod$|Cargo\.toml$|pom\.xml$|build\.gradle/i.test(rel)) entries.push(rel);
      const syms = symbols(text, ext);
      rows.push('- ' + rel + ' [' + langOf(ext) + ', ' + lines + ' 行]' + (syms.length ? ' · ' + syms.map(x => x.name).join(', ') : ''));
      shown++;
    }
    const head = [];
    head.push('项目地图：' + path.relative(ws, root).replace(/\\/g, '/') + ' · ' + files.length + ' 个文本文件 · ' + totalLines + ' 行');
    if (pkg) head.push('package：' + (pkg.name || '(未命名)') + ' ' + pkg.version + ' · 依赖 ' + pkg.deps + ' + 开发依赖 ' + pkg.devDeps + (pkg.scripts.length ? ' · scripts: ' + pkg.scripts.join(', ') : ''));
    head.push('语言分布：' + Object.keys(langs).sort((a, b) => langs[b] - langs[a]).map(k => k + ' ' + langs[k]).join(' · '));
    if (entries.length) head.push('入口/清单：' + entries.slice(0, 12).join('、'));
    if (tests.length) head.push('测试线索：' + tests.slice(0, 16).join('、') + (tests.length > 16 ? ' …' : ''));
    else head.push('测试线索：未发现 test/spec 文件，可用 run_tests 自动识别 package 脚本');
    head.push('文件与符号：');
    const capRaw = Number(settings.toolOutputCap);
    const cap = capRaw > 0 ? capRaw : Number.MAX_SAFE_INTEGER;
    let output = head.concat(rows).join('\n');
    if (output.length > cap) output = output.slice(0, Math.max(1000, cap - 300)) + '\n…（项目地图已按工具输出上限截断，可指定子目录或调大 toolOutputCap）';
    return { ok: true, output, files: files.length, lines: totalLines, tests: tests.length };
  },
};
