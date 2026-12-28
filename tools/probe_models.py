import urllib.request

urls = [
    "https://hf-mirror.com/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
    "https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
    "https://modelscope.cn/models/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/master/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
    "https://hf-mirror.com/Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/main/qwen2.5-coder-3b-instruct-q4_k_m.gguf",
    "https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
]

for u in urls:
    try:
        req = urllib.request.Request(u, headers={"User-Agent": "Wget/1.21", "Range": "bytes=0-1023"})
        r = urllib.request.urlopen(req, timeout=30)
        cr = r.headers.get("Content-Range") or r.headers.get("Content-Length")
        print("OK", r.status, cr, u[:100])
        r.close()
    except Exception as e:
        print("ERR", type(e).__name__, str(e)[:80], u[:100])