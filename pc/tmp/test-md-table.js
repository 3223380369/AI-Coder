const assert = require('assert');
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function mdTable(src) {
  const lines = src.split('\n');
  const out = [];
  const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => x.trim());
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i];
    const sep = lines[i + 1];
    if (!/^\s*\|.*\|\s*$/.test(head) || !sep || !/^\s*\|\s*:?-{2,}/.test(sep)) {
      out.push(head);
      continue;
    }
    const headCells = cells(head);
    const sepCells = cells(sep);
    if (headCells.length !== sepCells.length) {
      out.push(head);
      continue;
    }
    i += 2;
    const rows = [];
    while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
      const row = cells(lines[i]);
      rows.push('<tr>' + headCells.map((_, k) => '<td>' + (row[k] || '') + '</td>').join('') + '</tr>');
      i++;
    }
    i--;
    out.push('<div class="md-table"><table><thead><tr>' + headCells.map(x => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>');
  }
  return out.join('\n');
}
const input = '## 执行步骤\n\n| 步骤 | 操作 | 结果 |\n|------|------|------|\n| 1 | 创建文件 | 成功 |\n| 2 | 读取验证 | 正确 |\n\n## 验收';
const out = mdTable(esc(input));
assert(out.includes('<div class="md-table">'));
assert(out.includes('<th>步骤</th>'));
assert(out.includes('<td>创建文件</td>'));
assert(!out.includes('|------|'));
console.log('md-table PASS');
