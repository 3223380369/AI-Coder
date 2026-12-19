# 0.3.39 界面媒体输入模块化

## 这次解决什么

`renderer/app.js` 在 0.3.38 之后仍有 67.2 KB / 1464 行。除了视图切换、模型设置和事件绑定，它还包着一整块媒体输入与生成逻辑：附件选择、拖放、音视频转写、TTS、抽帧、探测、麦克风录音、录音转 WAV。这块和对话发送不是同一职责，却混在同一个文件里。

## 研究结论

- 模块化首先要看内聚和耦合：媒体采集、转写、生成是一组围绕媒体输入的职责，应该独立；对话发送、流式状态不应知道录音和抽帧细节。<RichMediaReference>["http://www.shturl.cc/ec330b4753a94324b3616bb473ee5990","https://www.geeksforgeeks.org/software-engineering/separation-of-concerns-soc/"]</RichMediaReference>
- 媒体录制本身适合封装成独立对象，只暴露开始、停止、转写等动作，不把浏览器媒体 API 细节散落到主控制器。<RichMediaReference>["https://learn.microsoft.com/es-es/archive/msdn-magazine/2016/june/modern-apps-playing-with-audio-in-the-uwp","https://www.qt.io/blog/qt-multimedia-in-qt-6"]</RichMediaReference>
- 这次不使用打包器或动态导入，沿用项目现有的“工厂函数 + 显式依赖”方式；模块在加载阶段不碰 DOM，只在 `bind()` 时绑定按钮。<RichMediaReference>["https://www.npmjs.com/package/splitcode?activeTab=readme"]</RichMediaReference>

## 模块边界

新增 `renderer/modules/media-tools.js`，导出 `createMediaTools({ api, $, state, toast, confirmBox, baseName, autoGrow })`，267 行 / 12.8 KB。

负责：

- 图片附件选择、拖放图片、附件缩略图渲染与删除。
- 音视频转写、媒体信息探测、抽帧、TTS、旁白视频、AI 分镜视频。
- 麦克风录音、录音转 WAV、语音转写，失败时回退为音频附件。
- 对外只暴露 `bind`、`speak`、`renderAttachments`。

不负责：

- 对话发送、流式事件、会话保存。
- 模型加载、设置持久化、工具调用。
- 页面布局和设置表单。

`app.js` 保留 `autoGrow`、`baseName` 等公共辅助，通过参数注入；`speak` 与 `renderAttachments` 从模块解构，原有 ChatRender / ChatFlow 调用点不需要改。

## 过程中发现的真实问题

抽取媒体块时，一次替换误删了发送按钮选择器的前缀，`$('#btnSend')` 变成了孤立的 `.addEventListener(...)`。这不是运行到才发现的业务错误，而是在移除旧块后检查调用点发现的；已恢复为完整的发送按钮绑定，并重新做语法检查与全量测试。

## 结果

- `renderer/app.js`：67.2 KB / 1464 行 → **56 KB / 1223 行**。
- `renderer/modules/media-tools.js`：12.8 KB / 267 行。
- 渲染模块从 10 个增加到 **11 个**。
- 当前最大热点变为 `core/research.js` 约 63 KB、`renderer/styles.css` 约 62 KB、`main.js` 约 60 KB、`renderer/app.js` 约 56 KB、`core/agent.js` 约 55 KB。

## 验证

- `test/renderer-modules.test.js` 增加媒体工厂契约：导出 `bind`、`speak`、`renderAttachments`，且加载阶段不访问 DOM。
- 结构体检：118 个文件、11 个渲染模块，超过 100 KB 文件 0 个，无循环依赖、无层边界违规。
- 审计：284 个 JS 文件、276 个设置字段通过。
- 全量 **52** 个测试脚本通过；IPC 契约仍为 103 个 handler、93 个调用、5 个事件。
- 开发版实测：`speak`、`renderAttachments` 都是函数，附件按钮、音视频按钮、生成按钮、麦克风按钮都存在；插入一张测试附件后缩略图 1 个，清空后 0 个。
- 开发版真实对话输入“只回复两个字：媒体”，本地 4B 返回“媒体”，运行时异常 0。

## 打包版

- 安装包：`D:\codeagent\pc\dist\AI码匠-0.3.39-win-x64.exe`
- 大小：389,909,477 字节
- 生成时间：2026-12-18 21:21:55
- SHA-256：`04C8FA3360F6E01CA8A30DA2BE1A8EAE11C679FACCE693517B45D473C3B82065`
- 包内 `package.json` 版本为 0.3.39，`renderer/modules/media-tools.js` 已进入安装包。
- 打包版前台核验：底部版本 `v0.3.39`；设置卡 11 个、导航 11 个、角色矩阵 13 格、模型方案 11 张；`speak`、`renderAttachments` 都是函数；附件、音视频、生成、录音四个按钮均存在；拖入测试图片后附件出现 1 个，点删除后回到 0 个；真实中文对话“只回复两个字：打包”返回“打包”；运行时异常 0。

