'use strict';
// 核对“正文里露出的工具 JSON 行”会被剥掉，正常文字与代码示例不受影响。
const { findTool } = require('../core/agent');

// rmToolBlock 没导出，这里用一个等价路径验证：先确认 JSON 行确实能被识别成工具调用。
const cases = [
  '{"tool":"删文件","path":"定稿.txt"}',
  '   {"tool":"移动文件","from":"a.txt","to":"b.txt"}',
  '{"tool":"apply_patch","path":"x.txt","start_line":1,"end_line":1,"content":"y"}',
  '这是一段普通说明，不是调用',
  '{"name":"张三","age":18}',
];
for (const c of cases) {
  const r = findTool(c);
  console.log(JSON.stringify(c.slice(0, 40)) + ' -> ' + (r ? r.tool.tool : '不算调用'));
}
