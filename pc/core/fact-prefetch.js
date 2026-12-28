'use strict';

// 真实数据预取：模型最容易编造的是"本机有什么"这类可以立刻查清的事实。
// 与其在提示词里求它别编，不如在发问前就把真实数据读出来塞进上下文。
// 这里只做只读操作，且路径限制在工作区内；读不到就明确说读不到，不猜。

const fs = require('fs');
const path = require('path');
const os = require('os');

const LIST_RE = /列出|列一下|列个|有哪些文件|有什么文件|文件列表|目录结构|目录下|目录里|文件夹里|文件夹下|根目录|工作区里|工作区下|项目结构|看看文件|都有什么|都有哪些|里面有什么/i;
const SYS_RE = /内存|显存|磁盘|硬盘|处理器|显卡|进程|占用|本机配置|机器配置|电脑配置|系统信息|什么系统/i;
const READ_RE = /读一下|读读|看一下|看看|内容|打开|查看|贴出|原文|里面写了|里有什么|里写了|写了什么|包含什么|有哪些依赖|依赖了|是什么内容/i;
const FILE_RE = /([\w\-.\\/\u4e00-\u9fa5]+\.(?:properties|gradle|yaml|json|html|mjs|cjs|tsx|jsx|java|conf|toml|cpp|hpp|yml|css|csv|ini|log|ps1|bat|xml|md|js|ts|py|kt|cc|h|sh|c)(?![A-Za-z0-9]))/i;
const EXT_MAX = 200;
const FILE_MAX_LINES = 120;
const FILE_MAX_CHARS = 6000;

function insideDir(target, root) {
  try {
    const t = path.resolve(target);
    const r = path.resolve(root);
    return t === r || t.startsWith(r + path.sep);
  } catch (_) { return false; }
}

