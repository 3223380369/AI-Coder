(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) nav.click(); await sleep(700);
  const g = Array.from(document.querySelectorAll('.settings-nav-btn')).find(e => (e.innerText || '').trim() === '模型方案');
  if (g) { g.click(); await sleep(700); }
  const card = document.getElementById('card-model');
  const pathInput = card.querySelector('input[placeholder*="gguf"]');
  const status0 = document.querySelector('.statusbar').innerText.replace(/\s+/g, ' ').slice(0, 120);
  const btn = Array.from(card.querySelectorAll('.small-btn')).find(e => (e.innerText || '').trim() === '加载模型');
  if (btn) btn.click();
  let loaded = false, waited = 0, snap = '';
  while (waited < 200000) {
    await sleep(2000); waited += 2000;
    snap = document.querySelector('.statusbar').innerText.replace(/\s+/g, ' ');
    if (/已加载|运行中|端口\s*\d+/.test(snap) && !/未加载/.test(snap)) { loaded = true; break; }
  }
  return { 模型路径框: pathInput ? pathInput.value : '(没找到)', 加载前状态栏: status0, 加载后状态栏: snap.slice(0, 200), 是否就绪: loaded, 等了秒: waited / 1000 };
})()
