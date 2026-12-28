'use strict';

// 工具调用的解析与消息裁剪。原先全部挤在智能体主文件里，占了近五百行，
// 与主循环、流式对话混在一起；这些基本是纯函数，独立出来后主文件才看得清主线。

const path = require('path');
const contextPlan = require('./context-plan');
const models = require('./models');
const catalog = require('./tool-catalog');
const toolLabels = require('./tool-labels');
const memory = require('./memory');
// 工具箱里由用户/插件注册的工具（外部工具包）也要算“已知工具”，
// 否则模型调用它们时会被当成正文吞掉。这里之前没接上，导致这类工具名永远认不出。
let toolbox = null;
try { toolbox = require('./toolbox'); } catch (_) { toolbox = null; }

const { TOOL_SCHEMAS, TOOL_ALIAS, TOOL_PROMPT, toolKey, selectToolSchemas } = catalog;

function normMessages(list) {
  return (list || []).map(m => {
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : (m.role === 'tool' ? 'tool' : 'user');
    if (Array.isArray(m.content)) return { role, content: m.content };
    return { role, content: String(m.text != null ? m.text : (m.content || '')) };
  });
}

function msgCost(m) {
  const c = Array.isArray(m.content) ? JSON.stringify(m.content) : String(m.content || '');
  return contextPlan.estimateTokens(c) + 8;
}

// 上下文装不下时从最早的历史开始压缩：不静默丢掉任务目标，而是把早期消息
// 压成 system 里的长期摘要，保留目标、决定、涉及文件和未解决项。
function fitMessages(messages, settings, ctxOverride) {
  const ctx = Number(ctxOverride) > 0 ? Number(ctxOverride) : models.effectiveCtx(settings, 16384);
  const reserve = Math.max(0, Number(settings && settings.promptReserve) || 0);
  const fill = Math.min(1, Math.max(0.05, Number(settings && settings.contextFill) || 0.9));
  const ratio = Math.min(1, Math.max(0.05, Number(settings && settings.singleMessageRatio) || 0.45));
  const budget = Math.max(512, Math.floor((ctx - reserve) * fill));
  if (!Array.isArray(messages.__rollup)) messages.__rollup = [];
  const cost = () => messages.reduce((n, m) => n + msgCost(m), 0);
  const dropped = [];
  while (messages.length > 2 && cost() > budget) {
    // system 始终保留；从最早的 user/assistant 开始压缩，最新用户消息留在末尾
    let i = 1;
    if (messages[i] && messages[i].role === 'system') i = 2;
    dropped.push(messages.splice(i, 1)[0]);
  }
  // 长对话即使还没撑满上下文，也按设置条数提前压缩，避免模型处理上百条短消息拖慢首字和工具轮。
  const compactAfter = Number(settings && settings.memoryCompactAfter);
  if (settings && settings.memorySummaryEnabled !== false && compactAfter > 0) {
    while (messages.length > compactAfter && messages.length > 2) {
      let i = 1;
      if (messages[i] && messages[i].role === 'system') i = 2;
      dropped.push(messages.splice(i, 1)[0]);
    }
  }
  if (dropped.length) {
    messages.__rollup.push(...dropped);
    const summary = memory.summarize(messages.__rollup, settings, budget);
    const block = memory.block(summary, messages.__rollup.length);
    if (messages[0] && messages[0].role === 'system') {
      const base = String(messages[0].content || '').replace(/\n\n\[长期对话摘要\][\s\S]*$/, '');
      messages[0].content = base + block;
    } else if (block) {
      messages.unshift({ role: 'system', content: block.trim() });
    }
    messages.__compacted = messages.__rollup.length;
  }
  // 单条超长时截断，避免最后一条把请求打爆；system 已由摘要控制，不再二次截断。
  // 只有总成本仍超出预算时才截断；已经装得下就保持原文，不能无脑按字符数砍。
  // 最后一条是本轮用户输入，按完整预算保留（预算已扣掉 promptReserve），
  // 不能再套 45% 的单条比例，否则再大的窗口也装不下一条长材料。
  if (cost() > budget) {
    for (let i = 1; i < messages.length; i++) {
      const m = messages[i];
      if (typeof m.content !== 'string') continue;
      const isLast = i === messages.length - 1;
      const max = isLast ? budget : Math.max(256, Math.floor(budget * ratio));
      if (m.content.length > max) m.content = m.content.slice(0, max) + '\n…（已按上下文预算截断）';
    }
  }
  return { compacted: Number(messages.__compacted) || 0 };
}

