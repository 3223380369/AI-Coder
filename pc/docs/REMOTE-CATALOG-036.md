# 0.3.6 远程模型目录验收

## 结论

远程目录机制已真实落地，并做了前台验证，不是只写模块：

- 内置快照 + 远程 JSON + 本地缓存 + 1 小时 TTL + 超时回退。
- 远程条目校验 `id` 唯一、文件名 `.gguf`、真实字节数、64 位 SHA256、http/https 绝对 URL；非法整包拒绝。
- 模型库页有远程地址、缓存时长、刷新目录、来源状态。
- 远程新增包已进入下载按钮链路，下载仍走大小 + SHA256 校验，不再只认 4 个静态包。
- 验证使用本地 HTTP 服务返回的测试目录，不依赖外网；测试后已删除缓存和测试地址，当前设置恢复为空。

## 真实前台证据

1. 启动 `0.3.6` 便携包，底部显示 `v0.3.6`。
2. 模型库设置远程地址 `http://127.0.0.1:18777/catalog.json`，点“刷新目录”：
   - 状态变为 `来源：远程目录 · 13:36:39 · 19793da74240f77f`。
   - 出现第 5 张卡 `Remote Demo Q4（远程目录验收）`，显示 `112.6 MB · SHA256`。
   - `settings.json` 读回 `modelCatalogUrl` 与 `modelCatalogTtlSec=3600`。
   - 缓存真实落盘 `model-catalog-cache.json`，内容 1 个包，786 字节。
3. 关闭并重启应用，再打开模型库：
   - 状态变为 `来源：本地缓存 · 13:26:25 · 19793da74240f77f`。
   - 远程测试卡仍在，说明 TTL 内没有重新联网。
4. 停止 HTTP 服务后点“刷新目录”：
   - 状态变为 `来源：过期缓存回退 · 13:36:39 · 19793da74240f77f · 远程目录不可达或连接超时`。
   - 旧缓存卡片仍保留，应用没有清空目录、没有崩溃。
5. 清除远程地址并点“刷新目录”：
   - 状态恢复 `来源：内置快照 · 4a77415a1d3e61cb`。
   - 测试地址已从 `settings.json` 清除，测试缓存已删除。

## 截图

- 最终包远程成功：`C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\最终验收-036-remote\0.3.6-最终包-远程目录.png`，838,898 字节。
- 远程失败回退：`C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\最终验收-036-remote\0.3.6-远程失败回退.png`，832,561 字节。
- 本地缓存回读：`C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\最终验收-036-remote\0.3.6-远程目录-本地缓存.png`，841,477 字节。

## 包与测试

- 包：`D:\codeagent\pc\dist\AI码匠-0.3.6-win-x64.exe`
- 大小：339,136,040 字节
- SHA256：`AE48059EF1D6815BF4EFA9F4DA6AAB6C4A1CCD9F82B940B9F93F39A5829A8DA7`
- 全量测试：`D:\codeagent\pc\tmp\test-036-final.log`，`npm test` 全部通过，包含新增 `model-catalog-remote PASS`。
- 构建日志：`D:\codeagent\pc\tmp\build-036-final.log`。

## 仍待补

- 模型库 UI 还没有“只渲染当前筛选结果”的分页；远程目录最多 500 个包，当前会全部渲染。
- 默认远程地址留空，没有伪造公开服务器；需要用户填自己的目录地址，内置快照始终可用。
- 0.3.6 没有改 `core/model-advisor.js` 里模型方案页旧的 `/resolve/main` 链接；这仍是 0.3.7 候选缺陷。
