(async () => {
  const kb = document.querySelector('#chipKb');
  const pill = document.querySelector('#modelPillText');
  const st = await window.api.invoke('engine:status').catch(() => null);
  return JSON.stringify({
    知识库开关: kb ? (kb.classList.contains('on') ? '开' : '关') : '没找到',
    模型状态条: pill ? pill.textContent.trim() : '没找到',
    引擎状态: st ? JSON.stringify(st).slice(0, 120) : '取不到'
  });
})()