// APK 0.1.2 的修复：只清理代码块外的「编号 / [编号] / 来源：编号」占位符
function cleanPlaceholder(s) {
  const blocks = [];
  let src = String(s || '').replace(/```[\s\S]*?```/g, (block) => {
    blocks.push(block);
    return '\u0000CODE' + (blocks.length - 1) + '\u0000';
  });
  src = src
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
    .replace(/<\|tool_call_start\|>[\s\S]*?<\|tool_call_end\|>/gi, '')
    .replace(/<tool_code>[\s\S]*?<\/tool_code>/gi, '')
    .replace(/\[(?:K)?编号\]/g, '')
    .replace(/【(?:来源[:：]?\s*)?编号】/g, '')
    .replace(/（(?:来源[:：]?\s*)?编号）/g, '')
    .replace(/，?\s*来源[:：]?\s*编号(?=[。！？\n]|$)/g, '')
    .replace(/(?<=[。！？；])\s*编号(?=[。！？\n]|$)/g, '')
    .replace(/\n\s*编号\s*(?=\n|$)/g, '\n')
    .replace(/[ \t]+$/gm, '');
  src = src.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => blocks[Number(i)]);
  return src;
}

function isProcessPlaceholder(text) {
  const s = String(text || '').trim();
  return /(已读取|已抓取|已搜索|命中页正文|命中页面|正在读取|正在抓取)/.test(s) && s.length <= 120;
}

