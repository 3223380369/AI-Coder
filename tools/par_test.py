import json, time, threading, urllib.request

URL = "http://127.0.0.1:18080/api/generate"
res = {}
lock = threading.Lock()

def one(tag, prompt):
    body = json.dumps({"model": "Qwen3.5-0.8B-Q4_K_M", "prompt": prompt, "stream": False}).encode()
    req = urllib.request.Request(URL, data=body, headers={"Content-Type": "application/json"})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            data = r.read().decode("utf-8", "replace")
        txt = ""
        try:
            txt = json.loads(data).get("response", "")[:60]
        except Exception:
            txt = data[:60]
        with lock:
            res[tag] = {"ok": True, "sec": round(time.time() - t0, 1), "head": txt.replace("\n", " ")}
    except Exception as e:
        with lock:
            res[tag] = {"ok": False, "sec": round(time.time() - t0, 1), "err": str(e)[:120]}

ts = [
    threading.Thread(target=one, args=("A", "用一句话说明什么是缓存")),
    threading.Thread(target=one, args=("B", "用一句话说明什么是线程")),
]
t0 = time.time()
for t in ts: t.start()
for t in ts: t.join()
print("总耗时", round(time.time() - t0, 1), "秒")
for k in ("A", "B"):
    print(k, res.get(k))
