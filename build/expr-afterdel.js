(() => {
  return '标题=' + document.getElementById('editorName').textContent + ' ‖ 提示=' + document.getElementById('toast').textContent + ' ‖ 树条目=' + document.getElementById('fileTree').children.length + ' ‖ 树里还有该文件=' + [...document.querySelectorAll('#fileTree *')].some(e=>(e.textContent||'').includes('冒烟网页'));
})()
