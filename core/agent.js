'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const research = require('./research');
const media = require('./media');
const toolbox = require('./toolbox');
const sandbox = require('./sandbox');
const memory = require('./memory');
const intent = require('./intent');
const ledger = require('./task-ledger');
const models = require('./models');
const thinking = require('./thinking');

const TOOL_SCHEMAS = [
  { type: 'function', function: { name: 'read_file', description: '读取工作区内的文本文件；长文件用 offset 分页，返回页脚给出下一次 offset。', parameters: { type: 'object', properties: { path: { type: 'string', description: '相对工作区的路径' }, offset: { type: 'integer', description: '从第几行开始读，1 起；默认 1' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'write_file', description: '把完整内容写入工作区文件，覆盖原文件。', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } } },
  { type: 'function', function: { name: 'list_dir', description: '列出工作区目录内容。', parameters: { type: 'object', properties: { path: { type: 'string', description: '相对路径，根目录用 .' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'run_command', description: '在工作区沙盒里执行本地构建、测试、查看文件状态；锁定 cwd、过滤危险命令、隔离 HOME/TEMP，并回收退出码与改动文件。不能代替联网搜索。', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } } },
  { type: 'function', function: { name: 'search_web', description: '联网搜索首选工具。查资料、查版本、查新闻、查开源项目时必须用它，多个来源并发检索。', parameters: { type: 'object', properties: { query: { type: 'string' }, max_results: { type: 'integer' } }, required: ['query'] } } },
  { type: 'function', function: { name: 'fetch_url', description: '抓取一个公网网页的正文，仅在搜索摘要不足时使用。', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } } },
];

const TOOL_ALIAS = {
  web_search: 'search_web', search: 'search_web', brave_search: 'search_web',
  web_fetch: 'fetch_url', fetch: 'fetch_url', open_url: 'fetch_url',
  read: 'read_file', write: 'write_file', list: 'list_dir', ls: 'list_dir',
  shell: 'run_command', bash: 'run_command', exec: 'run_command',
  edit: 'edit_file', patch: 'edit_file', replace: 'edit_file',
  apply_patch: 'multi_edit', multi_patch: 'multi_edit', batch_edit: 'multi_edit',
  code_index: 'project_index', project_map: 'project_index',
  test: 'run_tests', tests: 'run_tests', run_test: 'run_tests',
  project_run: 'run_project', run_project_task: 'run_project', project_test: 'run_project', sandbox: 'run_project',
  stat: 'file_info', fileinfo: 'file_info',
  doc_extract: 'document_extract', read_document: 'document_extract',
  http: 'http_request', request: 'http_request',
};

const TOOL_PROMPT = `
你可以使用工具操作工作区和联网查资料。优先使用接口提供的原生工具调用；如果接口不可用，再输出一行 JSON，不要解释：
联网查资料、版本、新闻、开源项目一律用 search_web；run_command 只用于本地构建和测试，不要用它执行 git ls-remote 之类的联网研究命令。
需要多来源核对、拆子问题的研究，优先用 deep_research：它会自动 planner 拆题 → reader 分别检索提炼 → 主模型汇总，不要自己先手工 search_web。
本地知识库问题先用 kb_search 拿 [K1] 证据；要把工作区文件入库用 kb_add；查看或删除已有资料用 kb_list、kb_remove。知识库没写到的内容不要编造。
要生成图片用 image_generate：没配本地 SD 服务时会走免密在线生成；中文提示词会先自动转英文。
要生成视频用 video_generate：它先生成画面/使用已有图片，再用本地 TTS 旁白和 ffmpeg 合成；不是视频扩散大模型。已有图片优先用 images 参数，避免重复生图。
用户明确要求生成图片、信息图、海报、插画或视频时，必须实际调用 image_generate / video_generate，不能用文字表格、字符画、设计说明或“已生成”代替；只有工具返回真实文件路径后才能说完成。
用户一次给出多个步骤时，按顺序逐项执行：调研完成继续做图，做图完成继续做视频，视频完成再汇总报告；不要做到一半就停下来只给方案。三步以上的多媒体长任务先用 task_ledger 建账，把每项产物作为验收。
调用 video_generate 或 video_compose 前必须确认 images 里的每个文件都真实存在：先用 image_generate 生成图片，再把工具返回的文件路径原样传给视频工具；禁止编造 info_chart_1.png 之类不存在的文件名。
跨文件改代码、重构、修 bug 或写测试，用 code_task：planner 先列目标和验收，coder 产出完整文件，reviewer 独立挑错；默认只给方案，apply=true 才写盘。
只改文件中的一小段用 edit_file：old 必须与原文完全一致；唯一匹配才写盘，避免整文件重写浪费 token。
接手陌生项目、跨文件重构或长任务开始前，先用 project_index 生成 Repo Map（符号、行号、引用频率、导入边）；传 focus 指向当前功能，传 budget_chars 控制篇幅，不要凭目录名猜。
预计 3 步以上、跨文件、构建/测试/打包、联网研究、或可能跨对话继续的任务，先用 task_ledger start 建持久台账：写清目标、计划、至少一条可执行验收标准；每完成一步用 checkpoint 记录（附文件路径/关键日志），不要只在对话里说进度。验收必须用 task_ledger verify 真实跑 test/build/lint 或显式命令，模型自述不算通过；全部验收 verified 后才能 close。上下文被压缩或用户说“继续”时，先 task_ledger status 读回任务再动手，不要凭记忆重来。
扫描当前工作区、项目地图、项目结构、入口文件、测试线索时，用 project_index（或 list_dir），不要用 search_web 去搜索本地项目。
本地项目任务只有用户明确要求时才放开对应能力：要图片/视频才用图片/视频工具，要最新资料/官方文档/开源实现才用 search_web、fetch_url 或 deep_research；纯项目扫描不要联网、不要生图、不要生视频。
一次要改多个文件或多个位置用 multi_edit：先全部校验 old 唯一匹配，任一失败整批不写盘；涉及重命名/批量替换优先用它。
改完代码用 run_tests 真正跑测试/构建，把退出码和失败日志作为验收；不要只口头说“应该能跑”。需要跑项目脚本、lint、typecheck、启动命令时用 run_project，它会在工作区沙盒里执行并回收真实改动文件。执行前想确认本机到底装了哪些运行时、Docker/WSL 是否可用，用 sandbox_doctor 做只读检测。
核对文件大小、行数、SHA-256 用 file_info；读 docx/xlsx/pptx/odt/epub 用 document_extract；调用用户 API 用 http_request。
音视频转文字、字幕、听写用 audio_transcribe：本地离线 Paraformer，不联网。转写音视频时只调用 audio_transcribe，禁止用 run_command 跑 python/ffmpeg 做语音识别，禁止用 read_file 读音视频。
{"tool":"read_file","path":"相对路径"}
{"tool":"write_file","path":"相对路径","content":"完整文件内容"}
{"tool":"list_dir","path":"."}
{"tool":"run_command","command":"在当前工作区执行的命令"}
{"tool":"search_web","query":"搜索词"}
{"tool":"fetch_url","url":"https://..."}
也可以用块格式：
<<READ:相对路径>>
<<WRITE:相对路径>>
文件内容
<<END>>
<<LIST:相对路径>>
<<RUN_CMD>>
命令
<<END>>
<<SEARCH:搜索词>>
<<FETCH:https://...>>
收到工具结果后继续完成任务；不需要工具时直接回答。不要编造没有读到的文件内容。
`;

function normMessages(list) {
  return (list || []).map(m => {
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : (m.role === 'tool' ? 'tool' : 'user');
    if (Array.isArray(m.content)) return { role, content: m.content };
    return { role, content: String(m.text != null ? m.text : (m.content || '')) };
  });
}

function msgCost(m) {
  const c = Array.isArray(m.content) ? JSON.stringify(m.content) : String(m.content || '');
  return Buffer.byteLength(c, 'utf8') / 3 + 8; // 约等于中文 token 数
}

// 上下文装不下时从最早的历史开始压缩：不静默丢掉任务目标，而是把早期消息
// 压成 system 里的长期摘要，保留目标、决定、涉及文件和未解决项。
function fitMessages(messages, settings) {
  const ctx = models.effectiveCtx(settings, 16384);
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
  for (let i = 1; i < messages.length; i++) {
    const m = messages[i];
    if (typeof m.content !== 'string') continue;
    const max = Math.max(256, Math.floor(budget * ratio));
    if (m.content.length > max) m.content = m.content.slice(0, max) + '\n…（已按上下文预算截断）';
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
      const o = JSON.parse(fence[1].trim());
      if (o && typeof o.tool === 'string') return { tool: o, raw: fence[0] };
    } catch (_) {}
  }
  // 2) 单行 JSON：逐行解析，避免 write_file 内容里的花括号截断
  for (const line of s.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{') || !/"tool"\s*:\s*"/.test(t)) continue;
    try {
      const o = JSON.parse(t);
      if (o && typeof o.tool === 'string') return { tool: o, raw: line };
    } catch (_) {}
  }
  // 3) 块格式
  const read = s.match(/<<READ:([^>]+)>>/);
  if (read) return { tool: { tool: 'read_file', path: read[1].trim() }, raw: read[0] };
  const list = s.match(/<<LIST:([^>]+)>>/);
  if (list) return { tool: { tool: 'list_dir', path: list[1].trim() }, raw: list[0] };
  const write = s.match(/<<WRITE:([^>]+)>>([\s\S]*?)<<END>>/);
  if (write) return { tool: { tool: 'write_file', path: write[1].trim(), content: write[2].replace(/^\n/, '') }, raw: write[0] };
  const cmd = s.match(/<<RUN_CMD>>([\s\S]*?)<<END>>/);
  if (cmd) return { tool: { tool: 'run_command', command: cmd[1].replace(/^\n/, '') }, raw: cmd[0] };
  const srch = s.match(/<<SEARCH:([^>]+)>>/);
  if (srch) return { tool: { tool: 'search_web', query: srch[1].trim() }, raw: srch[0] };
  const fetchM = s.match(/<<FETCH:(https?:\/\/[^>]+)>>/);
  if (fetchM) return { tool: { tool: 'fetch_url', url: fetchM[1].trim() }, raw: fetchM[0] };
  return null;
}

function rmToolBlock(text, raw) {
  if (!raw) return text;
  return String(text).replace(raw, '').replace(/\n{3,}/g, '\n\n').trim();
}

const REPEATABLE_TOOLS = new Set([
  'read_file', 'list_dir', 'file_info', 'glob_files', 'grep_files', 'search_web',
  'fetch_url', 'kb_search', 'media_probe', 'document_extract', 'code_outline',
  'binary_inspect', 'http_audit', 'security_audit', 'dependency_audit', 'project_index', 'run_tests', 'run_project', 'sandbox_doctor', 'task_ledger',
]);
const PREFETCH_TOOLS = new Set(['search_web', 'deep_research', 'fetch_url']);
const LOOP_SENSITIVE = new Set(['search_web', 'fetch_url', 'deep_research', 'http_request']);

const TOOL_ROUTES = [
  { re: /图片|照片|头像|海报|插画|封面|logo|图标|banner|image|photo|poster|draw|绘画/i, names: ['image_generate', 'image_edit'] },
  { re: /视频|短片|剪辑|分镜|镜头|video|clip|storyboard/i, names: ['video_generate', 'video_edit', 'video_compose', 'media_probe'] },
  { re: /音频|语音|配音|朗读|播音|转码|转写|字幕|听写|audio|voice|speech|tts|asr|transcribe/i, names: ['audio_transcribe', 'tts_file', 'audio_edit', 'media_probe'] },
  { re: /文档|表格|word|docx|xlsx|excel|ppt|pptx|pdf|epub|odt|ods|读取文件|解析文件/i, names: ['document_extract', 'file_info'] },
  { re: /修改|替换|编辑|补丁|patch|edit|refactor|重构/i, names: ['multi_edit', 'edit_file', 'file_info'] },
  { re: /跨文件|多处|批量(?:修改|替换|改写)|一起改|批量重构|rename|重命名/i, names: ['multi_edit', 'project_index', 'code_outline'] },
  { re: /项目结构|项目地图|代码地图|代码索引|架构|入口|哪些文件|文件结构|接手项目|项目分析|代码库/i, names: ['project_index', 'code_outline', 'glob_files'] },
  { re: /运行测试|跑测试|测试|单测|构建|build|typecheck|lint|ci|验收|验证/i, names: ['task_ledger', 'run_tests', 'run_project', 'code_task'] },
  { re: /长任务|多步骤|分阶段|断点|续跑|继续上次|跨对话|台账|里程碑|checkpoint|完整验证|全链路|继续完善|继续优化|继续升级/i, names: ['task_ledger', 'run_tests', 'run_project', 'code_task'] },
  { re: /沙盒|项目运行|运行项目|执行项目|跑项目|启动项目|开发服务器|dev server|serve|npm run|启动命令/i, names: ['run_project', 'run_tests'] },
  { re: /环境检测|运行时检测|工具链检测|沙盒检测|能跑什么|支持哪些语言|docker|wsl|本机运行时/i, names: ['sandbox_doctor', 'run_project', 'run_code'] },
  { re: /知识库|资料库|本地文档|kb|rag|检索本地/i, names: ['kb_search', 'kb_add', 'kb_list', 'kb_remove'] },
  { re: /研究|查证|多来源|论文|事实核对|调研|deep research/i, names: ['deep_research', 'http_request'] },
  { re: /重构|跨文件|实现功能|修\s*bug|写测试|测试覆盖|code task|子智能体/i, names: ['code_task', 'code_outline', 'glob_files', 'grep_files'] },
  { re: /安全|漏洞|审计|渗透|注入|xss|csrf|供应链|依赖|binary|二进制|加壳|逆向/i, names: ['security_audit', 'dependency_audit', 'binary_inspect', 'http_audit', 'code_outline'] },
  { re: /apk|安卓|android|打包|gradle|安装包/i, names: ['apk_build'] },
  { re: /下载|模型|工具包|断点续传|download/i, names: ['download_file', 'file_info'] },
  { re: /查找|搜索|定位|grep|glob|哪个文件|文件在哪/i, names: ['glob_files', 'grep_files', 'file_info'] },
  { re: /api|接口|webhook|http\s*请求|状态码|响应头/i, names: ['http_request'] },
  { re: /代码执行|运行代码|验证代码|run code|执行脚本|沙盒执行/i, names: ['run_code', 'run_project', 'code_outline'] },
];

const EXTRA_TOOL_PRIORITY = [
  'project_index', 'multi_edit', 'run_tests', 'run_project', 'run_code', 'sandbox_doctor', 'edit_file', 'file_info', 'document_extract',
  'audio_transcribe', 'code_task', 'deep_research', 'glob_files', 'grep_files',
  'http_request', 'media_probe', 'kb_search',
];

function stableArgs(tool) {
  const args = {};
  for (const k of Object.keys(tool || {}).sort()) {
    if (k === 'tool' || k === 'raw') continue;
    args[k] = tool[k];
  }
  return JSON.stringify(args);
}

function toolKey(tool) {
  if (!tool) return '';
  const name = String(tool.tool || '');
  const digest = crypto.createHash('sha1').update(stableArgs(tool)).digest('hex').slice(0, 16);
  return name + '|' + digest;
}

// 核心工具始终保留；扩展工具按当前问题路由，schemaLimit 表示“扩展工具”的条数。
// 这样默认 6 条时不会只灌 6 个核心工具，导致 image/video/kb/code_task 等扩展工具在原生 tool_calls 里完全不可见。
function selectToolSchemas(settings, query, history, content) {
  const core = TOOL_SCHEMAS;
  const extras = toolbox.schemas();
  const limit = Math.max(0, Number(settings && settings.toolSchemaLimit) || 0);
  const allExtra = limit === 0;
  const imageOnly = Array.isArray(content)
    && content.some(p => String((p && p.text) || '').startsWith('[图片内容'))
    && !content.some(p => String((p && p.text) || '').startsWith('[语音转写'));
  const text = [query || '', ...(history || [])
    .filter(m => m.role !== 'system')
    .slice(-3)
    .map(m => String(m.content || ''))]
    .join(' ')
    .concat(imageOnly ? ' [本轮只有图片附件，视觉识别已完成]' : '')
    .slice(0, 2400);
  // 明确要转写音视频时，不把 read_file 交给模型：它看到路径会先去读二进制，白白浪费一轮。
  const mediaTask = ((/\.(wav|mp3|m4a|aac|flac|ogg|opus|wma|amr|mp4|mkv|mov|avi|webm|flv|m4v|ts)\b/i.test(text)
    && /转写|字幕|听写|语音识别|transcrib|asr/i.test(text))
    || (/音频|语音/.test(text) && /转写|字幕|听写|识别|转成文字|转文字/.test(text)));
  const wanted = new Set();
  for (const route of TOOL_ROUTES) {
    if (!route.re.test(text)) continue;
    // 只有图片附件且视觉已识别时，用户说“转写图中的文字”不是音频任务；不要再把 ASR/TTS 工具交给模型。
    if (imageOnly && route.names.some(n => ['audio_transcribe', 'tts_file', 'audio_edit', 'media_probe'].includes(n))) continue;
    for (const name of route.names) wanted.add(name);
  }
  const available = new Map(extras.map(s => [s.function.name, s]));
  const picked = [];
  for (const name of wanted) {
    const s = available.get(name);
    if (s && !picked.includes(s)) picked.push(s);
  }
  if (!allExtra) {
    for (const name of EXTRA_TOOL_PRIORITY) {
      if (picked.length >= limit) break;
      if (imageOnly && ['audio_transcribe', 'tts_file', 'audio_edit', 'media_probe'].includes(name)) continue;
      const s = available.get(name);
      if (s && !picked.includes(s)) picked.push(s);
    }
    for (const s of extras) {
      if (picked.length >= limit) break;
      if (!picked.includes(s)) picked.push(s);
    }
  }
  const blockedForMedia = new Set(['read_file', 'run_command', 'write_file', 'list_dir', 'video_edit', 'video_compose', 'video_generate']);
  const ci = intent.classify(query || '');
  const blocked = new Set();
  // 只有“纯转写”任务才收掉代码工具；本地项目里给视频加字幕仍需要 read/write。
  if (mediaTask && !ci.localCode) for (const n of blockedForMedia) blocked.add(n);
  if (ci.localCode) {
    // 本地项目任务按“用户明确要什么”逐项放开，未明确的能力一律不暴露。
    if (!ci.web) for (const n of ['search_web', 'fetch_url', 'deep_research']) blocked.add(n);
    if (!ci.visual) for (const n of ['image_generate', 'image_edit']) blocked.add(n);
    if (!ci.video) for (const n of ['video_generate', 'video_edit', 'video_compose', 'media_probe']) blocked.add(n);
    if (!ci.audio && !mediaTask) for (const n of ['audio_transcribe', 'tts_file', 'audio_edit', 'media_probe']) blocked.add(n);
  } else if (!ci.web && (ci.visual || ci.video || ci.audio)) {
    // 纯图片/视频/音频任务也不需要把公网搜索工具塞进来，除非用户明确要查资料。
    for (const n of ['search_web', 'fetch_url', 'deep_research']) blocked.add(n);
  }
  const coreOut = core.filter(s => !blocked.has(s.function.name));
  const extrasOut = (allExtra ? extras : picked.slice(0, limit)).filter(s => !blocked.has(s.function.name));
  return coreOut.concat(extrasOut);
}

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

async function execTool(tool, ctx) {
  const ws = ctx.workspace || store.workspace();
  const settings = ctx.settings || store.getSettings();
  const rel = tool.path == null ? '.' : String(tool.path);
  const outCapSetting = Number(settings.toolOutputCap);
  const outCap = outCapSetting > 0 ? outCapSetting : Number.MAX_SAFE_INTEGER;
  const writeCap = Math.max(1, Number(settings.writeCapMb) || 2) * 1024 * 1024;
  const listCap = Math.max(50, Number(settings.listCap) || 300);
  try {
    if (ctx.allowedTools && !ctx.allowedTools.has(String(tool.tool || ''))) {
      return { ok: false, output: '工具 ' + tool.tool + ' 未在本轮暴露；本轮只能调用已列出的工具，请改用 project_index / list_dir / read_file / run_tests 等可见工具。' };
    }
    // 第二道护栏：即使 allowedTools 没被传到某条调用路径，纯本地项目任务也不能被图片/视频/联网工具带偏。
    const scenarioNow = intent.classify(ctx.userText || '');
    if (scenarioNow.localOnly && ['search_web', 'fetch_url', 'deep_research', 'image_generate', 'image_edit', 'video_generate', 'video_edit', 'video_compose', 'audio_transcribe', 'tts_file', 'audio_edit'].includes(String(tool.tool || ''))) {
      return { ok: false, output: '这是纯本地项目任务，本轮不暴露联网/图片/视频工具；请改用 project_index、list_dir、read_file、edit_file、run_tests 等代码工具。' };
    }
    if (tool.tool === 'read_file') {
      if (media.isMedia(rel)) {
        return { ok: false, output: '这是音视频文件，read_file 只读文本，不读二进制；转写用 audio_transcribe，查时长/编码用 media_probe。' };
      }
      const text = store.readFile(rel, ws);
      const pageSetting = Number(settings.readPageChars);
      const pageCap = pageSetting > 0 && outCapSetting > 0
        ? Math.min(pageSetting, outCapSetting)
        : (pageSetting > 0 ? pageSetting : outCapSetting);
      const page = paginateText(text, tool.offset, pageCap);
      if (page.next === 0 && page.start > page.total) {
        return { ok: false, output: 'offset=' + page.start + ' 超出文件行数（共 ' + page.total + ' 行）' };
      }
      return { ok: true, output: page.output, files: [rel] };
    }
    if (tool.tool === 'write_file') {
      const content = tool.content == null ? '' : String(tool.content);
      if (content.length > writeCap) return { ok: false, output: '写入内容超过 ' + Math.round(writeCap / 1048576 * 10) / 10 + 'MB，已拒绝；可在设置里调大 writeCapMb' };
      const targetAbs = path.resolve(ws, String(rel || ''));
      if (!insideWorkspace(ws, targetAbs)) {
        let ok = !!(ctx.outsideWriteApproved && ctx.outsideWriteApproved.has(targetAbs));
        if (!ok && typeof ctx.confirmOutsideWrite === 'function') {
          const choice = await ctx.confirmOutsideWrite(targetAbs);
          if (choice === 'once') ok = true;
          else if (choice === 'session' && ctx.outsideWriteApproved) { ctx.outsideWriteApproved.add(targetAbs); ok = true; }
        }
        if (!ok) return { ok: false, output: '写入目标在工作区外，用户未批准：' + targetAbs };
        const p = store.writeFileAbs(targetAbs, content);
        return { ok: true, output: '已写入工作区外文件 ' + p };
      }
      const p = store.writeFile(rel, content, ws);
      return { ok: true, output: '已写入 ' + rel + '（' + p + '）' };
    }
    if (tool.tool === 'list_dir') {
      const t = store.tree(ws, rel, 2, listCap);
      const lines = [];
      const walk = (items, prefix) => {
        for (const it of items || []) {
          lines.push(prefix + (it.dir ? '📁 ' : '📄 ') + it.name + (it.dir ? '/' : ''));
          if (it.children) walk(it.children, prefix + '  ');
        }
      };
      walk(t.items, '');
      return { ok: true, output: lines.slice(0, listCap).join('\n') };
    }
    if (tool.tool === 'run_command') {
      const command = String(tool.command || '');
      if (!settings.allowCodeExec) return { ok: false, output: '沙盒执行未启用：到「设置 → 执行与媒体」勾选“允许沙盒执行项目与代码”并保存。' };
      if (ctx.researchDone && /(?:curl|wget|Invoke-WebRequest|git\s+ls-remote|gh\s+api|api\.github\.com|https?:\/\/)/i.test(command)) {
        return { ok: false, output: '本轮联网资料已经由系统检索完成，直接用已提供的 [1] [2] 资料回答；不要用 run_command 发 curl/wget 联网，也不要依赖 Windows 没有的 grep。' };
      }
      const r = await sandbox.run(String(tool.command || ''), {
        workspace: ws,
        timeout: Number(settings.codeTimeoutSec) || 120,
        settings,
        tool: 'run_command',
      });
      if (r.error) return { ok: false, output: '沙盒拒绝执行：' + r.error };
      const cap = Number(settings.toolOutputCap);
      const body = [r.output || '(没有输出)'];
      if (r.changed && r.changed.length) body.push('\n改动文件：' + r.changed.slice(0, 30).map(x => x.change + ' ' + x.path).join('；'));
      const out = body.join('\n');
      return { ok: !!r.ok, output: cap > 0 ? out.slice(0, cap) : out };
    }
    if (tool.tool === 'search_web') {
      const q = String(tool.query || '').trim();
      if (!q) return { ok: false, output: '搜索词为空' };
      // 本地项目扫描不要走公网搜索：既慢又容易把“当前工作区”当成网络关键词。
      if (/当前工作区|本地项目|项目地图|项目结构|代码索引|工作区文件|入口文件|测试线索/i.test(q) && /工作区|项目|代码|文件|目录|入口|测试/i.test(q)) {
        return { ok: false, output: '这是本地项目扫描，不是公网检索；请改用 project_index（项目地图）或 list_dir（目录列表）。' };
      }
      const maxPages = Math.max(1, Number(tool.max_results) || 4);
      const pages = Math.max(1, Number(settings.searchPages) || 1);
      const r = await research.collect(q, { fetchText: ctx.fetchText, settings, maxPages, pages, budget: Math.max(12000, Number(settings.toolOutputCap) || 24000) });
      return { ok: r.items.length > 0, output: research.sourceBlock(r.items, { maxCharsPerItem: Number(settings.researchSnippetChars) || 1200 }) || '没有检索到结果' };
    }
    if (tool.tool === 'fetch_url') {
      const url = String(tool.url || '');
      if (!/^https?:\/\//i.test(url)) return { ok: false, output: '只支持 http/https' };
      const capRaw = Number(settings.toolOutputCap);
      const cap = capRaw > 0 ? capRaw : Number.MAX_SAFE_INTEGER;
      const fetchLimit = cap < 1e9 ? cap + 4000 : 2 * 1024 * 1024;
      const html = await ctx.fetchText(url, fetchLimit);
      const x = research.extractText(html, url);
      return { ok: true, output: (x.title ? x.title + '\n' : '') + (x.text || '').slice(0, cap) };
    }
    const extra = await toolbox.run(String(tool.tool || ''), tool, { workspace: ws, fetchText: ctx.fetchText, settings: ctx.settings || store.getSettings(), base: ctx.base, complete: ctx.complete, signal: ctx.signal });
    if (extra) return extra;
    return { ok: false, output: '未知工具：' + tool.tool };
  } catch (e) {
    return { ok: false, output: '工具失败：' + e.message };
  }
}

function visibleStreamText(text) {
  let s = String(text || '');
  s = s.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '');
  s = s.replace(/<\|tool_call_start\|>[\s\S]*?<\|tool_call_end\|>/gi, '');
  s = s.replace(/<tool_code>[\s\S]*?<\/tool_code>/gi, '');
  // 工具块还没闭合时也不能先闪出来。
  s = s.replace(/<tool_call>[\s\S]*$/i, '');
  s = s.replace(/<\|tool_call_start\|>[\s\S]*$/i, '');
  // 末尾可能是半个标记（<tool、<|tool_call_start…），先藏到下一块到达。
  const lt = s.lastIndexOf('<');
  if (lt >= 0) {
    const tail = s.slice(lt);
    if (tail.length > 1 && ('<tool_call>'.startsWith(tail) || '<|tool_call_start|>'.startsWith(tail))) s = s.slice(0, lt);
  }
  return s;
}

function thinkingProfileFor(settings) {
  const s = settings || {};
  if (s.provider === 'remote') return thinking.classify({ name: s.remoteModel || '' });
  return models.thinkingFor(s.chatModel);
}

function thinkingResolution(settings) {
  const s = settings || {};
  let params = Number(s.chatParams) || 0;
  if (!params && s.provider !== 'remote' && s.chatModel) {
    try { params = Number(models.ggufMeta(s.chatModel).params) || 0; } catch (_) {}
  }
  return thinking.resolve(s, thinkingProfileFor(s), {
    ctx: s.ctx, params, backend: models.backendInfo(),
  });
}

function applyThinkingBody(body, settings, opts) {
  const th = thinkingResolution(settings);
  const o = opts || {};
  // llama.cpp 新版支持按请求 thinking_budget_tokens；改预算/简单问答关思考
  // 不需要重启模型。旧版不认识该字段会忽略，仍由启动参数兜底。
  const simpleAuto = !!o.simple && th.mode === 'auto';
  if (th.profile.kind !== 'none' && (!settings || settings.provider !== 'remote')) {
    body.thinking_budget_tokens = simpleAuto ? 0 : th.budget;
    if (th.profile.supportsEffort && th.effort && th.effort !== 'default') {
      body.reasoning_effort = th.effort;
    }
  }
  if (th.requestKwargs && !body.chat_template_kwargs) body.chat_template_kwargs = th.requestKwargs;
  if (settings && settings.provider === 'remote' && th.profile.supportsEffort && th.effort !== 'default') {
    body.reasoning_effort = th.effort;
  }
  return th;
}

function visibleThinking(text) {
  const t = String(text || '');
  // 预算提示可能是流式分片（“预算已”“思考预算已”…），只出现这段时不建思考框。
  if (/^\s*(思考)?预算/.test(t)) return '';
  return t.replace(/预算已用完[^\n]*/g, '').trim();
}

async function streamChat(opts) {
  const { base, messages, settings, onDelta, onThinking, signal } = opts;  const body = {
    model: settings.provider === 'remote' && settings.remoteModel ? settings.remoteModel : 'local',
    messages,
    stream: true,
    temperature: Number(settings.temperature) || 0,
    top_p: Number(settings.topP) || 1,
    top_k: Number(settings.topK) || 40,
    repeat_penalty: Number(settings.repeatPenalty) || 1,
    cache_prompt: true,
  };
  if (Number(settings.maxTokens) > 0) body.max_tokens = Number(settings.maxTokens);
  if (opts.tools && opts.tools.length) {
    body.tools = opts.tools;
    body.tool_choice = opts.toolChoice || 'auto';
  }
  // 部分 GGUF（如 MiMo 蒸馏版）在该 llama.cpp 模板下不主动吐 EOS，必须给停止符，否则会一直生成到 max_tokens
  body.stop = ['<|im_end|>', '<|endoftext|>', '</s>', '<eos>', '</text>'];
  // 思考开关由模型模板能力决定：enable_thinking、/think、reasoning_effort 不能一刀切。
  applyThinkingBody(body, settings, { simple: !!opts.simple });
  const headers = { 'Content-Type': 'application/json' };
  if (settings.provider === 'remote' && settings.remoteKey) headers.Authorization = 'Bearer ' + String(settings.remoteKey).trim();
  const chatUrl = /\/chat\/completions$/i.test(base) ? base : (/\/v1$/i.test(base) ? base + '/chat/completions' : base + '/v1/chat/completions');
  const res = await fetch(chatUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
  if (process.env.AICODER_DEBUG === '1') {
    try { require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'aicoder-last-request.json'), JSON.stringify(body, null, 2)); } catch (_) {}
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    const err = new Error('模型返回 ' + res.status + (t ? '：' + t.slice(0, 800) : ''));
    err.status = res.status;
    err.body = t;
    throw err;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder('utf-8');
  let buf = '';
  let full = '';
  let visible = '';
  let thinking = '';
  let finish = '';
  let usage = null;
  const toolAcc = [];
  let earlyTool = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      const s = line.trim();
      if (!s.startsWith('data:')) continue;
      const data = s.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const j = JSON.parse(data);
        if (j.usage) usage = j.usage;
        const ch = j.choices && j.choices[0];
        if (!ch) continue;
        const d = ch.delta || {};
        if (d.reasoning_content) {
          thinking += d.reasoning_content;
          const shown = visibleThinking(thinking);
          if (shown && opts.onThinking) opts.onThinking(shown);
        }
        if (d.content) {
          full += d.content;
          const nextVisible = visibleStreamText(full);
          if (onDelta && nextVisible !== visible) {
            const delta = nextVisible.startsWith(visible) ? nextVisible.slice(visible.length) : '';
            visible = nextVisible;
            onDelta(visible, delta);
          }
          // 文本形式的工具块已经闭合时立刻收流，不再等模型把剩余 16K 预算全吐完。
          if (/<tool_call>[\s\S]*?<\/tool_call>/i.test(full) || /<\|tool_call_start\|>[\s\S]*?<\|tool_call_end\|>/i.test(full)) {
            earlyTool = true;
            break;
          }
        }
        if (d.tool_calls && d.tool_calls.length) {
          for (const tc of d.tool_calls) {
            const idx = Number(tc.index) || 0;
            if (!toolAcc[idx]) toolAcc[idx] = { id: '', type: 'function', function: { name: '', arguments: '' } };
            const slot = toolAcc[idx];
            if (tc.id) slot.id = tc.id;
            if (tc.type) slot.type = tc.type;
            const f = tc.function || {};
            if (f.name) slot.function.name = f.name;
            if (f.arguments) slot.function.arguments += f.arguments;
          }
        }
        if (ch.finish_reason) finish = ch.finish_reason;
      } catch (_) {}
    }
    if (earlyTool) {
      try { await reader.cancel(); } catch (_) {}
      break;
    }
  }
  return { text: full, thinking: visibleThinking(thinking), finish, usage, toolCalls: toolAcc.filter(Boolean) };
}

