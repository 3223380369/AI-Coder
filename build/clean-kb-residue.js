// 清掉我们自己测试时塞进真实知识库的两条假资料（体检条目、差旅报销规定）
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');
app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(() => {
  store.init(app);
  const kb = require(P + 'core/kb');
  const target = ['体检条目', '差旅报销规定'];
  const out = [];
  const docs = kb.loadDocs();
  out.push('清理前：' + docs.map(d => d.title).join('、'));
  for (const d of docs) {
    if (target.includes(d.title)) { kb.removeDoc(d.id); out.push('已删：' + d.title); }
  }
  out.push('清理后：' + (kb.loadDocs().map(d => d.title).join('、') || '空'));
  console.log(out.join('\n'));
  app.exit(0);
});
