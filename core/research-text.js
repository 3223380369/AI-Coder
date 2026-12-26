'use strict';

const { URL } = require('url');

// 文档/API 类查询的实体词：用来防止 SEO 站、内容农场和无关论文靠“官方/文档/API”这种通用词蹭到前排。
const ENTITY_STOP = new Set([
  'api', 'apis', 'official', 'documentation', 'document', 'docs', 'doc', 'reference', 'references',
  'guide', 'guides', 'help', 'center', 'latest', 'version', 'versions', 'stable', 'release', 'releases',
  'changelog', 'what', 'how', 'to', 'use', 'using', 'with', 'from', 'for', 'and', 'the', 'of', 'in', 'on',
  'is', 'are', 'source', 'sources', 'open', 'data', 'type', 'types', 'core', 'feature', 'features',
  'information', 'info', 'public', 'only', 'address', 'url', 'support', 'supports', 'capability', 'capabilities',
]);
const CONTENT_FARM = /(?:^|\.)(aiproducthub|moriapi|dwo|10100|csdn|wenku\.csdn|image\.so|juejin|segmentfault|baidu|so|360|zhihu|jianshu|xiaohongshu|weibo|toutiao|douban|bilibili|sogou|sm|163|sina|cnblogs|51cto|runoob|w3schools)\./i;

// 平台名只说明“在哪个系统上”，不说明“在讲什么”。问题里带这类词时，
// 一个只提到系统的下载页不能算相关（问 llama.cpp 编译报错，页面写“下载 Windows 11”就是蹭词）。
const PLATFORM_WORDS = new Set(['windows', 'linux', 'macos', 'mac', 'android', 'ios', 'ipados', 'docker', 'wsl',
  'ubuntu', 'debian', 'centos', 'fedora', 'arm64', 'x64', 'x86', 'win10', 'win11', 'win7']);