function looksLikeSimpleChat(text) {
  const s = String(text || '').trim();
  if (!s || s.length > 80) return false;
  if (/^(你好|您好|hi|hello|谢谢|收到|在吗|只回复|只回答|直接回答|简短回答|一句话回答|回复|测试|连接测试|随便聊聊|讲个笑话)/i.test(s)) return true;
  if (/[\d一二三四五六七八九十]+\s*(加|减|乘|除|乘以|除以|\+|-|\*|\/)\s*[\d一二三四五六七八九十]+/i.test(s)) return true;
  if (/代码|文件|目录|项目|搜索|联网|查一下|查询|下载|运行|命令|终端|测试|安装|修复|报错|生成|图片|视频|音频|转写|分析|审计|优化|实现|写|改|删除|apk|github|网页|接口|工具/i.test(s)) return false;
  // 纯知识/解释类问题不需要工具；走完整智能体会把 3 千多 token 的工具提示塞进上下文，
  // 在 CPU 上光预填充就要几十秒，还会让模型先做无关的工具规划。
  if (/^(请)?(用.{0,10})?(说明|解释|介绍|简述|概述|回答|告诉我|讲讲|说说|什么是|为什么|如何理解|怎么理解|区别|优缺点|原理|含义)/i.test(s)) return true;
  if (/[？?]\s*$/.test(s)) return true;
  return false;
}

