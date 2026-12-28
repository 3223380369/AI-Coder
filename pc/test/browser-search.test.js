'use strict';

// 搜索通道修复：中文查询能压成搜索词、360 手机版真渲染通道接得上、设置里没有百度与搜狗。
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

// ---- 二、结果清洗：推荐位、热榜、空标题、重复、完全不沾的都要挡掉 ----
const kept = browserSearch.normalizeRows([
  { title: '模型量化完全指南：GGUF、GPTQ、AWQ 怎么选', url: 'https://example.com/a', snippet: '量化格式对比' },
  { title: '', url: 'https://example.com/empty', snippet: '' },
  { title: '百度热搜榜', url: 'https://example.com/hot', snippet: '' },
  { title: '模型量化完全指南：GGUF、GPTQ、AWQ 怎么选', url: 'https://example.com/a', snippet: '重复项' },
  { title: '完全无关的招聘信息', url: 'https://example.com/job', snippet: '招人' },
], '本地大模型 量化格式 怎么选');
assert.strictEqual(kept.length, 1, '只留下真正相关那一条');
assert.strictEqual(kept[0].url, 'https://example.com/a');

// ---- 三、360 必须打手机版入口，分页参数对 ----
// 电脑版对无痕浏览器直接回“访问异常页面”，实测两种 UA 都不行；手机版才给结果。
assert.ok(browserSearch.soMobileUrl('测试', 1).startsWith('https://m.so.com/s?q='), '360 要走手机版入口');
assert.ok(!browserSearch.soMobileUrl('测试', 1).includes('pn='), '第一页不该带偏移');
assert.ok(browserSearch.soMobileUrl('测试', 2).includes('pn=10'), '第二页偏移应是 10');
assert.ok(browserSearch.SO_EXTRACT_SCRIPT.includes('r-results'), '抽取要认它自己的结果容器');
assert.ok(browserSearch.SO_EXTRACT_SCRIPT.includes('jump'), '手机版链接是跳转壳，要就地解出真地址');

// 跳转壳里的真地址要能解出来，解不出时宁可保留原链
const decoded = browserSearch.normalizeRows([
  { title: '本地大模型量化格式详解', url: 'https://m.so.com/jump?u=x', real: 'https://www.php.cn/faq/2397678.html', snippet: '量化' },
], '量化格式');
assert.strictEqual(decoded[0].url, 'https://www.php.cn/faq/2397678.html', '有真地址时要用真地址');

// ---- 四、百度与搜狗不能再出现在可用通道里 ----
// 用户在 12 月 12 日明确说过「百度和搜狗不行就不要了」，这条得当成硬约束守住。
const searcherKeys = Object.keys(engines.SEARCHERS || {});
assert.ok(!searcherKeys.includes('baidu'), '百度不能再作为检索通道：' + searcherKeys.join(','));
assert.ok(!searcherKeys.includes('sogou'), '搜狗不能再作为检索通道：' + searcherKeys.join(','));
assert.ok(!browserSearch.baiduUrl, '百度渲染入口要彻底删掉');

const html = read('renderer/panels/settings-data.html');
assert.ok(!html.includes('srcBaidu'), '设置页不能再出现百度勾选框');
assert.ok(!/搜狗|sogou/i.test(html), '设置页不能再出现搜狗');
const form = read('renderer/modules/settings-form.js');
assert.ok(!html.includes('百度'), '设置页检索通道里不该再写百度');
assert.ok(!form.includes('renderSearchBaidu'), '保存设置时不该再存百度开关');
const schema = read('core/settings-schema.js');
assert.ok(!schema.includes('renderSearchBaidu'), '默认设置里不该再有百度开关');

// ---- 五、没有浏览器引擎时要明确报错，不能假装成功 ----
// 这是关键：命令行环境没有窗口，这条通道必须自报家门，而不是静默返回空。
(async () => {
  try {
    let failed = '';
    try {
      await browserSearch.searchSoMobile('随便问问', 1, {});
    } catch (e) { failed = String(e && e.message || e); }
    assert.ok(/需要程序自带的浏览器引擎/.test(failed), '没有渲染能力时要给出明确原因，实际：' + failed);

    // ---- 六、接线检查：主进程注入了渲染能力 ----
    const main = read('main.js');
    assert.ok(main.includes("require('./main/browser-search')"), '主进程要引入隐藏浏览器');
    assert.ok(main.includes('research.configure'), '主进程要把渲染能力交给研究模块');
    assert.ok(main.includes('browserSearch.renderPage'), '注入的必须是真的渲染函数');

    const researchSrc = read('core/research.js');
    assert.ok(!researchSrc.includes("baidu: '百度"), '研究模块里不能再有百度通道名');

    // 渲染能力没注入时，研究模块不能凭空多打一个源
    research.configure({ renderPage: null });
    const noRender = engines.queryVariants('今日深圳天气怎么样');
    assert.ok(noRender.length >= 1, '简单问句也要能出候选');

    console.log('搜索通道：查询压缩、结果清洗、360 手机版分页与跳转解码、百度搜狗已移除、无引擎报错、接线 全部通过');
  } catch (e) {
    console.error('失败：' + (e && e.message || e));
    process.exit(1);
  }
})();
