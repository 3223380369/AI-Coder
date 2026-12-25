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

// 第三种自述：直接断言本机有什么文件，但本轮既没查目录也没读文件。
// 这是最容易骗过人的一类——话写得很自然，没有"工具结果"的样子。
// 只在能拿到真实数据时核对：把正文里提到的文件名逐个去真实结果里找，找不到就算无来源。
const NAME_TOKEN = /[\w\u4e00-\u9fa5][\w\-.\u4e00-\u9fa5]*\.(?:properties|gradle|yaml|json|html|mjs|cjs|tsx|jsx|java|conf|toml|cpp|hpp|yml|css|csv|ini|log|ps1|bat|xml|md|js|ts|py|kt|cc|h|sh|c)(?![A-Za-z0-9])/gi;
const PLACEHOLDER = /^(?:x+|example|sample|test|demo|\*|\.\.\.)/i;
// 这些写法看起来像文件名，其实不是“本机上的文件”：框架名、控制台输出、泛指清单文件。
// 不排掉的话，一段正常脚本会被报成“正文提到 3 个本轮没查到的文件：Node.js、readFiles.js、console.log”。
const NOT_A_FILE = /^(?:node|vue|react|next|nuxt|three|d3|express|angular|socket|phaser|ember|backbone|jquery|moment|axios|webpack|vite|rollup|babel|eslint|prettier|electron|tauri|chart|p5|anime|gsap)\.js$|^console\.(?:log|error|warn|info)$|^(?:package|package-lock|tsconfig|jsconfig|composer|manifest|requirements)\.(?:json|lock|xml|txt)$/i;
const fs = require('fs');

function stripLinks(s) {
  return String(s || '').replace(/https?:\/\/[^\s）)】\]]+/g, ' ');
}

// “如果有 build.gradle 就……”这类句子是在讲通用做法，不是在说本机真有这个文件。
// 只看名字不看语境，会把假设、举例、建议全当成编造，反过来变成假警报。
const HEDGE = /(?:例如|比如|譬如|假如|如果|若是|倘若|类似于|这类|这类文件|通常|一般|大体|多数|常见|可能|也许|大概|大致|建议|应当|应该|可以考虑|需要检查|检查是否|确认是否|是否(?:有|存在)|有没有|或|以及|保存为|另存为|存成|写成|命名为|命名为|导出为|下载为|放到|放在)/;

function sentenceOf(text, name) {
  const s = String(text || '');
  const idx = s.indexOf(name);
  if (idx < 0) return '';
  const seps = ['。', '！', '？', '\n', '；', ';'];
  let start = -1;
  for (const ch of seps) start = Math.max(start, s.lastIndexOf(ch, idx));
  let end = s.length;
  for (const ch of seps) {
    const i = s.indexOf(ch, idx);
    if (i >= 0 && i < end) end = i;
  }
  return s.slice(start + 1, end);
}

// 返回正文里"查不到来源"的文件名；evidence 为空表示本轮没有可对照的真实数据，直接跳过。
function checkFileClaims(text, evidence) {
  const ev = String(evidence || '').toLowerCase();
  if (!ev) return { checked: 0, missing: [] };
  // 代码块里的 console.log、node.js 之类是程序写法，不是“断言本机有这个文件”，先整段剔掉。
  const plain = String(stripLinks(text)).replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const names = Array.from(new Set((plain.match(NAME_TOKEN) || []).map(s => s.trim())))
    .filter(n => n && n.length <= 80 && !PLACEHOLDER.test(n) && !NOT_A_FILE.test(n));
  const missing = names.filter(n => {
    if (ev.includes(n.toLowerCase())) return false;
    return !HEDGE.test(sentenceOf(plain, n));
  });
  return { checked: names.length, missing };
}

// 数量核对：预取拿到的是"文件（4 个）、子目录（18 个）"，正文却写成别数字，就是对不上。
// 路径核对只认“断言”：说“已经写到 X”“X 存在于本机”“绝对路径是 X”才去磁盘上比对。
// 讲做法、举例、写脚本时给的示例路径（D:\data\input.txt）本来就不该存在，去核对只会变成假警报。
const CLAIM_PATH = /(?:已|已经)[^。\n]{0,14}?(?:存入|写入|写进|写回|保存|生成|创建|创建在|放在|放到|放于)|(?:存在于|位于本机|本机.{0,6}路径|你的电脑上|这台机器上|当前工作区.{0,4}(?:路径|目录)为|绝对路径(?:是|为))/;

