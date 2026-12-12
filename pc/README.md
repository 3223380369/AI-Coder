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

## 打包

```powershell
npx electron-builder --win portable --config.electronDist=node_modules/electron/dist
```

产物在 `dist/`，不要提交 `node_modules/`、`dist/`、`runtime/` 与本机调试截图。
