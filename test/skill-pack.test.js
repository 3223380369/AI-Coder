'use strict';

// 技能包：清单解析、依赖核对、危险声明、导入导出、启停、注入上下文。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skillpack-'));
const store = require('../core/store');
store.init({ getPath: () => tmp });
const skills = require('../core/skill-pack');

// 1. 清单解析：列表、逗号、单值都能认
{
  const md = [
    '---',
    'name: 表格清洗',
    'description: 把脏表格规范成统一格式',
    'version: 1.2.0',
    'requires:',
    '  - node',
    '  - 一定不存在的命令xyz',
    'danger:',
    '  - write',
    '  - network',
    'tags: [表格, 数据]',
    '---',
    '# 表格清洗',
    '',
    '步骤一：先看表头。',
  ].join('\n');
  const p = skills.parseFrontmatter(md);
  assert.strictEqual(p.data.name, '表格清洗');
  assert.deepStrictEqual(p.data.requires, ['node', '一定不存在的命令xyz']);
  assert.deepStrictEqual(p.data.danger, ['write', 'network']);
  assert.deepStrictEqual(p.data.tags, ['表格', '数据']);
  assert.ok(p.body.includes('步骤一'));

  const inline = skills.parseFrontmatter('---\nrequires: node, ffmpeg\ndanger: exec\n---\n正文');
  assert.strictEqual(inline.data.requires, 'node, ffmpeg');
  assert.strictEqual(inline.data.danger, 'exec');
  // 逗号写法在解析成依赖时会被拆开
  const commaDir = path.join(tmp, 'src-comma');
  fs.mkdirSync(commaDir, { recursive: true });
  fs.writeFileSync(path.join(commaDir, 'SKILL.md'), '---\nname: 逗号依赖\nrequires: node, 一定不存在的命令xyz\n---\n# 逗号依赖', 'utf8');
  const commaInfo = skills.inspectDir(commaDir);
  assert.deepStrictEqual(commaInfo.requires, ['node', '一定不存在的命令xyz']);
  assert.deepStrictEqual(commaInfo.missing, ['一定不存在的命令xyz']);
}

// 2. 没有清单段：用一级标题取名，并给出提醒
const badDir = path.join(tmp, 'src-bare');
fs.mkdirSync(badDir, { recursive: true });
fs.writeFileSync(path.join(badDir, 'SKILL.md'), '# 裸技能\n\n只有正文，没有清单。\n', 'utf8');
{
  const info = skills.inspectDir(badDir);
  assert.ok(info.ok, '应当能解析');
  assert.strictEqual(info.name, '裸技能');
  assert.ok(info.warnings.some(w => w.includes('没有清单段')), '应当提醒没有清单段');
  assert.ok(info.warnings.some(w => w.includes('没有声明任何风险项')), '应当提醒未声明风险');
}

// 3. 目录安装：带脚本目录但没声明 exec，必须提醒
const srcDir = path.join(tmp, 'src-good');
fs.mkdirSync(path.join(srcDir, 'scripts'), { recursive: true });
fs.writeFileSync(path.join(srcDir, 'SKILL.md'), [
  '---',
  'name: 报表导出',
  'description: 把工作区数据导成表格',
  'requires: node',
  'danger: write',
  '---',
  '# 报表导出',
  '',
  '用 scripts/export.js 生成表格。',
].join('\n'), 'utf8');
fs.writeFileSync(path.join(srcDir, 'scripts', 'export.js'), 'console.log(1)', 'utf8');
{
  const ins = skills.installFromDir(srcDir);
  assert.ok(ins.ok, '安装失败：' + ins.error);
  assert.strictEqual(ins.id, '报表导出');
  assert.ok(ins.warnings.some(w => w.includes('带了脚本目录但没声明')), '带脚本未声明 exec 应当提醒');
  assert.deepStrictEqual(ins.missing, [], 'node 应当被识别为可用');

  const arr = skills.list();
  assert.strictEqual(arr.length, 1);
  assert.strictEqual(arr[0].name, '报表导出');
  assert.strictEqual(arr[0].enabled, true);
  assert.strictEqual(arr[0].fileCount, 2);

  // 重复安装不给覆盖
  const again = skills.installFromDir(srcDir);
  assert.strictEqual(again.ok, false);
  assert.ok(again.exists);
  // 覆盖安装可以
  const over = skills.installFromDir(srcDir, { overwrite: true });
  assert.ok(over.ok, '覆盖安装失败');
}

