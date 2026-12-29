'use strict';

const fs = require('fs');
const path = require('path');
const { inside, walk } = require('./_common');

const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.cs', '.go', '.rs', '.c', '.cc', '.cpp', '.h', '.hpp', '.php', '.rb', '.swift', '.lua', '.sh', '.ps1', '.bat', '.html', '.htm', '.vue', '.svelte', '.sql', '.yml', '.yaml', '.json', '.xml', '.gradle', '.properties', '.env', '.toml']);

const RULES = [
  [/\beval\s*\(/, 'high', '动态执行 eval，输入可控时会变成任意代码执行'],
  [/\bnew\s+Function\s*\(/, 'high', 'new Function 等同动态代码执行，避免拼接外部输入'],
  [/\b(?:exec|execSync|spawnSync)\s*\([^\n]*\$\{/, 'high', '命令参数由模板字符串拼接，存在命令注入风险'],
  [/\b(?:child_process|subprocess)[^\n]*\b(?:exec|execSync|Popen)\s*\(/, 'medium', '调用外部命令；确认参数不来自用户输入，优先使用参数数组而非 shell'],
  [/\bos\.system\s*\(/, 'high', 'os.system 走 shell，拼接输入会导致命令注入'],
  [/subprocess[^\n]*shell\s*=\s*True/, 'high', 'subprocess 开启 shell，避免拼接不可信参数'],
  [/\bpickle\.loads?\s*\(/, 'high', 'pickle 反序列化不可信数据可导致代码执行'],
  [/\byaml\.load\s*\(/, 'medium', 'yaml.load 对不可信内容不安全，改用 safe_load'],
  [/\bverify\s*=\s*False/, 'medium', '关闭了 TLS 证书校验，容易被中间人攻击'],
  [/createHash\s*\(\s*['"](?:md5|sha1)['"]/, 'medium', 'MD5/SHA1 不适合口令或签名，改用 SHA-256/bcrypt/Argon2'],
  [/innerHTML\s*=|dangerouslySetInnerHTML|document\.write\s*\(/, 'medium', '直接写入 HTML，未转义时存在 XSS'],
  [/\b(?:execute|query)\s*\([^\n]*(?:\+|\$\{)/, 'high', 'SQL 由字符串拼接，使用参数化查询'],
  [/\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^\n]*\b(?:FROM|INTO|SET)\b[^\n]*(?:\+|\$\{)/i, 'high', 'SQL 由字符串拼接，使用参数化查询'],
  [/path\.join\s*\([^\n]*(?:req\.|request\.|params\.|query\.)/, 'medium', '路径拼接用户输入，需规范化并限制在工作目录内'],
  [/\$where|\$regex\s*:/, 'medium', 'MongoDB 查询使用 $where/$regex，注意 NoSQL 注入'],
  [/Access-Control-Allow-Origin[^\n]*\*/, 'medium', 'CORS 允许任意来源，确认是否真的需要'],
  [/BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY/, 'critical', '仓库中出现私钥，立即移除并轮换'],
  [/(?:password|passwd|pwd)\s*[:=]\s*['"][^'"]{4,}/i, 'high', '疑似硬编码口令，改用环境变量或密钥管理'],
  [/(?:api[_-]?key|access[_-]?key|secret[_-]?key|client[_-]?secret)\s*[:=]\s*['"][^'"]{8,}/i, 'high', '疑似硬编码密钥，改用环境变量或密钥管理'],
  [/(?:auth[_-]?token|access[_-]?token|bearer)\s*[:=]\s*['"][^'"]{12,}/i, 'high', '疑似硬编码令牌，改用环境变量或密钥管理'],
  [/\bTODO[^\n]*(?:security|auth|permission|validate|sanitize)/i, 'info', '安全相关 TODO，确认上线前处理'],
];

function redact(line) {
  return String(line).replace(/(['"`])[^'"`]{8,}\1/g, '$1***$1').slice(0, 240);
}

module.exports = {
  name: 'security_audit',
  description: '本机代码安全审计（防御性，不做攻击/爆破/端口扫描）：扫描命令注入、SQL 注入、XSS、反序列化、路径穿越、TLS 校验、硬编码密钥、弱加密等问题，输出文件、行号和修复建议。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '工作区内的文件或目录，默认 .' },
      min_severity: { type: 'string', enum: ['info', 'low', 'medium', 'high', 'critical'], description: '最低严重级别，默认 info' },
      max_files: { type: 'integer', description: '最多扫描文件数，默认 200' },
    },
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace || '.');
    const target = inside(ws, args.path || '.');
    const maxFiles = Math.max(1, Math.min(1000, Number(args.max_files) || 200));
    const rank = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
    const min = rank[String(args.min_severity || 'info')] == null ? 0 : rank[String(args.min_severity || 'info')];

    let files = [];
    try {
      if (fs.statSync(target).isDirectory()) files = walk(target, { limit: 4000, depth: 16 });
      else files = [target];
    } catch (e) { return { ok: false, output: e.message }; }
    files = files.filter(f => TEXT_EXT.has(path.extname(f).toLowerCase()) || path.basename(f).startsWith('.env')).slice(0, maxFiles);

    const findings = [];
    for (const file of files) {
      let text;
      try {
        const buf = fs.readFileSync(file);
        if (buf.length > 512 * 1024 || buf.includes(0)) continue;
        text = buf.toString('utf8');
      } catch (_) { continue; }
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length && findings.length < 300; i++) {
        const line = lines[i];
        if (!line || line.length > 600) continue;
        if (/^\s*(?:\/\/|#|\*|--)/.test(line)) continue;
        for (const [re, sev, msg] of RULES) {
          if (rank[sev] < min) continue;
          if (!re.test(line)) continue;
          // 已经转义/使用 textContent 的 innerHTML 行不报，减少噪音。
          if (/innerHTML|dangerouslySetInnerHTML|document\.write/.test(line) && (/esc\(|sanitize|DOMPurify|md\(|textContent/.test(line) || /innerHTML\s*=\s*(['"])\s*\1/.test(line) || (/innerHTML\s*=\s*['"][^$]*['"]/.test(line) && !/\+/.test(line)))) continue;
          const secret = /password|passwd|pwd|api[_-]?key|access[_-]?key|secret|token|PRIVATE\s+KEY/i.test(msg);
          findings.push({ file: path.relative(ws, file), line: i + 1, sev, msg, text: secret ? redact(line.trim()) : line.trim().slice(0, 200) });
          break;
        }
      }
      if (findings.length >= 300) break;
    }

    const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    for (const f of findings) counts[f.sev]++;
    const summary = '扫描 ' + files.length + ' 个文件，发现 ' + findings.length + ' 条：critical ' + counts.critical + ' / high ' + counts.high + ' / medium ' + counts.medium + ' / low ' + counts.low + ' / info ' + counts.info;
    if (!findings.length) return { ok: true, output: summary + '\n未命中已知高风险模式。注意这只是静态模式扫描，不能替代人工审计。' };
    const lines = [summary, ''];
    for (const f of findings.sort((a, b) => rank[b.sev] - rank[a.sev]).slice(0, 160)) {
      lines.push('[' + f.sev + '] ' + f.file + ':' + f.line + '  ' + f.msg);
      lines.push('    ' + f.text);
    }
    if (findings.length > 160) lines.push('… 其余 ' + (findings.length - 160) + ' 条省略，缩小 path 或提高 min_severity 再扫。');
    lines.push('', '这是防御性静态审计，不包含漏洞利用、爆破或端口扫描；确认修复后再上线。');
    return { ok: true, output: lines.join('\n').slice(0, 26000) };
  },
};
