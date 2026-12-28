'use strict';

// 网页编号清单自测：真开 Edge/Chrome 内核，验四件事。
// 一、能列出一份带编号的清单；二、能按编号填字；三、能按编号点击；四、点不存在的编号会老实说没有。
// 这台机器上没装 Edge 或 Chrome 时跳过（不算通过）。

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const tool = require('../tools/web_autotest');

function hasBrowser() {
  const env = process.env || {};
  const roots = [env['PROGRAMFILES(X86)'], env.ProgramFiles, env.PROGRAMFILES, env.LOCALAPPDATA].filter(Boolean);
  const list = [];
  for (const r of roots) {
    list.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    list.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  list.push('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
  list.push('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
  list.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  list.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  list.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  return list.some(p => { try { return fs.existsSync(p); } catch (_) { return false; } });
}

const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>自检页</title></head><body>
<h1>自检页</h1>
<button id="b1" onclick="document.title='点了二号'">二号按钮</button>
<a href="#x">一个链接</a>
<input id="t1" placeholder="在这里输入">
<select id="s1"><option>甲</option><option>乙</option></select>
<div id="hidden" style="display:none"><button>看不见的按钮</button></div>
<button disabled>点不动的按钮</button>
</body></html>`;

async function main() {
  if (!hasBrowser()) {
    console.log('跳过：这台机器上没有 Edge 或 Chrome，无法做网页自测');
    return;
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wat-'));
  const page = path.join(root, 'selfcheck.html');
  fs.writeFileSync(page, HTML, 'utf8');
  const ctx = { workspace: root };

  // 一、清单列得出来：按钮、链接、输入框、下拉都要在，隐藏的和禁用的不算。
  const r1 = await tool.run({
    target: 'selfcheck.html',
    steps: [{ type: 'snap' }],
    out_dir: 'shots/a',
  }, ctx);
  assert.ok(r1.ok, '要清单失败：' + r1.output);
  const list = String(r1.snap || '');
  assert.ok(/共 \d+ 个/.test(list), '清单里没写共几个：' + list);
  assert.ok(list.includes('二号按钮'), '清单里没列出按钮：' + list);
  assert.ok(list.includes('一个链接'), '清单里没列出链接：' + list);
  assert.ok(list.includes('在这里输入'), '清单里没列出输入框：' + list);
  assert.ok(list.includes('甲'), '清单里没列出下拉：' + list);
  assert.ok(!list.includes('看不见的按钮'), '隐藏的按钮不该出现在清单里：' + list);
  console.log('PASS 编号清单列得出来：\n' + list);

  // 二、按编号填字：找到输入框那一条的编号，填完读回来。
  const lines = list.split('\n');
  const findNo = (kw) => {
    const hit = lines.find(l => /^\d+\./.test(l.trim()) && l.includes(kw));
    return hit ? Number(hit.trim().split('.')[0]) : 0;
  };
  const noInput = findNo('在这里输入');
  assert.ok(noInput > 0, '没在清单里找到输入框编号');
  const r2 = await tool.run({
    target: 'selfcheck.html',
    steps: [
      { type: 'snap' },
      { type: 'fill', ref: noInput, text: '自检文字' },
      { type: 'eval', expression: 'document.querySelector("[placeholder=\'在这里输入\']").value' },
    ],
    out_dir: 'shots/b',
  }, ctx);
  assert.ok(r2.ok, '填字失败：' + r2.output);
  const filled = (r2.data || []).find(x => x.step === 'eval');
  assert.ok(filled && String(filled.value) === '自检文字', '填进去的文字读回来不对：' + JSON.stringify(filled));

  // 三、按编号点击：点按钮后标题要变。
  const noBtn = findNo('二号按钮');
  assert.ok(noBtn > 0, '没在清单里找到按钮编号');
  const r3 = await tool.run({
    target: 'selfcheck.html',
    steps: [
      { type: 'snap' },
      { type: 'click', ref: noBtn },
      { type: 'eval', expression: 'document.title' },
    ],
    out_dir: 'shots/c',
  }, ctx);
  assert.ok(r3.ok, '点击失败：' + r3.output);
  const title = (r3.data || []).find(x => x.step === 'eval');
  assert.ok(title && String(title.value).includes('点了二号'), '点完标题没变：' + JSON.stringify(title));

  // 四、点不存在的编号：要说清楚没有，不能假装成功。
  const r4 = await tool.run({
    target: 'selfcheck.html',
    steps: [{ type: 'snap' }, { type: 'click', ref: 99 }],
    out_dir: 'shots/d',
  }, ctx);
  assert.ok(r4.ok, '点空编号这一步整个失败了：' + r4.output);
  const bad = (r4.data || []).find(x => x.step === 'click' && x.ref === 99);
  assert.ok(bad && String(bad.result).includes('没有第 99 号'), '点不存在的编号没老实交代：' + JSON.stringify(bad));

  // 五、下拉也要能按文字选中。
  const noSelect = findNo('甲');
  const r5 = await tool.run({
    target: 'selfcheck.html',
    steps: [{ type: 'snap' }, { type: 'fill', ref: noSelect, text: '乙' }],
    out_dir: 'shots/e',
  }, ctx);
  assert.ok(r5.ok, '选下拉失败：' + r5.output);
  const sel = (r5.data || []).find(x => x.step === 'fill');
  assert.ok(sel && String(sel.result).includes('乙'), '下拉没选上乙：' + JSON.stringify(sel));

  console.log('PASS 按编号填字：第 ' + noInput + ' 号填「自检文字」读回来对得上');
  console.log('PASS 按编号点击：第 ' + noBtn + ' 号按钮点完标题变成「点了二号」');
  console.log('PASS 点不存在的编号会说清楚：' + bad.result);
  console.log('PASS 下拉按文字选：' + sel.result);

  try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) {}
}

main().catch(e => {
  console.error('FAIL ' + (e && e.message || e));
  process.exit(1);
});
