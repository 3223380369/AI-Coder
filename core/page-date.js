'use strict';

// 网页发布时间提取。
// 搜索引擎结果页大多不给时间，正文页通常带；没有时间，判断新旧就只能靠猜，
// 模型会把三年前的新闻当成今天的。这里按业内通行优先级取一个可信的发布日：
//   JSON-LD 的 datePublished → meta 标签 → <time datetime> → 网址里的日期路径。
// 修改时间（dateModified）只作最后兜底，且必须标明是修改时间，不能冒充发布时间。

const META_KEYS = [
  'article:published_time', 'og:published_time', 'article:published',
  'publishdate', 'pubdate', 'publish_date', 'publish-date',
  'datepublished', 'date_published', 'dc.date', 'dc.date.issued',
  'sailthru.date', 'parsely-pub-date', 'article.published', 'originalpublicationdate',
  'firstpublisheddate', 'created', 'date',
];

const MODIFIED_KEYS = [
  'article:modified_time', 'og:updated_time', 'last-modified', 'lastmod', 'datemodified', 'date_modified',
];

function pad(n) {
  const v = Number(n);
  return v < 10 ? '0' + v : String(v);
}

function validYear(y) {
  const n = Number(y);
  return n >= 1995 && n <= 2100;
}

// 把各种写法归一成 YYYY-MM-DD；认不出来返回空串。
function normalizeDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // 纯时间戳（秒或毫秒）
  if (/^\d{10}$/.test(s) || /^\d{13}$/.test(s)) {
    const ms = s.length === 13 ? Number(s) : Number(s) * 1000;
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    if (!validYear(y)) return '';
    return y + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  // 2026-12-23 / 2026/12/23 / 2026.12.23（允许后面跟时间）
  let m = s.match(/((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m && validYear(m[1])) {
    const mm = Number(m[2]), dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return m[1] + '-' + pad(mm) + '-' + pad(dd);
  }
  // 2026年12月23日
  m = s.match(/((?:19|20)\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (m && validYear(m[1])) {
    const mm = Number(m[2]), dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return m[1] + '-' + pad(mm) + '-' + pad(dd);
  }
  // 紧凑写法 20261223
  m = s.match(/^((?:19|20)\d{2})(\d{2})(\d{2})$/);
  if (m && validYear(m[1])) {
    const mm = Number(m[2]), dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return m[1] + '-' + pad(mm) + '-' + pad(dd);
  }
  // 只有年月：按当月一号处理，宁可粗一点也不要丢
  m = s.match(/((?:19|20)\d{2})[-/.](\d{1,2})(?![-/.\d])/);
  if (m && validYear(m[1])) {
    const mm = Number(m[2]);
    if (mm >= 1 && mm <= 12) return m[1] + '-' + pad(mm) + '-01';
  }
  return '';
}

function attrValue(tag, name) {
  const re = new RegExp(name + '\\s*=\\s*["\']([^"\']*)["\']', 'i');
  const m = String(tag || '').match(re);
  return m ? m[1] : '';
}

// 从 JSON-LD 里找 datePublished：可能是一个对象、对象数组，或 @graph 里的一组节点。
function fromJsonLd(html) {
  const src = String(html || '');
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const found = [];
  let m;
  while ((m = re.exec(src)) && found.length < 12) {
    let raw = m[1].trim();
    if (!raw) continue;
    raw = raw.replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '');
    let data = null;
    try { data = JSON.parse(raw); } catch (_) { continue; }
    const walk = (node, depth) => {
      if (!node || depth > 6) return;
      if (Array.isArray(node)) { for (const x of node) walk(x, depth + 1); return; }
      if (typeof node !== 'object') return;
      const keys = ['datePublished', 'dateCreated', 'uploadDate', 'dateModified'];
      for (const k of keys) {
        if (typeof node[k] === 'string') {
          const d = normalizeDate(node[k]);
          if (d) found.push({ date: d, kind: k === 'dateModified' ? 'modified' : 'published' });
        }
      }
      for (const k of Object.keys(node)) {
        if (k === '@context') continue;
        walk(node[k], depth + 1);
      }
    };
    walk(data, 0);
  }
  const pub = found.find(x => x.kind === 'published');
  if (pub) return { date: pub.date, source: 'JSON-LD 结构化数据', kind: 'published' };
  const mod = found.find(x => x.kind === 'modified');
  if (mod) return { date: mod.date, source: 'JSON-LD 修改时间', kind: 'modified' };
  return null;
}

function fromMeta(html) {
  const src = String(html || '');
  const tags = src.match(/<meta\b[^>]*>/gi) || [];
  const lower = new Map();
  for (const tag of tags) {
    const key = (attrValue(tag, 'property') || attrValue(tag, 'name') || attrValue(tag, 'itemprop') || '').toLowerCase().trim();
    if (!key) continue;
    const content = attrValue(tag, 'content');
    if (!content) continue;
    if (!lower.has(key)) lower.set(key, content);
  }
  for (const k of META_KEYS) {
    const v = lower.get(k);
    if (!v) continue;
    const d = normalizeDate(v);
    if (d) return { date: d, source: '页面头部标注', kind: 'published' };
  }
  for (const k of MODIFIED_KEYS) {
    const v = lower.get(k);
    if (!v) continue;
    const d = normalizeDate(v);
    if (d) return { date: d, source: '页面头部修改时间', kind: 'modified' };
  }
  // itemprop="datePublished" 直接写在别的元素上
  const ip = src.match(/itemprop=["']datePublished["'][^>]*content=["']([^"']+)["']/i)
    || src.match(/content=["']([^"']+)["'][^>]*itemprop=["']datePublished["']/i);
  if (ip) {
    const d = normalizeDate(ip[1]);
    if (d) return { date: d, source: '微数据标注', kind: 'published' };
  }
  return null;
}

function fromTimeTag(html) {
  const src = String(html || '');
  const re = /<time\b([^>]*)>([\s\S]{0,80}?)<\/time>/gi;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[1] || '';
    const dt = attrValue(attrs, 'datetime');
    const d1 = normalizeDate(dt);
    if (d1) return { date: d1, source: '页面时间标签', kind: 'published' };
    const d2 = normalizeDate(m[2]);
    if (d2) return { date: d2, source: '页面时间标签', kind: 'published' };
  }
  return null;
}

function fromUrl(url) {
  const s = String(url || '');
  let m = s.match(/\/((?:19|20)\d{2})[\/-](\d{1,2})[\/-](\d{1,2})(?:[\/\-.]|$)/);
  if (m && validYear(m[1])) {
    const mm = Number(m[2]), dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return { date: m[1] + '-' + pad(mm) + '-' + pad(dd), source: '网址日期', kind: 'published' };
  }
  m = s.match(/\/((?:19|20)\d{2})(\d{2})(\d{2})\//);
  if (m && validYear(m[1])) {
    const mm = Number(m[2]), dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return { date: m[1] + '-' + pad(mm) + '-' + pad(dd), source: '网址日期', kind: 'published' };
  }
  return null;
}

// 统一入口。返回 { date: 'YYYY-MM-DD', source, kind } 或 null。
// 只在真的走完四个来源都没拿到时才返回 null，调用方拿到 null 就应当把这条资料当成“时间未知”。
function extract(html, url) {
  const html2 = String(html || '');
  if (html2) {
    try {
      const a = fromJsonLd(html2);
      if (a) return a;
    } catch (_) {}
    try {
      const b = fromMeta(html2);
      if (b) return b;
    } catch (_) {}
    try {
      const c = fromTimeTag(html2);
      if (c) return c;
    } catch (_) {}
  }
  try {
    const d = fromUrl(url);
    if (d) return d;
  } catch (_) {}
  return null;
}

// 距今多少天；date 为空返回 null。
function ageDays(date) {
  const d = normalizeDate(date);
  if (!d) return null;
  const t = Date.parse(d + 'T00:00:00');
  if (isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

// 人类可读的“多久以前”，给模型看的。
function humanAge(date) {
  const n = ageDays(date);
  if (n == null) return '';
  if (n === 0) return '今天';
  if (n === 1) return '昨天';
  if (n < 30) return n + ' 天前';
  if (n < 365) return Math.round(n / 30) + ' 个月前';
  const y = Math.floor(n / 365);
  const rest = Math.round((n % 365) / 30);
  return y + ' 年前' + (rest >= 1 && rest < 12 ? ' ' + rest + ' 个月' : '');
}

module.exports = { extract, normalizeDate, ageDays, humanAge };
