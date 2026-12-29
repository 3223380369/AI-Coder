(async () => {
  const all = Array.from(document.querySelectorAll('div, section, aside'));
  const box = all.filter(e => (e.innerText || '').startsWith('执行轨迹')).sort((a, b) => a.innerText.length - b.innerText.length)[0];
  return {
    轨迹: box ? box.innerText.replace(/\s+/g, ' ').slice(0, 600) : '没找到执行轨迹面板',
    最近思考: (document.querySelector('.think, .thinking, [class*="think"]') || {}).innerText || '没有思考块'
  };
})()
