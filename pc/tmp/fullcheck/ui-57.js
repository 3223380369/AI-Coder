(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  // 1) 远程通道表单复原
  const rc = document.getElementById('card-remote');
  const preset = rc.querySelectorAll('select')[0];
  preset.value = '';
  preset.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(600);
  Array.from(rc.querySelectorAll('input')).forEach(i => { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
  const ch = rc.querySelectorAll('select')[1];
  ch.value = 'local';
  ch.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(800);
  out.远程表单已复原 = Array.from(rc.querySelectorAll('input')).every(i => !i.value);

  // 2) 模型库：对已安装完整的包点下载，看是否秒校验
  const g = document.querySelector('.settings-nav-btn[data-target="card-library"]');
  if (g) { g.click(); await sleep(1500); }
  const card = document.getElementById('card-library');
  const boxes = Array.from(card.querySelectorAll('div')).filter(e => (e.innerText || '').includes('已安装') && (e.innerText || '').includes('Q4_K_M'));
  const box = boxes.sort((a, b) => a.innerText.length - b.innerText.length)[0];
  out.找到已安装包 = !!box;
  const dl = box ? Array.from(box.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '下载') : null;
  out.有下载按钮 = !!dl;
  if (dl) { dl.click(); await sleep(2000); }
  const seen = [];
  for (let i = 0; i < 10; i++) {
    await sleep(2000);
    const t = Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean);
    if (t.length) seen.push(t.join('/'));
  }
  out.下载点击后提示 = seen.slice(-3);
  out.包状态片段 = box ? box.innerText.replace(/\s+/g, ' ').slice(0, 200) : '';
  return out;
})()
