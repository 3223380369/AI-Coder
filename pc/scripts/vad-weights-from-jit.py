#!/usr/bin/env python3
"""从官方 Silero VAD v6.2 的 TorchScript 文件直接导出 audio.cpp 需要的 safetensors。

与 runtime/audio/tools/gguf/silero_vad_weights_prepare.py 的目标一致，但不需要安装
torch：TorchScript 文件本身就是一个 zip，里面是 data.pkl 加若干原始存储块，按
pickle 结构自己还原张量即可。

用法：
    py -3 scripts/vad-weights-from-jit.py --jit D:/codeagent/dl/vad/silero_vad.jit \
        --output runtime/audio/assets/framework/models/silero_vad/silero_vad_16k.safetensors
"""

from __future__ import annotations

import argparse
import hashlib
import json
import pickle
import struct
import sys
import types
import zipfile
from pathlib import Path

import numpy as np

OUTPUT_SHA256 = "D7FB67A5B4DE0414A0178270EE81439B9E3067C883C304AA758C247D50FFD79D"

# audio.cpp 里的参数名 -> TorchScript 模型中的属性路径
TENSORS = {
    "stft_conv.weight": "_model.stft.forward_basis_buffer",
    "conv1.weight": "_model.encoder.0.reparam_conv.weight",
    "conv1.bias": "_model.encoder.0.reparam_conv.bias",
    "conv2.weight": "_model.encoder.1.reparam_conv.weight",
    "conv2.bias": "_model.encoder.1.reparam_conv.bias",
    "conv3.weight": "_model.encoder.2.reparam_conv.weight",
    "conv3.bias": "_model.encoder.2.reparam_conv.bias",
    "conv4.weight": "_model.encoder.3.reparam_conv.weight",
    "conv4.bias": "_model.encoder.3.reparam_conv.bias",
    "lstm_cell.weight_ih": "_model.decoder.rnn.weight_ih",
    "lstm_cell.weight_hh": "_model.decoder.rnn.weight_hh",
    "lstm_cell.bias_ih": "_model.decoder.rnn.bias_ih",
    "lstm_cell.bias_hh": "_model.decoder.rnn.bias_hh",
    "final_conv.weight": "_model.decoder.decoder.2.weight",
    "final_conv.bias": "_model.decoder.decoder.2.bias",
}

SHAPES = {
    "stft_conv.weight": (258, 1, 256),
    "conv1.weight": (128, 129, 3),
    "conv1.bias": (128,),
    "conv2.weight": (64, 128, 3),
    "conv2.bias": (64,),
    "conv3.weight": (64, 64, 3),
    "conv3.bias": (64,),
    "conv4.weight": (128, 64, 3),
    "conv4.bias": (128,),
    "lstm_cell.weight_ih": (512, 128),
    "lstm_cell.weight_hh": (512, 128),
    "lstm_cell.bias_ih": (512,),
    "lstm_cell.bias_hh": (512,),
    "final_conv.weight": (1, 128, 1),
    "final_conv.bias": (1,),
}


class Storage:
    """pickle 持久化对象里的一条原始存储块。"""

    def __init__(self, key: str, raw: bytes):
        self.key = key
        self.raw = raw
        self.array = np.frombuffer(raw, dtype="<f4")


class Tensor:
    """轻量张量包装，只保留还原视图需要的信息。"""

    __slots__ = ("storage", "offset", "size", "stride")

    def __init__(self, storage, offset, size, stride):
        self.storage = storage
        self.offset = offset
        self.size = tuple(size)
        self.stride = tuple(stride)

    def numpy(self) -> np.ndarray:
        base = self.storage.array[self.offset:]
        byte_strides = tuple(s * 4 for s in self.stride)
        view = np.lib.stride_tricks.as_strided(base, shape=self.size, strides=byte_strides)
        return np.ascontiguousarray(view, dtype=np.float32)


def build_stub_modules() -> None:
    """pickle 还原时会 import torch 的名字，这里用空壳替代，避免安装 torch。"""

    def make_module(name: str, attrs: dict) -> types.ModuleType:
        mod = types.ModuleType(name)
        for key, value in attrs.items():
            setattr(mod, key, value)
        sys.modules[name] = mod
        return mod

    def rebuild_tensor_v2(storage, storage_offset, size, stride, requires_grad, hooks, metadata=None):
        return Tensor(storage, int(storage_offset), size, stride)

    def rebuild_parameter(data, requires_grad=False, hooks=None, metadata=None):
        return data

    torch = make_module("torch", {})
    utils = make_module("torch._utils", {
        "_rebuild_tensor_v2": rebuild_tensor_v2,
        "_rebuild_parameter": rebuild_parameter,
    })
    torch._utils = utils
    storage_mod = make_module("torch.storage", {"_load_from_bytes": lambda b: b})
    torch.storage = storage_mod
    jit = make_module("torch.jit", {})
    pickle_mod = make_module("torch.jit._pickle", {"build_intlist": lambda values: list(values)})
    jit._pickle = pickle_mod
    torch.jit = jit
    # 各种 Storage 类型占位；真正的字节内容由 persistent_load 提供。
    for name in ("FloatStorage", "DoubleStorage", "LongStorage", "HalfStorage", "BFloat16Storage", "ByteStorage"):
        setattr(torch, name, type(name, (), {}))
        setattr(storage_mod, name, getattr(torch, name))


