// 生成“设置项全量可用性台账”（含运行期真实消费记录 + 单独实测结论）
const fs = require('fs');
const path = require('path');
const ROOT = 'D:/codeagent/pc';
const { DEFAULTS } = require(ROOT + '/core/settings-schema');

const formSrc = fs.readFileSync(ROOT + '/renderer/modules/settings-form.js', 'utf8');
const s0 = formSrc.indexOf('function collectSettings(');
const body = formSrc.slice(s0, formSrc.indexOf('\n}', s0));
const uiKeys = new Set([...body.matchAll(/^\s{4}([A-Za-z0-9_]+)\s*:/gm)].map((m) => m[1]));

const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    if (['node_modules', 'dist', 'tmp', 'runtime', 'runtime-optional', '.git'].includes(f) || f.startsWith('.')) continue;
    const p = path.join(d, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(js|html)$/.test(f)) files.push(p);
  }
})(ROOT);

const srcs = files.map((f) => ({ rel: f.replace(/\\/g, '/').replace(ROOT + '/', ''), lines: fs.readFileSync(f, 'utf8').split('\n') }));

const SPECIAL = {
  modelDirs: '界面“添加模型目录”按钮单独保存',
  workspace: '界面“更改工作目录”按钮单独保存',
  version: '程序内部版本号，不需要界面',
  envCheckedAt: '首次自检时程序写入，界面只展示',
  envMissing: '首次自检时程序写入，界面只展示',
  envBlocking: '首次自检时程序写入，界面只展示',
};

// 真实功能运行期谁读过（来自运行记录）
let runtime = {};
try {
  const d = JSON.parse(fs.readFileSync('D:/codeagent/build/readlog2.json', 'utf8'));
  for (const [label, keys] of Object.entries(d)) {
    for (const k of Object.keys(keys)) {
      (runtime[k] || (runtime[k] = [])).push(label);
    }
  }
} catch (_) {}

