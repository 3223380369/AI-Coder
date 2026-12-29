(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const out = {};
  out.version = (document.body.innerText.match(/0\.3\.\d+/) || ['未显示'])[0];
  const setBtn = [...document.querySelectorAll('button, .nav-btn, [data-view]')].find(b => /^设置$/.test(b.textContent.trim()) && b.offsetParent);
  if (setBtn) { setBtn.click(); await sleep(700); }
  const nav = (id) => document.querySelector(`#settingsNav .settings-nav-btn[data-target="${id}"]`);
  if (nav('card-workspace')) { nav('card-workspace').click(); await sleep(500); }
  out.workspace = (document.querySelector('#card-workspace')?.innerText || '').match(/工作区\n([^\n]+)/)?.[1] || '未读到';
  if (nav('card-skills')) { nav('card-skills').click(); await sleep(500); }
  out.skillCount = (document.querySelector('#card-skills')?.innerText || '').match(/共\s*(\d+)\s*个技能/)?.[1] || '未读到';
  if (nav('card-tools')) { nav('card-tools').click(); await sleep(500); }
  const mcpVal = document.querySelector('#setMcpServers')?.value ?? '';
  out.mcp = mcpVal === '' || mcpVal === '[]' ? '空（无外部工具服务）' : mcpVal.slice(0,60);
  const led = document.querySelector('#setTaskLedgerDir')?.value ?? '未找到控件';
  out.ledgerDir = led === '' ? '空（用默认目录）' : led;
  return JSON.stringify(out);
})()
