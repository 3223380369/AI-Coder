// 工具名中文化：界面上不出现英文工具名，所有地方统一走这里取名。
// 新增工具时在表里补一行；表里没有的会退回原名，不会显示成空白。

const TOOL_LABELS = {
  // 读与查
  read_file: '读文件',
  list_dir: '看目录',
  glob_files: '找文件',
  grep_files: '搜内容',
  file_info: '看文件信息',
  code_outline: '看代码结构',
  project_index: '建项目索引',
  document_extract: '抽文档内容',
  binary_inspect: '看二进制',
  media_probe: '看音视频信息',
  // 写与改
  write_file: '写文件',
  edit_file: '改文件',
  multi_edit: '批量改文件',
  apply_patch: '打补丁',
  move_file: '移动文件',
  delete_file: '删文件',
  code_task: '写代码任务',
  run_command: '跑命令',
  run_code: '跑代码',
  run_project: '跑项目',
  run_tests: '跑测试',
  // 联网与研究
  search_web: '联网搜索',
  fetch_url: '读网页',
  deep_research: '深挖资料',
  http_request: '发接口请求',
  // 验收类
  app_verify: '电脑程序验收',
  apk_verify: '安装包核验',
  web_render: '网页截图',
  web_autotest: '网页交互自测',
  web_login: '网页登录',
  apk_build: '打安卓包',
  sandbox_doctor: '查运行环境',
  sandbox_repair: '修容器环境',
  runtime_bootstrap: '补运行环境',
  security_audit: '查安全隐患',
  dependency_audit: '查依赖风险',
  http_audit: '查接口健康',
  // 知识库与台账
  kb_search: '查知识库',
  kb_add: '存进知识库',
  kb_list: '列知识库',
  kb_remove: '删知识库条目',
  task_ledger: '任务台账',
  memory_list: '查长期记忆',
  memory_note: '记长期记忆',
  design_guide: '设计规范',
  skill_list: '列技能包',
  skill_read: '读技能包',
  // 媒体
  image_generate: '生成图片',
  image_edit: '改图片',
  video_generate: '生成视频',
  video_edit: '剪视频',
  video_compose: '合成视频',
  audio_transcribe: '转写音频',
  audio_edit: '修音频',
  tts_file: '合成语音',
  music_generate: '生成音乐',
  music_analyze: '分析音乐',
  // 其他
  translate_text: '翻译',
  download_file: '下载文件',
  mcp_call: '调外部能力',
  mcp_list: '列外部能力',
};

function toolLabel(name) {
  const n = String(name == null ? '' : name).trim();
  if (!n) return '工具';
  return TOOL_LABELS[n] || n;
}

// 模型在思考与正文里习惯写英文工具名，界面上要统一成中文。
// 代码块和行内代码里的内容原样保留，避免把示例代码改坏。
const TOOL_NAME_KEYS = Object.keys(TOOL_LABELS).sort((a, b) => b.length - a.length);

function localizeToolText(text) {
  let s = String(text == null ? '' : text);
  if (!s) return s;
  const parts = s.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  for (let i = 0; i < parts.length; i += 1) {
    if (i % 2 === 1) continue;
    let seg = parts[i];
    for (const key of TOOL_NAME_KEYS) {
      const re = new RegExp('\\b' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
      seg = seg.replace(re, TOOL_LABELS[key]);
    }
    parts[i] = seg;
  }
  return parts.join('');
}

if (typeof window !== 'undefined') {
  window.toolLabel = toolLabel;
  window.TOOL_LABELS = TOOL_LABELS;
  window.localizeToolText = localizeToolText;
}
