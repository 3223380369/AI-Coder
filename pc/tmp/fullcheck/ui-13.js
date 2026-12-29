(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) nav.click(); await sleep(700);
  const g = Array.from(document.querySelectorAll('.settings-nav-btn')).find(e => (e.innerText || '').trim() === '推理参数');
  if (g) { g.click(); await sleep(700); }
  const card = document.getElementById('card-inference');
  const row = Array.from(card.children).find(e => /思考模式/.test(e.innerText || '') && e.querySelector('select'));
  let changed = '';
  if (row) {
    const sel = row.querySelector('select');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    changed = '原值=' + sel.value;
    setter.call(sel, 'off');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(400);
    changed += ' 新值=' + sel.value;
  }
  const save = Array.from(document.querySelectorAll('.small-btn')).find(e => (e.innerText || '').trim() === '保存设置');
  if (save) { save.click(); await sleep(2500); }

  const nav2 = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav2) nav2.click(); await sleep(700);
  const nb = Array.from(document.querySelectorAll('button, .small-btn')).find(e => /新建对话/.test(e.innerText || ''));
  if (nb) { nb.click(); await sleep(1200); }
  const ta = Array.from(document.querySelectorAll('textarea')).find(t => /输入任务/.test(t.placeholder || ''));
  const setter2 = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter2.call(ta, '只回四个字：核验通过');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const s = Array.from(document.querySelectorAll('.send-btn')).find(b => !b.classList.contains('hidden'));
  if (s) s.click();
  const t0 = Date.now();
  let tail = '';
  for (let i = 0; i < 55; i++) {
    await sleep(3000);
    const all = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const t = all[all.length - 1] || '';
    if (t && t === tail && t.length > 25) break;
    tail = t;
  }
  const all = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { 思考开关改动: changed, 用时秒: Math.round((Date.now() - t0) / 1000), 最后一条: (all[all.length - 1] || '').slice(0, 400), 条数: all.length };
})()
