(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav) nav.click(); await sleep(800);
  const nb = Array.from(document.querySelectorAll('button, .small-btn')).find(e => /新建对话/.test(e.innerText || ''));
  if (nb) { nb.click(); await sleep(2000); }

  const ta = Array.from(document.querySelectorAll('textarea')).find(t => /输入任务/.test(t.placeholder || ''));
  if (!ta) return { 结果: '没有输入框' };
  ta.focus();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '只回四个字：核验通过');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(600);
  const box = ta.getBoundingClientRect();
  const s = Array.from(document.querySelectorAll('.send-btn')).find(b => !b.classList.contains('hidden'));
  if (s) { s.click(); }
  await sleep(2000);
  const after = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const sentOk = after.some(x => /核验通过/.test(x));
  let tail = '';
  const t0 = Date.now();
  for (let i = 0; i < 50 && sentOk; i++) {
    await sleep(3000);
    const all = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const t = all[all.length - 1] || '';
    if (t && t === tail && !/生成中/.test(t)) { if (t.length > 20) break; }
    tail = t;
    if (/核验通过/.test(t) && t.length < 40 && !/只回/.test(t)) break;
  }
  const all = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { 发出去了: sentOk, 用时秒: Math.round((Date.now() - t0) / 1000), 条数: all.length, 全部: all.map(x => x.slice(0, 120)) };
})()
