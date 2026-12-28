import struct, sys

FMT = {0: "<B", 1: "<b", 2: "<H", 3: "<h", 4: "<I", 5: "<i", 6: "<f",
       7: "<?", 10: "<Q", 11: "<q", 12: "<d"}


def rd(f, fmt):
    n = struct.calcsize(fmt)
    b = f.read(n)
    if len(b) < n:
        raise EOFError
    return struct.unpack(fmt, b)[0]


def rstr(f):
    n = rd(f, "<Q")
    if n > 10_000_000:
        raise ValueError("bad string len %d" % n)
    return f.read(n).decode("utf-8", "replace")


def read_val(f, t):
    if t == 8:
        return rstr(f)
    if t == 9:
        et = rd(f, "<I")
        n = rd(f, "<Q")
        if n > 5_000_000:
            raise ValueError("bad array len %d" % n)
        return [read_val(f, et) for _ in range(n)]
    return rd(f, FMT[t])


KEYS = ("architecture", "block_count", "head_count", "key_length", "value_length",
        "sliding_window", "recurrent", "full_attention", "nextn", "ssm.",
        "shortconv", "shared_kv", "context_length", "embedding_length",
        "feed_forward_length", "vocab_size")


def dump(path):
    f = open(path, "rb")
    f.read(4)
    ver = rd(f, "<I")
    nt = rd(f, "<Q")
    nkv = rd(f, "<Q")
    print("==", path.split("\\")[-1], "ver", ver, "kv", nkv, "tensors", nt)
    for _ in range(nkv):
        k = rstr(f)
        t = rd(f, "<I")
        v = read_val(f, t)
        if any(s in k for s in KEYS):
            if isinstance(v, list) and len(v) > 10:
                print("  ", k, "len", len(v), "head", v[:10])
            else:
                print("  ", k, "=", v)
    f.close()


for p in sys.argv[1:]:
    try:
        dump(p)
    except Exception as e:
        print("ERR", p, type(e).__name__, e)