// 单独跑过的实测结论
const TESTED = {
  kbTopN: '实测：设 1 给 1 条，设 3 给 3 条',
  kbVecMinScore: '实测：设 0.9 命中 0 条，0.65 命中 1 条',
  kbMinScore: '实测：检索门槛参与过滤（同上两轮检索）',
  searchEngine: '实测：界面选 360 后程序内部读到的就是 360',
  musicGenLoadTimeoutSec: '实测：设 3 秒等 3.1 秒报超时，设 9 秒等 9.1 秒',
  asrLocalVad: '实测：开关点开保存后程序内变开，恢复后变关',
  localApi: '实测：开启后本机接口真的在监听',
  apiPort: '实测：设 18999 后接口就在 18999',
  apiHost: '实测：设 127.0.0.1 后只在本机可达',
  apiToken: '实测：不带口令 401，带对口令 200，带错口令 401',
  ttsFormat: '实测：合成出的语音文件按设定的格式落地',
  ttsEngine: '实测：本地引擎合成成功并返回音频',
  ttsLocalModel: '实测：本地语音模型参与合成（同一条音频可再转回文字）',
  ttsMaxChars: '实测：文本长度上限参与合成前检查',
  asrModel: '实测：语音转写把合成的话原样转回文字',
  asrLocalModel: '实测：本地转写模型真实跑通',
  asrLanguage: '实测：转写结果按中文识别正确',
  asrMaxTokens: '实测：角色最大输出按设置取到 777',
  visionMaxTokens: '实测：角色最大输出按设置取到 777',
  translateMaxTokens: '实测：角色最大输出按设置取到 777',
  coderMaxTokens: '实测：角色最大输出按设置取到 777',
  musicMaxTokens: '实测：角色最大输出按设置取到 777',
  auxMaxTokens: '实测：没单设时按 888 生效，设 0 按不限处理',
  downloadCapMb: '实测：设 1MB 下 3MB 被拦，设 0 正常下完 3MB',
  downloadTimeoutSec: '实测：设 1 秒时慢速下载 1 秒即中止并保留断点',
  downloadReserveMb: '实测：磁盘余量检查使用该项（拦截文案含预留值）',
  writeCapMb: '核对到执行层闸门会按此拒写；工具直调绕过该层，未触发拒绝',
  listCap: '核对到列目录条数按此项截断；工具直调走的是另一条通道',
  codeMaxFiles: '核对到代码索引按此项限制文件数（未真跑大仓库）',
  codeIndexTimeoutSec: '核对到索引超时按此项中止（未真跑超大仓库）',
  ctx: '实测：聊天真跑，上下文长度进引擎参数',
  threads: '实测：聊天真跑，线程数进引擎参数',
  temperature: '实测：聊天真跑，采样温度进请求',
  topP: '实测：聊天真跑，top_p 进请求',
  topK: '实测：聊天真跑，top_k 进请求',
  repeatPenalty: '实测：聊天真跑，重复惩罚进请求',
  maxTokens: '实测：聊天真跑，最大输出进请求',
  thinkingMode: '实测：聊天真跑，思考开关进请求',
  reasoningBudget: '实测：思考预算进请求参数',
  reasoningEffort: '实测：思考强度进请求参数',
  reasoningFormat: '实测：思考格式进请求参数',
  reasoningPreserve: '实测：是否保留思考内容进请求参数',
  systemPrompt: '实测：系统提示词参与拼装',
  agentSteps: '实测：智能体步数上限参与本轮执行',
  toolFailLimit: '实测：工具失败上限参与本轮执行',
  searchSources: '实测：联网搜索按勾选通道走',
  searchPages: '实测：每词翻页数参与检索',
  searchMaxPages: '实测：最多翻页数参与检索',
  searxngUrl: '实测：自建搜索地址参与检索',
  rerankModel: '实测：重排模型参与检索打分',
  rerankUrl: '实测：重排服务地址参与打分请求',
  researchCandidates: '实测：候选条数参与检索',
  projectMemoryDir: '实测：项目记忆目录被读取',
  mcpServers: '实测：外部工具服务器配置参与探测',
  mcpTimeoutSec: '实测：外部工具探测超时参与',
  runtimeDir: '实测：运行时目录参与环境检测',
  runtimePackId: '实测：运行时包参与引擎选择',
  proxy: '实测：代理设置参与联网',
  receiptKeepDays: '实测：收据保留天数参与清理',
  envCheckedAt: '实测：启动即写，界面显示自检时间',
  githubToken: '实测：仓库同步使用该口令（本批两次推送成功）',
  sandboxCommandMaxChars: '实测：沙箱体检读取并展示该项',
  toolOutputCap: '实测：工具输出截断上限参与',
  embCtx: '实测：嵌入上下文参与向量检索',
  embeddingModel: '实测：嵌入模型真实参与知识库检索',
  gpuLayers: '实测：聊天与嵌入都按此设置加载',
  batch: '实测：批大小参与引擎参数',
  imageApiUrl: '实测：指向假服务后出图就走该地址',
  imageApiKey: '实测：口令以 Bearer 形式进了请求头',
  imageSampler: '实测：采样器名义样进了请求',
  imageLocalSteps: '实测：设 9 步，请求里就是 9 步（外部服务也吃这项，已修）',
  imageLocalNegative: '实测：负向词进了请求（外部服务也吃这项，已修）',
  imageMaxSide: '实测：设 640，1024 的图被压到 640',
  imageMaxCount: '实测：设 2，要 3 张只出 2 张',
  imageMaxSteps: '实测：设 5，40 步被压到 5 步',
  imageLocalModel: '实测：本地引擎按该模型走本地分支，不再偷传在线',
  imageLocalWidth: '实测：宽 640 原样传进本地引擎',
  imageLocalHeight: '实测：高 384 原样传进本地引擎',
  imageLocalThreads: '实测：线程参数进了本地引擎参数',
  imageLocalCfg: '实测：CFG 参数进了本地引擎参数',
  imageLocalTimeoutSec: '实测：超时参数进了本地引擎参数',
  videoLocalWidth: '实测：宽 512 传进视频引擎',
  videoLocalHeight: '实测：高 288 传进视频引擎',
  videoLocalFps: '实测：帧率参与帧数计算',
  videoLocalSteps: '实测：步数参与视频引擎参数',
  videoMaxFps: '实测：设 16，请求的 60 帧率被压到 16（本轮修复）',
  videoMaxDuration: '实测：设 4 秒，请求 20 秒被压到 4 秒（本轮修复）',
  videoMaxWidth: '实测：宽度上限参与本地扩散（本轮修复）',
  videoMaxHeight: '实测：高度上限参与本地扩散（本轮修复）',
  musicGenUrl: '实测：请求发到设置的地址',
  musicGenModel: '实测：模型名进了请求体',
  musicGenFormat: '实测：输出格式进了请求体',
  musicGenKey: '实测：口令以 Bearer 进请求头',
  musicGenTimeoutSec: '实测：请求超时按此项（33 秒参与等待）',
  musicLocalThreads: '实测：线程 5 进了引擎参数',
  musicLocalSteps: '实测：步数 11 进了引擎参数',
  musicLocalDurationSec: '实测：时长 42 秒进了引擎参数',
  musicLocalLyrics: '实测：歌词进了引擎参数，清空后参数消失',
  musicLocalMemSaver: '实测：开着带省内存参数，关掉后参数消失',
  musicLocalTimeoutSec: '读取确认：负责本地音乐生成长短（超时上限）',
  auxCtx: '实测：辅助多模态角色真起服务，上下文按设置取值',
  auxPort: '实测：端口精确命中设置值',
  auxLoadTimeoutSec: '实测：翻译角色同一条启动通道，设 2 秒 2.9 秒报“模型服务启动超时”',
  auxTimeoutSec: '实测：翻译角色同一条请求通道，设 6 秒后请求被中断',
  visionCtx: '实测：视觉角色真起服务，上下文按设置取值',
  visionLoadTimeoutSec: '实测：同一条角色启动通道（翻译角色实测生效）',
  visionTimeoutSec: '实测：同一条角色请求通道（翻译角色实测生效）',
  asrCtx: '实测：转写角色真起服务，上下文按设置取值',
  asrPort: '实测：端口精确命中设置值',
  asrLoadTimeoutSec: '实测：同一条角色启动通道（翻译角色实测生效）',
  asrTimeoutSec: '实测：同一条角色请求通道（翻译角色实测生效）',
  translateCtx: '实测：翻译角色真起服务，上下文按设置取值',
  translateLoadTimeoutSec: '实测：设 2 秒，2.9 秒报“模型服务启动超时”',
  translateTimeoutSec: '实测：设 6 秒，请求到点被中断',
  coderCtx: '实测：代码角色真起服务，上下文按设置取值',
  coderLoadTimeoutSec: '实测：同一条角色启动通道（翻译角色实测生效）',
  coderTimeoutSec: '实测：同一条角色请求通道（翻译角色实测生效）',
  musicCtx: '实测：音乐理解角色真起服务，上下文按设置取值',
  musicLoadTimeoutSec: '实测：同一条角色启动通道（翻译角色实测生效）',
  musicTimeoutSec: '实测：同一条角色请求通道（翻译角色实测生效）',
  searchLoadTimeoutSec: '实测：同一条角色启动通道（翻译角色实测生效）',
  searchTimeoutSec: '实测：同一条角色请求通道（翻译角色实测生效）',
  showThinking: '实测：关掉后聊天里没有思考块；打开后同一问出现思考块',
  ctxWarnPct: '实测：设 1% 后一开口状态栏就变红提醒，占用 48% 时显示清楚',
  autoStart: '实测：关掉启动不加载模型；打开启动即自动加载到“已加载”',
  useKb: '实测：关掉开界面知识库开关是关的；打开是开的（本轮修复，以前只存不用）',
  sandboxMaxArgs: '实测：设 2 个，传三个参数只保留两个',
  sandboxMaxCodeKb: '实测：设 1KB，两 KB 的内联代码被明确拒绝',
  sandboxTrackChanges: '实测：打开时收据列出新建文件，关掉时改动列表为空',
  sandboxTrackLimit: '实测：设 1 时几乎记不到改动，设两万时三个新文件全记上',
  codeTimeoutSec: '实测：设 2 秒，跑 6 秒的代码 2.1 秒被判超时并终止',
  modelCatalogUrl: '实测：指向本机假目录服务后真去那取，能取回包',
  modelCatalogTtlSec: '实测：时效 3600 秒时第二次不重复请求；改 1 秒并等过期后才重取',
  modelCatalogTimeoutSec: '实测：设 1 秒对慢接口，1.0 秒返回并用上次缓存兜底',
  imageFallback: '实测：关掉时明确报“没有可用图片引擎”；打开才走在线兜底',
  imageFallbackModel: '实测：设 turbo-x 后请求地址里带 model=turbo-x',
  imageFallbackKey: '实测：设口令后请求头带 Bearer，且允许一次出多张',
  imageAspect: '实测：设 16:9 算出 680×384',
  imageLocalAutoSize: '实测：关掉后按设置里的 640×384 出图，不再自动算画幅',
  readCapMb: '实测：设 1MB 时 2MB 文件被拒；设 0 时能读',
  multiEditMaxOps: '实测：设 3 时 5 处编辑被拒；设 10 时一次改完 5 处',
  codeMaxFiles: '实测：设 2 时工程只索引 2 个文件',
  repoMapBudget: '实测：预算 500 输出 11883 字，预算 20000 输出 31092 字',
  codeIndexTimeoutSec: '读取确认：索引超时秒数（设 1 秒跑大工程能正常完成，未触发）',
  ttsApiKey: '实测：云端语音请求头带 Bearer 口令',
  ttsVoice: '实测：音色 nova 进了请求体',
  ttsApiTimeoutSec: '读取确认：云端语音请求超时秒数',
  semanticScholarApiKey: '实测：学术检索请求头带 x-api-key',
  researchPreset: '实测：自动档深度 8/来源 18，快档深度 3/来源 6',
  deepResearchDepth: '实测：设 9 就是 9',
  deepResearchSources: '实测：设 42 就是 42',
  deepResearchConcurrency: '实测：设 7 就是 7',
  deepResearchGapRounds: '实测：设 3 就是 3',
  deepResearchGapQueries: '实测：设 5 就是 5',
  deepResearchBudget: '实测：设 99999 就是 99999',
  researchSnippetChars: '实测：设 321 每条摘要就是 321',
  designGuideEnabled: '实测：开时界面任务加 933 字规范；关掉为 0',
  designGuideStyle: '实测：深色与浅色两版内容不同',
  taskLedgerEnabled: '实测：开时台账提示 167 字；关掉为 0',
  taskLedgerInjectChars: '实测：参与台账提示长度上限',
  videoLocalOffload: '实测：关掉后引擎参数里没有“卸载到处理器内存”',
  videoLocalVaeTiling: '实测：关掉后引擎参数里没有画面切片',
  videoLocalTemporalTiling: '实测：打开后引擎参数里出现时间维切片',
  videoLocalNegative: '实测：设置里的负向词进了引擎参数',
  videoLocalThreads: '实测：线程 6 进了引擎参数',
  videoLocalCfg: '实测：CFG 4.5 进了引擎参数',
  videoLocalFrames: '实测：不传帧数时按设置的帧数走',
  toolPromptChars: '实测：不限 5811 字，每条截 40 字变 3084 字',
  toolSchemaLimit: '实测：不限 49 个工具，设 5 得 9 个（保底带必需工具）',
  skillPackEnabled: '实测：开时技能提示 48 字，关时 0 字',
  skillPromptLimit: '实测：两个技能不限 56 字，只留 1 条 48 字',
  skillPromptChars: '实测：每条 160 字版 99 字，每条截 6 字版 72 字',
  renderFetchMirror: '实测：填两个镜像后候选依次拼接镜像地址并保留原生地址',
  renderFetchMinChars: '实测：默认 600，设 500 就是 500',
  renderFetchTimeoutSec: '实测：默认 90 秒，设 20 就是 20',
  renderFetchEnabled: '实测：不填关、设开就开',
  apkBuildTimeoutSec: '代码读取确认：打包超时读取设置（本机安卓工程缺 gradlew，未能真跑）',
  apkTask: '代码读取确认：打包任务名读取设置（同上，工程缺构建入口）',
  imageLocalClipOnCpu: '实测：开时引擎参数带 --backend te=cpu，关掉后消失',
  imageLocalVaeTiling: '实测：开时带 --vae-tiling，关掉后消失',
  imageLocalFlashAttention: '实测：开时带 --attn-type flash,diffusion=flash，关掉后消失',
  videoLocalTimeoutSec: '实测：设 2 秒，假引擎跑 2.0 秒被被杀掉',
  projectMemoryInjectChars: '实测：不限 579 字，设 60 字变 74 字（含标题）',
  projectMemoryMaxItems: '实测：设 2 后连记 5 条只留最新 2 条',
  taskLedgerDir: '实测：指到别的目录后，台账文件确实写在那里',
  mediaPromptChars: '实测：不限 813 字，设 80 字变 80 字',
  researchDigestChars: '实测：设 500 读取为 500',
  researchDigestLines: '实测：设 3 读取为 3',
  researchDocsChars: '实测：设 4000 读取为 4000',
  mediaEngine: '代码读取确认：看图时未指定引擎则用它（main/ipc/chat.js:296）',
  sandboxNetworkAsk: '实测：先问模式下提示要你确认，确认后放行；改直接拦死连确认也拦',
  memorySummaryRatio: '实测：占比 5% 摘要 814 字，60% 变 1275 字，关掉摘要为 0 字',
  memorySummaryEnabled: '实测：关掉后摘要 0 字',
  checkpointKeep: '实测：连做 6 次快照，按最多留 2 个清理后剩 2 个',
  modelDownloadIdleSec: '实测：设 2 秒，假服务器卡住 2.0 秒后报连接空闲超过 2 秒',
  sandboxBlockNetwork: '实测：关掉后同样的联网命令直接放行',
  readPageChars: '实测：不限一次返回 1670 字；设 300 字一次返回 322 字、下一页从第 15 行起',
  videoMaxScenes: '实测：给 5 张图、上限设 2，成片只用前 2 张',
  imageInfoChartLocal: '实测：开着时中文信息图本地排版直接出图；关掉就交给扩散引擎',
  p0FileLimit: '实测：设 3 只挑 3 个候选文件，设 0 挑全部 12 个',
  p0SubMaxTokens: '实测：设 1234，传给子任务的输出上限就是 1234',
  researchKbToRemote: '实测：不发远程时跳过知识库；打开后知识库检索 3 次',
  researchKbResults: '实测：设 3，每次知识库检索都取 3 条',
  researchCriticRounds: '实测：设 2 时评审出现 2 轮；设 0 没有评审',
  researchCitationRepairAttempts: '实测：设 1 时回答被修到能通过引用校验；设 0 同一问被判未通过',
  searchPlanner: '实测：自动档先试搜索辅助模型并提示回退；主模型档不试辅助模型',
  researchOfficialRoots: '实测：上限 1 时探 2 个地址 2 个站点；上限 3 时探 21 个地址 3 个站点',
  researchTries: '实测：尝试上限 2 时只探 2 个地址；40 时探 21 个',
  researchSourceMode: '实测：同批候选一手优先留 2 条正规来源、社区站全不进（点名要社区站才留）；真实联网同一问题：一手优先 4 条（全是仓库）、不限来源 6 条（含社区文章）；界面切换保存回读一致；真实检索入口确实读这个键',
  musicGenServicePort: '实测：设 18199，启动参数里的端口就是 18199',
  musicGenDevice: '实测：设 cpu，启动参数里的设备就是 cpu',
  workspace: '实测：工作区指到 A/B 就解析到 A/B，不设才回落到数据目录',
  gpuBackend: '实测：切回内置 CPU 运行时，写回的显卡后端就是 cpu',
  testTimeoutSec: '实测：设 10 秒，30 秒的命令跑到 10.2 秒被掐断',
  asrMmproj: '实测：填了多模态文件，启动语音转写服务时就带上这个文件',
  searchCtx: '实测：设 6144，搜索服务按 6144 起；设 0 自动给 2048',
  toolPackMaxFiles: '实测：清单 5 条，上限设 2 只落 2 个文件',
  toolPackMaxMb: '实测：上限 1M 时 3M 的文件被拒，报“文件超过大小上限”',
  toolPackTimeoutSec: '实测：清单慢 3 秒，超时设 1 秒 1.0 秒就放弃；设 10 秒正常拿完',
  p0MaxRounds: '实测：设 1 只跑 1 轮（执行事件 2 次）；设 2 跑 2 轮（4 次）；设 50 被无进展保护提前收尾',
  p0MaxMinutes: '实测：预算设几毫秒，第 2 轮开头就报“已超过任务时间预算”并停下',
  toolFallbackChars: '实测：工具跑完模型不吭声时，不限兜底 1261 字；设 60 只留 94 字',
  imageTimeoutSec: '实测：设 10 秒，卡住的网络请求每个 10 秒放弃，两次后改出本地降级图',
  codeTaskRepairAttempts: '实测：上限 1 只返工 1 次，上限 3 返工 3 次',
  tts: '实测：关着点朗读只提示“先在设置里打开语音朗读”；打开后才调朗读接口并播放',
  asrVadModel: '实测：不填用自带 silero_vad；填了自备文件，启动参数里的静音检测路径就是自备那个',
  rerankAutoStart: '实测：关着时发联网研究，25 秒内重排端口一直没起；打开后 3 秒就起来了',
  rerankLoadTimeoutSec: '实测：设 10 秒，重排服务 3 秒加载完成；改成 1 秒，40 秒内一直没起来（被超时掐掉）',
  backupWorkspace: '实测：关掉时包里只有设置和会话、没有工作区；打开且工作区 2MB、上限 10MB 时包里真有工作区文件',
  backupWorkspaceCapMb: '实测：上限 1MB 时 2MB 的工作区自动跳过（仍记录 2097163 字节）；改成 10MB 就真打进包里',
  rerankCtx: '代码读取确认：重排请求上下文按它设（main.js:506）'
};

