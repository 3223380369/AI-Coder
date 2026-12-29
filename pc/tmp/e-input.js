(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const nw = [...document.querySelectorAll('button')].find(b => /新建对话/.test(b.innerText || ''));
  if (nw) { nw.click(); await sleep(900); }
  const ta = [...document.querySelectorAll('textarea, input')].find(e => /输入任务|拖入图片/.test(e.placeholder || ''));
  if (!ta) return { 失败: '找不到输入框', 输入框候选: [...document.querySelectorAll('textarea, input')].map(e => e.placeholder || e.type).slice(0, 10) };
  ta.focus();
  ta.value = '只回一句话，不要用工具：前台验收正在进行';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const btns = [...document.querySelectorAll('button')].filter(b => { const r = b.getBoundingClientRect(); return r.top > 620 && r.left > 900; });
  return { 输入框值: ta.value, 右下按钮: btns.map(b => ({ 文字: (b.innerText || '').trim().slice(0, 10), 类名: String(b.className || '').slice(0, 30) })) };
})()
