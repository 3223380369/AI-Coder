import os, sys, threading, time, urllib.request

def dl(url, out, nthreads=6):
    tmp = out + ".part"
    req = urllib.request.Request(url, method="HEAD")
    with urllib.request.urlopen(req, timeout=20) as r:
        size = int(r.headers.get("Content-Length") or 0)
    if size == 0:
        raise SystemExit("no content-length")
    if os.path.exists(out) and os.path.getsize(out) == size:
        print("exists", out); return
    seg = size // nthreads
    got = [0] * nthreads
    f = open(tmp, "wb")
    f.truncate(size)

    def work(i):
        start = i * seg
        end = size - 1 if i == nthreads - 1 else (i + 1) * seg - 1
        req = urllib.request.Request(url)
        req.add_header("Range", "bytes=%d-%d" % (start, end))
        tries = 0
        while start <= end:
            try:
                with urllib.request.urlopen(req, timeout=30) as r, open(tmp, "r+b") as fh:
                    fh.seek(start)
                    pos = start
                    while pos <= end:
                        chunk = r.read(65536)
                        if not chunk:
                            break
                        fh.write(chunk)
                        pos += len(chunk)
                        got[i] = pos - start
                if pos <= end:
                    start = pos
                    req = urllib.request.Request(url)
                    req.add_header("Range", "bytes=%d-%d" % (start, end))
                else:
                    break
            except Exception as e:
                tries += 1
                if tries > 8:
                    print("give up seg", i, e); return
                time.sleep(2)
                req = urllib.request.Request(url)
                req.add_header("Range", "bytes=%d-%d" % (start, end))

    ths = [threading.Thread(target=work, args=(i,)) for i in range(nthreads)]
    [t.start() for t in ths]
    while any(t.is_alive() for t in ths):
        time.sleep(5)
        tot = sum(got)
        print("%.0f%% %.2f MB/s" % (tot * 100.0 / size, tot / 5.0 / 1048576), flush=True)
        for i in range(nthreads):
            got[i] = 0
    [t.join() for t in ths]
    f.close()
    if os.path.getsize(tmp) != size:
        raise SystemExit("size mismatch %d != %d" % (os.path.getsize(tmp), size))
    os.replace(tmp, out)
    print("done", out, os.path.getsize(out))

if __name__ == "__main__":
    dl(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 6)
