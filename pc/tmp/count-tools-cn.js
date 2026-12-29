'use strict';
// 数工具，并核对界面中文名是否齐：缺中文名的会直接露英文原名。
const toolbox = require('../core/toolbox');
const catalog = require('../core/tool-catalog');
const labels = require('../core/tool-labels');

const core = catalog.TOOL_SCHEMAS.map(s => s.function.name);
const extras = (toolbox.schemas() || []).map(s => s.function.name);
const all = [...new Set([...core, ...extras])];

const groups = {
  读写与查看: ['read_file', 'write_file', 'edit_file', 'multi_edit', 'apply_patch', 'move_file', 'delete_file', 'list_dir', 'glob_files', 'grep_files', 'file_info', 'code_outline', 'project_index', 'document_extract', 'binary_inspect', 'media_probe', 'design_guide'],
  执行与验收: ['run_command', 'run_code', 'run_project', 'run_tests', 'sandbox_doctor', 'sandbox_repair', 'runtime_bootstrap', 'app_verify', 'apk_build', 'apk_verify', 'web_render', 'web_autotest'],
  联网与研究: ['search_web', 'fetch_url', 'deep_research', 'http_request', 'download_file'],
  代码任务: ['code_task'],
  知识库与台账: ['kb_search', 'kb_add', 'kb_list', 'kb_remove', 'task_ledger', 'memory_list', 'memory_note'],
  技能与外部: ['skill_list', 'skill_read', 'mcp_call', 'mcp_list'],
  媒体创作: ['image_generate', 'image_edit', 'video_generate', 'video_edit', 'video_compose', 'audio_transcribe', 'audio_edit', 'tts_file', 'music_generate', 'music_analyze', 'translate_text'],
  安全审计: ['security_audit', 'dependency_audit', 'http_audit'],
};
console.log('合计 ' + all.length + ' 件');
for (const [g, names] of Object.entries(groups)) {
  console.log(g + ' ' + names.length + ' 件：' + names.map(n => labels.toolLabel(n)).join('、'));
}
const missing = all.filter(n => labels.toolLabel(n) === n);
console.log('没有中文名的 ' + missing.length + ' 件：' + (missing.join('、') || '无'));
const stray = Object.keys(labels.TOOL_LABELS).filter(n => !all.includes(n));
console.log('表里有但现在没装的 ' + stray.length + ' 件：' + (stray.join('、') || '无'));
