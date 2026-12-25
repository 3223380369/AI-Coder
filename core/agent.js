'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { Readable } = require('stream');
const store = require('./store');
const research = require('./research');
const pageDate = require('./page-date');
const media = require('./media');
const toolbox = require('./toolbox');
const toolAssert = require('./tool-assert');
const stageGate = require('./stage-gate');
const projectMemory = require('./project-memory');
const designGuide = require('./design-guide');
const translateTool = require('../tools/translate_text.js');
const envCheck = require('./env-check');

// 记录“同一次任务里同一个文件同一段被读了几次”，用来打断反复读同一个文件。
const recentReads = new Map();
// 记录“这个文件根本读不到”的次数。文件不存在时模型往往换个起始行号再试，
// 一次几秒到几十秒，实测出现过同一个不存在的文件被连读 11 次。
const fileFails = new Map();
const sandbox = require('./sandbox');
const memory = require('./memory');
const intent = require('./intent');
const ledger = require('./task-ledger');
const skillPack = require('./skill-pack');
const receipts = require('./tool-receipts');
const models = require('./models');
const checkpoints = require('./checkpoints');
const thinking = require('./thinking');
const engineRegistry = require('./engine-registry');

const catalog = require('./tool-catalog');
const toolLabels = require('./tool-labels');
const contextPlan = require('./context-plan');
const factPrefetch = require('./fact-prefetch');
const { createMediaFlow } = require('./agent-media');

// 媒体意图、旁白、时长与确定性补全独立成模块；这里保留同名绑定，
// 外部调用方仍从 core/agent 取同样的函数。
const mediaFlow = createMediaFlow({ execTool, media, intent, fs, path });
const { mediaFiles, hasMediaIntent, mediaCount, mediaNarration, autoCompleteMedia, isMediaOnlyPrompt } = mediaFlow;
const { TOOL_SCHEMAS, TOOL_ALIAS, TOOL_PROMPT, buildToolPrompt, toolKey, selectToolSchemas } = catalog;


// 工具调用解析与消息裁剪独立成模块，这里只保留名字绑定，调用处不需要改名。
const {
  normMessages, msgCost, fitMessages, cleanPlaceholder, isProcessPlaceholder, xmlDecode, parseArgValue, splitTopLevel, parseCallArgs, parsePythonicCalls, knownToolName, findBarePythonicCall, findTool, PSEUDO_TAG_ANY, PSEUDO_TAG, TAG_HINTS, isToolJsonLine, rmToolBlock, REPEATABLE_TOOLS, PREFETCH_TOOLS, POINTED_RULES, pickPointedTool, POINTED_AUTO, pointedHeadline, pickPointedArgs, LOOP_SENSITIVE, paginateText, insideWorkspace,
} = require('./agent-parse');


// 内置写文件工具也要进检查点：原来只有 toolbox 里的外部工具会拍快照，
// write_file 直接走 store.writeFile，导致“让 AI 改过一次文件”后检查点面板还是空的。
const CHECKPOINT_TOOLS = new Set(['write_file', 'edit_file', 'multi_edit']);

async function execTool(tool, ctx) {
  const name = String((tool && tool.tool) || '');
  if (!CHECKPOINT_TOOLS.has(name)) return execToolInner(tool, ctx);
  const ws = ctx.workspace || store.workspace();
  let tx = null;
  try { tx = checkpoints.begin({ workspace: ws, tool: name }); } catch (_) { tx = null; }
  try {
    return await execToolInner(tool, ctx);
  } finally {
    if (tx) {
      try {
        const m = checkpoints.commit();
        if (m) {
          const keep = Number((ctx.settings || {}).checkpointKeep) || Number(store.getSettings().checkpointKeep) || 50;
          try { checkpoints.prune(ws, keep); } catch (_) {}
          if (typeof ctx.onCheckpoint === 'function') { try { ctx.onCheckpoint(m); } catch (_) {} }
        }
      } catch (_) {
        try { checkpoints.abort(); } catch (_) {}
      }
    }
  }
}