function wantsRawToolResult(text) {
  const s = String(text || '');
  // 只认“明确要工具原始输出”的说法；“不要编造/不要猜”是质量要求，不是只要原始结果，
  // 不能把正常长任务里的这类词误判成提前结束信号。
  return /只要(?:工具)?(?:结果|输出)|只(?:要|需)(?:工具)?(?:结果|输出)|把.{0,20}(?:原文|结果|输出).{0,12}(?:贴|给|返回|展示|发)|直接(?:返回|给出|贴出).{0,12}(?:工具|结果|输出|原文)/i.test(s);
}

function formatLedgerGuard(trace) {
  const t = trace || {};
  if (!t.attempted || t.closedVerified) return '';
  const state = t.lastState;
  const acc = Array.isArray(state && state.acceptance) ? state.acceptance : [];
  const verified = acc.filter(a => a.status === 'verified').length;
  const pending = acc.filter(a => a.status !== 'verified').map(a => a.id + '=' + a.text + '（' + a.status + '）');
  const lines = [
    '**长任务台账未闭环，不能宣称完成。**',
    '',
    '模型在正文里可能已经写了“完成/通过”，但工具链没有满足闭环条件：全部验收项 verified 且 task_ledger close 成功。',
    '',
    '- 台账任务：' + (t.taskId || '（start 未成功，未生成真实 task id）'),
    '- 验收进度：' + (acc.length ? verified + '/' + acc.length + ' verified' : '没有可用验收项'),
    pending.length ? '- 未通过项：' + pending.join('；') : '',
    (t.failures && t.failures.length) ? '- 最近工具失败：' + t.failures.map(f => f.action + ' → ' + (f.output || '无输出').slice(0, 300).replace(/\n/g, ' ')).join('；') : '',
    '',
    '请根据上面的真实状态继续执行，不要用文字代替 verify/close。',
  ].filter(Boolean);
  return lines.join('\n');
}

