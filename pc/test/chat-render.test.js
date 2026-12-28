'use strict';

// 消息渲染：公式、粗体、表格必须显示成人能看的样子，不能把源码符号漏到界面上。
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'renderer', 'modules', 'chat-render.js');
const src = fs.readFileSync(file, 'utf8');
const factory = new Function(src + '\nreturn createChatRender;');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const createChatRender = factory();
const render = createChatRender({ $: () => null, esc, state: {}, toast() {}, speak() {}, retryMessage() {}, scrollBottom() {} });

// 1. 粗体正常成对。
assert.ok(/<b>加粗<\/b>/.test(render.md('这是**加粗**文字')), '成对粗体必须变粗体');

// 2. 模型只写开头 ** 没写结尾时，不能把星号留在界面上。
const half = render.md('结论：目前**没有单一的“官方统一标准”');
assert.ok(half.indexOf('**') === -1, '落单的星号必须清掉：' + half);
assert.ok(/没有单一的/.test(half), '落单星号清理不能吞掉正文');

// 3. 公式不能原样露出反斜杠命令和美元符。
const math = render.md('7B 模型：$70 亿 \\times 0.5 字节 \\approx 3.5 GB$，32B 约 $16 GB$。');
assert.ok(math.indexOf('\\times') === -1, '不能残留 \\times：' + math);
assert.ok(math.indexOf('\\approx') === -1, '不能残留 \\approx：' + math);
assert.ok(math.indexOf('$') === -1, '不能残留美元符：' + math);
assert.ok(math.indexOf('×') !== -1 && math.indexOf('≈') !== -1, '乘号约等号要转成符号：' + math);

// 4. 表格行漏写行尾竖线，仍要渲染成表格，不能变成一行带竖线的纯文本。
const table = render.md([
  '| 显存容量 | 推荐量化格式 | 可流畅运行模型规模 |',
  '| --- | --- | --- |',
  '| 8GB | Q4 (INT4) | 7B - 13B |',
  '| 16GB | Q4/Q5 | 13B - 32B',
].join('\n'));
assert.ok(/<table>/.test(table), '表格必须被识别：' + table);
assert.ok(/<td>8GB<\/td>/.test(table), '第一行数据要成单元格：' + table);
assert.ok(/<td>16GB<\/td>/.test(table), '漏写行尾竖线的数据行也要成单元格：' + table);

// 5. 代码块里的美元符是代码，不能当公式处理。
const code = render.md('```\necho $HOME $PATH\n```');
assert.ok(/<pre><code>/.test(code), '代码块必须保留');
assert.ok(/\$HOME/.test(code), '代码里的美元符必须原样保留：' + code);

// 6. 独占一行的三条横线是分隔线，不能把符号本身露出来。
const hr = render.md('上面一段\n\n---\n\n下面一段');
assert.ok(/<hr>/.test(hr), '分隔线必须渲染成横线：' + hr);
assert.ok(!/<p>---<\/p>/.test(hr), '不能把三条横线当正文段落');
// 表格里的分隔行是表格结构，不能被当成横线吃掉。
const tbl = render.md('| A | B |\n| --- | --- |\n| 1 | 2 |');
assert.ok(/<table>/.test(tbl) && !/<hr>/.test(tbl), '表格分隔行不能被误判成横线：' + tbl);

console.log('chat render checks passed');
