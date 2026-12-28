import os, sys, threading, urllib.request, time

HOST = "https://modelscope.cn/models/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/master/"
OUTDIR = r"D:\codeagent\dl\vl"
FILES = [
    ("mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf", 844757728),
    ("Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf", 1929901056),
]
PARTS = 6


def fetch(url, start, end, path, prog, idx):
    req = urllib.request.Request(url, headers={"Range": "bytes=%d-%d" % (start, end)})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r, open(path, "wb") as f:
                while True:
                    b = r.read(262144)
                    if not b:
                        break
                    f.write(b)
                    prog[idx] += len(b)
            return True
        except Exception as e:
            print("retry", idx, e, flush=True)
            time.sleep(2)
    return False


def download(name, total):
    url = HOST + name
    out = os.path.join(OUTDIR, name)
    if os.path.exists(out) and os.path.getsize(out) == total:
        print("skip", name, flush=True)
        return
    chunk = total // PARTS + 1
    parts, prog = [], [0] * PARTS
    for i in range(PARTS):
        s = i * chunk
        e = min(total - 1, s + chunk - 1)
        p = out + ".part%d" % i
        parts.append((s, e, p))
    ts = [threading.Thread(target=fetch, args=(url, s, e, p, prog, i))
          for i, (s, e, p) in enumerate(parts)]
    t0 = time.time()
    for t in ts:
        t.start()
    while any(t.is_alive() for t in ts):
        time.sleep(10)
        done = sum(os.path.getsize(p) if os.path.exists(p) else 0 for _, _, p in parts)
        print("%s %.0f%% %.2f MB/s" % (name[:24], done * 100.0 / total,
                                       done / 1e6 / max(1, time.time() - t0)), flush=True)
    with open(out, "wb") as f:
        for _, _, p in parts:
            with open(p, "rb") as g:
                while True:
                    b = g.read(1048576)
                    if not b:
                        break
                    f.write(b)
            os.remove(p)
    print("done", name, os.path.getsize(out), flush=True)


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    for n, s in FILES:
        if which in ("all", n):
            download(n, s)
