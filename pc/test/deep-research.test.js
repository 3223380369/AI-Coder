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
  const academicFlags = [];
  research.collect = async (query, opts) => {
    collectCalls++;
    queries.push(query);
    academicFlags.push(Boolean(opts && opts.academic));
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
    settings: { ctx: 4096, researchPreset: 'fast', deepResearchGapRounds: 0, deepResearchDepth: 2, deepResearchSources: 2, searchPages: 1, searchMaxPages: 2, researchCitationRepairAttempts: repairAttempts || 0 },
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
            { question: '事实 B 是什么', search_query: 'fact B independent', purpose: '支撑结论 B', expected_evidence: '独立来源交叉核对，优先论文或官方文档' },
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
  result.academicFlags = academicFlags;
  return result;
}

(async () => {
  try {
    const ok = await runWithAnswer('结论 A 成立 [1]，结论 B 也成立 [2]。');
    assert.ok(ok.ok);
    assert.ok(ok.output.includes('planner 目标：核实一个事实'));
    assert.ok(ok.output.includes('支撑结论 A'));
    assert.deepStrictEqual(ok.queries, ['fact A official', 'fact B independent']);
    assert.ok(ok.academicFlags.every(v => v === false), '查事实/文档类问题不应默认打开学术源');
    assert.ok(ok.output.includes('引用校验：通过'));
    assert.strictEqual(ok.sources.length, 2, '研究结果必须返回可点击的来源清单，不能只返回正文');
    assert.strictEqual(ok.sources[0].n, 1);
    assert.ok(ok.sources.every(s => s.url && s.title), '每条来源都要有标题和 URL');
    assert.ok(ok.validation && ok.validation.ok, '返回的来源要与引用校验一起给出');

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
      settings: { ctx: 4096, researchPreset: 'fast', deepResearchGapRounds: 0, deepResearchDepth: 4, deepResearchSources: 8, searchPages: 1, searchMaxPages: 2, researchCitationRepairAttempts: 0 },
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

    // reader 必须并行；缺口轮必须真的再检索一次，而不是只在计划里写“补搜”。
    let active = 0;
    let maxActive = 0;
    let gapCalls = [];
    research.collect = async (query) => {
      gapCalls.push(query);
      const n = gapCalls.length;
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 25));
      active--;
      return {
        items: [{
          title: '并行来源 ' + n,
          url: 'https://example.com/parallel-' + n,
          snippet: '证据 ' + n,
          text: '正文 ' + n,
          source: 'api', score: 80,
        }],
      };
    };
    const gapCtx = {
      base: {}, signal: null,
      settings: { ctx: 4096, researchPreset: 'deep', deepResearchDepth: 2, deepResearchSources: 1, deepResearchConcurrency: 2, deepResearchGapRounds: 1, deepResearchGapQueries: 1, searchPages: 1, searchMaxPages: 2, researchCitationRepairAttempts: 0 },
      fetchText: async () => '',
      complete: async (base, messages) => {
        const sys = String((messages && messages[0] && messages[0].content) || '');
        if (sys.includes('研究规划')) {
          return json({
            goal: '并行与缺口测试', scope: '公开来源', non_goals: [],
            subquestions: [
              { question: 'A', search_query: 'query A', purpose: '结论 A', expected_evidence: '一手来源 A' },
              { question: 'B', search_query: 'query B', purpose: '结论 B', expected_evidence: '独立来源 B' },
            ],
          });
        }
        if (sys.includes('研究缺口分析')) {
          return json({ gaps: [{ question: 'C', search_query: 'query gap C', reason: '缺少独立第三方证据' }] });
        }
        if (sys.includes('主研究智能体')) return '结论 A/B/C 均成立 [1][2][3]。';
        throw new Error('未预期的子智能体调用');
      },
    };
    const gap = await deepResearch.run({ question: '并行与缺口' }, gapCtx);
    if (!gap.ok) console.error('GAP OUTPUT\n' + gap.output);
    assert.ok(gap.ok, '缺口补搜后应通过引用校验');
    assert.ok(maxActive >= 2, 'reader 应真实并行，实际最大并发 ' + maxActive);
    assert.ok(gapCalls.includes('query gap C'), '缺口轮应真实发起补搜');
    assert.ok(gap.output.includes('gap[1] 发现 1 个缺口'), '应记录缺口轮');
    assert.ok(gap.output.includes('并发 2'), 'trace 应显示实际并发');

    console.log('deep research checks passed');
  } finally {
    research.collect = originalCollect;
  }
})().catch(err => {
  console.error(err && err.stack || err);
  process.exit(1);
});

