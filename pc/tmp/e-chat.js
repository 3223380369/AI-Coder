(() => {
  const out = {};
  const tabs = [...document.querySelectorAll('button')].map(b => (b.innerText || b.textContent || '').trim()).filter(Boolean);
  out.输入区附近按钮 = tabs.filter(t => ['图片','音视频','生成','录音','联网','知识库','改文件'].includes(t));
  const chips = [...document.querySelectorAll('button')].filter(b => ['联网','知识库','改文件'].includes((b.innerText||'').trim()));
  out.开关状态 = chips.map(b => ({ 名称: (b.innerText||'').trim(), 类名: String(b.className||''), 按下: b.getAttribute('aria-pressed'), 已选: b.getAttribute('aria-selected') }));
  const right = [...document.querySelectorAll('button')].filter(b => ['执行轨迹','待命','检查点','收据','目录'].includes((b.innerText||'').trim()));
  out.右栏页签 = right.map(b => ({ 名称: (b.innerText||'').trim(), 激活: /active|on|selected/.test(String(b.className||'')) }));
  return out;
})()
