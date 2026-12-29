(() => {
  const menus = [...document.querySelectorAll('[role="menu"], .menu, .dropdown, .popover')].filter(e => e.offsetParent !== null);
  return { 弹出层数: menus.length, 菜单项: menus.map(m => (m.innerText || '').split('\n').map(s => s.trim()).filter(Boolean)).flat().slice(0, 25) };
})()
