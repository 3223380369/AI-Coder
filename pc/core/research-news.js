'use strict';
// 新闻走 RSS 直取，不走网页搜索。
// 网页搜索对“今天的新闻”天生无能：它给回来的是频道首页和聚合页，永远“看起来最新”，
// 里面没有一条今天的报道；要么拿旧闻冒充今天，要么一条真实条目都没有。
// RSS 每条都带发布时间，能按时间筛，这才是“今天有什么科技新闻”该走的通道。

const FEEDS = [
  { id: 'ithome', name: 'IT之家', url: 'https://www.ithome.com/rss/', tech: true },
  { id: 'sspai', name: '少数派', url: 'https://sspai.com/feed', tech: true },
];

// 只有问“新闻/资讯/头条”时才走这条路，普通问答不碰。
const NEWS_INTENT = /新闻|资讯|头条|快讯|热点|时事|动态|发生了什么|最新消息|今日要闻/;
const NEWS_TECH = /科技|数码|手机|电脑|芯片|AI|人工智能|互联网|硬件|软件|IT|技术/;

function isNewsQuestion(q) {
  return NEWS_INTENT.test(String(q || ''));
}

function decodeXml(s) {
  return String(s || '')
    .replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function pickTag(xml, tag) {
  const m = String(xml || '').match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + tag + '>', 'i'));
  return m ? decodeXml(m[1]).trim() : '';
}

function stripTags(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
}

// 统一按北京时间算“今天”，避免 GMT 时间在晚上八点后跨日。
function bjDay(d) {
  const t = new Date(d.getTime() + 8 * 3600 * 1000);
  return t.toISOString().slice(0, 10);
}

function parseFeed(xml, feed) {
  const blocks = String(xml || '').match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  const out = [];
  for (const b of blocks) {
    const title = stripTags(pickTag(b, 'title'));
    const link = pickTag(b, 'link') || (String(b).match(/<link[^>]+href="([^"]+)"/) || [])[1] || '';
    const dateRaw = pickTag(b, 'pubDate') || pickTag(b, 'published') || pickTag(b, 'updated');
    const desc = stripTags(pickTag(b, 'description') || pickTag(b, 'summary') || pickTag(b, 'content'));
    if (!title || !link) continue;
    const at = dateRaw ? new Date(dateRaw) : null;
    if (!at || isNaN(at.getTime())) continue;
    out.push({ feed: feed.name, title, url: link, at, desc });
  }
  return out;
}

async function newsItems(q, fetchText) {
  const text = String(q || '');
  if (!isNewsQuestion(text)) return [];
  const wantTech = NEWS_TECH.test(text) || !/财经|体育|娱乐|军事|教育|房产|汽车/.test(text);
  const feeds = FEEDS.filter(f => (wantTech ? f.tech : true));
  const now = new Date();
  const today = bjDay(now);
  const get = async (url) => {
    if (fetchText) return await fetchText(url, 12000);
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/rss+xml,text/xml,*/*' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  };
  const results = await Promise.all(feeds.map(async f => {
    try { return parseFeed(await get(f.url), f); } catch (_) { return []; }
  }));
  const all = results.flat();
  // 只要今天的。RSS 里全是“最新”，但最新也可能是昨天半夜发的。
  // 注意不能在“今天只有一条”时就把昨天深夜的全丢掉：零点刚过那一会儿，
  // 今天的条目只有一两条，用户问“今天有什么科技新闻”其实想看的是最近这一波。
  // 所以先用今天+昨天的凑满，实在没有才退回全量。
  const yest = bjDay(new Date(now.getTime() - 86400000));
  const fresh = all.filter(x => { const d = bjDay(x.at); return d === today || d === yest; });
  const use = (fresh.length ? fresh : all).sort((a, b) => b.at - a.at).slice(0, 8);
  return use.map(x => {
    const hhmm = new Date(x.at.getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16);
    return {
      source: 'news-rss',
      page: 0,
      rank: 0,
      // RSS 条目直接来自编辑部，是正规新闻源。标题是事件本身的名字，
      // 不会包含“今天/科技/新闻”这些查询词，所以必须豁免关键词重合度判定，
      // 否则整批会被当成“与问题无关”清掉——那正是网页搜索给不出今天新闻的老毛病。
      official: true,
      title: x.title,
      url: x.url,
      snippet: `${today === bjDay(x.at) ? '今天 ' + hhmm : bjDay(x.at)}　${x.desc}`.slice(0, 400),
      text: `${x.title}\n发布时间：${bjDay(x.at)} ${hhmm}（北京时间）\n来源：${x.feed}\n${x.desc}`,
      publishedAt: x.at.toISOString(),
    };
  });
}

module.exports = { newsItems, isNewsQuestion, parseFeed, FEEDS };
