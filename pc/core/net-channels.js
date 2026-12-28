'use strict';

// 联网通道现状：把“搜索、正文、实时数据”三条链路，以及三处浏览器各走什么、
// 当前开没开、失败怎么兜底，集中成一份人话说明，供设置页展示。
// 这里只读设置与磁盘探测结果，不改任何东西。

const fs = require('fs');
const path = require('path');

const SOURCE_LABELS = {
  bing: '必应',
  so: '360 搜索',
  ddg: 'DuckDuckGo',
  hn: 'Hacker News',
  stackoverflow: 'Stack Overflow',
  github: 'GitHub',
  arxiv: 'arXiv',
  semantic: 'Semantic Scholar',
  openalex: 'OpenAlex',
  pubmed: 'PubMed',
  searxng: '本地元搜索',
};

function envOrEmpty(k) {
  return String(process.env[k] || '').trim();
}

function browserCandidates() {
  const roots = [envOrEmpty('PROGRAMFILES(X86)'), envOrEmpty('ProgramFiles'), envOrEmpty('PROGRAMFILES'), envOrEmpty('LOCALAPPDATA')].filter(Boolean);
  const list = [];
  for (const r of roots) {
    list.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    list.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  list.push('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
  list.push('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
  list.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  if (process.platform === 'darwin') {
    list.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    list.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  }
  return list;
}

// 返回 { path, name } 或空对象；name 只用于显示“用的是 Edge 还是 Chrome”
function findBrowser() {
  for (const p of browserCandidates()) {
    try {
      if (p && fs.existsSync(p)) {
        const name = /msedge/i.test(p) ? 'Edge' : (/chrome/i.test(p) ? 'Chrome' : path.basename(p));
        return { path: p, name };
      }
    } catch (_) {}
  }
  return {};
}

function searchLine(s) {
  const list = Array.isArray(s && s.searchSources) ? s.searchSources.filter(Boolean) : [];
  const searx = String((s && s.searxngUrl) || '').trim();
  // 本地元搜索要自己填地址才有用，没填就不算一路在用，避免把“勾了但没地址”说成可用。
  const usable = list.filter(k => (k === 'searxng' ? !!searx : true));
  const names = usable.map(k => SOURCE_LABELS[k] || k);
  const engine = SOURCE_LABELS[String((s && s.searchEngine) || 'bing')] || '必应';
  const parts = [];
  parts.push('启用 ' + (names.length ? names.length + ' 路（' + names.join('、') + '）' : '零路'));
  parts.push('默认引擎 ' + engine);
  if (list.indexOf('searxng') >= 0 && !searx) parts.push('本地元搜索已勾选但地址没填，实际不生效');
  else if (searx) parts.push('本地元搜索地址已填');
  if (s && s.searchRss) parts.push('开了订阅补量');
  parts.push('这几路是“已勾选启用”，真能不能出结果用上面的“检测检索通道”实测');
  return parts.join('；');
}

function bodyLines(s, container) {
  const c = container || {};
  const lines = [];
  lines.push('直接请求：固定开启，负责取网页正文，本机与内网地址会被拦下。');
  const enabled = !!(s && s.renderFetchEnabled === true);
  const minChars = Number(s && s.renderFetchMinChars) > 0 ? Number(s.renderFetchMinChars) : 600;
  const timeout = Number(s && s.renderFetchTimeoutSec) > 0 ? Number(s.renderFetchTimeoutSec) : 90;
  let state = enabled ? '已开启' : '已关闭';
  if (enabled) {
    if (c.error) state += '，但' + String(c.error).replace(/[。；]+$/, '') + '，实际渲染用不了';
    else if (c.present) state += '，容器镜像已就绪，可用';
    else state += '，镜像还没下载，第一次用到时会先拉取';
  }
  lines.push('兜底渲染：' + state + '；正文少于 ' + minChars + ' 字或抓取失败时才触发，最长等 ' + timeout + ' 秒，先走容器默认网络、失败再切宿主网络。');
  if (enabled && c.error) lines.push('提示：要有兜底渲染，得先装好 Docker 或给 Linux 子系统装一个发行版；不用的话把这个开关关掉更省心。');
  if (!enabled) lines.push('提示：兜底渲染关着时，需要脚本渲染的页面会只拿到很少正文，遇到“抓回来是空页”可先把这个开关打开。');
  return lines;
}

function browserLines(s, container, found) {
  const c = container || {};
  const lines = [];
  lines.push('程序内置浏览视图：界面里打开网页用，带广告拦截（当前' + ((s && s.adblock === false) ? '已关闭' : '已开启') + '），只负责看，不参与抓取。');
  const enabled = !!(s && s.renderFetchEnabled === true);
  if (!enabled) lines.push('容器里的轻量浏览器：开关已关，当前不工作；只做“把页面渲染出来交正文”，不能点击、不能翻页。');
  else if (c.error) lines.push('容器里的轻量浏览器：开关开着，但' + String(c.error).replace(/[。；]+$/, '') + '，现在调不起来；它只做“把页面渲染出来交正文”，不能点击、不能翻页。');
  else lines.push('容器里的轻量浏览器：可用，只做“把页面渲染出来交正文”，不能点击、不能翻页。');
  const b = found || {};
  if (b.name) lines.push('本机浏览器：找到 ' + b.name + '，可做网页截图与交互自测（点击、按键、滑动、读页面数值）；只有你点名要截图或自测时才会调用。');
  else lines.push('本机浏览器：没找到 Edge 或 Chrome，网页截图与交互自测不可用；装上其中一个即可。');
  return lines;
}

// container：renderFetch.status() 的返回，形如 { ok, present, image, enabled, error }
function describe(settings, container) {
  const s = settings || {};
  const found = findBrowser();
  const search = searchLine(s);
  const body = bodyLines(s, container);
  const browsers = browserLines(s, container, found);
  const live = '实时数据线：金价、汇率、天气直接走实时接口，不抓网页；这类问题不会因为网页过期而答错。';
  const text = [
    '一、搜索线（决定看哪几个网页）',
    '· ' + search,
    '',
    '二、正文线（决定网页内容怎么拿到）',
    ...body.map(x => '· ' + x),
    '',
    '三、实时数据线（不走网页）',
    '· ' + live,
    '',
    '四、三处浏览器各干什么',
    ...browsers.map(x => '· ' + x),
  ].join('\n');
  return {
    ok: true,
    search: { sources: (s.searchSources || []).slice(), engine: s.searchEngine || 'bing', searxng: s.searxngUrl || '', rss: !!s.searchRss },
    body: { fallbackEnabled: s.renderFetchEnabled === true, image: (container && container.image) || '', present: !!(container && container.present), minChars: Number(s.renderFetchMinChars) || 600, timeoutSec: Number(s.renderFetchTimeoutSec) || 90 },
    browser: found.name ? { name: found.name, path: found.path } : null,
    text,
  };
}

module.exports = { describe, findBrowser, browserCandidates };
