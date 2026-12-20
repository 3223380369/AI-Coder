'use strict';

// 检索相关性：跑题结果要能被识别出来，正确结果不能被误杀。
const assert = require('assert');
const t = require('../core/research-text');

const q = '联网搜索一下，本地大模型推理时显存占用怎么估算';
const terms = t.queryTerms(q);
assert.ok(terms.length >= 6, '中文问句必须能切出关键词：' + JSON.stringify(terms));
assert.ok(terms.some(x => x === '显存') || terms.some(x => x.includes('显存')), '关键词里应包含“显存”：' + JSON.stringify(terms));

assert.strictEqual(
  t.offTopic({ title: 'Geek Uninstaller - 免费卸载工具', url: 'https://geekuninstaller.com/', snippet: '轻量卸载软件' }, q),
  true, '卸载工具跟显存估算无关，必须判为跑题');
assert.strictEqual(
  t.offTopic({ title: '估算大模型所需显存 - 阿里云帮助中心', url: 'https://help.aliyun.com/zh/pai/getting-started/estimation', snippet: '简易显存估算器，含激活值与 KV 缓存公式' }, q),
  false, '阿里云显存估算文档不能误杀');
assert.strictEqual(
  t.offTopic({ title: 'Ollama 显存占用实测', url: 'https://example.com/a', snippet: '7B 模型占用约 6GB' }, q),
  false, '同主题其他站点也放行');

// 英文查询沿用原有实体判断。
assert.strictEqual(
  t.offTopic({ title: '飞书开放平台', url: 'https://open.feishu.cn/', snippet: '企业协作' }, 'openalex api docs'),
  true, '英文实体不匹配要判跑题');
assert.strictEqual(
  t.offTopic({ title: 'OpenAlex API documentation', url: 'https://docs.openalex.org/', snippet: 'works authors sources' }, 'openalex api docs'),
  false, '英文实体匹配要放行');

// 没有可判词时不能乱杀（如纯符号或极短查询）。
assert.strictEqual(t.offTopic({ title: '任意页面', url: 'https://x.com/', snippet: '' }, '???'), false, '无关键词时不做判断');

// 长标题噪声：仓库描述页把整段文章塞进标题，正常网页标题不会又长又满是书名号和引号。
const noisy = 'zhaohmng-outlook-com/21- · “21世纪新政宣言”和“三朝罪恶元凶” ----推崇一篇见解温和奇特的文章《21世纪新政宣言》，和介绍一篇见解也独特但观点很强的文章供比较和参考： 21世纪新政宣言【让香港先行是唯一圆满解决问提的双赢方案！】（第3次修改） 20世纪苏联的消亡';
assert.strictEqual(t.noisyTitle(noisy), true, '超长且满是标点的标题要判为噪声');
assert.strictEqual(t.noisyTitle('估算大模型所需显存 - 阿里云帮助中心'), false, '正常标题不能误杀');

// 只命中一个很泛的词（如“研究”）不算相关：百科词条、热点新闻常这样混进来。
assert.strictEqual(
  t.offTopic({ title: 'Y（拉丁字母）_百度百科', url: 'https://baike.baidu.com/item/Y/3785800', snippet: '拉丁字母之一，常用于数学研究与表示未知数' }, q),
  true, '百科词条靠“研究”这种泛词混不进证据');
assert.strictEqual(
  t.offTopic({ title: '有开发者称某工具存在默认上传用户会话日志', url: 'https://www.zhihu.com/question/1', snippet: '讨论热度很高' }, q),
  true, '热点讨论与显存估算无关，必须剔除');

// 用户点名要官方出处时，导购站和资讯门户不算官方：既不能冒充官方，也不能一条都没有就空手。
assert.strictEqual(t.isThirdParty('https://post.smzdm.com/p/aomdz6nr/'), true, '什么值得买是第三方转述');
assert.strictEqual(t.isThirdParty('https://www.pconline.com.cn/ask/979145.html'), true, '太平洋问答是第三方转述');
assert.strictEqual(t.isThirdParty('https://blog.csdn.net/x/article/details/1'), true, 'CSDN 属于转述站');
assert.strictEqual(t.isThirdParty('https://help.aliyun.com/zh/pai/getting-started/estimation'), false, '厂商官方帮助中心不能算第三方');
assert.strictEqual(t.isThirdParty('https://nodejs.org/api/fs.html'), false, '官方项目文档不能算第三方');

console.log('research relevance checks passed');
