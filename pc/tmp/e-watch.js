(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const trace = [];
  let last = '';
  const t0 = Date.now();
  for (let i = 0; i < 22; i++) {
    await sleep(5000);
    const t = document.body.innerText || '';
    const i2 = t.indexOf('前台验收正在进行');
    const tail = i2 >= 0 ? t.slice(i2 + 8).replace(/\s+/g, ' ').slice(0, 120) : '(未找到消息)';
    if (tail !== last) { trace.push({ 秒: Math.round((Date.now() - t0) / 1000), 回答区: tail }); last = tail; }
    if (/复制\s*朗读\s*重试/.test(t) && tail.length > 6 && !/^(复制|朗读)/.test(tail)) {
      trace.push({ 秒: Math.round((Date.now() - t0) / 1000), 事件: '生成结束' });
      break;
    }
  }
  return { 采样: trace };
})()