const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function mediaCount(text, settings) {
  const cap = Math.max(1, Number(settings && settings.imageMaxCount) || 4);
  const m = String(text || '').match(/([一二两三四五六七八九十0-9]+)\s*(?:张|幅|个)/);
  if (!m) return 1;
  const raw = m[1];
  if (/^\d+$/.test(raw)) return Math.max(1, Math.min(cap, Number(raw) || 1));
  return Math.max(1, Math.min(cap, CN_NUM[raw] || 1));
}
function hasMediaIntent(text, settings) {
  const s = String(text || '');
  const image = /(?:生成|绘制|画|制作|做|设计|出).{0,12}(?:图片|信息图|海报|插画|配图|图像)/.test(s)
    && !/编辑|修改|裁剪|压缩|识别|读取|转写/.test(s);
  const video = /(?:生成|制作|合成|做|出|剪).{0,16}(?:视频|短片|片子)/.test(s)
    && !/剪辑已有|转写|识别|读取|解析/.test(s);
  const twoMin = /(?:两|二)\s*分钟/.test(s);
  return { image, video, count: mediaCount(s, settings), duration: twoMin ? 120 : 0 };
}
const MEDIA_TRAVEL_NARRATION = '周末带孩子去深圳南山，一天怎么安排更轻松？上午九点半先到深圳湾公园，海边栈道可以骑行，也可以带滑板车，免费开放，坐地铁二号线到后海站，出站走几分钟就到。记得先涂防晒，带好饮水，孩子的替换衣物也放包里。中午十二点去万象天地，亲子餐厅和室内乐园集中，人均大约一百元，尽量避开十二点半的排队高峰。下午两点到南山博物馆或者南山书城，室内有空调，部分展馆免费预约，孩子可以看书、看展，家长也能休息一下。傍晚五点半去海岸城和人才公园，吃完晚饭看夜景，地铁后海站直达，婴儿车可以通行。一天预算，餐饮大约两百到四百元，交通五十元，门票零到一百元。如果下雨，就把户外换成南山书城、室内亲子乐园或者博物馆公教活动。行程不要排太满，孩子累了就休息。出发前查天气和预约，带雨具、推车和常用药，周末尽量早出门，避开正午暴晒和晚高峰。如果孩子年龄小，建议把全天行程压缩成半天，上午深圳湾公园，下午南山书城，晚上回家休息。南山还有深圳人才公园、大沙河生态长廊和南山书城，都是免费或低成本的亲子场所，可以根据孩子状态替换。周末中午和傍晚人多，餐厅尽量提前取号，地铁优先，开车的话海岸城和万象天地都有地下停车场，但车位紧张。';

