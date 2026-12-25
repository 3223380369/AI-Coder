'use strict';

const { stripHtml, cleanUrl, searchUrl, bingHtmlUrl, queryTerms, offTopic } = require('./research-text');
const pageDate = require('./page-date');
const browserSearch = require('./browser-search');

// 搜索结果里常带一个日期：既有“2026年12月20日”这种绝对写法，也有“3 天前”这种相对写法。
// 相对写法要就地换算成具体日期，否则后面判断新旧时没法比。
function sniffDate(raw) {
  const s = String(raw || '');
  if (!s) return '';
  const abs = s.match(/(?:19|20)\d{2}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*日?/);
  if (abs) {
    const d = pageDate.normalizeDate(abs[0]);
    if (d) return d;
  }
  const rel = s.match(/(\d+)\s*(分钟|小时|天|周|个月|月|年)\s*(?:以)?前/);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2];
    const days = (unit === '分钟' || unit === '小时') ? 0
      : unit === '天' ? n
        : unit === '周' ? n * 7
          : (unit === '个月' || unit === '月') ? n * 30
            : n * 365;
    const t = new Date(Date.now() - days * 86400000);
    const p = v => (v < 10 ? '0' + v : String(v));
    return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate());
  }
  return '';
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
    const p = b.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || b.match(/<dc:date>([\s\S]*?)<\/dc:date>/i);
    if (!l) continue;
    out.push({
      title: stripHtml(t ? t[1] : ''),
      url: cleanUrl(stripHtml(l[1]), 'https://www.bing.com'),
      snippet: stripHtml(d ? d[1] : ''),
      publishedAt: p ? (pageDate.normalizeDate(stripHtml(p[1])) || sniffDate(stripHtml(p[1])) || '') : sniffDate(stripHtml(d ? d[1] : '')),
    });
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
    out.push({ title, url, snippet: sn ? stripHtml(sn[1]) : '', publishedAt: sniffDate(stripHtml(blk).slice(0, 600)) });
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
      || blk.match(/<span[^>]*class="[^"]*(?:res-list-summary|res-desc|summary)[^"]*"[^>]*>([\s\S]*?)<\/span>/i)
      || blk.match(/<div[^>]*class="[^"]*(?:res-list-summary|res-desc|summary)[^"]*"[^>]*>([\s\S]*?)<\/div>/i)
      || blk.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    out.push({ title, url, snippet: sn ? stripHtml(sn[1]) : '', publishedAt: sniffDate(stripHtml(blk).slice(0, 600)) });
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
    if (url && title) out.push({ title, url, snippet: stripHtml(m[3]), publishedAt: sniffDate(stripHtml(m[0]).slice(0, 600)) });
  }
  return out;
}

// 中文问句里，“今天/现在/去哪/比较好/吗”这些词会被搜索引擎当成主词，把真正的主题挤掉：
// 问“今天适合去爬山吗”回来一整页日历和黄历，问“黄金周去哪玩比较好”回来今日金价。
// 所以中文查询先把虚词和句首动词剥掉，用剩下的主题词去搜；搜不到再退回原句。
const CN_FILLER = /今天|昨天|明天|后天|现在|目前|最新|最近|请问|帮我|帮忙|一下|怎么样|怎么|如何|什么|哪些|哪个|多少|在哪|哪里|去哪|比较好|好一点|推荐|适合|可以吗|行不行|吗|呢|吧|啊|的|了/g;
const CN_LEAD_VERB = /^(?:写个|写一个|写段|写一篇|做个|做一个|生成一个|生成|来个|来一个|弄个|弄一个|给我|帮忙|帮我)\s*/;

function simplifyCn(q) {
  const s0 = String(q || '');
  if (!/[\u4e00-\u9fa5]/.test(s0)) return '';
  let s = s0.replace(CN_FILLER, ' ').replace(CN_LEAD_VERB, ' ').replace(/[，,。:：;；?!？、]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s === s0.trim() || s.length < 2) return '';
  return s;
}

