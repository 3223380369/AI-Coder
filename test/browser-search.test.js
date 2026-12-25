'use strict';

// 搜索通道修复：中文查询能搜到东西、百度真渲染通道接得上。
// 这一组测的都是「以前实测坏掉、现在必须好」的点，不是为了凑覆盖率。
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const engines = require('../core/research-engines');
const browserSearch = require('../core/browser-search');
const research = require('../core/research');

// ---- 一、长中文问句要能压成搜索词 ----
const variants = engines.queryVariants('本地大模型 量化格式 怎么选 对速度影响');
assert.ok(variants.length >= 2, '长中文句至少要给出两档候选');
const core = variants[0];
assert.ok(core.includes('量化格式'), '核心词里要保住主题词「量化格式」：' + core);
assert.ok(!/怎么选|的影响/.test(core), '核心词里不该留疑问尾巴：' + core);
assert.ok(core.length < '本地大模型 量化格式 怎么选 对速度影响'.length, '压缩后要比原句短');
assert.ok(variants.includes('本地大模型 量化格式 怎么选 对速度影响'), '原句要留作最后一档');

// 英文查询不该被乱改
assert.deepStrictEqual(engines.queryVariants('llama.cpp gguf quantization'), ['llama.cpp gguf quantization']);

// ---- 二、百度结果清洗：推广、热榜、空标题都要挡掉 ----
const kept = browserSearch.normalizeRows([
  { title: '模型量化完全指南：GGUF、GPTQ、AWQ 怎么选', url: 'https://example.com/a', snippet: '量化格式对比' },
  { title: '', url: 'https://example.com/empty', snippet: '' },
  { title: '百度热搜榜', url: 'https://example.com/hot', snippet: '' },
  { title: '模型量化完全指南：GGUF、GPTQ、AWQ 怎么选', url: 'https://example.com/a', snippet: '重复项' },
  { title: '完全无关的招聘信息', url: 'https://example.com/job', snippet: '招人' },
], '本地大模型 量化格式 怎么选');
assert.strictEqual(kept.length, 1, '只留下真正相关那一条');
assert.strictEqual(kept[0].url, 'https://example.com/a');

// 有真实地址时优先用真实的，别把跳转壳给出去
const withReal = browserSearch.normalizeRows([
  { title: '量化格式对比', url: 'https://www.baidu.com/link?url=abc', real: 'https://cloud.tencent.com/developer/article/1', snippet: '量化' },
], '量化格式');
assert.strictEqual(withReal[0].url, 'https://cloud.tencent.com/developer/article/1');

// ---- 三、分页地址拼得对 ----
assert.ok(browserSearch.baiduUrl('测试', 1).includes('wd='), '第一页要带查询词');
assert.ok(!browserSearch.baiduUrl('测试', 1).includes('pn='), '第一页不该带偏移');
assert.ok(browserSearch.baiduUrl('测试', 3).includes('pn=20'), '第三页偏移应是 20');

// 360 必须打手机版入口：电脑版对无痕浏览器直接回“访问异常页面”，实测两种 UA 都不行
assert.ok(browserSearch.soMobileUrl('测试', 1).startsWith('https://m.so.com/s?q='), '360 要走手机版入口');
assert.ok(!browserSearch.soMobileUrl('测试', 1).includes('pn='), '360 第一页不该带偏移');
assert.ok(browserSearch.soMobileUrl('测试', 2).includes('pn=10'), '360 第二页偏移应是 10');
assert.ok(browserSearch.SO_EXTRACT_SCRIPT.includes('r-results'), '360 抽取要认它自己的结果容器');
assert.ok(browserSearch.SO_EXTRACT_SCRIPT.includes('jump'), '360 的手机版链接是跳转壳，要就地解出真地址');

// ---- 四、没有浏览器引擎时要明确报错，不能假装成功 ----
// 这是关键：命令行环境没有窗口，这条通道必须自报家门，而不是静默返回空。
(async () => {
  try {
    let failed = '';
    try {
      await browserSearch.searchBaidu('随便问问', 1, {});
    } catch (e) { failed = String(e && e.message || e); }
    assert.ok(/需要程序自带的浏览器引擎/.test(failed), '没有渲染能力时要给出明确原因，实际：' + failed);

    // 360 手机版同理：没有渲染能力要自己说清楚，不能装成“搜过了没结果”
    let failed360 = '';
    try {
      await browserSearch.searchSoMobile('随便问问', 1, {});
    } catch (e) { failed360 = String(e && e.message || e); }
    assert.ok(/需要程序自带的浏览器引擎/.test(failed360), '360 通道没有渲染能力也要明说，实际：' + failed360);

    // ---- 五、接线检查：主进程注入了渲染能力，设置里有开关 ----
    const main = read('main.js');
    assert.ok(main.includes("require('./main/browser-search')"), '主进程要引入隐藏浏览器');
    assert.ok(main.includes('research.configure'), '主进程要把渲染能力交给研究模块');
    assert.ok(main.includes('browserSearch.renderPage'), '注入的必须是真的渲染函数');

    const researchSrc = read('core/research.js');
    assert.ok(researchSrc.includes('renderSearchBaidu'), '老配置要能自动补上百度通道');
    assert.ok(researchSrc.includes("baidu: '百度（真实渲染）'"), '百度要有中文名，界面上才看得懂');

    const html = read('renderer/panels/settings-data.html');
    assert.ok(html.includes('id="srcBaidu"'), '设置页要有百度的勾选框');
    const form = read('renderer/modules/settings-form.js');
    assert.ok(form.includes('renderSearchBaidu:'), '保存设置时要记住这个开关');
    assert.ok(form.includes("$('#srcBaidu').checked = s.renderSearchBaidu !== false"), '老配置默认勾上');

    // 渲染能力没注入时，研究模块不能凭空多打一个源
    research.configure({ renderPage: null });
    const noRender = engines.queryVariants('今日深圳天气怎么样');
    assert.ok(noRender.length >= 1, '简单问句也要能出候选');

    console.log('搜索通道：查询压缩、结果清洗、分页、无引擎报错、接线 全部通过');
  } catch (e) {
    console.error('失败：' + (e && e.message || e));
    process.exit(1);
  }
})();