function xmlDecode(value) {
  return String(value == null ? '' : value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseArgValue(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.startsWith('"')) {
      try { return JSON.parse(s); } catch (_) {}
    }
    return s.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  if (/^(null|none)$/i.test(s)) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return s;
}

function splitTopLevel(text, sep) {
  const out = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') { depth++; continue; }
    if (ch === ')' || ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); continue; }
    if (ch === sep && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

function parseCallArgs(body) {
  const args = {};
  for (const part of splitTopLevel(body, ',')) {
    const item = part.trim();
    if (!item) continue;
    const eq = item.indexOf('=');
    if (eq <= 0) continue;
    const key = item.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    args[key] = parseArgValue(item.slice(eq + 1));
  }
  return args;
}

function parsePythonicCalls(text) {
  const calls = [];
  const s = String(text || '');
  const re = /([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let m;
  while ((m = re.exec(s))) {
    const name = m[1];
    let depth = 1;
    let quote = '';
    let i = re.lastIndex;
    for (; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        if (ch === '\\') { i++; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) continue;
    const body = s.slice(re.lastIndex, i);
    calls.push({ name, args: parseCallArgs(body), raw: s.slice(m.index, i + 1) });
    re.lastIndex = i + 1;
  }
  return calls;
}

function knownToolName(name) {
  if (TOOL_SCHEMAS.some(s => s.function.name === name)) return true;
  if (Object.prototype.hasOwnProperty.call(TOOL_ALIAS, name)) return true;
  try {
    if (!toolbox || typeof toolbox.all !== 'function') return false;
    return toolbox.all().some(t => t.name === name);
  } catch (_) {
    return false;
  }
}

function findBarePythonicCall(text) {
  const s = String(text || '');
  for (let start = s.indexOf('['); start !== -1; start = s.indexOf('[', start + 1)) {
    let depth = 0;
    let quote = '';
    let end = -1;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        if (ch === '\\') { i++; continue; }
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end === -1) continue;
    const calls = parsePythonicCalls(s.slice(start + 1, end));
    if (calls.length && knownToolName(calls[0].name)) {
      return { call: calls[0], raw: s.slice(start, end + 1) };
    }
  }
  return null;
}

// 模型写工具调用时键名五花八门：tool / name / tool_name / function.name，
// 参数在 args / arguments / parameters，或者直接摊在顶层。
// 这里统一成 { tool, ...参数 }；名字必须能对应到真实工具，避免把普通 JSON 当调用吞掉。
function normalizeCall(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  let name = '';
  let args = null;
  const fn = o.function && typeof o.function === 'object' ? o.function : null;
  if (fn) {
    if (typeof fn.name === 'string') name = fn.name;
    if (fn.arguments != null) args = fn.arguments;
  }
  if (!name && typeof o.tool === 'string') name = o.tool;
  if (!name && typeof o.name === 'string') name = o.name;
  if (!name && typeof o.tool_name === 'string') name = o.tool_name;
  name = String(name || '').trim();
  if (!name) return null;
  if (!knownToolName(name)) return null;
  name = TOOL_ALIAS[name] || name;
  // 名字出自 tool 键（提示词规定的写法）才算明确调用；
  // 只写了 name/function.name 又没带任何参数，多半是正文里提到的字段名，不能当调用执行。
  const fromToolKey = typeof o.tool === 'string' && o.tool.trim() !== '';
  const hadArgsField = (fn && fn.arguments != null) || o.arguments != null || o.args != null || o.parameters != null;
  if (!fromToolKey && !hadArgsField) {
    const extra = Object.keys(o).filter(k => !['tool', 'name', 'tool_name', 'arguments', 'args', 'parameters', 'function', 'type', 'id'].includes(k));
    if (!extra.length) return null;
  }
  if (args == null) {
    if (o.arguments != null) args = o.arguments;
    else if (o.args != null) args = o.args;
    else if (o.parameters != null) args = o.parameters;
  }
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch (_) { args = null; }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    const flat = {};
    for (const k of Object.keys(o)) {
      if (['tool', 'name', 'tool_name', 'arguments', 'args', 'parameters', 'function', 'type', 'id'].includes(k)) continue;
      flat[k] = o[k];
    }
    args = flat;
  }
  return Object.assign({ tool: name }, args);
}

function findTool(text) {
  const s = String(text || '');
  // Qwen3 / Qwen3.5 原生 Jinja 模板的函数调用
  const qwenFn = s.match(/<tool_call>\s*<function=([^>]+)>([\s\S]*?)<\/function>\s*<\/tool_call>/i);
  if (qwenFn) {
    const name = xmlDecode(qwenFn[1]).trim();
    const args = {};
    const pre = /<parameter=([^>]+)>([\s\S]*?)<\/parameter>/gi;
    let pm;
    while ((pm = pre.exec(qwenFn[2]))) args[xmlDecode(pm[1]).trim()] = parseArgValue(xmlDecode(pm[2]));
    if (name) return { tool: Object.assign({ tool: name }, args), raw: qwenFn[0] };
  }
  // LFM2 标签式工具调用
  const lfm = s.match(/<\|tool_call_start\|>([\s\S]*?)<\|tool_call_end\|>/i);
  if (lfm) {
    const calls = parsePythonicCalls(lfm[1]);
    if (calls.length) {
      const c = calls[0];
      return { tool: Object.assign({ tool: c.name }, c.args), raw: lfm[0] };
    }
  }
  // LFM2 漏掉特殊 token 时裸出的 [tool(...)]；只接受已知工具名，避免误吞正文。
  const bare = findBarePythonicCall(s);
  if (bare) {
    return { tool: Object.assign({ tool: bare.call.name }, bare.call.args), raw: bare.raw };
  }
  // Spark/Qwen 等模型的 Jinja 模板会输出原生 <tool_call>name<arg_key>..</arg_key><arg_value>..</arg_value></tool_call>
  const xml = s.match(/<tool_call>([\s\S]*?)<\/tool_call>/i);
  if (xml) {
    const body = xml[1].trim();
    const nm = body.match(/^([A-Za-z0-9_]+)/);
    if (nm) {
      const args = { tool: nm[1] };
      const re = /<arg_key>([\s\S]*?)<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/gi;
      let m;
      while ((m = re.exec(body))) args[m[1].trim()] = m[2].trim().replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      if (args.tool) return { tool: args, raw: xml[0] };
    }
    try {
      const o = JSON.parse(body);
      const name = o.name || o.tool;
      if (typeof name === 'string') return { tool: Object.assign({ tool: name }, o.arguments || o.args || {}), raw: xml[0] };
    } catch (_) {}
  }
  // 1) 代码块里的 JSON（模型经常把 JSON 包进 ```json）
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    try {
      const call = normalizeCall(JSON.parse(fence[1].trim()));
      if (call) return { tool: call, raw: fence[0] };
    } catch (_) {}
  }
  // 2) 单行 JSON：逐行解析，避免 write_file 内容里的花括号截断
  for (const line of s.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{') || !/"(?:tool|name|function)"\s*:/.test(t)) continue;
    try {
      const call = normalizeCall(JSON.parse(t));
      if (call) return { tool: call, raw: line };
    } catch (_) {}
  }
  // 3) 块格式
  const read = s.match(/<<READ:([^>]+)>>?/);
  if (read) return { tool: { tool: 'read_file', path: read[1].trim() }, raw: read[0] };
  const list = s.match(/<<LIST:([^>]+)>>?/);
  if (list) return { tool: { tool: 'list_dir', path: list[1].trim() }, raw: list[0] };
  const write = s.match(/<<WRITE:([^>]+)>>?([\s\S]*?)<<END>>/);
  if (write) return { tool: { tool: 'write_file', path: write[1].trim(), content: write[2].replace(/^\n/, '') }, raw: write[0] };
  // 只写了开头、忘了 <<END>> 收尾：只要后面紧跟代码块，就按代码块内容落盘。
  // 总比整轮白跑强，同时不会把解释性正文误写进文件。
  const writeNoEnd = s.match(/<<WRITE:([^>]+)>>?([\s\S]*)$/);
  if (writeNoEnd) {
    const fence = writeNoEnd[2].match(/```[a-zA-Z0-9_+-]*\r?\n([\s\S]*?)```/);
    if (fence) {
      const tagM = s.match(/<<WRITE:[^>]+>>?/);
      const start = tagM ? s.indexOf(tagM[0]) : 0;
      const fenceStart = s.indexOf(fence[0], start);
      return {
        tool: { tool: 'write_file', path: writeNoEnd[1].trim(), content: fence[1] },
        raw: s.slice(start, fenceStart + fence[0].length),
      };
    }
  }
  const cmd = s.match(/<<RUN_CMD>>?([\s\S]*?)<<END>>/);
  if (cmd) return { tool: { tool: 'run_command', command: cmd[1].replace(/^\n/, '') }, raw: cmd[0] };
  const srch = s.match(/<<SEARCH:([^>]+)>>?/);
  if (srch) return { tool: { tool: 'search_web', query: srch[1].trim() }, raw: srch[0] };
  const fetchM = s.match(/<<FETCH:(https?:\/\/[^>]+)>>?/);
  if (fetchM) return { tool: { tool: 'fetch_url', url: fetchM[1].trim() }, raw: fetchM[0] };
  // 兜底：模型会自创标签（<<RUN:查运行环境>>、<<TOOL:sandbox_doctor>>、<<SANDBOX:doctor>>）。
  // 名字能还原成真实工具就当调用执行，还原不了就不当调用，绝不吞正文。
  const odd = s.match(/<<\s*([A-Za-z_\u4e00-\u9fa5]{1,12})\s*[:：]\s*([^<>]{1,40})>>?/);
  if (odd) {
    let name = toolLabels.resolveToolName(odd[2], catalog.TOOL_ALIAS);
    if (!name) {
      const seed = odd[1] + ':' + odd[2];
      for (const [re, target] of TAG_HINTS) {
        if (re.test(seed)) { name = target; break; }
      }
    }
    if (name) return { tool: { tool: name }, raw: odd[0] };
  }
  return null;
}

// 正文里残留的伪工具标签（模型写了但没被执行）：展示前剔掉，别让用户看到无效标记。
const PSEUDO_TAG_ANY = /<<\s*[A-Za-z_\u4e00-\u9fa5]{1,12}\s*[:：]\s*[^<>]{0,40}>?/;
const PSEUDO_TAG = new RegExp(PSEUDO_TAG_ANY.source, 'g');

// 模型常把“工具类别”写进标签名（<<SANDBOX:doctor>>、<<RUNTIME:bootstrap>>），
// 只凭后面的 yyy 认不出工具，这里按类别兜一层。
const TAG_HINTS = [
  [/SANDBOX|DOCTOR|ENV/i, 'sandbox_doctor'],
  [/RUNTIME|BOOTSTRAP|INSTALL/i, 'runtime_bootstrap'],
  [/SEARCH|WEB|BROWSE/i, 'search_web'],
  [/FETCH|URL|CRAWL/i, 'fetch_url'],
  [/READ|CAT/i, 'read_file'],
  [/WRITE|SAVE/i, 'write_file'],
  [/LIST|DIR|LS/i, 'list_dir'],
  [/CMD|SHELL|EXEC|COMMAND/i, 'run_command'],
  [/TEST/i, 'run_tests'],
  [/CODE/i, 'run_code'],
  [/VERIFY|APPVERIFY/i, 'app_verify'],
];

// 单行 JSON 工具调用不该出现在正文里：模型常带缩进，按原样匹配会漏。
function isToolJsonLine(line) {
  const t = String(line || '').trim();
  if (!/^\{[\s\S]*"tool"\s*:/.test(t)) return false;
  try {
    const o = JSON.parse(t);
    const name = toolLabels.resolveToolName(o && o.tool, catalog.TOOL_ALIAS);
    return !!name;
  } catch (_) { return false; }
}

function rmToolBlock(text, raw) {
  let s = String(text == null ? '' : text);
  if (raw) s = s.replace(raw, '');
  s = s.split(/\r?\n/).filter(l => !isToolJsonLine(l)).join('\n');
  s = s.replace(PSEUDO_TAG, '');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

const REPEATABLE_TOOLS = new Set([
  'read_file', 'list_dir', 'file_info', 'glob_files', 'grep_files', 'search_web',
  'fetch_url', 'kb_search', 'media_probe', 'document_extract', 'code_outline',
  'binary_inspect', 'http_audit', 'security_audit', 'dependency_audit', 'project_index', 'run_tests', 'run_project', 'sandbox_doctor', 'task_ledger',
]);
const PREFETCH_TOOLS = new Set(['search_web', 'deep_research', 'fetch_url']);

// 用户怎么“点名”要某个能力 → 对应工具。命中就让这件工具成为本轮第一个动作。
const POINTED_RULES = [
  [/电脑程序验收|验收电脑|电脑版验收|桌面程序验收|电脑版.*验收|验收.*电脑版/, 'app_verify'],
  [/安装包核验|安装包验收|核验安装包|验一下安装包|安装包.*核验/, 'apk_verify'],
  [/网页截图|页面截图|渲染截图|截个图|截图.*页面/, 'web_render'],
  [/网页交互|交互自测|自测页面|自动测试页面/, 'web_autotest'],
];

function pickPointedTool(text) {
  const s = String(text || '');
  for (const [re, name] of POINTED_RULES) {
    if (re.test(s)) return name;
  }
  return '';
}

// 只有这四类验收工具允许“点名即直调”：参数能从句子里稳定抽出来，跑的都是只读核验，不会误改项目。
const POINTED_AUTO = new Set(['app_verify', 'apk_verify', 'web_render', 'web_autotest']);

function pointedHeadline(name) {
  if (name === 'app_verify') return '电脑程序验收结果';
  if (name === 'apk_verify') return '安卓安装包核验结果';
  if (name === 'web_render') return '网页渲染截图结果';
  if (name === 'web_autotest') return '网页交互自测结果';
  return '验收结果';
}

function pickPointedArgs(name, text) {  const t = String(text || '');
  const out = {};
  const exe = t.match(/([^\s，。、"'（）()]+\.exe)/i);
  const apk = t.match(/([^\s，。、"'（）()]+\.apk)/i);
  const url = t.match(/https?:\/\/[^\s，。、"'）)]+/i);
  const html = t.match(/([^\s，。、"'（）()]+\.(?:html?|htm))/i);
  if (name === 'app_verify') {
    if (exe) out.exe = exe[1];
    const keys = [];
    const re = /(^|[^A-Z])(SPACE|ENTER|ESC|TAB|UP|DOWN|LEFT|RIGHT|F[1-6])(?![A-Z])/gi;
    let m;
    while ((m = re.exec(t))) keys.push(m[2].toUpperCase());
    if (!keys.length) {
      const cn = { 空格: 'SPACE', 回车: 'ENTER', 上: 'UP', 下: 'DOWN', 左: 'LEFT', 右: 'RIGHT' };
      for (const k of Object.keys(cn)) if (t.includes(k + '键')) keys.push(cn[k]);
    }
    if (keys.length) out.keys = Array.from(new Set(keys)).join(',');
    // 用户只说“按一下键看看动不动”但没点名按键时，给一组通用按键，否则只会出一张启动图。
    else out.keys = 'SPACE,ENTER';
  } else if (name === 'apk_verify') {
    if (apk) out.apk = apk[1];
  } else if (name === 'web_render' || name === 'web_autotest') {
    if (url) out.target = url[0];
    else if (html) out.target = html[1];
  }
  return out;
}
const LOOP_SENSITIVE = new Set(['search_web', 'fetch_url', 'deep_research', 'http_request']);

function paginateText(text, offset, cap) {
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  const total = lines.length;
  const start = Math.max(1, Math.floor(Number(offset) || 1));
  if (start > total) {
    return { output: '', start, end: start - 1, total, next: 0, truncated: false };
  }
  const limit = Number(cap) > 0 ? Number(cap) : Number.MAX_SAFE_INTEGER;
  const out = [];
  let used = 0;
  for (let i = start - 1; i < total; i++) {
    const line = lines[i];
    const cost = line.length + (out.length ? 1 : 0);
    if (out.length && used + cost > limit) break;
    out.push(line);
    used += cost;
  }
  const end = start + out.length - 1;
  const next = end < total ? end + 1 : 0;
  let output = out.join('\n');
  if (!output) output = '（第 ' + start + ' 行为空行；文件共 ' + total + ' 行）';
  if (next) {
    output += '\n\n[已显示第 ' + start + '-' + end + ' 行，共 ' + total + ' 行；继续读请传 offset=' + next + ']';
  }
  return { output, start, end, total, next, truncated: !!next };
}

function insideWorkspace(ws, target) {
  const root = path.resolve(ws || '.');
  const p = path.resolve(root, target || '.');
  const norm = (x) => process.platform === 'win32' ? x.toLowerCase() : x;
  return norm(p) === norm(root) || norm(p).startsWith(norm(root) + path.sep);
}

module.exports = {
normMessages, msgCost, fitMessages, cleanPlaceholder, isProcessPlaceholder, xmlDecode, parseArgValue, splitTopLevel, parseCallArgs, parsePythonicCalls, knownToolName, normalizeCall, findBarePythonicCall, findTool, PSEUDO_TAG_ANY, PSEUDO_TAG, TAG_HINTS, isToolJsonLine, rmToolBlock, REPEATABLE_TOOLS, PREFETCH_TOOLS, POINTED_RULES, pickPointedTool, POINTED_AUTO, pointedHeadline, pickPointedArgs, LOOP_SENSITIVE, paginateText, insideWorkspace
};
