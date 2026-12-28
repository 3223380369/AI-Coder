'use strict';

// 工具目录：核心 schema、别名、提示词、路由规则与 schema 选择。
// 从 agent.js 抽出，目的是把“有哪些工具、何时暴露哪些工具”与“对话循环”分开。
const crypto = require('crypto');
const toolbox = require('./toolbox');
const intent = require('./intent');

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
  multi_patch: 'multi_edit', batch_edit: 'multi_edit',
  mv: 'move_file', move: 'move_file', rename: 'move_file',
  rm: 'delete_file', del: 'delete_file', remove: 'delete_file',
  patch: 'apply_patch',
  code_index: 'project_index', project_map: 'project_index',
  test: 'run_tests', tests: 'run_tests', run_test: 'run_tests',
  project_run: 'run_project', run_project_task: 'run_project', project_test: 'run_project', sandbox: 'run_project',
  stat: 'file_info', fileinfo: 'file_info',
  doc_extract: 'document_extract', read_document: 'document_extract',
  http: 'http_request', request: 'http_request',
};

const PROMPT_BASE = `
你可以使用工具操作工作区和联网查资料。优先使用接口提供的原生工具调用；如果接口不可用，再输出一行 JSON，不要解释。
用户明确要求生成图片、信息图、海报、插画或视频时，必须实际调用 image_generate / video_generate，不能用文字表格、字符画、设计说明或“已生成”代替；只有工具返回真实文件路径后才能说完成。
用户一次给出多个步骤时，按顺序逐项执行：调研完成继续做图，做图完成继续做视频，视频完成再汇总报告；不要做到一半就停下来只给方案。三步以上的多媒体长任务先用 task_ledger 建账，把每项产物作为验收。
扫描当前工作区、项目地图、项目结构、入口文件、测试线索时，用 project_index（或 list_dir），不要用 search_web 去搜索本地项目。
本地项目任务只有用户明确要求时才放开对应能力：要图片/视频才用图片/视频工具，要最新资料/官方文档/开源实现才用 search_web、fetch_url 或 deep_research；纯项目扫描不要联网、不要生图、不要生视频。
用户说“用你工具箱里的某个能力”时，必须直接调用那个工具本身；不要改用 code_task、run_command、run_code 或自己写脚本代跑。工具箱里确实没有这种能力时，才换别的方式，并说明原因。
回答里写文件大小、行数或哈希时，只能引用工具结果中出现的真实值；没有工具结果就不要写数字，更不要根据内容长度估算。
用户让你看截图、看图片里写了什么、图里是什么时，必须调用 image_understand 真看一遍，不能凭上下文猜；音乐、音频内容要判断曲风情绪时用 music_analyze，不能凭文件名猜。
交付前自检对应工具：安卓安装包用 apk_verify 验签名与包内文件；电脑版程序用 app_verify 真启动、截窗口画面、发按键看有没有反应；网页效果用 web_render 截图、交互用 web_autotest。只凭“打包成功”不算验收通过，必须有工具返回的真实画面或结论。
本轮只附上跟当前任务相关的工具细则。某件工具没看到细则时，按它自己的参数说明调用，不要因为没看到细则就换成别的工具代跑，也不要声称做不到。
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
只用上面列出的调用方式（原生工具调用、一行 JSON、或 READ/WRITE/LIST/RUN_CMD/SEARCH/FETCH 块）。禁止自创 <<RUN:某工具>>、<<TOOL:...>>、<<CALL:...>> 这类标签，系统不认，只会白跑一整轮；想用某件工具就直接输出它的 JSON。
写块格式时两个右尖括号必须写全，例如 <<READ:文件名>>；只写一个右尖括号会被当成正文，调用不会发生。写文件必须写完 <<END>> 收尾；拿不准就用一行 JSON，比块格式稳。
收到工具结果后继续完成任务；不需要工具时直接回答。不要编造没有读到的文件内容。
`;

