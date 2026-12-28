'use strict';

// 流程闸门：把“先看清楚 → 再真动手 → 再真验收 → 才算交付”做成硬约束。
// 参考的是热门技能框架那套「先澄清、再方案、再计划、按测试驱动做、最后评审」的思路，
// 但这里不照搬它的提示词，只取最关键的一条：阶段往前推进，必须有真实证据。
// 小模型最常见的毛病是“没改文件说改好了”“没跑过一次却说验收通过”，这里直接拦。

const toolAssert = require('./tool-assert');

const READ_TOOLS = new Set([
  'read_file', 'list_dir', 'glob_files', 'grep_files', 'file_info', 'code_outline',
  'project_index', 'document_extract', 'binary_inspect', 'media_probe', 'kb_search',
  'image_understand', 'music_analyze',
]);
const WRITE_TOOLS = new Set([
  'write_file', 'edit_file', 'multi_edit', 'code_task', 'apply_patch', 'move_file', 'delete_file',
]);
// 只有这几件工具算“真验收”：它们会真的跑起来、真的出画面、真的出报告。
const VERIFY_TOOLS = new Set([
  'run_tests', 'run_project', 'app_verify', 'apk_verify', 'web_render', 'web_autotest',
  'sandbox_doctor', 'sandbox_repair', 'security_audit', 'dependency_audit',
]);

// 模型爱用的“完成”口气。只认这些强信号，避免把普通叙述误判成完工宣告。
const DONE_CLAIM = /(?:已经|已)(?:全部)?(?:完成|做好|改好|修好|实现|加上|通过|就绪)|搞定了|大功告成|做完了|全部完成|可以(?:直接)?(?:交付|上线|使用|安装)|验收通过|测试(?:全部)?通过|功能正常可用|(?:修改|改动|开发|实现|修复|接入|升级|更新|新增|替换)(?:已)?完成|(?:修改|改动|开发|实现|修复)(?:已经|已)(?:好|完)/;
// “改了文件”的口气。
const EDIT_CLAIM = /(?:已经|已)(?:成功)?(?:写入|写回|保存|追加|添加|修改|更新|删除|创建|生成|新建)|改好了|写好了|加上了|已(?:经)?(?:把|将)[^。\n]{0,20}?(?:改|换|替换|设置|调)(?:成|为)/;
// 任务里出现这些词，才说明本轮是在动代码/文件/程序，才需要走闸门。
const TASK_HINT = /文件|代码|项目|程序|功能|页面|脚本|安装包|打包|编译|运行|测试|修复|改一下|加一个|做一个|实现|部署|配置|接口|数据库|样式|界面/i;
// 明确叫我动手的词：出现就一定要走闸门。
const ACT_REQUEST = /帮我改|帮我做|帮我实现|帮我修|直接改|改一下|改掉|修复|修掉|加上|加个|删掉|删除|替换|生成一个|生成一个|写一个|写个|落地|接入|跑一遍|执行|开始做|动手|重做|优化一下|重构/;
// 只是在问“怎么做”的词：只有这类词、没有动手词时，按咨询处理，不该要求它验收。
const CONSULT = /怎么|如何|哪些|几步|步骤|流程|什么区别|有什么区别|是什么|为什么|能不能|可不可以|吗？|吗\?|介绍|说明一下|讲讲|大概要|需要走|要注意/;

function looksLikeWorkTask(text) {
  const s = String(text || '');
  if (!TASK_HINT.test(s)) return false;
  if (ACT_REQUEST.test(s)) return true;
  if (CONSULT.test(s)) return false;
  return true;
}

