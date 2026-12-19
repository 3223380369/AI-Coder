'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const catalog = require('../core/tool-catalog');
const agent = require('../core/agent');

assert.strictEqual(agent.TOOL_PROMPT, catalog.TOOL_PROMPT);
assert.strictEqual(agent.selectToolSchemas, catalog.selectToolSchemas);
assert.strictEqual(agent.toolKey, catalog.toolKey);

const image = catalog.selectToolSchemas({ toolSchemaLimit: 8 }, '画一张猫的插画', []);
const imageNames = image.map(s => s.function.name);
assert.ok(imageNames.includes('image_generate'), '图片任务应暴露 image_generate：' + imageNames.join(','));

const code = catalog.selectToolSchemas({ toolSchemaLimit: 8 }, '帮我改这个项目的测试并跑测试', []);
const codeNames = code.map(s => s.function.name);
assert.ok(codeNames.includes('run_tests') || codeNames.includes('code_task'), '代码任务应暴露测试/代码工具：' + codeNames.join(','));

const key1 = catalog.toolKey({ tool: 'read_file', path: 'a.txt' });
const key2 = catalog.toolKey({ path: 'a.txt', tool: 'read_file' });
assert.strictEqual(key1, key2);

const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'agent.js'), 'utf8');
assert.ok(!/^const TOOL_ROUTES = \[/m.test(src), 'agent.js 不应再内联工具路由表');
assert.ok(!/^const TOOL_SCHEMAS = \[/m.test(src), 'agent.js 不应再内联核心工具 schema');

console.log('tool-catalog PASS');