function queryEntities(q) {
  const m = String(q || '').match(/[A-Za-z][A-Za-z0-9.+#_-]{2,}/g) || [];
  return m.map(x => x.toLowerCase()).filter(x => !ENTITY_STOP.has(x)).slice(0, 3);
}

// 带主题的英文/型号词（排除平台名），用来判断结果是不是只在蹭平台词。
function subjectEntities(q) {
  return queryEntities(q).filter(e => !PLATFORM_WORDS.has(e));
}

function hasPrimaryEntity(it, q) {
  const ents = queryEntities(q);
  if (!ents.length) return true;
  const text = (String(it.title || '') + ' ' + String(it.url || '') + ' ' + String(it.snippet || '')).toLowerCase();
  return ents.some(e => text.includes(e));
}

function isContentFarm(url) {
  return CONTENT_FARM.test(hostOf(url));
}

// 导购站、资讯门户、问答聚合不算“内容农场”（内容是相关的），但也不是官方一手来源。
// 用户点名要官方出处时，这类页面只能当第三方转述，必须标注、排在官方站之后。
const THIRD_PARTY = /(?:^|\.)(smzdm|pconline|zol|ithome|cnbeta|36kr|tmtpost|huxiu|sohu|sina|163|qq|ifeng|baijiahao|chinaz|oschina|infoq|tgbus|pchome|yesky|donews|leiphone|geekpark|sspai)\./i;
function isThirdParty(url) {
  const h = hostOf(url);
  if (!h) return false;
  return isContentFarm(url) || THIRD_PARTY.test(h);
}

// 新闻频道页/聚合首页：路径只有一层（或就是频道根），URL 里没有文章号或日期。
// 这类页永远“看起来最新”，却没有一条当天新闻；把它当“今天的新闻”用就是拿旧闻冒充。
function isChannelPage(it) {
  const u = String((it && it.url) || '');
  let pathname = '';
  try { pathname = new URL(u).pathname; } catch (_) { return false; }
  const segs = pathname.split('/').filter(Boolean);
  if (!segs.length) return true;
  // 路径段本身写着“频道/栏目/节点/列表”的，一定是聚合页，里面永远没有“这一条新闻”。
  // 反例教训：thepaper.cn/channel_119908、stdaily.com/web/gjxw/node_388.html、
  // taiwan.cri.cn/list/keji 都被旧规则当成深路径文章页放了过去，最后当成“今天的新闻”交给用户。
  if (/(?:^|\/)(?:channel|channels|node|nodes|list|lists|category|categories|cat|col|column|columns|topic|topics|section|sections|tag|program|hub)(?:[_\-./]|\d|$)/i.test(pathname)) return true;
  if (segs.length >= 2) return false;             // 深路径基本是文章页
  if (/newsdetail|article|detail|content|\/a\/|\/p\/|\/post\//i.test(pathname)) return false;
  if (/\d{6,}/.test(pathname)) return false;      // 长编号＝文章 id
  // 单段路径（/channel_25950、/tech、/news）就是频道页或栏目页。
  return true;
}


// 正常网页标题不会又长又满是书名号/引号，这里按“长度 + 标点密度”判断。
function noisyTitle(title) {
  const t = String(title || '').trim();
  if (t.length <= 100) return false;
  const marks = (t.match(/[《》「」“”‘’!！?？]/g) || []).length;
  return marks >= 3;
}

// 中文长句没有分词器，但检索只需要判断“这条结果跟问题有没有关系”。
// 做法：去掉疑问词/虚词，剩下的中文片段按两字滑窗切，再与英文实体合并。
// 相对时间词在检索里没有信息量，还会把结果带偏：问“今天的科技新闻”会被理解成查“今天”，
// 回来的是黄历、日历、天气预报。检索式和相关性判定都要把它剔掉。
const REL_TIME_RE = /(?:今天|今日|昨天|昨日|前天|最近|近期|这几天|这两天|当前|目前|现在|今儿)(?:的)?/g;
const QUERY_STOP_CN = /(怎么样|怎么|如何|为什么|什么|哪些|哪个|一下|请问|帮我|告诉我|介绍一下|推荐|请问一下|是不是|有没有|能不能|可以|需要|一般|时候|现在|最新|最好|最火|热门|关于|以及|还有|这个|那个|我们|你们|他们|给我|给个|条并|标注|注明|三条|两条|五条|十条|几条|来源|出处|引用|整理|总结|列表|做成|写成)/g;
function queryTerms(q) {
  const s = String(q || '').toLowerCase().replace(REL_TIME_RE, ' ');
  const out = new Set(queryEntities(s));
  const cleaned = s.replace(QUERY_STOP_CN, ' ');
  for (const seg of cleaned.split(/[^\u4e00-\u9fa5]+/)) {
    if (!seg) continue;
    if (seg.length <= 4) { if (seg.length >= 2) out.add(seg); continue; }
    for (let i = 0; i + 2 <= seg.length; i++) out.add(seg.slice(i, i + 2));
  }
  return Array.from(out).filter(t => t.length >= 2).slice(0, 48);
}

// 一条结果是不是跑题：标题/网址/摘要里要出现足够多的查询词。
// 只命中一个很泛的词（比如“研究”）不能算相关——百度百科、热点新闻就是靠这种巧合混进来的。
// 注意：搜索源会给中文词之间插空格（“人工 智能”“新 模型”），不还原就会把好结果判成跑题。
// 这些词本身没有主题信息：任何领域的文章都可能出现“格式”“速度”“本地”“教程”。
// 一条结果如果只命中这类词，就不算跟问题有关——否则问量化格式时会混进“CAD图纸用什么软件打开”。
const COMMON_TERMS = new Set(['格式', '速度', '影响', '本地', '区别', '对比', '方法', '教程', '使用', '选择',
  '价格', '功能', '介绍', '大全', '最新', '免费', '下载', '安装', '入门', '详解', '指南', '怎么', '什么',
  '如何', '哪个', '哪些', '推荐', '一下', '需要', '可以', '支持', '问题', '原因', '解决']);

function offTopic(it, q, need) {
  const terms = queryTerms(q);
  if (!terms.length) return false;
  const text = (String(it.title || '') + ' ' + String(it.url || '') + ' ' + String(it.snippet || ''))
    .toLowerCase()
    .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1');
  const hits = terms.filter(t => text.includes(t));
  // 阈值按查询词数分档：短查询（“科技新闻”“显卡价格”）本身就是泛词，要求命中两个词太严，
  // 会把“新浪科技”这种真的相关的门户判成跑题；长查询才要求命中两个以上。
  const threshold = Number(need) > 0 ? Number(need) : (terms.length >= 7 ? 2 : 1);
  if (hits.length < threshold) return true;
  // 只靠“格式/速度/本地”这类空词凑够数量，仍然算跑题。
  // 前提是问题里确实有带主题的词，否则提问本身就是泛词（“图片格式怎么转”），不能一刀切。
  const hasSolidTerm = terms.some(t => !COMMON_TERMS.has(t));
  const solid = hits.filter(t => !COMMON_TERMS.has(t));
  if (hasSolidTerm && solid.length === 0) return true;
  // 问题里有具体的产品/项目/型号词时，结果必须提到其中一个，只提系统名不算。
  // 例：问“llama.cpp 在 Windows 上报错”，只写“下载 Windows 11”的页面判为跑题。
  const subjects = subjectEntities(q);
  if (subjects.length && !subjects.some(e => text.includes(e))) return true;
  return false;
}


// 导航/入口页：标题是“某某入口/官网/登录/注册”，网址又只有根路径。
// 这类页在搜索里常被当成“最新结果”，其实是产品首页，读了也没有任何资料。
// 用户自己就在找官网/入口时不删，否则“豆包官网”会被清空。
const NAV_TITLE = /(?:入口|登录|注册|官网|官方网站|网址|网址导航|导航|下载页|客户端)$/;
function isNavPage(it, q) {
  const title = String((it && it.title) || '').trim();
  if (!NAV_TITLE.test(title)) return false;
  if (/(官网|入口|登录|注册|下载|导航)/.test(String(q || ''))) return false;
  try {
    const p = new URL(String((it && it.url) || '')).pathname.replace(/\/+$/, '');
    if (p && p !== '/index.html' && p !== '/index.htm' && p !== '/index.php') return false;
  } catch (_) { return false; }
  return true;
}

function decode(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function stripHtml(html) {
  return decode(String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim());
}

// 保留正文、去掉导航/推荐/广告/登录/版权等噪音
function extractText(html, url) {
  let s = String(html || '');
  const titleM = s.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || s.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const title = titleM ? stripHtml(titleM[1]) : '';
  const article = s.match(/<article[^>]*>([\s\S]*?)<\/article>/i) || s.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  if (article && article[1].length > s.length * 0.15) s = article[1];
  s = s
    .replace(/<(script|style|noscript|svg|canvas|template|iframe|form|nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<div[^>]*(?:class|id)=["'][^"']*(?:comment|recommend|related|footer|header|nav|breadcrumb|sidebar|advert|cookie|share|login|subscribe|popup|modal|toolbar|pagination)[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<[^>]+>/g, '\n');
  s = decode(s)
    .replace(/\r/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const lines = [];
  const seen = new Set();
  for (let line of s.split(/\n+/)) {
    // 标签属性里带尖括号时，上一步的去标签会漏掉半截，残留的 <a href=... 会原样进证据，这里再兜一次。
    line = line.replace(/<[^>]*>?/g, ' ').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (line.length < 2 && !/[，。！？；：]/.test(line)) continue;
    if (/^(登录|注册|下载[AP]P|扫码|关注|分享|收藏|点赞|评论|广告|Copyright|©|版权所有|免责声明|相关阅读|推荐阅读|热门推荐|上一篇|下一篇|返回顶部|更多精彩|点击查看)/i.test(line)) continue;
    if (/^(首页|上一页|下一页|搜索|菜单|导航)$/i.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    lines.push(line);
    if (lines.join('\n').length > 8000) break;
  }
  return { title, text: lines.join('\n').slice(0, 8000) };
}

function canonicalUrl(u, base) {
  try {
    const x = new URL(decode(u), base || undefined);
    if (x.protocol !== 'http:' && x.protocol !== 'https:') return '';
    // Bing 跳转链接里的 u 是 base64url 编码的真实地址
    if (/bing\.com$/i.test(x.hostname) || /\.bing\.com$/i.test(x.hostname)) {
      const raw = x.searchParams.get('u') || x.searchParams.get('url');
      if (raw && /^a1/i.test(raw)) {
        try {
          const b = raw.slice(2).replace(/-/g, '+').replace(/_/g, '/');
          const decoded = Buffer.from(b, 'base64').toString('utf8');
          if (/^https?:\/\//i.test(decoded)) return canonicalUrl(decoded);
        } catch (_) {}
      }
    }
    if (/so\.com|sogou\.com|duckduckgo\.com/i.test(x.hostname)) {
      const real = x.searchParams.get('url') || x.searchParams.get('u') || x.searchParams.get('target');
      if (real && /^https?:\/\//i.test(real)) return canonicalUrl(real);
    }
    x.hash = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'spm', 'from'].forEach(k => x.searchParams.delete(k));
    return x.toString();
  } catch (_) { return ''; }
}

function cleanUrl(u, base) { return canonicalUrl(u, base); }

function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./i, '').toLowerCase(); } catch (_) { return ''; }
}

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local')) return true;
  if (/^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (h === '0.0.0.0' || h === '[::1]' || h === '::1') return true;
  return false;
}

// 必应的市场参数固定走英文区。项目文档（DEEP-RESEARCH 第 41 行）记载过：
// cc=cn + zh-Hans 会让英文技术查询返回 0 条或本地导航站，0.1.79 已改回固定值。
// 2026-12-23 实测中文查询在两种参数下返回结果一致，没必要再按语言分支。
// 必应 RSS/网页接口对市场参数很敏感。实测：设成中文市场（mkt=zh-CN）时，
// 中文长句会被拆坏——问“写个 Node 脚本读取目录下所有文件名”，回来是“写”字的字典页；
// 问“黄金周去哪玩”，回来今日金价。保持英文市场参数反而能把整句当一个查询执行。
const BING_MARKET = '&setlang=en&cc=us';

function searchUrl(engine, q, page) {
  const e = encodeURIComponent(q);
  const p = Math.max(1, Number(page) || 1);
  if (engine === 'so' || engine === '360') return `https://www.so.com/s?q=${e}&pn=${p}`;
  if (engine === 'ddg') return `https://html.duckduckgo.com/html/?q=${e}${p > 1 ? '&s=' + ((p - 1) * 10) : ''}`;
  return `https://www.bing.com/search?format=rss&q=${e}${BING_MARKET}&first=${(p - 1) * 10 + 1}`;
}

function bingHtmlUrl(q, page) {
  const e = encodeURIComponent(q);
  const p = Math.max(1, Number(page) || 1);
  return `https://www.bing.com/search?q=${e}${BING_MARKET}&first=${(p - 1) * 10 + 1}`;
}

// 对话里常带“查一下/给出来源”，直接丢给搜索引擎会把整句当关键词，结果跑偏
function normalizeQuery(q) {
  let s = String(q || '').replace(/\s+/g, ' ').trim();
  // 模型常把系统时间原样拼进检索式；绝对日期会把「金价」挤成「2026年」百科。
  const noDate = s
    .replace(/(?:19|20)\d{2}\s*年\s*(?:1[0-2]|0?[1-9])\s*月\s*(?:3[01]|[12]?\d)\s*[日号]?/g, ' ')
    .replace(/(?:19|20)\d{2}\s*[-/.]\s*(?:1[0-2]|0?[1-9])\s*[-/.]\s*(?:3[01]|[12]?\d)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (noDate.length >= 2) s = noDate;
  s = s.replace(/^(?:请|麻烦|帮我|帮忙|我想|我要|能否|可以)?\s*/i, '');
  s = s.replace(/^(?:查一下|查一查|查询一下|查询|搜索一下|搜一下|搜索|搜|找一下|找找|看看|了解一下|介绍一下|介绍|讲讲|说说|介绍下)\s*/i, '');
  s = s.replace(/^(?:联网搜索|联网查|网上搜索|网络搜索|在线搜索|上网搜索|联网研究|深度研究|深入研究|研究一下|调研一下|联网调研)\s*/i, '');
  s = s.replace(/^[，,。:：\s]+/g, '');
  s = s.replace(/^(?:一下|下)[，,]?\s*/i, '');
  // “今天的科技新闻”交给搜索引擎，会被当成在问“今天”这两个字，回来全是黄历、日历、天气。
  // 相对时间词对检索没有信息量，删掉它，让实体词（科技新闻）成为主关键词。
  s = s.replace(REL_TIME_RE, ' ');
  // 交给搜索引擎的应当是问题本身，不是“给我三条并标注来源”这类交付要求（总是跟在句尾）。
  const beforeDelivery = s;
  s = s.replace(/[，,；;]\s*(?:并且?|然后|再|最后)?\s*(?:要|需要|请|务必|必须)?\s*(?:给我来|给我|给出|提供|附上|注明|标注|列出|整理成|做成|写成|说明|解释|告诉我)[\s\S]*$/g, '');
  // 删过头会把问题本体一起删掉，剩不到两个字就退回原句。
  if (s.replace(/\s/g, '').length < 2) s = beforeDelivery;
  s = s.replace(/[，,]?\s*(?:并|然后|再)?\s*(?:给出|附上|带上|注明|标注)?\s*(?:来源|出处|引用)\s*$/i, '');
  s = s.replace(/^[，,。:：\s]+/g, '');
  s = s.replace(/^(?:一下|下)\s*/i, '');
  // 句子里夹着的指挥语（“请联网查一下”“回答时给出引用来源”“要带出处”）会被搜索引擎
  // 当成主题：实测问「本地大模型量化格式怎么选，对速度影响大吗？请联网查一下，回答时给出引用来源」，
  // 百度回来一整页「如何让RAG回答引用来源」「人民日报-我们这样回答」，跟问题毫无关系。
  // 这些短语本身从不构成检索主题，先摘掉；摘空了就退回摘之前。
  const beforeStrip = s;
  s = s.replace(/[，,]?\s*(?:请|麻烦你?|帮我|帮忙)?\s*(?:先)?\s*(?:联网|上网|网上|在线)\s*(?:搜索|搜一下|搜一搜|查一下|查一查|查询|检索|搜|查)?\s*(?:一下|一查|一搜)?\s*(?:最新的?)?\s*(?:资料|信息|新闻|内容)?\s*[，,。]?/g, ' ');
  s = s.replace(/[，,]?\s*回答(?:时|中|的时候)?\s*(?:请)?\s*(?:给出|附上|注明|标注|带上|列出|提供)?\s*(?:引用)?\s*(?:来源|出处|链接)\s*[，,。]?/g, ' ');
  s = s.replace(/[，,]?\s*(?:要|需要|请|务必|必须)\s*(?:给出|附上|注明|标注|带上|列出|提供)\s*(?:引用)?\s*(?:来源|出处|链接)\s*[，,。]?/g, ' ');
  s = s.replace(/[，,]?\s*(?:并|然后|再)?\s*(?:给出|附上|带上|注明|标注)\s*(?:引用来源|引用出处|来源|出处|链接)\s*[，,。]?/g, ' ');
  s = s.replace(/\s+/g, ' ').replace(/^[，,。:：;；、\s]+/, '').replace(/[，,。:：;；、\s]+$/, '').trim();
  if (s.replace(/\s/g, '').length < 2) s = beforeStrip;
  // 中文研究问句里的版本/发布词直接保留，搜索引擎会优先返回旧下载站和教程；补上英文检索词，让官方 release 页进入候选。
  const EN_RESEARCH_TERMS = [
    [/最新稳定版本|当前稳定版本/g, 'latest stable release version'],
    [/稳定版本/g, 'stable release version'],
    [/最新版本|当前版本/g, 'latest release version'],
    [/发布信息|发行信息|发布说明/g, 'release notes'],
    [/更新日志|变更日志/g, 'changelog'],
    [/版本号/g, 'version number'],
    [/最新/g, 'latest'],
    [/官方/g, 'official'],
  ];
  for (const [re, en] of EN_RESEARCH_TERMS) s = s.replace(re, ' ' + en + ' ');
  // 中文疑问壳和标点对搜索引擎没有信息量，保留会把结果拉回教程/下载站。
  s = s.replace(/(?:是什么|有哪些|是多少|怎么样|怎么|如何|为什么|是否|请问|请核对|核对一下|核对|查证|确认一下)/g, ' ');
  s = s.replace(/[？?。！!；;：:]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s.trim() || String(q || '').trim();
}

function clipText(s, n) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

module.exports = {
  queryEntities, hasPrimaryEntity, isContentFarm, isThirdParty, decode, stripHtml, extractText,
  canonicalUrl, cleanUrl, hostOf, isPrivateHost, searchUrl, bingHtmlUrl, normalizeQuery, clipText,
  queryTerms, offTopic, noisyTitle, isChannelPage, isNavPage,
};
