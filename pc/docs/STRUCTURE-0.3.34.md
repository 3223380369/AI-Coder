# 0.3.34 渲染层结构：设置表单独立

## 为什么拆

设置页是 `renderer/app.js` 里最后一块大肉：276 个设置字段的回填、保存收集、思考参数联动、图片自动尺寸禁用，全挤在同一个文件里。它和聊天流、代码执行、模型加载没有关系，却每次改一个设置项都要动主脚本。

按 Presentation Model 的思路，视图的状态和行为应该从具体控件里抽出来；至少要把“字段怎么回填、怎么收集”收进一个地方，主脚本只负责调用和持久化，不负责记住每个控件的 id。<RichMediaReference>["https://www.martinfowler.com/eaaDev/PresentationModel.html"]</RichMediaReference>

这次没有做完整的表单模型，只做了表单适配层：它仍然读 DOM，因为现有页面是静态 HTML；但它不再散落在主脚本里，字段映射只有一个入口。

## 结构

`renderer/modules/settings-form.js`（37.8 KB / 609 行）：

- 输入：`$`、`state`、`gpuBackend`、`onAfterFill`
- 对外：`fillSettings`、`collectSettings`、`syncImageAutoSize`、`updateThinkingControls`
- 负责：
  - 276 个设置字段的回填与收集
  - 思考预算、推理强度控件联动
  - 本地扩散模型自动分辨率开关
  - 回填后的知识库、工具、引擎、角色刷新回调
- 不负责：
  - 设置文件读写与 IPC
  - 模型扫描、下载
  - 聊天、研究、代码任务
  - 页面导航和事件总线

`app.js`：

- 删除 `fillSettings`、`collectSettings`、`syncImageAutoSize`、`updateThinkingControls` 和思考标签常量。
- 通过 `SettingsForm` 解构同名函数，保存按钮、初始化、引擎回调、角色回调的调用点不变。
- `onAfterFill` 仍按原顺序执行：模型目录、知识库、工具、引擎、角色矩阵。
- `gpuBackend` 以回调注入，避免表单模块直接依赖引擎面板。

`index.html`：

- `settings-form.js` 在 `chat-render.js` 之后、`engines.js` 之前加载，早于 `app.js`。

`scripts/audit.js`：

- 设置收集解析从 `app.js` 改到 `settings-form.js`。
- id 引用检查同时扫描 `app.js` 与 `settings-form.js`，避免模块化后漏检。

## 行为保持

- 回填值仍按原默认值兜底：端口 18080、上下文 16384、Provider 本地、模型档位自动。
- 收集仍保留没有独立控件的字段，不会因为保存把专用模型运行时配置清空。
- `runtimeDir` 为空时 `gpuBackend` 仍回落到 `cpu`。
- 自动分辨率开启时宽高输入仍禁用。
- 思考预算预设为自定义时才显示自定义输入行。
- 回填后仍刷新模型目录、知识库、工具、引擎和角色矩阵。

## 验证

- 语法：`app.js`、`settings-form.js` 通过。
- 模块契约：4 个方法齐全；加载阶段不访问 DOM；空端口回落 18080；空运行时目录回落 CPU；自动分辨率禁用宽高。
- 结构体检：109 个文件、9 个渲染模块、无循环依赖、无层边界违规、无工具导出异常。
- **超过 100 KB 的源文件从 1 个降到 0 个**；主脚本 83.3 KB / 1800 行，设置模块 37.8 KB / 609 行。
- 审计：275 个 JS 文件、276 个设置字段通过。
- 全量测试：49 个测试脚本通过。
- 开发版前台：
  - 上下文回填 16384、保存收集 16384、端口 18080，三处一致。
  - 对话模型收集值与已保存值一致，Provider 为本地，模型档位为自动。
  - 引擎卡片 2 张、模型目录 chip 5 个，说明回填后的刷新回调真实执行。
  - 自动分辨率关闭时宽高可编辑，开启时禁用，恢复后状态正确。
  - 把上下文临时改成 12345，收集得到 12345；重新回填后恢复 16384。
  - 运行异常 0，错误日志 0。

## 研究依据

- Presentation Model：把视图的状态和行为从具体 GUI 控件中抽出来，视图只做投影。
  https://www.martinfowler.com/eaaDev/PresentationModel.html
- MDN 约束校验：客户端校验不能替代服务端校验，表单值仍要以持久化层为准。
  https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Constraint_validation
- HTML 标准约束校验 API：`validity`、`validationMessage`、`setCustomValidity` 的语义。
  https://html.spec.whatwg.org/dev/form-control-infrastructure.html#the-constraint-validation-api

## 下一步

- 剩余最大文件是 `main.js` 84 KB、`renderer/app.js` 83 KB、`renderer/index.html` 82 KB。
- `app.js` 还剩聊天发送、流式事件、附件、模型选用、按钮绑定；下一刀适合拆“聊天流控制器”，但它和状态机耦合最深，必须先补事件契约测试。
- `index.html` 82 KB 仍是内联结构，后续按设置页、聊天页、研究页分块迁模板。
- 严格 CSP 未落地，Monaco AMD 的 `eval/new Function` 仍是阻塞项。