async function execToolInner(tool, ctx) {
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
      // 同一个文件同一段内容，短时间连着读第二遍就不再把全文塞回去：
      // 小模型很容易反复读同一个文件空转，一次几十秒，白烧上下文。
      const readKey = String(ctx.runId || '') + '|' + path.resolve(ws, rel) + '|' + String(tool.offset || 1);
      const readCount = (recentReads.get(readKey) || 0) + 1;
      recentReads.set(readKey, readCount);
      // 第 2 次起就不再回全文：以前只挡第 2 次，第 3 次以后又把整段塞回去，
      // 于是出现过同一个文件连读 7 次、把上下文挤爆的情况。改成带一段开头内容，保证模型有料可用。
      if (readCount >= 2) {
        let head = '';
        try { head = String(store.readFile(rel, ws)).slice(0, 300); } catch (_) { head = ''; }
        return {
          ok: true,
          output: '[这个文件这一段已经读过了，不要再重复读，直接用你已经拿到的内容]\n文件：' + rel
            + (head ? '\n开头内容：' + head : '')
            + '\n如果确实要找别的位置，请换一个起始行号。',
          files: [rel],
        };
      }
      const absRead = path.resolve(ws, rel);
      const failKey = String(ctx.runId || '') + '|' + absRead;
      if ((fileFails.get(failKey) || 0) >= 2) {
        return { ok: false, output: '这个文件已经连续两次读不到，别再用不同起始行号重试了。请先用看目录确认它到底叫什么、在哪个文件夹；如果是要新建文件，直接用写文件。文件：' + rel };
      }
      let text;
      try {
        text = store.readFile(rel, ws);
      } catch (e) {
        const n = (fileFails.get(failKey) || 0) + 1;
        fileFails.set(failKey, n);
        return { ok: false, output: '读不到这个文件：' + rel + '（' + (e && e.message ? String(e.message).slice(0, 120) : '不存在或不可读') + '）。请先用看目录确认文件名，不要换行号反复重试。' };
      }
      fileFails.delete(failKey);
      const pageSetting = Number(settings.readPageChars);
      const pageCap = pageSetting > 0 && outCapSetting > 0
        ? Math.min(pageSetting, outCapSetting)
        : (pageSetting > 0 ? pageSetting : outCapSetting);
      const page = paginateText(text, tool.offset, pageCap);
      if (page.next === 0 && page.start > page.total) {
        return { ok: false, output: 'offset=' + page.start + ' 超出文件行数（共 ' + page.total + ' 行）' };
      }
      // 把真实字节数写进工具结果，避免小模型凭内容长度猜“约多少字节”。
      let bytes = Buffer.byteLength(text, 'utf8');
      try { bytes = fs.statSync(path.resolve(ws, rel)).size; } catch (_) {}
      const meta = '[文件 ' + rel + '｜' + bytes + ' 字节｜' + page.total + ' 行]\n';
      return { ok: true, output: meta + page.output, files: [rel] };
    }
    if (tool.tool === 'write_file') {
      // 路径为空或指向目录时，直接说清要文件名，别把 EISDIR 之类的系统报错丢给模型和用户。
      if (!String(rel || '').trim()) return { ok: false, output: '缺少文件名：请给出要写入的文件路径，例如 测试甲.txt，不能留空。' };
      const content = tool.content == null ? '' : String(tool.content);
      if (content.length > writeCap) return { ok: false, output: '写入内容超过 ' + Math.round(writeCap / 1048576 * 10) / 10 + 'MB，已拒绝；可在设置里调大 writeCapMb' };
      const targetAbs = path.resolve(ws, String(rel || ''));
      try {
        if (fs.existsSync(targetAbs) && fs.statSync(targetAbs).isDirectory()) {
          return { ok: false, output: '目标是目录，不是文件：' + rel + '。请给出完整的文件名。' };
        }
      } catch (_) {}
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
      const execOpts = {
        workspace: ws,
        timeout: Number(settings.codeTimeoutSec) || 120,
        settings,
        tool: 'run_command',
      };
      let r = await sandbox.run(String(tool.command || ''), (ctx.flags && ctx.flags.networkApprovedSession) ? Object.assign({}, execOpts, { networkApproved: true }) : execOpts);
      // 下载类命令不直接放行也不直接拦死：先问用户（仅此次 / 本会话都允许 / 拒绝）。
      if (r && r.needsNetworkApproval) {
        const target = String(r.networkCommand || tool.command || '');
        if (typeof ctx.confirmNetwork === 'function') {
          const choice = await ctx.confirmNetwork(target);
          if (choice === 'once' || choice === 'session') {
            if (choice === 'session') { if (ctx.flags) ctx.flags.networkApprovedSession = true; }
            r = await sandbox.run(String(tool.command || ''), Object.assign({}, execOpts, { networkApproved: true }));
          } else {
            return { ok: false, output: '用户没有同意这次联网下载，命令已取消，没有执行：' + target.slice(0, 300) };
          }
        } else {
          return { ok: false, output: '这条命令要联网下载，但当前没有可用的确认入口，已按拒绝处理：' + target.slice(0, 300) };
        }
      }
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
      // 检索预算跟“工具输出上限”走：0 = 不限制，正数按用户设置，没设才用默认。
      const capRaw = Number(settings.toolOutputCap);
      const searchBudget = Number.isFinite(capRaw) ? (capRaw > 0 ? capRaw : 0) : 24000;
      const r = await research.collect(q, { fetchText: ctx.fetchText, settings, maxPages, pages, budget: searchBudget });
      if (!r.items.length) return { ok: false, output: '没有检索到结果' };
      const block = research.sourceBlock(r.items, { maxCharsPerItem: Number(settings.researchSnippetChars) || 1200 });
      // 资料本身已经带发布时间，但模型拿到一堆编号后仍会忽略时间，
      // 所以在这里再压一句规矩：引用必须写明年份，未知的不能当最新。
      const d0 = new Date();
      const pp = v => (v < 10 ? '0' + v : String(v));
      const today = d0.getFullYear() + '-' + pp(d0.getMonth() + 1) + '-' + pp(d0.getDate());
      const dated = r.items.filter(x => String(x.createdAt || '').trim()).length;
      const head = '当前日期：' + today + '。下面每条资料都标了发布时间，引用时必须写明它的年份或日期，'
        + '禁止用“今年”“近日”“最近”去指代往年资料；标为“未知”的不能当成最新进展。'
        + '本轮 ' + r.items.length + ' 条里 ' + dated + ' 条有明确日期。\n\n';
      return { ok: true, output: head + block };
    }
    if (tool.tool === 'fetch_url') {
      const url = String(tool.url || '');
      if (!/^https?:\/\//i.test(url)) return { ok: false, output: '只支持 http/https' };
      const capRaw = Number(settings.toolOutputCap);
      const cap = capRaw > 0 ? capRaw : Number.MAX_SAFE_INTEGER;
      const fetchLimit = cap < 1e9 ? cap + 4000 : 2 * 1024 * 1024;
      const html = await ctx.fetchText(url, fetchLimit);
      const x = research.extractText(html, url);
      // 单个页面也要带时间：否则模型会把一篇三年前的旧文当成最新资料用。
      const pd = pageDate.extract(html, url);
      const dateLine = pd && pd.date
        ? '页面' + (pd.kind === 'modified' ? '最后修改' : '发布时间') + '：' + pd.date + '（' + pageDate.humanAge(pd.date) + '，来源：' + pd.source + '）\n'
        : '页面发布时间：未知（页面没有标注，不得当作最新资料）\n';
      return { ok: true, output: (x.title ? x.title + '\n' : '') + dateLine + (x.text || '').slice(0, cap) };
    }
    // 这些工具会在本机同时加载第二套大权重。16GB 机器上主模型常驻时容易把扩散/音乐引擎挤到 OOM，
    // 所以统一走内存调度：先按真实文件体积估算，必要时临时卸载主模型，工具结束后再重载。
    const heavyTool = ['music_generate', 'image_generate', 'video_generate', 'tts_file', 'audio_transcribe'].includes(String(tool.tool || ''));
    if (heavyTool && typeof ctx.beforeHeavyTool === 'function') {
      try { await ctx.beforeHeavyTool(tool.tool, tool); } catch (_) {}
    }
    let extra;
    try {
      extra = await toolbox.run(String(tool.tool || ''), tool, { workspace: ws, runId: ctx.runId, fetchText: ctx.fetchText, settings: ctx.settings || store.getSettings(), base: ctx.base, getEmbedBase: ctx.getEmbedBase, complete: ctx.complete, signal: ctx.signal });
    } finally {
      if (heavyTool && typeof ctx.afterHeavyTool === 'function') {
        try { await ctx.afterHeavyTool(tool.tool); } catch (_) {}
      }
    }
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
  // “改文件”简写块（<<WRITE:文件名>> … <<END>>）是给程序看的，不是给用户看的正文。
  s = s.replace(/<<WRITE:[\s\S]*?<<END[^>]*>>/gi, '');
  s = s.replace(/<<WRITE:[\s\S]*$/i, '');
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

// 纯 CPU 机器上，长上下文的首字节可能要等六七分钟（预处理约 22 字每秒）。
// Node 自带的 fetch 只要 300 秒没收到响应头就直接判失败，界面上表现为“回答空白、只报连接失败”。
// 这里改用原生 http 请求：不设空闲超时，只在用户主动停止、连接真断、或超过上限时才结束。
const FIRST_BYTE_LIMIT_MS = 30 * 60 * 1000;

function postStream(url, headers, payload, signal) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (_) { reject(new Error('推理地址无效：' + url)); return; }
    const mod = u.protocol === 'https:' ? https : http;
    const data = Buffer.from(payload, 'utf8');
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: (u.pathname || '/') + (u.search || ''),
      method: 'POST',
      headers: Object.assign({ 'Content-Length': data.length }, headers),
    });
    let settled = false;
    const timer = setTimeout(() => {
      req.destroy();
      fail(new Error('推理服务长时间没有返回首个字节，已中止（上下文过长时请减小历史或换更小的模型）'));
    }, FIRST_BYTE_LIMIT_MS);
    function fail(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    }
    function stopNow() {
      req.destroy();
      const e = new Error('已停止生成');
      e.name = 'AbortError';
      fail(e);
    }
    if (signal) {
      if (signal.aborted) { stopNow(); return; }
      signal.addEventListener('abort', stopNow, { once: true });
    }
    req.on('response', (res) => {
      settled = true;
      clearTimeout(timer);
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      resolve({
        ok,
        status: res.statusCode,
        body: ok ? Readable.toWeb(res) : null,
        text: () => new Promise((done) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
          res.on('error', () => done(''));
        }),
      });
    });
    req.on('error', (err) => {
      if (err && err.name === 'AbortError') { fail(err); return; }
      const e = new Error('连不上本地推理服务：' + ((err && err.message) || err));
      fail(e);
    });
    req.end(data);
  });
}