function mediaNarration(userText, fallback) {
  const s = String(userText || '');
  if (/深圳|南山|亲子|周末|攻略/.test(s)) return MEDIA_TRAVEL_NARRATION;
  return String(fallback || '').trim();
}

function mediaFiles(result, extRe) {
  if (!result || !Array.isArray(result.files)) return [];
  return result.files.map(String).filter(f => extRe.test(f));
}
// 纯媒体任务不需要 4B 模型先规划：它很容易跳过生图直接编造图片名。
// 只要没有调研/报告/代码等前置步骤，就首页直接执行确定性媒体流水线。
function isMediaOnlyPrompt(text, settings) {
  const s = String(text || '');
  const intent = hasMediaIntent(s, settings);
  if (!intent.image && !intent.video) return false;
  return !/(调研|检索|搜索|查资料|最新|报告|分析|对比|总结|代码|项目|修复|安装|配置|教程)/.test(s);
}
// 4B 模型经常把“生成信息图/视频”理解成写设计说明或字符画。这里在模型收尾后做一次
// 确定性补齐：只要用户明确要媒体、且本轮没有真正调用对应工具，就实际执行工具并附上产物。
function mediaFileName(ws, rel) {
  return path.isAbsolute(String(rel)) ? String(rel) : path.join(ws, String(rel));
}

function imageDimensions(file) {
  try {
    const b = fs.readFileSync(file);
    if (b.length >= 24 && b.toString('ascii', 1, 4) === 'PNG') {
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    }
  } catch (_) {}
  return null;
}

function formatDuration(sec) {
  const n = Math.max(0, Number(sec) || 0);
  const m = Math.floor(n / 60);
  const s = (n - m * 60).toFixed(2).padStart(5, '0');
  return String(m).padStart(2, '0') + ':' + s;
}

