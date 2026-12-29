(() => {
  const navs = [...document.querySelectorAll('.settings-nav-btn')];
  const targets = navs.map(b => ({ 分组: (b.innerText || '').trim(), 指向: b.getAttribute('data-target') || '(空)' }));
  const miss = targets.filter(t => t.指向 === '(空)' || !document.getElementById(t.指向));
  return { 分组总数: targets.length, 全部: targets, 指向不存在或为空: miss };
})()
