'use strict';

// 事实类问题的实时数据通道：贵金属/汇率/天气。
// 这里只负责“把真实数字取回来”，不做判断；取不到就明确返回空，交给上层如实说没查到。

const financeCache = new Map();
const weatherCache = new Map();

const CURRENCY_CN = {
  美元: 'USD', 美金: 'USD', 人民币: 'CNY', 欧元: 'EUR', 日元: 'JPY', 英镑: 'GBP',
  港币: 'HKD', 港元: 'HKD', 澳元: 'AUD', 加元: 'CAD', 瑞郎: 'CHF', 新加坡元: 'SGD',
  韩元: 'KRW', 卢布: 'RUB', 泰铢: 'THB', 新台币: 'TWD',
};
const CN_ALT = Object.keys(CURRENCY_CN).sort((a, b) => b.length - a.length).join('|');

// 汇率必须认方向。“人民币兑美元”和“美元兑人民币”是两个数，取错方向就是把 6.7 说成 0.15。
function parseFxPair(q) {
  const s = String(q || '');
  const codeM = s.toUpperCase().match(/\b([A-Z]{3})\s*(?:\/|兑|对|换|->|→)\s*([A-Z]{3})\b/);
  if (codeM && codeM[1] !== codeM[2]) return { from: codeM[1], to: codeM[2] };
  const re = new RegExp('(' + CN_ALT + ')\\s*(?:兑|对|换|兑换|和)\\s*(' + CN_ALT + ')');
  const m = s.match(re);
  if (m) {
    const from = CURRENCY_CN[m[1]];
    const to = CURRENCY_CN[m[2]];
    if (from && to && from !== to) return { from, to };
  }
  // “1 美元等于多少人民币”这种没有兑/对的口语，按出现顺序取前两个币种。
  const found = [];
  for (const mm of s.matchAll(new RegExp('(' + CN_ALT + ')', 'g'))) {
    const code = CURRENCY_CN[mm[1]];
    if (code && !found.includes(code)) found.push(code);
  }
  if (found.length >= 2) return { from: found[0], to: found[1] };
  return null;
}

function isFxQuestion(q) {
  if (parseFxPair(q)) return true;
  return /汇率|兑换|换汇|兑人民币|人民币兑|多少钱人民币/i.test(String(q || ''));
}

async function financeItems(q, fetchText) {
  const text = String(q || '');
  // “黄金周去哪玩”问的是假期，不是金价；先把这个词摘掉再判。
  const probe = text.replace(/黄金周/g, ' ');
  const metalQ = /金价|黄金|金条|gold|xau|银价|白银|silver|xag/i.test(probe);
  const pair = metalQ ? null : parseFxPair(text);
  const fxQ = !metalQ && isFxQuestion(text);
  if (!metalQ && !fxQ) return [];
  const from = pair ? pair.from : 'USD';
  const to = pair ? pair.to : 'CNY';
  const cacheKey = metalQ ? (/银价|白银|silver|xag/i.test(probe) ? 'XAG' : 'XAU') : 'fx:' + from + to;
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
      const fx = JSON.parse(await get(`https://api.frankfurter.app/latest?from=${from}&to=${to}`));
      const rate = Number(fx && fx.rates && fx.rates[to]);
      if (!(rate > 0)) return [];
      const back = 1 / rate;
      const item = {
        source: 'api', page: 0, rank: 0,
        title: `${from} 兑 ${to} 汇率（Frankfurter/欧洲央行参考）`,
        url: `https://api.frankfurter.app/latest?from=${from}&to=${to}`,
        snippet: `1 ${from} = ${rate.toFixed(4)} ${to}；反向 1 ${to} = ${back.toFixed(6)} ${from}（汇率日期 ${fx.date || '未知'}；数据提供：Frankfurter，欧洲央行参考汇率）。`,
        text: `数据接口实时返回：1 ${from} = ${rate.toFixed(4)} ${to}，1 ${to} = ${back.toFixed(6)} ${from}；汇率日期 ${fx.date || '未知'}；数据提供方：Frankfurter（欧洲央行参考汇率），不是中国人民银行中间价，也不是外汇交易中心报价。`,
      };
      financeCache.set(cacheKey, { at: Date.now(), item });
      return [item];
    }
    const metal = /银价|白银|silver|xag/i.test(probe) ? 'XAG' : 'XAU';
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

// 时间词/疑问词/虚词对地理编码没有帮助，还会把"后天广州"这种串喂给地名接口，直接查不到。
const WEATHER_NOISE = /(大后天|后天|明天|明早|明晚|今天|今日|今晚|昨天|前天|本周|这周|周末|上午|下午|中午|晚上|早上|夜里|白天|未来|三天|五天|一周|天气|气温|温度|下雨|降雨|下雪|晴天|阴天|多云|刮风|风力|空气|质量|怎么样|如何|查询|查一下|看一下|帮我|请问|请|呢|吗|啊|的|了|会不会|需要|穿什么|带伞|出门|适合|情况|预报)/g;

// 地名库对中文国外城市名支持不全：查“纽约”查不到，查“New York”才有。
const FOREIGN_CITY = {
  纽约: 'New York', 伦敦: 'London', 东京: 'Tokyo', 巴黎: 'Paris', 洛杉矶: 'Los Angeles',
  旧金山: 'San Francisco', 华盛顿: 'Washington', 芝加哥: 'Chicago', 西雅图: 'Seattle', 波士顿: 'Boston',
  首尔: 'Seoul', 柏林: 'Berlin', 莫斯科: 'Moscow', 悉尼: 'Sydney', 墨尔本: 'Melbourne',
  多伦多: 'Toronto', 温哥华: 'Vancouver', 迪拜: 'Dubai', 新加坡: 'Singapore', 香港: 'Hong Kong',
  台北: 'Taipei', 曼谷: 'Bangkok', 吉隆坡: 'Kuala Lumpur', 大阪: 'Osaka', 京都: 'Kyoto',
};