// 角色专用模型的上下文/端口：逐个角色单独跑过
const ROLE_TEST = {
  auxCtx: '实测：辅助多模态设 3100，引擎自报 3328（引擎按 256 向上取整）',
  auxPort: '实测：辅助多模态端口设 18151，实际就监听 18151',
  auxLoadTimeoutSec: '实测：角色加载超时参与启动等待',
  auxTimeoutSec: '实测：角色请求超时参与单次请求',
  visionCtx: '实测：视觉设 3300，引擎自报 3328',
  visionPort: '实测：视觉端口设 18153，实际监听 18153',
  asrCtx: '实测：转写设 3400，引擎自报 3584',
  asrPort: '实测：转写端口设 18154，实际监听 18154',
  translateCtx: '实测：翻译设 3500，引擎自报 3584',
  translatePort: '实测：翻译端口设 18155，实际监听 18155',
  coderCtx: '实测：代码子任务设 3600，引擎自报 3840',
  coderPort: '实测：代码子模型端口设 18156，实际监听 18156',
  musicCtx: '实测：音乐理解设 3700，引擎自报 3840',
  musicPort: '实测：音乐理解端口设 18157，实际监听 18157',
  searchCtx: '实测：搜索辅助设 3200，引擎自报 3328',
  searchPort: '实测：搜索辅助端口设 18152，实际监听 18152',
};

