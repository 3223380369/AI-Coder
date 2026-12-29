// 小规模研究链验证：只看提示词改动后结论结构有没有变化（不追求内容深度）
const fs = require('fs');
const store = require('D:/codeagent/pc/core/store');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent');
const settings = store.getSettings();
const base = 'http://127.0.0.1:18080';

async function complete(b, messages, opts) {
  const res = await fetch(b + '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages,
      temperature: 0.3,
      max_tokens: (opts && opts.maxTokens) || 900,
      stream: false,
    }),
  });
  const j = await res.json();
  return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
}

const ctx = {
  base,
  complete,
  settings,
  workspace: 'D:/codeagent/pc/tmp/fullcheck/ws',
  runId: 'research-small-' + Date.now(),
};

const t0 = Date.now();
agent.execTool({
  tool: 'deep_research',
  question: '12G 显存跑本地大模型该选哪个量化等级',
  preset: 'fast',
  depth: 2,
  max_sources: 3,
  gap_rounds: 0,
  critic_rounds: 0,
  citation_repair_attempts: 0,
}, ctx).then(r => {
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-research-small.json', JSON.stringify(r, null, 2), 'utf8');
  console.log('耗时秒：' + Math.round((Date.now() - t0) / 1000));
  console.log('是否成功：' + (r && r.ok));
  const out = String((r && r.output) || '');
  console.log('输出长度：' + out.length);
  console.log('---- 输出正文 ----');
  console.log(out.slice(0, 2600));
}).catch(e => {
  console.error('失败：' + e.message);
});
