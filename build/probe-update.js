const update = require('D:/codeagent/pc/core/update');
(async () => {
  const out = [];
  const r = await update.check({ current: '0.4.06' });
  out.push('拿 0.4.06 去比：' + JSON.stringify(r));
  const r2 = await update.check({ current: '0.4.07' });
  out.push('拿 0.4.07 去比：' + JSON.stringify(r2));
  const r3 = await update.check({ current: '0.4.07', repo: '3223380369/不存在的仓库' });
  out.push('故意给错仓库：' + JSON.stringify(r3));
  console.log(out.join('\n'));
})();
