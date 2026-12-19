# 0.3.37 对话媒体辅助模块化

## 这次解决什么

`core/agent.js` 在 0.3.36 之后仍有 70.1 KB / 1426 行。媒体簇从“生成几张图/多长视频”的意图解析，一直包到旁白、文件名、尺寸和产物补全，约 322 行，和对话循环、工具循环、上下文预算混在同一个文件里。它是一组围绕媒体产物的确定性规则，和模型对话不是同一职责。

## 研究结论

- 抽取模块时应先找内聚簇，按“最小跨边界依赖”切，而不是按行数硬切；公共 API 保持原路径导出，调用方不感知内部搬家。<RichMediaReference>["https://www.hermes-ide.com/prompts/extract-module","https://skills.rest/skill/modularize-yamcodes"]</RichMediaReference>
- Extract Class 的触发条件是“一组字段和行为共同描述一个独立概念”；这里对应的是媒体意图、时长/数量、旁白与产物补全。<RichMediaReference>["https://student.cs.uwaterloo.ca/~cs346/1259/course/slides/Week08-03-Refactoring.pdf","https://cleancode.dosibridge.com/articles/refactorings/extract-class/"]</RichMediaReference>
- 重构必须行为不变，先移动、再接线、再跑测试；不能一边搬家一边改逻辑。<RichMediaReference>["https://lobehub.com/skills/neversight-learn-skills.dev-refactoring-specialist","https://www.martinfowler.com/articles/exploring-gen-ai/refactoring-economic-benefit.html"]</RichMediaReference>

## 模块边界

新增 `core/agent-media.js`，导出 `createMediaFlow({ execTool, media, intent, fs, path })`，296 行 / 15.6 KB。

负责：

- `hasMediaIntent`、`mediaCount`、`mediaDuration`：识别图片/视频/音乐意图，解析中文数字、张数、秒数、分钟和“分半”。
- `mediaParts`、`mediaTheme`、`narrateSegment`、`mediaNarration`：从用户原话提取分段主题，生成中文旁白。
- `mediaFiles`、`mediaFileName`、`requestedMediaPath`、`imageDimensions`、`formatDuration`：识别真实产物、解析输出路径、读取图片尺寸、格式化时长。
- `isMediaOnlyPrompt`：判断是否是“只做媒体”的请求，避免把普通对话误送进补全。
- `autoCompleteMedia`：模型没有真正调用媒体工具时，用确定性参数补一次图片/音乐/视频生成，并把真实文件回填给回答。

不负责：

- 对话循环、工具循环、上下文裁剪、流式事件。
- 工具 schema 选择、工具执行实现、媒体引擎本身。

`execTool` 仍留在 `agent.js`，通过工厂参数注入，避免 `agent.js` 与 `agent-media.js` 互相 require 形成循环。`media`、`intent`、`fs`、`path` 同样显式注入。

## 兼容性

`core/agent.js` 在加载时创建 `mediaFlow`，并解构出 `mediaFiles`、`hasMediaIntent`、`mediaCount`、`mediaNarration`、`autoCompleteMedia`、`isMediaOnlyPrompt`。原有 `module.exports` 中的 `hasMediaIntent`、`mediaCount`、`mediaNarration`、`autoCompleteMedia` 保持不变，外部调用方不需要改导入路径。

## 结果

- `core/agent.js`：70.1 KB / 1426 行 → **55.5 KB / 1150 行**。
- `core/agent-media.js`：15.6 KB / 296 行。
- 结构体检：112 个文件、40 个工具文件、10 个渲染模块；超过 100 KB 的文件 0 个；无循环依赖、无层边界违规、无工具导出异常。
- 审计：280 个 JS 文件、276 个设置字段通过。
- 当前最大热点变为 `renderer/index.html` 82 KB、`renderer/app.js` 67 KB、`core/research.js` 63 KB、`renderer/styles.css` 62 KB、`main.js` 60 KB。

## 验证

- 新增 `test/agent-media.test.js`：用假工具执行器验证 `autoCompleteMedia` 真的调用 `image_generate`、提示词保留用户原话、返回 1 个真实产物并写入回答补充；已加入全量测试链。
- 开发版真实对话输入“只回复两个字：媒体”，本地 4B 返回“媒体”，无运行时异常。
- 全量 **51** 个测试脚本通过。
- 打包版 `0.3.37`：界面版本 `v0.3.37`；角色矩阵 13 格正常渲染；真实对话输入“只回复两个字：打包”，本地 4B 返回“打包”；`Runtime.exceptionThrown` 为 0。
- 打包版内 `core/agent-media.js` 与源码 SHA-256 一致：`21BB49D56DE298AB57DD151D7AD47C2A37DC6E4ADBF30F29FF5363B27DC0E066`。
- 安装包：`dist/AI码匠-0.3.37-win-x64.exe`，389,885,909 字节，2026-12-18 19:36:41，SHA-256 `270D2C7D5E7FF60F065594D022A1B4B998EA54937AF3D4452520E189F557F3B0`。

