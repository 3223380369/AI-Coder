// 校验：代码块里的花括号、模板字符串不能被当成数学符号删掉
'use strict';
const { plainMath } = require('D:/codeagent/pc/core/text-utils.js');

const cases = [
  {
    name: '代码块里的大括号与模板串要原样保留',
    input: '结论：脚本如下\n\n```javascript\nfunction listAllFiles(dir) {\n  const url = `${dir}/${name}`;\n  if (!ok) { return {}; }\n}\n```\n\n就这样。',
    must: ['function listAllFiles(dir) {', '`${dir}/${name}`', '{ return {}; }'],
  },
  {
    name: '流式还没闭合的代码块也要保护',
    input: '正在生成\n```javascript\nfunction f() {\n  return `${a}`;',
    must: ['function f() {', '`${a}`'],
  },
  {
    name: '行内代码里的花括号要保留',
    input: '用 `{a:1}` 这种写法，或者 `${x}` 这种插值。',
    must: ['{a:1}', '`${x}`'],
  },
  {
    name: '正文里的数学标记照旧清洗',
    input: '公式是 \\frac{1}{2} 和 x^2，花括号{}要清掉，$符号也清掉。',
    must: ['(1)/(2)'],
    mustNot: ['{', '}', '$'],
  },
];

let bad = 0;
for (const c of cases) {
  const out = plainMath(c.input);
  const miss = (c.must || []).filter(s => !out.includes(s));
  const leftover = (c.mustNot || []).filter(s => out.includes(s));
  if (miss.length || leftover.length) {
    bad++;
    console.log('不通过：' + c.name);
    if (miss.length) console.log('  缺少：' + JSON.stringify(miss));
    if (leftover.length) console.log('  多出：' + JSON.stringify(leftover));
    console.log('  实际输出：' + JSON.stringify(out));
  } else {
    console.log('通过：' + c.name);
  }
}
console.log(bad ? '有 ' + bad + ' 项不通过' : '全部通过');
process.exit(bad ? 1 : 0);