function checkPaths(text) {
  const s = stripLinks(text);
  // 代码块和行内代码里的路径是程序写法或示例，先整段剔掉再判断。
  const plain = s.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const found = Array.from(new Set((plain.match(/[A-Za-z]:\\[^\s，。；、）)】\]"'`]+/g) || [])))
    .map(p => p.replace(/[.。,，;；:：)）】\]]+$/, ''))
    .filter(p => p.length >= 5);
  const bad = [];
  for (const p of found) {
    try { if (fs.existsSync(p)) continue; } catch (_) { bad.push(p); continue; }
    // 句子本身没在断言“本机有这个路径”，就按举例/假设放过。
    if (!CLAIM_PATH.test(sentenceOf(plain, p))) continue;
    bad.push(p);
    if (bad.length >= 5) break;
  }
  return bad;
}

function checkCounts(text, evidence) {
  const ev = String(evidence || '');
  if (!ev) return [];
  const s = String(text || '');
  const bad = [];
  const pick = (re) => Array.from(s.matchAll(re)).map(m => Number(m[1])).filter(n => n >= 0 && n < 100000);
  const fileReal = ev.match(/文件（(\d+)\s*个）/);
  const dirReal = ev.match(/子目录（(\d+)\s*个）/);
  if (fileReal) {
    const real = Number(fileReal[1]);
    for (const n of pick(/共?\s*(\d+)\s*个文件/g)) {
      if (n !== real) bad.push('文件数写成 ' + n + ' 个，实际 ' + real + ' 个');
    }
  }
  if (dirReal) {
    const real = Number(dirReal[1]);
    for (const n of pick(/共?\s*(\d+)\s*个(?:子目录|文件夹|目录)/g)) {
      if (n !== real) bad.push('目录数写成 ' + n + ' 个，实际 ' + real + ' 个');
    }
  }
  return Array.from(new Set(bad)).slice(0, 4);
}

// 路径核对：正文里写出的绝对路径，磁盘上真的存在吗。（断言版见上方，旧的宽松版已移除）

// 第四种自述：正文说“我查了最新资料/根据搜索结果”，但本轮其实没联网，或联网了一条没拿到。
// 这是“偷懒不搜、拿旧知识冒充检索”的唯一可核对信号，必须和真实检索次数对账。
// 只认第一人称自述和“结果显示”这类断言，避免把“讲讲检索功能怎么做”这种技术讨论误判。
const SEARCH_CLAIM = /(?:我|本人|这边)(?:已经|刚|刚刚|也)?(?:联网)?(?:搜索|检索|上网查|查)(?:了|过)|(?:搜索|检索)结果(?:显示|表明|看|如下)|根据(?:最新|最新的)?(?:联网)?(?:搜索|检索)(?:结果|到的资料|到的情况)|网上(?:公开)?(?:资料|信息)(?:显示|表明)|联网(?:查询|检索|搜索)(?:到|了)/;
// 讲工具本身、讲方法、讲原理的句子不算“我在搜”。
const SEARCH_META = /(?:功能|接口|方式|方法|机制|能力|原理|代码|配置|实现|流程|策略|设计|参数|设置)/;
const SEARCH_NEG = /(?:没有|没|未|无法|不能|不具备|不支持|查不到|搜不到|没查到)/;

function mentionsSearch(text) {
  const s = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const m = SEARCH_CLAIM.exec(s);
  if (!m) return false;
  const sent = sentenceOf(s, m[0]);
  if (SEARCH_META.test(sent)) return false;
  // “我没有查到”“搜不到”是坦白，不是冒充。
  if (SEARCH_NEG.test(sent)) return false;
  return true;
}

// search: { calls, successCalls, items } —— 本轮真实检索次数与结果条数
function checkSearchClaims(text, search) {
  const s = search && typeof search === 'object' ? search : null;
  if (!s) return '';
  const calls = Number(s.calls) || 0;
  const success = Number(s.successCalls) || 0;
  if (!mentionsSearch(text)) return '';
  if (calls === 0) return '正文说做了联网检索，但本轮一次检索都没发起，内容来自模型自身知识';
  if (success === 0) return '正文说拿到了检索结果，但本轮 ' + calls + ' 次检索没有一条可用资料';
  return '';
}

function analyze(opts) {
  const o = opts || {};
  const tools = Array.isArray(o.tools) ? o.tools : [];
  const text = String(o.text || '');
  const executed = tools.length;
  const failed = tools.filter(t => t && t.result && t.result.ok === false).length;
  // 真实性核对先做：即使本轮跑过工具，正文里也可能写出没查过的文件、路径、数量。
  let claim = { checked: 0, missing: [] };
  try { claim = checkFileClaims(text, o.evidence); } catch (_) { claim = { checked: 0, missing: [] }; }
  let badPaths = [];
  try { badPaths = checkPaths(text); } catch (_) { badPaths = []; }
  let badCounts = [];
  try { badCounts = checkCounts(text, o.evidence); } catch (_) { badCounts = []; }
  const problems = [];
  if (claim.missing.length) problems.push('正文提到 ' + claim.missing.length + ' 个本轮没查到的文件：' + claim.missing.slice(0, 5).join('、'));
  if (badPaths.length) problems.push('正文写了本机不存在的路径：' + badPaths.slice(0, 3).join('、'));
  if (badCounts.length) problems.push(badCounts.join('、'));
  // 检索自述核对：说了“查过/搜过”就必须真有检索发生，且真拿到东西。
  let searchBad = '';
  try { searchBad = checkSearchClaims(text, o.search); } catch (_) { searchBad = ''; }
  if (searchBad) problems.push(searchBad);
  if (problems.length) {
    // 文件/路径类问题要引导去看磁盘；纯检索自述问题不该说“以磁盘为准”，那会答非所问。
    const diskRelated = claim.missing.length || badPaths.length || badCounts.length;
    const tail = diskRelated ? '。以磁盘上的真实内容为准。' : '。';
    return {
      level: 'warn', executed, failed, claimed: true,
      missing: claim.missing.slice(0, 5), badPaths, badCounts,
      note: '⚠ ' + problems.join('；') + tail,
    };
  }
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

module.exports = { analyze, looksLikeToolOutput, claimsFileChange, checkFileClaims, checkCounts, checkPaths, checkSearchClaims, mentionsSearch };
