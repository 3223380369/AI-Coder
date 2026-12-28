"""通过 HTTP Range 读取 GGUF 头部元数据，拿到层数/KV头/上下文等真实参数。

不做完整下载：只取前若干 MB，解析 metadata KV 段。用于给「这台手机该配哪个模型」
算出真实的 KV 开销，而不是靠猜。
"""
import struct
import sys
import urllib.request

META_BYTES = 192 << 20  # Qwen 系词表大，元数据段可能有几十 MB

WANT = (
    "general.architecture",
    "block_count",
    "context_length",
    "embedding_length",
    "attention.head_count",
    "attention.head_count_kv",
    "attention.key_length",
    "attention.value_length",
    "has_vision_encoder",
    "has_audio_encoder",
    "projector_type",
)

T_U8, T_I8, T_U16, T_I16, T_U32, T_I32, T_F32, T_BOOL, T_STR, T_ARR, T_U64, T_I64, T_F64 = range(13)


def read_bytes(url, start, n):
    """只取前 n 字节。优先用 Range；服务器不认 Range 时也只读到 n 字节就断开。"""
    req = urllib.request.Request(url, headers={"Range": f"bytes={start}-{start + n - 1}"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read(n)


class Cursor:
    def __init__(self, buf):
        self.b = buf
        self.i = 0

    def take(self, n):
        if self.i + n > len(self.b):
            raise EOFError
        v = self.b[self.i:self.i + n]
        self.i += n
        return v

    def u32(self):
        return struct.unpack("<I", self.take(4))[0]

    def u64(self):
        return struct.unpack("<Q", self.take(8))[0]

    def i64(self):
        return struct.unpack("<q", self.take(8))[0]

    def f32(self):
        return struct.unpack("<f", self.take(4))[0]

    def f64(self):
        return struct.unpack("<d", self.take(8))[0]

    def string(self):
        n = self.u64()
        return self.take(n).decode("utf-8", "replace")


def skip_value(c, t):
    if t in (T_U8, T_I8, T_BOOL):
        c.take(1)
    elif t in (T_U16, T_I16):
        c.take(2)
    elif t in (T_U32, T_I32, T_F32):
        c.take(4)
    elif t in (T_U64, T_I64, T_F64):
        c.take(8)
    elif t == T_STR:
        c.string()
    elif t == T_ARR:
        at = c.u32()
        cnt = c.u64()
        for _ in range(cnt):
            skip_value(c, at)
    else:
        raise ValueError(f"unknown type {t}")


def read_value(c, t):
    if t in (T_U8, T_I8, T_BOOL):
        return c.take(1)[0]
    if t in (T_U16, T_I16):
        return struct.unpack("<H", c.take(2))[0]
    if t in (T_U32, T_I32):
        return c.u32()
    if t == T_F32:
        return c.f32()
    if t == T_U64:
        return c.u64()
    if t == T_I64:
        return c.i64()
    if t == T_F64:
        return c.f64()
    if t == T_STR:
        return c.string()
    if t == T_ARR:
        at = c.u32()
        cnt = c.u64()
        for _ in range(cnt):
            skip_value(c, at)
        return f"<array {cnt}>"
    raise ValueError(f"unknown type {t}")


def probe(url, lookahead=META_BYTES):
    buf = read_bytes(url, 0, lookahead)
    c = Cursor(buf)
    if c.take(4) != b"GGUF":
        raise ValueError("not gguf")
    ver = c.u32()
    n_tensors = c.u64()
    n_kv = c.u64()
    found = {}
    for _ in range(n_kv):
        key = c.string()
        vtype = c.u32()
        val = read_value(c, vtype)
        for w in WANT:
            if key.endswith(w):
                found[key] = val
    return ver, n_tensors, found


def kv_bytes_per_token(found):
    arch = found.get("general.architecture", "")
    p = f"{arch}."
    layers = found.get(p + "block_count")
    heads = found.get(p + "attention.head_count")
    kvh = found.get(p + "attention.head_count_kv", heads)
    if isinstance(kvh, list):
        kvh = max(x for x in kvh if isinstance(x, int)) if kvh else heads
    embd = found.get(p + "embedding_length")
    kl = found.get(p + "attention.key_length")
    vl = found.get(p + "attention.value_length")
    if kl is None and heads and embd:
        kl = embd // heads
    if vl is None:
        vl = kl
    if not (isinstance(layers, int) and isinstance(kvh, int) and isinstance(kl, int) and isinstance(vl, int)):
        return None
    return layers * kvh * (kl + vl) * 2  # f16 K/V




def main():
    for url in sys.argv[1:]:
        name = url.rsplit("/", 1)[-1]
        try:
            ver, nt, found = probe(url)
        except Exception as e:  # noqa: BLE001
            print(f"{name}\tERR\t{type(e).__name__}: {e}")
            continue
        arch = found.get("general.architecture", "?")
        p = f"{arch}."
        per = kv_bytes_per_token(found)
        ctx = found.get(p + "context_length")
        per_txt = f"{round(per*32768/1048576,1)}" if isinstance(per, int) else "?"
        print(
            f"{name}\tgguf v{ver}\tarch={arch}\tlayers={found.get(p+'block_count')}"
            f"\thead={found.get(p+'attention.head_count')}\tkvhead={found.get(p+'attention.head_count_kv')}"
            f"\tembd={found.get(p+'embedding_length')}\tctx={ctx}"
            f"\tkv/token={per}\t32k_kv_mb={per_txt}"
        )


if __name__ == "__main__":
    main()
