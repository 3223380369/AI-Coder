'use strict';

// 真渲染搜索通道（360 手机版）。
//
// 为什么需要它：静态抓取这条路对中文搜索引擎基本不通了。
// 直接取网页源码，一千多 KB 里一个结果标题都抽不出来（页面是脚本拼出来的）；
// 必应 RSS 对中文长句又只认头两个字，问「本地大模型量化格式怎么选」回来一堆本地宝、本地百科。
// 而程序本身就是一个浏览器，用它的引擎把搜索页真渲染出来，结果既全又准。
//
// 为什么是 360 手机版：m.so.com 的结果结构（.r-results + jump 跳转参数）比电脑版干净，
// 抽链接和摘要最省事。
// 但必须记清楚实测口径（2026-12 本机双 UA 抓 m.so.com 取证）：
// 360 是按访问来源/IP/行为拦的，不看 UA——手机版和电脑版都会返回“访问异常出错”，
// 所以这条通道能不能出结果取决于当下是否被拦，不能当成稳定主力；
// 页面上抽不到结果就是被拦了，要如实报“0 条”，不许拿旧结果凑数。
// 按用户要求，百度与搜狗都不再作为通道接进来。

const { stripHtml, queryTerms } = require('./research-text');

// 这段脚本在页面里跑，用 DOM 直接取，比在主进程里用正则刨 HTML 稳得多。
// 每条结果都在 .r-results 里，链接是 m.so.com/jump?u=<编码后的真地址>，
// 真地址就在 u 参数里，直接解码，不用再发一次请求问跳转目标。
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
  // 手机版分页参数是 pn，步长 10
  return 'https://m.so.com/s?q=' + encodeURIComponent(String(q || '')) + (p > 1 ? '&pn=' + ((p - 1) * 10) : '');
}

// 把页面里抽出来的原始行整理成统一结构：去重、去空、过滤一个词都不沾的推广位。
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

// 渲染节流：同一个进程里连着打搜索页容易被要验证码，两次之间至少隔一会儿。
let lastAt = 0;
const MIN_GAP_MS = 1500;
async function throttle() {
  const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastAt));
  if (wait) await new Promise(r => setTimeout(r, wait));
  lastAt = Date.now();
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

module.exports = { searchSoMobile, soMobileUrl, normalizeRows, SO_EXTRACT_SCRIPT };
