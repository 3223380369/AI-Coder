'use strict';
// 用项目自己的代码路径抓两页，验证修完之后真的能拿到正文。
const rf = require('D:/codeagent/pc/core/render-fetch.js');

const settings = {
  renderFetchEnabled: true,
  renderFetchImage: 'lightpanda/browser:nightly',
  renderFetchTimeoutSec: 90,
  renderFetchMinChars: 600,
  sandboxContainerBackend: 'auto',
};

(async () => {
  const st = await rf.status(settings);
  console.log('镜像状态', JSON.stringify(st));

  const targets = [
    'https://quotes.toscrape.com/js/',
    'https://www.baidu.com',
  ];
  for (const url of targets) {
    const r = await rf.fetchPage(url, { settings });
    console.log('----', url);
    console.log('成功:', r.ok, '网络模式:', r.network || '-', '字数:', r.chars || 0, '耗时毫秒:', r.ms || 0);
    if (!r.ok) console.log('原因:', r.error);
    else console.log('正文前 120 字:', r.text.slice(0, 120).replace(/\n/g, ' / '));
  }
})().catch(e => { console.log('脚本异常', e && e.message); });
