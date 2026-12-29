// 往回归用例集里追加两条“联网提问被当成检索词”的坑，只加不改已有内容
const fs = require('fs');
const p = 'D:/codeagent/pc/regression/cases.json';
const bank = JSON.parse(fs.readFileSync(p, 'utf8'));
const add = [
  {
    id: 'fn-query-strip-instruction',
    title: '检索词里不能带“回答时给出引用来源”这类交付要求',
    kind: 'fn',
    module: 'research-text',
    fn: 'normalizeQuery',
    tags: ['web', 'search'],
    argsArray: ['本地大模型量化格式怎么选，对速度影响大吗？请联网查一下，回答时给出引用来源。'],
    expect: { ok: true, contains: ['本地大模型'], notContains: ['引用来源', '请联网'] }
  },
  {
    id: 'fn-web-query-keeps-object',
    title: '联网提问里有明确对象时仍能准确提取检索词',
    kind: 'fn',
    module: 'intent',
    fn: 'extractWebQuery',
    tags: ['web', 'search'],
    argsArray: ['扫描项目结构，并联网查 Electron 最新稳定版本'],
    expect: { ok: true, contains: ['Electron'], notContains: ['扫描项目结构'] }
  }
];
const have = new Set(bank.cases.map(c => c.id));
for (const c of add) if (!have.has(c.id)) bank.cases.push(c);
fs.writeFileSync(p, JSON.stringify(bank, null, 2), 'utf8');
console.log('用例总数 ' + bank.cases.length + '，本次新增 ' + add.filter(c => !have.has(c.id)).length);
