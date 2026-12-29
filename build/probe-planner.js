// 研究规划走谁：配了搜索辅助模型时，“自动”会先试辅助模型，“主模型”就直接不试
const dr = require('D:/codeagent/pc/tools/deep_research.js');
const plan = JSON.stringify({ goal: '了解深圳天气', scope: '当天', non_goals: [], subquestions: [{ question: '深圳气温', search_query: '深圳 天气', purpose: '确认气温', expected_evidence: '气象页面' }, { question: '深圳降雨', search_query: '深圳 降雨', purpose: '确认降水', expected_evidence: '气象页面' }] });
function ctxFor(settings) {
  return {
    base: 'http://127.0.0.1:1/v1',
    settings,
    signal: null,
    complete: async (b, msgs) => (String(msgs[0].content).match(/研究规划/) ? plan : '深圳多云。[1]'),
    fetchText: async () => '<html><body>页面</body></html>',
    getEmbedBase: async () => '',
    log: () => {},
  };
}
(async () => {
  for (const mode of ['auto', 'main']) {
    const r = await dr.run({ question: '深圳天气', depth: 2, max_sources: 2, preset: 'fast' },
      ctxFor({ researchPreset: 'fast', searchModel: 'D:/codeagent/dl/asr/qwen3-asr-1.7b-q8_0.gguf', searchPlanner: mode, researchKbToRemote: false }));
    const t = String(r.output || '');
    const line = (t.match(/planner 引擎：[^\n]*/) || ['（没有 planner 引擎这行）'])[0];
    const fb = (t.match(/搜索辅助模型不可用[^\n]*/) || ['（没有回退提示）'])[0];
    console.log('规划模式=' + mode + ' → ' + line + '；' + fb);
  }
})();
