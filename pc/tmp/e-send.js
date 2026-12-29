(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const midText = () => {
    const cols = [...document.querySelectorAll('div, section, main')].filter(e => {
      const r = e.getBoundingClientRect();
      return r.left > 320 && r.width > 400 && r.height > 300 && e.offsetParent !== null;
    });
    const box = cols.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    return box ? (box.innerText || '') : '';
  };
  const btn = document.querySelector('.send-btn');
  if (!btn) return { 失败: '发送按钮不在' };
  btn.click();
  const trace = [];
  let last = '';
  const t0 = Date.now();
  for (let i = 0; i < 26; i++) {
    await sleep(4000);
    const t = midText();
    const tail = t.slice(-160).replace(/\s+/g, ' ');
    if (tail !== last) { trace.push({ 秒: Math.round((Date.now() - t0) / 1000), 尾段: tail }); last = tail; }
    if (/前台验收正在进行/.test(t) && t.length > 80 && !/生成中|思考中/.test(t.slice(-60))) {
      trace.push({ 秒: Math.round((Date.now() - t0) / 1000), 事件: '出现回答文本' });
      break;
    }
  }
  return { 采样: trace, 总耗时秒: Math.round((Date.now() - t0) / 1000) };
})()
