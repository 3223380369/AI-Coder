(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const find = name => [...document.querySelectorAll('button.chip')].find(b => (b.innerText || '').trim() === name);
  const state = () => ['联网','知识库','改文件'].map(n => { const b = [...document.querySelectorAll('button.chip')].find(x => (x.innerText||'').trim() === n); return n + '=' + (b ? (/on/.test(b.className) ? '开' : '关') : '不存在'); }).join(' / ');
  const out = { 初始: state() };
  const lw = find('联网'); if (lw) { lw.click(); await sleep(500); out.点联网后 = state(); lw.click(); await sleep(400); out.还原联网 = state(); }
  const kb = find('知识库'); if (kb) { kb.click(); await sleep(500); out.点知识库后 = state(); kb.click(); await sleep(400); out.还原知识库 = state(); }
  const gf = find('改文件'); if (gf) { gf.click(); await sleep(500); out.点改文件后 = state(); gf.click(); await sleep(400); out.还原改文件 = state(); }
  return out;
})()
