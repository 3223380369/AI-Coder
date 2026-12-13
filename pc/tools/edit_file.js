'use strict';

const store = require('../core/store');

function countOccurrences(hay, needle) {
  if (!needle) return 0;
  let n = 0;
  let i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) {
    n++;
    i += needle.length;
  }
  return n;
}

module.exports = {
  name: 'edit_file',
  description: '对工作区文本文件做精确字符串替换：可限定只替换一处、全部替换或先试运行。比整文件重写更省 token，也不会误改其他位置。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '相对工作区的文件路径' },
      old: { type: 'string', description: '要被替换的原文，必须与文件内容完全一致' },
      new: { type: 'string', description: '替换后的内容，可为空字符串表示删除' },
      replace_all: { type: 'boolean', description: 'true 替换所有匹配；默认 false，要求原文在文件中唯一' },
      dry_run: { type: 'boolean', description: 'true 只报告匹配数量，不写盘' },
    },
    required: ['path', 'old', 'new'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const rel = String(args.path || '');
    if (!rel) return { ok: false, output: '缺少 path' };
    const oldText = args.old == null ? '' : String(args.old);
    const newText = args.new == null ? '' : String(args.new);
    if (!oldText) return { ok: false, output: 'old 不能为空；要新建文件请用 write_file' };
    let text;
    try {
      text = store.readFile(rel, ws);
    } catch (e) {
      return { ok: false, output: '读取失败：' + e.message };
    }
    const hits = countOccurrences(text, oldText);
    if (hits === 0) {
      return { ok: false, output: '没有找到原文。请先用 read_file 确认空白、缩进和换行是否完全一致；不要用近似文本。' };
    }
    if (hits > 1 && args.replace_all !== true) {
      return { ok: false, output: '原文出现 ' + hits + ' 次。请补充上下文让它唯一，或显式设置 replace_all=true。' };
    }
    if (args.dry_run === true) {
      return { ok: true, output: '试运行：匹配 ' + hits + ' 处，未写盘。' };
    }
    let next;
    if (args.replace_all === true) {
      next = text.split(oldText).join(newText);
    } else {
      const at = text.indexOf(oldText);
      next = text.slice(0, at) + newText + text.slice(at + oldText.length);
    }
    try {
      store.writeFile(rel, next, ws);
    } catch (e) {
      return { ok: false, output: '写入失败：' + e.message };
    }
    const beforeLines = text.split(/\r?\n/).length;
    const afterLines = next.split(/\r?\n/).length;
    return {
      ok: true,
      output: '已替换 ' + hits + ' 处：' + rel + '（' + beforeLines + ' → ' + afterLines + ' 行）',
    };
  },
};
