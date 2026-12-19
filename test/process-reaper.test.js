'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const reaper = require('../core/process-reaper');

const root = path.join(__dirname, '..');
const llama = path.join(root, 'runtime', 'llama');
const audio = path.join(root, 'runtime', 'audio');

// 只清理自己运行时目录里的进程
assert.strictEqual(reaper.belongsToRuntime(path.join(llama, 'llama-server.exe'), [llama]), true);
assert.strictEqual(reaper.belongsToRuntime(path.join(audio, 'audiocpp_cli.exe'), [llama, audio]), true);
assert.strictEqual(reaper.belongsToRuntime('C:\\Other\\llama-server.exe', [llama]), false);
assert.strictEqual(reaper.belongsToRuntime('', [llama]), false);
assert.strictEqual(reaper.belongsToRuntime('C:\\x\\llama-server.exe', []), false);
// 反斜杠/正斜杠与大小写都要能匹配
assert.strictEqual(reaper.belongsToRuntime(path.join(llama, 'llama-server.exe').replace(/\\/g, '/'), [llama.toUpperCase()]), true);
// 前缀相近但不同目录不能误杀
assert.strictEqual(reaper.belongsToRuntime('D:\\app\\runtime\\llama2\\llama-server.exe', [llama]), false);

assert.deepStrictEqual(reaper.ENGINE_NAMES.slice().sort(), ['audiocpp_cli.exe', 'audiocpp_server.exe', 'llama-server.exe', 'sd-cli.exe', 'sd-server.exe']);

// 源码 runtime 目录里长期驻留的服务端程序都必须登记，否则强杀后会变孤儿
for (const dir of ['runtime/audio', 'runtime/sd', 'runtime/llama']) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) continue;
  for (const name of fs.readdirSync(full)) {
    if (!/^(llama-server|audiocpp_cli|audiocpp_server|sd-cli|sd-server)\.exe$/i.test(name)) continue;
    assert.ok(reaper.ENGINE_NAMES.some(n => n.toLowerCase() === name.toLowerCase()), dir + '/' + name + ' 未登记');
  }
}

// 内存调度必须覆盖本地语音合成与转写：主模型常驻时它们也要先卸载主模型
const agentSrc = fs.readFileSync(path.join(root, 'core', 'agent.js'), 'utf8');
const heavyLine = agentSrc.split('\n').find(l => l.includes('const heavyTool ='));
assert.ok(heavyLine && heavyLine.includes("'tts_file'") && heavyLine.includes("'audio_transcribe'"), 'agent heavyTool 未包含语音工具');
const chatSrc = fs.readFileSync(path.join(root, 'main', 'ipc', 'chat.js'), 'utf8');
assert.ok(/heavyNames = \[[^\]]*'tts_file'[^\]]*'audio_transcribe'/.test(chatSrc), 'chat 内存调度名单未包含语音工具');
assert.ok(chatSrc.includes("name === 'tts_file'") && chatSrc.includes("name === 'audio_transcribe'"), 'chat 缺少语音工具的容量估算');

// TTS 产物必须回传 files，否则对话里不会出现播放器
const ttsSrc = fs.readFileSync(path.join(root, 'tools', 'tts_file.js'), 'utf8');
assert.ok(/files:\s*\[/.test(ttsSrc), 'tts_file 未回传 files');

// 看门进程：名单与启动清理共用一份定义，且必须是纯 Node，不能依赖 electron
const enginePaths = require('../core/engine-paths');
assert.deepStrictEqual(enginePaths.ENGINE_NAMES.slice().sort(), reaper.ENGINE_NAMES.slice().sort());
assert.strictEqual(enginePaths.belongsToRuntime(path.join(llama, 'llama-server.exe'), [llama]), true);
assert.strictEqual(enginePaths.belongsToRuntime(path.join(llama, 'other.exe'), [llama]), true);
assert.strictEqual(enginePaths.belongsToRuntime('C:\\Temp\\llama-server.exe', [llama]), false);

const supervisorSrc = fs.readFileSync(path.join(root, 'core', 'engine-supervisor.js'), 'utf8');
assert.ok(supervisorSrc.includes('ELECTRON_RUN_AS_NODE'), '看门进程未用 ELECTRON_RUN_AS_NODE 启动');
assert.ok(supervisorSrc.includes('detached: true') && supervisorSrc.includes('unref()'), '看门进程必须脱离主进程');
const watchdogSrc = fs.readFileSync(path.join(root, 'core', 'engine-watchdog.js'), 'utf8');
assert.ok(!/require\(['"]electron['"]\)/.test(watchdogSrc), '看门脚本不能依赖 electron');
assert.ok(watchdogSrc.includes('ParentProcessId') && watchdogSrc.includes('alive(row.ppid)'), '看门脚本必须按父进程存活判断');
const supervisor = require('../core/engine-supervisor');
assert.strictEqual(supervisor.start([]), false, '没有运行时目录时不能启动看门进程');
const mainSrc = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
assert.ok(mainSrc.includes('supervisor.start(runtimeDirs'), '主进程未启动看门进程');
// 引擎可能从 GPU 引擎包里启动，运行时目录必须指向整个 runtime 根，而不是只认几个固定子目录
assert.ok(/runtimeDirs = \[path\.join\(__dirname, 'runtime'\)\]/.test(mainSrc), '运行时目录必须覆盖整个 runtime 根（含 packs）');
assert.strictEqual(enginePaths.belongsToRuntime(path.join(root, 'runtime', 'packs', 'vulkan-b1', 'llama', 'llama-server.exe'), [path.join(root, 'runtime')]), true);

console.log('process-reaper PASS');
