'use strict';

// MCP 工具审批与项目隔离。
// 第三方 MCP 服务器本质是「别人写的程序，挂进来给模型当工具用」，默认不该静默可调。
// 规则：
//   1. 每个服务器、每个工具第一次被调用都要问一次，用户同意后才记录；
//   2. 允许范围分「仅此次 / 本项目此工具 / 本项目此服务器全部工具 / 全局此工具」；
//   3. 按工作区分项目，换项目不继承（除非用户明确选了全局）；
//   4. 弹窗串行，一次只问一个，避免长任务里一堆框同时糊上来。

const fs = require('fs');
const path = require('path');

let root = '';
let cache = null;
let confirmFn = null;
let queue = Promise.resolve();

function configure(dir) {
  root = String(dir || '');
  cache = null;
}

function filePath() {
  return path.join(root || require('os').tmpdir(), 'mcp-allow.json');
}

function empty() {
  return { version: 1, global: {}, projects: {} };
}

function load() {
  if (cache) return cache;
  let data = empty();
  try {
    const raw = fs.readFileSync(filePath(), 'utf8');
    const v = JSON.parse(raw);
    if (v && typeof v === 'object') {
      data = {
        version: 1,
        global: v.global && typeof v.global === 'object' ? v.global : {},
        projects: v.projects && typeof v.projects === 'object' ? v.projects : {},
      };
    }
  } catch (_) {}
  cache = data;
  return cache;
}

