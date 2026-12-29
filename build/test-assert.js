const a = require('D:/codeagent/pc/core/tool-assert');
const cases = [
  ['写脚本带示例路径', '脚本里把数据放在 D:\\data\\input.txt，输出到 D:\\data\\out.txt，注意目录要自己建。'],
  ['举例目录', '比如你可以把日志放在 D:\\logs\\app.log 这个位置。'],
  ['真断言已写入', '已帮你把配置写入 D:\\codeagent\\conf.json。'],
  ['绝对路径断言', '配置文件的绝对路径是 D:\\codeagent\\conf.json。'],
  ['代码块内示例', '示例：\n```js\nconst p = "D:\\\\data\\\\in.txt";\n```\n照这样写即可。'],
  ['诗里带路径', '这是诗：春天的风 C:\\Users\\example 吹过来。'],
  ['通用说明', '一般项目里会有 readme.md 和一个 package.json。'],
  ['声称已改文件', '已经修改了 utils.js，把日志级别调低了。'],
];
for (const [name, text] of cases) {
  const r = a.analyze({ text, tools: [], evidence: '用户问题：随便问问' });
  console.log(name + ' → level=' + r.level + ' | ' + (r.note || '无提示'));
}
