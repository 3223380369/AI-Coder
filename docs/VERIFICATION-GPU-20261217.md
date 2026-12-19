# GPU 实测记录（2026-12-17）

## 1. 环境

- 显卡：NVIDIA GeForce GT 1010，2048MiB 显存
- 后端：Vulkan，`runtime\packs\vulkan-b13412\llama`
- 驱动：Vulkan 设备可见，`llama-server --list-devices` 返回 `Vulkan0: NVIDIA GeForce GT 1010`
- 测试模型：`D:\codeagent\dl\Qwen3.5-0.8B-Q4_K_M.gguf`，497.39 MiB，752.39M 参数
- 测试工具：`llama-bench.exe`，build 4fd791031 (13412)

## 2. 0.8B 全量卸载对比

命令：

```text
llama-bench.exe -m D:\codeagent\dl\Qwen3.5-0.8B-Q4_K_M.gguf -ngl 99 -p 128 -n 32 -r 3
llama-bench.exe -m D:\codeagent\dl\Qwen3.5-0.8B-Q4_K_M.gguf -ngl 0 -p 128 -n 32 -r 3
```

| 后端 | ngl | 预填 128 token | 生成 32 token |
| --- | ---: | ---: | ---: |
| Vulkan | 99 | 296.68 ± 3.59 t/s | 34.41 ± 0.25 t/s |
| CPU | 0 | 179.51 ± 1.57 t/s | 35.00 ± 0.62 t/s |

结论：

- 模型确实跑到 Vulkan 后端，不是“检测到 GPU 但实际用 CPU”。
- 预填速度提升约 65%；生成速度基本持平，因为 0.8B 太小，瓶颈在显存带宽和调度开销。
- 这个结果符合“小模型主要验证链路，不能代表大模型收益”的预期。

## 3. 4B 当前模型部分卸载对比

模型：`Qwen3.5-4B.Q8_0.gguf`，4.16GiB。

| 后端 | ngl | 预填 64 token | 生成 16 token |
| --- | ---: | ---: | ---: |
| Vulkan | 0 | 22.58 t/s | 4.29 t/s |
| Vulkan | 8 | 25.90 t/s | 4.65 t/s |

结论：

- 2GB 显存只能装 8 层左右；部分卸载仍有约 8% 生成提升、15% 预填提升。
- 应用日志里 4B 实际以 8 层加载，输出约 4 tok/s，与此吻合。
- 层数由 `autoGpuLayers()` 按剩余显存和模型大小动态算，没有写死 8 层；换大显存机器会自动增加。

## 4. 已验证与未完成

已验证：

- Vulkan 运行时能被应用识别并设为当前引擎。
- 超小模型全量卸载、当前 4B 模型部分卸载都能真实出词。
- 小模型下载走手机 USB 网络，约 35MB/s。

未完成：

- CUDA / ROCm / Metal 包未在本机验证（硬件不支持）。
- 大显存机器上的高比例卸载未实测，只保留动态算法和目标机矩阵。

## 5. 复现命令

```text
cd D:\codeagent\pc\runtime\packs\vulkan-b13412\llama
.\llama-bench.exe -m D:\codeagent\dl\Qwen3.5-0.8B-Q4_K_M.gguf -ngl 99 -p 128 -n 32 -r 3
.\llama-bench.exe -m D:\codeagent\dl\Qwen3.5-0.8B-Q4_K_M.gguf -ngl 0 -p 128 -n 32 -r 3
```

原始输出：`tmp\bench-gpu-ngl99.txt`、`tmp\bench-cpu-ngl0.txt`、`tmp\bench-4b-cpu.txt`、`tmp\bench-4b-gpu8.txt`。
