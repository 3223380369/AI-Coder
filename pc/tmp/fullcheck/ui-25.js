(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const btns = Array.from(document.querySelectorAll('button')).filter(e => e.offsetParent && ['图片','音视频','生成','录音','联网','知识库','改文件'].includes((e.innerText||'').trim()));
  const before = btns.map(b => ({ 文: b.innerText.trim(), 类: b.className, 属性: Array.from(b.attributes).map(a => a.name + '=' + a.value).filter(x => !x.startsWith('class')).join(' ') }));
  const gen = btns.find(b => b.innerText.trim() === '生成');
  if (gen) { gen.click(); await sleep(1200); }
  const after = btns.map(b => ({ 文: b.innerText.trim(), 类: b.className }));
  return { 点击前: before, 点击后: after, 输入框占位: (document.querySelector('textarea') || {}).placeholder };
})()