// 细则按任务追加：常驻部分只放铁律与调用格式，这几段按本轮内容命中才拼上去。
const PROMPT_SECTIONS = {
  web: `
联网查资料、版本、新闻、开源项目一律用 search_web；run_command 只用于本地构建和测试，不要用它执行 git ls-remote 之类的联网研究命令。
需要多来源核对、拆子问题的研究，优先用 deep_research：它会自动 planner 拆题 → reader 分别检索提炼 → 主模型汇总，不要自己先手工 search_web。
要在真实页面上点按钮、填表单、翻页时，先用 web_autotest 的 {"type":"snap"} 要一份带编号的网页清单，再按编号来：点第几个写 {"type":"click","ref":编号}，填第几个写 {"type":"fill","ref":编号,"text":"文字"}。不要凭猜写选择器；编号每次打开页面会重排，重新加载后要再要一次清单。
要看的页面登录后才给看（邮箱、私信、会员文章、公司后台）时，先让用户自己登录：调用 web_login（action 留空或 open）打开登录窗口，用中文告诉用户“请在弹出的窗口里登录，登完关掉窗口”，等用户确认后，再把 web_autotest / web_render 的 login 参数设为 true 去读页面文字（{"type":"text"}）。绝不能自己去填用户的账号、密码、验证码。查现在存了哪些登录状态用 web_login 的 action=status，清空用 action=clear。`,
  kb: `
本地知识库问题先用 kb_search 拿 [K1] 证据；要把工作区文件入库用 kb_add；查看或删除已有资料用 kb_list、kb_remove。知识库没写到的内容不要编造。`,
  media: `
要生成图片用 image_generate：没配本地 SD 服务时会走免密在线生成；中文提示词会先自动转英文。
要生成视频用 video_generate：它先生成画面/使用已有图片，再用本地 TTS 旁白和 ffmpeg 合成；不是视频扩散大模型。已有图片优先用 images 参数，避免重复生图。
调用 video_generate 或 video_compose 前必须确认 images 里的每个文件都真实存在：先用 image_generate 生成图片，再把工具返回的文件路径原样传给视频工具；禁止编造 info_chart_1.png 之类不存在的文件名。`,
  code: `
跨文件改代码、重构、修 bug 或写测试，用 code_task：planner 先列目标和验收，coder 产出完整文件，reviewer 独立挑错；默认只给方案，apply=true 才写盘。
只改文件中的一小段用 edit_file：old 必须与原文完全一致；唯一匹配才写盘，避免整文件重写浪费 token。一次要改多个文件或多个位置用 multi_edit：先全部校验 old 唯一匹配，任一失败整批不写盘。
接手陌生项目、跨文件重构或长任务开始前，先用 project_index 生成 Repo Map（符号、行号、引用频率、导入边）；传 focus 指向当前功能，传 budget_chars 控制篇幅，不要凭目录名猜。
改完代码用 run_tests 真正跑测试/构建，把退出码和失败日志作为验收；不要只口头说“应该能跑”。需要跑项目脚本、lint、typecheck、启动命令时用 run_project，它会在工作区沙盒里执行并回收真实改动文件。执行前想确认本机到底装了哪些运行时、Docker/WSL 是否可用，用 sandbox_doctor 做只读检测。
沙盒报“command not found / not found”说明执行环境里缺这个语言运行时：先用 runtime_bootstrap 不带下载地址查一遍（它会说清本机与沙盒分别缺什么、给官方来源），再把搜到的官方压缩包直链传给它，由它下载、解压、登记并校验版本；不要反复重跑同一条注定找不到命令的脚本。`,
  ledger: `
预计 3 步以上、跨文件、构建/测试/打包、联网研究、或可能跨对话继续的任务，先用 task_ledger start 建持久台账：写清目标、计划、至少一条可执行验收标准；每完成一步用 checkpoint 记录（附文件路径/关键日志），不要只在对话里说进度。验收必须用 task_ledger verify 真实跑 test/build/lint 或显式命令，模型自述不算通过；全部验收 verified 后才能 close。上下文被压缩或用户说“继续”时，先 task_ledger status 读回任务再动手，不要凭记忆重来。`,
  files: `
核对文件大小、行数、SHA-256 用 file_info；读 docx/xlsx/pptx/odt/epub 用 document_extract；调用用户 API 用 http_request；要下载文件用 download_file。`,
  audio: `
音视频转文字、字幕、听写用 audio_transcribe：本地离线 Paraformer，不联网。转写音视频时只调用 audio_transcribe，禁止用 run_command 跑 python/ffmpeg 做语音识别，禁止用 read_file 读音视频。
音乐、歌曲、配乐、纯音乐、音效生成用 music_generate：先按设置里的本地 audio.cpp 引擎生成，禁止用 run_command 跑 python 或 ffmpeg 自己拼音频，也不要先 list_dir 找音乐库。用户描述风格、乐器、情绪和时长时，直接传给 music_generate。`,
  translate: `
翻译文本、段落或整份文件时用 translate_text：设置里配了专用翻译模型就走专用模型，没配自动回退主模型。不要自己直接翻译，也不要用 read_file 先读再手抄；译文要写进文件时传 out 参数。`,
};

