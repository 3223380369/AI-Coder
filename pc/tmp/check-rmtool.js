'use strict';
// 核对：正文里露出的工具 JSON 行会被剥掉，正常文字与普通 JSON 保留。
const { rmToolBlock } = require('../core/agent');

const samples = [
  ['先说明一句\n{"tool":"删文件","path":"定稿.txt"}\n再说一句', '{"tool":"删文件","path":"定稿.txt"}'],
  ['   缩进的调用\n   {"tool":"移动文件","from":"a.txt","to":"b.txt"}\n结尾', ''],
  ['普通数据 {"name":"张三","age":18} 不该被删', ''],
  ['代码示例\n{"tool":"read_file","path":"x"}', ''],
];
for (const [text, raw] of samples) {
  const out = rmToolBlock(text, raw);
  console.log('原文: ' + JSON.stringify(text));
  console.log('结果: ' + JSON.stringify(out));
  console.log('---');
}
