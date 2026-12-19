'use strict';

// 工具自述核对：模型有时会在正文里“写出”一段看起来像工具调用与返回的内容，
// 但本轮其实一次工具都没执行。这种情况如果不标出来，用户会把编造的结果当成真实执行。
// 这里只做事实判断：本轮真实执行了几次工具、正文里有没有“工具结果”结构。
// 不猜模型意图，也不改写答复，只给界面一个可信标记。

// 强信号：只有工具返回里才会出现的成功标志
const STRONG = /"success"\s*:\s*true|"ok"\s*:\s*true|"tool_calls?"|工具调用结果|调用成功|执行成功/i;

// 键值结构：模型写出来的 JSON 片段可能被截断，不能只认完整花括号
function kvCount(s) {
  const m = String(s || '').match(/["'][a-zA-Z_][\w-]*["']\s*:/g);
  return m ? m.length : 0;
}

function looksLikeToolOutput(text) {
  const s = String(text || '');
  if (!s) return false;
  if (!STRONG.test(s)) return false;
  // 至少要有键值结构，纯文字说“调用成功”不算工具返回，避免误判
  return kvCount(s) >= 1;
}

// 第二种自述：正文说“已经写入/已追加到某文件”，但其实一次写盘工具都没跑。
// 只在“改文件”场景用，避免把普通聊天里的“已更新”误判成造假。
const FILE_HINT = /[\w\-./\\]+\.(?:md|txt|js|mjs|cjs|ts|tsx|jsx|json|html|css|py|java|kt|c|cc|cpp|h|hpp|yml|yaml|xml|csv|sh|ps1|gradle|toml|ini)/i;
const CHANGE_CLAIM = /(?:已(?:经)?(?:成功)?(?:写入|写回|保存|追加|添加|修改|更新|删除|创建|生成))|(?:已(?:经)?(?:成功)?(?:将|把)[^。\n]{0,30}?(?:写入|保存|追加|添加|修改|更新|删除|创建|生成))/;

function claimsFileChange(text) {
  const s = String(text || '');
  if (!s) return false;
  if (!CHANGE_CLAIM.test(s)) return false;
  return FILE_HINT.test(s) || /文件/.test(s);
}

function analyze(opts) {
  const o = opts || {};
  const tools = Array.isArray(o.tools) ? o.tools : [];
  const text = String(o.text || '');
  const executed = tools.length;
  const failed = tools.filter(t => t && t.result && t.result.ok === false).length;
  if (executed > 0) {
    return { level: 'ok', executed, failed, claimed: false, note: '本轮真实执行 ' + executed + ' 次工具' + (failed ? '，失败 ' + failed + ' 次' : '') };
  }
  if (looksLikeToolOutput(text)) {
    return {
      level: 'warn', executed: 0, failed: 0, claimed: true,
      note: '⚠ 本轮没有真正执行任何工具，上面的工具结果来自模型自述，不能当作已完成凭据',
    };
  }
  if (claimsFileChange(text)) {
    return {
      level: 'warn', executed: 0, failed: 0, claimed: true,
      note: '⚠ 正文说文件已改，但本轮一次写盘都没发生；以磁盘上的真实内容为准',
    };
  }
  return { level: 'none', executed: 0, failed: 0, claimed: false, note: '' };
}

module.exports = { analyze, looksLikeToolOutput, claimsFileChange };