async function streamChat(opts) {
  const { base, messages, settings, onDelta, onThinking, signal } = opts;
  const target = engineRegistry.requestTarget(settings, { localBase: base });
  const body = {
    model: target.model,
    messages,
    stream: true,
    temperature: Number(settings.temperature) || 0,
    top_p: Number(settings.topP) || 1,
    top_k: Number(settings.topK) || 40,
    repeat_penalty: Number(settings.repeatPenalty) || 1,
    cache_prompt: true,
    // 让流式响应末尾多带一帧用量，界面才能显示真实的上下文占用，而不是一直靠估算。
    stream_options: { include_usage: true },
  };
  // 不设上限时也不能真的不设：模型一旦吐重复停不下来，一条消息就能生成二十分钟。
  // 这里给一个够大的兜底值，正常回答远远用不到，只在模型失控时兜住。
  body.max_tokens = Number(settings.maxTokens) > 0 ? Number(settings.maxTokens) : 16384;
  if (opts.tools && opts.tools.length) {
    body.tools = opts.tools;
    body.tool_choice = opts.toolChoice || 'auto';
  }
  // 部分 GGUF（如 MiMo 蒸馏版）在该 llama.cpp 模板下不主动吐 EOS，必须给停止符，否则会一直生成到 max_tokens
  body.stop = ['<|im_end|>', '<|endoftext|>', '</s>', '<eos>', '</text>'];
  // 思考开关由模型模板能力决定：enable_thinking、/think、reasoning_effort 不能一刀切。
  applyThinkingBody(body, settings, { simple: !!opts.simple });
  const headers = target.headers;
  const chatUrl = target.url;
  let res = await postStream(chatUrl, headers, JSON.stringify(body), signal);
  // 老一些的推理服务不认 stream_options，去掉再试一次，不能因为要个用量就把对话打断。
  if (!res.ok && res.status === 400) {
    const t0 = await res.text().catch(() => '');
    if (/stream_options|unrecognized|unknown field|invalid/i.test(t0)) {
      delete body.stream_options;
      res = await postStream(chatUrl, headers, JSON.stringify(body), signal);
    }
  }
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

async function runTurn(opts) {
  const { base, settings, history, userText, userContent, onDelta, onThinking, onTool, onResearch, signal, researchDone } = opts;
  const contextWindow = () => Number(opts.contextWindow && opts.contextWindow()) || models.effectiveCtx(settings, 16384);
  const ws = opts.workspace || store.workspace();
  const agentMode = opts.agentMode !== false && !looksLikeSimpleChat(userText);
  // 本轮共享的“已批准”状态：每次工具调用都会新建 ctx，批准结果放在共享对象里才留得住。
  const sharedFlags = { networkApprovedSession: false };
  // 用户这句话里如果出现了长期要求（“以后都……”“这个项目用……”），先记进项目记忆，
  // 下一轮起就自动带上，不用他再讲一遍。
  try { projectMemory.learnFromUser(ws, settings, userText); } catch (_) {}
  let context = '';
  if (opts.context) context += opts.context;
  const hist = normMessages(history);
  // 只把本轮路由到的扩展工具写进 system prompt；避免每次把 28 个工具说明全塞进上下文。
  const initialSchemas = agentMode ? selectToolSchemas(settings, userText, hist, userContent)
    .filter(s => !researchDone || !PREFETCH_TOOLS.has(s.function.name)) : [];
  const coreNames = new Set(TOOL_SCHEMAS.map(s => s.function.name));
  const extraNames = new Set(initialSchemas.map(s => s.function.name).filter(n => !coreNames.has(n)));
  const extraPrompt = agentMode ? toolbox.prompt(settings, extraNames) : '';
  // 用户点名要用某个能力时，9B 这类小模型常绕去 list_dir/run_command/code_task。
  // 这里做成确定性约束：命中点名，就把那件工具写死成“第一个动作”，不再等模型自己想起来。
  const pointed = agentMode ? pickPointedTool(userText) : '';
  const pointedBlock = pointed && extraNames.has(pointed)
    ? '\n\n本轮用户点名要用工具 ' + pointed + '。第一个动作必须是直接调用它，禁止先 list_dir、read_file、file_info、run_command 或 code_task。'
    : '';
  const ledgerBlock = agentMode ? ledger.promptBlock(settings, ws) : '';
  // 翻译任务不走“模型自己翻”：设置里可能已经配了专用翻译模型，自己翻等于把专用链路绕过去。
  // 这里做成确定性约束，逼它第一个动作就调翻译工具。
  const translateAsk = agentMode
    && /翻译|译成|译为|翻成|中译英|英译中|translate/i.test(String(userText || ''))
    && extraNames.has('translate_text');
  const translateBlock = translateAsk
    ? '\n\n本轮是翻译任务：第一个动作必须是调用翻译工具，原文放 text 参数、目标语言放 target 参数。禁止自己直接翻译、禁止用语言能力硬答、禁止说“无需调用工具”。工具会告诉你这次走的是专用翻译模型还是主模型。'
    : '';
  // 翻译是确定性任务，思考过程没有价值：CPU 上光想就能耗掉几分钟。这里关掉思考预算。
  const runSettings = translateAsk ? Object.assign({}, settings, { thinkingMode: 'off', thinkingBudgetPreset: 'off' }) : settings;
  // 项目记忆：以前对话里定下来的约定、常用文件与命令，直接带上，不用再问一遍。
  const memoryBlock = agentMode ? projectMemory.block(ws, settings) : '';
  // 做界面类任务时，把统一的设计规范带上，避免配色、字号、间距每次都不一样。
  const designBlock = agentMode ? designGuide.block(settings, userText) : '';
  const skillBlock = agentMode ? skillPack.promptBlock(settings) : '';
  const hasVisionText = Array.isArray(userContent) && userContent.some(p => String((p && p.text) || '').startsWith('[图片内容'));
  // 流程闸门：探索 → 改动 → 验收 → 交付，每一步都要有真实证据才允许往下走。
  const gate = agentMode ? stageGate.create({ userText }) : null;
  // 工具细则按本轮任务只带相关段落：常驻部分只留铁律与调用格式，细则命中才拼上去。
  const toolPrompt = agentMode ? buildToolPrompt(settings, userText, null, userContent) : '';
  // 涉及“本机有什么”的问题，先把真实目录、真实文件、真实配置读出来塞进上下文。
  // 不指望模型自觉去查：它一偷懒就会凭“项目通常有这几个文件”编一份清单。
  const prefetch = agentMode ? factPrefetch.build(userText, ws) : { block: '', evidence: '', kinds: [] };
  const baseSystem = (settings.systemPrompt || '')
    + (agentMode ? '\n\n' + toolPrompt + (extraPrompt ? '\n\n当前已加载的扩展工具（可直接调用）：\n' + extraPrompt : '') : '')
    + (prefetch.block || '')
    + pointedBlock
    + translateBlock
    + (ledgerBlock ? '\n\n' + ledgerBlock : '')
    + (memoryBlock ? '\n\n' + memoryBlock : '')
    + (designBlock ? '\n\n' + designBlock : '')
    + (skillBlock ? '\n\n' + skillBlock : '')
    + (context ? '\n\n' + context : '');
  let system = baseSystem;
  // 用户明确要求：界面上不出现英文工具名、英文参数名。
  // 界面侧已把工具标签换成中文，这里再约束模型自己的思考与回答文字。
  system += '\n\n写思考和回答时一律用中文白话：提到工具就写中文名（读文件、改文件、写文件、跑命令、跑测试、跑项目、联网搜索、读网页、电脑程序验收、安装包核验、网页截图、网页交互自测等），不要写英文工具名（如 read_file、edit_file、write_file、run_command、run_tests、web_search、read_url、app_verify、apk_check、web_shot、web_probe），也不要写 offset、limit、path 这类英文参数名，改用“从第几行开始”“只读几行”“文件路径”。';
  // 本机真装了哪些命令，就告诉模型哪些；没装的不写，免得它去用一个不存在的命令。
  system += envCheck.toolsPrompt(settings);
  if (hasVisionText) {
    system += '\n\n本轮图片附件已经由本地视觉模型完成识别，结果就在用户消息的「[图片内容]」段落里。直接依据这段文字回答；禁止调用 audio_transcribe、vision 或任何工具重复识别同一张图，禁止编造图片中不存在的文字。';
  }
  // 小模型不肯调翻译工具时会自己硬翻（还常常编出“用 DeepL 翻译了”）。
  // 这里做确定性前置：能从话里抽出原文和目标语言，就先让专用翻译模型真跑一遍，主模型只负责组织回答。
  let translatePrep = '';
  if (translateAsk && String(settings.translateModel || '').trim()) {
    const quoted = /[「“"'’']([\s\S]{2,3000}?)[」”"'‘’]/.exec(String(userText || ''));
    if (quoted) {
      const goal = /(?:翻译|译|翻)\s*(?:成|为|到)\s*([A-Za-z\u4e00-\u9fa5]{1,10})/.exec(String(userText || ''));
      try {
        const r = await translateTool.run(
          { text: quoted[1], target: (goal && goal[1]) || '简体中文' },
          { settings, workspace: ws }
        );
        if (r && r.ok) {
          translatePrep = '\n\n【本轮翻译已由系统调用翻译工具完成，以下是工具的原始结果】\n' + String(r.output || '')
            + '\n\n直接把上面的译文交给用户：可以顺手说明这次走的是专用翻译模型。不要自己再翻一遍，不要提 DeepL、Google、百度等外部服务，也不要说“未调用工具”。';
        }
      } catch (e) {
        translatePrep = '';
      }
    }
  }
  if (translatePrep && translateBlock) {
    // 译文已经由系统调好，别再让主模型重复调一次工具（每次都是一次完整推理，白等几十秒）。
    system = system.replace(translateBlock, '\n\n本轮是翻译任务，译文已由系统调用翻译工具取得，见下一条系统消息。不要再调用任何工具，不要说自己翻译的，直接把译文交给用户。');
  }
  // 纯翻译请求到这里已经有确定答案，不必再走一遍主模型：CPU 上这一轮要多等一两分钟，
  // 而且模型很容易无视约束再调一次工具。带附加要求的（解释、润色、写文件等）仍交给主模型。
  if (translatePrep && !/解释|说明|分析|语法|润色|改写|格式|写进|写入|保存|文件|然后|并且|再帮我|标注|对比|评价/i.test(String(userText || ''))) {
    const raw = translatePrep.replace(/^[\s\S]*?原始结果】\s*/, '').replace(/\n\n直接把上面的译文[\s\S]*$/, '').trim();
    const engineLine = /引擎：([^\n]+)/.exec(raw);
    const body = raw.replace(/^引擎：[^\n]*\n*/, '').trim();
    const quick = body + (engineLine ? '\n\n（引擎：' + engineLine[1].trim() + '）' : '');
    if (quick) {
      if (onDelta) onDelta(quick, quick);
      return { answer: quick, tools: 0, usage: null, sources: [], localSources: [], memory: { compacted: 0 } };
    }
  }
  const messages = [{ role: 'system', content: system + translatePrep }];
  // 前端历史里已经包含刚发出的这条用户消息，避免重复投喂
  if (hist.length && hist[hist.length - 1].role === 'user') {
    const last = String(hist[hist.length - 1].content || '').trim();
    if (last && last === String(userText || '').trim()) hist.pop();
  }
  for (const m of hist) messages.push(m);
  messages.push({ role: 'user', content: userContent || userText });
  // 不能在这里先做 fitMessages：它会按当前窗口把超长用户消息直接截断，
  // 导致主循环里的 contextNeeded 看到的已经是截断后的短消息，自动扩窗永远不会触发。
  // 扩窗与裁剪统一放到主循环首轮，先判断是否需要扩窗，再按（可能已变大的）窗口裁剪。

  let answer = '';
  let bestAnswer = '';
  let lastThinking = '';
  let lastUsage = null;
  let toolCount = 0;
  let toolFails = 0;
  // 模型把工具结果编进正文时的纠正机会，只给一次
  let selfHealTried = false;
  let pseudoTagTried = false;
  let prefetchBlocked = false;
  let lastToolName = '';
  let lastToolResult = null;
  const usedTools = new Set();
  const usedNames = new Set();
  const generatedMedia = [];
  // 纯媒体任务首页确定性执行：不先让 4B 模型自由发挥，避免它跳过生图、编造图片名。
  if (agentMode && isMediaOnlyPrompt(userText, settings)) {
    try {
      if (onThinking) {
        const mi = hasMediaIntent(userText, settings);
        onThinking(mi.video ? '正在按中文数量生成图片并合成视频…' : (mi.music ? '正在调用本地音乐引擎生成音频…' : '正在生成图片…'));
      }
      const auto = await autoCompleteMedia({
        userText, answer: '', usedNames, workspace: ws, fetchText: opts.fetchText, settings, base, complete, signal, onTool,
        beforeHeavyTool: opts.beforeHeavyTool, afterHeavyTool: opts.afterHeavyTool,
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
  // 设 0 表示不限步数，但也不能真的不限，否则模型可能在工具之间来回打转停不下来。
  // 用一个远大于正常需求的上限兜底：正常任务十几步就结束，走到 300 步一定是出事了。
  const maxSteps = stepSetting > 0 ? stepSetting : 300;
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
  // 用户点名的那件验收工具，系统直接按句子里的参数跑一次，把真实结果交给模型总结。
  // 9B 这类小模型经常绕去 list_dir、run_command 空转，不能指望它自己想起来调用。
  let pointedDone = false;
  let pointedRunText = '';
  if (agentMode && pointed && POINTED_AUTO.has(pointed) && extraNames.has(pointed)) {
    const pArgs = pickPointedArgs(pointed, userText);
    try {
      if (onThinking) onThinking('按你点名的能力直接执行：' + pointedHeadline(pointed).replace(/结果$/, ''));
      if (onTool) { try { onTool({ name: pointed, args: Object.assign({ tool: pointed }, pArgs) }); } catch (_) {} }
      const pr = await execTool(Object.assign({ tool: pointed }, pArgs), {
        workspace: ws, runId: opts.runId, fetchText: opts.fetchText, settings, base, complete, signal, userText,
        confirmNetwork: opts.confirmNetwork, confirmOutsideWrite: opts.confirmOutsideWrite,
        outsideWriteApproved: opts.outsideWriteApproved, flags: sharedFlags,
      });
      usedNames.add(pointed);
      toolCount++;
      try { noteSources(pr); } catch (_) {}
      if (gate) { try { gate.note(pointed, pArgs, pr); } catch (_) {} }
      if (onTool) { try { onTool({ name: pointed, args: Object.assign({ tool: pointed }, pArgs), result: pr }); } catch (_) {} }
      const cap = toolResultCap > 0 ? Math.min(toolResultCap, 6000) : 6000;
      const body = String((pr && pr.output) || '').slice(0, cap);
      pointedDone = !!(pr && pr.ok);
      pointedRunText = '工具：' + pointed + '\n参数：' + JSON.stringify(pArgs) + '\n'
        + (pr && pr.ok ? '执行成功。\n' : '执行失败。\n') + body;
      if (pointedDone) {
        // 验收类工具的结果本身就是结论，直接把中文结果作为回答，不再让 9B 二次转述，
        // 避免它拖长时间、空转或编造。
        const human = '【' + pointedHeadline(pointed) + '】\n' + body;
        if (onDelta) onDelta(human, human);
        return { answer: human, tools: toolCount, usage: null, sources: [], localSources: [], memory: { compacted: 0 } };
      }
      messages.push({
        role: 'user',
        content: '【你点名的能力已经由系统直接执行，下面是真实结果】\n' + pointedRunText
          + '\n\n请只根据上面这份真实结果写结论：程序有没有真的跑起来、图在哪、能不能交付。不要再调用别的工具重复做同一件事，也不要编造没出现的数字。',
      });
    } catch (e) {
      messages.push({
        role: 'user',
        content: '【你点名的能力执行时出错】' + (e && e.message ? e.message : String(e)) + '\n请如实说明失败原因，不要编造成功。',
      });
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
  const autoLedger = opts.autoLedger || null;
  const ledgerTrace = {
    attempted: !!(autoLedger && autoLedger.id),
    started: !!(autoLedger && autoLedger.id),
    closedVerified: false,
    taskId: autoLedger && autoLedger.id ? String(autoLedger.id) : '',
    lastState: autoLedger && autoLedger.state ? autoLedger.state : null,
    failures: [],
  };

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
  let contextGrowAttempts = 0;
  // 闸门自动补做只给一次机会：拦下来 → 自己补跑验收 → 再下结论。
  let gateRepaired = 0;
  for (let step = 0; step < maxSteps; step++) {
    let r;
    let allowedTools = null;
    try {
      // 请求前就接近窗口时先扩窗，避免 fitMessages 先把历史压掉、再发现 400。
      // 一次扩一档可能仍装不下超长输入，这里允许连续扩窗，直到装得下或扩窗失败。
      while (opts.contextNeeded && opts.growContext && contextGrowAttempts < 4 && opts.contextNeeded(messages)) {
        contextGrowAttempts++;
        let grown = null;
        try { grown = await opts.growContext(); } catch (_) { break; }
        if (!grown || !grown.ok) break;
      }
      fitMessages(messages, settings, contextWindow());
      const toolChoice = agentMode ? ((step >= maxSteps - 1 || toolFails >= failLimit || (pointedDone && step === 0)) ? 'none' : 'auto') : 'none';
      const schemas = selectToolSchemas(settings, userText, messages.slice(-4), userContent)
        .filter(s => !researchDone || !PREFETCH_TOOLS.has(s.function.name))
        // 已经把工作区根目录的真实清单交给它了，就别再让列目录工具出现：
        // 否则它会再查一遍，多一轮十几万字的重复预处理，白白多等几分钟。
        .filter(s => !(prefetch.kinds.includes('listRoot') && s.function.name === 'list_dir'));
      // 媒体转写是单一路径：只允许本轮 schema 里的工具，防止模型绕到 video_edit/read_file/run_command。
      const names = schemas.map(s => s.function.name);
      // 本地项目/媒体任务只允许本轮 schema 里的工具，防止模型绕到未暴露的联网、图片或视频工具。
      const scenario = intent.classify(userText || '');
      const localRestricted = scenario.localCode;
      // 每步都刷新一次流程状态，模型才知道自己现在卡在哪一步、还差什么证据。
      if (gate) {
        try {
          const gb = gate.promptBlock();
          if (messages[0] && messages[0].role === 'system') messages[0].content = gb ? system + '\n\n' + gb : system;
        } catch (_) {}
      }
      if (agentMode && ((names.includes('audio_transcribe') && !names.includes('read_file') && !names.includes('run_command')) || localRestricted)) {
        allowedTools = new Set(names);
      }
      r = await streamChat({ base, messages, settings: runSettings, signal, tools: agentMode ? schemas : null, toolChoice, simple: !agentMode, onDelta: (full, delta) => onDelta && onDelta(full, delta), onThinking });
      if (process.env.AICODER_DEBUG === '1') {
        try {
          const dbg = require('os').tmpdir() + '/aicoder-agent-debug.log';
          fs.appendFileSync(dbg, JSON.stringify({
            at: new Date().toISOString(), step, agentMode, toolChoice,
            schemaCount: schemas.length,
            schema: names.slice(0, 60),
            gotToolCalls: (r.toolCalls || []).length,
            textHead: String(r.text || '').slice(0, 80),
          }) + '\n');
        } catch (_) {}
      }
    } catch (e) {
      const contextError = e.status === 400 && /context|too long|exceed|n_ctx|tokens/i.test(e.body || '');
      // 先尝试扩窗；只有模型已到训练上限或内存不够时才压缩历史。
      if (contextError && opts.growContext && contextGrowAttempts < 1) {
        contextGrowAttempts++;
        try {
          const grown = await opts.growContext();
          if (grown && grown.ok) { step--; continue; }
        } catch (_) { /* 扩窗失败后继续走压缩回退 */ }
      }
      if (contextError && messages.length > 2) {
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
        else if (pointed && !usedNames.has(pointed) && c.name !== pointed) { result = { ok: false, output: '本轮用户点名要先调用工具 ' + pointed + '。不要先用 ' + c.name + ' 做准备工作，直接一次把 ' + pointed + ' 调起来，参数从用户这句话里取。' }; }
        else if (researchDone && PREFETCH_TOOLS.has(c.name)) { result = { ok: false, output: '本轮资料已由系统检索完成，请直接根据已提供的资料回答，不要再次搜索。' }; prefetchBlocked = true; }
        else if (usedTools.has(key) && (!REPEATABLE_TOOLS.has(c.name) || LOOP_SENSITIVE.has(c.name))) result = { ok: false, output: '重复工具调用已被拦截：' + key + '。请换一个操作或直接回答。' };
        else {
          usedTools.add(key);
          if (onTool) onTool({ id: c.id, name: t.tool, args: t });
          const startedAt = Date.now();
          result = await execTool(t, { workspace: ws, fetchText: opts.fetchText, settings, base, complete, signal, allowedTools, runId: opts.runId, userText, researchDone, beforeHeavyTool: opts.beforeHeavyTool, afterHeavyTool: opts.afterHeavyTool, confirmNetwork: opts.confirmNetwork, confirmOutsideWrite: opts.confirmOutsideWrite, outsideWriteApproved: opts.outsideWriteApproved, flags: sharedFlags });
          noteLedger(t.tool, t, result);
          receipts.record(opts.runId, { tool: t.tool, ok: !(result && result.ok === false), ms: Date.now() - startedAt, args: t, output: result && result.output, exit: result ? result.code : undefined, error: result && result.ok === false ? (result.output || result.error) : '' });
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
        if (gate) { try { gate.note(t.tool, t, result); } catch (_) {} }
        try { projectMemory.learnFromTool(ws, settings, t.tool, t, result); } catch (_) {}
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
    // 伪标签空转：模型写了系统不认的 <<XXX:yyy>>，去掉标签后几乎没有实质内容。
    // 不纠正就直接结束，等于白跑一整轮（实测单轮六分钟）。给它一次明确的格式纠正。
    if (!t && agentMode && !pseudoTagTried && step < maxSteps - 1 && PSEUDO_TAG_ANY.test(answer)) {
      const leftover = String(answer || '').replace(PSEUDO_TAG, '').trim();
      if (leftover.length < 60) {
        pseudoTagTried = true;
        if (bestAnswer === answer) bestAnswer = '';
        messages.push({ role: 'assistant', content: answer });
        messages.push({ role: 'user', content: '你刚才写的是自造标签，系统不认，一个工具都没执行。要用工具就单独一行输出 JSON，例如 {"tool":"sandbox_doctor"}；不要写 <<...>> 这种标签。现在按这个格式重新发起一次。' });
        answer = '';
        continue;
      }
    }
    // 正文里编出了"工具返回"，但本轮一次工具都没真正执行：这是自述，不能当答案交付。
    // 给它一次纠正机会：要么真调工具，要么老实说做不了。只纠正一次，避免死循环。
    if (!t && agentMode && toolCount === 0 && !selfHealTried && stageGate.looksLikeWorkTask(userText) && (toolAssert.looksLikeToolOutput(answer) || toolAssert.claimsFileChange(answer))) {
      selfHealTried = true;
      // 伪造的正文不能留在候选答案里，否则模型第二轮失败时会把它当最终答案交出去
      if (bestAnswer === answer) bestAnswer = '';
      // 再给一份"当前真能调用什么"的短清单，小模型往往只是不知道该点哪个
      const tip = (schemas || []).map(s => {
        const f = s && s.function ? s.function : null;
        if (!f) return '';
        return '· ' + f.name + '（' + String(f.description || '').replace(/\s+/g, ' ').slice(0, 40) + '）';
      }).filter(Boolean).join('\n');
      messages.push({ role: 'assistant', content: answer });
      messages.push({ role: 'user', content: '你刚才没有真正调用任何工具，正文里那些“执行结果”是编出来的，本轮工具调用次数为 0。请重新处理：如果确实需要外部能力，就按规定格式真实发起工具调用；如果做不到，就直接说明无法执行，不要伪造结果。'
        + (tip ? '\n\n当前可调用的工具：\n' + tip : '') });
      answer = '';
      continue;
    }
    if (!t) {
      // 流程闸门：真改过文件、却一次验收都没跑就说完成，不让它直接收尾。
      // 同一轮里先让它自己补做一次；补完仍然不过关，末尾再把答案改写成“没过校验”。
      if (agentMode && gate && !gateRepaired && answer && step < maxSteps - 2) {
        let verdict = null;
        try { verdict = gate.check(answer); } catch (_) {}
        let st = null;
        try { st = gate.stats ? gate.stats() : null; } catch (_) {}
        // 两种没过都补做：说了改了但没落盘（no-write）、落盘了但没验收（no-verify）。
        const fixable = verdict && !verdict.ok && (verdict.code === 'no-write' || verdict.code === 'no-verify');
        if (fixable && (verdict.code === 'no-write' || (st && st.writes > 0))) {
          gateRepaired = 1;
          messages.push({ role: 'assistant', content: answer });
          const hint = verdict.code === 'no-write'
            ? '现在真的把改动落到文件上：用改文件工具一次改准，改完再把文件读回来确认内容真的变了，然后把真实结果写清楚。没改成不许说改成。'
            : '现在就真的补做一次：跑测试、启动程序看画面、截图、核验安装包，任选一种真实做一遍，然后把真实结果写清楚。跑失败就如实说失败，不许写成通过。';
          messages.push({ role: 'user', content: '【流程校验没过】' + verdict.reason + '\n' + verdict.missing + '\n' + hint });
          answer = '';
          if (onThinking) onThinking(verdict.code === 'no-write' ? '这一轮说改了却没落盘，先补做一次再下结论' : '这一轮改了东西但没验收，先补做一次再下结论');
          continue;
        }
      }
      break;
    }
    if (researchDone && PREFETCH_TOOLS.has(t.tool.tool)) {
      answer = '';
      break;
    }
    toolCount++;
    const clean = rmToolBlock(answer, t.raw);
    if (clean && onDelta) onDelta(clean, '');
    if (clean && !isProcessPlaceholder(clean) && clean.length > bestAnswer.length) bestAnswer = clean;
    if (pointed && !usedNames.has(pointed) && t.tool.tool !== pointed) {
      const blocked = { ok: false, output: '本轮用户点名要先调用工具 ' + pointed + '。不要先用 ' + t.tool.tool + ' 做准备，直接一次把 ' + pointed + ' 调起来，参数从用户这句话里取。' };
      if (onTool) onTool({ name: t.tool.tool, args: t.tool, result: blocked });
      messages.push({ role: 'assistant', content: answer });
      messages.push({ role: 'user', content: '[工具结果]\n' + blocked.output });
      answer = '';
      continue;
    }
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
    const textToolStartedAt = Date.now();
    if (onTool) onTool({ id: callId, name: t.tool.tool, args: t.tool });
    const result = await execTool(t.tool, { workspace: ws, fetchText: opts.fetchText, settings, base, complete, signal, allowedTools, runId: opts.runId, userText, researchDone, beforeHeavyTool: opts.beforeHeavyTool, afterHeavyTool: opts.afterHeavyTool, confirmNetwork: opts.confirmNetwork, confirmOutsideWrite: opts.confirmOutsideWrite, outsideWriteApproved: opts.outsideWriteApproved, flags: sharedFlags });
    noteLedger(t.tool.tool, t.tool, result);
    receipts.record(opts.runId, { tool: t.tool.tool, ok: !(result && result.ok === false), ms: Date.now() - textToolStartedAt, args: t.tool, output: result && result.output, exit: result ? result.code : undefined, error: result && result.ok === false ? (result.output || result.error) : '' });
    if (onTool) onTool({ id: callId, name: t.tool.tool, args: t.tool, result });
    lastToolName = t.tool.tool;
    lastToolResult = result;
    usedNames.add(t.tool.tool);
    if (result && result.ok && ['image_generate', 'image_edit', 'video_generate', 'video_compose'].includes(t.tool.tool)) {
      generatedMedia.push(...mediaFiles(result, /\.(png|jpe?g|webp)$/i));
    }
    noteSources(result);
    noteFail(t.tool.tool, t.tool, result);
    if (gate) { try { gate.note(t.tool.tool, t.tool, result); } catch (_) {} }
    try { projectMemory.learnFromTool(ws, settings, t.tool.tool, t.tool, result); } catch (_) {}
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
        settings: runSettings, signal, tools: null, toolChoice: 'none', onDelta: (full, delta) => onDelta && onDelta(full, delta), onThinking,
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
        beforeHeavyTool: opts.beforeHeavyTool, afterHeavyTool: opts.afterHeavyTool,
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
  // 流程闸门：没有真写盘就不许说改好了，没有真验收就不许说完成或可交付。
  if (gate) {
    try {
      const verdict = gate.check(answer);
      if (!verdict.ok) answer = gate.rewrite(answer, verdict);
    } catch (_) {}
  }
  const ledgerGuard = ledgerGuardAnswer();
  if (ledgerGuard) answer = ledgerGuard;
  if (!answer) {
    answer = lastThinking
      ? '模型只输出了思考过程，没有给出正文；已按「空回答重试预算」重试仍为空，请把「最大生成」调大，或关闭深度思考后重试。'
      : '任务没有产生最终回答。';
  }
  return { answer, tools: toolCount, usage: lastUsage, sources: collectedSources, localSources: collectedLocalSources, memory: { compacted: Number(messages.__compacted) || 0 }, prefetchEvidence: prefetch.evidence || '' };
}

// 空回答重试预算不能超过用户设定的最大生成；否则 64 的预算会被重试成 768，反而更慢。
function retryBudget(settings) {
  const min = Number(settings && settings.minAnswerTokens) || 0;
  const max = Number(settings && settings.maxTokens) || 0;
  if (min <= 0) return 0;
  return max > 0 ? Math.min(min, max) : min;
}

// 本地长上下文生成可能超过 Node fetch 默认的 5 分钟响应头超时，
// 会被 undici 直接断成“fetch failed”，但模型服务其实还在正常生成。
// 这里用原生 http/https 发请求，不设固定响应超时，只保留用户手动停止信号。
function postJson(url, payload, signal) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { reject(new Error('请求地址无效：' + url)); return; }
    const mod = u.protocol === 'https:' ? https : http;
    const data = Buffer.from(JSON.stringify(payload));
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data.length,
        'Accept-Encoding': 'identity',
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        cleanup();
        const text = Buffer.concat(chunks).toString('utf8');
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error('HTTP ' + (res.statusCode || 0) + ' ' + text.slice(0, 2000)));
          return;
        }
        try { resolve(JSON.parse(text)); } catch (_) { reject(new Error('响应不是合法 JSON：' + text.slice(0, 500))); }
      });
      res.on('error', (e) => { cleanup(); reject(e); });
    });
    const onAbort = () => { req.destroy(new Error('请求已停止')); };
    function cleanup() {
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    req.on('error', (e) => { cleanup(); reject(e); });
    if (signal) {
      if (signal.aborted) { req.destroy(new Error('请求已停止')); return; }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    req.write(data);
    req.end();
  });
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
    const j = await postJson(base + '/v1/chat/completions', body, signal);
    return cleanAnswer(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
  }
  let content = await request();
  const retryTokens = retryBudget(settings);
  if (!content && retryTokens > 0) {
    const retrySettings = Object.assign({}, settings, { thinkingMode: 'off', thinkingBudgetPreset: 'off' });
    content = await request({
      max_tokens: retryTokens,
    }, [{ role: 'user', content: '只输出最终结果，不要输出分析过程。' }], retrySettings);
  }
  return content;
}

module.exports = { runTurn, streamChat, complete, cleanPlaceholder, visibleStreamText, findTool, execTool, normMessages, fitMessages, TOOL_PROMPT, selectToolSchemas, toolKey, formatLedgerGuard, wantsRawToolResult, hasMediaIntent, mediaCount, mediaNarration, autoCompleteMedia, looksLikeSimpleChat, paginateText, rmToolBlock };


