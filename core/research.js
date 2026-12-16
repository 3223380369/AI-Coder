'use strict';

const { URL } = require('url');
const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const SOURCE_NAMES = {
  bing: 'Bing', so: '360 搜索', ddg: 'DuckDuckGo', searxng: 'SearXNG',
  hn: 'Hacker News', stackoverflow: 'Stack Overflow', github: 'GitHub',
  arxiv: 'arXiv', semantic: 'Semantic Scholar', pubmed: 'PubMed', openalex: 'OpenAlex',
  api: '实时数据接口',
};
const ALL_SOURCES = Object.keys(SOURCE_NAMES);
const DEFAULT_SOURCES = ['bing', 'so', 'ddg', 'hn', 'stackoverflow', 'github', 'arxiv', 'openalex', 'pubmed'];
const financeCache = new Map();
const weatherCache = new Map();

// 文档/API 类查询的实体词：用来防止 SEO 站、内容农场和无关论文靠“官方/文档/API”这种通用词蹭到前排。
const ENTITY_STOP = new Set([
  'api', 'apis', 'official', 'documentation', 'document', 'docs', 'doc', 'reference', 'references',
  'guide', 'guides', 'help', 'center', 'latest', 'version', 'versions', 'stable', 'release', 'releases',
  'changelog', 'what', 'how', 'to', 'use', 'using', 'with', 'from', 'for', 'and', 'the', 'of', 'in', 'on',
  'is', 'are', 'source', 'sources', 'open', 'data', 'type', 'types', 'core', 'feature', 'features',
  'information', 'info', 'public', 'only', 'address', 'url', 'support', 'supports', 'capability', 'capabilities',
]);
const CONTENT_FARM = /(?:^|\.)(aiproducthub|moriapi|dwo|10100|csdn|wenku\.csdn|image\.so|baidu|so|360|zhihu|jianshu|xiaohongshu|weibo|toutiao|douban|bilibili|sogou|sm|163|sina|cnblogs|51cto|runoob|w3schools)\./i;

function queryEntities(q) {
  const m = String(q || '').match(/[A-Za-z][A-Za-z0-9.+#_-]{2,}/g) || [];
  return m.map(x => x.toLowerCase()).filter(x => !ENTITY_STOP.has(x)).slice(0, 3);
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
    line = line.replace(/\s+/g, ' ').trim();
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

function searchUrl(engine, q, page) {
  const e = encodeURIComponent(q);
  const p = Math.max(1, Number(page) || 1);
  if (engine === 'so' || engine === '360') return `https://www.so.com/s?q=${e}&pn=${p}`;
  if (engine === 'ddg') return `https://html.duckduckgo.com/html/?q=${e}${p > 1 ? '&s=' + ((p - 1) * 10) : ''}`;
  // Bing 的 cc=cn + setlang=zh-Hans 会让英文技术词返回 0 条或本地导航站；
  // 走英文市场参数才拿得到官方文档和项目页。
  return `https://www.bing.com/search?format=rss&q=${e}&setlang=en&cc=us&first=${(p - 1) * 10 + 1}`;
}

function bingHtmlUrl(q, page) {
  const e = encodeURIComponent(q);
  const p = Math.max(1, Number(page) || 1);
  return `https://www.bing.com/search?q=${e}&setlang=en&cc=us&first=${(p - 1) * 10 + 1}`;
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
  s = s.replace(/^(?:联网搜索|联网查|网上搜索|网络搜索|在线搜索|上网搜索)\s*/i, '');
  s = s.replace(/^[，,。:：\s]+/g, '');
  s = s.replace(/[，,]?\s*(?:并|然后|再)?\s*(?:给出|附上|带上|注明|标注)?\s*(?:来源|出处|引用)\s*$/i, '');
  s = s.replace(/^(?:一下|下)\s*/i, '');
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

function parseBingRss(xml) {
  const out = [];
  const re = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = re.exec(String(xml))) && out.length < 12) {
    const b = m[1];
    const t = b.match(/<title>([\s\S]*?)<\/title>/i);
    const l = b.match(/<link>([\s\S]*?)<\/link>/i);
    const d = b.match(/<description>([\s\S]*?)<\/description>/i);
    if (!l) continue;
    out.push({ title: stripHtml(t ? t[1] : ''), url: cleanUrl(stripHtml(l[1]), 'https://www.bing.com'), snippet: stripHtml(d ? d[1] : '') });
  }
  return out.filter(x => x.url && x.title);
}

function parseBing(html, base) {
  const out = [];
  const blocks = String(html).split(/<li[^>]*class="[^"]*b_algo[^"]*"[^>]*>/i).slice(1);
  for (const blk of blocks) {
    const m = blk.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!m) continue;
    const url = cleanUrl(m[1], base);
    const title = stripHtml(m[2]);
    if (!url || !title) continue;
    const sn = blk.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    out.push({ title, url, snippet: sn ? stripHtml(sn[1]) : '' });
    if (out.length >= 12) break;
  }
  return out;
}

function parseSo(html, base) {
  const out = [];
  const blocks = String(html).split(/<li[^>]*class="[^"]*(?:res-list|result)[^"]*"[^>]*>/i).slice(1);
  for (const blk of blocks) {
    // 360 的真实地址在 data-mdurl，href 只是 so.com/link?m=...
    const a = blk.match(/<a[^>]*data-mdurl="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      || blk.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    const url = cleanUrl(a[1].replace(/&amp;/g, '&'), base);
    const title = stripHtml(a[2]);
    if (!url || !title) continue;
    if (/so\.com\/link|sogou\.com\/link/i.test(url)) continue;
    if (/^(360浏览器|360搜索|360导航|广告|推广)$/i.test(title)) continue;
    if (/^https?:\/\/(browser|hao|www)\.360\.cn/i.test(url)) continue;
    const sn = blk.match(/<p[^>]*class="[^"]*res-desc[^"]*"[^>]*>([\s\S]*?)<\/p>/i)
      || blk.match(/<p[^>]*>([\s\S]*?)<\/p>/i)
      || blk.match(/<span[^>]*class="[^"]*(?:res-desc|desc)[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    out.push({ title, url, snippet: sn ? stripHtml(sn[1]) : '' });
    if (out.length >= 12) break;
  }
  return out;
}

function parseDdg(html) {
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html))) && out.length < 12) {
    const url = cleanUrl(m[1], 'https://duckduckgo.com');
    const title = stripHtml(m[2]);
    if (url && title) out.push({ title, url, snippet: stripHtml(m[3]) });
  }
  return out;
}

async function searchBing(q, page, opts) {
  const rssUrl = searchUrl('bing', q, page);
  try {
    const xml = await opts.fetchText(rssUrl, 15000, { Accept: 'application/rss+xml,application/xml,text/xml' });
    const items = parseBingRss(xml);
    if (items.length) return items;
  } catch (_) {}
  const html = await opts.fetchText(bingHtmlUrl(q, 1), 18000);
  return parseBing(html, 'https://www.bing.com');
}

async function search360(q, page, opts) {
  const url = searchUrl('so', q, page);
  const html = await opts.fetchText(url, 18000);
  let items = parseSo(html, url);
  if (!items.length) {
    const bing = await opts.fetchText(searchUrl('bing', q, 1), 15000);
    items = parseBingRss(bing);
  }
  return items;
}

