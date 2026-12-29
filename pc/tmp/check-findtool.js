'use strict';
const { findTool } = require('../core/agent');
const cases = [
  '<<RUN:查运行环境>>',
  '<<TOOL:sandbox_doctor>>',
  '<<CALL:环境体检>>',
  '<<RUN:补运行环境>>',
  '<<SANDBOX:doctor>>',
  '<<RUNTIME:bootstrap>>',
  '<<READ:demo.txt>>',
  '<<SEARCH:最新框架>>',
  '就是想问一下，没有标签',
];
for (const c of cases) {
  const r = findTool(c);
  console.log(JSON.stringify(c) + ' -> ' + (r ? r.tool.tool + ' raw=' + JSON.stringify(r.raw) : 'null'));
}
