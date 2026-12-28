import sys, os, time, urllib.request

url = sys.argv[1]
out = sys.argv[2]
tries = int(sys.argv[3]) if len(sys.argv) > 3 else 4

expect = os.path.getsize(out) if os.path.exists(out) else 0
for i in range(tries):
    try:
        req = urllib.request.Request(url, headers={
            "User-Agent": "Wget/1.21",
            "Accept": "*/*",
        })
        with urllib.request.urlopen(req, timeout=60) as r:
            total = int(r.headers.get("Content-Length") or 0)
            mode = "ab" if expect and total and expect < total else "wb"
            if mode == "wb":
                expect = 0
            done = expect
            with open(out, mode) as f:
                while True:
                    chunk = r.read(262144)
                    if not chunk:
                        break
                    f.write(chunk)
                    done += len(chunk)
                    if total:
                        sys.stdout.write("\r%d%% %d/%d MB" % (done * 100 / total, done // 1048576, total // 1048576))
                        sys.stdout.flush()
        size = os.path.getsize(out)
        if total and size < total:
            raise Exception("short file %d/%d" % (size, total))
        print("\nOK %s %.1f MB" % (out, size / 1048576.0))
        break
    except Exception as e:
        print("\nattempt %d failed: %s" % (i + 1, e))
        expect = os.path.getsize(out) if os.path.exists(out) else 0
        time.sleep(2)
else:
    print("FAILED")
    sys.exit(1)