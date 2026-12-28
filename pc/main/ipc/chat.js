'use strict';

const heavyBudget = require('../../core/heavy-budget');
const receipts = require('../../core/tool-receipts');
const toolAssert = require('../../core/tool-assert');
const failureBank = require('../../core/failure-bank');

// 对话 IPC：一次对话的检索、知识库、研究、长任务编排、流式回传与中止。
// 主进程只负责注入服务与状态，不在这里重新创建模型或窗口。

// 本轮失败到底该改哪里：把失败分类器的四类结论翻成一句人话，同时带结构化明细给界面和收据。
// 只按「已经有结果的工具调用」判定，模型还没跑完的动作不算失败。
function buildDiagnosis(toolLog) {
  try {
    const rows = (Array.isArray(toolLog) ? toolLog : [])
      .filter(x => x && x.result)
      .map(x => ({
        tool: String(x.name || (x.tool && x.tool.name) || ''),
        ok: x.result.ok !== false,
        error: String(x.result.error || ''),
        output: typeof x.result.output === 'string' ? x.result.output : (x.result.output == null ? '' : JSON.stringify(x.result.output)),
        args: (() => { try { return JSON.stringify(x.args || {}); } catch (_) { return ''; } })(),
      }));
    if (!rows.length) return null;
    const sum = failureBank.summarize(rows);
    const failed = sum.failures.length;
    const pats = sum.patterns || [];
    if (!failed && !pats.length) return null;
    const b = sum.byKind || {};
    const parts = [];
    const LABEL = {
      env: '环境里缺东西，该装工具或运行时',
      shell: '程序自己的逻辑问题，该改代码',
      model: '模型没说对，该调提示词或换说法',
      tool: '工具能力缺一块，该补工具',
    };
    for (const k of ['env', 'shell', 'model', 'tool']) {
      if (b[k]) parts.push(b[k] + ' 个是' + LABEL[k]);
    }
    let note = '本轮 ' + failed + ' 个动作没成功：' + (parts.join('，') || '归因未定');
    if (pats.length) note += '；另有' + pats.length + '处结构性问题：' + pats.slice(0, 2).map(p => String(p.why || '')).join('；');
    return {
      total: sum.total,
      failed,
      byKind: { model: b.model || 0, tool: b.tool || 0, shell: b.shell || 0, env: b.env || 0 },
      items: sum.failures.slice(0, 12),
      patterns: pats.slice(0, 6),
      note,
    };
  } catch (_) { return null; }
}

