'use strict';

// 长对话压缩：不直接丢掉最早的消息，而是把其中的目标、决定、涉及文件、
// 执行过的命令和未解决问题压成可读摘要，继续放进 system prompt。
// 纯本地、确定性，不额外调用模型；摘要长度按当前上下文预算动态计算。

function textOf(m) {
  if (!m) return '';
  if (Array.isArray(m.content)) return m.content.map(c => (c && (c.text || c.content)) || '').join('\n');
  return String(m.content != null ? m.content : (m.text || ''));
}

function clean(s) {
  return String(s || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[工具结果\][\s\S]*?$/i, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function oneLine(s, max) {
  const t = clean(s).replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (!max || t.length <= max) return t;
  return t.slice(0, max).replace(/[，,。；;：:\s]+$/, '') + '…';
}

function pushUnique(list, value, limit) {
  const v = String(value || '').trim();
  if (!v) return;
  if (list.includes(v)) return;
  list.push(v);
  const n = Math.max(1, Number(limit) || 20);
  while (list.length > n) list.shift();
}

function collectFiles(text, out, limit) {
  const re = /(?:[A-Za-z]:[\\/])?(?:[\w.-]+[\\/])*[\w-]+\.(?:js|jsx|ts|tsx|mjs|cjs|py|java|kt|kts|go|rs|c|cc|cpp|h|hpp|cs|php|rb|swift|vue|svelte|json|md|ya?ml|toml|xml|html|css|scss|less|sql|sh|ps1|gradle|properties)\b/gi;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const f = String(m[0]).replace(/^[.][\\/]/, '').replace(/\\/g, '/');
    if (f.length > 160) continue;
    if (/^(?:https?|file):/i.test(f)) continue;
    pushUnique(out, f, limit);
  }
}

function collectUrls(text, out, limit) {
  const re = /https?:\/\/[^\s<>"'）)】]+/gi;
  let m;
  while ((m = re.exec(String(text || '')))) pushUnique(out, m[0].replace(/[.,;，。；]+$/, ''), limit);
}

function collectCommands(text, out, limit) {
  const re = /(?:^|\n)\s*(?:\$|>)?\s*((?:npm|pnpm|yarn|npx|node|python|py|pip|pytest|cargo|go|mvn|gradle|\.\/gradlew|git|java|javac|adb)\b[^\n]{0,180})/gi;
  let m;
  while ((m = re.exec(String(text || '')))) pushUnique(out, m[1].trim(), limit);
}

function summarize(list, settings, budget) {
  const s = settings || {};
  if (s.memorySummaryEnabled === false) return '';
  const ratio = Math.min(1, Math.max(0.01, Number(s.memorySummaryRatio) || 0.2));
  const maxChars = Math.max(800, Math.floor(Math.max(2048, Number(budget) || 8192) * ratio));
  const goals = [];
  const decisions = [];
  const files = [];
  const commands = [];
  const urls = [];
  const issues = [];
  const limit = 16;

  for (const m of (list || [])) {
    const role = m && m.role;
    const raw = textOf(m);
    if (!raw || /^\s*\[工具结果\]/.test(raw)) continue;
    if (role === 'user') {
      const t = oneLine(raw, 240);
      if (/^(?:继续|好的|嗯|收到|ok|okay|yes|no|可以|行|好)$/i.test(t)) continue;
      pushUnique(goals, t, limit);
      if (/[?？]|是否|为什么|怎么|如何|能不能|有没有|待办|TODO|还没|未完成/.test(raw)) pushUnique(issues, t, 8);
      collectFiles(raw, files, limit);
      collectUrls(raw, urls, limit);
      collectCommands(raw, commands, 8);
    } else if (role === 'assistant') {
      const t = oneLine(raw, 260);
      if (!t) continue;
      if (/结论|决定|已(?:修改|写入|完成|修复|验证|推送|构建)|方案|改为|采用|最终|下一步|风险|注意/.test(raw)) {
        pushUnique(decisions, t, limit);
      } else if (decisions.length < 3) {
        pushUnique(decisions, t, 6);
      }
      collectFiles(raw, files, limit);
      collectUrls(raw, urls, 6);
      collectCommands(raw, commands, 8);
    }
  }

  const parts = [];
  if (goals.length) parts.push('目标与请求：\n- ' + goals.map(x => oneLine(x, 220)).join('\n- '));
  if (decisions.length) parts.push('已确定/记录（不等于已验证完成）：\n- ' + decisions.map(x => oneLine(x, 240)).join('\n- '));
  if (files.length) parts.push('涉及文件：' + files.slice(-16).join('、'));
  if (commands.length) parts.push('执行过的命令：\n- ' + commands.slice(-6).join('\n- '));
  if (issues.length) parts.push('仍需注意/未解决：\n- ' + issues.slice(-6).join('\n- '));
  if (urls.length) parts.push('关键来源：' + urls.slice(-4).join(' '));
  let out = parts.join('\n\n');
  if (out.length > maxChars) out = out.slice(0, maxChars).replace(/[，,。；;：:\s]+$/, '') + '\n…（摘要已按上下文比例裁剪）';
  return out || ('早期 ' + (list || []).length + ' 条消息已压缩；没有提取到明确的目标或决定。');
}

function block(summary, count) {
  if (!summary) return '';
  return '\n\n[长期对话摘要]（早期 ' + Math.max(0, Number(count) || 0) + ' 条消息已压缩；这是任务上下文记录，不是完整历史。未列出的进度、结论和文件不要假定已完成，必须以当前文件和运行结果为准。）\n' + summary;
}

module.exports = { summarize, block, textOf };
