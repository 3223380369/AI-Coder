'use strict';

const assert = require('assert');
const research = require('../core/research');
const deepResearch = require('../tools/deep_research');
const originalCollect = research.collect;

function json(obj) {
  return JSON.stringify(obj);
}

async function runWithAnswer(answer) {
  let collectCalls = 0;
  research.collect = async (query) => {
    collectCalls++;
    return {
      items: [
        {
          title: '来源 ' + collectCalls,
          url: 'https://example.com/source-' + collectCalls,
          snippet: '可核对的证据片段 ' + collectCalls,
          text: '可核对的正文证据 ' + collectCalls,
          source: 'api',
          score: 80,
        },
      ],
    };
  };

  const ctx = {
    base: {},
    signal: null,
    settings: { ctx: 4096, deepResearchDepth: 2, deepResearchSources: 2, searchPages: 1, searchMaxPages: 2 },
    fetchText: async () => '',
    complete: async (base, messages) => {
      const sys = String((messages && messages[0] && messages[0].content) || '');
      if (sys.includes('研究规划')) {
        return json({
          goal: '核实一个事实',
          scope: '只核对公开来源',
          non_goals: ['不展开无关背景'],
          subquestions: [
            { question: '事实 A 是什么', purpose: '支撑结论 A', expected_evidence: '官方文档或一手来源' },
            { question: '事实 B 是什么', purpose: '支撑结论 B', expected_evidence: '独立来源交叉核对' },
          ],
        });
      }
      if (sys.includes('主研究智能体')) return answer;
      throw new Error('未预期的子智能体调用');
    },
  };
  return deepResearch.run({ question: '核实事实', depth: 2, max_sources: 2 }, ctx);
}

(async () => {
  try {
    const ok = await runWithAnswer('结论 A 成立 [1]，结论 B 也成立 [2]。');
    assert.ok(ok.ok);
    assert.ok(ok.output.includes('planner 目标：核实一个事实'));
    assert.ok(ok.output.includes('支撑结论 A'));
    assert.ok(ok.output.includes('引用校验：通过'));

    const bad = await runWithAnswer('结论 A 成立，但没有给出来源。');
    assert.ok(bad.ok);
    assert.ok(bad.output.includes('引用校验：未通过'));
    assert.ok(bad.output.includes('没有标注任何来源编号'));
    console.log('deep research checks passed');
  } finally {
    research.collect = originalCollect;
  }
})().catch(err => {
  console.error(err && err.stack || err);
  process.exit(1);
});
