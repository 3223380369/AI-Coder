#!/usr/bin/env python3
"""断点续传下载器：只接受 206，绝不在续传时截断已有文件。"""
import os
import sys
import time
import urllib.request

URL = sys.argv[1]
OUT = sys.argv[2]
EXPECTED = int(sys.argv[3]) if len(sys.argv) > 3 else 0
PART = OUT + ".part"
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


for attempt in range(1000):
    size = os.path.getsize(PART) if os.path.exists(PART) else 0
    if EXPECTED and size >= EXPECTED:
        break
    req = urllib.request.Request(URL, headers={"User-Agent": "AI-Coder/0.3.12"})
    if size:
        req.add_header("Range", "bytes=%d-" % size)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            code = r.getcode()
            if size and code == 200:
                raise RuntimeError("服务器忽略 Range，拒绝覆盖已有 %d 字节" % size)
            if size and code != 206:
                raise RuntimeError("意外状态码 %s" % code)
            total = r.headers.get("Content-Length")
            log("start", "status", code, "have", size, "chunk", total)
            mode = "ab" if size else "wb"
            last = size
            with open(PART, mode) as f:
                while True:
                    data = r.read(1024 * 256)
                    if not data:
                        break
                    f.write(data)
                    size += len(data)
                    if size - last >= 8 * 1024 * 1024:
                        log("progress", "%.1f MB" % (size / 1048576), "%.0f%%" % ((size / EXPECTED * 100) if EXPECTED else 0))
                        last = size
        log("attempt done", size)
    except Exception as exc:
        log("retry", attempt, repr(exc))
        time.sleep(5)
        continue

size = os.path.getsize(PART) if os.path.exists(PART) else 0
if EXPECTED and size < EXPECTED:
    log("INCOMPLETE", size, "/", EXPECTED)
    sys.exit(2)
os.replace(PART, OUT)
log("DONE", os.path.getsize(OUT))