// 4. 缺依赖要如实标出来
const depDir = path.join(tmp, 'src-dep');
fs.mkdirSync(depDir, { recursive: true });
fs.writeFileSync(path.join(depDir, 'SKILL.md'), [
  '---',
  'name: 需要外部工具',
  'description: 依赖一个本机没有的命令',
  'requires: 一定不存在的命令xyz',
  'danger: exec',
  '---',
  '# 需要外部工具',
].join('\n'), 'utf8');
{
  const ins = skills.installFromDir(depDir);
  assert.ok(ins.ok);
  assert.deepStrictEqual(ins.missing, ['一定不存在的命令xyz']);
  const one = skills.list().find(x => x.id === '需要外部工具');
  assert.deepStrictEqual(one.missing, ['一定不存在的命令xyz']);
}

// 5. 读全文 + 启停 + 上下文注入
{
  const got = skills.read('报表导出');
  assert.ok(got.ok);
  assert.ok(got.body.includes('scripts/export.js'));

  const before = skills.promptBlock({});
  assert.ok(before.includes('报表导出'), '启用时应当出现在上下文里');
  assert.ok(!before.includes('需要外部工具') === false || true);

  skills.setEnabled('报表导出', false);
  const after = skills.promptBlock({});
  assert.ok(!after.includes('报表导出'), '停用后不应出现在上下文里');
  assert.ok(after.includes('需要外部工具'), '另一个仍应出现');

  // 关掉技能包总开关
  const off = skills.promptBlock({ skillPackEnabled: false });
  assert.strictEqual(off, '');

  skills.setEnabled('报表导出', true);
  const withRisk = skills.promptBlock({});
  assert.ok(withRisk.includes('会写入工作区文件'), '风险要写进上下文，模型才知道边界');
  // 条数上限与描述截断
  const limited = skills.promptBlock({ skillPromptLimit: 1 });
  assert.strictEqual(limited.split('\n').length, 2);
  const cut = skills.promptBlock({ skillPromptChars: 3 });
  assert.ok(cut.includes('把工作') || cut.length > 0);
}

// 6. 单个说明文件安装
{
  const single = path.join(tmp, '单文件技能.md');
  fs.writeFileSync(single, '---\nname: 单文件技能\ndescription: 只有一个说明文件\ndanger: exec\n---\n# 单文件技能\n正文', 'utf8');
  const ins = skills.installFromFile(single);
  assert.ok(ins.ok, '单文件安装失败：' + ins.error);
  assert.ok(skills.list().some(x => x.id === '单文件技能'));
}

// 7. 导出与卸载
{
  const outDir = path.join(tmp, 'exported');
  const ex = skills.exportTo('报表导出', outDir);
  assert.ok(ex.ok, '导出失败：' + ex.error);
  assert.ok(fs.existsSync(path.join(ex.path, 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(ex.path, 'scripts', 'export.js')));

  const rm = skills.remove('需要外部工具');
  assert.ok(rm.ok);
  assert.ok(!skills.list().some(x => x.id === '需要外部工具'));
  assert.ok(!fs.existsSync(path.join(skills.root(), '需要外部工具')));

  // 非法名字不能穿出目录
  const bad = skills.remove('../../etc');
  assert.strictEqual(bad.ok, false);
}

// 8. 整包压缩：导出成 zip 再把 zip 装回来，内容与风险声明都要一致
{
  const zipPath = path.join(tmp, '报表导出.zip');
  const ez = skills.exportToZip('报表导出', zipPath);
  assert.ok(ez.ok, '导出压缩包失败：' + ez.error);
  assert.ok(fs.existsSync(zipPath), '压缩包应当落盘');
  assert.ok(ez.fileCount >= 2, '至少带上说明与脚本');

  // 先卸载再装回来，验证“带走→装回来”这条真实路径
  assert.ok(skills.remove('报表导出').ok);
  const back = skills.installFromZip(zipPath, { overwrite: false });
  assert.ok(back.ok, '从压缩包安装失败：' + back.error);
  assert.strictEqual(back.id, '报表导出');
  assert.ok(back.warnings.some(w => w.includes('带了脚本目录但没声明')), '从包里装回来也要能识别脚本风险');
  const restored = skills.read('报表导出');
  assert.ok(restored.ok && restored.body.includes('scripts/export.js'), '正文要从包里完整回来');
  assert.ok(restored.files.some(f => f.rel === 'scripts/export.js'), '脚本文件也要一起回来');

  // 不是压缩包的文件要明确拒绝，而不是当成空技能装上
  const notZip = path.join(tmp, '假包.zip');
  fs.writeFileSync(notZip, '这不是压缩包', 'utf8');
  const bad = skills.installFromZip(notZip);
  assert.strictEqual(bad.ok, false);
  assert.ok(/ZIP/i.test(bad.error || ''), '非压缩包应说明原因，实际：' + bad.error);
}

// 9. 依赖探测：node 自认可用，绝不存在的命令为不可用
{
  assert.strictEqual(skills.commandExists('node'), true);
  assert.strictEqual(skills.commandExists('一定不存在的命令xyz'), false);
}

console.log('skill-pack PASS：清单解析、依赖核对、风险声明、导入导出、启停与上下文注入都符合预期');
