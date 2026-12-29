'use strict';
// 真实联网跑各类场景，验证 PC 端“不同场景处理”到底走哪条链路、结果是什么。
// 不是模拟：真的发 HTTP 请求，真的走 research.collect。判定逻辑与 main/ipc/chat.js 保持一致。
const research = require('D:/codeagent/pc/core/research.js');

async function fetchText(url, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout || 15000);
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
      },
      signal: ctrl.signal, redirect: 'follow',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (/gbk|gb2312|gb18030/.test(ct)) return new TextDecoder('gbk').decode(buf);
    return buf.toString('utf8');
  } finally { clearTimeout(timer); }
}

const settings = {
  searchEngine: 'bing',
  searchSources: ['bing', 'so', 'ddg'],
  searchPages: 2, searchMaxPages: 6,
  researchCandidates: 20, researchPageChars: 5000, researchFetchChars: 18000,
  siteBlacklist: [],
};

const TIME_CONFUSERS = /新闻|热搜|行情|股票|股价|价格|汇率|金价|天气|气温/;
const dateAsk = /几号|几月几[号日]|星期几|周几|现在几点|当前时间|现在时间|今天的?日期|今天(?:是)?(?:星期|周)|今天几|日期是|几点了/;
const dateNoise = /适合|去哪|吃什么|穿什么|玩|爬山|安排|计划|推荐|怎么办|好不好|可以吗|干嘛|做什么/;

function classify(text) {
  const textTask = /翻译|译成|译为|翻成|中译英|英译中|润色|改写|校对|translate|translation/i.test(text);
  const taskStyle = /给我|列出|整理|总结|分析|做成|写成|保存|发给我|标注|格式|表格|报告|三条|五条|条并|清单|对比/i.test(text) || text.length > 200;
  const noHoliday = text.replace(/黄金周/g, ' ');
  const quickFinance = !textTask && !taskStyle && /金价|黄金|银价|白银|xau|xag/i.test(noHoliday);
  const quickExchange = !textTask && !taskStyle && !quickFinance && /美元兑人民币|美元.*人民币|usd.*cny|人民币兑美元|汇率|兑换|换汇|兑人民币|兑美元|等于多少(?:人民币|美元|港元|日元|欧元)|多少人民币/i.test(text);
  const quickWeather = !textTask && !taskStyle && !quickFinance && !quickExchange && /天气|气温|下雨|降雨|下雪|温度|晴天|阴天|风力/i.test(text);
  const quickDate = !textTask && !taskStyle && !quickFinance && !quickExchange && !quickWeather
    && !TIME_CONFUSERS.test(text) && dateAsk.test(text) && !dateNoise.test(text);
  const quickFact = quickFinance || quickExchange || quickWeather || quickDate;
  return { quickFinance, quickExchange, quickWeather, quickDate, quickFact };
}

const CASES = [
  ['日期', '今天几号'],
  ['日期误伤', '今天适合去爬山吗'],
  ['金价', '今天深圳金价多少'],
  ['金价误伤', '黄金周去哪玩比较好'],
  ['汇率正', '美元兑人民币汇率'],
  ['汇率反', '人民币兑美元汇率'],
  ['汇率别的币种', '欧元兑人民币汇率'],
  ['汇率日元', '100 日元等于多少人民币'],
  ['天气', '深圳天气怎么样'],
  ['天气后天', '后天广州天气怎么样'],
  ['天气明天', '明天北京会下雨吗'],
  ['新闻', '今天有什么科技新闻'],
  ['GitHub', 'GitHub 上 llama.cpp 最新版本是多少'],
  ['代码', '写个 Node 脚本读取目录下所有文件名'],
];

(async () => {
  for (const [tag, q] of CASES) {
    const f = classify(q);
    const t0 = Date.now();
    let items = [], issues = [], err = '';
    try {
      const r = await research.collect(q, f.quickFact
        ? { fetchText, settings, sources: [], maxPages: 1, pages: 1, budget: 4000, siteBlacklist: [], financeOnly: f.quickFinance || f.quickExchange || f.quickWeather }
        : { fetchText, settings, sources: settings.searchSources, maxPages: 5, pages: 3, budget: 24000, siteBlacklist: [] });
      items = r.items; issues = r.issues;
    } catch (e) { err = e.message; }
    const ms = Date.now() - t0;
    console.log('\n===== [' + tag + '] ' + q);
    console.log('路由：' + (f.quickFact ? '事实直答（' + [f.quickFinance && '行情', f.quickExchange && '汇率', f.quickWeather && '天气', f.quickDate && '日期'].filter(Boolean).join('+') + '）' : '完整检索'));
    if (err) console.log('报错：' + err);
    console.log('耗时：' + ms + 'ms  条目：' + items.length);
    items.slice(0, 5).forEach((it, i) => {
      console.log('  [' + (i + 1) + '] ' + String(it.title || '').slice(0, 66) + '  <' + research.hostOf(it.url) + '> score=' + Math.round(it.score || 0));
      console.log('      ' + String(it.snippet || it.text || '').replace(/\s+/g, ' ').slice(0, 150));
    });
    if (issues.length) console.log('  提示：' + issues.slice(0, 3).join(' | '));
  }
})();
