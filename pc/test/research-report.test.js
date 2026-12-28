'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const research = require('../core/research');
const kb = require('../core/kb');
const deepResearch = require('../tools/deep_research');

const originalCollect = research.collect;
const originalKbSearch = kb.search;

function json(obj) { return JSON.stringify(obj); }

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-report-'));
  const localItems = [{
    title: '本地 OpenAlex 笔记',
    url: 'kb://kabc#0',
    snippet: 'OpenAlex API 官方文档是 docs.openalex.org',
    text: 'OpenAlex API 官方文档是 docs.openalex.org，提供 works、authors、sources 等实体。',
    source: 'kb', score: 0.9,
  }];

  // 直接校验 [L1]：合法本地引用应通过，越界的 [L2] 必须被判失败。
  const good = research.validateAnswer('官方文档是 docs.openalex.org [L1]。', [], null, localItems);
  assert.ok(good.ok, '合法本地引用应通过：' + JSON.stringify(good));
  assert.deepStrictEqual(good.localCited, [1]);
  const bad = research.validateAnswer('官方文档是 docs.openalex.org [L2]。', [], null, localItems);
  assert.strictEqual(bad.ok, false, '越界本地引用必须失败');
  assert.ok(bad.issues.join('；').includes('不存在的本地证据编号'), bad.issues.join('；'));

  // 资料块里给了“发布：2026-10-15”，模型照着写出来不算编造；它只写在 created 字段里，
  // 校验时也必须认，否则会给用户看一条冤枉模型的红字（2026-12-25 真实发生过）。
  const datedItems = [{ title: '量化格式怎么选', url: 'https://blog.csdn.net/x/1', snippet: '量化对比', text: '正文里没有写日期', createdAt: '2026-10-15', source: 'csdn' }];
  const quoted = research.validateAnswer('这篇发布于 2026-10-15，讲的是量化格式 [1]。', datedItems, null, []);
  assert.ok(!quoted.unsupported.length, '照抄资料块里的发布日期不该被判编造：' + quoted.unsupported.join('、'));
  // 补零差异：资料里是 2025-08-20，回答写成“2025 年 8 月 20 日”，也必须认。
  const padItems = [{ title: '量化原理', url: 'https://juejin.cn/post/1', snippet: '原理', text: '正文没有日期', createdAt: '2025-08-20', source: 'juejin' }];
  const padded = research.validateAnswer('关于量化原理的资料发布于 2025 年 8 月 20 日 [1]。', padItems, null, []);
  assert.ok(!padded.unsupported.length, '补零不同不该算编造：' + padded.unsupported.join('、'));
  const invented = research.validateAnswer('这篇发布于 2025-8-20，讲的是量化格式 [1]。', datedItems, null, []);
  assert.ok(invented.unsupported.includes('日期 2025-8-20'), '编出来的日期仍然要被抓到');

  // 链接真实性：答案里凭空拼出来的官网地址必须被点名，且能被清洗掉；本轮真抓到的同站链接放行。
  const webItems = [{ title: '阿里云显存估算', url: 'https://help.aliyun.com/zh/pai/estimation', snippet: '显存估算', text: '显存估算公式', source: 'api', score: 90 }];
  const fakeAns = '可参考 https://huggingface.co/tasks/model-memory-calculator 这个工具 [1]。';
  const fake = research.validateAnswer(fakeAns, webItems, null, []);
  assert.ok(fake.fabricated.includes('https://huggingface.co/tasks/model-memory-calculator'), '编造链接必须被点名');
  assert.ok(fake.issues.join('；').includes('没有抓取过的站点'), '编造链接要进校验问题清单');
  const cleaned = research.sanitizeLinks(fakeAns, webItems, []);
  assert.strictEqual(cleaned.removed.length, 1, '应移除 1 条未核实链接');
  assert.ok(!cleaned.text.includes('model-memory-calculator'), '正文里不能再出现编造链接');
  assert.ok(cleaned.text.includes('https://help.aliyun.com/zh/pai/estimation'), '应补上本轮真实来源');
  const sameSite = research.sanitizeLinks('见 https://help.aliyun.com/ 首页 [1]。', webItems, []);
  assert.strictEqual(sameSite.removed.length, 0, '同站不同路径应视为可核实');
  // Markdown 链接写法：不能渲染成“[](空)”这种残句，要保留文字并标明未核实。
  const mdLink = research.sanitizeLinks('官网链接：[Model Memory Calculator](https://huggingface.co/tasks/model-memory-calculator)', webItems, []);
  assert.ok(mdLink.text.includes('Model Memory Calculator（未核实链接已省略）'), '保留链接文字并标注：' + mdLink.text);
  assert.ok(!mdLink.text.includes(']('), '不能留下空的 Markdown 链接语法：' + mdLink.text);
  assert.ok(!mdLink.text.includes('model-memory-calculator'), '未核实地址必须消失');
  const localLink = research.validateAnswer('见 https://docs.openalex.org/api [L1]。', webItems, null, [{ title: 'note', url: 'https://docs.openalex.org/api', snippet: 'x', text: 'y', source: 'kb' }]);
  assert.strictEqual(localLink.fabricated.length, 0, '本地证据里的链接也算数');

  research.collect = async (query) => ({
    items: [{ title: '网页来源', url: 'https://example.com/a', snippet: '网页证据', text: '网页正文证据', source: 'api', score: 80 }],
  });
  kb.search = () => [{ doc: { id: 'kabc', title: '本地 OpenAlex 笔记', source: 'D:/notes/openalex.md' }, text: localItems[0].text, idx: 0, score: 0.9 }];

  const ctx = {
    base: 'http://127.0.0.1:18080',
    reportDir: dir,
    signal: null,
    settings: {
      ctx: 4096, researchPreset: 'fast', deepResearchGapRounds: 0, deepResearchDepth: 2,
      deepResearchSources: 2, searchPages: 1, searchMaxPages: 2,
      researchCitationRepairAttempts: 0, researchCriticRounds: 1, researchKbResults: 2,
    },
    fetchText: async () => '',
    complete: async (base, messages) => {
      const sys = String((messages && messages[0] && messages[0].content) || '');
      if (sys.includes('研究规划')) {
        return json({
          goal: '核对 OpenAlex 官方文档',
          subquestions: [{ question: '官方文档地址', search_query: 'OpenAlex API docs', purpose: '确认地址', expected_evidence: '官方文档' }],
        });
      }
      if (sys.includes('主研究智能体')) return '官方文档是 docs.openalex.org [L1]，网页也可见 [1]。';
      if (sys.includes('研究批判')) {
        return json({ unsupported: [], contradictions: [{ claim: '文档地址既是 docs.openalex.org 又是 help.openalex.org', explanation: '两处地址口径不一致' }], missing: ['未核对中文镜像站'] });
      }
      return '';
    },
  };

  const r = await deepResearch.run({ question: '核对 OpenAlex 官方文档', depth: 2, max_sources: 2, critic_rounds: 1, kb_results: 2 }, ctx);
  assert.ok(r.ok, '本地证据 + 网页证据应通过引用校验：' + r.output.slice(0, 600));
  assert.strictEqual(r.localSources.length, 1, '应返回本地证据清单');
  assert.strictEqual(r.localSources[0].n, 'L1');
  assert.ok(r.critic && r.critic.length === 1, '应跑 1 轮批判复核');
  assert.ok(r.critic[0].missing.includes('未核对中文镜像站'), '批判结论应被解析');
  assert.ok(r.critic[0].contradictions.length === 1 && typeof r.critic[0].contradictions[0] === 'string', '对象式矛盾必须转成可读文本');
  assert.ok(r.critic[0].contradictions[0].includes('文档地址'), '矛盾文本不能丢内容');
  assert.ok(r.output.includes('批判性复核'), '正文应带批判复核段');
  assert.ok(r.report && r.report.md && fs.existsSync(r.report.md), '必须落盘 Markdown 报告');
  const md = fs.readFileSync(r.report.md, 'utf8');
  assert.ok(md.includes('## 本地知识库证据'), '报告应包含本地证据表');
  assert.ok(md.includes('[L1]'), '报告应保留 [L1] 编号');
  assert.ok(md.includes('批判性复核'), '报告应包含批判复核');
  assert.ok(fs.existsSync(r.report.json), '必须落盘 JSON 报告');

  research.collect = originalCollect;
  kb.search = originalKbSearch;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('research report/kb/critic checks passed');
})().catch(err => {
  research.collect = originalCollect;
  kb.search = originalKbSearch;
  console.error(err);
  process.exit(1);
});
