(() => { document.querySelector('[data-view="code"]').click(); return new Promise(r=>setTimeout(()=>{
  const ids=[...document.querySelectorAll('[id]')].filter(e=>{const b=e.getBoundingClientRect();const s=getComputedStyle(e);return b.width>0&&b.height>0&&s.display!=='none'}).map(e=>e.id);
  r('可见元素 ' + ids.length + ' 个：' + ids.join(' | '));
},1500)); })()
