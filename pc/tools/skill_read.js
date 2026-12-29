'use strict';

const skills = require('../core/skill-pack');

module.exports = {
  name: 'skill_read',
  description: '读一个本地技能包的完整说明（SKILL.md 正文）和文件清单。要用某个技能的步骤、参数或脚本前，先用它读清楚，不要凭名字猜做法。',
  parameters: {
    type: 'object',
    properties: {
      skill: { type: 'string', description: '技能名或目录名，来自 skill_list' },
      max_chars: { type: 'integer', description: '正文最多返回多少字，0 或不填按设置的工具输出上限' },
    },
    required: ['skill'],
  },
  async run(args, ctx) {
    const name = String((args && args.skill) || '').trim();
    if (!name) return { ok: false, output: '要读哪个技能？先 skill_list 看名字。' };
    const got = skills.read(name);
    if (!got.ok) return { ok: false, output: got.error || '读取失败' };
    const cap = Number(args && args.max_chars) > 0
      ? Number(args.max_chars)
      : Number((ctx && ctx.settings && ctx.settings.toolOutputCap) || 0);
    let body = String(got.body || '');
    let cut = false;
    if (cap > 0 && body.length > cap) { body = body.slice(0, cap); cut = true; }
    const head = [
      '技能：' + got.name + (got.description ? ' — ' + got.description : ''),
      got.dangers && got.dangers.length ? '风险：' + got.dangerText : '风险：未声明',
      got.missing && got.missing.length ? '缺依赖：' + got.missing.join('、') + '（相关步骤本机跑不通）' : '',
      got.files && got.files.length ? '文件：' + got.files.map(f => f.rel).join('、') : '',
    ].filter(Boolean).join('\n');
    return { ok: true, output: head + '\n\n' + body + (cut ? '\n\n…（已按输出上限截断）' : '') };
  },
};
