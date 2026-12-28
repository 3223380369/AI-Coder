'use strict';

// 工具中文名（后端版）：与 renderer/modules/tool-labels.js 保持同一份命名。
// 用途：模型有时不自带 JSON、而是直接写中文工具名或自创标签（如 <<RUN:查运行环境>>），
// 这里负责把中文名/别名/自创标签里的说法还原成真实工具名，避免整轮空转。
const TOOL_LABELS = {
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
  search_web: '联网搜索',
  fetch_url: '读网页',
  deep_research: '深挖资料',
  http_request: '发接口请求',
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
  image_generate: '生成图片',
  image_edit: '改图片',
  image_understand: '看图',
  video_generate: '生成视频',
  video_edit: '剪视频',
  video_compose: '合成视频',
  audio_transcribe: '转写音频',
  audio_edit: '修音频',
  tts_file: '合成语音',
  music_generate: '生成音乐',
  music_analyze: '分析音乐',
  translate_text: '翻译',
  download_file: '下载文件',
  mcp_call: '调外部能力',
  mcp_list: '列外部能力',
};

// 中文名之外的口语别名：模型和用户都会这么叫。
const CN_EXTRA = {
  检查环境: 'sandbox_doctor',
  检测环境: 'sandbox_doctor',
  环境体检: 'sandbox_doctor',
  查看运行环境: 'sandbox_doctor',
  运行环境: 'sandbox_doctor',
  运行时检测: 'sandbox_doctor',
  修容器环境: 'sandbox_repair',
  修复容器: 'sandbox_repair',
  容器起不来: 'sandbox_repair',
  容器装工具: 'sandbox_repair',
  容器缺工具: 'sandbox_repair',
  容器里缺: 'sandbox_repair',
  装进容器: 'sandbox_repair',
  容器自检: 'sandbox_repair',
  补齐运行时: 'runtime_bootstrap',
  安装运行时: 'runtime_bootstrap',
  装运行环境: 'runtime_bootstrap',
  搜索: 'search_web',
  联网: 'search_web',
  上网查: 'search_web',
  抓网页: 'fetch_url',
  读文件内容: 'read_file',
  列目录: 'list_dir',
  执行命令: 'run_command',
  运行命令: 'run_command',
  执行脚本: 'run_code',
  运行代码: 'run_code',
  跑测试: 'run_tests',
  电脑验收: 'app_verify',
  安装包验收: 'apk_verify',
  页面截图: 'web_render',
  页面自测: 'web_autotest',
};

function toolLabel(name) {
  const n = String(name == null ? '' : name).trim();
  if (!n) return '工具';
  return TOOL_LABELS[n] || n;
}

const CN_TO_NAME = (() => {
  const map = new Map();
  for (const [name, label] of Object.entries(TOOL_LABELS)) map.set(label, name);
  for (const [k, name] of Object.entries(CN_EXTRA)) if (!map.has(k)) map.set(k, name);
  return map;
})();

const NAME_SET = new Set(Object.keys(TOOL_LABELS).concat(Object.values(CN_EXTRA)));

// 把“模型嘴里的那个名字”还原成真实工具名；认不出来返回空串（调用方据此判断不做动作）。
function resolveToolName(raw, aliasMap) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  s = s.replace(/^[《<【\[("'\s]+|[》>】\])"'\s]+$/g, '').replace(/[：:]+$/, '').trim();
  if (!s) return '';
  if (NAME_SET.has(s)) return s;
  if (aliasMap && typeof aliasMap === 'object' && aliasMap[s]) {
    const hit = String(aliasMap[s]);
    if (NAME_SET.has(hit)) return hit;
  }
  if (CN_TO_NAME.has(s)) return CN_TO_NAME.get(s);
  // 名字里带了中文前后缀（“先查运行环境”“查看运行环境信息”）：取最长命中的中文名。
  const keys = [...CN_TO_NAME.keys()].sort((a, b) => b.length - a.length);
  for (const k of keys) if (s.includes(k)) return CN_TO_NAME.get(k);
  // 最后按英文小写归一
  const lower = s.toLowerCase();
  if (NAME_SET.has(lower)) return lower;
  if (aliasMap && aliasMap[lower]) {
    const hit = String(aliasMap[lower]);
    if (NAME_SET.has(hit)) return hit;
  }
  return '';
}

module.exports = { TOOL_LABELS, CN_TO_NAME, toolLabel, resolveToolName };
