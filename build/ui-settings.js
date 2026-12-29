'use strict';
// 设置页全量盘点：每张卡片有哪些控件、有没有绑定、有没有没人管的控件。
const http = require('http');
const fs = require('fs');
function g(u) { return new Promise((s, j) => { http.get(u, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { s(JSON.parse(b)); } catch (e) { j(e); } }); }).on('error', j); }); }

(async () => {
  const l = await g('http://127.0.0.1:9222/json/list');
  const p = l.find(x => x.url.includes('index.html'));
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  let i = 0; const P = new Map();
  ws.addEventListener('message', m => { const o = JSON.parse(m.data); if (o.id && P.has(o.id)) { P.get(o.id)(o); P.delete(o.id); } });
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  const send = (m, pm) => new Promise(res => { const k = ++i; P.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: pm })); });
  const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return '__ERR__' + (r.result.exceptionDetails.text || ''); return r.result && r.result.result ? r.result.result.value : null; };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  await ev(`document.querySelector('[data-view="settings"]').click()`);
  await wait(2500);

  const data = await ev(`(() => {
    const cards = [...document.querySelectorAll('[id^="card-"]')];
    const out = cards.map(c => {
      const ctrls = [...c.querySelectorAll('input,select,textarea,button')];
      const items = ctrls.map(e => ({
        id: e.id || '',
        tag: e.tagName,
        type: e.getAttribute('type') || '',
        name: (e.getAttribute('data-key') || e.getAttribute('name') || '').slice(0, 30),
      }));
      return {
        card: c.id,
        title: (c.querySelector('h2,h3,.card-title,.sec-title') || {}).textContent ? (c.querySelector('h2,h3,.card-title,.sec-title').textContent || '').trim().slice(0, 24) : '',
        total: ctrls.length,
        noId: items.filter(x => !x.id).length,
        sample: items.slice(0, 8).map(x => (x.id || '(无编号)') + '/' + x.tag + (x.type ? '/' + x.type : '')),
      };
    });
    return {
      cardCount: cards.length,
      cards: out,
      totalCtrls: out.reduce((a, b) => a + b.total, 0),
      totalNoId: out.reduce((a, b) => a + b.noId, 0),
      envCheckLen: (document.getElementById('envCheckBox') || {}).textContent ? document.getElementById('envCheckBox').textContent.replace(/\s+/g, ' ').length : 0,
    };
  })()`);

  console.log('设置页卡片数：' + data.cardCount + '，控件总数：' + data.totalCtrls + '，没有编号的控件：' + data.totalNoId);
  for (const c of data.cards) {
    console.log('· ' + c.card + '（' + (c.title || '无标题') + '）控件 ' + c.total + ' 个，无编号 ' + c.noId + '　例：' + c.sample.join('、'));
  }
  console.log('环境自检文字长度：' + data.envCheckLen);
  fs.writeFileSync('D:/codeagent/smoke/ui-settings.json', JSON.stringify(data, null, 2), 'utf8');
  ws.close(); process.exit(0);
})().catch(e => { console.log('出错：' + String(e && e.message || e)); process.exit(1); });
