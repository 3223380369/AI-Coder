'use strict';

// 登录状态共享自测：用一个本地假网站真验一遍。
// 假网站的逻辑：访问 /login 会发一张票（cookie）；访问 /secret 时带着票才给看“机密内容”，
// 没带票只给一句“请先登录”。然后就靠这个判断 AI 到底看没看到登录后的东西。

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');

const autotest = require('../tools/web_autotest');
const webLogin = require('../tools/web_login');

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

function startServer() {
  const server = http.createServer((req, res) => {
    const cookie = String(req.headers.cookie || '');
    if (req.url.indexOf('/login') === 0) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'sid=ok-123; Path=/; Max-Age=86400',
      });
      res.end('<html><head><meta charset="utf-8"><title>登录成功</title></head><body>已经登录了</body></html>');
      return;
    }
    if (req.url.indexOf('/secret') === 0) {
      const ok = /(^|;\s*)sid=ok-123(;|$)/.test(cookie);
      res.writeHead(ok ? 200 : 401, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><head><meta charset="utf-8"><title>私密页</title></head><body>'
        + (ok ? '机密内容：这是登录后才看得到的文字' : '请先登录')
        + '</body></html>');
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('没有这个页面');
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function main() {
  if (!hasBrowser()) {
    console.log('跳过：这台机器上没有 Edge 或 Chrome');
    return;
  }
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-'));
  process.env.AICODER_BROWSER_PROFILE = profileDir;
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
  const ctx = { workspace };
  const { server, port } = await startServer();
  const base = 'http://127.0.0.1:' + port;

  try {
    // 一、没登录时：私密页只给“请先登录”，看不到机密内容。
    const before = await autotest.run({ target: base + '/secret', steps: [{ type: 'text' }], out_dir: 'shots/a' }, ctx);
    assert.ok(before.ok, '没登录那次运行失败：' + before.output);
    assert.ok(before.text.includes('请先登录'), '没登录居然看到了内容：' + before.text);
    assert.ok(!before.text.includes('机密内容'), '没登录就看到了机密内容，说明隔离不住：' + before.text);

    // 二、模拟用户在登录窗口里登录：带上档案访问 /login，把票收下。
    const login = await autotest.run({ target: base + '/login', login: true, steps: [{ type: 'text' }], out_dir: 'shots/b' }, ctx);
    assert.ok(login.ok, '登录那次运行失败：' + login.output);

    // 三、另起一个进程看私密页，带登录状态：必须看到机密内容。
    const after = await autotest.run({ target: base + '/secret', login: true, steps: [{ type: 'text' }], out_dir: 'shots/c' }, ctx);
    assert.ok(after.ok, '带登录状态那次运行失败：' + after.output);
    assert.ok(after.text.includes('机密内容'), '带了登录状态还是看不到，登录态没接上：' + after.text);

    // 四、不带登录状态再跑一次：应该回到“请先登录”，证明日常默认还是干净的。
    const clean = await autotest.run({ target: base + '/secret', steps: [{ type: 'text' }], out_dir: 'shots/d' }, ctx);
    assert.ok(clean.text.includes('请先登录'), '不带登录状态居然也看到内容了，说明档案没隔离：' + clean.text);

    // 五、查登录状态：要能报出 127.0.0.1 这个站点有票。
    const st = await webLogin.run({ action: 'status' });
    assert.ok(st.ok, '查登录状态失败：' + st.output);
    assert.ok(st.output.includes('127.0.0.1'), '登录状态里没报出刚才那个站：' + st.output);

    // 六、清空登录状态后，档案目录没了。
    const cl = await webLogin.run({ action: 'clear' });
    assert.ok(cl.ok, '清空失败：' + cl.output);
    assert.ok(!fs.existsSync(profileDir) || fs.readdirSync(profileDir).length === 0, '清空后档案目录还在且有内容');

    console.log('PASS 没登录时看不到登录后内容（只看到「请先登录」）');
    console.log('PASS 登录一次后，另起进程带上登录状态能看到「机密内容」');
    console.log('PASS 不带登录状态时依然是干净档案（还是「请先登录」）');
    console.log('PASS 查登录状态能报出站点：' + String(st.output).split('\n')[1]);
    console.log('PASS 一键清空后档案目录已空');
  } finally {
    try { server.close(); } catch (_) {}
    try { fs.rmSync(workspace, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) {}
    delete process.env.AICODER_BROWSER_PROFILE;
  }
}

main().catch(e => {
  console.error('FAIL ' + (e && e.message || e));
  process.exit(1);
});
