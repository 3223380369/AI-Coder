'use strict';

const fs = require('fs');
const path = require('path');
const store = require('../core/store');
const repomap = require('../core/repomap');
const { inside, walk } = require('./_common');

const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.kts', '.go', '.rs', '.c', '.cc', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb', '.swift', '.vue', '.svelte', '.json', '.md', '.yml', '.yaml', '.toml', '.xml', '.html', '.css', '.scss', '.less', '.sql', '.sh', '.ps1', '.gradle', '.properties', '.txt']);

function langOf(ext) {
  return ({ '.js': 'JS', '.jsx': 'JSX', '.ts': 'TS', '.tsx': 'TSX', '.mjs': 'JS', '.cjs': 'JS', '.py': 'Py', '.java': 'Java', '.kt': 'Kotlin', '.kts': 'Kotlin', '.go': 'Go', '.rs': 'Rust', '.c': 'C', '.cc': 'C++', '.cpp': 'C++', '.h': 'C/C++', '.hpp': 'C++', '.cs': 'C#', '.php': 'PHP', '.rb': 'Ruby', '.swift': 'Swift', '.vue': 'Vue', '.svelte': 'Svelte', '.json': 'JSON', '.md': 'MD', '.yml': 'YAML', '.yaml': 'YAML', '.toml': 'TOML', '.xml': 'XML', '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.less': 'LESS', '.sql': 'SQL', '.sh': 'Shell', '.ps1': 'PowerShell', '.gradle': 'Gradle', '.properties': 'Properties', '.txt': 'Text' })[ext] || ext.replace('.', '').toUpperCase();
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
  description: '扫描工作区生成 Repo Map：符号、行号、全局引用频率和导入边，按查询相关度排序；含文件树、语言、package 脚本、测试与入口线索。适合接手陌生项目、跨文件重构和长任务开始前先定位，不读二进制，不执行命令。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '相对工作区的子目录，根目录用 .' },
      max_files: { type: 'integer', description: '可选，最多索引文件数；0 表示按设置/不限制' },
      budget_chars: { type: 'integer', description: '可选，Repo Map 字符预算；0/省略时按 ctx 与设置动态推导' },
      focus: { type: 'string', description: '可选，关注的功能/符号/文件名，用于排序，例如“登录 会话”' },
      refresh: { type: 'boolean', description: '可选，true 表示忽略缓存全量重扫；平时不用传，改动过的文件会自动重扫' },
    },
    required: [],
  },
  async run(args, ctx) {
    const t0 = Date.now();
    const ws = ctx.workspace || store.workspace();
    const root = inside(ws, String(args.path || '.'));
    if (!fs.existsSync(root)) return { ok: false, output: '目录不存在：' + String(args.path || '.') };
    const settings = ctx.settings || store.getSettings();
    const limit = args.max_files != null ? Number(args.max_files)
      : (Number(settings.codeMaxFiles) > 0 ? Number(settings.codeMaxFiles) : 0);
    // 工作区里常有第三方大源码树，全量扫会十几分钟没有任何回应。
    // 给一个时间上限：到点就把已经扫到的部分交出去，并明说没扫完、建议指定子目录。上限可由设置调整。
    const timeoutSec = Number(settings.codeIndexTimeoutSec) > 0 ? Number(settings.codeIndexTimeoutSec) : 30;
    const budgetMs = timeoutSec * 1000;
    const files = walk(root, { limit, depth: 20 }).filter(f => TEXT_EXT.has(path.extname(f).toLowerCase()));
    // 时间预算只约束“逐个读文件”这段，遍历目录本身花的几秒不该把预算吃光，
    // 否则大目录下会出现“一个文件都没读到就超时”的怪结果。
    const scanStart = Date.now();
    const pkg = packageInfo(root);
    const codeFiles = [];
    const otherRows = [];
    let totalLines = 0;
    let scanned = 0;
    let cutByTime = false;
    const langs = {};
    const tests = [];
    const entries = [];
    for (const abs of files) {
      if (Date.now() - scanStart > budgetMs) { cutByTime = true; break; }
      let st;
      try { st = fs.statSync(abs); } catch (_) { continue; }
      const capMb = Number(settings.readCapMb);
      if (capMb > 0 && st.size > capMb * 1024 * 1024) continue;
      let text = '';
      try { text = fs.readFileSync(abs, 'utf8'); } catch (_) { continue; }
      scanned++;
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      const ext = path.extname(abs).toLowerCase();
      const lines = text.split(/\r?\n/).length;
      totalLines += lines;
      langs[langOf(ext)] = (langs[langOf(ext)] || 0) + 1;
      if (/^(test|tests|__tests__|spec)\//i.test(rel) || /(?:\.test|\.spec)\./i.test(rel)) tests.push(rel);
      if (/^(main|index|app|server|cli)\.(js|ts|py|go|java|rs|kt)$/i.test(path.basename(rel)) || /package\.json$|requirements\.txt$|pyproject\.toml$|go\.mod$|Cargo\.toml$|pom\.xml$|build\.gradle/i.test(rel)) entries.push(rel);
      if (repomap.shouldIndex(abs)) codeFiles.push(abs);
      else otherRows.push('- ' + rel + ' [' + langOf(ext) + ', ' + lines + ' 行]');
    }
    const focus = args.focus != null ? String(args.focus) : String(ctx.userText || '');
    const built = repomap.build(root, { files: codeFiles, query: focus, cache: args.refresh ? false : true });
    const ctxTokens = Number(settings.ctx) > 0 ? Number(settings.ctx) : 16384;
    const autoBudget = Math.round(ctxTokens * 1.2);
    const configured = Number(settings.repoMapBudget);
    let requested = Number(args.budget_chars);
    // Small local models often omit optional numeric args; honor an explicit
    // budget_chars=... in the user turn instead of silently using the auto budget.
    if (!(requested > 0)) {
      const m = /budget_chars\s*[=:：]\s*(\d+)/i.exec(String(ctx.userText || ''));
      if (m) requested = Number(m[1]);
    }
    let budget = requested > 0 ? requested : (configured > 0 ? configured : autoBudget);
    const capRaw = Number(settings.toolOutputCap);
    const cap = capRaw > 0 ? capRaw : Number.MAX_SAFE_INTEGER;
    if (budget > cap) budget = cap;
    const head = [];
    head.push('项目地图：' + (path.relative(ws, root).replace(/\\/g, '/') || '.') + ' · ' + files.length + ' 个文本文件 · ' + totalLines + ' 行 · ' + codeFiles.length + ' 个代码文件');
    if (pkg) head.push('package：' + (pkg.name || '(未命名)') + ' ' + pkg.version + ' · 依赖 ' + pkg.deps + ' + 开发依赖 ' + pkg.devDeps + (pkg.scripts.length ? ' · scripts: ' + pkg.scripts.join(', ') : ''));
    head.push('语言分布：' + Object.keys(langs).sort((a, b) => langs[b] - langs[a]).map(k => k + ' ' + langs[k]).join(' · '));
    if (built.cache) {
      head.push('索引：复用 ' + built.cache.reused + ' 个文件 · 重扫 ' + built.cache.rescanned + ' 个'
        + (built.cache.hit ? '' : ' · 首次建索引')
        + (built.cache.removed ? ' · 移除 ' + built.cache.removed + ' 个已删文件' : '')
        + (built.cache.saved ? '' : ' · 缓存写入失败，本次结果仍可用'));
    }
    if (entries.length) head.push('入口/清单：' + entries.join('、'));
    if (tests.length) head.push('测试线索：' + tests.join('、'));
    else head.push('测试线索：未发现 test/spec 文件，可用 run_tests 自动识别 package 脚本');
    if (cutByTime) {
      head.push('注意：这次只扫到 ' + scanned + ' 个文件就碰到时间上限（' + Math.round((Date.now() - t0) / 1000) + ' 秒 / 上限 ' + timeoutSec
        + ' 秒），剩下的没扫。要看别处请把 path 指到具体子目录，或在设置里调大“代码索引时间上限”。');
    }
    head.push('');
    let output = head.join('\n') + '\n' + repomap.render(built, { budget: Math.max(1, budget - head.join('\n').length), totalBudget: budget });
    if (otherRows.length) {
      const tail = ['', '其他文本文件：'].concat(otherRows);
      const room = cap - output.length;
      if (room > 80) {
        const block = tail.join('\n');
        output += '\n' + (block.length <= room ? block : block.slice(0, room - 40) + '\n…（已按工具输出上限截断）');
      }
    }
    if (cap !== Number.MAX_SAFE_INTEGER && output.length > cap) output = output.slice(0, cap - 260) + '\n…（项目地图已按工具输出上限截断，可指定子目录或调大 toolOutputCap）';
    return { ok: true, output, files: files.length, scanned, cutByTime, codeFiles: codeFiles.length, symbols: built.symbols, edges: built.edges, lines: totalLines, tests: tests.length, budget };
  },
};