// 城市名要按“长→短”逐个试：句子里常残留“会/的/呢”这类助词（“北京会下雨吗”），
// 整段查不到就退一个字再查，而不是直接认定没有城市。
function cityCandidates(q) {
  const s = String(q || '').replace(WEATHER_NOISE, ' ');
  const parts = s.split(/[^\u4e00-\u9fa5]+/).map(x => x.trim()).filter(x => x.length >= 2);
  const out = [];
  if (!parts.length) return out;
  const base = parts[0].length > 8 ? parts[0].slice(0, 8) : parts[0];
  out.push(base);
  for (let n = base.length - 1; n >= 2; n--) out.push(base.slice(0, n));
  return Array.from(new Set(out));
}

function parseWeatherCity(q) {
  const c = cityCandidates(q);
  return c.length ? c[0] : '';
}

function dayOffset(q) {
  const s = String(q || '');
  if (/大后天/.test(s)) return 3;
  if (/后天/.test(s)) return 2;
  if (/明天|明早|明晚|明日/.test(s)) return 1;
  return 0;
}

async function weatherItems(q, fetchText) {
  if (!/天气|气温|下雨|降雨|下雪|温度|晴天|阴天|多云|风力/i.test(String(q || ''))) return [];
  const candidates = cityCandidates(q);
  if (!candidates.length) return [];
  let city = candidates[0];
  const offset = dayOffset(q);
  let key = 'weather:' + city + ':' + offset;
  const get = async (url) => {
    let last;
    for (let i = 0; i < 2; i++) {
      try { return await fetchText(url, 12000); }
      catch (err) { last = err; if (i === 0) await new Promise(r => setTimeout(r, 250)); }
    }
    throw last || new Error('weather fetch failed');
  };
  const geoOnce = async (name) => {
    const geo = JSON.parse(await get('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=1&language=zh&format=json'));
    return (geo.results && geo.results[0]) || null;
  };
  try {
    let place = null;
    for (const cand of candidates) {
      const names = FOREIGN_CITY[cand] ? [cand, FOREIGN_CITY[cand]] : [cand];
      for (const name of names) {
        try { place = await geoOnce(name); } catch (_) { place = null; }
        if (place) { city = cand; break; }
      }
      if (place) break;
    }
    if (!place) return [];
    key = 'weather:' + city + ':' + offset;
    const days = Math.min(4, Math.max(1, offset + 1));
    const forecast = JSON.parse(await get('https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude + '&longitude=' + place.longitude
      + '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
      + '&timezone=auto&forecast_days=' + days));
    const codeMap = { 0: '晴', 1: '大部晴朗', 2: '多云', 3: '阴', 45: '雾', 48: '霜雾', 51: '小毛毛雨', 53: '毛毛雨', 55: '强毛毛雨', 61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '强冻雨', 71: '小雪', 73: '中雪', 75: '大雪', 77: '米雪', 80: '小阵雨', 81: '阵雨', 82: '强阵雨', 85: '小阵雪', 86: '强阵雪', 95: '雷暴', 96: '雷暴伴小冰雹', 99: '雷暴伴大冰雹' };
    const daily = forecast.daily || {};
    const pick = (arr, i) => (Array.isArray(arr) ? arr[i] : undefined);
    const dayLabels = ['今天', '明天', '后天', '大后天'];
    const lines = [];
    for (let i = 0; i < days; i++) {
      const d = pick(daily.time, i);
      const code = Number(pick(daily.weather_code, i));
      const max = Number(pick(daily.temperature_2m_max, i));
      const min = Number(pick(daily.temperature_2m_min, i));
      const rain = Number(pick(daily.precipitation_probability_max, i));
      if (!d) continue;
      lines.push(`${dayLabels[i] || d}（${d}）：${codeMap[code] || '天气'} ${Number.isFinite(min) ? min : '?'}~${Number.isFinite(max) ? max : '?'}℃，降水概率 ${Number.isFinite(rain) ? rain : '?'}%`);
    }
    if (!lines.length) return [];
    const cur = forecast.current || {};
    const desc = codeMap[Number(cur.weather_code)] || '天气';
    const temp = Number(cur.temperature_2m);
    const focus = lines[Math.min(offset, lines.length - 1)];
    const item = {
      source: 'api', page: 0, rank: 0,
      title: `${place.name}${dayLabels[offset] || ''}天气（Open-Meteo）`,
      url: 'https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude + '&longitude=' + place.longitude,
      snippet: `当前 ${desc}，${Number.isFinite(temp) ? temp + '℃' : '气温未知'}；${lines.join('；')}。数据来自 Open-Meteo（open-meteo.com）。`,
      text: `Open-Meteo 实时天气接口：${place.name}（${place.country || ''}${place.admin1 ? ' / ' + place.admin1 : ''}）`
        + `当前${desc}，气温 ${Number.isFinite(temp) ? temp : '未知'}℃（相对湿度 ${Number.isFinite(Number(cur.relative_humidity_2m)) ? Number(cur.relative_humidity_2m) + '%' : '未知'}）。`
        + `逐日预报：${lines.join('；')}。用户问的是${dayLabels[offset] || '今天'}，对应：${focus}。`
        + `数据提供方 Open-Meteo（open-meteo.com），不是中国气象局官方预报；日期为该城市当地日期。`,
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

module.exports = { financeItems, weatherItems, parseFxPair, parseWeatherCity, cityCandidates, dayOffset };
