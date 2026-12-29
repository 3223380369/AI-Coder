(() => {
  const tree = document.getElementById('fileTree');
  const names = [...tree.querySelectorAll('*')].map(e=>(e.textContent||'').trim()).filter(t=>t && t.length<40);
  const hit = names.filter(t=>t.includes('冒烟'));
  return '文件树条目数=' + tree.children.length + ' ‖ 含冒烟的文件：' + (hit.join(' / ') || '没有');
})()
