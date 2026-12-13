# AI 码匠 · 电脑版（Electron）

## 运行

```powershell
npm install
npm start
```

需要本地模型时，把 `.gguf` 放进 `runtime/` 或在「设置 → 模型」里选择；推理由仓库内 `runtime/llama/llama-server.exe` 启动。

## 性能参数

「设置 → 推理参数」里的上下文长度、CPU 线程、最大生成、智能体步数都由用户填写，保存后不会被启动流程覆盖。`最大生成 = 0` 表示不限；上下文 `0` 表示使用模型默认值。

## 本地音视频

- 「音视频」：导入音频/视频并离线转写（sherpa-onnx + Paraformer）
- 「生成」：本地 TTS、图片+旁白合成视频、视频抽帧、媒体信息
- 依赖 `@ffmpeg-installer/ffmpeg` 与 `sherpa-onnx-node`，打包时随 `node_modules` 一起带入

## 可调用工具

内置工具随 EXE 打包（`tools/*.js`），启动即加载，目前包括：

- 研究编排：`deep_research`（planner 拆题 → reader 分别联网检索提炼 → 主模型汇总，带编号来源）
- 本地知识库：`kb_search`（带 [K1] 证据检索）、`kb_add`（把工作区文本文件入库）、`kb_list`（查看资料）、`kb_remove`（按 id 或标题删除）
- 文件/代码：`glob_files`、`grep_files`、`code_outline`、`binary_inspect`、`download_file`
- 安全审计（防御性）：`security_audit`、`dependency_audit`、`http_audit`
- 媒体：`media_probe`、`tts_file`、`image_edit`、`image_generate`、`video_compose`、`video_edit`、`audio_edit`
- 执行与构建：`run_code`（默认关闭，需在设置里勾选高风险开关）、`apk_build`

用户也可以把自己的工具放进 `%APPDATA%/AICoder/tools`，或在「设置 → 工具与动态参数」填一个可信的 https 清单 URL，首次启动/保存时按清单下载到该目录。

`download_file` 采用流式写入和断点续传，默认按磁盘余量，不再有固定的 100MB/2GB 上限；需要硬上限时在工具参数 `max_mb` 或设置里的「下载上限」填值。

清单格式：

```json
{
  "tools": [
    { "file": "json_format.js", "url": "https://example.com/tools/json_format.js", "sha256": "可选" }
  ]
}
```

每个工具模块导出 `{ name, description, parameters, run }`，`parameters` 用 OpenAI function schema。远程工具会在本机执行，等同安装插件，只填可信来源。

## 动态发现

模型目录不再写死盘符：支持「添加模型目录」「添加模型文件」、递归扫描深度/上限（设置里可改）、符号链接与去重。扫描显示文件名，不再被 GGUF 元数据里的模型名覆盖。

## 打包

```powershell
npx electron-builder --win portable --config.electronDist=node_modules/electron/dist
```

产物在 `dist/`，不要提交 `node_modules/`、`dist/`、`runtime/` 与本机调试截图。
