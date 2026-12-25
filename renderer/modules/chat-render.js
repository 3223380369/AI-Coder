// 消息渲染：Markdown、工具轨迹、工具产物与消息 DOM 都在这里。
// 这是唯一把模型输出拼成 HTML 的地方，转义边界集中在这一层，便于审计。
function createChatRender({ $, esc, state, toast, speak, retryMessage, scrollBottom }) {
  // 工具名中文化由 tool-labels.js 提供，页面里先于本模块加载。
  // 单独加载本模块时退化成本身，避免整段渲染抛异常。
  const localize = (typeof window !== 'undefined' && typeof window.localizeToolText === 'function')
    ? window.localizeToolText
    : function (s) { return String(s == null ? '' : s); };

  function cleanForDisplay(s) {
    const blocks = [];
    let src = String(s || '').replace(/```[\s\S]*?```/g, block => { blocks.push(block); return '\u0000CB' + (blocks.length - 1) + '\u0000'; });
    src = src
      .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
      .replace(/<\|tool_call_start\|>[\s\S]*?<\|tool_call_end\|>/gi, '')
      .replace(/<tool_code>[\s\S]*?<\/tool_code>/gi, '')
      .replace(/\[(?:K)?编号\]/g, '')
      .replace(/【(?:来源[:：]?\s*)?编号】/g, '')
      .replace(/（(?:来源[:：]?\s*)?编号）/g, '')
      .replace(/来源[:：]?\s*编号(?=[。！？；\n]|$)/g, '')
      .replace(/(?<=[。！？；])\s*编号(?=[。！？；\n]|$)/g, '')
      .replace(/\n\s*编号\s*(?=\n|$)/g, '\n');
    return src.replace(/\u0000CB(\d+)\u0000/g, (_, i) => blocks[Number(i)]);
  }

  // 数学符号：本地小模型常用 $...$ 写公式，界面里不能把反斜杠命令原样露出。
  function mathSpan(expr) {
    const s = String(expr)
      .replace(/\\times/g, '×').replace(/\\div/g, '÷').replace(/\\cdot/g, '·')
      .replace(/\\approx/g, '≈').replace(/\\leq?/g, '≤').replace(/\\geq?/g, '≥')
      .replace(/\\neq?/g, '≠').replace(/\\pm/g, '±').replace(/\\%/g, '%')
      .replace(/\\text\{([^}]*)\}/g, '$1').replace(/\\[a-zA-Z]+/g, '')
      .trim();
    return '<span class="math">' + s + '</span>';
  }

  function inline(s) {
    const codes = [];
    let t = String(s).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return '\u0000IC' + (codes.length - 1) + '\u0000'; });
    t = t
      .replace(/\$([^$\n]{1,160})\$/g, (_, e) => mathSpan(e))
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\*\*/g, '')
      .replace(/\[(\d{1,2})\]/g, '<span class="cite" data-cite="$1">[$1]</span>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>');
    return t.replace(/\u0000IC(\d+)\u0000/g, (_, i) => '<code>' + codes[Number(i)] + '</code>');
  }

  function mdTable(src) {
    const lines = src.split('\n');
    const out = [];
    const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => x.trim());
    const isSep = line => /^\|?[\s:|-]*-{2,}[\s:|-]*$/.test(String(line).trim()) && /-/.test(line);
    for (let i = 0; i < lines.length; i++) {
      const head = lines[i];
      const sep = lines[i + 1];
      // 模型写表格常漏掉行尾竖线，不能因此把整张表降级成一行带竖线的纯文本。
      if (!/^\s*\|/.test(head) || !sep || !/^\s*\|/.test(sep) || !isSep(sep)) {
        out.push(head);
        continue;
      }
      const headCells = cells(head);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const row = cells(lines[i]);
        rows.push('<tr>' + headCells.map((_, k) => '<td>' + (row[k] || '') + '</td>').join('') + '</tr>');
        i++;
      }
      i--;
      out.push('<div class="md-table"><table><thead><tr>' + headCells.map(x => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>');
    }
    return out.join('\n');
  }

  function md(text) {
    // 正文里出现的英文工具名一律先换成中文（代码块内原样保留）。
    let src = localize(String(text || ''));
    const blocks = [];
    src = src.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      blocks.push('<pre><code>' + esc(code.replace(/\n$/, '')) + '</code></pre>');
      return '\u0000B' + (blocks.length - 1) + '\u0000';
    });
    src = esc(src);
    src = mdTable(src);
    // 独占一行的三条横线/星号是分隔线，不能把符号本身显示出来。
    src = src.replace(/^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, '<hr>');
    src = src.replace(/^#### (.+)$/gm, '<h4>$1</h4>').replace(/^### (.+)$/gm, '<h3>$1</h3>').replace(/^## (.+)$/gm, '<h2>$1</h2>').replace(/^# (.+)$/gm, '<h1>$1</h1>');
    src = src.replace(/^\s*[-*] (.+)$/gm, '<li>$1</li>');
    src = src.replace(/(<li>[\s\S]*?<\/li>)/g, '<ul>$1</ul>').replace(/<\/ul>\s*<ul>/g, '');
    src = src.replace(/^\s*(\d+)\. (.+)$/gm, '<li>$2</li>');
    src = src.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');
    src = src.split(/\n{2,}/).map(p => {
      if (/^\s*<(h\d|ul|pre|blockquote|div|table|hr)/.test(p)) return p;
      return '<p>' + p.replace(/\n/g, '<br>') + '</p>';
    }).join('\n');
    src = inline(src);
    src = src.replace(/\u0000B(\d+)\u0000/g, (_, i) => blocks[Number(i)] || '');
    return src;
  }

  function renderKbSources(list, bub) {
    if (!list || !list.length || !bub) return;
    const box = document.createElement('div');
    box.className = 'sources kb-sources';
    box.innerHTML = list.map(k => {
      const source = k.source ? `<span>${esc(k.source)}</span>` : '';
      return `<div class="src" title="${esc(k.snippet || '')}"><b>[${esc(k.n || 'K')}]</b> ${esc(k.title || '未命名资料')} ${source}</div>`;
    }).join('');
    bub.appendChild(box);
  }

  // 工具真实产出的图片/视频/音频直接显示在对话里，避免用户只看到一行路径。
  function renderToolMedia(bub, files, toolName) {
    if (!bub || !Array.isArray(files) || !files.length) return;
    const root = (state.settings && state.settings.workspace) || (state.info && state.info.workspace) || state.treeRoot || '';
    const imgs = [];
    const vids = [];
    const auds = [];
    for (const f of files) {
      const raw = String(f || '').trim();
      if (!raw) continue;
      const ext = (raw.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
      const abs = /^[A-Za-z]:[\\/]/.test(raw) || /^\//.test(raw) ? raw : (root ? root.replace(/[\\/]+$/, '') + '/' + raw : raw);
      const url = 'file:///' + encodeURI(abs.replace(/\\/g, '/')).replace(/#/g, '%23');
      if (/^(png|jpe?g|webp|gif|svg)$/i.test(ext)) imgs.push({ url, raw });
      else if (/^(mp4|webm|mov|mkv|avi)$/i.test(ext)) vids.push({ url, raw });
      else if (/^(mp3|wav|m4a|ogg|flac|aac)$/i.test(ext)) auds.push({ url, raw });
    }
    if (!imgs.length && !vids.length && !auds.length) return;
    const box = document.createElement('div');
    box.className = 'tool-media';
    if (toolName) {
      const cap = document.createElement('div');
      cap.className = 'tool-media-cap';
      cap.textContent = toolName + ' 产物';
      box.appendChild(cap);
    }
    imgs.slice(0, 4).forEach(x => {
      const img = document.createElement('img');
      img.src = x.url;
      img.alt = x.raw;
      img.loading = 'lazy';
      img.onerror = () => { img.replaceWith(Object.assign(document.createElement('div'), { className: 'tool-media-err', textContent: '无法预览：' + x.raw })); };
      box.appendChild(img);
    });
    vids.slice(0, 2).forEach(x => {
      const v = document.createElement('video');
      v.src = x.url; v.controls = true; v.preload = 'metadata';
      box.appendChild(v);
    });
    auds.slice(0, 2).forEach(x => {
      const au = document.createElement('audio');
      au.src = x.url; au.controls = true; au.preload = 'metadata';
      box.appendChild(au);
    });
    bub.appendChild(box);
  }

  function renderTrajectory(bub, tool) {
    if (!bub || !tool || !tool.trajectory) return;
    const tr = tool.trajectory;
    const key = String(tr.id || 'p0-trajectory');
    let box = Array.from(bub.querySelectorAll('.trajectory')).find(x => x.dataset.trajectory === key);
    if (!box) {
      box = document.createElement('div');
      box.className = 'trajectory';
      box.dataset.trajectory = key;
      bub.insertBefore(box, bub.querySelector('.text') || null);
    }
    const icon = st => st === 'done' ? '✓' : st === 'failed' ? '✗' : st === 'running' ? '●' : '○';
    const items = Array.isArray(tr.items) ? tr.items : [];
    box.innerHTML = '<div class="trajectory-head">任务轨迹 · ' + esc(tr.title || '长任务') + '<span>' + (tr.status === 'done' ? '已闭环' : tr.status === 'failed' ? '未闭环' : '执行中') + '</span></div>'
      + items.map(x => '<div class="trajectory-row ' + esc(x.status || 'pending') + '"><b>' + icon(x.status) + ' ' + esc(x.phase || '') + '</b><span>' + esc(x.detail || '') + '</span></div>').join('');
  }

  function ensureToolChip(a, t) {
    if (!a || !a.el || !a.el.bub || !t) return null;
    const id = String(t.id || '');
    let chip = Array.from(a.el.bub.querySelectorAll('.tool-chip')).find(x => id ? x.dataset.call === id : x.dataset.tool === t.name);
    if (!chip) {
      chip = document.createElement('div');
      chip.className = 'tool-chip';
      if (id) chip.dataset.call = id;
      chip.dataset.tool = t.name || '工具';
      a.el.bub.insertBefore(chip, a.el.body);
    }
    chip.className = 'tool-chip' + (t.result ? (t.result.ok ? '' : ' fail') : ' pending');
    chip.textContent = '🔧 ' + toolLabel(t.name) + (t.result ? (t.result.ok ? ' · 完成' : ' · 失败') : ' · 执行中');
    attachToolDetail(chip, t);
    return chip;
  }

  function attachToolDetail(chip, t) {
    if (!chip) return;
    chip._tool = t || chip._tool;
    if (chip.dataset.detailBound) return;
    chip.dataset.detailBound = '1';
    chip.title = '点击查看参数和真实输出';
    chip.addEventListener('click', () => {
      const data = chip._tool || t || {};
      let box = chip.nextElementSibling;
      if (box && box.classList.contains('tool-detail')) { box.remove(); return; }
      box = document.createElement('pre');
      box.className = 'tool-detail';
      const args = data.args ? Object.assign({}, data.args) : {};
      delete args.tool;
      const out = data.result && typeof data.result.output === 'string' ? data.result.output : '（还没有结果）';
      box.textContent = '参数：' + JSON.stringify(args, null, 2) + '\n\n输出：\n' + out.slice(0, 2000) + (out.length > 2000 ? '\n…（已截断）' : '');
      chip.parentNode.insertBefore(box, chip.nextSibling);
    });
  }

  function addMessage(role, text, opts) {
    const o = opts || {};
    const rawTs = Number(o.ts);
    // 历史消息必须用消息自己的时间；没有时间戳的旧消息宁可不显示，也不能用打开时间冒充。
    const ts = rawTs > 0 ? rawTs : (o.historical ? 0 : Date.now());
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + role;
    wrap.dataset.role = role;
    const av = document.createElement('div');
    av.className = 'avatar';
    av.textContent = role === 'user' ? '你' : '⌘';
    const bub = document.createElement('div');
    bub.className = 'bubble';
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = (role === 'user' ? '你' : 'AI 码匠') + (ts ? ' · ' + new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '');
    const body = document.createElement('div');
    body.className = 'text';
    body.innerHTML = role === 'user' ? esc(text).replace(/\n/g, '<br>') : md(cleanForDisplay(text));
    bub.appendChild(meta);
    bub.appendChild(body);
    if (o.sources && o.sources.length) {
      const src = document.createElement('div');
      src.className = 'sources';
      src.innerHTML = o.sources.map((s, i) => `<div class="src"><b>[${i + 1}]</b> <a href="${esc(s.url)}" target="_blank">${esc(s.title)}</a> <span>${esc(s.url)}</span></div>`).join('');
      bub.appendChild(src);
    }
    if (o.kb && o.kb.length) renderKbSources(o.kb, bub);
    if (Array.isArray(o.tools) && o.tools.length) {
      for (const t of o.tools) {
        if (t && t.trajectory) { renderTrajectory(bub, t); continue; }
        const chip = document.createElement('div');
        chip.className = 'tool-chip';
        chip.textContent = '🔧 ' + toolLabel(t && t.name) + (t && t.result ? (t.result.ok ? ' · 完成' : ' · 失败') : '');
        attachToolDetail(chip, t);
        bub.insertBefore(chip, body);
        if (t && t.result && t.result.ok && Array.isArray(t.result.files) && t.result.files.length) renderToolMedia(bub, t.result.files, t.name);
      }
    }
    if (role === 'assistant' && o.searchMeta && Number(o.searchMeta.calls) > 0) {
      const sm = o.searchMeta;
      const row = document.createElement('div');
      row.className = 'search-meta' + (Number(sm.items) > 0 ? '' : ' bad');
      const ch = Array.isArray(sm.channels) && sm.channels.length ? '（' + sm.channels.slice(0, 4).join('、') + '）' : '';
      row.textContent = Number(sm.items) > 0
        ? '🌐 本轮联网：发起 ' + sm.calls + ' 次检索，拿到 ' + sm.items + ' 条资料' + ch
        : '🌐 本轮联网：发起 ' + sm.calls + ' 次检索，没有拿到可用资料';
      bub.appendChild(row);
    }
    if (role === 'assistant' && o.toolAssert && o.toolAssert.level && o.toolAssert.level !== 'none') {
      const ta = document.createElement('div');
      ta.className = 'tool-assert' + (o.toolAssert.level === 'warn' ? ' bad' : '');
      ta.textContent = o.toolAssert.note || '';
      bub.appendChild(ta);
    }
    // 历史消息回看时，失败归因也要在，否则重开程序就只剩一句报错
    if (role === 'assistant' && o.diagnosis && o.diagnosis.failed > 0) {
      const dg = document.createElement('div');
      dg.className = 'tool-chip diag-chip';
      dg.textContent = '🔧 ' + String(o.diagnosis.note || '');
      bub.appendChild(dg);
    }
    if (role === 'assistant') {
      const acts = document.createElement('div');
      acts.className = 'actions';
      acts.innerHTML = '<button data-act="copy">复制</button><button data-act="speak">朗读</button><button data-act="retry">重试</button>';
      acts.addEventListener('click', async e => {
        const a = e.target.dataset.act;
        if (!a) return;
        const t = body.innerText;
        if (a === 'copy') { navigator.clipboard.writeText(t); toast('已复制'); }
        if (a === 'speak') speak(t);
        if (a === 'retry') retryMessage(wrap);
      });
      bub.appendChild(acts);
    }
    wrap.appendChild(av);
    wrap.appendChild(bub);
    $('#messages').appendChild(wrap);
    if (!o.noStore) state.messages.push({ role, text: String(text || ''), sources: o.sources || [], kb: o.kb || [], tools: o.tools || [], toolAssert: o.toolAssert || null, searchMeta: o.searchMeta || null, diagnosis: o.diagnosis || null, ts: ts || undefined });
    scrollBottom();
    return { wrap, body, bub, ts };
  }

  return {
    cleanForDisplay, inline, mdTable, md,
    renderKbSources, renderToolMedia, renderTrajectory,
    ensureToolChip, attachToolDetail, addMessage,
  };
}

if (typeof window !== 'undefined') window.createChatRender = createChatRender;