function create(opts) {
  const o = opts || {};
  const userText = String(o.userText || '');
  const writes = [];
  const verifies = [];
  const reads = [];
  const failedVerifies = [];
  // 写过哪些文件、写完之后有没有读回来核对。
  // 只做文本改动的任务，读回原文确认内容真的变了，也算一次真实核验，
  // 否则这类任务永远过不了闸门，只能被迫去跑毫不相关的测试。
  const writePaths = new Set();
  const rechecks = [];
  let touched = false;
  // 用命令行的方式改文件（比如写回重定向、改一行、复制粘贴）也算真实写盘，
  // 只是路径不好精确判断，那就退一步：之后只要读过一次文件，就算读回核对。
  const CMD_WRITE = /(?:^|[\s;&|])(?:sed\s+-i|tee|mv|cp|copy|move|rm|del|Set-Content|Out-File|New-Item)\b|>>?\s*\S|writeFileSync|write_text|\.write\(/i;
  let seq = 0;
  let lastWriteSeq = 0;
  let looseWrite = false;

  function note(name, args, result) {
    const n = String(name || '');
    if (!n) return;
    seq++;
    const ok = !(result && result.ok === false);
    const p = String((args && (args.path || args.file || args.target)) || '');
    if (READ_TOOLS.has(n)) {
      if (ok && seq > lastWriteSeq && (writePaths.has(p) || looseWrite)) rechecks.push(p || n);
      reads.push(n); touched = true; return;
    }
    if (WRITE_TOOLS.has(n)) {
      if (ok) {
        writes.push(n);
        lastWriteSeq = seq;
        if (p) writePaths.add(p);
        if (Array.isArray(args && args.edits)) {
          for (const e of args.edits) { if (e && e.path) writePaths.add(String(e.path)); }
        }
      }
      touched = true;
      return;
    }
    if (n === 'run_command') {
      const cmd = String((args && (args.command || args.cmd || args.script)) || '');
      if (ok && CMD_WRITE.test(cmd)) {
        writes.push('run_command');
        lastWriteSeq = seq;
        looseWrite = true;
      }
      touched = true;
      return;
    }
    if (VERIFY_TOOLS.has(n)) {
      touched = true;
      if (ok) verifies.push(n); else failedVerifies.push(n);
    }
  }

  function stage() {
    if (verifies.length) return 'verified';
    if (writes.length) return 'edited';
    if (reads.length) return 'explored';
    return 'start';
  }

  // 给模型的阶段提示。只讲事实与下一步门槛，不讲路线。
  function promptBlock() {
    if (!looksLikeWorkTask(userText) && !touched) return '';
    const s = stage();
    const lines = ['【流程状态】当前阶段：' + ({
      start: '还没动手', explored: '已经看过现场', edited: '已经改过东西', verified: '已经真验收过',
    }[s] || s)];
    if (writes.length) lines.push('- 本轮真实改动：' + writes.length + ' 次');
    if (verifies.length) lines.push('- 本轮真实验收：' + verifies.length + ' 次');
    if (failedVerifies.length) lines.push('- 本轮验收失败：' + failedVerifies.length + ' 次（失败要如实说，不许写成通过）');
    if (!verifies.length && !rechecks.length) lines.push('- 还没跑过一次真验收，也没把改过的文件读回来核对。想说“完成 / 可以交付 / 测试通过”之前，必须先真跑一次验收，或者至少把改过的文件读回来确认真变了。');
    if (!writes.length && s !== 'start') lines.push('- 还没写过任何文件。没落盘就不要说“已经改好”。');
    lines.push('- 只报真实发生的事：没做的别说做了，没跑的别说跑过。');
    return lines.join('\n');
  }

  // 校验最终回答：缺证据就返回不通过，并给出缺什么。
  function check(answer) {
    const text = String(answer || '');
    if (!text) return { ok: true };
    const isWork = looksLikeWorkTask(userText) || touched;
    if (!isWork) return { ok: true };
    const claimsDone = DONE_CLAIM.test(text);
    const claimsEdit = EDIT_CLAIM.test(text) || toolAssert.claimsFileChange(text);
    if (claimsEdit && !writes.length) {
      return {
        ok: false,
        code: 'no-write',
        reason: '这一轮没有任何一次真实写入，但回答里说已经改了文件。',
        missing: '先把改动真正落到文件上，再来说结果。',
      };
    }
    if (claimsDone && !verifies.length && !rechecks.length) {
      return {
        ok: false,
        code: 'no-verify',
        reason: '这一轮没有任何一次真实验收（没跑测试、没真的启动、没出画面、写完也没读回来核对），但回答里说完成了。',
        missing: '先真跑一次验收，或者把改过的文件读回来确认真变了，再下结论。',
      };
    }
    return { ok: true };
  }

  // 不通过时改写回答：把“完成”口气收掉，放到最前面说清楚，不让它冒充交付。
  function rewrite(answer, verdict) {
    const v = verdict || {};
    let body = String(answer || '');
    body = body
      .replace(/可以(?:直接)?交付/g, '还不能算交付')
      .replace(/验收通过/g, '尚未验收')
      .replace(/测试(?:全部)?通过/g, '尚未跑过测试')
      .replace(/功能正常可用/g, '功能还没验证过');
    const head = [
      '**这一步没过流程校验。**',
      '',
      '- ' + (v.reason || '证据不足。'),
      '- ' + (v.missing || '先把该做的做完。'),
      '',
      '下面是模型原本的回答，仅作参考：',
      '',
    ].join('\n');
    return head + body;
  }

  return {
    note,
    stage,
    promptBlock,
    check,
    rewrite,
    stats() { return { writes: writes.length, verifies: verifies.length, failedVerifies: failedVerifies.length, rechecks: rechecks.length, reads: reads.length, touched }; },
  };
}

module.exports = { create, looksLikeWorkTask, READ_TOOLS, WRITE_TOOLS, VERIFY_TOOLS };
