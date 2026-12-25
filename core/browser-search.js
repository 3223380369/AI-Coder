'use strict';

// 百度真实渲染搜索。
//
// 为什么单独做一个通道：静态抓取这条路对百度已经不通了。
// 直接取网页源码，一千多 KB 里一个结果标题都抽不出来（页面是脚本拼出来的）；
// 必应 RSS 对中文长句又只认头两个字，问「本地大模型量化格式怎么选」回来一堆本地宝、本地百科。
// 而程序本身就是一个浏览器，用它的引擎把百度页面真渲染出来，结果既全又准，
// 标题、摘要、真实地址都能拿到。代价是慢（一次两秒左右），所以只在中文问题上用。

const { stripHtml, cleanUrl, queryTerms } = require('./research-text');

// 这段脚本在页面里跑，用 DOM 直接取，比在主进程里用正则刨 HTML 稳得多。
// 只取正文结果区，跳过广告块、相关搜索块、热榜块；标题只认 h3 里的链接。
const BAIDU_EXTRACT_SCRIPT = `(() => {
  const out = [];
  const seen = new Set();
  const noise = /大家还在搜|相关搜索|热搜|百度热搜|换一换|广告/;
  document.querySelectorAll('#content_left > div').forEach(el => {
    const cls = String(el.className || '');
    if (/result-op|ad-|left-block|ec_|vmp/.test(cls)) return;
    const a = el.querySelector('h3 a');
    if (!a) return;
    const title = String(a.innerText || a.textContent || '').replace(/\\s+/g, ' ').trim();
    const href = a.href || '';
    if (!title || !href || seen.has(href)) return;
    if (noise.test(title)) return;
    seen.add(href);
    const ab = el.querySelector('.c-abstract, [class*="content-right"], .c-span-last, .content-right_1THTn');
    let sn = String((ab && (ab.innerText || ab.textContent)) || el.innerText || '').replace(/\\s+/g, ' ').trim();
    sn = sn.replace(title, '').trim().slice(0, 220);
    if (noise.test(sn.slice(0, 12)) && sn.length < 30) return;
    out.push({ title: title, url: href, snippet: sn });
  });
  return out.slice(0, 12);
})()`;

function baiduUrl(q, page) {
  const p = Math.max(1, Number(page) || 1);
  const pn = (p - 1) * 10;
  return 'https://www.baidu.com/s?ie=utf-8&wd=' + encodeURIComponent(String(q || ''))
    + (pn > 0 ? '&pn=' + pn : '');
}

// 百度的结果链接是 www.baidu.com/link?url=... 的跳转壳，点开才到真站。
// 引用里必须给真地址，否则用户点进去是一层跳板，也没法判断来源可信不可信。
async function resolveRealUrl(u, fetchText) {
  const s = String(u || '');
  if (!s) return '';
  if (!/baidu\.com\/link\?/i.test(s)) return cleanUrl(s);
  try {
    const r = await fetch(s, {
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' },
    });
    const loc = r.headers.get('location');
    if (loc && /^https?:\/\//i.test(loc) && !/baidu\.com\/link/i.test(loc)) return loc;
  } catch (_) {}
  return s;
}

// 把页面里抽出来的原始行整理成统一结构：去重、去空、补来源。
function normalizeRows(rows, q) {
  const list = Array.isArray(rows) ? rows : [];
  const terms = queryTerms(q);
  const out = [];
  const seen = new Set();
  for (const r of list) {
    const title = stripHtml(String((r && r.title) || '')).replace(/\s+/g, ' ').trim();
    const url = String((r && (r.real || r.url)) || '').trim();
    if (!title || !url || seen.has(url)) continue;
    if (terms.length && !terms.some(t => (title + ' ' + String(r.snippet || '')).toLowerCase().includes(t))) {
      // 一个词都不沾的，多半是页脚推荐或推广，不进候选
      continue;
    }
    seen.add(url);
    out.push({
      title,
      url,
      snippet: stripHtml(String((r && r.snippet) || '')).replace(/\s+/g, ' ').trim().slice(0, 240),
      publishedAt: String((r && r.publishedAt) || ''),
    });
  }
  return out;
}

// 渲染节流：同一个进程里连着打百度会被要验证码，两次之间至少隔一会儿。
let lastAt = 0;
const MIN_GAP_MS = 1500;
async function throttle() {
  const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastAt));
  if (wait) await new Promise(r => setTimeout(r, wait));
  lastAt = Date.now();
}