function sizeText(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' 字节';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
  if (v < 1024 * 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
  return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

function listDir(dir) {
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) {
    return { ok: false, text: '目录读取失败：' + (e.message || e), names: [] };
  }
  const dirs = [];
  const files = [];
  for (const d of names) {
    if (dirs.length + files.length >= EXT_MAX) break;
    let size = 0;
    try { if (d.isFile()) size = fs.statSync(path.join(dir, d.name)).size; } catch (_) {}
    if (d.isDirectory()) dirs.push(d.name + '/');
    else files.push(d.name + (size ? '（' + sizeText(size) + '）' : ''));
  }
  const lines = [];
  lines.push('目录：' + dir);
  lines.push('子目录（' + dirs.length + ' 个）：' + (dirs.length ? dirs.join('、') : '无'));
  lines.push('文件（' + files.length + ' 个）：' + (files.length ? files.join('、') : '无'));
  return { ok: true, text: lines.join('\n'), names: names.map(d => d.name) };
}

function readFile(file) {
  let st = null;
  try { st = fs.statSync(file); } catch (e) {
    return { ok: false, text: '文件读取失败：' + (e.message || e) };
  }
  if (!st.isFile()) return { ok: false, text: '这不是一个文件：' + file };
  if (st.size > 2 * 1024 * 1024) {
    return { ok: true, text: '文件：' + file + '\n大小：' + sizeText(st.size) + '\n（文件超过两兆，本轮不整篇展开，需要哪段请指定范围）' };
  }
  let buf = '';
  try { buf = fs.readFileSync(file, 'utf8'); } catch (e) {
    return { ok: false, text: '文件读取失败：' + (e.message || e) };
  }
  const all = buf.split(/\r?\n/);
  const shown = all.slice(0, FILE_MAX_LINES).join('\n').slice(0, FILE_MAX_CHARS);
  return {
    ok: true,
    text: '文件：' + file + '\n总行数：' + all.length + '\n大小：' + sizeText(st.size)
      + '\n以下为前 ' + Math.min(all.length, FILE_MAX_LINES) + ' 行原文：\n' + shown,
  };
}

function diskInfo() {
  try {
    if (typeof fs.statfsSync !== 'function') return '';
    const root = path.parse(process.cwd()).root || 'C:\\';
    const s = fs.statfsSync(root);
    const total = Number(s.blocks) * Number(s.bsize);
    const free = Number(s.bavail) * Number(s.bsize);
    return '磁盘 ' + root + '：总 ' + sizeText(total) + '，可用 ' + sizeText(free);
  } catch (_) { return ''; }
}

function sysInfo() {
  const cpus = os.cpus() || [];
  const lines = [
    '处理器：' + (cpus.length ? cpus[0].model.trim() + '，' + cpus.length + ' 个逻辑核' : '未知'),
    '内存总量：' + sizeText(os.totalmem()) + '，当前可用：' + sizeText(os.freemem()),
    '系统：' + os.platform() + ' ' + os.release() + '（' + os.arch() + '）',
    '运行环境：Node ' + process.version,
  ];
  const disk = diskInfo();
  if (disk) lines.push(disk);
  return lines.join('\n');
}

// 返回 { block, evidence, kinds }：block 拼进系统提示，evidence 供答案核对使用。
function build(userText, workspace) {
  const text = String(userText || '');
  const ws = String(workspace || '').trim();
  const out = [];
  const kinds = [];
  if (!text) return { block: '', evidence: '', kinds };

  // 读文件优先级最高：用户点名了具体文件，就不要拿目录清单糊弄。
  const m = text.match(FILE_RE);
  if (m && READ_RE.test(text)) {
    let target = m[1];
    if (!path.isAbsolute(target)) target = path.join(ws || '.', target);
    if (ws && !insideDir(target, ws)) {
      out.push('用户点名的文件在工作区之外，程序没有读取：' + m[1]);
    } else {
      const r = readFile(target);
      out.push(r.text);
      kinds.push('file');
    }
  }

  if (LIST_RE.test(text) && !kinds.includes('file')) {
    // 句子里给了目录就用它，否则看工作区根目录；也认“看看 src 目录里有什么”这种相对写法。
    const dirAsk = text.match(/(?:目录|文件夹|路径)[：:\s]*([A-Za-z]:[\\/][^\s，。；,;]+)/);
    let dir = dirAsk ? dirAsk[1] : (ws || process.cwd());
    if (!dirAsk && ws) {
      const rel = text.match(/([\w\-.\u4e00-\u9fa5]+)\s*(?:目录|文件夹)/);
      const word = rel && rel[1] ? rel[1] : '';
      if (word && !/^(?:当前|这个|那个|整个|所有|工作区|项目|根|本级)$/.test(word)) {
        try {
          const cand = path.join(ws, word);
          if (fs.existsSync(cand) && fs.statSync(cand).isDirectory()) dir = cand;
        } catch (_) {}
      }
    }
    if (ws && !insideDir(dir, ws)) {
      out.push('用户指定的目录在工作区之外，程序没有列目录：' + dir);
    } else {
      const r = listDir(dir);
      out.push(r.text);
      kinds.push('list');
      // 列的就是工作区根目录时记一个明确标记：这一轮不必再让模型自己调一次列目录，
      // 否则它会把同样的清单再查一遍，白白多花几分钟重新预处理上下文。
      try { if (ws && path.resolve(dir) === path.resolve(ws)) kinds.push('listRoot'); } catch (_) {}
    }
  }

  if (SYS_RE.test(text)) {
    out.push(sysInfo());
    kinds.push('sys');
  }

  if (!out.length) return { block: '', evidence: '', kinds: [] };
  const body = out.join('\n\n');
  const block = '\n\n[本机真实数据（程序本轮直接读取，可信）]\n' + body
    + '\n\n以上是本轮真实读到的内容，可以直接引用；名单里没有的文件、目录、数字一律不得出现，也不要补充“通常还会有”的东西。'
    + '目录清单已经在这里，不要再调用列目录工具重复查询；只有确实要看某个文件的内容时才读文件；内容不够时再调用工具去查。';
  return { block, evidence: body, kinds };
}

module.exports = { build, listDir, readFile, sysInfo, sizeText };
