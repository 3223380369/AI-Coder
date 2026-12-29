// 看来源条目有没有可点的链接，以及回答正文是否带编号引用
(async () => {
  const bubs = [...document.querySelectorAll('#messages .msg')];
  const last = bubs[bubs.length - 1];
  if (!last) return { 状态: '还没有消息' };
  const srcHtml = [...last.querySelectorAll('.src')].slice(0, 3).map(x => x.outerHTML.slice(0, 240));
  const links = [...last.querySelectorAll('.src a')].map(a => a.getAttribute('href')).slice(0, 5);
  const text = String(last.textContent || '');
  return {
    有链接数: links.length,
    链接: links,
    来源结构: srcHtml,
    正文前段: text.slice(0, 500),
    正文尾段: text.slice(-320)
  };
})()