function save() {
  const file = filePath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(load(), null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (_) {}
}

// 工作区 key：统一成正斜杠、去尾斜杠、Windows 下不区分大小写
function wsKey(workspace) {
  let w = String(workspace || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (process.platform === 'win32') w = w.toLowerCase();
  return w || '(default)';
}

function bucketOf(scope, workspace) {
  const d = load();
  if (scope === 'global') return d.global;
  const k = wsKey(workspace);
  if (!d.projects[k] || typeof d.projects[k] !== 'object') d.projects[k] = {};
  return d.projects[k];
}

function listOf(bucket, server) {
  const v = bucket[String(server || '')];
  if (!v) return [];
  return Array.isArray(v) ? v.map(String) : [];
}

function isAllowed(workspace, server, tool) {
  const t = String(tool || '');
  if (!t) return false;
  const deny = '!' + t;
  const g = listOf(load().global, server);
  if (g.includes(deny)) return false;
  if (g.includes(t) || g.includes('*')) return true;
  const p = listOf(bucketOf('project', workspace), server);
  if (p.includes(deny)) return false;
  return p.includes(t) || p.includes('*');
}

function grant(workspace, server, tool, scope) {
  const name = String(server || '').trim();
  const t = String(tool || '').trim();
  if (!name || !t) throw new Error('缺少服务器或工具名');
  const bucket = bucketOf(scope === 'global' ? 'global' : 'project', workspace);
  const cur = listOf(bucket, name).filter(x => x !== '!' + t);
  if (!cur.includes(t)) cur.push(t);
  bucket[name] = cur;
  save();
  return cur;
}

function revoke(workspace, server, tool, scope) {
  const name = String(server || '').trim();
  const t = tool ? String(tool).trim() : '';
  const bucket = bucketOf(scope === 'global' ? 'global' : 'project', workspace);
  if (!name) {
    // 不指定服务器：清掉这个范围内的全部记录
    if (scope === 'global') load().global = {};
    else delete load().projects[wsKey(workspace)];
    save();
    return true;
  }
  const cur = listOf(bucket, name);
  if (!cur.length) return false;
  if (!t) {
    delete bucket[name];
  } else if (cur.includes('*')) {
    // 已经“整台服务器放行”时，撤销单个工具必须真的生效：保留 *，把这个工具记成例外
    const next = cur.filter(x => x !== t);
    if (!next.includes('!' + t)) next.push('!' + t);
    bucket[name] = next;
  } else {
    bucket[name] = cur.filter(x => x !== t && x !== '!' + t);
  }
  if (Array.isArray(bucket[name]) && !bucket[name].length) delete bucket[name];
  save();
  return true;
}

// 审批记录：给界面看，分全局与本项目
function snapshot(workspace) {
  const d = load();
  const norm = (obj) => Object.keys(obj || {}).sort().map(server => ({
    server,
    tools: (Array.isArray(obj[server]) ? obj[server] : []).slice().sort(),
  }));
  return {
    global: norm(d.global),
    project: norm(bucketOf('project', workspace)),
    workspace: wsKey(workspace),
  };
}

// 给用户的判断依据：不猜意图，只把「这次要传什么」摊开
function describeCall(server, tool, args) {
  let body = '';
  try { body = JSON.stringify(args || {}); } catch (_) { body = String(args); }
  if (body.length > 600) body = body.slice(0, 600) + '…（共 ' + body.length + ' 字）';
  const flags = [];
  if (/[\\/][^\s"']{2,}/.test(body)) flags.push('含文件路径');
  if (/(rm\s+-|rmdir|del\s|format\s|drop\s+table|git\s+push|npm\s+publish|curl\s|wget\s|Invoke-WebRequest)/i.test(body)) flags.push('含删除/推送/联网动作');
  if (/(password|token|secret|api[_-]?key|密钥|密码)/i.test(body)) flags.push('含疑似凭据字段');
  return { body, flags };
}

// 风险分级：按工具名、说明和参数判断这一次大概会做什么。
// 只用于把话说清楚、并按级别限制放行粒度，不代替用户判断（参数原文照样摊开给人看）。
const KINDS = {
  read: { label: '只读', hint: '只取数据，不改动你的文件' },
  network: { label: '联网', hint: '会访问外部地址，可能把内容发出去' },
  write: { label: '写文件', hint: '会新增或修改文件' },
  exec: { label: '执行命令', hint: '会在本机跑命令或启动程序' },
  delete: { label: '删除', hint: '会删除文件或数据，可能不可恢复' },
};
const KIND_ORDER = ['read', 'network', 'write', 'exec', 'delete'];

function classify(req) {
  const r = req || {};
  let body = '';
  try { body = JSON.stringify(r.args || {}); } catch (_) { body = ''; }
  const text = [r.server, r.tool, r.description, body].join(' ').toLowerCase();
  const kinds = new Set();
  if (/(delete|remove|destroy|unlink|rmdir|\brm\b|\bdel\b|drop|purge|truncate|删除|移除|清空)/.test(text)) kinds.add('delete');
  if (/(exec|shell|command|cmd|spawn|terminal|powershell|\bbash\b|script|执行|命令|运行脚本)/.test(text)) kinds.add('exec');
  if (/(write|create|save|edit|append|patch|upload|move|copy|mkdir|rename|install|写入|保存|新建|修改|上传|安装)/.test(text)) kinds.add('write');
  if (/(http|https|fetch|request|url|web|search|crawl|download|browse|api|联网|抓取|下载|网页|搜索)/.test(text)) kinds.add('network');
  if (r.transport === 'http') kinds.add('network');
  if (!kinds.size) kinds.add('read');
  // 出现更高危类别时就不再自称“只读”
  if (kinds.size > 1) kinds.delete('read');
  const list = KIND_ORDER.filter(k => kinds.has(k));
  const primary = list[list.length - 1];
  return {
    kinds: list,
    primary,
    label: KINDS[primary].label,
    hint: KINDS[primary].hint,
    // 只有确认是只读，才允许“这台服务器全部工具都放行”这种粗粒度授权
    allowServerWide: primary === 'read',
  };
}

function setConfirm(fn) {
  confirmFn = typeof fn === 'function' ? fn : null;
}

// 调用前统一入口：返回 { ok:true } 放行，{ ok:false, error } 拒绝
async function ensure(req) {
  const r = req || {};
  const workspace = r.workspace;
  const server = String(r.server || '');
  const tool = String(r.tool || '');
  if (!server || !tool) return { ok: false, error: 'MCP 调用缺少服务器或工具名' };
  if (isAllowed(workspace, server, tool)) return { ok: true, via: 'allowlist' };
  if (!confirmFn) return { ok: false, error: '未设置审批入口，按策略拒绝：' + server + ' / ' + tool };

  // 串行排队，避免并发工具调用同时弹多个框
  const run = queue.then(async () => {
    if (isAllowed(workspace, server, tool)) return { ok: true, via: 'allowlist' };
    const info = describeCall(server, tool, r.args);
    const risk = classify({ server, tool, args: r.args, description: r.description, transport: r.transport });
    let choice = 'no';
    try {
      choice = await confirmFn({
        workspace: wsKey(workspace),
        server, tool,
        argsPreview: info.body,
        flags: info.flags,
        kind: risk.primary,
        kindLabel: risk.label,
        kindHint: risk.hint,
        allowServerWide: risk.allowServerWide,
      });
    } catch (_) { choice = 'no'; }
    if (choice === 'once') return { ok: true, via: 'once' };
    if (choice === 'project') { grant(workspace, server, tool, 'project'); return { ok: true, via: 'project' }; }
    if (choice === 'server') {
      // 写、删、执行、联网这类放行必须落在单个工具上：
      // “整台服务器的工具都行”只对只读工具成立，否则一次点击等于把未知工具全开了。
      if (risk.allowServerWide) { grant(workspace, server, '*', 'project'); return { ok: true, via: 'server' }; }
      grant(workspace, server, tool, 'project');
      return { ok: true, via: 'project', downgraded: '该工具属于' + risk.label + '类，只按单个工具放行，没有整台服务器敞开' };
    }
    if (choice === 'global') { grant(workspace, server, tool, 'global'); return { ok: true, via: 'global' }; }
    return { ok: false, error: '用户拒绝调用 MCP 工具：' + server + ' / ' + tool };
  });
  // 队列不能因为一次拒绝就断掉
  queue = run.then(() => {}, () => {});
  return run;
}

module.exports = {
  configure, setConfirm, ensure, isAllowed, grant, revoke, snapshot,
  describeCall, classify, KINDS, wsKey, filePath,
};
