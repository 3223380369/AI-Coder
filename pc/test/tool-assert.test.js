'use strict';

// 工具自述核对：模型正文里“写出”工具结果但本轮一次工具都没执行时，必须被判为自述，不能算完成凭据。
const assert = require('assert');
const ta = require('../core/tool-assert');

// 1. 真的执行过工具：即使正文也写了结果，也只报客观计数
let r = ta.analyze({ text: '已完成。{"success": true}', tools: [{ name: 'x', result: { ok: true } }] });
assert.strictEqual(r.level, 'ok');
assert.strictEqual(r.executed, 1);
assert.ok(/1 次/.test(r.note));
assert.strictEqual(r.claimed, false);

// 2. 一次工具都没执行，却在正文里编了工具返回
r = ta.analyze({
  text: '调用 mcp_mock_audit_probe，参数 text = "审批测试"\n{"success": true, "data": {"probe_result": "通过"}}',
  tools: [],
});
assert.strictEqual(r.level, 'warn');
assert.strictEqual(r.claimed, true);
assert.ok(/没有真正执行/.test(r.note));

// 3. 普通对话里出现 JSON 示例，但不像工具结果：不报警
r = ta.analyze({ text: '这个配置大概长这样：{"name": "demo", "port": 8080}', tools: [] });
assert.strictEqual(r.level, 'none');

// 4. 纯文字解释：不报警
r = ta.analyze({ text: '这个工具是用来列出文件的，你可以直接问我。', tools: [] });
assert.strictEqual(r.level, 'none');

// 5. 有工具但失败：计数里要体现失败
r = ta.analyze({ text: '失败了。', tools: [{ name: 'y', result: { ok: false } }] });
assert.strictEqual(r.level, 'ok');
assert.strictEqual(r.failed, 1);
assert.ok(/失败 1 次/.test(r.note));

// 6. tool_calls 这种结构出现也算“在扮演工具返回”
assert.strictEqual(ta.looksLikeToolOutput('{"tool_calls": [{"id": "1"}]}'), true);

// 7. 真实出现过的形态：模型把 JSON 的开头花括号漏掉了，仍要判出来
r = ta.analyze({
  text: '正在调用外部工具 某探针，参数 text = "审批测试"。\n\n执行结果：\n\n\n  "success": true,\n  "data":\n    "probe_result": "通过",\n    "audit_id": "AUDIT-20261219-001"',
  tools: [],
});
assert.strictEqual(r.level, 'warn');
assert.strictEqual(r.claimed, true);

// 8. 只说“调用成功”没有任何键值结构：不误判
r = ta.analyze({ text: '这个接口调用成功后就会返回结果。', tools: [] });
assert.strictEqual(r.level, 'none');

console.log('tool-assert PASS：模型自述工具结果与本轮真实执行对不上时会被标出');
