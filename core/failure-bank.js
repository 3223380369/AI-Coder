'use strict';

// 失败分类：一次工具调用失败，到底是谁的问题。
// 分四类，划分依据是「改哪里能修好」，不是按报错原文好看不好看：
//   model  模型不会：话没听懂、格式写错、该给答案却去调工具
//   tool   工具没给到：有专用工具却没用上、工具本身功能缺一块
//   shell  壳逻辑错：重复重试、空回答收尾、路由把工具藏了、参数没兜住
//   env    环境缺东西：命令不存在、运行时缺、文件不是他以为的那个
// 这个分类直接对应用户今天的三个痛点，也对应 AutoFA 那套「区分模型错还是壳错」。

const RULES = [
  // 环境：命令根本不存在（今天实测到的 cp / 'cp' 不是内部或外部命令）
  { kind: 'env', re: /不是内部或外部命令|command not found|is not recognized|ENOENT|不是可运行的|系统找不到指定的(文件|路径)/i, why: '环境里没有这条命令或这个文件' },
  // 环境：运行时、依赖缺失
  { kind: 'env', re: /没有可用的\s*PDF|缺(少)?运行(时)?|not installed|未安装|python.*not found|node.*not found/i, why: '缺少运行时或依赖' },
  // 壳：工具没被放出来（路由把专用工具藏了，模型只能用通用命令硬凑）
  { kind: 'shell', re: /未在本轮暴露|不在本轮|本轮只能调用|没有这个工具|未知工具|unknown tool/i, why: '这一轮没把这个工具放出来' },
  // 壳：重复读同一个文件、重复重试
  { kind: 'shell', re: /已经读过了|不要再重复读|已经连续两次读不到|别再用不同起始行号/i, why: '重复动作被拦下' },
  // 壳：参数没兜住
  { kind: 'shell', re: /缺少文件名|参数.*(为空|缺失)|必须传|需要.*参数/i, why: '参数没兜住' },
  // 模型：自己写错了格式/语法
  { kind: 'model', re: /语法错误|SyntaxError|解析失败|格式错误|JSON.*(错误|invalid)/i, why: '模型给的格式不对' },
  // 模型：自己造标签、自说自话
  { kind: 'model', re: /自造标签|标签.*不认|没执行任何工具/i, why: '模型没按约定的调用格式写' },
  // 超时
  { kind: 'env', re: /超时|timeout|timed out/i, why: '执行超时' },
];

function classify(one) {
  const o = one || {};
  const err = String(o.error || '') + ' ' + String(o.output || '');
  const ok = o.ok !== false;
  // 成功但一个字都没输出：不是执行成功，是壳把结果丢了（今天第 2、3、4 题就是这个）
  if (ok && String(o.output || '').trim() === '' && o.expectOutput) {
    return { kind: 'shell', why: '执行成功但没有任何输出，结果被吞了' };
  }
  for (const r of RULES) {
    if (r.re.test(err)) return { kind: r.kind, why: r.why };
  }
  if (!ok) return { kind: 'model', why: '没匹配到已知形态的失败' };
  return { kind: '', why: '' };
}

// 一批调用里的结构性问题：同一个工具连续失败、同一文件反复读、整轮零输出
function patterns(list) {
  const out = [];
  const arr = Array.isArray(list) ? list : [];
  let streak = 0;
  let streakTool = '';
  for (const t of arr) {
    const same = t && t.tool === streakTool;
    if (t && t.ok === false) {
      streak = same ? streak + 1 : 1;
      streakTool = t.tool;
      if (streak === 3) out.push({ kind: 'shell', why: '同一个工具连续失败三次以上：' + streakTool, tool: streakTool });
    } else {
      streak = 0;
      streakTool = '';
    }
  }
  const reads = arr.filter(t => t && t.tool === 'read_file');
  if (reads.length >= 3) {
    const same = reads.filter(t => t && t.args && t.args === reads[0].args).length;
    if (same >= 3) out.push({ kind: 'shell', why: '同一个文件的同一段被读了 ' + same + ' 次' });
  }
  const anyOk = arr.some(t => t && t.ok !== false);
  const allEmpty = arr.length > 0 && arr.every(t => String((t && t.output) || '').trim() === '');
  if (anyOk && allEmpty) out.push({ kind: 'shell', why: '这一轮所有工具都执行了，但没有任何输出内容' });
  return out;
}

function summarize(list) {
  const arr = Array.isArray(list) ? list : [];
  const byKind = { model: 0, tool: 0, shell: 0, env: 0, '': 0 };
  const items = [];
  for (const t of arr) {
    if (!t || t.ok !== false) continue;
    const c = classify(t);
    byKind[c.kind || ''] = (byKind[c.kind || ''] || 0) + 1;
    items.push({ tool: t.tool, kind: c.kind, why: c.why, error: String(t.error || '').slice(0, 160) });
  }
  const pats = patterns(arr);
  for (const p of pats) byKind[p.kind] = (byKind[p.kind] || 0) + 1;
  return { byKind, failures: items, patterns: pats, total: arr.length };
}

module.exports = { classify, patterns, summarize, RULES };