async function searchBaidu(q, page, opts) {
  const o = opts || {};
  if (typeof o.renderPage !== 'function') {
    throw new Error('百度通道需要程序自带的浏览器引擎，当前环境没有提供');
  }
  await throttle();
  const rows = await o.renderPage(baiduUrl(q, page), BAIDU_EXTRACT_SCRIPT, { timeoutMs: 20000, waitMs: 1200 });
  const list = Array.isArray(rows) ? rows : [];
  // 跳转壳还原成真地址：解析失败的保留原样，至少链接是通的
  for (const r of list) {
    if (r && r.url) r.real = await resolveRealUrl(r.url, o.fetchText);
  }
  return normalizeRows(list, q);
}

// 360 的电脑版搜索页对无痕浏览器直接给“访问异常页面”，换个 UA 也没用（实测两种都试过）。
// 手机版 m.so.com 不做这层拦截，结果和电脑版是同一份索引，中文问句答得比必应准得多。
// 它的每条结果都包在 .r-results 里，链接是 m.so.com/jump?u=<编码后的真地址>，
// 真地址就在 u 参数里，页面脚本直接解码，不用再发一次请求去问跳转目标。
const SO_EXTRACT_SCRIPT = `(() => {
  const out = [];
  const seen = new Set();
  const noise = /相关推荐|其他人还搜|其他人还在搜|大家都在搜|热搜|相关搜索|换一换|广告/;
  document.querySelectorAll('.r-results').forEach(el => {
    const cls = String(el.className || '');
    if (/rel-rec|mohe-cool|g-card/.test(cls)) return;
    const h3 = el.querySelector('h3');
    if (!h3) return;
    const a = h3.querySelector('a') || el.querySelector('a');
    if (!a) return;
    const title = String(h3.innerText || h3.textContent || '').replace(/\\s+/g, ' ').trim();
    if (!title || noise.test(title)) return;
    let href = a.href || '';
    let real = '';
    try {
      const u = new URL(href);
      if (/m\\.so\\.com$/.test(u.hostname) && /\\/jump/.test(u.pathname)) {
        real = u.searchParams.get('u') || '';
      }
    } catch (_) {}
    if (!real || !/^https?:/i.test(real)) real = href;
    if (!/^https?:/i.test(real)) return;
    if (seen.has(real)) return;
    seen.add(real);
    const body = String(el.innerText || el.textContent || '').replace(/\\s+/g, ' ');
    let sn = body.replace(title, '').replace(/^[\\s\\-|·:：]+/, '').trim().slice(0, 220);
    out.push({ title: title, url: real, real: real, snippet: sn });
  });
  return out.slice(0, 12);
})()`;

function soMobileUrl(q, page) {
  const p = Math.max(1, Number(page) || 1);
  // 手机版分页参数是 pn，步长 10，与电脑版一致
  return 'https://m.so.com/s?q=' + encodeURIComponent(String(q || '')) + (p > 1 ? '&pn=' + ((p - 1) * 10) : '');
}

async function searchSoMobile(q, page, opts) {
  const o = opts || {};
  if (typeof o.renderPage !== 'function') {
    throw new Error('360 手机版通道需要程序自带的浏览器引擎，当前环境没有提供');
  }
  await throttle();
  const rows = await o.renderPage(soMobileUrl(q, page), SO_EXTRACT_SCRIPT, { timeoutMs: 20000, waitMs: 1600 });
  return normalizeRows(Array.isArray(rows) ? rows : [], q);
}

module.exports = {
  searchBaidu, baiduUrl, searchSoMobile, soMobileUrl,
  normalizeRows, resolveRealUrl, BAIDU_EXTRACT_SCRIPT, SO_EXTRACT_SCRIPT,
};