const PROMPT_SECTION_RULES = [
  ['web', /搜索|联网|查一下|查查|查下|最新|新闻|资料|版本|官网|研究|调研|论文|核对|开源|社区|文档地址|search|fetch/i],
  ['kb', /知识库|资料库|入库|本地文档|rag|kb_/i],
  ['media', /图片|照片|头像|海报|插画|封面|图标|logo|绘画|绘图|画一|生成图|信息图|视频|短片|剪辑|分镜|镜头|image|video/i],
  ['code', /代码|函数|重构|补丁|测试|构建|打包|编译|脚本|目录|工作区|apk|安卓|安装包|exe|电脑版|bug|报错|行号|接口|api|项目/i],
  ['ledger', /台账|长任务|多步骤|分阶段|里程碑|断点|续跑|继续上次|验收|checkpoint|计划/i],
  ['files', /文件大小|行数|哈希|docx|xlsx|pptx|pdf|epub|表格|下载|http|接口/i],
  ['audio', /音频|语音|转写|字幕|听写|配音|朗读|音乐|歌曲|配乐|旋律|音色|mp3|wav|音效/i],
  ['translate', /翻译|译成|译为|翻成|中译英|英译中|translate|translation/i],
];

// 全量版本：兼容旧引用与对照检查，实际发给模型的是 buildToolPrompt 的结果。
const TOOL_PROMPT = PROMPT_BASE + Object.keys(PROMPT_SECTIONS).map(k => PROMPT_SECTIONS[k]).join('');

// 按本轮内容只带相关细则：最多拼四段，避免上下文又涨回去。
function buildToolPrompt(settings, query, history, content) {
  const text = [query || '', ...(history || [])
    .filter(m => m && m.role !== 'system')
    .slice(-2)
    .map(m => String(m.content || ''))]
    .join(' ')
    .concat(Array.isArray(content) ? ' ' + content.map(p => String((p && p.text) || '').slice(0, 200)).join(' ') : '')
    .slice(0, 3000);
  const hit = [];
  for (const [key, re] of PROMPT_SECTION_RULES) {
    if (re.test(text)) hit.push(key);
    if (hit.length >= 4) break;
  }
  let out = PROMPT_BASE;
  for (const key of hit) out += PROMPT_SECTIONS[key] || '';
  return out;
}

