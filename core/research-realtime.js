'use strict';

const financeCache = new Map();
const weatherCache = new Map();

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

module.exports = { financeItems, weatherItems };
