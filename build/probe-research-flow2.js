// 第二版：给搜索引擎地址返回假结果页，让研究链真正走完，看评审轮数与引用修补是否生效
const kb = require('D:/codeagent/pc/core/kb.js');
kb.search = async () => [];
const dr = require('D:/codeagent/pc/tools/deep_research.js');

const plan = JSON.stringify({
  goal: '了解深圳今天的天气', scope: '当天天气', non_goals: [],
  subquestions: [
    { question: '深圳今天气温多少', search_query: '深圳 天气 今天', purpose: '确认气温', expected_evidence: '气象台页面' },
    { question: '深圳今天有没有雨', search_query: '深圳 降雨 预报', purpose: '确认降水', expected_evidence: '气象台页面' },
  ],
});
const article = '<html><head><title>深圳天气预报</title></head><body><h1>深圳天气预报</h1>' +
  ('深圳今天多云，最高气温二十六度，最低气温十九度，偏东风二到三级，空气质量良好。'.repeat(60)) + '</body></html>';
const serp = '<html><body><ol>' +
  '<li class="b_algo"><h2><a href="https://weather.example.com/sz">深圳天气预报 今天</a></h2><p>深圳今天多云，十九到二十六度。</p></li>' +
  '<li class="b_algo"><h2><a href="https://weather.example.com/sz2">深圳降雨预报</a></h2><p>今天无降雨，空气良好。</p></li>' +
  '</ol></body></html>';

function makeCtx(settings, counter, kinds) {
  return {
    base: 'http://remote-model.example/v1',
    settings, signal: null,
    complete: async (base, msgs, st) => {
      counter.n++;
      const sys = String((msgs[0] && msgs[0].content) || '');
      let kind = '其它';
      if (/研究规划/.test(sys)) { kind = '规划'; return plan; }
      if (/缺口/.test(sys)) { kind = '缺口'; return '{"queries":[]}'; }
      if (/评审|审稿|质疑/.test(sys)) { kind = '评审'; return '评审：证据覆盖充分，无明显冲突。'; }
      if (/引用|编号|修补/.test(sys)) { kind = '引用修补'; return '深圳今天多云，十九到二十六度[1]。'; }
      if (/汇总|撰写|回答/.test(sys)) { kind = '汇总'; return '深圳今天多云，十九到二十六度[1]。'; }
      if (/提炼|摘要|整理/.test(sys)) { kind = '提炼'; return '深圳今天多云，十九到二十六度[1]。'; }
      kinds.push(kind);
      return '深圳今天多云，十九到二十六度[1]。';
    },
    fetchText: async (url) => (/bing\.com|baidu\.com|so\.com|sogou|search/.test(String(url)) ? serp : article),
    getEmbedBase: async () => '',
    log: () => {},
  };
}

(async () => {
  for (const cfg of [
    { researchCriticRounds: 0, researchCitationRepairAttempts: 0 },
    { researchCriticRounds: 2, researchCitationRepairAttempts: 1 },
  ]) {
    const c = { n: 0 };
    const kinds = [];
    const r = await dr.run({ question: '深圳今天天气', depth: 2, max_sources: 2, preset: 'fast' }, makeCtx(Object.assign({ researchPreset: 'fast', researchKbToRemote: false }, cfg), c, kinds));
    console.log('设置 ' + JSON.stringify(cfg) + ' → 成功=' + r.ok + '，模型调用 ' + c.n + ' 次，调用类型：' + [...new Set(kinds)].join('、'));
    const t = String(r.output || '');
    const lines = t.split('\n').filter(x => /评审|引用|修补|证据|评分/.test(x)).slice(0, 5);
    if (lines.length) console.log('  输出里的相关行：' + lines.join(' ｜ '));
  }
})();
