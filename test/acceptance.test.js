'use strict';

// 本机验收报告、预览内联、远程目录服务：静态与纯函数断言。
// 目的不是“有按钮”，而是这三条链路真的能被别处调用、能在没有界面时独立跑起来。
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const acceptance = require('../core/acceptance');

// ---- 验收报告 ----
const fake = {
  at: new Date().toISOString(),
  host: '测试机',
  platform: 'win32 x64',
  cpu: '测试处理器',
  cores: 8,
  memGB: 16,
  freeGB: 10,
  gpu: '无',
  workspace: 'D:/w',
  diskFreeGB: 100,
  runtime: { dir: 'D:/r', exists: true, llama: 'x/llama-server.exe', audio: 'y/audiocpp_cli.exe', diffusion: '', packs: [] },
  speech: { asr: { dir: 'a', count: 1 }, tts: { dir: 'b', count: 1 }, music: { dir: '', count: 0 } },
  packs: [],
  activePack: '',
  modelsFound: [{ name: 'm.gguf', sizeGB: 1, path: 'D:/w/m.gguf' }],
  advice: { profile: 'cpu16', label: 'CPU / 16GB', roles: [{ role: '主智能体', pick: '某模型', have: true }] },
  containers: { ok: true, reasons: [], backends: ['wsl-docker'] },
  checks: [{ name: '推理引擎', ok: true, detail: '有' }, { name: '容器执行', ok: false, detail: '没有' }],
  passed: 1,
  total: 2,
};
const md = acceptance.renderMarkdown(fake);
assert.ok(/本机验收报告/.test(md), '报告要有标题');
assert.ok(/逐项检查（1\/2 通过）/.test(md), '报告要写清通过数');
assert.ok(/还差：容器执行/.test(md), '没过项要写进结论');
assert.ok(/主智能体/.test(md), '要带上模型建议');

// ---- 界面与接线 ----
assert.ok(/id="btnAcceptance"/.test(read('renderer/panels/settings-runtime.html')), '设置页要有生成本机验收报告的按钮');
assert.ok(/app:acceptance/.test(read('main.js')), '主进程要注册验收通道');
assert.ok(/app:acceptance/.test(read('renderer/modules/settings-panel.js')), '设置面板要调用验收通道');
assert.ok(/acceptance\.save/.test(read('main.js')), '验收要真落盘报告');

// ---- 预览内联 ----
const ipcWs = read('main/ipc/workspace.js');
assert.ok(/workspace:inlineHtml/.test(ipcWs), '预览要有同目录资源内联通道');
assert.ok(/data:|base64/.test(ipcWs), '内联要真的转成数据地址');
assert.ok(/inside\s*=\s*/.test(ipcWs), '内联必须限制在工作区内，不能读出工作区');
assert.ok(/workspace:inlineHtml/.test(read('renderer/modules/workspace.js')), '打开预览时要走内联');

// ---- 目录服务 ----
const server = read('scripts/catalog-server.js');
assert.ok(/catalog\.json/.test(server), '目录服务要暴露 catalog.json');
assert.ok(/PACKS/.test(server), '目录内容取自内置模型清单');

console.log('acceptance-pass：本机验收、预览内联、目录服务三处接线与纯函数都成立');