class TSUnpickler(pickle.Unpickler):
    def __init__(self, fileobj, archive: zipfile.ZipFile, prefix: str):
        super().__init__(fileobj)
        self.archive = archive
        self.prefix = prefix
        self.storages: dict[str, Storage] = {}

    def find_class(self, module, name):
        # 已注册在空壳模块里的对象优先用它自己的实现（例如 build_intlist）。
        mod = sys.modules.get(module)
        if mod is not None and hasattr(mod, name):
            return getattr(mod, name)
        if module in sys.modules and "." in module and module.split(".")[0] == "torch" and name.startswith("_"):
            return lambda *a, **k: a[0] if a else None
        # TorchScript 会用到 torch._utils 之类的内部类；未注册的一律返回空壳类。
        if (module, name) in {("torch._utils", "_rebuild_tensor_v2"), ("torch._utils", "_rebuild_parameter")}:
            return getattr(sys.modules[module], name)
        if module.startswith("torch") or module.startswith("__torch__"):
            return type(name, (), {})
        return super().find_class(module, name)

    def persistent_load(self, pid):
        # 形如 ('storage', FloatStorage, '0', 'cpu', 66048)
        if isinstance(pid, tuple) and pid and pid[0] == "storage":
            key = str(pid[2])
            raw = self.archive.read(f"{self.prefix}data/{key}")
            storage = Storage(key, raw)
            self.storages[key] = storage
            return storage
        raise pickle.UnpicklingError(f"unsupported persistent id: {pid!r}")


def collect_tensors(root, path: str = "", out: dict | None = None, depth: int = 0) -> dict:
    """遍历还原出来的对象图，把张量按属性路径收集起来。"""

    if out is None:
        out = {}
    if depth > 24:
        return out
    if isinstance(root, Tensor):
        out[path] = root
        return out
    if isinstance(root, dict):
        for key, value in root.items():
            collect_tensors(value, f"{path}.{key}" if path else str(key), out, depth + 1)
        return out
    if isinstance(root, (list, tuple)):
        for index, value in enumerate(root):
            collect_tensors(value, f"{path}.{index}" if path else str(index), out, depth + 1)
        return out
    state = getattr(root, "__dict__", None)
    if isinstance(state, dict):
        for key, value in state.items():
            collect_tensors(value, f"{path}.{key}" if path else str(key), out, depth + 1)
    return out


def write_safetensors(path: Path, tensors: dict[str, np.ndarray]) -> None:
    header = {}
    blobs = []
    offset = 0
    # safetensors 官方实现按（dtype 降序, 名称升序）排布张量；同 dtype 时即名称升序。
    # 保持同样顺序才能得到与官方固定值一致的整文件 SHA256。
    for name in sorted(tensors):
        array = tensors[name]
        data = np.ascontiguousarray(array, dtype="<f4").tobytes()
        header[name] = {"dtype": "F32", "shape": list(array.shape), "data_offsets": [offset, offset + len(data)]}
        offset += len(data)
        blobs.append(data)
    raw_header = json.dumps(header, separators=(",", ":")).encode("utf-8")
    pad = (-len(raw_header)) % 8
    raw_header += b" " * pad
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        handle.write(struct.pack("<Q", len(raw_header)))
        handle.write(raw_header)
        for blob in blobs:
            handle.write(blob)


def main() -> int:
    parser = argparse.ArgumentParser(description="从 Silero VAD TorchScript 导出 safetensors")
    parser.add_argument("--jit", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    build_stub_modules()
    with zipfile.ZipFile(args.jit) as archive:
        prefix = next(n for n in archive.namelist() if n.endswith("data.pkl"))
        with archive.open(prefix) as handle:
            unpickler = TSUnpickler(handle, archive, prefix[: -len("data.pkl")])
            root = unpickler.load()
        found = collect_tensors(root)

    tensors = {}
    for name, path in TENSORS.items():
        # 路径可能带前缀类名，取后缀匹配
        match = next((v for k, v in found.items() if k == path or k.endswith("." + path)), None)
        if match is None:
            print(f"缺少张量 {name} <- {path}", file=sys.stderr)
            return 2
        array = match.numpy()
        if tuple(array.shape) != SHAPES[name]:
            print(f"{name} 形状 {array.shape}，期望 {SHAPES[name]}", file=sys.stderr)
            return 2
        tensors[name] = array

    write_safetensors(args.output, tensors)
    digest = hashlib.sha256(args.output.read_bytes()).hexdigest().upper()
    size = args.output.stat().st_size
    print(f"{args.output}  {size} 字节  SHA256 {digest}")
    if digest != OUTPUT_SHA256:
        print(f"警告：SHA256 与固定值 {OUTPUT_SHA256} 不一致", file=sys.stderr)
        return 3
    print("校验一致")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
