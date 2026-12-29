(async () => {
  const card = document.querySelector('#card-exec');
  if (!card) return { 结果: '没找到执行与媒体分组' };
  const rows = [];
  card.querySelectorAll('label, .field, .form-row, div').forEach(() => {});
  const inputs = Array.from(card.querySelectorAll('input[type="text"], input:not([type])'));
  for (const inp of inputs) {
    if (inp.value && inp.value.trim()) continue;
    let box = inp.closest('label, .field, .form-row, .row, div');
    let labelText = '';
    for (let i = 0; i < 4 && box; i++) {
      const t = (box.innerText || '').replace(/\s+/g, ' ').trim();
      if (t && t.length < 80) { labelText = t; break; }
      box = box.parentElement;
    }
    rows.push({ 控件: inp.id || '(无ID)', 说明: labelText.slice(0, 60) });
  }
  return { 空输入框数量: rows.length, 明细: rows.slice(0, 40) };
})()