async function searchDdg(q, page, opts) {
  const htmlUrl = searchUrl('ddg', q, page);
  const liteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}${page > 1 ? '&s=' + ((page - 1) * 10) : ''}`;
  // html 和 lite 并行，避免第一个超时后再等第二个，把单路拖到 30 秒
  const [htmlRes, liteRes] = await Promise.allSettled([
    opts.fetchText(htmlUrl, 9000),
    opts.fetchText(liteUrl, 9000),
  ]);
  if (htmlRes.status === 'fulfilled') {
    const items = parseDdg(htmlRes.value);
    if (items.length) return items;
  }
  if (liteRes.status === 'fulfilled') {
    const out = [];
    const html = liteRes.value;
    const re = /<a[^>]+href="([^"]+)"[^>]*class="[^"]*result-link[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) && out.length < 12) {
      const url = cleanUrl(m[1], 'https://lite.duckduckgo.com');
      const title = stripHtml(m[2]);
      if (url && title) out.push({ title, url, snippet: '' });
    }
    if (out.length) return out;
    // lite 页面结构变化时，退化为找连续的结果链接，至少保证可用的真实地址
    const re2 = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]{2,120})<\/a>/gi;
    while ((m = re2.exec(html)) && out.length < 12) {
      const u = cleanUrl(m[1], 'https://lite.duckduckgo.com');
      const t = stripHtml(m[2]);
      if (u && t && !/duckduckgo\.com/i.test(u)) out.push({ title: t, url: u, snippet: '' });
    }
    if (out.length) return out;
  }
  const err = (htmlRes.status === 'rejected' && htmlRes.reason) || (liteRes.status === 'rejected' && liteRes.reason) || new Error('DuckDuckGo 没有返回可用结果');
  throw err;
}

async function searchHn(q, page, opts) {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=10&page=${Math.max(0, page - 1)}`;
  const txt = await opts.fetchText(url, 15000, { Accept: 'application/json' });
  const j = JSON.parse(txt);
  return (j.hits || []).map(h => ({
    title: String(h.title || h.story_title || ''),
    url: h.url || (h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : ''),
    snippet: String(h.story_text || h.comment_text || '').slice(0, 600),
    points: h.points, createdAt: h.created_at,
  })).filter(x => x.title && x.url);
}

async function searchStack(q, page, opts) {
  const url = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(q)}&site=stackoverflow&pagesize=10&page=${Math.max(1, page)}&filter=withbody`;
  const txt = await opts.fetchText(url, 15000, { Accept: 'application/json' });
  const j = JSON.parse(txt);
  return (j.items || []).map(it => ({
    title: String(it.title || ''),
    url: it.link,
    snippet: stripHtml(it.body || '').slice(0, 600),
    points: it.score, createdAt: it.creation_date ? new Date(it.creation_date * 1000).toISOString() : '',
  })).filter(x => x.title && x.url);
}

function githubTargets(q) {
  const out = [];
  const re = /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g;
  let m;
  while ((m = re.exec(q))) out.push(m[1] + '/' + m[2].replace(/\.git$/, ''));
  const re2 = /(?:^|\s)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?=\s|$|版本|release|发布)/gi;
  while ((m = re2.exec(q))) {
    if (!/^(http|https|www)$/i.test(m[1]) && !out.includes(m[1])) out.push(m[1]);
  }
  return out.slice(0, 3);
}

function releaseQuery(q) {
  return /(最新版本|版本号|版本|release|releases|发布|更新|tag|github)/i.test(q);
}

async function searchGithub(q, page, opts) {
  const settings = opts.settings || {};
  const headers = { Accept: 'application/vnd.github+json' };
  if (settings.githubToken) headers.Authorization = 'Bearer ' + settings.githubToken;
  const out = [];
  const targets = githubTargets(q);
  // 明确提到仓库或问版本时，直接查一手 Releases
  if (targets.length && releaseQuery(q)) {
    for (const repo of targets) {
      try {
        const txt = await opts.fetchText(`https://api.github.com/repos/${repo}/releases/latest`, 12000, headers);
        const j = JSON.parse(txt);
        out.push({
          title: `${repo} 最新版本 ${j.tag_name || ''}`,
          url: `https://github.com/${repo}/releases`,
          snippet: `发布：${j.name || j.tag_name || ''}\n${String(j.body || '').slice(0, 900)}`,
          source: 'github-release', official: true, points: 100,
          createdAt: j.published_at || '',
        });
      } catch (_) {}
    }
  }
  let query = q.replace(/github\.com\/[^\s]+/gi, ' ').replace(/\s+/g, ' ').trim();
  // GitHub 仓库搜索不认“上/有什么/开源项目”这类口语壳，只保留项目关键词，避免搜成 GitHub 文档。
  query = query.replace(/github/ig, ' ')
    .replace(/有什么|有哪些|哪些|推荐|开源项目|开源|项目|仓库|代码库|上|的|找|搜索|搜一下|查一下|看一下/gi, ' ')
    .replace(/\b(?:latest|current|stable|release|releases|version|versions|official|notes|changelog|what|is|the|of|please|new)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!query) query = targets[0] || q;
  const searchUrl = (term) => `https://api.github.com/search/repositories?q=${encodeURIComponent(term)}&sort=stars&order=desc&per_page=10&page=${Math.max(1, page)}`;
  // 自然语言问题通常带“Windows/MSVC/依赖”等词，GitHub 仓库搜索会命中大量只在简介里提一句的周边工具，
  // 反而把真正的项目仓库挤掉。先按项目名精确搜（in:name），例如 llama.cpp 会稳定命中 ggml-org/llama.cpp。
  const latin = query.replace(/[^\x00-\x7F]/g, ' ').replace(/[，,。:：;；?!（）()]/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = latin.split(/\s+/).filter(Boolean);
  const primary = tokens.find(t => /[.\-_/]/.test(t)) || tokens.find(t => t.length >= 4 && !/^(windows|linux|macos|compiler|build|toolchain|tools?|dependencies|docs?|how|to|for|with|msvc|cmake|support|supports)$/i.test(t));
  let txt;
  let j;
  if (primary && /\s/.test(query)) {
    txt = await opts.fetchText(searchUrl(primary + ' in:name'), 18000, headers);
    j = JSON.parse(txt);
  }
  if (!j || !(j.items || []).length) {
    txt = await opts.fetchText(searchUrl(query), 18000, headers);
    j = JSON.parse(txt);
    // 长查询仍然 0 条时，用首个高信号词重试。
    if (!(j.items || []).length && /\s/.test(query) && primary && primary !== query) {
      txt = await opts.fetchText(searchUrl(primary), 18000, headers);
      j = JSON.parse(txt);
    }
  }
  let releaseFetches = 0;
  for (const it of j.items || []) {
    out.push({
      title: it.full_name + (it.description ? ' · ' + it.description : ''),
      url: it.html_url,
      snippet: `${it.description || ''}\n★ ${it.stargazers_count || 0} · ${it.language || ''} · 更新 ${it.updated_at || ''}`,
      source: 'github', official: true,
      points: primary && String(it.full_name || '').split('/')[1] && String(it.full_name || '').split('/')[1].toLowerCase() === primary.toLowerCase() ? 120 : 90,
      createdAt: it.updated_at || '',
    });
    if (releaseQuery(q) && releaseFetches < 3) {
      releaseFetches++;
      try {
        const rt = await opts.fetchText(`https://api.github.com/repos/${it.full_name}/releases/latest`, 10000, headers);
        const rj = JSON.parse(rt);
        out.push({
          title: `${it.full_name} 最新版本 ${rj.tag_name || ''}`,
          url: `https://github.com/${it.full_name}/releases`,
          snippet: `发布：${rj.name || rj.tag_name || ''}\n${String(rj.body || '').slice(0, 700)}`,
          source: 'github-release', official: true, points: 100, createdAt: rj.published_at || '',
        });
      } catch (_) {}
    }
  }
  return out;
}

