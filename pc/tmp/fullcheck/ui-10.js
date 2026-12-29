(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav) nav.click(); await sleep(600);

  // 新建对话
  const nb = Array.from(document.querySelectorAll('button, .small-btn, .nav-btn')).find(e => /新建对话/.test(e.innerText || ''));
  let newChat = '没找到新建按钮';
  if (nb) { nb.click(); await sleep(1200); newChat = '已点新建对话'; }

  const ta = Array.from(document.querySelectorAll('textarea')).find(t => /输入任务/.test(t.placeholder || ''));
  if (!ta) return { 结果: '没找到输入框', newChat };
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '只回四个字：核验通过');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(500);
  ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  await sleep(1500);
  let sent = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).length;
  if (sent === 0) {
    const s = Array.from(document.querySelectorAll('.send-btn')).find(b => !b.classList.contains('hidden'));
    if (s) { s.click(); await sleep(1500); }
    sent = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).length;
  }
  const t0 = Date.now();
  let last = '', stable = 0;
  while (Date.now() - t0 < 240000) {
    await sleep(2500);
    const all = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const tail = all[all.length - 1] || '';
    if (tail && tail === last) { stable++; if (stable >= 3) break; } else { stable = 0; last = tail; }
  }
  const all = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { 新建: newChat, 发送后条数: all.length, 全部内容: all.map(x => x.slice(0, 160)), 用时秒: Math.round((Date.now() - t0) / 1000) };
})()
