# 0.3.38 设置面板拆分

## 这次解决什么

`renderer/index.html` 在 0.3.37 之后仍有 82.1 KB / 856 行，其中设置页从第 195 行到第 774 行，接近 580 行静态表单。它不是模板引擎生成的，而是手写 HTML，和聊天、代码、浏览器视图挤在同一个入口文件里。入口文件越大，找控件、改布局、核对设置项都越容易出错。

## 研究结论

- Electron 的 preload 运行在隔离上下文，渲染页面不能直接读本地文件；主进程按固定清单读取后交给页面，比在页面里放开 Node 权限更稳。<RichMediaReference>["https://www.electronjs.org/docs/latest/tutorial/process-model","https://www.electronjs.org/docs/latest/api/context-bridge"]</RichMediaReference>
- Electron 安全文档明确指出 `file://` 页面拥有比普通网页更大的本地文件访问面，长期应迁移到自定义协议；这次不扩大这个面，只读取固定面板文件，不接受路径参数。<RichMediaReference>["https://www.electronjs.org/docs/latest/tutorial/security"]</RichMediaReference>
- 设置面板必须在 `app.js` 顶层绑定之前存在。纯异步挂载会晚于顶层 `$('#...')`，导致脚本中断；因此启动阶段使用一次同步 IPC，把主进程已经缓存好的三段 HTML 同步插入。<RichMediaReference>["https://www.electronjs.org/docs/latest/tutorial/ipc"]</RichMediaReference>

## 模块边界

新增：

- `renderer/panels/settings-model.html`：模型、专用子模型、模型库、远程通道。
- `renderer/panels/settings-runtime.html`：推理引擎、推理参数、工具、执行与媒体。
- `renderer/panels/settings-data.html`：联网检索、工作区、知识库、关于。
- `main/ipc/panels.js`：只读固定文件并缓存，提供异步 `ui:panels` 与启动同步 `ui:panelsSync`；不接受路径参数。
- `renderer/boot-panels.js`：在 `app.js` 之前同步挂载三段面板；失败时显示可读错误，不吞异常。
- `preload.js`：新增 `api.panelsSync()`，只暴露这一个固定读取动作。

`renderer/index.html` 只保留 `<div class="settings-main" id="settingsMain"></div>` 挂载点，不再承载设置表单本体。

## 过程中发现的真实问题

第一次实现把挂载放在 `init()` 开头，用异步 `api.invoke('ui:panels')`。启动后设置区是空的，`#setChatModel`、`#setPort` 等全部不存在，页面报 `Uncaught`。原因是 `app.js` 顶层就会绑定这些控件，异步挂载发生在顶层绑定之后，脚本已经中断。

改为 `boot-panels.js` 在 `app.js` 之前同步挂载后，开发版实测：设置卡片 11 个、关于卡 1 个、导航 11 个、`#setChatModel` 有 24 个选项、端口回填 18080、引擎卡 2 个，异常为 0。

## 结果

- `renderer/index.html`：82.1 KB / 856 行 → **约 15 KB / 276 行**。
- `renderer/panels/settings-model.html`：约 37 KB。
- `renderer/panels/settings-runtime.html`：约 22 KB。
- `renderer/panels/settings-data.html`：约 8 KB。
- 主进程 IPC 域从 7 个增加到 8 个：新增界面面板域。
- `renderer/app.js` 约 67 KB，成为当前最大源文件；`renderer/index.html` 不再进入热点前八。

## 验证

- 新增 `test/ui-panels.test.js`：三份面板都能读取、关键控件存在、同步与异步返回同一份缓存。
- `scripts/audit.js` 改为同时扫描 `index.html` 与 `renderer/panels/*.html`，避免拆分后设置 id 检查失真。
- `scripts/structure-check.js` 增加挂载点、`boot-panels.js` 加载顺序、三份面板文件存在性检查。
- 全量 **52** 个测试脚本通过；审计 283 个 JS 文件、276 个设置字段通过；结构体检 117 个文件、10 个渲染模块、无循环依赖、无层边界违规。
- IPC 契约：103 个 handler、93 个调用、5 个事件。
- 开发版真实对话输入“只回复两个字：成功”，本地 4B 返回“成功”；设置区实测见上。

## 打包版

- 版本显示 `v0.3.38`；设置面板已同步挂载，卡片 11 个、关于卡 1 个、对话模型 24 个选项、端口回填 18080、引擎卡 2 个、角色矩阵 13 格，`collectSettings()` 返回 272 个字段。
- 打包版真实对话输入“只回复两个字：设置”，本地 4B 返回“设置”；`Runtime.exceptionThrown` 为 0。
- 安装包：`dist/AI码匠-0.3.38-win-x64.exe`，389,911,331 字节，2026-12-18 19:56:19，SHA-256 `C8CB3D14B8A95783757AFF96E7EE4C73F92AA46E72E979C5747B95A8CDCFF2B6`。

