(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const cands = [...document.querySelectorAll('span, div, a, li')].filter(e => e.children.length === 0 && (e.textContent || '').trim() === 'index.html');
  const el = cands.find(e => { const r = e.getBoundingClientRect(); return r.left > 60 && r.left < 345; });
  if (!el) return { 打开: false, 候选: cands.length };
  el.click();
  await sleep(1500);
  const ed = document.querySelector('.monaco-editor, textarea, .editor, pre');
  const view = [...document.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.left > 340 && r.width > 400 && r.height > 200; });
  return {
    打开: true,
    编辑器存在: !!ed,
    编辑区文本: ed ? (ed.innerText || ed.value || '').slice(0, 300) : '(无)',
    标题: (document.querySelector('.tab-path') || {}).innerText || ''
  };
})()