async function searchArxiv(q, page, opts) {
  const start = (Math.max(1, Number(page) || 1) - 1) * 10;
  const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&start=${start}&max_results=10&sortBy=relevance`;
  const xml = await opts.fetchText(url, 22000, { Accept: 'application/atom+xml' });
  const out = [];
  const re = /<entry>([\s\S]*?)<\/entry>/gi;
  let m;
  while ((m = re.exec(xml)) && out.length < 10) {
    const body = m[1];
    const title = stripHtml((body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const id = (body.match(/<id>([\s\S]*?)<\/id>/i) || [])[1] || '';
    const summary = stripHtml((body.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i) || [])[1] || '');
    const published = (body.match(/<published>([\s\S]*?)<\/published>/i) || [])[1] || '';
    const authors = Array.from(body.matchAll(/<name>([\s\S]*?)<\/name>/gi)).map(x => stripHtml(x[1])).slice(0, 8);
    const url = id && /^https?:\/\//i.test(id) ? id : `https://arxiv.org/abs/${id.replace(/^.*abs\//, '')}`;
    if (!title || !url) continue;
    out.push({
      title,
      url,
      snippet: `${summary.slice(0, 900)}${authors.length ? '\n作者：' + authors.join(', ') : ''}${published ? '\n发布：' + published.slice(0, 10) : ''}`,
      source: 'arxiv', official: true, points: 96, createdAt: published,
    });
  }
  return out;
}

async function searchSemantic(q, page, opts) {
  const offset = (Math.max(1, Number(page) || 1) - 1) * 10;
  const fields = 'title,abstract,url,year,citationCount,authors,venue,externalIds';
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q)}&limit=10&offset=${offset}&fields=${fields}`;
  const txt = await opts.fetchText(url, 22000, Object.assign({ Accept: 'application/json' },
    (opts.settings && String(opts.settings.semanticScholarApiKey || '').trim())
      ? { 'x-api-key': String(opts.settings.semanticScholarApiKey).trim() }
      : {}));
  const j = JSON.parse(txt);
  return (j.data || []).map(p => ({
    title: String(p.title || ''),
    url: p.url || (p.externalIds && p.externalIds.DOI ? `https://doi.org/${p.externalIds.DOI}` : ''),
    snippet: `${String(p.abstract || '').slice(0, 900)}${p.venue ? '\n期刊/会议：' + p.venue : ''}${p.year ? ' · ' + p.year : ''}${p.citationCount != null ? ' · 引用 ' + p.citationCount : ''}${p.authors && p.authors.length ? '\n作者：' + p.authors.slice(0, 8).map(a => a.name).join(', ') : ''}`,
    source: 'semantic', official: true, points: 92, createdAt: p.year ? String(p.year) : '',
  })).filter(x => x.title && x.url);
}

async function searchOpenAlex(q, page, opts) {
  const p = Math.max(1, Number(page) || 1);
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=10&page=${p}&mailto=ai-coder@localhost`;
  const txt = await opts.fetchText(url, 26000, { Accept: 'application/json' });
  const j = JSON.parse(txt);
  function abstractOf(inv) {
    if (!inv || typeof inv !== 'object') return '';
    const words = [];
    for (const [w, pos] of Object.entries(inv)) for (const n of (pos || [])) words[n] = w;
    return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  return (j.results || []).map(w => ({
    title: String(w.title || w.display_name || ''),
    url: w.doi ? String(w.doi).replace(/^http:/i, 'https:') : String(w.id || ''),
    snippet: `${abstractOf(w.abstract_inverted_index).slice(0, 900)}${w.publication_year ? '\n发布：' + w.publication_year : ''}${w.cited_by_count != null ? ' · 引用 ' + w.cited_by_count : ''}${w.primary_location && w.primary_location.source && w.primary_location.source.display_name ? '\n来源：' + w.primary_location.source.display_name : ''}${w.authorships && w.authorships.length ? '\n作者：' + w.authorships.slice(0, 8).map(a => a.author && a.author.display_name).filter(Boolean).join(', ') : ''}`,
    source: 'openalex', official: true, points: 94, createdAt: w.publication_year ? String(w.publication_year) : '',
  })).filter(x => x.title && x.url);
}

async function searchPubmed(q, page, opts) {
  const retmax = 10;
  const base = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
  const esearch = `${base}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(q)}&retmode=json&retmax=${retmax}&sort=relevance&tool=ai-coder`;
  const sj = JSON.parse(await opts.fetchText(esearch, 15000, { Accept: 'application/json' }));
  const ids = (sj.esearchresult && sj.esearchresult.idlist) || [];
  if (!ids.length) return [];
  const esum = `${base}/esummary.fcgi?db=pubmed&id=${ids.join(',')}&retmode=json&tool=ai-coder`;
  const uj = JSON.parse(await opts.fetchText(esum, 20000, { Accept: 'application/json' }));
  const result = uj.result || {};
  return (result.uids || ids).map(uid => {
    const p = result[uid] || {};
    return {
      title: String(p.title || ''),
      url: `https://pubmed.ncbi.nlm.nih.gov/${uid}/`,
      snippet: `${String(p.source || '')}${p.pubdate ? ' · ' + p.pubdate : ''}${p.authors && p.authors.length ? '\n作者：' + p.authors.slice(0, 8).map(a => a.name).join(', ') : ''}`,
      source: 'pubmed', official: true, points: 95, createdAt: p.pubdate || '',
    };
  }).filter(x => x.title && x.url);
}

const SEARCHERS = { bing: searchBing, so: search360, ddg: searchDdg, searxng: searchSearxng, hn: searchHn, stackoverflow: searchStack, github: searchGithub, arxiv: searchArxiv, semantic: searchSemantic, openalex: searchOpenAlex, pubmed: searchPubmed };

