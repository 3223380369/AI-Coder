const fs = require('fs');
const pm = require('D:/codeagent/pc/core/project-memory.js');
const tl = require('D:/codeagent/pc/core/task-ledger.js');
const am = require('D:/codeagent/pc/core/agent-media.js');
const research = require('D:/codeagent/pc/core/research.js');

(async () => {
  const ws = 'D:/codeagent/build/memtest';
  fs.rmSync(ws, { recursive: true, force: true });
  fs.mkdirSync(ws, { recursive: true });
  for (let i = 1; i <= 6; i++) {
    await pm.remember(ws, {}, 'fact', '第' + i + '条：' + '很长很长的说明'.repeat(12));
  }
  const all = pm.block(ws, {});
  const two = pm.block(ws, { projectMemoryMaxItems: 2 });
  const cut = pm.block(ws, { projectMemoryInjectChars: 60 });
  console.log('项目记忆：不限 → ' + all.length + ' 字（' + (all.match(/\n- /g) || []).length + ' 条）');
  console.log('条数设 2 → ' + two.length + ' 字（' + (two.match(/\n- /g) || []).length + ' 条）');
  console.log('注入字数设 60 → ' + cut.length + ' 字');

  const alt = 'D:/codeagent/build/ledger-alt';
  fs.rmSync(alt, { recursive: true, force: true });
  await tl.create({ workspace: ws, goal: '验证台账目录设置', settings: { taskLedgerDir: alt } });
  const files = fs.existsSync(alt) ? fs.readdirSync(alt, { recursive: true }).filter(x => String(x).endsWith('.json')) : [];
  console.log('台账目录设成另外一处后，那里出现的台账文件：' + files.length + ' 个');

  const longPrompt = '请生成一张海边日落的图片，' + '细节描述'.repeat(200);
  console.log('媒体提示词：不限 → ' + am.promptText({}, longPrompt).length + ' 字；限 80 字 → ' + am.promptText({ mediaPromptChars: 80 }, longPrompt).length + ' 字');

  console.log('研究上限：摘要字数 ' + research.capOf({ researchDigestChars: 500 }, 'researchDigestChars')
    + '、摘要行数 ' + research.capOf({ researchDigestLines: 3 }, 'researchDigestLines')
    + '、正文抓取 ' + research.capOf({ researchDocsChars: 4000 }, 'researchDocsChars'));
  console.log('研究上限截断效果：' + research.capText('一二三四五六七八九十', 4));
})();