// 中文问句压成搜索词。搜索引擎是按词匹配的，不按句子理解：
// 把「本地大模型 量化格式怎么选 对速度影响」整句丢给必应，它会只盯住「本地」两个字，
// 回来一堆「本地宝」「本地百科」「本地天气」；换成「本地大模型 量化格式 速度」就正常了。
// 做法是先把问句按标点切成短块，每块掐掉疑问尾巴和介词头，再挑信息量最大的几块拼起来。
const CN_SPLIT = /[，,。、；;：:！!？?（）()\[\]「」“”"'\/\\|]/;
const CN_TAIL = /(怎么选|如何选|怎么样|怎么办|怎么做|好不好|行不行|可以吗|对不对|的影响|有何影响|区别在哪|有何区别|哪个好|有哪些|是什么|为什么|的原理)$/;
const CN_HEAD = /^(对|和|跟|与|在|把|给|用|从|向|关于|请问|帮我|我想|我要|想要|如何|怎么|怎样)/;

function queryVariants(q) {
  const s = String(q || '').trim();
  if (!s) return [''];
  if (!/[\u4e00-\u9fa5]/.test(s)) return [s];
  const out = [];
  const chunks = s.split(CN_SPLIT).map(x => x.trim()).filter(Boolean);
  const cores = [];
  for (const c of chunks) {
    let w = c.replace(CN_TAIL, '').replace(CN_HEAD, '').trim();
    w = w.replace(/[的了吗呢吧啊呀]$/, '').trim();
    if (w.length >= 2) cores.push(w);
  }
  // 长的块信息量大，优先留；最多三块，再多搜索引擎也拼不到一起
  const picked = cores.slice().sort((a, b) => b.length - a.length).slice(0, 3);
  if (picked.length) {
    const key = picked.join(' ');
    if (key && key !== s && key.length >= 3) out.push(key);
  }
  const simp = simplifyCn(s);
  if (simp && !out.includes(simp)) out.push(simp);
  if (!out.includes(s)) out.push(s);
  return out.slice(0, 3);
}

// 一批结果里有没有一条是真沾题的：沾一条就算这个查询可用，整批跑题就换下一个说法。
function hasRelated(list, q) {
  const arr = Array.isArray(list) ? list : [];
  if (!arr.length) return false;
  const terms = queryTerms(q);
  for (const it of arr) {
    if (!it) continue;
    if (!terms.length) return true;
    if (!offTopic(it, q)) return true;
  }
  return false;
}

// 中文查询先精简再搜；精简后没结果就退回原句，保证不比原来差。
function withCnSimplify(searchFn) {
  return async function (q, page, opts) {
    const cands = queryVariants(q);
    let fallback = null;
    for (const c of cands) {
      try {
        const list = await searchFn(c, page, opts);
        if (list && list.length) {
          if (!fallback) fallback = list;
          // 只要有一档搜回来的东西真沾题，立刻收手，不再多打一遍接口
          if (hasRelated(list, q)) return list;
        }
      } catch (_) {}
    }
    return fallback || [];
  };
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

// GitHub 搜索接口未登录每分钟只有 10 次，问两轮就 403；一旦抛错，整条通道静默归零，
// 只剩网页搜索回来的“GitHub 入门文档/中文镜像站”，问 llama.cpp 永远排不到真仓库。
// 所以接口失败时退回必应的站内搜索：site:github.com 会直接给出 github.com/owner/repo，
// 不消耗接口额度，拿到的就是真身地址。
async function searchGithub(q, page, opts) {
  try {
    return await searchGithubApi(q, page, opts);
  } catch (err) {
    try {
      const fb = await githubViaSerp(q, opts);
      if (fb.length) return fb;
    } catch (_) {}
    throw err;
  }
}

const GH_RESERVED = /^(features|topics|about|pricing|login|join|search|sponsors|settings|apps|marketplace|orgs|users|site|help|enterprise|readme|collections|trending|explore|notifications|new|organizations|account|codespaces|security|team|dashboard)$/i;

// 取“最新版本”：先打 releases 接口，接口被限流（403/401）就改读发布页 HTML。
// 发布页里 /releases/tag/<tag> 的标签就是版本号，这条路边走边检，不受接口额度限制。
async function fetchReleaseInfo(repo, opts, s) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (s && s.githubToken) headers.Authorization = 'Bearer ' + s.githubToken;
  try {
    const rt = await opts.fetchText(`https://api.github.com/repos/${repo}/releases/latest`, 10000, headers);
    const rj = JSON.parse(rt);
    return {
      title: `${repo} 最新版本 ${rj.tag_name || ''}`,
      url: `https://github.com/${repo}/releases`,
      snippet: `发布：${rj.name || rj.tag_name || ''}\n${String(rj.body || '').slice(0, 700)}`,
      source: 'github-release', official: true, points: 100, createdAt: rj.published_at || '',
    };
  } catch (_) {
    try {
      const html = await opts.fetchText(`https://github.com/${repo}/releases`, 12000);
      const m = String(html || '').match(/\/releases\/tag\/([^"'\s?&]+)/);
      if (!m) return null;
      const tag = decodeURIComponent(m[1]);
      return {
        title: `${repo} 最新版本 ${tag}`,
        url: `https://github.com/${repo}/releases`,
        snippet: `最新发布标签：${tag}（从 GitHub 发布页读取，接口限流时走这条路）`,
        source: 'github-release', official: true, points: 100, createdAt: '',
      };
    } catch (_) { return null; }
  }
}

async function githubViaSerp(q, opts) {
  const s = opts.settings || {};
  if (s.githubSearch === false) return [];
  // 必应很挑检索词：带上“上”“最新版本是多少”这类中文虚词，它会直接返回一页空结果。
  // 项目名基本都是英文，所以把中文全部剥掉只留项目词；纯中文问题就原样搜。
  let term = String(q).replace(/github/ig, ' ')
    .replace(/[\u4e00-\u9fa5]/g, ' ')
    .replace(/[，,。:：;；?!（）()]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!term) term = String(q).replace(/github/ig, ' ').trim();
  if (!term) return [];
  const html = await opts.fetchText(`https://cn.bing.com/search?q=${encodeURIComponent(term + ' site:github.com')}&count=10`, 15000);
  const seen = new Set();
  const repos = [];
  // 必应现在大部分结果走 ck/a 跳转，真实地址藏在 u=a1<base64> 里；
  // 只会匹配明文 github.com 的话一条都抓不到，回退等于没做。
  const raw = [];
  for (const m of String(html || '').matchAll(/https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/g)) raw.push([m[1], m[2]]);
  for (const m of String(html || '').matchAll(/[?&]u=a1([A-Za-z0-9_%.-]+)/g)) {
    try {
      let s = decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      const dec = Buffer.from(s, 'base64').toString('utf8');
      const mm = dec.match(/^https?:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/);
      if (mm) raw.push([mm[1], mm[2]]);
    } catch (_) {}
  }
  for (const pair of raw) {
    const owner = pair[0];
    const repo = String(pair[1]).replace(/\.git$/i, '');
    if (GH_RESERVED.test(owner)) continue;
    if (/^(issues|pulls|wiki|releases|actions|tree|blob|discussions|security|pulse|graphs|network|commits|tags)$/i.test(repo)) continue;
    const key = (owner + '/' + repo).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    repos.push(owner + '/' + repo);
    if (repos.length >= 4) break;
  }
  const out = [];
  for (const repo of repos) {
    out.push({
      title: repo,
      url: `https://github.com/${repo}`,
      snippet: `GitHub 仓库 ${repo}（站内搜索命中，接口限流时走这条路）`,
      source: 'github', official: true, points: 110, createdAt: '',
    });
    try {
      const rel = await fetchReleaseInfo(repo, opts, s);
      if (rel) out.push(rel);
    } catch (_) {}
  }
  return out;
}

async function searchGithubApi(q, page, opts) {
  const settings = opts.settings || {};
  const headers = { Accept: 'application/vnd.github+json' };
  if (settings.githubToken) headers.Authorization = 'Bearer ' + settings.githubToken;
  const out = [];
  const targets = githubTargets(q);
  // 明确提到仓库或问版本时，直接查一手 Releases
  if (targets.length && releaseQuery(q)) {
    for (const repo of targets) {
      try {
        const rel = await fetchReleaseInfo(repo, opts, settings);
        if (rel) out.push(Object.assign({}, rel, { snippet: rel.snippet.slice(0, 900) }));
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
        const rel = await fetchReleaseInfo(it.full_name, opts, settings);
        if (rel) out.push(rel);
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

// 站内搜索接口：中文技术问题在通用搜索引擎被反爬挡住时，这两家仍然稳。
// 实测（2026-12-25）：CSDN 接口 0.9 秒回 29 条、掘金接口 1.9 秒回 20 条，标题全对口；
// 同一时刻必应静态页和 360 静态页都只给垃圾（剑桥词典、哈尔滨信息网）。
// 它们是公开接口，不需要令牌，也不走网页渲染，属于最不容易坏的一条路。
async function searchCsdn(q, page, opts) {
  const p = Math.max(1, Number(page) || 1);
  const url = `https://so.csdn.net/api/v3/search?q=${encodeURIComponent(q)}&t=blog&p=${p}`;
  const raw = await opts.fetchText(url, 15000, { Accept: 'application/json' });
  let data = null;
  try { data = JSON.parse(raw); } catch (_) { throw new Error('CSDN 搜索返回不是 JSON'); }
  const list = data.result_vos || data.data || [];
  // 接口用 <em> 标出命中的词，直接 strip 会在词之间留下空格（“本地 大模型 量化 格式”），
  // 先把这对标签摘掉再清洗。
  const plain = (s) => stripHtml(String(s || '').replace(/<\/?em>/gi, ''));
  return list.map((x, i) => {
    const when = x.create_time_str || (x.create_time ? new Date(Number(x.create_time)).toISOString().slice(0, 10) : '');
    return {
      title: plain(x.title),
      url: cleanUrl(String(x.url || '')),
      snippet: plain(x.description || x.digest || '').slice(0, 300),
      source: 'csdn',
      rank: i + 1,
      createdAt: when,
      points: Number(x.diggcount || 0) || 0,
    };
  }).filter(x => x.title && /^https?:/i.test(x.url));
}

async function searchJuejin(q, page, opts) {
  const p = Math.max(1, Number(page) || 1);
  const cursor = (p - 1) * 20;
  // 掘金是按词精确匹配，带“怎么选/如何/吗”这类疑问壳就一条都不给（实测整句 0 条，
  // 去掉疑问词后 20 条）。所以先按原样搜，空了再摘掉疑问词搜一次。
  const ask = (kw) => `https://api.juejin.cn/search_api/v1/search?query=${encodeURIComponent(kw)}&id_type=0&cursor=${cursor}&limit=20&search_type=0&sort_type=0`;
  const plain = String(q || '').replace(/(?:怎么选|怎么办|怎么样|怎么|如何|为什么|是什么|有哪些|哪个|多少|是否|请问|吗|呢|呀)/g, ' ').replace(/\s+/g, ' ').trim();
  const tries = plain && plain !== q ? [q, plain] : [q];
  let data = null;
  for (const kw of tries) {
    const raw = await opts.fetchText(ask(kw), 18000, { Accept: 'application/json' });
    let j = null;
    try { j = JSON.parse(raw); } catch (_) { throw new Error('掘金搜索返回不是 JSON'); }
    if ((j.data || []).length) { data = j; break; }
    data = data || j;
  }
  return ((data && data.data) || []).map((x, i) => {
    const info = (x && x.result_model && x.result_model.article_info) || {};
    const id = info.article_id || info.articleId || '';
    return {
      title: stripHtml(info.title || ''),
      url: id ? `https://juejin.cn/post/${id}` : '',
      snippet: stripHtml(info.brief_content || info.briefContent || '').slice(0, 300),
      source: 'juejin',
      rank: i + 1,
      createdAt: info.ctime ? new Date(Number(info.ctime) * 1000).toISOString().slice(0, 10) : '',
      points: Number(info.digg_count || 0) || 0,
    };
  }).filter(x => x.title && /^https?:\/\//i.test(x.url));
}

async function searchSearxng(q, page, opts) {  const base = String((opts.settings && opts.settings.searxngUrl) || '').trim();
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

// 360 三种入口实测差别很大：电脑版静态页能抓但结果跑题，电脑版渲染页直接被判
// “访问异常页面”，只有手机版 m.so.com 渲染出来既干净又对口。所以 so 通道反过来：
// 有渲染能力就先走手机版，拿不到再退回原来的静态抓取，两边都不通才报错。
const search360Cn = withCnSimplify(search360);

async function searchSoSmart(q, page, opts) {
  const o = opts || {};
  if (typeof o.renderPage !== 'function') return search360Cn(q, page, o);
  // 一次渲染三秒左右，档位控制在两档：先用核心词，拿不到成规模的结果再用原句。
  const cands = queryVariants(q);
  let best = null;
  let firstErr = null;
  for (let i = 0; i < Math.min(2, cands.length); i++) {
    try {
      const list = await browserSearch.searchSoMobile(cands[i], page, o);
      if (list && list.length) {
        if (!best || list.length > best.length) best = list;
        if (list.length >= 3) return list;
      }
    } catch (e) { if (!firstErr) firstErr = e; }
  }
  if (best && best.length >= 2) return best;
  // 手机版只给了一两条，或者干脆没给，就用老的静态抓取补一补，别让这条通道白占位。
  const stat = await search360Cn(q, page, o).catch(() => []);
  if (best && best.length) return best.concat(stat).slice(0, 12);
  if (stat && stat.length) return stat;
  if (firstErr) throw firstErr;
  return [];
}

// 中文问句的中文源统一走压缩策略：搜索引擎只认词不认句，整句会跑偏。
// so（360）在压缩之外还多一层：有渲染能力就先走手机版真渲染。
const SEARCHERS = { bing: withCnSimplify(searchBing), so: searchSoSmart, csdn: withCnSimplify(searchCsdn), juejin: withCnSimplify(searchJuejin), ddg: searchDdg, searxng: searchSearxng, hn: searchHn, stackoverflow: searchStack, github: searchGithub, arxiv: searchArxiv, semantic: searchSemantic, openalex: searchOpenAlex, pubmed: searchPubmed };

// 通道级冷却：某个源刚刚超时或被限流，同一轮不要拿它再试一遍。
// ddg 在本机走不通时，每页要等 9 秒 ×2，3 页就是半分钟，用户只会觉得程序卡死。
const COOLDOWN = new Map();
const GH_CACHE = new Map();
const GH_TTL = 10 * 60 * 1000;

async function searchSource(source, q, page, opts) {
  const fn = SEARCHERS[source];
  if (!fn) return [];
  const cool = COOLDOWN.get(source);
  if (cool && Date.now() < cool.until) {
    const e = new Error(cool.reason + '（最近刚失败过，本轮跳过）');
    e.cooled = true;
    throw e;
  }
  const gk = source === 'github' ? String(q) + '|' + page : '';
  if (gk) {
    const hit = GH_CACHE.get(gk);
    if (hit && Date.now() - hit.at < GH_TTL) return hit.list;
  }
  try {
    const out = await fn(q, page, opts);
    COOLDOWN.delete(source);
    if (gk) GH_CACHE.set(gk, { at: Date.now(), list: out });
    return out;
  } catch (err) {
    let msg = String((err && err.message) || err);
    if (source === 'github' && /HTTP 40[13]/.test(msg)) {
      msg = 'GitHub 接口返回 ' + msg.replace(/[^0-9]/g, '').slice(0, 3) + '（未登录访问会被限流，去设置里填 GitHub Token 可提高额度）';
    }
    const cooldownMs = /HTTP 40[13]|rate limit/i.test(msg) ? 10 * 60 * 1000 : 2 * 60 * 1000;
    COOLDOWN.set(source, { until: Date.now() + cooldownMs, reason: msg });
    throw new Error(msg);
  }
}

module.exports = { SEARCHERS, searchSource, queryVariants, hasRelated };
