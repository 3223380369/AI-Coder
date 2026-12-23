'use strict';

const { stripHtml, cleanUrl, searchUrl, bingHtmlUrl } = require('./research-text');
const pageDate = require('./page-date');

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

const SEARCHERS = { bing: searchBing, so: search360, ddg: searchDdg, searxng: searchSearxng, hn: searchHn, stackoverflow: searchStack, github: searchGithub, arxiv: searchArxiv, semantic: searchSemantic, openalex: searchOpenAlex, pubmed: searchPubmed };

async function searchSource(source, q, page, opts) {
  const fn = SEARCHERS[source];
  if (!fn) return [];
  return fn(q, page, opts);
}

module.exports = { SEARCHERS, searchSource };
