'use strict';

// 纯文本处理：数学标记转可读文字、从问题里推断时区。
// 这类逻辑既不碰窗口也不碰进程，留在主进程文件里只会让那个文件越来越长、
// 越来越难定位问题，所以单独成模块。

function plainMath(s) {
  return String(s || '')
    // 先把 \frac{1}{2} 整体换成 (1)/(2)。不这么做的话，后面去花括号会把两段粘成 12。
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\frac/g, ' / ').replace(/\\text/g, '')
    .replace(/\\times/g, ' × ').replace(/\\div/g, ' ÷ ')
    .replace(/\\approx/g, ' ≈ ').replace(/\\cdot/g, ' · ')
    .replace(/\\left|\\right/g, '')
    // 只清常见 LaTeX 命令，不能把 Windows 路径里的 \Users、\AppData 当成命令删掉。
    .replace(/\\(frac|text|times|div|approx|cdot|left|right|sqrt|alpha|beta|gamma|delta|epsilon|sum|int|partial|infty|leq|geq|neq|pm|mp|quad|qquad|hline|begin|end)(?![a-zA-Z])/g, '')
    .replace(/[{}]/g, '').replace(/\$\$?/g, '').replace(/\\\[|\\\]/g, '');
}

function tzFor(text) {
  const t = String(text || '');
  const pairs = [
    [/纽约|new york/i, 'America/New_York', '纽约'],
    [/洛杉矶|los angeles/i, 'America/Los_Angeles', '洛杉矶'],
    [/伦敦|london/i, 'Europe/London', '伦敦'],
    [/巴黎|paris/i, 'Europe/Paris', '巴黎'],
    [/柏林|berlin/i, 'Europe/Berlin', '柏林'],
    [/东京|tokyo|日本/i, 'Asia/Tokyo', '东京'],
    [/首尔|seoul|韩国/i, 'Asia/Seoul', '首尔'],
    [/新加坡|singapore/i, 'Asia/Singapore', '新加坡'],
    [/悉尼|sydney|澳大利亚/i, 'Australia/Sydney', '悉尼'],
    [/香港|hong kong/i, 'Asia/Hong_Kong', '香港'],
    [/北京|上海|深圳|广州|中国时间|北京时间/i, 'Asia/Shanghai', '北京时间'],
  ];
  for (const [re, zone, label] of pairs) if (re.test(t)) return { zone, label };
  return { zone: 'Asia/Shanghai', label: 'Asia/Shanghai' };
}

module.exports = { plainMath, tzFor };
