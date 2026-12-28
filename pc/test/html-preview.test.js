'use strict';

// 网页结果沙箱预览 + 上下文占用百分比：静态断言。
// 关键不是“有个预览框”，而是预览框确实不给同源权限——给了就等于把本机文件全暴露给生成出来的脚本。

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('renderer/index.html');
const ws = read('renderer/modules/workspace.js');
const flow = read('renderer/modules/chat-flow.js');
const css = read('renderer/styles.css');
const chatIpc = read('main/ipc/chat.js');

// ---- 预览入口与容器 ----
assert.ok(/id="btnPreviewHtml"/.test(html), '编辑器操作区必须有“预览网页”按钮');
assert.ok(/id="htmlPreview"/.test(html), '必须有预览容器');
const iframe = html.match(/<iframe id="htmlPreviewFrame"[^>]*>/);
assert.ok(iframe, '必须有预览用 iframe');
const sandboxAttr = (iframe[0].match(/sandbox="([^"]*)"/) || [])[1] || '';
assert.ok(/allow-scripts/.test(sandboxAttr), '预览必须允许脚本，否则生成出来的页面动不起来');
assert.ok(!/allow-same-origin/.test(sandboxAttr), '预览绝不能给同源权限，否则脚本能读本机与宿主页面');

// ---- 预览逻辑 ----
assert.ok(/function previewHtml\(/.test(ws), '必须实现 previewHtml');
assert.ok(/function closePreview\(/.test(ws), '必须能关闭预览');
assert.ok(/srcdoc\s*=/.test(ws), '预览内容应通过 srcdoc 注入，不写入主文档');
assert.ok(/btnPreviewHtml/.test(ws) && /btnClosePreview/.test(ws), '两个按钮都要绑定');
assert.ok(/closePreview\(\)/.test((ws.match(/async function openFile[\s\S]*?\n    \}/) || [''])[0]), '切换文件时要关掉旧的预览，避免串内容');
assert.ok(/\.html-preview/.test(css) && /\.hp-frame/.test(css), '预览层要有样式，默认隐藏');

// ---- 上下文占用 ----
assert.ok(/context:\s*ctxInfo/.test(chatIpc), 'done 事件必须带上上下文占用');
assert.ok(/prompt_tokens/.test(chatIpc), '优先用推理服务返回的真实用量');
assert.ok(/estimateTokens/.test(chatIpc), '拿不到真实用量时要按历史消息估算');
assert.ok(/function showContextUsage\(/.test(flow), '界面要有统一的占用展示');
assert.ok(/ev\.context/.test(flow), '收到 done 事件时要刷新占用');
assert.ok(/ctx-warn/.test(flow) && /ctx-warn/.test(css), '接近窗口上限要有颜色提醒');

console.log('html-preview PASS：预览在无同源权限的沙箱里渲染；上下文占用按真实用量或估算显示');
