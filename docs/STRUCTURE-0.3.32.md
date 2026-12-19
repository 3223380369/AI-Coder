# 0.3.32 渲染层结构：角色矩阵与搭配建议独立

## 为什么拆

角色矩阵、推荐方案和“一键填充”其实只在做两件事：把角色的配置状态渲染成矩阵；把硬件评估结果映射成输入控件。它们和聊天、编辑器、文件树没有关系，却和模型库、引擎面板一起挤在 `renderer/app.js` 里。

这是典型的 Divergent Change：同一个文件因为“模型目录、引擎探测、角色状态、推荐展示”四种不同原因被反复修改。按 Parnas 的模块划分思路，应该把“角色和推荐怎么展示、怎么映射到输入”这部分隐藏进独立模块，而不是按界面处理步骤切碎。

拆分保持深模块：对外只有 5 个方法，内部状态和 DOM 细节不外泄；`app.js` 只负责设置持久化和回调。

## 结构

`renderer/modules/model-roles.js`（18.5 KB / 343 行）：

- 输入：`api`、`$`、`esc`、`toast`、`state`、`collectSettings`、`onSettingsApplied`
- 对外：`bind`、`refreshRoleMatrix`、`refreshAdvice`、`applyAdvice`、`applySpecialAdvice`
- 负责：
  - 最新方案与模型搭配卡片渲染
  - 专用模型状态与角色矩阵
  - 角色文件哈希、加载自检
  - 搭配建议请求与渲染
  - “填入设置”“填入推荐路由”的控件映射
- 不负责：
  - 设置对象持久化
  - 模型目录扫描、下载
  - 引擎与 GPU 包探测
  - 应用启动流程

`app.js` 的变化：

- 删除角色与推荐的 12 个渲染/动作函数。
- `fillSettings()` 改为调用 `ModelRoles.refreshRoleMatrix(false)`。
- `refreshModels()` 与设置保存后改为调用 `ModelRoles.refreshAdvice()`。
- 移除 `#btnRoleRefresh`、`#roleMatrix`、`#btnModelAdvice`、`#btnApplyAdvice`、`#btnSpecialAdvice`、`#setModelProfile` 的重复事件绑定，统一由 `ModelRoles.bind()` 接管。
- `EnginePanel` 的角色刷新回调改为转发到 `ModelRoles.refreshRoleMatrix`。
- `init()` 加入 `ModelRoles.bind()`。

`renderer/index.html`：

- 加载顺序为 `model-library.js → model-roles.js → engines.js`，早于 `app.js`。

`test/renderer-modules.test.js`：

- 增加 `createModelRolesPanel` 工厂与接口检查。
- 加入“加载阶段不访问 DOM”的文件清单。

## 行为保持

重构不改变可观察行为：

- 13 个角色单元仍然渲染。
- 11 个角色 × 5 种机器搭配仍然生成 11 张方案卡。
- “最新方案”和“模型搭配”仍然各 11 张卡。
- 推荐评估仍然显示同一套硬件信息和方案。
- “专用模型一键路由”仍然只填控件、不直接保存，提示语不变。
- 未配置角色的提示仍然显示“12 文件就绪 · 1 未配置”。

## 验证

- `node --check`：`app.js`、`model-roles.js` 通过。
- `renderer-modules`：工厂、接口、加载顺序、无 DOM 访问全部通过。
- 结构体检：107 个文件、7 个渲染模块、无循环依赖、无层边界违规、无工具导出异常。
- 审计：273 个 JS 文件、276 个设置字段、UI 收集与 id 引用通过。
- 全量测试：49 个测试脚本通过；IPC 契约 102 个 handler、93 个调用、5 个事件。
- 开发版前台验证：
  - 角色矩阵 13 格；刷新后提示更新时间从 18:00:12 变为 18:00:27。
  - 推荐评估后模型搭配与最新方案各 11 张卡，硬件信息正常。
  - 专用模型路由填入提示正常，`fillSettings()` 后设置完整还原。
  - 运行时异常 0，错误日志 0。

`renderer/app.js` 从 147 KB / 2930 行降到 **130.9 KB / 2624 行**。

## 研究依据

- Divergent Change：同一个类因不同原因反复修改，应找出同一种变化并用 Extract Class 收拢。
  http://ptgmedia.pearsoncmg.com/images/9780201485677/samplepages/0201485672.pdf
- Parnas 1972：模块按隐藏的设计决定划分，不按处理步骤划分。
  https://dl.acm.org/doi/pdf/10.1145/361598.361623
- Ousterhout 深模块：简单接口 + 大量隐藏实现，拆分要降低整体复杂度。
  https://www.web.stanford.edu/~ouster/cgi-bin/aposd2ndEdExtract.pdf
- Fowler 重构定义：重构不改变可观察行为。
  https://martinfowler.com/bliki/DefinitionOfRefactoring.html

## 下一步

- 设置表单仍是 `app.js` 的下一块大热点；先按“字段定义 / 表单渲染 / 保存”切，不能按面板切。
- `index.html` 82 KB，仍包含大量内联结构与样式；后续按页面区块迁到模块模板。
- 严格 CSP 未落地，Monaco AMD 的 `eval/new Function` 仍是阻塞项，不能用 `unsafe-eval` 直接消警告。