function registerChatIpc({
  ipcMain, store, path, fs, dialog,
  getWin, getChatSvc, startChat, ensureChat, ensureRerank,
  growChatContext, chatBase, embedBase, ensureEmbed,
  models, agent, research, deepResearch, kb, intent,
  contextPlan, orchestrator, auxModel, enginePacks,
  fetchText, tzFor, plainMath, kbRefs, dataDir,
  outsideWriteApproved, aborts,
}) {
  ipcMain.handle('chat:send', async (e, payload) => {
    const win = getWin();
    if (!payload || (typeof payload.text !== 'string' && !(Array.isArray(payload.attachments) && payload.attachments.length))) {
      return { id: (payload && payload.id) || ('r' + Date.now()), error: '请求格式错误：缺少 text' };
    }
    const id = payload.id || ('r' + Date.now());
    const s = store.getSettings();
    // 收据与轨迹在 try 外声明：finally 里要用到，块级作用域跨不过去。
    const runId = receipts.newRunId();
    const turnStartedAt = Date.now();
    let toolLog = [];
    let diagnosis = null;
    let base = chatBase();
    // 空转收尾用的计时器与状态：声明在 try 之前，finally 里才收得到。
    let idleTimer = null;
    let idleAborted = false;
    let idleSec = 360;
    try {
      if (s.provider === 'remote' && s.remoteBase) {
        base = s.remoteBase.replace(/\/+$/, '');
      } else {
        base = await ensureChat();
      }
      if (!base) throw new Error('模型没有启动，去设置里加载模型');
      const tz = tzFor(payload.text);
      let extra = '\n\n[系统时间]\n当前本机时间：' + new Intl.DateTimeFormat('zh-CN', {
        timeZone: tz.zone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false,
      }).format(new Date()) + `（${tz.label}，时区 ${tz.zone}）。日期/时间类问题以这个时间为准。`
        + '\n\n[格式] 数学与价格换算不要使用 LaTeX、$、\\frac、\\text；直接用普通文字和 × ÷ ≈ 写出来。';
      let sources = [];
      let researchResult = null;
      let researchContext = '';
      let directLocalSources = [];
      let researchDone = false;
      let quickFact = false;
      // 明确是“文本处理”任务（翻译/润色/改写）时，不能因为句子里捎带“天气/今天/时间”这类词，
      // 就被当成事实查询走无工具直答：那样会直接绕过专用翻译模型，让主模型自己硬翻。
      const textTask = /翻译|译成|译为|翻成|中译英|英译中|润色|改写|校对|translate|translation/i.test(payload.text);
      // 纯时间问题不需要联网：早上问“纽约现在几点”时不能拿北京时间硬答。
      // 但句子里捎带一个“今天”，不等于在问日期：问天气、问新闻、要清单都会被这一条误伤。
      // 所以：句子是“要东西”的任务式表达时，一律不走事实直答。
      // “要东西/要产出”的任务式表达不走无工具直答。
      // 长度只做兜底：以前超过 60 字就一律算任务式，正常的综合提问全被踢走，现在放宽到 200。
      const taskStyle = /给我|列出|整理|总结|分析|做成|写成|保存|发给我|标注|格式|表格|报告|三条|五条|条并|清单|对比/i.test(payload.text) || payload.text.length > 200;
      // 日期只认“问的就是时间本身”。以前只要句子里有一个“今天”，问“今天适合去爬山吗”
      // 也会被当成问日期，拿系统时间硬答一句就结束。
      const dateAsk = /几号|几月几[号日]|星期几|周几|现在几点|当前时间|现在时间|今天的?日期|今天(?:是)?(?:星期|周)|今天几|日期是|几点了/;
      const dateNoise = /适合|去哪|吃什么|穿什么|玩|爬山|安排|计划|推荐|怎么办|好不好|可以吗|干嘛|做什么/;
      const timeOnly = !textTask && !taskStyle && dateAsk.test(payload.text) && !dateNoise.test(payload.text);
      if (timeOnly) quickFact = true;
      // 本地代码/项目任务不应该因为“联网”开关被提前抓网页：会污染上下文，还会让模型误以为这是公网检索。
      // 但用户在同一轮明确要求查最新资料/官方文档/开源实现时，仍允许联网预取。
      const scenario = intent.classify(payload.text);
      const localOnly = scenario.localCode && !scenario.web && !scenario.visual && !scenario.video && !scenario.audio;
      const localMedia = scenario.localCode && !scenario.web && (scenario.visual || scenario.video || scenario.audio);
      // 明确点名“深度研究”时必须直接走多子问题研究链；不能让普通网页预取先跑，
      // 否则会先花几分钟抓一堆泛化网页，再把 researchDone 置真，导致真正的 deep_research 被跳过。
      const explicitDeepInput = /\bdeep_research\b|深度研究|多源研究/i.test(payload.text);
      // “写一段下雨文案”“写篇新闻稿”是写作任务，句子里捎带的“下雨/新闻”不能当成要查资料，
      // 否则会白抓几分钟网页，还会把无关页面塞进上下文。明确要最新素材的句子不受这条影响。
      const writing = intent.isWritingTask(payload.text);
      // 用户自己点了联网按钮就照办；写作排除只挡住“靠关键词自动触发”的那条路。
      const wantResearch = !textTask && !explicitDeepInput && (payload.useResearch
        || (!writing && (scenario.web || (!localOnly && !localMedia
          && /联网搜索|联网查|网上搜|网络搜|在线搜|上网搜|新闻|热搜|头条|快讯|资讯|时事|天气|气温|下雨|降雨|金价|黄金|银价|白银|美元兑人民币|美元.*人民币|汇率/i.test(payload.text)))));
      // 本地重排只在真正需要检索时启动，避免每次“你好”都加载 0.6B 重排模型。
      if (wantResearch && !s.rerankUrl && s.rerankModel && s.rerankAutoStart !== false) {
        try {
          const base = await ensureRerank();
          if (base) s.rerankUrl = base + '/rerank';
        } catch (e) {
          console.warn('[rerank]', e.message);
        }
      }
      if (wantResearch) {
        const ctxTokens = models.effectiveCtx(s, 16384);
        // 混合任务只把真正的网页检索部分交给检索器；不要把“扫描项目结构”整句当搜索词。
        const researchText = scenario.web ? intent.extractWebQuery(payload.text) : payload.text;
        // 日期/金价这类简单事实不跑多源网页搜索：日期用本机系统时间，金价直接走实时接口。
        // 这样既不会把无关网页塞进上下文，也不会让用户等几分钟才看到第一句回答。
        const noHoliday = payload.text.replace(/黄金周/g, ' ');
        const quickFinance = !textTask && !taskStyle && /金价|黄金|银价|白银|xau|xag/i.test(noHoliday);
        // 汇率不止美元人民币一种：日元、欧元、港币都要能直接给数，方向也不能反。
        const quickExchange = !textTask && !taskStyle && !quickFinance
          && /美元兑人民币|美元.*人民币|usd.*cny|人民币兑美元|汇率|兑换|换汇|兑人民币|兑美元|等于多少(?:人民币|美元|港元|日元|欧元)|多少人民币/i.test(payload.text);
        const quickWeather = !textTask && !taskStyle && !quickFinance && !quickExchange
          && /天气|气温|下雨|降雨|下雪|温度|晴天|阴天|风力/i.test(payload.text);
        // 日期通道只认“句子主题就是时间”。只有这一小组词会把时间问句变成别的问题，
        // 所以只保留它们；“政策/公告/电影/比赛/论文/文档/更新/版本”本来就不会出现在纯日期问句里，
        // 挂在排除表上只会让判定越来越难维护。
        const TIME_CONFUSERS = /新闻|热搜|行情|股票|股价|价格|汇率|金价|天气|气温/;
        const quickDate = !textTask && !taskStyle && !quickFinance && !quickExchange && !quickWeather
          && !TIME_CONFUSERS.test(payload.text)
          && dateAsk.test(payload.text) && !dateNoise.test(payload.text);
        quickFact = quickFact || quickFinance || quickExchange || quickWeather || quickDate;
        const r = quickFact
          ? await research.collect(researchText, {
            fetchText, settings: s, sources: [],
            maxPages: 1, pages: 1, budget: 4000, siteBlacklist: s.siteBlacklist,
            financeOnly: quickFinance || quickExchange || quickWeather,
          })
          : await research.collect(researchText, {
            fetchText, settings: s, sources: s.searchSources,
            maxPages: Math.max(1, Number(s.searchMaxPages) || 5),
            pages: Math.max(1, Number(s.searchPages) || 3),
            budget: Math.max(12000, ctxTokens * 2), siteBlacklist: s.siteBlacklist,
          });
        sources = r.items;
        researchResult = r;
        if (quickExchange) extra += '\n\n[汇率来源规则] 本轮汇率资料来自 Frankfurter（欧洲央行参考汇率），不是中国人民银行中间价或外汇交易中心报价；回答里不要写错机构名。';
        if (quickWeather) extra += '\n\n[天气来源规则] 本轮天气资料来自 Open-Meteo 实时接口；回答里不要写成中国气象局官方预报。';
        // 判定成简单事实后，就必须把这一轮钉死：要么拿资料说话，要么明说没查到。
        // 不能放开让智能体自由发挥——它手上没有实时资料时，只会凭记忆编。
        if (quickFact && !r.items.length) researchDone = true;
        if (r.items.length) {
          researchDone = true;
          const sourceText = research.sourceBlock(r.items, {
            maxCharsPerItem: Number(s.researchSnippetChars) || 1200,
            maxBytes: Math.max(5000, Math.round(models.effectiveCtx(s, 16384) * 0.85)),
          });
          extra += '\n\n[联网检索资料]\n' + sourceText + '\n\n这些资料已经由系统检索完成，直接基于上面的资料作答，不要再调用 search_web 或 deep_research；回答时用 [1] [2] 标注对应的资料编号；资料没写的内容不要编造。\n[时效铁律] 资料里写的是哪一年就按哪一年说，禁止把往年的事改写成“今年/今天/刚刚”。回答顺序固定：先说结论或数值，再在句末注明这份资料的时间。严禁把“资料时间是昨天、或今天凌晨零点刚过拿到的是昨天收盘价”写成“没有查到今天的”——这本来就属于最新数据，直接给数字并标明时间即可。只有资料一份都没有、或者资料时间比今天早两天以上时，才可以说“没有查到最新的<主题>”，并说明手里资料是哪一年的，不许把旧闻包装成当天新闻。';
          researchContext = sourceText;
        } else if (quickDate) {
          researchDone = true;
          extra += '\n\n[日期规则]\n日期问题直接使用上面的[系统时间]，不要再去搜索网页，也不要编制农历/节日信息（除非资料里明确写了）。';
        } else if (quickWeather) {
          researchDone = true;
          extra += '\n\n[天气规则]\n本轮天气接口没有返回可用城市数据。必须直接说明“没有解析到具体城市或天气接口暂时不可用”，禁止编造气温、降水和天气现象。';
        } else if (quickFinance || quickExchange) {
          researchDone = true;
          extra += '\n\n[行情规则]\n实时行情接口本轮没有返回可用数据。必须直接说明“实时行情接口暂时没有返回数据”，禁止用旧价格充数、禁止编造价格。';
        } else {
          extra += '\n\n[联网检索]\n本轮没有抓到可用资料。必须直接说明“没有检索到可用结果”，禁止编造来源、标题和链接。';
        }
        if (win) win.webContents.send('chat:event', { id, type: 'research', items: r.items, health: r.ledger.sources, issues: r.issues });
      }
      let kbHits = [];
      if (payload.useKb && s.useKb) {
        const kbN = Number(s.kbTopN);
        // 用嵌入服务的地址做语义召回；服务没起来就先懒启动一次，起不来再退回关键词。
        const kbBase = (typeof ensureEmbed === 'function') ? await ensureEmbed() : embedBase();
        const hits = await kb.search(payload.text, kbBase, Number.isFinite(kbN) ? kbN : 4, Number(s.kbMinScore), Number(s.kbVecMinScore));
        kbHits = hits;
        if (hits.length) {
          extra += '\n\n[本地知识库]\n' + hits.map((h, i) => `[K${i + 1}] ${h.doc.title}${h.doc.source ? '（' + h.doc.source + '）' : ''}\n${h.text}`).join('\n\n')
            + '\n\n回答时用 [K1] [K2] 标注对应的知识库资料；知识库没有写到的内容不要编造。';
        }
      }
      const ctrl = new AbortController();
      aborts.set(id, ctrl);
      // 空转兜底：本地小模型偶尔会在重试里打转，界面上几分钟没有任何新内容，用户只能干等。
      // 这里只在“长时间完全没有新进展”时收尾，不限制总时长，也不限制正常慢速生成。
      let lastProgress = Date.now();
      const touch = () => { lastProgress = Date.now(); };
      idleSec = Number(s.chatIdleTimeoutSec) > 0 ? Number(s.chatIdleTimeoutSec) : 900;
      idleTimer = idleSec > 0 ? setInterval(() => {
        if (Date.now() - lastProgress > idleSec * 1000) {
          idleAborted = true;
          try { ctrl.abort(); } catch (_) {}
        }
      }, 15000) : null;
      // 用户明确点名 deep_research/深度研究时，直接走研究子智能体链，不再让主模型自行选工具：
      // 小模型在“研究”这种长任务上容易误选 run_command/read_file，反复失败后正文为空。
      const explicitDeep = !researchDone && explicitDeepInput;
      if (explicitDeep && !s.rerankUrl && s.rerankModel && s.rerankAutoStart !== false) {
        try {
          const base = await ensureRerank();
          if (base) s.rerankUrl = base + '/rerank';
        } catch (e) {
          console.warn('[rerank]', e.message);
        }
      }
      let directResearch = null;
      if (explicitDeep) {
        if (win) win.webContents.send('chat:event', {
          id, type: 'tool', tool: { id: 'deep_research', name: 'deep_research', result: null, label: '启动研究链' },
        });
        try {
          directResearch = await deepResearch.run(
            {
              question: payload.text.replace(/\bdeep_research\b/ig, '').trim() || payload.text,
              // 研究深度/来源数完全取用户设置，不在代码里写死 3 个子问题、6 条来源。
              depth: Number(s.deepResearchDepth) > 0 ? Number(s.deepResearchDepth) : undefined,
              max_sources: Number(s.deepResearchSources) > 0 ? Number(s.deepResearchSources) : undefined,
            },
            {
              base,
              settings: s,
              signal: ctrl.signal,
              fetchText,
              complete: async (b, messages, overrides, sig) => {
                const rr = await agent.streamChat({
                  base: b,
                  messages,
                  settings: Object.assign({}, s, overrides || {}),
                  signal: sig || ctrl.signal,
                  tools: null,
                  onThinking: (t) => win && win.webContents.send('chat:event', { id, type: 'thinking', text: t }),
                });
                return rr.text || '';
              },
            },
          );
          if (directResearch) {
            sources = Array.isArray(directResearch.sources) ? directResearch.sources : [];
            directLocalSources = Array.isArray(directResearch.localSources) ? directResearch.localSources : [];
            if (directResearch.ledger) researchResult = { ledger: directResearch.ledger, items: sources, localSources: directLocalSources };
            researchContext = String(directResearch.output || '').trim();
          }
          if (win) win.webContents.send('chat:event', {
            id, type: 'tool', tool: {
              id: 'deep_research', name: 'deep_research',
              result: { ok: !!directResearch.ok, output: String(directResearch.output || '').slice(0, 1600) },
              label: '研究链完成',
            },
          });
        } catch (e) {
          directResearch = { ok: false, output: '研究链启动失败：' + (e.message || e) };
          if (win) win.webContents.send('chat:event', {
            id, type: 'tool', tool: { id: 'deep_research', name: 'deep_research', result: { ok: false, output: directResearch.output }, label: '研究链失败' },
          });
        }
      }
      let userContent = payload.text;
      if (payload.attachments && payload.attachments.length) {
        const parts = [];
        if (payload.text) parts.push({ type: 'text', text: payload.text });
        for (const a of payload.attachments) {
          if (a.type === 'image') {
            const url = auxModel.normalizeImage(a.data);
            // 视觉读取按「专用视觉模型 → 主模型 mmproj → 辅助多模态」的顺序动态路由。
            // visionEngine 显式指定时优先；未指定时兼容旧的 mediaEngine。
            const rawEngine = String(s.visionEngine || 'auto');
            const engine = rawEngine !== 'auto' ? rawEngine : String(s.mediaEngine || 'auto');
            const dedicated = !!String(s.visionModel || '').trim() && (engine === 'auto' || engine === 'vision');
            const useMain = !!s.mmproj && (engine === 'main' || (engine === 'auto' && !dedicated));
            const useAux = !!s.auxModel && !dedicated && !useMain && (engine === 'aux' || engine === 'auto' || engine === 'vision' || (engine === 'main' && !s.mmproj));
            if (dedicated) {
              try {
                const desc = await auxModel.describeImage(url, s, undefined, 'vision');
                parts.push({ type: 'text', text: '[图片内容（由专用视觉模型识别）]\n' + desc });
              } catch (e) {
                parts.push({ type: 'text', text: '[图片识别失败]\n' + (e.message || e) + '\n不要编造图片内容。' });
              }
            } else if (useAux) {
              try {
                const desc = await auxModel.describeImage(url, s, undefined, 'media');
                parts.push({ type: 'text', text: '[图片内容（由本地辅助多模态模型识别）]\n' + desc });
              } catch (e) {
                parts.push({ type: 'text', text: '[图片识别失败]\n' + (e.message || e) + '\n不要编造图片内容。' });
              }
            } else {
              parts.push({ type: 'image_url', image_url: { url } });
            }
          } else if (a.type === 'audio') {
            const engine = String(s.asrEngine || 'auto');
            const dedicated = !!String(s.asrModel || '').trim() && (engine === 'auto' || engine === 'asr');
            if (dedicated || s.auxModel) {
              try {
                const text = await auxModel.transcribeAudio(a.data, s, a.mime, dedicated ? 'asr' : 'media');
                parts.push({ type: 'text', text: '[语音转写（由本地' + (dedicated ? '专用语音模型' : '辅助多模态模型') + '识别）]\n' + text });
              } catch (e) {
                parts.push({ type: 'text', text: '[语音转写失败]\n' + (e.message || e) + '\n不要编造语音内容。' });
              }
            } else {
              parts.push({ type: 'input_audio', input_audio: { data: String(a.data).replace(/^data:[^,]*,/, ''), format: (a.mime || 'audio/wav').split('/')[1] || 'wav' } });
            }
          }
        }
        userContent = parts;
      }
      // 一次用户请求＝一个 runId：本次请求里所有工具调用的耗时/成败都落到这张收据上，便于按请求回放。
      receipts.begin(runId, {
        workspace: store.workspace(),
        mode: payload.agentMode === false ? 'chat' : 'agent',
        // 收据上要写清这一轮到底用的哪个模型：优先正在跑的那个，没加载就写设置里选定的主模型。
        model: (() => {
          try {
            const svc = getChatSvc && getChatSvc();
            const live = svc && svc.info ? String(svc.info().model || '').trim() : '';
            if (live) return path.basename(live);
          } catch (_) {}
          const local = String((s && s.chatModel) || '').trim();
          if (local) return path.basename(local);
          return String((s && s.remoteModel) || '').trim();
        })(),
        text: payload.text,
      });
      let heavyUnloaded = false;
      const pushTool = (t) => {
        touch();
        const i = t && t.id ? toolLog.findIndex(x => x && x.id === t.id) : -1;
        if (i >= 0) toolLog[i] = t; else toolLog.push(t);
        if (win) win.webContents.send('chat:event', { id, type: 'tool', tool: t });
      };
      const opts = {
        base,
        settings: s,
        runId,
        // 以前只要本轮做了检索就把历史整体清空，多轮追问（“那第二条详细说说”）直接看不懂前文。
        // 本轮检索到的资料已经写进本轮的用户内容里，历史不需要为它让位。
        history: payload.history || [],
        userText: payload.text,
        userContent,
        workspace: store.workspace(),
        agentMode: payload.agentMode !== false,
        outsideWriteApproved,
        confirmOutsideWrite: async (target) => {
          if (!win) return 'no';
          const r = await dialog.showMessageBox(win, {
            type: 'warning',
            title: '工作区外写入',
            message: '模型要写入工作区外的文件：',
            detail: target + '\n\n只允许这一次，还是本会话都允许？',
            buttons: ['仅此次', '本会话', '拒绝'],
            defaultId: 0,
            cancelId: 2,
            noLink: true,
          });
          return r.response === 0 ? 'once' : r.response === 1 ? 'session' : 'no';
        },
        confirmNetwork: async (command) => {
          if (!win) return 'no';
          const r = await dialog.showMessageBox(win, {
            type: 'question',
            title: '联网下载确认',
            message: '模型要执行一条会联网下载或安装东西的命令：',
            detail: String(command || '').slice(0, 800) + '\n\n只允许这一次，还是本会话都允许？',
            buttons: ['仅此次', '本会话', '拒绝'],
            defaultId: 0,
            cancelId: 2,
            noLink: true,
          });
          return r.response === 0 ? 'once' : r.response === 1 ? 'session' : 'no';
        },
        fetchText,
        signal: ctrl.signal,
        context: extra,
        researchDone,
        // 工具侧（知识库检索、深度研究）要用嵌入服务地址，不能拿聊天模型地址去请求向量。
        getEmbedBase: ensureEmbed,
        beforeHeavyTool: async (name, toolArgs) => {
          const heavyNames = ['music_generate', 'image_generate', 'video_generate', 'tts_file', 'audio_transcribe'];
          const svc = getChatSvc();
          if (!heavyNames.includes(name) || !svc || !svc.info().alive) return;
          const fileGB = (p) => {
            try { return fs.statSync(String(p || '')).size / 1073741824; } catch (_) { return 0; }
          };
          let needGB = 0;
          let budget = null;
          const hw = models.hardware();
          try {
            const gpu = enginePacks && enginePacks.detectGpu ? enginePacks.detectGpu() : null;
            if (gpu && Number(gpu.vramMB) > 0) {
              hw.gpu = Object.assign({}, hw.gpu || {}, { available: true, detected: gpu });
              if (!hw.gpuMem) {
                const totalGB = Number(gpu.vramMB) / 1024;
                hw.gpuMem = { totalGB: Math.round(totalGB * 10) / 10, freeGB: Math.round(totalGB * 0.9 * 10) / 10, estimated: true };
              }
            }
          } catch (_) {}
          if (name === 'video_generate') {
            // 视频必须按视频三件套真实体积、真实分辨率和后端估算，不能沿用图片模型。
            budget = heavyBudget.estimateVideoBudget(s, toolArgs || {}, null, hw);
            if (!budget) return;
            needGB = budget.needGB;
          } else if (name === 'music_generate') {
            const modelGB = fileGB(s.musicLocalModel);
            if (!modelGB) return;
            // audio.cpp 的 ACE Music 需要权重之外的图工作区和音频缓存；按真实模型体积动态估算。
            needGB = Math.max(4, modelGB * 1.55 + 2.5);
          } else if (name === 'tts_file') {
            // 本地语音合成会在主模型之外再加载一套 TTS 权重；API/系统语音不走这条。
            if (String(s.ttsEngine || 'auto') !== 'local') return;
            const modelGB = fileGB(s.ttsLocalModel);
            if (!modelGB) return;
            needGB = Math.max(3, modelGB * 1.6 + 1.2);
          } else if (name === 'audio_transcribe') {
            // 本地转写加载 ASR 权重；开着词级时间戳时还要再加一个对齐器。
            if (String(s.asrEngine || 'auto') !== 'local') return;
            const modelGB = fileGB(s.asrLocalModel);
            if (!modelGB) return;
            let alignGB = 0;
            if (s.asrLocalWords !== false) {
              const cfg = String(s.asrAlignModel || '').trim();
              // 没显式配置时，运行时按内置位置找 Qwen3-ForcedAligner-0.6B Q8，约 1.1 GB。
              alignGB = cfg ? fileGB(cfg) : 1.1;
            }
            needGB = Math.max(3, modelGB * 1.5 + 1.2 + alignGB);
          } else {
            const engine = String(s.imageEngine || 'auto');
            const family = String(s.imageLocalFamily || 'sd15').toLowerCase();
            const modelGB = fileGB(s.imageLocalModel);
            if (!modelGB || (engine !== 'local' && engine !== 'auto')) return;
            let weightsGB = modelGB;
            if (family === 'z-image') weightsGB += fileGB(s.imageLocalLlm) + fileGB(s.imageLocalVae);
            // Z-Image 的 Qwen3 文本编码器和扩散图同时驻留；SD1.5 主要吃一份权重和采样激活。
            needGB = Math.max(4, weightsGB * (family === 'z-image' ? 1.35 : 1.6) + 2.5);
          }
          const freeGB = hw.freeGB;
          const freeVramGB = hw.gpuMem ? hw.gpuMem.freeGB : 0;
          const vramShort = Boolean(budget && (budget.vramUnfit || (budget.vramNeedGB > 0 && budget.vramNeedGB > freeVramGB)));
          if (freeGB >= needGB && !vramShort) return;
          heavyUnloaded = true;
          await svc.stop();
          if (win) win.webContents.send('chat:event', {
            id,
            type: 'tool',
            tool: {
              id: 'mem-' + Date.now(),
              name: '内存调度',
              label: '已临时卸载主模型',
              args: {
                工具: name,
                需要GB: Number(needGB.toFixed(1)),
                当时空闲GB: freeGB,
                显存需要GB: budget && budget.vramNeedGB ? Number(budget.vramNeedGB.toFixed(1)) : 0,
                显存空闲GB: freeVramGB,
                估算: budget ? budget.detail : '',
              },
              result: { ok: true, output: '本次生成预计需要 ' + needGB.toFixed(1) + ' GB，当前空闲 ' + freeGB + ' GB' + (budget && budget.vramNeedGB ? '；显存预计 ' + budget.vramNeedGB.toFixed(1) + ' GB，空闲 ' + freeVramGB + ' GB' : '') + '；已卸载主模型腾出内存，生成结束会自动重载。' },
            },
          });
        },
        afterHeavyTool: async (name) => {
          if (!['music_generate', 'image_generate', 'video_generate', 'tts_file', 'audio_transcribe'].includes(name) || !heavyUnloaded) return;
          heavyUnloaded = false;
          try { await startChat(); } catch (e) {
            if (win) win.webContents.send('chat:event', { id, type: 'tool', tool: { id: 'mem-reload-' + Date.now(), name: '内存调度', label: '主模型重载失败', result: { ok: false, output: (e && e.message) || String(e) } } });
          }
        },
        growContext: growChatContext,
        contextWindow: () => { const svc = getChatSvc(); return (svc && svc.info().nCtx) || models.effectiveCtx(s, 16384); },
        contextNeeded: (messages) => {
          const svc = getChatSvc();
          const cur = (svc && svc.info().nCtx) || models.effectiveCtx(s, 16384);
          return contextPlan.needsGrowth(messages, cur, {
            reserve: Number(s.promptReserve) || 0,
            fill: Number(s.contextFill) || 0.9,
          }).needed;
        },
        onDelta: (full, delta) => { touch(); if (win) win.webContents.send('chat:event', { id, type: 'delta', text: full, delta }); },
        onThinking: (t) => { touch(); if (win) win.webContents.send('chat:event', { id, type: 'thinking', text: t }); },
        onTool: pushTool,
        complete: agent.complete,
      };
      // 简单事实查询已经由主流程拿到资料，直接做一次无工具回答，避免模型在工具/长历史里绕圈。
      // 复杂任务（写文件、跨文件改代码、图片/视频、明确联网研究等）仍交给完整智能体。
      const localTaskNow = scenario.localCode || scenario.visual || scenario.video || scenario.audio;
      // 只有真拿到资料、或者本来就是纯日期问题，才允许走“无工具直答”。
      // 接口空手而归时必须放回智能体，让它还能用联网工具补搜。
      const factDirect = quickFact && (researchDone || timeOnly);
      const simpleResearch = !textTask && !orchestrator.shouldBridge({ text: payload.text, researchDone, sources })
        && (factDirect || (!localTaskNow && researchDone && (payload.text.length < 40 || /日期|时间|几点|金价|黄金|银价|价格|天气|汇率|股价|新闻|热搜|行情/i.test(payload.text))));
      let r;
      if (directResearch && !orchestrator.shouldBridge({ text: payload.text, researchDone: true, sources })) {
        r = { answer: directResearch.output || '', tools: [] };
      } else if (simpleResearch) {
        // 没有外部资料的时候（纯日期问题、接口空手），资料编号是凭空长出来的，用户会当成假引用。
        // 所以引用规则跟着资料有无走，不能一律要求标 [1] [2]。
        const citeRule = sources.length
          ? '每个事实后面用 [1] [2] 标注来源编号；来源机构名必须与资料标题/正文一致，不能把 Frankfurter 写成中国人民银行，也不能编造机构。'
          : '本轮没有外部资料（例如纯日期问题），不要输出任何 [1] [2] 这类引用编号，也不要写“根据资料”这种话。';
        const directSystem = (s.systemPrompt || '')
          + '\n\n' + extra
          + '\n\n【回答要求】只回答用户这次的问题，先给结论；日期以[系统时间]为准，价格/资料以[联网检索资料]为准；不要自我介绍，不要调用工具，不要复述资料全文。' + citeRule
          + '\n\n【时效铁律】资料里写的是哪一年，就按哪一年说。绝对禁止把往年发生的事改写成“今年”“今天”“刚刚”。回答顺序固定为：先给结论或数值，再在句末注明资料的时间。严禁把“资料时间是昨天、或跨过零点后拿到的是昨天收盘价/昨晚的报道”写成“没有查到今天的<主题>”——这本身就是最新数据，直接给数并注明时间即可。只有当资料一份都没有、或资料时间比今天早两天以上时，才说“没有查到最新的<主题>”，并说明手里资料是哪一年哪一天的；不许把旧闻包装成当天新闻，也不许自己补上资料里没有的日期。'
          + '\n\n【数字铁律】价格、汇率、版本号、排名、指标数值，只能照抄资料里写明的数字。资料里没有就直说“没有查到具体的<那个东西>”，绝对禁止写“可能是 0.1.x”“大约”“推测为”之后跟一个数字——那就是编造。宁可答案短一点，也不能出现资料里没有的数字。';
        const directSettings = Object.assign({}, s, {
          temperature: 0.2, topP: 0.9,
          // 以前这里强制关思考、把字数上限压到七八百，结果“抓了资料反而答得更省”，
          // 年份和来源都没复核。现在思考开关与字数上限都跟随用户设置，直答只约束“不调工具、必须带编号”。
          maxTokens: Math.max(Number(s.minAnswerTokens) || 1024, Number(s.maxTokens) || 4096),
        });
        const rr = await agent.streamChat({
          base, messages: [{ role: 'system', content: directSystem }, { role: 'user', content: payload.text }],
          settings: directSettings, signal: ctrl.signal, tools: null,
          onDelta: (full, delta) => { touch(); if (win) win.webContents.send('chat:event', { id, type: 'delta', text: full, delta }); },
          onThinking: (t) => { touch(); if (win) win.webContents.send('chat:event', { id, type: 'thinking', text: t }); },
        });
        r = { answer: rr.text || '', tools: [], usage: rr.usage };
      } else if (orchestrator.shouldBridge({ text: payload.text, researchDone, sources })) {
        // 研究已经完成，且用户要求“补到项目/落地/实现”：直接进入长任务编排，不再让主模型只写一段总结。
        const bridgeResearch = researchContext || (sources.length ? research.sourceBlock(sources, {
          maxCharsPerItem: Number(s.researchSnippetChars) || 1200,
          maxBytes: Math.max(5000, Math.round(models.effectiveCtx(s, 16384) * 0.85)),
        }) : '');
        r = await orchestrator.run({
          userText: payload.text,
          researchText: bridgeResearch,
          sources,
          base,
          settings: s,
          workspace: store.workspace(),
          signal: ctrl.signal,
          complete: agent.complete,
          onTool: pushTool,
        });
      } else if (orchestrator.shouldAutoRun({ text: payload.text, settings: s, workspace: store.workspace() })) {
        // 普通长任务：只要项目里有真实验收命令，就自动进入 Manager-Executor-Auditor；
        // 不再依赖模型自己想起来建台账或主动改文件。
        r = await orchestrator.run({
          userText: payload.text,
          base,
          settings: s,
          workspace: store.workspace(),
          signal: ctrl.signal,
          complete: agent.complete,
          onTool: pushTool,
        });
      } else {
        const auto = orchestrator.ensureLedger({
          userText: payload.text, settings: s, workspace: store.workspace(),
        });
        if (auto) opts.autoLedger = auto;
        r = await agent.runTurn(opts);
      }
      // 智能体内部调用 deep_research / search_web 时也要把真实来源带到 UI；已有预取来源时保持原编号。
      if (!sources.length && Array.isArray(r.sources) && r.sources.length) sources = r.sources;
      r.answer = plainMath(r.answer);
      r.toolList = toolLog;
      // 如果模型没有按提示写来源编号，直接把真实来源清单附在答案末尾，避免 UI 显示“引用需复核”。
      if (r.answer && sources.length && !/[\[【]\d+[\]】]/.test(r.answer)) {
        r.answer += '\n\n来源：\n' + sources.slice(0, 5).map((it, i) => `[${i + 1}] ${it.title || it.url}${it.url ? ' - ' + it.url : ''}`).join('\n');
      }
      const localSources = Array.isArray(r.localSources) && r.localSources.length
        ? r.localSources
        : (directLocalSources.length
          ? directLocalSources
          : (researchResult && Array.isArray(researchResult.localSources) ? researchResult.localSources : []));
      // 链接真实性：模型自己拼出来的官网地址（本轮没抓过）不能当出处交给用户，直接摘掉并补真实来源。
      let removedLinks = [];
      if (sources.length || localSources.length) {
        const cleaned = research.sanitizeLinks(r.answer, sources, localSources);
        if (cleaned.removed.length) { removedLinks = cleaned.removed; r.answer = cleaned.text; }
      }
      const validation = research.validateAnswer(r.answer, sources, researchResult && researchResult.ledger, localSources);
      if (removedLinks.length) {
        validation.fabricated = (validation.fabricated || []).concat(removedLinks);
        validation.issues = (validation.issues || []).concat(['已移除 ' + removedLinks.length + ' 条本轮没抓到的链接：' + removedLinks.slice(0, 5).join('、')]);
      }
      // 校验发现问题不能只落在底部一行小字。本轮确实有检索证据、而正文里的日期或版本在证据里找不到时，
      // 把警示顶到回答最前面。今天这个日期是系统时间给的，不算编造，排除掉避免误报。
      const evidenceCount = sources.length + localSources.length;
      if (evidenceCount > 0) {
        const conflicts = typeof research.blockingConflicts === 'function'
          ? research.blockingConflicts(validation.unsupported)
          : (validation.unsupported || []);
        validation.blocking = conflicts;
        if (conflicts.length) {
          r.answer = '⚠ 这条回答里有 ' + conflicts.length + ' 处内容在检索到的资料里找不到依据：' + conflicts.slice(0, 5).join('、')
            + '。正文照原样保留，但当作结论引用之前请自己再核一遍。\n\n' + String(r.answer || '');
        }
      }
      if (researchResult) {
        // 同一条提示会因为重试重复出现，合并计数后再落盘，台账才读得下去。
        const quality = [];
        for (const msg of (Array.isArray(researchResult.ledger.issues) ? researchResult.ledger.issues : [])) {
          const hit = quality.find(x => x.msg === msg);
          if (hit) hit.n++; else quality.push({ msg, n: 1 });
        }
        research.appendLedger(path.join(dataDir(), 'ledger'), {
          ts: new Date().toISOString(), sessionId: payload.sessionId || '', query: payload.text || '',
          sources: researchResult.ledger.sources, items: researchResult.ledger.items,
          // 检索阶段的质量提示（通道整批弃用、跑题剔除、只有二手转述站等）也要落盘，否则事后查不出这轮资料为何不可靠。
          quality: quality.map(x => x.n > 1 ? x.msg + '（' + x.n + ' 次）' : x.msg),
          cited: validation.cited, validation, answer: String(r.answer || '').slice(0, 2000),
        });
      }
      // 本轮真实拿到的数据汇总成一份“证据池”：预取结果 + 工具输出 + 检索资料 + 知识库命中 + 用户原话。
      // 后面用它核对正文里提到的文件名是否真的存在，没查到的会被点名，不给编造留空子。
      let evidenceText = '';
      try {
        const parts = [];
        if (r.prefetchEvidence) parts.push(String(r.prefetchEvidence));
        for (const t of toolLog) {
          try { parts.push(JSON.stringify(t && t.result ? t.result : t)); } catch (_) {}
        }
        if (researchContext) parts.push(String(researchContext));
        if (kbHits && kbHits.length) parts.push(kbHits.map(h => h.text).join('\n'));
        parts.push(String(payload.text || ''));
        evidenceText = parts.join('\n').slice(0, 60000);
      } catch (_) {}
      // 本轮到底联网没联网、发起几次、拿到几条：模型很会说“我查了最新资料”，
      // 唯一能戳穿的就是这个计数。预取算一次，模型自己调“搜索网络”的每一次也算。
      let searchMeta = null;
      try {
        let calls = 0;
        let successCalls = 0;
        if (researchResult) {
          calls += 1;
          if (sources.length) successCalls += 1;
        }
        for (const t of toolLog) {
          const nm = String((t && (t.name || (t.tool && t.tool.name))) || '');
          if (nm !== 'search_web' && nm !== '搜索网络') continue;
          calls += 1;
          const out = String((t && t.result && t.result.output) || '');
          if (t && t.result && t.result.ok !== false && out && !/没有检索到结果/.test(out)) successCalls += 1;
        }
        const channels = [];
        try {
          const src = (researchResult && researchResult.ledger && researchResult.ledger.sources) || {};
          for (const k of Object.keys(src)) {
            const v = src[k] || {};
            if (v.ok && Number(v.count) > 0) channels.push(k + '：' + Number(v.count) + ' 条');
          }
        } catch (_) {}
        searchMeta = { calls, successCalls, items: sources.length, channels };
      } catch (_) { searchMeta = null; }
      let assertInfo = null;
      try { assertInfo = toolAssert.analyze({ text: r.answer, tools: toolLog, evidence: evidenceText, search: searchMeta }); } catch (_) { assertInfo = null; }
      // 正文提到本轮没查到的文件时，先把警示顶到回答最前面：编造不能藏在流畅的答复里。
      if (assertInfo && assertInfo.level === 'warn' && Array.isArray(assertInfo.missing) && assertInfo.missing.length) {
        r.answer = assertInfo.note + '\n\n' + String(r.answer || '');
      }
      // 上下文占用：优先用推理服务的真实 prompt_tokens，拿不到再按历史消息估算。
      let ctxInfo = null;
      try {
        const svc0 = getChatSvc();
        const curCtx = (svc0 && svc0.info && svc0.info().alive ? svc0.info().nCtx : 0) || models.effectiveCtx(s, 16384);
        const realPrompt = Number(r && r.usage && r.usage.prompt_tokens) || 0;
        let est = 0;
        try {
          const hist = Array.isArray(payload.history) ? payload.history : [];
          est = contextPlan.promptTokens(hist)
            + contextPlan.estimateTokens(typeof userContent === 'string' ? userContent : JSON.stringify(userContent || payload.text || ''));
        } catch (_) { est = 0; }
        const used = realPrompt > 0 ? realPrompt : est;
        ctxInfo = {
          nCtx: curCtx,
          used,
          pct: curCtx > 0 ? Math.min(100, Math.round((used / curCtx) * 100)) : 0,
          source: realPrompt > 0 ? 'server' : 'estimate',
        };
      } catch (_) { ctxInfo = null; }
      // 本轮失败归因：成功收尾也要给，因为「失败但硬说成功」正是最该被点出来的情况。
      diagnosis = buildDiagnosis(toolLog);
      if (win) win.webContents.send('chat:event', {
        id, type: 'done', text: r.answer, sources, localSources, validation,
        ledger: researchResult ? researchResult.ledger : null, usage: r.usage, tools: r.toolList,
        toolAssert: assertInfo,
        searchMeta,
        diagnosis,
        memory: r.memory || null,
        kb: kbRefs(kbHits),
        context: ctxInfo,
      });
      try {
        fs.writeFileSync(path.join(dataDir(), 'last-turn.json'), JSON.stringify({
          ts: new Date().toISOString(), text: payload.text, agentMode: payload.agentMode,
          answer: r.answer, tools: r.toolList,
        }, null, 2));
      } catch (_) {}
      return { id, text: r.answer, sources, validation, kb: kbRefs(kbHits), tools: r.toolList, memory: r.memory || null, searchMeta, toolAssert: assertInfo };
    } catch (err) {
      const doneTools = toolLog
        .filter((x) => x && x.result && x.result.ok !== false && (x.name || (x.tool && x.tool.name)))
        .map((x) => x.name || (x.tool && x.tool.name));
      const msg = idleAborted
        ? ('这一轮停下来 ' + Math.round(idleSec / 60) + ' 分钟没有新进展，程序自己收尾了。'
          + (doneTools.length ? '已经做完的动作：' + doneTools.slice(-4).join('、') + '，结果留在工作区里。' : '')
          + '这台机器没有显卡帮忙算，出字本来就慢；可以在设置里把「空转收尾时间」调大，或者换个说法再问一次。')
        : (err.name === 'AbortError' ? '已停止生成' : err.message);
      try { if (!diagnosis) diagnosis = buildDiagnosis(toolLog); } catch (_) {}
      if (win) win.webContents.send('chat:event', { id, type: 'error', error: msg, diagnosis });
      return { id, error: msg };
    } finally {
      if (idleTimer) clearInterval(idleTimer);
      try {
        const fails = toolLog.filter(x => x && x.result && x.result.ok === false).length;
        // 归因可能来自正常收尾，也可能来自异常收尾；异常时在 finally 里补算一次，别让失败白白过去。
        if (!diagnosis) diagnosis = buildDiagnosis(toolLog);
        receipts.end(runId, { tools: toolLog.length, fails, ms: Date.now() - turnStartedAt, diagnosis });
      } catch (_) {}
      aborts.delete(id);
    }
  });

  ipcMain.on('chat:abort', (e, id) => {
    const c = aborts.get(id);
    if (c) c.abort();
  });

}

module.exports = { registerChatIpc };