function authority(url, source) {
  if (source === 'api') return 140;
  if (source === 'github-release') return 100;
  if (source === 'arxiv') return 96;
  if (source === 'pubmed') return 96;
  if (source === 'semantic') return 92;
  if (source === 'openalex') return 94;
  if (source === 'official-docs') return 100;
  const h = hostOf(url);
  if (/^docs\./.test(h)) return 100;  if (h === 'arxiv.org') return 96;
  if (h === 'pubmed.ncbi.nlm.nih.gov') return 96;
  if (h === 'semanticscholar.org') return 92;
  if (/^releases\./.test(h)) return 96;
  if (h === 'github.com') return 94;
  if (h === 'stackoverflow.com') return 90;
  if (h === 'news.ycombinator.com') return 82;
  if (/^(docs|developer|developers)\./.test(h) || /\.dev$/.test(h)) return 85;
  if (/\.gov$/.test(h) || /\.edu$/.test(h)) return 85;
  if (source === 'bing') return 62;
  if (source === 'ddg') return 58;
  if (source === 'so') return 52;
  return 50;
}
function blacklisted(url, list) {
  const host = hostOf(url);
  const full = host + (() => { try { const x = new URL(url); return x.pathname; } catch (_) { return ''; } })();
  // 360 的搜索结果中转页/聚合页没有正文，直接丢弃，避免把搜索页当资料
  if (host === 'ai.so.com' || (host.endsWith('so.com') && /^\/search\//.test(full.slice(host.length)))) return true;
  return (list || []).some(x => {
    const t = String(x || '').trim().toLowerCase();
    if (!t) return false;
    return full.includes(t) || host.endsWith(t);
  });
}

const JUNK_TITLE = /短视频|视频大全|在线观看|高清观看|免费观看|电影|电视剧|小说|漫画|资源下载|网盘|种子|磁力|成人|福利|彩票|棋牌|今日热榜|热榜|排行榜|历史上的今天|每日历史事件|名人诞辰|历史事件查询/i;
function junkTitle(title, q) {
  // 用户明确要找影视/小说/历史时不过滤；查新闻、资料时把搜索站的泛娱乐/历史聚合页丢掉。
  if (/视频|电影|电视剧|小说|漫画|影视|历史|古代|朝代|诞辰|忌日|大事记/.test(String(q || ''))) return false;
  // 问开源项目/仓库时，GitHub 入门文档、中文社区不是项目本身，让位给真实仓库。
  if (/项目|仓库|开源|repo|代码库|llama|gguf/i.test(String(q || '')) && (/GitHub(中文社区|入门|文档|教程)|GitHub 文档/i.test(String(title || '')) || /^GitHub\s*·|^Sign in to GitHub|^GitHub$/i.test(String(title || '')))) return true;
  return JUNK_TITLE.test(String(title || ''));
}

function clipText(s, n) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function cleanItem(it) {
  return Object.assign({}, it, {
    title: clipText(it.title, 180),
    snippet: clipText(it.snippet, 600),
  });
}

const REL_STOP = new Set(Array.from('的了和与及为是在有请帮我你他她它吗呢啊吧呀就都也还又很太这个些么什怎来源出处查询搜索一下'));
function relevanceOf(it, q) {
  const text = (String(it.title || '') + ' ' + String(it.snippet || '') + ' ' + String(it.description || '')).toLowerCase();
  const words = (String(q || '').toLowerCase().match(/[a-z0-9][a-z0-9.+#_-]*/g) || []).filter(x => x.length >= 2);
  const chars = Array.from(String(q || '').toLowerCase()).filter(c => /[\u4e00-\u9fff]/.test(c) && !REL_STOP.has(c));
  let hits = 0;
  let total = 0;
  for (const w of words) { total++; if (text.includes(w)) hits++; }
  for (const c of chars) { total++; if (text.includes(c)) hits++; }
  return total ? hits / total : 0;
}

function scoreItem(it, rank, settings, q) {
  const base = authority(it.url, it.source || '');
  const points = Number(it.points) || 0;
  const pointsBonus = it.source === 'hn' ? Math.min(8, points / 200)
    : it.source === 'stackoverflow' ? Math.min(8, points / 100)
    : 0;
  const recency = it.createdAt ? Math.min(6, Math.max(0, (Date.now() - new Date(it.createdAt).getTime()) / (1000 * 60 * 60 * 24 * 30))) : 0;
  const rel = relevanceOf(it, q);
  // 权威域名不能压过问题本身：查金价时 GitHub 上的书籍仓库即使“官方”，也不该排在黄金报价前面。
  const relevanceBonus = rel * 55;
  const irrelevantPenalty = rel < 0.12 ? 45 : 0;
  // 明确问项目/仓库/开源时，GitHub API 返回的真实仓库应压过“GitHub 入门文档”这类泛页。
  const projectBoost = it.source === 'github' && /项目|仓库|开源|repo|代码库|llama|gguf|模型|sdk|框架/i.test(String(q || '')) ? 26 : 0;
  const docsIntent = /api|documentation|docs?|官方|文档|手册|接口说明|开发者指南/i.test(String(q || ''));
  const officialBoost = docsIntent && (it.source === 'official-docs' || (it.official && /^docs\./i.test(hostOf(it.url)))) ? 42 : 0;
  const farmPenalty = docsIntent && isContentFarm(it.url) ? 55 : 0;
  const entityPenalty = hasPrimaryEntity(it, q) ? 0 : 45;
  return base + pointsBonus + projectBoost + officialBoost + Math.max(0, 10 - rank) + (it.snippet ? 2 : 0) - recency + relevanceBonus - irrelevantPenalty - farmPenalty - entityPenalty;
}

async function searchSource(source, q, page, opts) {
  const fn = SEARCHERS[source];
  if (!fn) return [];
  return fn(q, page, opts);
}

async function search(question, opts) {
  const source = (opts && (opts.source || opts.engine)) || 'bing';
  const raw = String(question || '').trim();
  const q = normalizeQuery(raw);
  const items = await searchSource(source, q, 1, opts || {});
  return { engine: source, query: q, items };
}

function dedupe(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    let key = '';
    try {
      const x = new URL(it.url);
      key = (x.hostname.replace(/^www\./i, '') + x.pathname.replace(/\/$/, '')).toLowerCase();
    } catch (_) { key = String(it.url || '').toLowerCase(); }
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

function pickDiverse(items, max, perSourceCap) {
  const out = [];
  const perSource = {};
  const cap = Math.max(1, Number(perSourceCap) || 2);
  for (const it of items) {
    if (out.length >= max) break;
    const key = it.source || 'web';
    perSource[key] = perSource[key] || 0;
    if (perSource[key] >= cap) continue;
    perSource[key]++;
    out.push(it);
  }
  if (out.length < max) {
    for (const it of items) {
      if (out.length >= max) break;
      if (!out.includes(it)) out.push(it);
    }
  }
  return out;
}

function sourceAllowedForQuery(source, q, opts) {
  const s = String(q || '');
  if ((source === 'arxiv' || source === 'semantic' || source === 'openalex' || source === 'pubmed') && opts && opts.academic) return true;
  if (source === 'github') {
    // GitHub 适合代码/项目/版本查询；查日期、金价、天气时它只会返回无关仓库和巨型 README，直接跳过。
    return /github|git\b|repo|代码|源码|开源|项目|版本|release|version|模型|llama|gguf|sdk|api\b|bug|修复|重构|编程/i.test(s)
      || /[a-z][a-z0-9.+#_-]{2,}\/[a-z0-9._-]+/i.test(s);
  }
  if (source === 'hn' || source === 'stackoverflow') {
    return /代码|编程|技术|开发|bug|错误|异常|算法|接口|api\b|python|java|javascript|node|react|sql|docker|linux|安卓|android/i.test(s);
  }
  if (source === 'arxiv' || source === 'semantic' || source === 'openalex') {
    return /论文|文献|学术|预印本|研究综述|文献综述|引用分析|文献计量|paper|papers|preprint|citation|literature|survey|benchmark|research paper/i.test(s);
  }
  if (source === 'pubmed') {
    return /医学|医疗|临床|疾病|药物|治疗|患者|病例|诊断|pubmed|medical|clinical|medicine|drug|patient|diagnosis/i.test(s);
  }
  return true;
}

async function financeItems(q, fetchText) {
  const metalQ = /金价|黄金|gold|xau|银价|白银|silver|xag/i.test(String(q || ''));
  const fxQ = /美元兑人民币|美元.*人民币|usd.*cny|usd\/cny|人民币兑美元/i.test(String(q || ''));
  const cacheKey = metalQ ? (/银价|白银|silver|xag/i.test(q) ? 'XAG' : 'XAU') : 'fx';
  if (!metalQ && !fxQ) return [];
  const get = async (url) => {
    let last;
    for (let i = 0; i < 2; i++) {
      try {
        if (fetchText) return await fetchText(url, 12000);
        const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        return r.text();
      } catch (err) {
        last = err;
        if (i === 0) await new Promise(r => setTimeout(r, 250));
      }
    }
    throw last || new Error('fetch failed');
  };
  try {
    if (!metalQ && fxQ) {
      const fx = JSON.parse(await get('https://api.frankfurter.app/latest?from=USD&to=CNY'));
      const rate = Number(fx && fx.rates && fx.rates.CNY);
      if (!(rate > 0)) return [];
      const item = {
        source: 'api', page: 0, rank: 0,
        title: '美元兑人民币汇率（Frankfurter/欧洲央行参考）',
        url: 'https://api.frankfurter.app/latest?from=USD&to=CNY',
        snippet: `1 美元 = ${rate.toFixed(4)} 人民币（汇率日期 ${fx.date || '未知'}；数据提供：Frankfurter，欧洲央行参考汇率）。`,
        text: `数据接口实时返回：1 美元 = ${rate.toFixed(4)} 人民币；汇率日期 ${fx.date || '未知'}；数据提供方：Frankfurter（欧洲央行参考汇率），不是中国人民银行中间价。`,
      };
      financeCache.set(cacheKey, { at: Date.now(), item });
      return [item];
    }
    const metal = /银价|白银|silver|xag/i.test(q) ? 'XAG' : 'XAU';
    const metalName = metal === 'XAG' ? '白银' : '黄金';
    const [goldRaw, fxRaw] = await Promise.all([
      get('https://api.gold-api.com/price/' + metal),
      get('https://api.frankfurter.app/latest?from=USD&to=CNY'),
    ]);
    const gold = JSON.parse(goldRaw);
    const fx = JSON.parse(fxRaw);
    const usd = Number(gold.price);
    const rate = Number(fx && fx.rates && fx.rates.CNY);
    if (!(usd > 0) || !(rate > 0)) return [];
    const perGram = usd * rate / 31.1035;
    const updated = gold.updatedAtReadable || gold.updatedAt || '';
    const item = {
      source: 'api', page: 0, rank: 0,
      title: `${metalName}实时报价（国际金价折算）`,
      url: 'https://api.gold-api.com/price/' + metal,
      snippet: `国际现货${metalName} ${usd.toFixed(2)} 美元/盎司（${updated} 更新）；USD/CNY ${rate.toFixed(4)}（汇率日期 ${fx.date || '未知'}）；折合 ${perGram.toFixed(1)} 元/克。`,
      text: `数据接口实时返回：国际现货${metalName} ${usd.toFixed(2)} 美元/盎司；美元兑人民币 ${rate.toFixed(4)}；按 1 盎司=31.1035 克折算 ${perGram.toFixed(1)} 元/克。更新时间 ${gold.updatedAt || ''}。`,
    };
    financeCache.set(cacheKey, { at: Date.now(), item });
    return [item];
  } catch (_) {
    const cached = financeCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      return [Object.assign({}, cached.item, { snippet: '（最近一次成功数据，接口暂时不可用）' + cached.item.snippet })];
    }
    return [];
  }
}

async function weatherItems(q, fetchText) {
  if (!/天气|气温|下雨|降雨|温度|晴天|阴天/i.test(String(q || ''))) return [];
  const cleaned = String(q || '')
    .replace(/联网搜索|联网查|网上搜|网络搜|在线搜|上网搜|今天|今日|明天|现在|天气|气温|下雨|降雨|温度|怎么样|如何|查询|查一下|看一下|帮我|请|一下|的|了/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const city = (cleaned.match(/[\u4e00-\u9fa5]{2,8}/) || [])[0] || '';
  if (!city) return [];
  const key = 'weather:' + city;
  const get = async (url) => {
    let last;
    for (let i = 0; i < 2; i++) {
      try { return await fetchText(url, 12000); }
      catch (err) { last = err; if (i === 0) await new Promise(r => setTimeout(r, 250)); }
    }
    throw last || new Error('weather fetch failed');
  };
  try {
    const geo = JSON.parse(await get('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(city) + '&count=1&language=zh&format=json'));
    const place = geo.results && geo.results[0];
    if (!place) return [];
    const forecast = JSON.parse(await get('https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude + '&longitude=' + place.longitude
      + '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=1'));
    const cur = forecast.current || {};
    const daily = (forecast.daily || {});
    const codeMap = { 0: '晴', 1: '大部晴朗', 2: '多云', 3: '阴', 45: '雾', 48: '霜雾', 51: '小毛毛雨', 53: '毛毛雨', 55: '强毛毛雨', 61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '强冻雨', 71: '小雪', 73: '中雪', 75: '大雪', 77: '米雪', 80: '小阵雨', 81: '阵雨', 82: '强阵雨', 85: '小阵雪', 86: '强阵雪', 95: '雷暴', 96: '雷暴伴小冰雹', 99: '雷暴伴大冰雹' };
    const desc = codeMap[Number(cur.weather_code)] || '天气';
    const temp = Number(cur.temperature_2m);
    const max = Number((daily.temperature_2m_max || [])[0]);
    const min = Number((daily.temperature_2m_min || [])[0]);
    const rain = Number((daily.precipitation_probability_max || [])[0]);
    const item = {
      source: 'api', page: 0, rank: 0,
      title: `${place.name}今日天气（Open-Meteo）`,
      url: 'https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude + '&longitude=' + place.longitude,
      snippet: `当前 ${desc}，${Number.isFinite(temp) ? temp + '℃' : '气温未知'}；今日 ${Number.isFinite(min) ? min + '~' + (Number.isFinite(max) ? max : '?') + '℃' : '温度未知'}；降水概率 ${Number.isFinite(rain) ? rain + '%' : '未知'}。数据来自 Open-Meteo（open-meteo.com）。`,
      text: `Open-Meteo 实时天气接口：${place.name}（${place.country || ''}${place.admin1 ? ' / ' + place.admin1 : ''}）当前${desc}，气温 ${Number.isFinite(temp) ? temp : '未知'}℃；今日最低 ${Number.isFinite(min) ? min : '未知'}℃，最高 ${Number.isFinite(max) ? max : '未知'}℃，降水概率 ${Number.isFinite(rain) ? rain : '未知'}%；数据提供方 Open-Meteo，不是中国气象局官方预报。`,
    };
    weatherCache.set(key, { at: Date.now(), item });
    return [item];
  } catch (_) {
    const cached = weatherCache.get(key);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      return [Object.assign({}, cached.item, { snippet: '（最近一次成功数据，天气接口暂时不可用）' + cached.item.snippet })];
    }
    return [];
  }
}

const GH_EVIDENCE_CACHE = new Map();

function parseGithubTarget(url) {
  const m = String(url || '').match(/^https?:\/\/github\.com\/([^/]+)\/([^/?#]+)(?:\/(?:blob|tree)\/([^/]+)\/([^?#]+))?/i);
  if (!m) return null;
  return { owner: m[1], repo: m[2].replace(/\.git$/i, ''), branch: m[3] || '', file: m[4] || '' };
}

// GitHub 网页在无登录/高频访问时返回 403/429，但 API 的 readme/contents 接口可稳定拿到正文。
// 之前直接跳过 GitHub 只用搜索摘要，导致“问编译工具”只拿到仓库简介；这里改为取真实 README/文件内容。
async function githubEvidence(it, fetchText, settings, question) {
  if (!fetchText) return null;
  const t = parseGithubTarget(it.url);
  if (!t) return null;
  const key = t.owner + '/' + t.repo + '/' + (t.file || 'README') + '@' + (t.branch || 'HEAD') + '|' + String(question || '').slice(0, 80);
  if (GH_EVIDENCE_CACHE.has(key)) return GH_EVIDENCE_CACHE.get(key);
  const headers = { Accept: 'application/vnd.github.raw+json' };
  if (settings && settings.githubToken) headers.Authorization = 'Bearer ' + settings.githubToken;
  const urls = [];
  if (t.file) {
    urls.push(`https://api.github.com/repos/${t.owner}/${t.repo}/contents/${encodeURIComponent(t.file)}?ref=${encodeURIComponent(t.branch || 'HEAD')}`);
  }
  urls.push(`https://api.github.com/repos/${t.owner}/${t.repo}/readme`);
  let lastErr = null;
  for (const u of urls) {
    try {
      const body = await fetchText(u, 25000, headers);
      if (body && body.length > 80 && !/^\s*\{/m.test(body.slice(0, 40))) {
        let text = body;
        let docsText = '';
        // 很多项目的 README 只给出“构建说明见 docs/build.md”的链接，正文本身没有编译器/依赖细节。
        // 把 README 里明确指向 build/install/compile 的文档也抓下来，否则“编译需要什么工具”仍会判定证据不足。
        if (!t.file) {
          const links = [...body.matchAll(/\]\(([^)]+)\)/g)].map(m => String(m[1] || '').trim())
            .map(s => s.replace(/^\.\//, '').split('#')[0])
            .filter(s => /\.md$/i.test(s) && !/^https?:/i.test(s) && /(build|compile|install|windows|cmake|toolchain|getting[-_ ]?started)/i.test(s));
          const uniq = [...new Set(links)].slice(0, 2);
          for (const p of uniq) {
            try {
              const cu = `https://api.github.com/repos/${t.owner}/${t.repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}${t.branch ? '?ref=' + encodeURIComponent(t.branch) : ''}`;
              const doc = await fetchText(cu, 22000, headers);
              if (doc && doc.length > 100 && !/^\s*\{/m.test(doc.slice(0, 40))) {
                docsText += '\n\n## ' + p + '\n' + doc;
              }
            } catch (_) {}
          }
        }
        const all = body + docsText;
        // 深研回答只读取每条来源的前 1200 字；README 开头往往是徽章和简介，构建细节在后面。
        // 因此把与“编译/构建/依赖/Windows/CMake/MSVC”最相关的行提到最前面，保证模型真正看到一手细节。
        const hint = /build|compiler|cmake|msvc|mingw|visual studio|toolchain|windows|install|dependenc|require|编译|构建|依赖|工具链|编译器|安装/i;
        const wanted = /windows|msvc|mingw|visual studio|compiler|编译|编译器/i.test(String(question || ''));
        const digestLines = String(docsText || body).split('\n').map((s, i) => {
          const line = s.replace(/^[#>*\-\s]+/, '').trim();
          if (line.length < 8 || line.length > 240 || !hint.test(line)) return null;
          let score = 0;
          if (/windows|msvc|mingw|visual studio/i.test(line)) score += wanted ? 30 : 12;
          if (/compiler|toolchain|编译器|工具链/i.test(line)) score += 10;
          if (/cmake|ninja|build tools/i.test(line)) score += 6;
          if (/install|安装|依赖|dependenc/i.test(line)) score += 3;
          return { line, i, score };
        }).filter(Boolean).sort((a, b) => (b.score - a.score) || (a.i - b.i));
        const digest = [...new Set(digestLines.map(x => x.line))].slice(0, 14).map(s => '- ' + s).join('\n').slice(0, 1150);
        if (digest) text = '【关键摘录】\n' + digest + '\n\n' + text;
        if (docsText) text += docsText.slice(0, 9000);
        const out = { text, pageTitle: t.owner + '/' + t.repo + (t.file ? ' · ' + t.file : ' · README') };
        GH_EVIDENCE_CACHE.set(key, out);
        return out;
      }
    } catch (e) { lastErr = e; }
  }
  if (lastErr) throw lastErr;
  return null;
}

async function officialDocsItems(q, gathered, fetchText, blacklist) {
  if (!fetchText) return [];
  const s = String(q || '');
  // 只有“官方文档/API/文档/手册”这类问题才探测 docs 站；普通资讯研究不额外打站点。
  if (!/official\s*(docs?|documentation)?|documentation|api\s*(docs?|reference)?|文档|官方|手册|接口说明|开发者指南/i.test(s)) return [];
  const farms = /^(baidu|so|qq|360|zhihu|csdn|jianshu|xiaohongshu|weibo|toutiao|douban|bilibili|sogou|sm|163|sina|cnblogs|51cto|runoob|w3schools|aiproducthub|moriapi|dwo|10100)\./i;
  const ents = queryEntities(s);
  const roots = [];
  for (const it of gathered.slice(0, 12)) {
    const h = hostOf(it.url);
    if (!h || farms.test(h) || h.startsWith('docs.')) continue;
    const parts = h.split('.');
    if (parts.length < 2) continue;
    const root = parts.slice(-2).join('.');
    // 只探测“根域主标签与问题实体同名/包含实体”的站点；aiproducthub.cn 这种第三方站即使标题提到实体，也不能冒充官方文档。
    const rootLabel = root.split('.')[0].toLowerCase();
    if (ents.length && !ents.some(e => rootLabel.includes(e) || e.includes(rootLabel))) continue;
    if (!roots.includes(root)) roots.push(root);
    if (roots.length >= 4) break;
  }
  const tries = [];
  for (const root of roots) {
    tries.push('https://docs.' + root);
    tries.push('https://' + root + '/docs');
  }
  const hit = [];
  await Promise.all(tries.map(async (url) => {
    if (blacklisted(url, blacklist)) return;
    try {
      const html = await fetchText(url, 14000);
      const x = extractText(html, url);
      if (!x.title || x.text.length < 800) return;
      if (!/api|document|docs|reference|guide|文档|接口|指南|帮助中心|help center/i.test((x.title + ' ' + x.text).slice(0, 6000))) return;
      hit.push({
        title: x.title, url, snippet: x.text.slice(0, 400),
        source: 'official-docs', official: true, points: 100,
      });
    } catch (_) {}
  }));
  return hit.slice(0, 2);
}

async function searchSearxng(q, page, opts) {
  const base = String((opts.settings && opts.settings.searxngUrl) || '').trim();
  if (!base) throw new Error('未配置 SearXNG 地址');
  const url = base.replace(/\/+$/, '') + '/search?q=' + encodeURIComponent(q) + '&format=json&pageno=' + Math.max(1, Number(page) || 1) + '&categories=general';
  const raw = await opts.fetchText(url, 20000, { Accept: 'application/json' });
  let data;
  try { data = JSON.parse(raw); } catch (_) { throw new Error('SearXNG 返回不是 JSON（实例可能关闭了 json 格式）'); }
  return (data.results || []).slice(0, 20).map(r => ({
    title: String(r.title || ''), url: String(r.url || ''), snippet: String(r.content || '').slice(0, 500),
    source: 'searxng', points: 0, createdAt: String(r.publishedDate || ''),
  }));
}

async function rerankItems(items, q, settings) {
  const url = String((settings && settings.rerankUrl) || '').trim();
  if (!url || items.length < 2) return items;
  try {
    const docs = items.slice(0, 60).map(it => (String(it.title || '') + '\n' + String(it.snippet || '')).slice(0, 700));
    const timeoutMs = Math.max(3000, Number(settings.rerankTimeoutSec) > 0 ? Number(settings.rerankTimeoutSec) * 1000 : 20000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, documents: docs, model: String(settings.rerankModel || '') }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const rows = Array.isArray(data) ? data : (Array.isArray(data.results) ? data.results : []);
    if (!rows.length) throw new Error('空响应');
    const scoreOf = new Map();
    for (const r of rows) {
      const idx = Number(r.index);
      const s = Number(r.relevance_score != null ? r.relevance_score : r.score);
      if (Number.isInteger(idx) && Number.isFinite(s)) scoreOf.set(idx, s);
    }
    if (!scoreOf.size) throw new Error('无法解析 relevance_score');
    const reranked = items.map((it, i) => {
      const rel = scoreOf.has(i) ? scoreOf.get(i) : 0;
      return Object.assign({}, it, { rerankScore: rel, score: rel * 100 + (Number(it.score) || 0) / 10 });
    }).sort((a, b) => (b.rerankScore - a.rerankScore) || (b.score - a.score));
    return reranked;
  } catch (e) {
    return Object.assign(items, { rerankError: e.message });
  }
}

async function collect(question, opts) {
  const rawQuestion = String(question || '').trim();
  const q = normalizeQuery(rawQuestion);
  const settings = opts.settings || {};
  const configured = (opts.sources && opts.sources.length
    ? opts.sources
    : (settings.searchSources && settings.searchSources.length ? settings.searchSources : DEFAULT_SOURCES))
    .filter(s => ALL_SOURCES.includes(s));
  let sources = configured.filter(s => sourceAllowedForQuery(s, q, opts));
  if (!sources.length) sources = configured;
  // SearXNG 配了地址且被选中时优先走它，避免同一问题重复打 Bing/360/DDG；它失败再回退。
  const searxngReady = sources.includes('searxng') && String(settings.searxngUrl || '').trim();
  if (!searxngReady) sources = sources.filter(s => s !== 'searxng');
  if (searxngReady) sources = sources.filter(s => !['bing', 'so', 'ddg'].includes(s));
  const pages = Math.max(1, Number(opts.pages || settings.searchPages) || 2);
  const maxPages = Math.max(1, Number(opts.maxPages) || 6);
  const budget = Number(opts.budget) || 180000;
  const blacklist = opts.siteBlacklist || settings.siteBlacklist || [];
  const ledger = { query: q, startedAt: new Date().toISOString(), sources: {}, items: [], issues: [] };
  if (!q) return { engine: settings.searchEngine || 'bing', query: '', sources: [], items: [], ledger, issues: [] };

  const tasks = [];
  if (!opts.financeOnly) for (const source of sources) {
    for (let page = 1; page <= pages; page++) {
      const t0 = Date.now();
      tasks.push(searchSource(source, q, page, { fetchText: opts.fetchText, settings }).then(list => {
        const st = ledger.sources[source] || (ledger.sources[source] = { ok: false, count: 0, ms: 0, error: '' });
        st.ok = true; st.count += list.length; st.ms = Math.max(st.ms, Date.now() - t0);
        return list.map((it, i) => Object.assign(cleanItem(it), { source, page, rank: i }));
      }).catch(err => {
        const st = ledger.sources[source] || (ledger.sources[source] = { ok: false, count: 0, ms: 0, error: '' });
        st.error = err.message;
        st.ms = Date.now() - t0;
        ledger.issues.push(SOURCE_NAMES[source] + '：' + err.message);
        return [];
      }));
    }
  }
  const [lists, finance, weather] = await Promise.all([
    Promise.all(tasks),
    financeItems(q, opts.fetchText),
    weatherItems(q, opts.fetchText),
  ]);
  const apiItems = (finance || []).concat(weather || []);
  let webLists = lists.flat();
  // SearXNG 返回 0 条或报错时回退到常规引擎，避免一个本地实例故障让整轮研究空手而归。
  if (searxngReady && !webLists.length) {
    const fallback = ['bing', 'ddg'];
    const fb = await Promise.all(fallback.map(async s => {
      try {
        const list = await searchSource(s, q, 1, { fetchText: opts.fetchText, settings });
        ledger.sources[s] = ledger.sources[s] || { ok: true, count: 0, ms: 0, error: '' };
        ledger.sources[s].ok = true; ledger.sources[s].count += list.length;
        ledger.issues.push('SearXNG 无结果，已回退 ' + SOURCE_NAMES[s]);
        return list.map((it, i) => Object.assign(cleanItem(it), { source: s, page: 1, rank: i }));
      } catch (_) { return []; }
    }));
    webLists = fb.flat();
  }
  const gathered = dedupe((apiItems || []).concat(webLists)
    .filter(it => it && it.title && it.url && !isPrivateHost(hostOf(it.url)) && !blacklisted(it.url, blacklist) && !junkTitle(it.title, q)));
  // 搜索页常把“官方文档”挤到第二页或被 SEO 站占满；对明确的 API/文档问题直接探测 docs 站，
  // 并把它作为高权威来源加入候选。找不到就跳过，不影响原有结果。
  const officialDocs = await officialDocsItems(q, gathered, opts.fetchText, blacklist);
  const scored = dedupe(gathered.concat(officialDocs)).map(it => Object.assign(it, { score: scoreItem(it, it.rank || 0, settings, q) }))
    .sort((a, b) => b.score - a.score);
  // 文档类问题里，标题/URL/摘要都不含问题实体的结果（例如查 OpenAlex 却返回飞书开放平台）直接剔除；没有实体可判时保持原样。
  const docsQuery = /api|documentation|docs?|官方|文档|手册|接口说明|开发者指南/i.test(q);
  const entityFiltered = docsQuery ? scored.filter(it => hasPrimaryEntity(it, q)) : scored;
  // 抓取页数和最终入选条数是两件事：以前 finalItems 被 maxPages 截断，maxResults=10 也只能拿到 5 条。
  const maxResults = Math.max(1, Number(opts.maxResults) || Math.max(maxPages, Number(settings.searchMaxPages) || 8));
  // 内容农场降权不够：只要还有足够正规来源，就不让 CSDN/聚合站/问答站混进证据清单。
  // 用户明确要搜某个站点时（如“CSDN 上的某篇文章”）保留，否则直接剔除。
  const queryLower = q.toLowerCase();
  const notFarm = it => !isContentFarm(it.url) || /csdn|zhihu|jianshu|cnblogs|51cto|runoob/.test(queryLower);
  const cleanOfFarms = entityFiltered.filter(notFarm);
  const ranked = cleanOfFarms.length >= Math.min(4, maxResults) ? cleanOfFarms : (entityFiltered.length ? entityFiltered : scored);
  // 可选的本地 reranker：有地址就重排；超时/格式不符直接保持规则打分，不影响主流程。
  const reranked = await rerankItems(ranked, q, settings);
  const perSourceCap = Math.max(2, Math.ceil(maxResults / Math.max(2, sources.length)));
  const candidates = pickDiverse(reranked, Math.max(maxResults, maxPages), perSourceCap);

  const items = [];
  let chars = 0;
  const pageChars = Math.max(1, Number(settings.researchPageChars) || 5000);
  const fetchChars = Math.max(1, Number(settings.researchFetchChars) || 18000);
  // 并行抓正文；某个站点失败时仍保留搜索摘要
  const pageTasks = candidates.map(async (it) => {
    let text = '';
    let pageTitle = '';
    const host = hostOf(it.url);
    if (host === 'github.com' || host === 'api.github.com') {
      // 先取 GitHub API 的真实 README/文件正文；失败再退回搜索摘要，不再无条件跳过。
      try {
        const gh = await githubEvidence(it, opts.fetchText, settings, q);
        if (gh && gh.text) return { it, text: gh.text, pageTitle: gh.pageTitle };
      } catch (err) {
        ledger.issues.push('GitHub 正文获取失败：' + (err.message || err));
      }
      return { it, text: it.snippet || it.title || '', pageTitle: '' };
    }
    if (host === 'stackoverflow.com') {
      // Stack Overflow 页面同样反爬，正文已经由搜索/API 摘要给出，避免无效抓取。
      return { it, text: it.snippet || it.title || '', pageTitle: '' };
    }
    try {
      const html = await opts.fetchText(it.url, fetchChars);
      const x = extractText(html, it.url);
      text = x.text; pageTitle = x.title;
    } catch (err) {
      ledger.issues.push('抓取失败：' + host + '（' + err.message + '）');
    }
    return { it, text, pageTitle };
  });
  for (const r of await Promise.all(pageTasks)) {
    if (!r || !r.it) continue;
    if (chars > budget) break;
    const text = r.text || r.it.snippet || '';
    items.push({
      title: r.it.title, url: r.it.url, snippet: r.it.snippet || '', text: text.slice(0, pageChars),
      source: r.it.source, score: r.it.score, official: !!r.it.official,
      domain: hostOf(r.it.url), createdAt: r.it.createdAt || '', points: r.it.points || 0,
    });
    chars += text.length;
  }
  // 补足结果：抓正文失败的条目仍保留摘要，按分数排序
  const finalItems = pickDiverse(items.sort((a, b) => b.score - a.score), maxResults, perSourceCap);
  ledger.items = finalItems.map((x, i) => ({ n: i + 1, title: x.title, url: x.url, source: x.source, score: x.score, chars: x.text.length }));
  ledger.finishedAt = new Date().toISOString();
  ledger.ok = finalItems.length > 0;
  return { engine: settings.searchEngine || 'bing', query: q, sources: finalItems, items: finalItems, ledger, issues: ledger.issues };
}

async function searchHealth(q, opts) {
  const sources = (opts.sources && opts.sources.length ? opts.sources : DEFAULT_SOURCES);
  const out = [];
  await Promise.all(sources.map(async source => {
    const t0 = Date.now();
    try {
      const list = await searchSource(source, q, 1, opts);
      out.push({ source, name: SOURCE_NAMES[source], ok: list.length > 0, count: list.length, ms: Date.now() - t0, sample: list[0] ? list[0].title : '', error: '' });
    } catch (err) {
      out.push({ source, name: SOURCE_NAMES[source], ok: false, count: 0, ms: Date.now() - t0, sample: '', error: err.message });
    }
  }));
  return out.sort((a, b) => sources.indexOf(a.source) - sources.indexOf(b.source));
}

function sourceBlock(items, opts) {
  if (!items || !items.length) return '';
  const maxChars = Number(opts && opts.maxCharsPerItem) || 1200;
  const maxBytes = Number(opts && opts.maxBytes) || 16000;
  const parts = [];
  let bytes = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const snippet = clipText(it.snippet || '', Math.min(400, maxChars));
    const body = String(it.text || '').slice(0, maxChars);
    const title = clipText(it.title, 180);
    let part = `[${i + 1}] ${title}\n${it.url}\n来源：${SOURCE_NAMES[it.source] || it.source}\n${snippet}${body && body !== snippet ? '\n' + body : ''}`.trim();
    let n = Buffer.byteLength(part, 'utf8');
    if (!parts.length && n > maxBytes) { part = part.slice(0, maxBytes); n = Buffer.byteLength(part, 'utf8'); }
    if (!parts.length || bytes + n <= maxBytes) { parts.push(part); bytes += n; }
  }
  return parts.join('\n\n');
}

function validateAnswer(answer, items, ledger, localItems) {
  const text = String(answer || '');
  const cited = Array.from(new Set((text.match(/\[(\d{1,2})\]/g) || []).map(x => Number(x.slice(1, -1)))));
  const local = Array.isArray(localItems) ? localItems : [];
  const localCited = Array.from(new Set((text.match(/\[L(\d{1,2})\]/gi) || []).map(x => Number(String(x).replace(/[^0-9]/g, '')))));
  const invalid = cited.filter(n => n < 1 || n > (items || []).length);
  const invalidLocal = localCited.filter(n => n < 1 || n > local.length);
  // 只有“被引用且完全没抓到正文/摘要”的资料才算问题；没被引用的空条目不该否决整篇回答。
  const emptyItems = (items || []).map((x, i) => (cited.includes(i + 1) && !x.text && !x.snippet ? i + 1 : 0)).filter(Boolean);
  const emptyLocal = local.map((x, i) => (localCited.includes(i + 1) && !x.text && !x.snippet ? i + 1 : 0)).filter(Boolean);
  const domains = {};
  for (const n of cited) {
    const it = items[n - 1];
    if (!it) continue;
    domains[it.domain || hostOf(it.url)] = (domains[it.domain || hostOf(it.url)] || 0) + 1;
  }
  const overDomains = Object.entries(domains).filter(([, n]) => n > 3).map(([d]) => d);
  const issues = [];
  const anyEvidence = (items || []).length || local.length;
  if (anyEvidence && !cited.length && !localCited.length) issues.push('回答没有标注任何来源编号');
  if (invalid.length) issues.push('引用了不存在的资料编号：' + invalid.map(n => '[' + n + ']').join(' '));
  if (invalidLocal.length) issues.push('引用了不存在的本地证据编号：' + invalidLocal.map(n => '[L' + n + ']').join(' '));
  if (emptyItems.length) issues.push('有资料没有抓到正文：' + emptyItems.slice(0, 6).map(n => '[' + n + ']').join(' '));
  if (emptyLocal.length) issues.push('本地证据没有正文：' + emptyLocal.slice(0, 6).map(n => '[L' + n + ']').join(' '));
  if (overDomains.length) issues.push('同一域名引用过多：' + overDomains.join('、'));

  // 事实型数字护栏：版本号和完整日期必须在抓到的资料正文里真实出现，避免模型凭记忆补年份/版本。
  // 数字比较前统一分隔符；不要求出现在被引用的第 n 条，但必须能在本轮证据中找到（网页 + 本地知识库）。
  const evidence = (items || []).concat(local).map(it => [it.title, it.snippet, it.text, it.url].filter(Boolean).join(' ')).join('\n');
  const unsupported = [];
  // 只检查真正的“版本号”：带 v/V/版本 前缀，或至少三段数字（如 28.0.0）。
  // 同时剥掉 Markdown 标题行，避免章节编号“2.1 / 2.2”被误当成版本号，造成整篇回答被判失败。
  const prose = text.replace(/^[ \t]{0,3}#{1,6}[ \t].*$/gm, '').replace(/^\s{0,3}(?:[-*+]|\d+[.)])[ \t]+(?=\S)/gm, m => m);
  const versions = Array.from(new Set((prose.match(/(?:^|[^0-9A-Za-z])(?:v|V|版本[ \t]?)[0-9]+(?:\.[0-9]+){1,3}(?![0-9A-Za-z])|(?:^|[^0-9A-Za-z.])[0-9]+(?:\.[0-9]+){2,3}(?![0-9A-Za-z.])/g) || [])
    .map(s => s.match(/[0-9]+(?:\.[0-9]+){1,3}/))
    .filter(Boolean)
    .map(m => m[0].replace(/\.$/, ''))));
  for (const v of versions) {
    if (!v || versions.length > 20) continue;
    if (evidence.includes(v) || evidence.includes('v' + v) || evidence.includes('V' + v)) continue;
    unsupported.push('版本 ' + v);
  }
  const dates = Array.from(new Set((text.match(/(?:19|20)[0-9]{2}[-/.年][01]?[0-9][-/.月][0-3]?[0-9]日?/g) || [])
    .map(s => {
      const nums = s.match(/[0-9]+/g) || [];
      return nums.length >= 3 ? String(Number(nums[0])) + '-' + String(Number(nums[1])) + '-' + String(Number(nums[2])) : '';
    }).filter(Boolean)));
  for (const d of dates) {
    if (!d || dates.length > 20) continue;
    const variants = [d, d.replace(/-/g, '/'), d.replace(/-/g, '年').replace(/-([0-9]*)$/, '月$1日'), d.replace(/-/g, '月') + '日'];
    if (variants.some(x => evidence.includes(x))) continue;
    // 证据里可能写成 2024-06-17，也可能写成 2024年6月17日；统一抽取数字序列比较。
    const digits = d.replace(/-/g, '');
    const flat = evidence.replace(/[^0-9]/g, ' ');
    if (flat.includes(' ' + digits + ' ') || evidence.replace(/[^0-9]/g, '').includes(digits)) continue;
    unsupported.push('日期 ' + d);
  }
  if (unsupported.length) issues.push('证据未包含：' + unsupported.slice(0, 6).join('、'));

  return {
    ok: !invalid.length && !invalidLocal.length && !unsupported.length && (!anyEvidence || (cited.length + localCited.length) > 0),
    cited, localCited, invalid, invalidLocal, emptyItems, emptyLocal, domains, overDomains, issues, unsupported,
    checked: '只允许引用本轮实际抓取到的资料编号（网页 [n] / 本地 [Ln]）；版本号和完整日期必须能在证据正文中找到',
  };
}

function appendLedger(dir, record) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'ledger.jsonl'), JSON.stringify(record) + '\n', 'utf8');
  } catch (_) {}
}

module.exports = {
  UA, ALL_SOURCES, DEFAULT_SOURCES, SOURCE_NAMES,
  normalizeQuery,
  search, searchUrl, collect, searchHealth, searchSource, sourceBlock, sourceAllowedForQuery,
  queryEntities, hasPrimaryEntity, isContentFarm, scoreItem,
  stripHtml, extractText, decode, cleanUrl, canonicalUrl, hostOf, isPrivateHost, blacklisted,
  validateAnswer, appendLedger,
};
