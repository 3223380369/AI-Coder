'use strict';

const assert = require('assert');
const research = require('../core/research');
const deepResearch = require('../tools/deep_research');
const originalCollect = research.collect;

function json(obj) {
  return JSON.stringify(obj);
}

async function runWithAnswer(answer, repair, repairAttempts) {
  let collectCalls = 0;
  const queries = [];
  research.collect = async (query) => {
    collectCalls++;
    queries.push(query);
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
    settings: { ctx: 4096, deepResearchDepth: 2, deepResearchSources: 2, searchPages: 1, searchMaxPages: 2, researchCitationRepairAttempts: repairAttempts || 0 },
    fetchText: async () => '',
    complete: async (base, messages) => {
      const sys = String((messages && messages[0] && messages[0].content) || '');
      if (sys.includes('研究规划')) {
        return json({
          goal: '核实一个事实',
          scope: '只核对公开来源',
          non_goals: ['不展开无关背景'],
          subquestions: [
            { question: '事实 A 是什么', search_query: 'fact A official', purpose: '支撑结论 A', expected_evidence: '官方文档或一手来源' },
            { question: '事实 B 是什么', search_query: 'fact B independent', purpose: '支撑结论 B', expected_evidence: '独立来源交叉核对' },
          ],
        });
      }
      if (sys.includes('主研究智能体')) return answer;
      if (sys.includes('引用修复')) return repair || answer;
      throw new Error('未预期的子智能体调用');
    },
  };
  const result = await deepResearch.run({ question: '核实事实', depth: 2, max_sources: 2 }, ctx);
  result.queries = queries;
  return result;
}

(async () => {
  try {
    const ok = await runWithAnswer('结论 A 成立 [1]，结论 B 也成立 [2]。');
    assert.ok(ok.ok);
    assert.ok(ok.output.includes('planner 目标：核实一个事实'));
    assert.ok(ok.output.includes('支撑结论 A'));
    assert.deepStrictEqual(ok.queries, ['fact A official', 'fact B independent']);
    assert.ok(ok.output.includes('引用校验：通过'));

    const bad = await runWithAnswer('结论 A 成立，但没有给出来源。');
    assert.strictEqual(bad.ok, false, '引用校验未通过时不能返回 ok=true');
    assert.ok(bad.output.includes('引用校验：未通过'));
    assert.ok(bad.output.includes('没有标注任何来源编号'));

    const repaired = await runWithAnswer(
      '结论 A 成立，但没有给出来源。',
      '结论 A 成立 [1]，结论 B 也成立 [2]。',
      1
    );
    assert.ok(repaired.ok, '引用修复后应通过');
    assert.ok(repaired.output.includes('引用修复第 1 轮：通过'));

    const unsupported = await runWithAnswer(
      'Electron 最新稳定版是 v28.0.0，发布日期 2024-06-17 [1][2]。',
      '证据不足，无法确认版本号和发布日期 [1][2]。',
      0
    );
    assert.strictEqual(unsupported.ok, false, '证据里没有的版本号/日期必须判失败');
    assert.ok(unsupported.output.includes('证据未包含：版本 28.0.0、日期 2024-6-17'), '应识别证据里没有的版本号/日期：' + unsupported.output.slice(0, 800));

    const unsupportedFixed = await runWithAnswer(
      'Electron 最新稳定版是 v28.0.0，发布日期 2024-06-17 [1][2]。',
      '证据不足，无法确认版本号和发布日期 [1][2]。',
      1
    );
    assert.ok(unsupportedFixed.ok, '修复为证据不足后应通过');

    // 不传 depth/max_sources 时，必须读取设置里的 4 个子问题、8 条来源，不能再回落到 3/6。
    let defaultsCalls = [];
    research.collect = async (query, opts) => {
      defaultsCalls.push({ query, maxResults: opts && opts.maxResults });
      return {
        items: [{
          title: '默认来源 ' + defaultsCalls.length,
          url: 'https://example.com/default-' + defaultsCalls.length,
          snippet: '证据', text: '正文证据', source: 'api', score: 80,
        }],
      };
    };
    const defaultsCtx = {
      base: {}, signal: null,
      settings: { ctx: 4096, deepResearchDepth: 4, deepResearchSources: 8, searchPages: 1, searchMaxPages: 2, researchCitationRepairAttempts: 0 },
      fetchText: async () => '',
      complete: async (base, messages) => {
        const sys = String((messages && messages[0] && messages[0].content) || '');
        if (sys.includes('研究规划')) {
          return json({
            goal: '默认设置测试', scope: '公开来源', non_goals: [],
            subquestions: [1, 2, 3, 4].map(n => ({
              question: '子问题 ' + n, search_query: 'query ' + n,
              purpose: '目的 ' + n, expected_evidence: '证据 ' + n,
            })),
          });
        }
        if (sys.includes('主研究智能体')) return '结论 [1]。';
        throw new Error('未预期的子智能体调用');
      },
    };
    const defaults = await deepResearch.run({ question: '默认设置' }, defaultsCtx);
    assert.strictEqual(defaultsCalls.length, 4, '未传 depth 时应按设置拆 4 个子问题');
    assert.ok(defaultsCalls.every(x => x.maxResults === 8), '未传 max_sources 时应按设置取 8 条来源');
    assert.ok(defaults.output.includes('planner 目标：默认设置测试'));
    console.log('deep research checks passed');
  } finally {
    research.collect = originalCollect;
  }
})().catch(err => {
  console.error(err && err.stack || err);
  process.exit(1);
});

