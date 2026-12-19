'use strict';

const skills = require('../core/skill-pack');

module.exports = {
  name: 'skill_list',
  description: '列出本地已安装的技能包：名字、一句话用途、依赖缺什么、会不会执行命令/写文件/联网。需要用法细节再用 skill_read 读全文。',
  parameters: {
    type: 'object',
    properties: {
      only_usable: { type: 'boolean', description: '只看依赖齐全、可直接用的技能' },
    },
    required: [],
  },
  async run(args) {
    let list = skills.list();
    if (args && args.only_usable) list = list.filter(x => x.ok && !(x.missing || []).length);
    if (!list.length) return { ok: true, output: '本地还没有安装任何技能包。可以在设置 → 技能包里导入一个含 SKILL.md 的目录。' };
    const lines = list.map(x => {
      if (!x.ok) return `- ${x.id}（无法解析：${x.error}）`;
      const flags = [];
      if (x.missing && x.missing.length) flags.push('缺依赖：' + x.missing.join('、'));
      if (x.dangers && x.dangers.length) flags.push(x.dangerText);
      if (!x.enabled) flags.push('已停用');
      return `- ${x.name}${x.description ? '：' + x.description : ''}${flags.length ? '（' + flags.join('；') + '）' : ''}`;
    });
    return { ok: true, output: `本地技能共 ${list.length} 个：\n` + lines.join('\n') };
  },
};
