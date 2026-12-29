(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const hits = await window.api.invoke('kb:search', '火星殖民基地的氧气配额');
  out.命中明细 = (hits || []).map(h => h.doc.title + '（' + Math.round((h.score || 0) * 100) / 100 + '）');
  const hits2 = await window.api.invoke('kb:search', '出差住酒店一晚上最多报多少');
  out.正常问题 = (hits2 || []).map(h => h.doc.title + '（' + Math.round((h.score || 0) * 100) / 100 + '）');
  return out;
})()
