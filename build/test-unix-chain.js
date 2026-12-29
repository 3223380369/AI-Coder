const fs = require('fs');
const r = require('D:/codeagent/pc/core/runner');

(async () => {
  const dir = 'D:/codeagent/build';
  fs.writeFileSync(dir + '/测试源.txt', '这是源文件内容\n第二行\n', 'utf8');
  try { fs.unlinkSync(dir + '/测试目标.txt'); } catch (_) {}

  console.log('翻译结果：' + r.translateUnix('cp 测试源.txt 测试目标.txt'));

  const a = await r.runCommand('cp 测试源.txt 测试目标.txt', dir, 30000, {});
  console.log('复制命令 -> ok=' + a.ok + ' 输出=' + JSON.stringify(a.output));
  console.log('目标文件存在=' + fs.existsSync(dir + '/测试目标.txt')
    + ' 内容=' + JSON.stringify(fs.existsSync(dir + '/测试目标.txt') ? fs.readFileSync(dir + '/测试目标.txt', 'utf8') : null));

  const b = await r.runCommand('ls', dir, 30000, {});
  console.log('列目录 -> ok=' + b.ok + ' 前80字=' + JSON.stringify(String(b.output).slice(0, 80)));

  const c = await r.runCommand('grep -c 第二行 测试源.txt', dir, 30000, {});
  console.log('按内容搜 -> ok=' + c.ok + ' 输出=' + JSON.stringify(String(c.output).trim()));

  const d = await r.runCommand('mv 测试目标.txt 测试改名.txt', dir, 30000, {});
  console.log('改名 -> ok=' + d.ok + ' 存在=' + fs.existsSync(dir + '/测试改名.txt'));

  const e = await r.runCommand('rm -f 测试改名.txt 测试源.txt', dir, 30000, {});
  console.log('删除 -> ok=' + e.ok + ' 残留=' + fs.existsSync(dir + '/测试改名.txt') + '/' + fs.existsSync(dir + '/测试源.txt'));

  const f = await r.runCommand('rm -rf /', dir, 10000, {});
  console.log('危险命令拦截 -> ok=' + f.ok + ' 提示=' + JSON.stringify(String(f.output).slice(0, 60)));
})();
