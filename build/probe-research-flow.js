// 真跑一条研究链：模型与网页都换成桩，观察知识库参与方式、条数上限、评审与引用修补这些设置是否被用上
const path = require('path');
const kb = require('D:/codeagent/pc/core/kb.js');
let kbCalls = [];
const realSearch = kb.search;
kb.search = async (q, base, limit) => { kbCalls.push({ q: String(q).slice(0, 20), limit }); return []; };

const dr = require('D:/codeagent/pc/tools/deep_research.js');

const plan = JSON.stringify({
  goal: '了解深圳今天的天气',
  scope: '当天天气',
  non_goals: [],
  subquestions: [
    { question: '深圳今天气温多少', search_query: '深圳 天气 今天', purpose: '确认气温', expected_evidence: '气象台页面' },
    { question: '深圳今天有没有雨', search_query: '深圳 降雨 预报', purpose: '确认降水', expected_evidence: '气象台页面' },
  ],
});
const page = '<html><head><title>深圳天气预报</title></head><body>' +
  ('深圳今天多云，最高气温二十六度，最低气温十九度，偏东风二到三级，空气质量良好。'.repeat(40)) + '</body></html>';

function makeCtx(settings, counter) {
  return {
    base: 'http://remote-model.example/v1',
    settings,
    signal: null,
    complete: async (base, msgs, st) => {
      counter.n++;
      const sys = String((msgs[0] && msgs[0].content) || '');
      if (/研究规划/.test(sys)) return plan;
      if (/评审|质疑/.test(sys)) return '评审：证据基本覆盖问题，未发现明显冲突。';
      if (/引用|修补/.test(sys)) return '修补后回答：深圳今天多云，气温十九到二十六度[1]。';
      return '深圳今天多云，气温十九到二十六度[1]。';
    },
    fetchText: async () => page,
    getEmbedBase: async () => '',
    log: () => {},
  };
}

(async () => {
  for (const kbToRemote of [false, true]) {
    kbCalls = [];
    const c = { n: 0 };
    const r = await dr.run({ question: '深圳今天天气', depth: 2, max_sources: 2, preset: 'fast' }, makeCtx({ researchKbToRemote: kbToRemote, researchKbResults: 3, researchPreset: 'fast' }, c));
    const trace = String(r.output || '');
    const kbLine = (trace.match(/本地知识库：[^\n]*/) || trace.match(/本地知识库[^\n]*/) || ['（无知识库那行）'])[0];
    console.log('知识库发远程=' + kbToRemote + ' → ' + kbLine + '；模型调用 ' + c.n + ' 次；知识库检索 ' + kbCalls.length + ' 次');
  }
  if (kbCalls.length) console.log('知识库每次取几条：' + kbCalls.slice(0, 3).map(x => x.limit).join('、'));
  kb.search = realSearch;
})();
