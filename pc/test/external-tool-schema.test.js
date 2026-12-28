'use strict';

// 外部工具（MCP）必须始终进入模型可见的 schema 列表，不能被扩展工具条数上限截掉。
// 之前的表现：模型只在 system prompt 里看到工具说明文字，没有 function schema，
// 于是把“调用”写进正文，用户在界面上看到一段编造的成功结果。
const assert = require('assert');
const toolbox = require('../core/toolbox');
const catalog = require('../core/tool-catalog');

const mk = (name) => ({ name, description: name, parameters: { type: 'object', properties: {} }, run: async () => ({ ok: true }) });

toolbox.reload();
toolbox.clearExternal();
toolbox.registerExternal([mk('mcp_demo_probe'), mk('mcp_demo_probe2')]);

const settings = { toolSchemaLimit: 1, mcpServers: 'x' };
const picked = catalog.selectToolSchemas(settings, '随便问一句', [], null);
const names = picked.map(s => s.function.name);
assert.ok(names.includes('mcp_demo_probe'), '外部工具必须始终可见，实际：' + names.join(','));
assert.ok(names.includes('mcp_demo_probe2'), '多个外部工具都必须可见');

// 空问题、纯闲聊时也要可见
const order = catalog.selectToolSchemas({ toolSchemaLimit: 0, mcpServers: 'x' }, '', [], null).map(s => s.function.name);
assert.ok(order.includes('mcp_demo_probe'));

// 清掉外部工具后不能残留在 schema 里
toolbox.clearExternal();
const after = catalog.selectToolSchemas({ toolSchemaLimit: 1, mcpServers: 'x' }, '随便问一句', [], null).map(s => s.function.name);
assert.ok(!after.includes('mcp_demo_probe'), '撤销后不应再暴露');

console.log('external-tool-schema PASS：外部工具始终进模型 schema，不被扩展条数上限截掉');