const TOOL_ROUTES = [
  { re: /图片|照片|头像|海报|插画|封面|logo|图标|banner|image|photo|poster|draw|绘画|(?<![动漫画版壁])画(?![布面质笔板廊像框])|绘制|作画|手绘|绘图|(?:生成|出|做|来)(?:一张|一幅|一个)?(?:图|图片|图像)/i, names: ['image_generate', 'image_edit', 'image_understand'] },
  { re: /看图|识图|图里|图上是|截图里的?|这张图|那张图|图中的|图片内容|认字|取字|提取文字|ocr|界面截图|扫描件/i, names: ['image_understand', 'image_edit', 'file_info'] },
  { re: /视频|短片|剪辑|分镜|镜头|video|clip|storyboard/i, names: ['video_generate', 'video_edit', 'video_compose', 'media_probe'] },
  { re: /音频|语音|配音|朗读|播音|转码|转写|字幕|听写|audio|voice|speech|tts|asr|transcribe/i, names: ['audio_transcribe', 'tts_file', 'audio_edit', 'media_probe'] },
  { re: /音乐|歌曲|作曲|编曲|配乐|旋律|歌词|纯音乐|music|musicgen|ace[_-]?music|ace[_-]?step/i, names: ['music_generate', 'music_analyze', 'audio_edit', 'media_probe'] },
  { re: /翻译|译成|译为|翻成|中译英|英译中|翻一下|translate|translation/i, names: ['translate_text'] },
  { re: /文档|表格|word|docx|xlsx|excel|ppt|pptx|pdf|epub|odt|ods|读取文件|解析文件/i, names: ['document_extract', 'file_info'] },
  { re: /修改|替换|编辑|补丁|patch|edit|refactor|重构/i, names: ['multi_edit', 'edit_file', 'file_info'] },
  { re: /跨文件|多处|批量(?:修改|替换|改写)|一起改|批量重构|rename|重命名/i, names: ['multi_edit', 'project_index', 'code_outline'] },
  { re: /移动|挪(?:一下|到)|重命名|改名|rename/i, names: ['move_file', 'file_info'] },
  { re: /删除文件|删掉|删除目录|清理掉|delete\b|\brm\b/i, names: ['delete_file', 'file_info'] },
  { re: /打补丁|按行(?:号)?(?:改|替换)|第\s*\d+\s*行(?:到|至)?\s*\d*\s*行|patch/i, names: ['apply_patch', 'edit_file'] },
  { re: /项目结构|项目地图|代码地图|代码索引|架构|入口|哪些文件|文件结构|接手项目|项目分析|代码库/i, names: ['project_index', 'code_outline', 'glob_files'] },
  { re: /运行测试|跑测试|测试|单测|构建|build|typecheck|lint|ci|验收|验证/i, names: ['task_ledger', 'run_tests', 'run_project', 'code_task'] },
  { re: /长任务|多步骤|分阶段|断点|续跑|继续上次|跨对话|台账|里程碑|checkpoint|完整验证|全链路|继续完善|继续优化|继续升级/i, names: ['task_ledger', 'run_tests', 'run_project', 'code_task'] },
  { re: /沙盒|项目运行|运行项目|执行项目|跑项目|启动项目|开发服务器|dev server|serve|npm run|启动命令/i, names: ['run_project', 'run_tests'] },
  { re: /环境检测|运行时检测|工具链检测|沙盒检测|运行环境|能跑什么|支持哪些语言|docker|wsl|本机运行时|容器里|容器中/i, names: ['sandbox_doctor', 'run_project', 'run_code'] },
  // 容器起不来、容器里缺命令：先修再装，别让用户自己去子系统里敲命令。
  { re: /容器(?:起不来|打不开|用不了|坏了|没启动|启动失败|装工具|缺工具|里缺|里没有)|修复容器|修容器|自检自愈|装进容器|容器联网|容器解析/i, names: ['sandbox_repair', 'sandbox_doctor'] },
  // 缺解释器时先查能不能补齐：容器镜像里常常没有 python/node。
  { re: /补齐运行时|补运行环境|装运行(?:时)?环境|装运行时|装解释器|缺(?:少)?运行时|没有解释器|找不到解释器|没找到解释器|缺\s*python|缺\s*node|runtime_bootstrap/i, names: ['runtime_bootstrap', 'sandbox_doctor'] },
  { re: /知识库|资料库|本地文档|kb|rag|检索本地/i, names: ['kb_search', 'kb_add', 'kb_list', 'kb_remove'] },
  { re: /研究|查证|多来源|论文|事实核对|调研|deep research/i, names: ['deep_research', 'http_request'] },
  { re: /重构|跨文件|实现功能|修\s*bug|写测试|测试覆盖|code task|子智能体|代码子任务|子任务链/i, names: ['code_task', 'code_outline', 'glob_files', 'grep_files'] },
  { re: /安全|漏洞|审计|渗透|注入|xss|csrf|供应链|依赖|binary|二进制|加壳|逆向/i, names: ['security_audit', 'dependency_audit', 'binary_inspect', 'http_audit', 'code_outline'] },
  { re: /apk|安卓|android|打包|gradle|安装包/i, names: ['apk_build', 'apk_verify'] },
  { re: /截图|截.{0,3}图|渲染|预览|长什么样|什么样子|页面效果|画面|看着怎么样|screenshot|render|preview/i, names: ['web_render', 'web_autotest'] },
  { re: /按键|键盘|滑动|手势|点击页面|交互测试|自测|自动化测试页面|能不能动|会动吗|真的在动|玩一下|跑一遍页面/i, names: ['web_autotest', 'web_render'] },
  { re: /签名|验签|能不能装|装得上|包名|版本号|证书|apksigner|aapt/i, names: ['apk_verify', 'apk_build'] },
  { re: /exe|电脑版|桌面版|桌面程序|双击|能不能跑|跑得起来|启动程序|窗口标题|程序界面|按键测试|真的能玩/i, names: ['app_verify', 'binary_inspect'] },
  { re: /下载|模型|工具包|断点续传|download/i, names: ['download_file', 'file_info'] },
  { re: /查找|搜索|定位|grep|glob|哪个文件|文件在哪/i, names: ['glob_files', 'grep_files', 'file_info'] },
  { re: /api|接口|webhook|http\s*请求|状态码|响应头/i, names: ['http_request'] },
  { re: /代码执行|运行代码|验证代码|run code|执行脚本|沙盒执行/i, names: ['run_code', 'run_project', 'code_outline'] },
];

