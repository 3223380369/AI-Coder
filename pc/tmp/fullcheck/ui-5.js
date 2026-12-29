(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) nav.click(); await sleep(700);
  const g = Array.from(document.querySelectorAll('.settings-nav-btn')).find(e => (e.innerText || '').trim() === '执行与媒体');
  if (g) { g.click(); await sleep(600); }
  const card = document.getElementById('card-exec');
  const b = Array.from(card.querySelectorAll('.small-btn')).find(e => (e.innerText || '').trim() === '检测容器后端');
  if (b) b.click();
  await sleep(12000);
  // 抓所有可能是结果容器的元素
  const boxes = Array.from(document.querySelectorAll('[class*=result], [class*=status], [class*=diag], [class*=probe], .out, .output, .log, pre'));
  const hits = boxes.map(e => ({ 类: e.className, 文: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200) })).filter(x => x.文);
  return { 候选结果区: hits.slice(0, 8) };
})()
