'use strict';

const fs = require('fs');
const path = require('path');
const store = require('../core/store');
const textMatch = require('../core/text-match');

function countOccurrences(hay, needle) {
  if (!needle) return 0;
  let n = 0;
  let i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
}

function lineCount(s) { return String(s || '').split(/\r?\n/).length; }

module.exports = {
  name: 'multi_edit',
  description: '一次事务性修改多个文件/多个位置：先全部校验 old 是否唯一匹配，任一失败就整批不写盘；支持备份、回滚和 dry_run 预览。适合跨文件重构、批量替换、修一组相关 bug，比逐文件 write_file 更安全省 token。',
  parameters: {
    type: 'object',
    properties: {
      edits: {
        type: 'array',
        description: '编辑列表，每项 {path, old, new, replace_all?}；old 必须与文件原文完全一致',
        items: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            old: { type: 'string' },
            new: { type: 'string' },
            replace_all: { type: 'boolean' },
          },
          required: ['path', 'old', 'new'],
        },
      },
      dry_run: { type: 'boolean', description: 'true 只校验并报告，不写盘' },
      backup: { type: 'boolean', description: '写盘前是否保留 .bak-时间戳 备份，默认 true' },
    },
    required: ['edits'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace || store.workspace();
    const edits = Array.isArray(args.edits) ? args.edits : [];
    if (!edits.length) return { ok: false, output: 'edits 不能为空' };
    const settings = ctx.settings || store.getSettings();
    const maxOps = Number(settings.multiEditMaxOps);
    if (maxOps > 0 && edits.length > maxOps) return { ok: false, output: '单次编辑数量 ' + edits.length + ' 超过设置 multiEditMaxOps=' + maxOps + '，请拆成多批或调大设置' };
    const writeCap = Math.max(1, Number(settings.writeCapMb) || 2) * 1024 * 1024;
    const current = new Map();
    const original = new Map();
    const hitsByFile = new Map();
    const looseFiles = new Set();
    const lineDelta = new Map();
    for (let idx = 0; idx < edits.length; idx++) {
      const e = edits[idx] || {};
      const rel = String(e.path || '').trim();
      if (!rel) return { ok: false, output: '第 ' + (idx + 1) + ' 项缺少 path' };
      const oldText = e.old == null ? '' : String(e.old);
      const newText = e.new == null ? '' : String(e.new);
      if (!oldText) return { ok: false, output: '第 ' + (idx + 1) + ' 项 old 不能为空：' + rel };
      if (!current.has(rel)) {
        try {
          const text = store.readFile(rel, ws);
          current.set(rel, text);
          original.set(rel, text);
        } catch (err) {
          return { ok: false, output: '读取失败：' + rel + '：' + err.message };
        }
      }
      const text = current.get(rel);
      const hits = countOccurrences(text, oldText);
      let loose = null;
      if (!hits) loose = textMatch.looseFind(text, oldText);
      if (!hits && !loose) {
        const near = textMatch.suggestLines(text, oldText).join('\n');
        return { ok: false, output: '第 ' + (idx + 1) + ' 项在 ' + rel + ' 找不到 old；整批未写盘' + (near ? '\n文件里最接近的几行（照抄这里的写法，不要自己加空格或改字）：\n' + near : '') };
      }
      if (hits > 1 && e.replace_all !== true) {
        return { ok: false, output: '第 ' + (idx + 1) + ' 项在 ' + rel + ' 出现 ' + hits + ' 次；请补充上下文让 old 唯一，或显式 replace_all=true。整批未写盘' };
      }
      const next = loose
        ? text.slice(0, loose.start) + newText + text.slice(loose.end)
        : (e.replace_all === true ? text.split(oldText).join(newText)
          : text.slice(0, text.indexOf(oldText)) + newText + text.slice(text.indexOf(oldText) + oldText.length));
      if (next.length > writeCap) return { ok: false, output: rel + ' 修改后超过写入上限 ' + Math.round(writeCap / 1048576 * 10) / 10 + 'MB；整批未写盘' };
      hitsByFile.set(rel, (hitsByFile.get(rel) || 0) + (loose ? 1 : hits));
      if (loose) looseFiles.add(rel);
      lineDelta.set(rel, (lineDelta.get(rel) || 0) + lineCount(next) - lineCount(text));
      current.set(rel, next);
    }
    const files = Array.from(current.keys());
    const report = files.map(rel => {
      const h = hitsByFile.get(rel) || 0;
      const d = lineDelta.get(rel) || 0;
      return '- ' + rel + '：' + h + ' 处，' + (d >= 0 ? '+' : '') + d + ' 行';
    }).join('\n') + (looseFiles.size ? '\n（' + Array.from(looseFiles).join('、') + ' 的原文与文件里空白/全半角写法不同，已按唯一位置替换）' : '');
    if (args.dry_run === true) return { ok: true, output: '试运行通过，未写盘。\n' + report, files };
    const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const backups = [];
    if (args.backup !== false) {
      try {
        for (const rel of files) {
          const abs = store.safeJoin(ws, rel);
          const bak = abs + '.bak-' + stamp;
          fs.copyFileSync(abs, bak);
          backups.push(bak);
        }
      } catch (err) {
        return { ok: false, output: '备份失败，整批未写盘：' + err.message };
      }
    }
    const written = [];
    try {
      for (const rel of files) {
        store.writeFile(rel, current.get(rel), ws);
        written.push(rel);
      }
    } catch (err) {
      for (const rel of written) {
        try { store.writeFile(rel, original.get(rel), ws); } catch (_) {}
      }
      return { ok: false, output: '写入失败，已尝试回滚：' + err.message + '\n' + report };
    }
    return {
      ok: true,
      output: '已事务性修改 ' + files.length + ' 个文件' + (backups.length ? '（备份 ' + backups.length + ' 份）' : '（未备份）') + '：\n' + report,
      files, backups,
    };
  },
};