const EXTRA_TOOL_PRIORITY = [
  'project_index', 'multi_edit', 'run_tests', 'run_project', 'run_code', 'sandbox_doctor', 'sandbox_repair', 'edit_file', 'file_info', 'document_extract',
  'audio_transcribe', 'code_task', 'deep_research', 'glob_files', 'grep_files',
  'http_request', 'media_probe', 'kb_search', 'web_render', 'apk_verify', 'web_autotest', 'app_verify',
];

// 用户点名要用哪件验收工具：这些必须在 schema 里排第一，不能被条数上限挤掉。
const POINTED_ROUTES = [
  [/代码子任务|代码子智能体|交给子智能体|用子智能体|子任务链/, 'code_task'],
  [/电脑程序验收|验收电脑|电脑版验收|桌面程序验收|电脑版.*验收|验收.*电脑版/, 'app_verify'],
  [/安装包核验|安装包验收|核验安装包|验一下安装包|安装包.*核验/, 'apk_verify'],
  [/网页截图|页面截图|渲染截图|截个图|截图.*页面/, 'web_render'],
  [/网页交互|交互自测|自测页面|自动测试页面/, 'web_autotest'],
  [/补齐运行时|补运行环境|装运行(?:时)?环境|装运行时|装解释器|缺解释器|找不到解释器|没找到解释器|运行时补齐/, 'runtime_bootstrap'],
];

function pointedNames(text) {
  const s = String(text || '');
  const out = [];
  for (const [re, name] of POINTED_ROUTES) {
    if (re.test(s) && !out.includes(name)) out.push(name);
  }
  return out;
}

function stableArgs(tool) {  const args = {};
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
  const musicTask = /音乐|歌曲|作曲|编曲|配乐|旋律|纯音乐|music|soundtrack/i.test(text)
    && /生成|制作|创作|写|编曲|作曲|来一段|来一首|配乐|输出|generate|music/i.test(text);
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
  // 用户点名的验收类工具必须排在最前，否则会被 toolSchemaLimit 截掉，
  // 模型根本看不到它，只能绕去 list_dir、run_command 空转。
  for (const name of pointedNames(text)) {
    const s = available.get(name);
    if (!s) continue;
    const i = picked.indexOf(s);
    if (i >= 0) picked.splice(i, 1);
    picked.unshift(s);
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
  const blockedForMusic = new Set(['read_file', 'run_command', 'write_file', 'list_dir', 'project_index', 'multi_edit', 'edit_file', 'glob_files', 'grep_files', 'code_outline', 'code_task', 'run_tests', 'run_project']);
  const ci = intent.classify(query || '');
  const blocked = new Set();
  // 只有“纯转写”任务才收掉代码工具；本地项目里给视频加字幕仍需要 read/write。
  if (mediaTask && !ci.localCode) for (const n of blockedForMedia) blocked.add(n);
  // 纯音乐生成不需要翻工作区或改代码，收紧后小模型才会直接选音乐工具。
  else if (musicTask && !ci.localCode) for (const n of blockedForMusic) blocked.add(n);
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
  // 外部工具（MCP 等）是用户显式配置的，不受 toolSchemaLimit 约束：
  // 只给文字说明不给 schema，模型就会在正文里"假装调用"，比不给更糟。
  const seen = new Set(coreOut.concat(extrasOut).map(s => s.function && s.function.name));
  const externalOut = toolbox.externalSchemas()
    .filter(s => s && s.function && !blocked.has(s.function.name) && !seen.has(s.function.name));
  return coreOut.concat(extrasOut, externalOut);
}

module.exports = {
  TOOL_SCHEMAS, TOOL_ALIAS, TOOL_PROMPT, TOOL_ROUTES, EXTRA_TOOL_PRIORITY,
  PROMPT_BASE, PROMPT_SECTIONS, buildToolPrompt,
  stableArgs, toolKey, selectToolSchemas,
};