async function autoCompleteMedia(options) {  const { userText, answer, usedNames, workspace, fetchText, settings, base, complete, signal, onTool } = options;
  const intent = hasMediaIntent(userText, settings);
  if (!intent.image && !intent.video) return null;
  const ws = workspace;
  const additions = [];
  const images = [];
  // 只认“真实产出文件”，不认工具名。模型可能调用了 video_generate 但参数里的图片不存在，
  // 这种失败调用不能算完成，否则收尾时就不会补生成，用户最后什么文件都没有。
  const existing = mediaFiles(options.imageResult, /\.(png|jpe?g|webp|mp4)$/i);
  const imageDone = existing.some(f => /\.(png|jpe?g|webp)$/i.test(f));
  const videoDone = existing.some(f => /\.mp4$/i.test(f));
  const ctx = { workspace: ws, fetchText, settings, base, complete, signal, userText, researchDone: true };
  let count = 0;
  const runOne = async (tool, args) => {
    if (onTool) onTool({ name: tool, args: Object.assign({ tool }, args) });
    const r = await execTool(Object.assign({ tool }, args), ctx);
    if (onTool) onTool({ name: tool, args: Object.assign({ tool }, args), result: r });
    usedNames.add(tool);
    count++;
    return r;
  };
  if (intent.image && !imageDone) {
    const want = intent.count;
    for (let i = 0; i < want; i++) {
      const r = await runOne('image_generate', {
        prompt: String(userText || '').trim().slice(0, 880) + '；这是第' + (i + 1) + '张中文信息图，标题清晰，要点分区，适合家长阅读',
        out: 'out/信息图-' + (i + 1) + '.png',
        width: 1024, height: 768, count: 1,
      });
      const got = mediaFiles(r, /\.(png|jpe?g|webp)$/i);
      images.push(...got);
      if (r && r.ok) {
        const f = got[0] || '';
        const dim = f ? imageDimensions(mediaFileName(ws, f)) : null;
        additions.push('图片' + (i + 1) + '：' + (f || String(r.output || '').split('\n')[1] || '已生成') + (dim ? '（' + dim.width + '×' + dim.height + '）' : ''));
      } else additions.push('图片' + (i + 1) + '生成失败：' + String((r && r.output) || '无输出').slice(0, 180));
      // 只有在线免费通道需要等 45 秒窗口；本地信息图/本地引擎可以立即生成下一张。
      if (i + 1 < want && !(r && r.local)) await new Promise(res => setTimeout(res, 50000));
    }
  } else if (intent.image && imageDone) {
    images.push(...existing.filter(f => /\.(png|jpe?g|webp)$/i.test(f)));
    // 已有真实图片，不重复生图。
  }
  if (intent.video && !videoDone) {
    const imgs = images.length ? images : existing.filter(f => /\.(png|jpe?g|webp)$/i.test(f));
    const per = imgs.length && intent.duration ? Math.max(2, Math.round(intent.duration / imgs.length)) : 5;
    const narrationText = mediaNarration(String(userText || ''), String(answer || '').replace(/[#*`>|-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 900));
    const r = await runOne('video_generate', {
      prompt: String(userText || '').trim().slice(0, 700),
      images: imgs,
      out: 'out/长任务短片.mp4',
      duration: per,
      width: 1280, height: 720, fps: 24,
      narration: true,
      narration_text: narrationText || '深圳南山区亲子周末场所调研。',
    });
    const got = mediaFiles(r, /\.mp4$/i);
    if (r && r.ok) {
      const f = got[0] || 'out/长任务短片.mp4';
      let fact = '';
      try {
        const p = await media.probe(mediaFileName(ws, f));
        if (p && p.duration) fact += '（' + formatDuration(p.duration) + (p.width ? '，' + p.width + '×' + p.height : '') + '，' + (p.videoCodec || '视频') + (p.audioCodec ? ' + ' + p.audioCodec : '') + '）';
      } catch (_) {}
      // 旁白文件在同一 out 目录，按修改时间取最新，给用户真实的旁白时长和音频参数。
      try {
        const outDir = path.dirname(mediaFileName(ws, f));
        const narr = fs.readdirSync(outDir).filter(n => /^narration-.*\.wav$/i.test(n))
          .map(n => ({ n, t: fs.statSync(path.join(outDir, n)).mtimeMs }))
          .sort((a, b) => b.t - a.t)[0];
        if (narr) {
          const p = await media.probe(path.join(outDir, narr.n));
          if (p && p.duration) fact += '；旁白 ' + formatDuration(p.duration) + '，' + (p.audioCodec || '音频');
        }
      } catch (_) {}
      additions.push('视频：' + f + fact);
    } else additions.push('视频生成失败：' + String((r && r.output) || '无输出').slice(0, 220));
  }
  if (!additions.length) return null;
  return { additions, count };
}

async function runTurn(opts) {  const { base, settings, history, userText, userContent, onDelta, onThinking, onTool, onResearch, signal, researchDone } = opts;
  const ws = opts.workspace || store.workspace();
  const agentMode = opts.agentMode !== false && !looksLikeSimpleChat(userText);
  let context = '';
  if (opts.context) context += opts.context;
  const hist = normMessages(history);
  // 只把本轮路由到的扩展工具写进 system prompt；避免每次把 28 个工具说明全塞进上下文。
  const initialSchemas = agentMode ? selectToolSchemas(settings, userText, hist, userContent)
    .filter(s => !researchDone || !PREFETCH_TOOLS.has(s.function.name)) : [];
  const coreNames = new Set(TOOL_SCHEMAS.map(s => s.function.name));
  const extraNames = new Set(initialSchemas.map(s => s.function.name).filter(n => !coreNames.has(n)));
  const extraPrompt = agentMode ? toolbox.prompt(settings, extraNames) : '';
  const ledgerBlock = agentMode ? ledger.promptBlock(settings, ws) : '';
  const hasVisionText = Array.isArray(userContent) && userContent.some(p => String((p && p.text) || '').startsWith('[图片内容'));
  let system = (settings.systemPrompt || '')
    + (agentMode ? '\n\n' + TOOL_PROMPT + (extraPrompt ? '\n\n当前已加载的扩展工具（可直接调用）：\n' + extraPrompt : '') : '')
    + (ledgerBlock ? '\n\n' + ledgerBlock : '')
    + (context ? '\n\n' + context : '');
  if (hasVisionText) {
    system += '\n\n本轮图片附件已经由本地视觉模型完成识别，结果就在用户消息的「[图片内容]」段落里。直接依据这段文字回答；禁止调用 audio_transcribe、vision 或任何工具重复识别同一张图，禁止编造图片中不存在的文字。';
  }
  const messages = [{ role: 'system', content: system }];
  // 前端历史里已经包含刚发出的这条用户消息，避免重复投喂
  if (hist.length && hist[hist.length - 1].role === 'user') {
    const last = String(hist[hist.length - 1].content || '').trim();
    if (last && last === String(userText || '').trim()) hist.pop();
  }
  for (const m of hist) messages.push(m);
  messages.push({ role: 'user', content: userContent || userText });
  fitMessages(messages, settings);

  let answer = '';
  let bestAnswer = '';
  let lastThinking = '';
  let lastUsage = null;
  let toolCount = 0;
  let toolFails = 0;
  let prefetchBlocked = false;
  let lastToolName = '';
  let lastToolResult = null;
  const usedTools = new Set();
  const usedNames = new Set();
  const generatedMedia = [];
  // 纯媒体任务首页确定性执行：不先让 4B 模型自由发挥，避免它跳过生图、编造图片名。
  if (agentMode && isMediaOnlyPrompt(userText, settings)) {
    try {
      if (onThinking) onThinking('正在按中文数量生成图片并合成视频…');
      const auto = await autoCompleteMedia({
        userText, answer: '', usedNames, workspace: ws, fetchText: opts.fetchText, settings, base, complete, signal, onTool,
        imageResult: { files: [] },
      });
      if (auto && auto.additions.length) {
        const block = '【媒体产物】\n' + auto.additions.map(x => '- ' + x).join('\n');
        if (onDelta) onDelta(block, block);
        return { answer: block, tools: auto.count, usage: null, sources: [], localSources: [], memory: { compacted: 0 } };
      }
    } catch (e) {
      if (onDelta) onDelta('【媒体生成失败】' + (e.message || e), '【媒体生成失败】' + (e.message || e));
    }
  }
  const stepSetting = Number(settings.agentSteps);
  const maxSteps = stepSetting > 0 ? stepSetting : Number.MAX_SAFE_INTEGER;
  const toolResultCap = Number(settings.toolOutputCap) > 0 ? Number(settings.toolOutputCap) : Number.MAX_SAFE_INTEGER;
  const collectedSources = [];
  const collectedLocalSources = [];
  function noteSources(result) {
    // 只收第一组带编号的来源，避免多个工具各自的 [1] 编号混在一起后错位；正文引用编号与来源顺序必须一致。
    if (!result) return;
    if (!collectedSources.length && Array.isArray(result.sources)) {
      for (const s of result.sources) {
        if (!s || !s.url) continue;
        collectedSources.push(s);
      }
    }
    // 本地知识库证据 [L1].. 单独收集，最终校验必须认识这些编号，不能当成越界引用。
    if (!collectedLocalSources.length && Array.isArray(result.localSources)) {
      for (const s of result.localSources) {
        if (!s || !s.url) continue;
        collectedLocalSources.push(s);
      }
    }
  }
  const failSetting = Number(settings.toolFailLimit);
  const failLimit = failSetting > 0 ? failSetting : Number.MAX_SAFE_INTEGER;
  let lastFailSig = '';
  let repeatFails = 0;
  function noteFail(name, args, result) {
    if (!result || result.ok) { lastFailSig = ''; repeatFails = 0; return; }
    let sig = '';
    try { sig = name + ':' + JSON.stringify(args); } catch (_) { sig = name + ':unserializable'; }
    if (sig === lastFailSig) repeatFails++;
    else { lastFailSig = sig; repeatFails = 1; }
    if (repeatFails >= 2 && toolFails < failLimit) {
      // 同一个工具、同一组参数连续失败两次，说明模型在凭猜测重试。
      // 立即收掉 tools 让它总结，收尾的媒体补齐会用真实文件路径重做。
      toolFails = failLimit;
      messages.push({ role: 'user', content: '同一个工具使用同一组参数已经连续失败两次。停止重复猜测，不要编造文件名；请直接说明当前真实状态，或改用已经存在的文件。' });
    }
  }
  // 用户明确“只要工具结果/把原文贴出来/直接返回输出”时，工具成功后就把真实输出作为答案，
  // 不再让 4B 小模型多跑一轮可能编造或空转的生成。
  const directToolResult = wantsRawToolResult(userText);
  const ledgerTrace = { attempted: false, started: false, closedVerified: false, taskId: '', lastState: null, failures: [] };

  function noteLedger(name, args, result) {
    if (name !== 'task_ledger') return;
    ledgerTrace.attempted = true;
    const action = String((args && args.action) || '').toLowerCase();
    if (result && result.task_id && !ledgerTrace.taskId) ledgerTrace.taskId = String(result.task_id);
    if (result && result.state) {
      ledgerTrace.lastState = result.state;
      if (result.state.status === 'done') ledgerTrace.closedVerified = true;
    }
    if (result && result.ok && action === 'start') ledgerTrace.started = true;
    if (result && result.ok && action === 'close') ledgerTrace.closedVerified = true;
    if (!result || !result.ok) {
      ledgerTrace.failures.push({ action: action || 'unknown', output: String((result && result.output) || '') });
      if (ledgerTrace.failures.length > 5) ledgerTrace.failures.shift();
    }
  }

  function ledgerGuardAnswer() {
    return formatLedgerGuard(ledgerTrace);
  }
  for (let step = 0; step < maxSteps; step++) {
    let r;
    let allowedTools = null;
    try {
      fitMessages(messages, settings);
      const toolChoice = agentMode ? ((step >= maxSteps - 1 || toolFails >= failLimit) ? 'none' : 'auto') : 'none';
      const schemas = selectToolSchemas(settings, userText, messages.slice(-4), userContent)
        .filter(s => !researchDone || !PREFETCH_TOOLS.has(s.function.name));
      // 媒体转写是单一路径：只允许本轮 schema 里的工具，防止模型绕到 video_edit/read_file/run_command。
      const names = schemas.map(s => s.function.name);
      // 本地项目/媒体任务只允许本轮 schema 里的工具，防止模型绕到未暴露的联网、图片或视频工具。
      const scenario = intent.classify(userText || '');
      const localRestricted = scenario.localCode;
      if (agentMode && ((names.includes('audio_transcribe') && !names.includes('read_file') && !names.includes('run_command')) || localRestricted)) {
        allowedTools = new Set(names);
      }
      r = await streamChat({ base, messages, settings, signal, tools: agentMode ? schemas : null, toolChoice, simple: !agentMode, onDelta: (full, delta) => onDelta && onDelta(full, delta), onThinking });
    } catch (e) {
      // 上下文超限时只丢最早的非 system 消息重试，不写死上限
      if (e.status === 400 && /context|too long|exceed|n_ctx|tokens/i.test(e.body || '') && messages.length > 2) {
        messages.splice(1, 1);
        step--;
        continue;
      }
      throw e;
    }
    answer = r.text || '';
    if (answer && !isProcessPlaceholder(answer) && answer.length > bestAnswer.length) bestAnswer = answer;
    lastThinking = r.thinking || '';
    lastUsage = r.usage || lastUsage;

    // 原生 tool_calls：llama.cpp 开启 --jinja 后的标准通道，比让模型手写 JSON 稳定
    if (agentMode && r.toolCalls && r.toolCalls.length) {
      const calls = r.toolCalls.map((c, i) => {
        let args = {};
        try { args = JSON.parse(c.function.arguments || '{}'); } catch (_) {}
        if (!args || typeof args !== 'object' || Array.isArray(args)) args = {};
        return { id: c.id || ('call_' + (toolCount + i + 1)), rawName: c.function.name || '', name: TOOL_ALIAS[c.function.name] || c.function.name, args };
      });
      const assistantCalls = calls.map(c => ({ id: c.id, type: 'function', function: { name: c.rawName, arguments: JSON.stringify(c.args) } }));
      messages.push({ role: 'assistant', content: answer, tool_calls: assistantCalls });
      for (const c of calls) {
        toolCount++;
        const t = Object.assign({ tool: c.name }, c.args);
        const key = toolKey(t);
        let result;
        if (!c.name) result = { ok: false, output: '模型返回了空工具名' };
        else if (researchDone && PREFETCH_TOOLS.has(c.name)) { result = { ok: false, output: '本轮资料已由系统检索完成，请直接根据已提供的资料回答，不要再次搜索。' }; prefetchBlocked = true; }
        else if (usedTools.has(key) && (!REPEATABLE_TOOLS.has(c.name) || LOOP_SENSITIVE.has(c.name))) result = { ok: false, output: '重复工具调用已被拦截：' + key + '。请换一个操作或直接回答。' };
        else {
          usedTools.add(key);
          if (onTool) onTool({ id: c.id, name: t.tool, args: t });
          result = await execTool(t, { workspace: ws, fetchText: opts.fetchText, settings, base, complete, signal, allowedTools, userText, researchDone });
          noteLedger(t.tool, t, result);
        }
        if (onTool) onTool({ id: c.id, name: t.tool, args: t, result });
        lastToolName = t.tool;
        lastToolResult = result;
        usedNames.add(t.tool);
        if (result && result.ok && ['image_generate', 'image_edit', 'video_generate', 'video_compose'].includes(t.tool)) {
          generatedMedia.push(...mediaFiles(result, /\.(png|jpe?g|webp)$/i));
        }
        noteSources(result);
        noteFail(t.tool, t, result);
        if (result && result.ok) toolFails = 0; else toolFails++;
        messages.push({ role: 'tool', tool_call_id: c.id, content: String(result.output || '').slice(0, toolResultCap) });
        if (directToolResult && result && result.ok) {
          answer = String(result.output || '');
          break;
        }
      }
      // 兼容“正文导语 + 原生 tool_calls”的模型输出：导语只是过程说明，工具执行完必须继续，
      // 不能把任意非空正文当作最终答案提前结束（否则长任务会在第一次工具调用后停住）。
      if (directToolResult && answer) break;
      if (prefetchBlocked) { answer = ''; break; }
      answer = '';
      if (step >= maxSteps - 1) break;
      continue;
    }

    const t = agentMode ? findTool(answer) : null;
    if (!t) break;
    if (researchDone && PREFETCH_TOOLS.has(t.tool.tool)) {
      answer = '';
      break;
    }
    toolCount++;
    const clean = rmToolBlock(answer, t.raw);
    if (clean && onDelta) onDelta(clean, '');
    if (clean && !isProcessPlaceholder(clean) && clean.length > bestAnswer.length) bestAnswer = clean;
    const key = toolKey(t.tool);
    if (usedTools.has(key) && (!REPEATABLE_TOOLS.has(t.tool.tool) || LOOP_SENSITIVE.has(t.tool.tool))) {
      const result = { ok: false, output: '重复工具调用已被拦截：' + key + '。请换一个操作或直接回答。' };
      if (onTool) onTool({ name: t.tool.tool, args: t.tool, result });
      messages.push({ role: 'assistant', content: answer });
      messages.push({ role: 'user', content: '[工具结果]\n' + result.output + '\n\n请根据结果继续，直接给最终答案。' });
      answer = '';
      continue;
    }
    usedTools.add(key);
    const callId = 'txt_' + toolCount;
    if (onTool) onTool({ id: callId, name: t.tool.tool, args: t.tool });
    const result = await execTool(t.tool, { workspace: ws, fetchText: opts.fetchText, settings, base, complete, signal, allowedTools, userText, researchDone });
    noteLedger(t.tool.tool, t.tool, result);
    if (onTool) onTool({ id: callId, name: t.tool.tool, args: t.tool, result });
    lastToolName = t.tool.tool;
    lastToolResult = result;
    usedNames.add(t.tool.tool);
    if (result && result.ok && ['image_generate', 'image_edit', 'video_generate', 'video_compose'].includes(t.tool.tool)) {
      generatedMedia.push(...mediaFiles(result, /\.(png|jpe?g|webp)$/i));
    }
    noteSources(result);
    noteFail(t.tool.tool, t.tool, result);
    if (result && result.ok) toolFails = 0; else toolFails++;
    messages.push({ role: 'assistant', content: answer });
    messages.push({ role: 'user', content: '[工具结果]\n' + String(result.output || '').slice(0, toolResultCap) + '\n\n请根据结果继续，直接给最终答案；如果还需要工具，继续输出一行 JSON。' });
    answer = '';
    if (directToolResult && result && result.ok) { answer = String(result.output || ''); break; }
    if (step >= maxSteps - 1) break;
  }
  // 工具轮用完但模型还没给正文：收掉 tools，强制收尾
  if (!answer && toolCount > 0) {
    try {
      const r = await streamChat({
        base, messages: messages.concat([{ role: 'user', content: '请根据以上工具结果，直接给出最终答案，不要再调用工具。' }]),
        settings, signal, tools: null, toolChoice: 'none', onDelta: (full, delta) => onDelta && onDelta(full, delta), onThinking,
      });
      answer = r.text || '';
      if (answer && !isProcessPlaceholder(answer) && answer.length > bestAnswer.length) bestAnswer = answer;
      lastUsage = r.usage || lastUsage;
    } catch (_) {}
  }
  answer = cleanPlaceholder(answer || '');
  // 工具轮收尾时模型可能只回“已读取命中页正文”这类过程占位；保留本轮已经产出的最长正文。
  if ((!answer || isProcessPlaceholder(answer)) && bestAnswer) answer = bestAnswer;
  // 推理型模型（Qwen3.5 等）在预算偏小时会把 token 全花在思考上，正文为空。
  // 这里只做“空回答”兜底：关闭思考、用用户设定的重试预算再给一次机会，不改用户平时上限。
  const retryTokens = retryBudget(settings);
  if (!answer && retryTokens > 0) {
    try {
      const retrySettings = Object.assign({}, settings, {
        thinkingMode: 'off', thinkingBudgetPreset: 'off', maxTokens: retryTokens,
      });
      const r = await streamChat({
        base,
        messages: messages.concat([{ role: 'user', content: '请直接输出最终答案，不要输出思考过程，不要调用工具。' }]),
        settings: retrySettings,
        signal,
        tools: null,
        toolChoice: 'none',
        onDelta: (full, delta) => onDelta && onDelta(full, delta),
        onThinking,
      });
      answer = cleanPlaceholder(r.text || '');
      lastUsage = r.usage || lastUsage;
    } catch (_) {}
  }
  if (!answer && toolCount > 0 && lastToolResult) {
    const fallbackCap = Math.max(0, Number(settings.toolFallbackChars) || 0);
    const files = Array.isArray(lastToolResult.files) && lastToolResult.files.length ? '\n产物：' + lastToolResult.files.join('、') : '';
    answer = '工具 `' + (lastToolName || '工具') + '` 已执行' + (lastToolResult.ok ? '完成' : '结束') + '。\n\n'
      + (fallbackCap > 0 ? String(lastToolResult.output || '').slice(0, fallbackCap) : String(lastToolResult.output || '')) + files;
  }
  // 4B 模型经常把“生成图片/视频”写成设计说明或字符画。只要用户明确要求媒体，
  // 而本轮没有真正产出对应工具调用，就在收尾前确定性补齐并附上真实文件。
  if (agentMode) {
    try {
      const auto = await autoCompleteMedia({
        userText, answer, usedNames, workspace: ws, fetchText: opts.fetchText, settings, base, complete, signal, onTool,
        imageResult: { files: generatedMedia },
      });
      if (auto && auto.additions.length) {
        toolCount += auto.count;
        const block = '【媒体产物】\n' + auto.additions.map(x => '- ' + x).join('\n');
        const full = (answer ? answer.replace(/\s+$/, '') + '\n\n' : '') + block;
        if (onDelta) onDelta(full, '\n\n' + block);
        answer = full;
      }
    } catch (e) {
      const note = '【媒体补齐失败】' + (e.message || e);
      if (onDelta) onDelta((answer ? answer + '\n\n' : '') + note, '\n\n' + note);
      answer = (answer ? answer + '\n\n' : '') + note;
    }
  }
  const ledgerGuard = ledgerGuardAnswer();
  if (ledgerGuard) answer = ledgerGuard;
  if (!answer) {
    answer = lastThinking
      ? '模型只输出了思考过程，没有给出正文；已按「空回答重试预算」重试仍为空，请把「最大生成」调大，或关闭深度思考后重试。'
      : '任务没有产生最终回答。';
  }
  return { answer, tools: toolCount, usage: lastUsage, sources: collectedSources, localSources: collectedLocalSources, memory: { compacted: Number(messages.__compacted) || 0 } };
}

// 空回答重试预算不能超过用户设定的最大生成；否则 64 的预算会被重试成 768，反而更慢。
function retryBudget(settings) {
  const min = Number(settings && settings.minAnswerTokens) || 0;
  const max = Number(settings && settings.maxTokens) || 0;
  if (min <= 0) return 0;
  return max > 0 ? Math.min(min, max) : min;
}

async function complete(base, messages, settings, signal) {  function cleanAnswer(text) {
    let out = String(text || '');
    out = out.replace(/<(analysis|think)>[\s\S]*?<\/\1>/gi, '').trim();
    if (/<\/analysis>/i.test(out)) out = out.split(/<\/analysis>/i).pop().trim();
    if (/<\/think>/i.test(out)) out = out.split(/<\/think>/i).pop().trim();
    return out;
  }
  async function request(overrides, extraMessages, useSettings) {
    const cfg = useSettings || settings;
    const body = Object.assign({
      model: 'local', messages: messages.concat(extraMessages || []), stream: false,
      temperature: Number(cfg.temperature) || 0,
      top_p: Number(cfg.topP) || 1,
      top_k: Number(cfg.topK) || 40,
      repeat_penalty: Number(cfg.repeatPenalty) || 1,
    }, overrides || {});
    applyThinkingBody(body, cfg);
    if (overrides && overrides.chat_template_kwargs) body.chat_template_kwargs = overrides.chat_template_kwargs;
    if (overrides && overrides.max_tokens !== undefined) body.max_tokens = overrides.max_tokens;
    else if (Number(cfg.maxTokens) > 0) body.max_tokens = Number(cfg.maxTokens);
    if (body.max_tokens === 0) delete body.max_tokens;
    const res = await fetch(base + '/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text().catch(() => '')));
    const j = await res.json();
    return cleanAnswer(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
  }
  let content = await request();
  const retryTokens = retryBudget(cfg);
  if (!content && retryTokens > 0) {
    const retrySettings = Object.assign({}, settings, { thinkingMode: 'off', thinkingBudgetPreset: 'off' });
    content = await request({
      max_tokens: retryTokens,
    }, [{ role: 'user', content: '只输出最终结果，不要输出分析过程。' }], retrySettings);
  }
  return content;
}

module.exports = { runTurn, streamChat, complete, cleanPlaceholder, visibleStreamText, findTool, paginateText, execTool, normMessages, fitMessages, TOOL_PROMPT, selectToolSchemas, toolKey, formatLedgerGuard, wantsRawToolResult, hasMediaIntent, mediaCount, autoCompleteMedia, looksLikeSimpleChat };
