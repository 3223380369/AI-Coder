const r = require('D:/codeagent/pc/core/research');
const cases = [
  ['无证据+版本号', '建议用 1.2.0 这个版本。', [], []],
  ['有证据但版本不在里面', '最新是 28.0.0 版本。', [{ title: 'x', url: 'https://a.com', text: '最新版本 27.1.0' }], []],
  ['有证据且版本在里面', '最新是 27.1.0。', [{ title: 'x', url: 'https://a.com', text: '最新版本 27.1.0' }], []],
  ['纯聊天提日期', '我 2024 年 3 月去过杭州。', [], []],
  ['有证据但日期不在里面', '活动在 2024 年 3 月 5 日举办。', [{ title: 'x', url: 'https://a.com', text: '活动公告' }], []],
  ['小数不算版本', '比例是 0.75，误差 1.5。', [{ title: 'x', url: 'https://a.com', text: '数据' }], []],
  ['时间说法不会被当日期', '明天上午十点开始。', [{ title: 'x', url: 'https://a.com', text: '安排' }], []],
];
for (const [n, text, items, local] of cases) {
  const v = r.validateAnswer(text, items, null, local);
  console.log(n + ' → ok=' + v.ok + ' 找不到依据=' + JSON.stringify(v.unsupported));
}
