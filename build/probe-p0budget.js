// 长任务：轮数上限与总时长预算是否真按设置停
const fs = require('fs');
const orc = require('D:/codeagent/pc/core/orchestrator.js');
const ws = 'D:/codeagent/build/p0run';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
fs.writeFileSync(ws + '/main.js', 'function add(a,b){return a+b}\nmodule.exports=add;\n');

function ctxFor(settings) {
  const events = [];
  return {
    events,
    opts: {
      workspace: ws,
      settings,
      userText: '给 add 函数补一个自测',
      complete: async (base, msgs) => {
        const sys = String((msgs[0] && msgs[0].content) || '');
        if (/长任务管理器/.test(sys)) return JSON.stringify({ goal: '补自测', steps: ['写测试', '跑测试'], risks: [] });
        await new Promise(r=>setTimeout(r,400)); return '完成：已检查 main.js。';
      },
      onTool: (e) => events.push(e.name),
      signal: null,
    },
  };
}

(async () => {
  const a = ctxFor({ p0MaxRounds: 2, p0MaxMinutes: 0, allowCodeExec: false, testTimeoutSec: 15 });
  await Promise.race([orc.run(a.opts), new Promise(r => setTimeout(r, 60000))]);
  console.log('轮数设 2 → 执行子智能体出现 ' + a.events.filter(x => /执行子智能体/.test(x)).length + ' 次；全部事件：' + [...new Set(a.events)].join('、'));

  const b = ctxFor({ p0MaxRounds: 20, p0MaxMinutes: 0.00005, allowCodeExec: false, testTimeoutSec: 15 });
  await Promise.race([orc.run(b.opts), new Promise(r => setTimeout(r, 60000))]);
  console.log('时长预算设约 1 秒 → 是否出现预算检查：' + (b.events.some(x => /预算/.test(x)) ? '是' : '否') + '；执行子智能体 ' + b.events.filter(x => /执行子智能体/.test(x)).length + ' 次');
})();


