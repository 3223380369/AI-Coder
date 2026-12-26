'use strict';

const { URL } = require('url');
const fs = require('fs');
const path = require('path');

const { decode, stripHtml, extractText, canonicalUrl, cleanUrl, hostOf, isPrivateHost, queryEntities, hasPrimaryEntity, isContentFarm, isThirdParty, normalizeQuery, searchUrl, clipText, queryTerms, offTopic, noisyTitle, isChannelPage, isNavPage } = require('./research-text');
const { searchSource } = require('./research-engines');
const { financeItems, weatherItems } = require('./research-realtime');
const { newsItems } = require('./research-news');
const renderFetch = require('./render-fetch');
const pageDate = require('./page-date');

// 需要真浏览器才能跑的搜索源（360 手机版）从这里拿渲染能力。
// 由主进程在启动时注入一次；没有注入时（纯命令行测试、无窗口环境），
// 这类源会自己报“当前环境没有提供”，不会假装成功。
let RENDER_PAGE = null;
function configure(opts) {
  const o = opts || {};
  if (typeof o.renderPage === 'function') RENDER_PAGE = o.renderPage;
  if (o.renderPage === null) RENDER_PAGE = null;
}
function rendererOf(opts) {
  if (opts && typeof opts.renderPage === 'function') return opts.renderPage;
  return RENDER_PAGE;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const SOURCE_NAMES = {
  bing: 'Bing', so: '360 搜索', ddg: 'DuckDuckGo', searxng: 'SearXNG',
  csdn: 'CSDN', juejin: '掘金',
  hn: 'Hacker News', stackoverflow: 'Stack Overflow', github: 'GitHub',
  arxiv: 'arXiv', semantic: 'Semantic Scholar', pubmed: 'PubMed', openalex: 'OpenAlex',
  api: '实时数据接口',
};
const ALL_SOURCES = Object.keys(SOURCE_NAMES);
const DEFAULT_SOURCES = ['bing', 'so', 'csdn', 'juejin', 'ddg', 'hn', 'stackoverflow', 'github', 'arxiv', 'openalex', 'pubmed'];

// 研究环节的所有长度/条数上限都走设置：填 0 表示不限，交给上下文预算和模型自身结束条件决定。
function capOf(settings, key) {
  const v = Number(settings && settings[key]);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}
function capText(s, n) {
  const str = String(s == null ? '' : s);
  return n > 0 ? str.slice(0, n) : str;
}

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

const JUNK_TITLE = /短视频|视频大全|在线观看|高清观看|免费观看|电影|电视剧|小说|漫画|资源下载|网盘|种子|磁力|成人|福利|彩票|棋牌|今日热榜|热榜|排行榜|历史上的今天|每日历史事件|名人诞辰|历史事件查询|app\s*下载|绿色版|破解版|博彩|娱乐城|真人视讯|开奖结果|投注|外围|担保|加微信|扫码咨询|注册送|首充|澳门|赌场/i;
function junkTitle(title, q) {
  // 用户明确要找影视/小说/历史时不过滤；查新闻、资料时把搜索站的泛娱乐/历史聚合页丢掉。
  if (/视频|电影|电视剧|小说|漫画|影视|历史|古代|朝代|诞辰|忌日|大事记|博彩|赌场|彩票|app下载|软件下载/.test(String(q || ''))) return false;
  // 问开源项目/仓库时，GitHub 入门文档、中文社区不是项目本身，让位给真实仓库。
  if (/项目|仓库|开源|repo|代码库|llama|gguf/i.test(String(q || '')) && (/GitHub(中文社区|入门|文档|教程)|GitHub 文档/i.test(String(title || '')) || /^GitHub\s*·|^Sign in to GitHub|^GitHub$/i.test(String(title || '')))) return true;
  return JUNK_TITLE.test(String(title || ''));
}
// 注意：junkTitle 只有标题，真正带地址的判断在 filter 里用 placeholderPage(title, url) 做。

// 文档站的“首页/导航页”只有一堆目录，标题就是“技术文档/文档中心”，对具体问题没有任何信息量。
const GENERIC_DOC_TITLE = /^(技术文档|文档中心|开发文档|开发者文档|官方文档|帮助文档|文档首页|文档|帮助中心|documentation|docs?|documents?|reference|api reference|developers?)$/i;
function placeholderPage(title, url) {
  const t = String(title || '').replace(/\s*[|｜·—-]\s*[^|｜·—-]{1,24}$/, '').trim();
  if (!GENERIC_DOC_TITLE.test(t)) return false;
  const u = String(url || '').toLowerCase();
  // 只有确实落在站点根/文档入口时才算占位页，文章页保留。
  return !u || /\/(zh\/)?(docs?|documentation|reference|developers?)\/?$/.test(u) || /\/docs\/(index\.html?)?$/.test(u);
}


function cleanItem(it) {
  // 搜索通道给的发布时间字段名不统一（有的叫 publishedAt，有的直接叫 createdAt），这里归一。
  const created = it.createdAt || it.publishedAt || '';
  return Object.assign({}, it, {
    title: clipText(it.title, 180),
    snippet: clipText(it.snippet, 600),
    createdAt: created,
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

// 查询本身有多需要“新”：问新闻/行情/价格/天气时必须新，问原理/定义/历史时可以旧，
// 问版本/发布/更新居中。时间处罚按这个分档，而不是所有问题一刀切。
function recencyProfile(q) {
  const s = String(q || '');
  if (/(今天|今日|现在|目前|实时|当前|此刻|刚刚|本周|这周|新闻|热搜|头条|行情|报价|价格|股价|汇率|金价|油价|房价|天气|比分|today|now|current|breaking|news|price|trend)/i.test(s)) return 'strong';
  if (/(最新|近期|最近|今年|本月|上月|上周|发布|版本|更新|升级|latest|recent|release|version|update)/i.test(s)) return 'medium';
  return 'weak';
}

// 时间处罚：旧资料扣分，问时效时扣得重；问时效却查不到任何时间的资料同样扣，
// 不能让它凭“没有日期”冒充新资料。
function recencyPenalty(it, profile) {
  const age = pageDate.ageDays(it.createdAt);
  if (age == null) {
    if (profile === 'strong') return 12;
    if (profile === 'medium') return 5;
    return 0;
  }
  if (profile === 'strong') return Math.min(80, Math.max(0, age - 1) * 2.2);
  if (profile === 'medium') return Math.min(40, Math.max(0, age - 90) * 0.12);
  return Math.min(10, Math.max(0, age - 730) * 0.01);
}

// 品牌首页和导航入口几乎不含知识：问「量化格式怎么选」，回来的是「DeepSeek 官网」
// 「某某平台入口」，点开只有一句简介和下载按钮。这种页留着会让模型照着写成广告，
// 所以只要用户不是专门在找这个官网，就往下压，把位置让给真有内容的文章。
function brandHomepagePenalty(it, q) {
  const title = String(it.title || '');
  const path = (() => {
    try { return decodeURIComponent(new URL(it.url).pathname).replace(/\/+$/, ''); } catch (_) { return ''; }
  })();
  // 目录层数：根路径是 0，/a/index.html 算 1
  const depth = path.split('/').filter(Boolean).length;
  const host = hostOf(it.url).toLowerCase().replace(/^www\./, '');
  const ql = String(q || '').toLowerCase();
  const named = host && (ql.includes(host) || ql.includes(host.split('.').slice(-2, -1)[0] || ''));
  if (named) return 0;
  let penalty = 0;
  if (/官网|官方网站|官方首页|官网首页|官方入口|网址导航|网址大全/i.test(title) && depth === 0) penalty += 70;
  // 「豆包 - 字节跳动AI智能助手入口」这类导航页标题里必定带“入口/官网/导航”，
  // 但正文也只有一句简介和下载按钮，留着就是给模型准备广告素材。
  // 目录深度放到 2，是为了覆盖 aigc.cn/doubaoai/index.html 这种一层目录的落地页。
  if (/官网|官方网站|官方入口|入口|导航|网址大全|客户端下载/i.test(title) && depth <= 2) penalty += 30;
  return penalty;
}

function scoreItem(it, rank, settings, q, rawQ) {
  const base = authority(it.url, it.source || '');
  const points = Number(it.points) || 0;
  const pointsBonus = it.source === 'hn' ? Math.min(8, points / 200)
    : it.source === 'stackoverflow' ? Math.min(8, points / 100)
    : 0;
  // 原来的时间项最多扣 6 分，而权威分能到 140，等于时间形同不存在，
  // 三年前的旧闻照样排在今天的新闻前面。现在按问题对时效的需求分档处罚。
  const agePenalty = recencyPenalty(it, recencyProfile(rawQ || q));
  const rel = relevanceOf(it, q);
  // 权威域名不能压过问题本身：查金价时 GitHub 上的书籍仓库即使“官方”，也不该排在黄金报价前面。
  const relevanceBonus = rel * 55;
  const irrelevantPenalty = rel < 0.12 ? 45 : 0;
  // 明确问项目/仓库/开源时，GitHub API 返回的真实仓库应压过“GitHub 入门文档”这类泛页。
  const projectBoost = it.source === 'github' && /项目|仓库|开源|repo|代码库|llama|gguf|模型|sdk|框架/i.test(String(q || '')) ? 26 : 0;
  // 光有 projectBoost 不够：GitHub 搜索接口按 star 排，问“llama.cpp 最新版本”回来的是
  // AtomicBot / ik_llama.cpp / maid 这些“提到 llama.cpp 的仓库”，本体反而排不进去。
  // 所以对“问题里点名的那个仓库”单独重加权。
  const nameHit = projectNameHits(q, it.url);
  const docsIntent = /api|documentation|docs?|官方|文档|手册|接口说明|开发者指南/i.test(String(q || ''));
  const officialBoost = docsIntent && (it.source === 'official-docs' || (it.official && /^docs\./i.test(hostOf(it.url)))) ? 42 : 0;
  const farmPenalty = docsIntent && isContentFarm(it.url) ? 55 : 0;
  const entityPenalty = hasPrimaryEntity(it, q) ? 0 : 45;
  return base + pointsBonus + projectBoost + nameHit + officialBoost + Math.max(0, 10 - rank) + (it.snippet ? 2 : 0) - agePenalty + relevanceBonus - irrelevantPenalty - farmPenalty - entityPenalty - brandHomepagePenalty(it, q) - (it && it.suspect ? 60 : 0);
}

// 问题里点名的仓库是不是这一条。用来把“真身仓库”顶到最前面。
// 只看 github.com/owner/repo 这一段路径，不看标题和描述——描述里谁都能提一句 llama.cpp。
function projectNameHits(q, url) {
  const m = String(url || '').match(/^https?:\/\/github\.com\/([^/?#]+)\/([^/?#]+)/i);
  if (!m) return 0;
  const owner = m[1].toLowerCase();
  const repo = m[2].replace(/\.git$/i, '').toLowerCase();
  if (owner === 'help' || owner === 'login' || owner === 'features' || owner === 'topics') return 0;
  const s = String(q || '');
  const ql = s.toLowerCase();
  if (ql.includes(owner + '/' + repo)) return 220;
  let best = 0;
  for (const raw of (s.match(/[A-Za-z][A-Za-z0-9._-]{2,}/g) || [])) {
    const id = raw.toLowerCase();
    if (id === 'github' || id === 'https' || id === 'latest' || id === 'version' || id === 'release') continue;
    if (repo === id) { best = Math.max(best, 200); continue; }
    // llama.cpp ↔ llama：仓库名去掉后缀后与问题里的标识一致
    const stripped = repo.replace(/\.(cpp|cc|py|js|ts|go|rs|git)$/i, '');
    if (stripped.length >= 3 && (stripped === id || id === repo + '.cpp')) { best = Math.max(best, 150); continue; }
    // “名字里只是带一段”的只给小分，避免 ik_llama.cpp 压过 llama.cpp 本体
    if (repo.includes(id) && id.length >= 5) best = Math.max(best, 20);
  }
  return best;
}


async function search(question, opts) {
  const source = (opts && (opts.source || opts.engine)) || 'bing';
  const raw = String(question || '').trim();
  const q = normalizeQuery(raw);
  const items = await searchSource(source, q, 1, Object.assign({}, opts || {}, { renderPage: rendererOf(opts) }));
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
  // 发布页（/releases、/releases/tag/xxx）本身标题里就带着版本号和发布说明，
  // 再去抓 README 只会把 cmake 编译命令行塞进「关键摘录」，把 v1.2.0 这种答案淹掉。
  if (/\/releases(\/|$)/i.test(String(it.url || ''))) return null;
  const asksVersion = /版本|version|release|tag|最新|latest/i.test(String(question || ''));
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
        if (!t.file && !asksVersion) {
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
        // 因此把与问题最相关的行提到最前面。问版本号时只找版本文本——以前无论问什么都按
        // “编译/构建/CMake/Windows”挑行，结果问“最新版本是多少”拿到一堆 cmake 命令，版本号反被淹没。
        const hint = asksVersion
          ? /version|release|tag|v\d+\.\d+|版本|发布|更新|changelog/i
          : /build|compiler|cmake|msvc|mingw|visual studio|toolchain|windows|install|dependenc|require|编译|构建|依赖|工具链|编译器|安装/i;
        const wanted = /windows|msvc|mingw|visual studio|compiler|编译|编译器/i.test(String(question || ''));
        const digestLines = String(docsText || body).split('\n').map((s, i) => {
          const line = s.replace(/^[#>*\-\s]+/, '').trim();
          if (line.length < 8 || line.length > 240 || !hint.test(line)) return null;
          // README 顶部的版本徽章只是 shields.io 图片，写的是 "v/release/xxx"，会让模型以为这就是版本号。
          if (asksVersion && /\[!\[|img\.shields\.io|badge/i.test(line)) return null;
          let score = 0;
          if (/windows|msvc|mingw|visual studio/i.test(line)) score += wanted ? 30 : 12;
          if (/compiler|toolchain|编译器|工具链/i.test(line)) score += 10;
          if (/cmake|ninja|build tools/i.test(line)) score += 6;
          if (/install|安装|依赖|dependenc/i.test(line)) score += 3;
          return { line, i, score };
        }).filter(Boolean).sort((a, b) => (b.score - a.score) || (a.i - b.i));
        const digestCap = capOf(settings, 'researchDigestLines');
        const digestUniq = [...new Set(digestLines.map(x => x.line))];
        const digestText = (digestCap > 0 ? digestUniq.slice(0, digestCap) : digestUniq).map(s => '- ' + s).join('\n');
        const digest = capText(digestText, capOf(settings, 'researchDigestChars'));
        if (digest) text = '【关键摘录】\n' + digest + '\n\n' + text;
        if (docsText) text += capText(docsText, capOf(settings, 'researchDocsChars'));
        const out = { text, pageTitle: t.owner + '/' + t.repo + (t.file ? ' · ' + t.file : ' · README') };
        GH_EVIDENCE_CACHE.set(key, out);
        return out;
      }
    } catch (e) { lastErr = e; }
  }
  if (lastErr) throw lastErr;
  return null;
}

async function officialDocsItems(q, gathered, fetchText, blacklist, settings) {
  if (!fetchText) return [];
  const s = String(q || '');
  // 只有“官方文档/API/文档/手册”这类问题才探测 docs 站；普通资讯研究不额外打站点。
  if (!/official\s*(docs?|documentation)?|documentation|api\s*(docs?|reference)?|文档|官方|手册|接口说明|开发者指南/i.test(s)) return [];
  const farms = /^(baidu|so|qq|360|zhihu|csdn|jianshu|xiaohongshu|weibo|toutiao|douban|bilibili|sogou|sm|163|sina|cnblogs|51cto|runoob|w3schools|aiproducthub|moriapi|dwo|10100)\./i;
  const ents = queryEntities(s);
  // 常见项目官方文档并不是 docs.<域名> 这种写法，靠猜路径命中率很低。
  // 这里给高频项目留固定入口；命中后仍然要真抓取、校验正文，不是直接采信。
  const SEEDS = [
    [/node(?:\.?js)?/i, ['https://nodejs.org/api/', 'https://nodejs.org/docs/latest/api/']],
    [/python/i, ['https://docs.python.org/3/']],
    [/typescript/i, ['https://www.typescriptlang.org/docs/']],
    [/react/i, ['https://react.dev/reference/react']],
    [/vue/i, ['https://vuejs.org/guide/introduction']],
    [/electron/i, ['https://www.electronjs.org/docs/latest/']],
    [/docker/i, ['https://docs.docker.com/']],
    [/git\b/i, ['https://git-scm.com/docs']],
    [/golang|\bgo\b/i, ['https://go.dev/doc/']],
    [/rust/i, ['https://doc.rust-lang.org/book/']],
    [/postgres/i, ['https://www.postgresql.org/docs/']],
    [/mysql/i, ['https://dev.mysql.com/doc/']],
    [/redis/i, ['https://redis.io/docs/latest/']],
    [/nginx/i, ['https://nginx.org/en/docs/']],
    [/kubernetes|k8s/i, ['https://kubernetes.io/docs/home/']],
  ];
  const roots = [];
  const onwardCap = capOf(settings, 'researchCandidates');
  const seedList = onwardCap > 0 ? gathered.slice(0, onwardCap) : gathered;
  for (const it of seedList) {
    const h = hostOf(it.url);
    if (!h || farms.test(h) || h.startsWith('docs.')) continue;
    const parts = h.split('.');
    if (parts.length < 2) continue;
    const root = parts.slice(-2).join('.');
    // 只探测“根域主标签与问题实体同名/包含实体”的站点；aiproducthub.cn 这种第三方站即使标题提到实体，也不能冒充官方文档。
    const rootLabel = root.split('.')[0].toLowerCase();
    if (ents.length && !ents.some(e => rootLabel.includes(e) || e.includes(rootLabel))) continue;
    if (!roots.includes(root)) roots.push(root);
    const rootCap = capOf(settings, 'researchOfficialRoots') || 3;
    if (roots.length >= rootCap) break;
  }
  const tries = [];
  for (const [re, urls] of SEEDS) {
    if (re.test(s)) { for (const u of urls) if (!tries.includes(u)) tries.push(u); break; }
  }
  const PATHS = ['/docs', '/api', '/documentation', '/manual', '/reference', '/guide', '/docs/api', '/zh/docs', '/developers', '/doc'];
  for (const root of roots) {
    const cands = ['https://docs.' + root, 'https://' + root];
    for (const base of cands) {
      for (const p of PATHS) {
        const u = base.replace(/\/$/, '') + p;
        if (!tries.includes(u)) tries.push(u);
      }
    }
  }
  const hit = [];
  const tryCap = capOf(settings, 'researchTries');
  const queue = tryCap > 0 ? tries.slice(0, tryCap) : tries;
  await Promise.all(queue.map(async (url) => {
    if (hit.length >= 2) return;
    if (blacklisted(url, blacklist)) return;
    try {
      const html = await fetchText(url, 14000);
      const x = extractText(html, url);
      if (!x.title || x.text.length < 800) return;
      if (!/api|document|docs|reference|guide|文档|接口|指南|帮助中心|help center/i.test((x.title + ' ' + x.text).slice(0, 6000))) return;
      if (hit.some(h => h.url === url)) return;
      hit.push({
        title: x.title, url, snippet: x.text.slice(0, 400),
        source: 'official-docs', official: true, points: 100,
      });
    } catch (_) {}
  }));
  return hit.slice(0, 2);
}


async function rerankItems(items, q, settings) {
  let url = String((settings && settings.rerankUrl) || '').trim();
  // 设置页对“外部地址”写的是“留空用本地模型”，但原来留空就整段跳过重排，
  // 等于“用本地模型”这件事根本没发生，检索结果只能靠规则打分排序。
  // 这里补上本地兜底：留空但配了本地重排模型时，直接打本地重排服务的标准接口。
  if (!url && settings && settings.rerankModel) {
    const port = Number(settings.rerankPort) > 0 ? Number(settings.rerankPort) : 18090;
    url = 'http://127.0.0.1:' + port + '/v1/rerank';
  }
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

// 来源口径（纯函数，便于直接验证）：
// - preferPrimary（默认）：只要筛出两条以上正规来源，就不让内容农场/社区转述站混进证据清单；
//   不足两条时把它们补回来，免得"只有社区那篇讲得清"的问题被清成空手。
// - any（不限来源）：一条也不剔，保持原打分顺序，社区文章按分数自然混排。
// 无论哪种口径，用户点名要官方出处时，第三方转述站一律排在官方页面之后，并留一条说明。
function rankSourcePool(items, q, settings) {
  const list = Array.isArray(items) ? items : [];
  const queryLower = String(q || '').toLowerCase();
  const mode = String((settings && settings.researchSourceMode) || 'preferPrimary') === 'any' ? 'any' : 'preferPrimary';
  const anySource = mode === 'any';
  // 一手优先时，站内直出的社区结果也算转述站：正规来源够两条就不让它们进证据清单；
  // 不够两条会走下面的补回逻辑，避免“只有社区有答案”的问题被清成空手。
  // 用户自己点名要这个站（“CSDN 上那篇”）时一律保留。
  const namedSite = /csdn|zhihu|jianshu|cnblogs|51cto|runoob|juejin|segmentfault/.test(queryLower);
  const notFarm = it => !isContentFarm(it.url) || namedSite;
  const cleanOfFarms = anySource ? list : list.filter(notFarm);
  const issues = [];
  let pool;
  if (anySource) {
    // 不限来源：一条也不剔，保持原有打分顺序。之前把转述站统一挪到最后，
    // 结果它们被后面的候选条数上限切掉，反而比一手优先拿得更少（真实联网复现过）。
    pool = list.slice();
  } else {
    pool = cleanOfFarms.length >= 2
      ? cleanOfFarms
      : (list.length ? cleanOfFarms.concat(list.filter(it => cleanOfFarms.indexOf(it) < 0)) : list);
  }
  const wantsOfficial = /官网|官方|一手|第一手|原始资料|权威|official/i.test(String(q || ''));
  if (wantsOfficial && pool.length) {
    // 用户点名要官方出处：官网/一手站排前面，导购与资讯门户排后面，不能混着当官方。
    const officialish = pool.filter(it => !isThirdParty(it.url));
    if (officialish.length && officialish.length < pool.length) pool = officialish.concat(pool.filter(it => isThirdParty(it.url)));
    if (!officialish.length) issues.push('用户要官方出处，但本轮只有第三方转述站（导购/资讯/问答类），没有官方页面');
  }
  if (!anySource && !cleanOfFarms.length && list.length) issues.push('只找到二手转述站（CSDN/知乎/百科等），没有可当作一手来源的页面');
  return { pool, issues, mode, anySource, cleanCount: cleanOfFarms.length, farmCount: pool.filter(it => isContentFarm(it.url)).length };
}

async function collect(question, opts) {
  const rawQuestion = String(question || '').trim();
  const q = normalizeQuery(rawQuestion);
  const settings = opts.settings || {};
  // 显式传空数组＝这一轮不要网页通道（事实直答只走实时接口）。
  // 以前空数组会被当成“没传”，回落到默认搜索引擎，于是问“今天几号”也会抓回一堆黄历网页。
  const configured = (Array.isArray(opts.sources)
    ? opts.sources
    : (settings.searchSources && settings.searchSources.length ? settings.searchSources : DEFAULT_SOURCES))
    .filter(s => ALL_SOURCES.includes(s));
  let sources = configured.filter(s => sourceAllowedForQuery(s, q, opts));
  if (!sources.length) sources = configured;
  // 问项目/仓库/版本时，即使设置里只勾了网页搜索，也补上 GitHub API 通道。
  // 网页搜索问“llama.cpp 最新版本”，回来的是镜像站、教程和“GitHub 中文社区”，
  // 一手仓库与 Release 只有 API 给得准；设置里显式关掉 githubSearch 时不补。
  if (settings.githubSearch !== false && !sources.includes('github')
    && /github|repo|仓库|项目|开源|release|版本|发布|更新|llama|gguf|sdk|框架/i.test(q)) {
    sources = sources.concat(['github']);
  }
  if (opts.financeOnly) sources = [];
  // SearXNG 配了地址且被选中时优先走它，避免同一问题重复打 Bing/360/DDG；它失败再回退。
  const searxngReady = sources.includes('searxng') && String(settings.searxngUrl || '').trim();
  if (!searxngReady) sources = sources.filter(s => s !== 'searxng');
  if (searxngReady) sources = sources.filter(s => !['bing', 'so', 'ddg'].includes(s));
  // 中文问句要有一条能真出结果的通道：设置里勾了 360 时，只要程序能开窗口渲染，
  // 360 这条通道就自动走手机版真渲染（静态抓取对中文问句给不出对口结果）。
  // 用户没勾 360 就不硬塞——这是用户自己的选择，不该被代码覆盖。
  const pages = Math.max(1, Number(opts.pages || settings.searchPages) || 2);
  const maxPages = Math.max(1, Number(opts.maxPages) || 6);
  // 预算 0 表示不限制（用户明确选“不截断”时不再兜底成固定值）；没传或负数才用默认。
  const budgetRaw = Number(opts.budget);
  const budget = Number.isFinite(budgetRaw) ? (budgetRaw > 0 ? budgetRaw : 0) : 180000;
  const blacklist = opts.siteBlacklist || settings.siteBlacklist || [];
  const ledger = { query: q, startedAt: new Date().toISOString(), sources: {}, items: [], issues: [] };
  if (!q) return { engine: settings.searchEngine || 'bing', query: '', sources: [], items: [], ledger, issues: [] };

  const tasks = [];
  if (!opts.financeOnly) for (const source of sources) {
    for (let page = 1; page <= pages; page++) {
      const t0 = Date.now();
      tasks.push(searchSource(source, q, page, { fetchText: opts.fetchText, settings, renderPage: rendererOf(opts) }).then(list => {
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
  const [lists, finance, weather, news] = await Promise.all([
    Promise.all(tasks),
    financeItems(q, opts.fetchText),
    weatherItems(q, opts.fetchText),
    newsItems(q, opts.fetchText),
  ]);
  const apiItems = (finance || []).concat(weather || []).concat(news || []);
  let webLists = lists.flat();
  // SearXNG 返回 0 条或报错时回退到常规引擎，避免一个本地实例故障让整轮研究空手而归。
  if (searxngReady && !webLists.length && !opts.financeOnly) {
    const fallback = ['bing', 'ddg'];
    const fb = await Promise.all(fallback.map(async s => {
      try {
        const list = await searchSource(s, q, 1, { fetchText: opts.fetchText, settings, renderPage: rendererOf(opts) });
        ledger.sources[s] = ledger.sources[s] || { ok: true, count: 0, ms: 0, error: '' };
        ledger.sources[s].ok = true; ledger.sources[s].count += list.length;
        ledger.issues.push('SearXNG 无结果，已回退 ' + SOURCE_NAMES[s]);
        return list.map((it, i) => Object.assign(cleanItem(it), { source: s, page: 1, rank: i }));
      } catch (_) { return []; }
    }));
    webLists = fb.flat();
  }
  let gathered = dedupe((apiItems || []).concat(webLists)
    .filter(it => it && it.title && it.url && !isPrivateHost(hostOf(it.url)) && !blacklisted(it.url, blacklist) && !junkTitle(it.title, q) && !noisyTitle(it.title) && !placeholderPage(it.title, it.url)));
  // 问新闻/热搜/资讯时，频道首页与聚合页不是“今天的新闻”，先剔掉；
  // 一条真实条目都没有时才保留它们，并在台账里写明“只有频道页”，不让模型拿频道页冒充当天报道。
  if (/新闻|热搜|头条|资讯|快讯|时事|动态/i.test(q)) {
    const real = gathered.filter(it => !isChannelPage(it));
    if (real.length && real.length < gathered.length) {
      ledger.issues.push('已剔除 ' + (gathered.length - real.length) + ' 条新闻频道首页/聚合页（不是单条报道）');
      gathered = real;
    } else if (!real.length && gathered.length) {
      ledger.issues.push('本轮只有频道首页/聚合页，没有单条新闻条目');
    }
  }
  // RSS 已经拿到今天的真实条目时，网页搜索回来的旧闻必须让位：
  // 否则“今天有什么科技新闻”里会混进几个月前的稿子，用户一眼就看穿这是在糊弄。
  if (gathered.some(it => it.source === 'news-rss')) {
    const bjNow = new Date(Date.now() + 8 * 3600 * 1000);
    const day = (back) => new Date(bjNow.getTime() - back * 86400000).toISOString().slice(0, 10);
    const floor = day(1); // 今天和昨天都算“新”，再早的一律不要
    const kept = gathered.filter(it => {
      if (it.source === 'news-rss') return true;
      const m = String(it.snippet || '').match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
      if (!m) return false; // 新闻场景下，连发布日期都拿不出来的网页结果不可信
      const d = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
      return d >= floor;
    });
    if (kept.length < gathered.length) {
      ledger.issues.push('已剔除 ' + (gathered.length - kept.length) + ' 条过期旧闻（RSS 有当天报道时不留旧稿）');
      gathered = kept;
    }
  }
  // 通道级体检：某个通道返回的几乎全是无关内容（被反爬、被污染、检索词被曲解），
  // 那这一整批都不可信，整批弃用，免得把垃圾证据混进答案。
  // 曾经试过“降级保留、标注待核对”，实测代价太大：问量化格式，来源里挂了一条
  // 《电梯维护保养规则》，模型只能承认“检索到的资料是电梯和农业”，比说没查到更糟。
  // 现在靠 CSDN / 掘金 两条站内接口兜底，弃用垃圾不会再导致整轮空手。
  try {
    const bySource = {};
    for (const it of gathered) { const k = String(it.source || '?'); (bySource[k] = bySource[k] || []).push(it); }
    const sick = [];
    for (const k of Object.keys(bySource)) {
      const list = bySource[k];
      // RSS 新闻通道的标题就是事件本身的名字，不含查询词是正常的，不能按重合度整批判死。
      // 实时接口（汇率/天气/金价）的标题是“USD 兑 CNY 汇率”这种，同样不含问句里的中文词。
      if (k === 'news-rss' || k === 'api') continue;
      // 以前要求 5 条以上才检查，结果“只回来一条 ip 查询页”这种漏网照样被当资料喂给模型。
      // 一条也要过检：整批都不沾边就丢掉，宁可说没查到。
      if (!list.length) continue;
      // 只有整批都不沾边才弃用。以前是 80% 就算“污染”，可中文短查询（“科技新闻”这类）
      // 返回的门户首页标题本来就不含这两个字，会被误判成整批无关，把整轮结果清空。
      const off = list.filter(it => offTopic(it, q)).length;
      if (off >= list.length) sick.push(k);
    }
    if (sick.length) {
      ledger.issues.push('通道回来的内容与问题对不上，已整批剔除：' + sick.join('、'));
      gathered = gathered.filter(it => !sick.includes(String(it.source || '?')));
    }
  } catch (_) {}
  // 搜索页常把“官方文档”挤到第二页或被 SEO 站占满；对明确的 API/文档问题直接探测 docs 站，
  // 并把它作为高权威来源加入候选。找不到就跳过，不影响原有结果。
  const officialDocs = await officialDocsItems(q, gathered, opts.fetchText, blacklist, settings);
  // 跑题过滤：检索通道会混进跟问题毫无关系的站点（查显存估算却回卸载工具、甚至无关的长标题页面）。
  // 先按“命中两个词”严筛；严筛剩得太少就放宽到“命中一个词”，只剔除完全不沾边的结果，避免整轮空手。
  let pool = gathered.concat(officialDocs);
  // 产品首页混进来源：标题写“某某入口/官网/登录”，网址只有根路径。这类页没有正文可引用。
  try {
    if (pool.length) {
      const clean = pool.filter(it => !isNavPage(it, q));
      if (clean.length < pool.length) {
        ledger.issues.push('已剔除导航与入口页 ' + (pool.length - clean.length) + ' 条');
        pool = clean;
      }
    }
  } catch (_) {}
  // 广告与黑产站：搜索页偶尔会把“机场推荐/加速器/博彩”这类推广塞进结果。
  // 它们的标题往往也带“网络加速”“2026年”等词，靠相关度筛不掉，只能按词面挡。
  // 用户自己在问这些词时不挡，否则会把正常问题（比如“VPN 怎么配”）也一起毙掉。
  try {
    const SPAM_RE = /机场推荐|机场节点|机场订阅|翻墙|科学上网|梯子|加速器|vpn|专线|博彩|时时彩|棋牌|荷官|包网|成人片|约炮/i;
    if (!SPAM_RE.test(String(q || '')) && pool.length) {
      const clean = pool.filter(it => !SPAM_RE.test(String((it && it.title) || '')));
      if (clean.length < pool.length) {
        ledger.issues.push('已剔除推广与黑产结果 ' + (pool.length - clean.length) + ' 条');
        pool = clean;
      }
    }
  } catch (_) {}
  try {
    if (pool.length >= 2) {
      const strict = pool.filter(it => (it && it.official) || !offTopic(it, q));
      const loose = pool.filter(it => (it && it.official) || !offTopic(it, q, 1));
      const picked = strict.length >= 2 ? strict : (loose.length ? loose : pool);
      if (picked.length && picked.length < pool.length) {
        ledger.issues.push('已剔除跑题结果 ' + (pool.length - picked.length) + ' 条');
        pool = picked;
      }
    }
  } catch (_) {}
  const scoredAll = dedupe(pool).map(it => Object.assign(it, { score: scoreItem(it, it.rank || 0, settings, q, rawQuestion) }))
    .sort((a, b) => b.score - a.score);
  // 候选条数由设置决定：0 表示不截断，把过滤后的全部候选交给重排与截取环节。
  const candCap = Number(settings.researchCandidates);
  const scored = Number.isFinite(candCap) && candCap > 0 ? scoredAll.slice(0, Math.floor(candCap)) : scoredAll;
  // 文档类问题里，标题/URL/摘要都不含问题实体的结果（例如查 OpenAlex 却返回飞书开放平台）直接剔除；没有实体可判时保持原样。
  const docsQuery = /api|documentation|docs?|官方|文档|手册|接口说明|开发者指南/i.test(q);
  const entityFiltered = docsQuery ? scored.filter(it => hasPrimaryEntity(it, q)) : scored;
  // 抓取页数和最终入选条数是两件事：以前 finalItems 被 maxPages 截断，maxResults=10 也只能拿到 5 条。
  const maxResults = Math.max(1, Number(opts.maxResults) || Math.max(maxPages, Number(settings.searchMaxPages) || 8));
  // 内容农场降权不够：只要还有足够正规来源，就不让 CSDN/聚合站/问答站混进证据清单。
  // 用户明确要搜某个站点时（如“CSDN 上的某篇文章”）保留。
  // 例外：CSDN / 掘金 是站内搜索接口直接给出的结果，它们的标题本来就是这一类；
  // 一律当农场剔掉等于把这两条唯一稳定的中文通道废掉。保留但排在正规来源后面。
  // 来源口径：默认一手优先；用户选“不限来源”时不剔除转述站，只把它们排在正规来源后面。
  // 这段抽成 rankSourcePool，好让测试直接调它，不必造一整套假搜索链路。
  const poolResult = rankSourcePool(entityFiltered, q, settings);
  if (poolResult.issues.length) for (const issue of poolResult.issues) ledger.issues.push(issue);
  const ranked = poolResult.pool;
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
      // 搜索页大多不给发布时间，正文页通常带。抓到就补上，资料块才能标明“这条是多久以前的”。
      if (!String(it.createdAt || '').trim()) {
        const pd = pageDate.extract(html, it.url);
        if (pd && pd.date) { it.createdAt = pd.date; it.dateKind = pd.kind; it.dateFrom = pd.source; }
      }
      // 靠脚本渲染的页面，静态取回来只有半空壳子。开关打开时再走一遍无头浏览器。
      if (String(text || '').replace(/\s+/g, '').length < renderFetch.minChars(settings)) {
        const rr = await renderFetch.rescue(it.url, text, { settings });
        if (rr && rr.ok && rr.text) {
          ledger.issues.push('静态正文只有 ' + (rr.from || 0) + ' 字，已用无头浏览器补回 ' + rr.to + ' 字：' + host);
          text = rr.text;
        } else if (rr && !rr.ok && !rr.skipped) {
          ledger.issues.push('无头浏览器兜底失败（' + host + '）：' + (rr.error || '未知原因'));
        }
      }
    } catch (err) {
      ledger.issues.push('抓取失败：' + host + '（' + err.message + '）');
      const rr = await renderFetch.rescue(it.url, text, { settings }).catch(() => null);
      if (rr && rr.ok && rr.text) {
        ledger.issues.push('直接抓取失败，已改用无头浏览器取回正文：' + host);
        text = rr.text;
      }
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
  // 但一条既抓不到正文、又没有搜索摘要的结果等于没有证据，留着只会诱导模型凭记忆编造，直接剔除。
  const usable = items.filter(x => (x.text && String(x.text).trim()) || (x.snippet && String(x.snippet).trim()) || x.official);
  if (!usable.length && items.length) ledger.issues.push('本轮 ' + items.length + ' 条结果都没抓到正文和摘要，不能当成证据使用');
  let finalItems = pickDiverse(usable.sort((a, b) => b.score - a.score), maxResults, perSourceCap);
  // 最后一道闸：留下的条目跟问题一个两字词都不沾，说明通道被污染了（问爬山回来“QQ爱歌词”）。
  // 这种情况全丢掉，让模型直接说没查到，比拿一条毫不相干的页面硬答强。
  // 官方/实时/RSS 来源不受这条约束——它们的价值不在标题里有没有查询词。
  try {
    const cn = String(q).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
    // “今天/什么/怎样”这类填充词几乎每篇文章都有，拿它们当相关证据等于没判。
    const filler = /^(今天|昨天|明天|后天|现在|目前|最新|最近|什么|怎么|如何|哪些|哪个|多少|哪里|适合|推荐|可以|一下|比较|好一|是不|不是|有什|么样)$/;
    const grams = new Set();
    for (let i = 0; i + 2 <= cn.length; i++) {
      const g = cn.slice(i, i + 2);
      if (!filler.test(g)) grams.add(g);
    }
    if (grams.size >= 2 && finalItems.length) {
      const keep = finalItems.filter(x => {
        // 实时接口（汇率/天气/金价）和 RSS 新闻的标题是数据本身，本来就不该含查询词。
        if (x.official || String(x.source) === 'api' || /^(news-rss|github|github-release)$/.test(String(x.source))) return true;
        const t = String(x.title || '') + String(x.text || '') + String(x.snippet || '');
        for (const g of grams) if (t.includes(g)) return true;
        return false;
      });
      if (keep.length < finalItems.length) {
        ledger.issues.push('已剔除 ' + (finalItems.length - keep.length) + ' 条与问题完全无关的结果');
        finalItems = keep;
      }
    }
  } catch (_) {}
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
      const list = await searchSource(source, q, 1, Object.assign({}, opts, { renderPage: rendererOf(opts) }));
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
    const snippet = clipText(it.snippet || '', maxChars);
    const body = String(it.text || '').slice(0, maxChars);
    const title = clipText(it.title, 180);
    const srcTag = isContentFarm(it.url) ? '（转述站，不是官网）' : (isThirdParty(it.url) ? '（第三方转述，不是官方）' : '');
    // 日期必须进资料块。以前资料块只有标题、网址、来源，模型看不到任何时间线索，
    // 于是把三年前的旧闻写成“今年三月”。没有日期就明写未知，禁止默认为新。
    const dateInfo = it.createdAt
      ? `${it.dateKind === 'modified' ? '最后修改' : '发布'}：${it.createdAt}（${pageDate.humanAge(it.createdAt)}）`
      : '发布时间：未知（页面没有标注，不得当作今天的资料）';
    let part = `[${i + 1}] ${title}\n${it.url}\n来源：${SOURCE_NAMES[it.source] || it.source}${srcTag}\n${dateInfo}\n${snippet}${body && body !== snippet ? '\n' + body : ''}`.trim();
    let n = Buffer.byteLength(part, 'utf8');
    if (!parts.length && n > maxBytes) { part = part.slice(0, maxBytes); n = Buffer.byteLength(part, 'utf8'); }
    if (!parts.length || bytes + n <= maxBytes) { parts.push(part); bytes += n; }
  }
  return parts.join('\n\n');
}

// —— 链接真实性 ——
// 模型最容易“看起来有出处”的地方就是自己拼一个官网地址：路径看着像真的，点开是 404。
// 这里只承认本轮真的抓取过的站点（同注册域即可，允许从文章页换成同站首页）。
const CC_SECOND = new Set(['com', 'net', 'org', 'edu', 'gov', 'co', 'ac', 'ne', 'or', 'go', 'in']);
function registrable(host) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  if (!h) return '';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return h;
  const parts = h.split('.');
  if (parts.length <= 2) return h;
  const last = parts[parts.length - 1];
  const second = parts[parts.length - 2];
  const isCcTld = last.length === 2 && CC_SECOND.has(second);
  return isCcTld ? parts.slice(-3).join('.') : parts.slice(-2).join('.');
}
function sameSite(a, b) {
  const ra = registrable(hostOf(a));
  const rb = registrable(hostOf(b));
  return !!ra && ra === rb;
}
function extractUrls(text) {
  const raw = String(text || '').match(/https?:\/\/[^\s)<>\]"'，。；：、）】」』]+/g) || [];
  return Array.from(new Set(raw.map(u => u.replace(/[.,;:]+$/, '').replace(/[，。；]$/, ''))));
}
// 答案里梁到本轮没抓过的站点，一律视为“无法核实”，返回给上层去替换/剔除。
function unverifiedLinks(answer, items, localItems) {
  const known = (items || []).concat(localItems || []).map(it => String((it && it.url) || '')).filter(Boolean);
  return extractUrls(answer).filter(u => !known.some(k => u === k || sameSite(u, k)));
}
// 把未核实链接从正文里拿掉（换成简短占位），并把本轮真实可打开的来源补在末尾。
function sanitizeLinks(answer, items, localItems) {
  const known = (items || []).concat(localItems || []).map(it => String((it && it.url) || '')).filter(Boolean);
  const okUrl = u => !!u && known.some(k => u === k || sameSite(u, k));
  let text = String(answer || '');
  const removed = [];
  const mark = u => { if (u && !removed.includes(u)) removed.push(u); };
  // 先处理 Markdown 链接：[说明](地址)，只换地址、保留可读文字，避免渲染出“[](空)”这种残句。
  text = text.replace(/\[([^\]\n]*)\]\((https?:\/\/[^)\s]+)\)/g, (m, label, url) => {
    if (okUrl(url)) return m;
    mark(url);
    const shown = /^https?:\/\//i.test(String(label || '').trim()) || !String(label || '').trim() ? '链接' : String(label).trim();
    return shown + '（未核实链接已省略）';
  });
  // 再处理正文里的裸网址。
  for (const u of extractUrls(text)) {
    if (okUrl(u)) continue;
    text = text.split(u).join('（未核实链接已省略）');
    mark(u);
  }
  if (removed.length) {
    const shown = (items || []).concat(localItems || [])
      .map((it, i) => ({ title: (it && it.title) || '', url: (it && it.url) || '', n: i + 1 }))
      .filter(x => x.url).slice(0, 6);
    text += '\n\n【链接核验：本轮没有抓到 ' + removed.length + ' 条链接的原文，已从正文移除】';
    if (shown.length) {
      text += '\n本轮真实抓到的来源：\n' + shown.map(x => `[${x.n}] ${x.title || x.url}\n${x.url}`).join('\n');
    }
  }
  return { text, removed };
}

// 校验里哪些冲突必须让用户看见：只留“证据里查不到的日期和版本”，并且排除今天这个日期
// ——今天的时间是系统给的，正文写它不是编造。
function blockingConflicts(unsupported, now) {
  const d = now instanceof Date ? now : new Date();
  // 校验里哪些冲突必须让用户看见：只留“证据里查不到的日期和版本”。
  // 今天、昨天、明天都算系统时间范围内：跨时区、跨零点、昨晚发的新闻今天引用都会差一天，
  // 把这三种判成“编造”，只会在正常回答顶上挂一条红字吓人。
  const isNearToday = (item) => {
    const m = /日期\s*(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(String(item || ''));
    if (!m) return false;
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const today = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.abs(t.getTime() - today.getTime()) <= 36 * 3600 * 1000;
  };
  return (Array.isArray(unsupported) ? unsupported : []).filter(x => !isNearToday(x));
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
  // createdAt 一定要算进证据：资料块里本来就写着“发布：2026-10-15”，
  // 模型照抄这行不算编造；漏掉它就变成红字误报（2026-12-25 用户当场质疑过）。
  const evidence = (items || []).concat(local).map(it => [it.title, it.snippet, it.text, it.url, it.createdAt].filter(Boolean).join(' ')).join('\n');
  const unsupported = [];
  // 只检查真正的“版本号”：带 v/V/版本 前缀，或至少三段数字（如 28.0.0）。
  // 同时剥掉 Markdown 标题行，避免章节编号“2.1 / 2.2”被误当成版本号，造成整篇回答被判失败。
  const prose = text.replace(/^[ \t]{0,3}#{1,6}[ \t].*$/gm, '').replace(/^\s{0,3}(?:[-*+]|\d+[.)])[ \t]+(?=\S)/gm, m => m);
  const versions = Array.from(new Set((prose.match(/(?:^|[^0-9A-Za-z])(?:v|V|版本[ \t]?)[0-9]+(?:\.[0-9]+){1,3}(?![0-9A-Za-z])|(?:^|[^0-9A-Za-z.])[0-9]+(?:\.[0-9]+){2,3}(?![0-9A-Za-z.])/g) || [])
    .map(s => s.match(/[0-9]+(?:\.[0-9]+){1,3}/))
    .filter(Boolean)
    .map(m => m[0].replace(/\.$/, ''))));
  for (const v of versions) {
    // 本轮一点证据都没有（纯聊天/纯写作）时不做这个核对：拿“检索材料”去卡聊天里的版本号没有意义。
    if (!evidence) break;
    if (!v || versions.length > 20) continue;
    if (evidence.includes(v) || evidence.includes('v' + v) || evidence.includes('V' + v)) continue;
    unsupported.push('版本 ' + v);
  }
  // 日期允许中间带空格（“2024 年 3 月 5 日”），否则中文写法会整段漏检，编造的日期就溜过去了。
  const dates = Array.from(new Set((text.match(/(?:19|20)[0-9]{2}\s*[-/.年]\s*[01]?\d\s*[-/.月]\s*[0-3]?\d\s*日?/g) || [])
    .map(s => {
      const nums = s.match(/[0-9]+/g) || [];
      return nums.length >= 3 ? String(Number(nums[0])) + '-' + String(Number(nums[1])) + '-' + String(Number(nums[2])) : '';
    }).filter(Boolean)));
  for (const d of dates) {
    if (!evidence) break;
    if (!d || dates.length > 20) continue;
    const variants = [d, d.replace(/-/g, '/'), d.replace(/-/g, '年').replace(/-([0-9]*)$/, '月$1日'), d.replace(/-/g, '月') + '日'];
    if (variants.some(x => evidence.includes(x))) continue;
    // 证据里可能写成 2024-06-17，也可能写成 2024年6月17日；统一抽取数字序列比较。
    const digits = d.replace(/-/g, '');
    const flat = evidence.replace(/[^0-9]/g, ' ');
    if (flat.includes(' ' + digits + ' ') || evidence.replace(/[^0-9]/g, '').includes(digits)) continue;
    // 补零差异：回答里写“2025 年 8 月 20 日”，资料里写“2025-08-20”，上面几种写法都对不上，
    // 会凭空给用户一条“这个日期没有依据”的红字。这里按年月日三段的数值再比一次。
    const seg = d.split('-').map(Number);
    if (seg.length === 3 && seg.every(n => Number.isFinite(n))) {
      const re = new RegExp(seg[0] + '[^0-9]{0,3}0?' + seg[1] + '[^0-9]{0,3}0?' + seg[2] + '(?![0-9])');
      if (re.test(evidence)) continue;
    }
    unsupported.push('日期 ' + d);
  }
  if (unsupported.length) issues.push('证据未包含：' + unsupported.slice(0, 6).join('、'));

  // 链接必须是本轮真的抓到的站点；模型自己拼的官网地址在这里会被点名。
  const fabricated = unverifiedLinks(text, items, local);
  if (fabricated.length) issues.push('回答里出现本轮没有抓取过的站点链接（可能编造）：' + fabricated.slice(0, 5).join('、'));

  return {
    ok: !invalid.length && !invalidLocal.length && !unsupported.length && (!anyEvidence || (cited.length + localCited.length) > 0),
    cited, localCited, invalid, invalidLocal, emptyItems, emptyLocal, domains, overDomains, issues, unsupported, fabricated,
    checked: '只允许引用本轮实际抓取到的资料编号（网页 [n] / 本地 [Ln]）；版本号和完整日期必须能在证据正文中找到；答案里的链接必须是本轮抓过的站点',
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
  configure,
  normalizeQuery,
  search, searchUrl, collect, searchHealth, searchSource, sourceBlock, sourceAllowedForQuery,
  queryEntities, hasPrimaryEntity, isContentFarm, scoreItem, projectNameHits,
  stripHtml, extractText, decode, cleanUrl, canonicalUrl, hostOf, isPrivateHost, blacklisted,
  validateAnswer, appendLedger, blockingConflicts,
  registrable, sameSite, unverifiedLinks, sanitizeLinks, extractUrls,
  capOf, capText, officialDocsItems, rankSourcePool,
};