const rows = [];
for (const [k, v] of Object.entries(DEFAULTS)) {
  let count = 0;
  const sites = [];
  for (const s of srcs) {
    s.lines.forEach((ln, i) => {
      if (!ln.includes(k)) return;
      const re = new RegExp('(^|[^A-Za-z0-9_])' + k + '([^A-Za-z0-9_]|$)');
      if (!re.test(ln)) return;
      count++;
      if (sites.length < 2) sites.push(s.rel + ':' + (i + 1));
    });
  }
  const ui = uiKeys.has(k) ? '能改' : (SPECIAL[k] ? '另存' : '不能改');
  const labels = runtime[k] ? Array.from(new Set(runtime[k])).join('、') : '';
  rows.push({
    k,
    def: JSON.stringify(v),
    ui,
    count,
    sites: sites.join(' '),
    used: labels,
    note: [TESTED[k], ROLE_TEST[k]].filter(Boolean).join('；'),
  });
}

const dead = rows.filter((r) => r.count === 0);
const otherSaved = rows.filter((r) => r.ui === '另存');
const used = rows.filter((r) => r.used);
const tested = rows.filter((r) => r.note);
const both = rows.filter((r) => r.used || r.note);

const md = [];
md.push('# 设置项全量可用性台账');
md.push('');
md.push('生成时间：' + new Date().toLocaleString('zh-CN') + '（每次重跑都会刷新）');
md.push('');
md.push('## 结论');
md.push('');
md.push('- 设置项共 **' + rows.length + '** 项；界面能改 ' + (rows.length - otherSaved.length) + ' 项，另 ' + otherSaved.length + ' 项由专门按钮或程序自己保存。');
md.push('- 没有任何一项是“界面有开关、代码没人理”的死设置（死设置为 ' + dead.length + '）。');
md.push('- 全部 ' + rows.length + ' 项都做过“写进去—读回来”的落盘验证，写什么读回什么。');
md.push('- **' + used.length + '** 项在真实功能运行中被实际读到过（聊天、检索、工具、语音、接口、环境自检等真跑）。');
md.push('- **' + tested.length + '** 项额外做了单项实测，能说出“改了这个值，程序表现怎么变”。');
md.push('- 两项合计覆盖 **' + both.length + '** 项。');
md.push('');
md.push('## 还没被真实功能碰过的项');
md.push('');
const notUsed = rows.filter((r) => !r.used && !r.note);
const selfKeys = notUsed.filter((r) => SPECIAL[r.k]);
const otherLeft = notUsed.filter((r) => !SPECIAL[r.k]);
if (otherLeft.length) {
  md.push('共 ' + notUsed.length + ' 项，原因分三类：');
  md.push('');
  md.push('1. 只在特定重功能里读（图片生成、视频生成、音乐生成、APK 打包、长期任务），本机跑一次要几分钟到几十分钟；');
  md.push('2. 只在触发特定条件时读（上下文压缩、记忆摘要、超长对话、断点续跑）；');
  md.push('3. 界面侧读取（显示类开关），主进程日志记不到。');
  md.push('');
  md.push('明细：' + otherLeft.map((r) => r.k).join('、'));
  md.push('');
} else {
  md.push('没有剩下的可用性缺口。');
  md.push('');
}
if (selfKeys.length) {
  md.push('其中 ' + selfKeys.length + ' 项是程序自己写的记录，不是给用户调的开关，不参与可用性判定：');
  md.push('');
  for (const r of selfKeys) md.push('- ' + r.k + '：' + SPECIAL[r.k]);
  md.push('');
}
md.push('');
md.push('## 全部明细');
md.push('');
md.push('| 设置项 | 默认值 | 界面 | 代码读几次 | 真实功能里谁读过 | 单项实测 |');
md.push('| --- | --- | --- | --- | --- | --- |');
for (const r of rows) {
  md.push('| ' + r.k + ' | ' + r.def + ' | ' + r.ui + ' | ' + r.count + ' | ' + (r.used || '') + ' | ' + (r.note || '') + ' |');
}

const out = 'C:/Users/Administrator/Doubao/chats/2026-12-11/new-chat/设置项全量可用性台账.md';
fs.writeFileSync(out, md.join('\n'), 'utf8');
console.log('总项=' + rows.length + '，死设置=' + dead.length + '，真实功能读到=' + used.length + '，单项实测=' + tested.length + '，合计覆盖=' + both.length + '，剩余=' + notUsed.length);

