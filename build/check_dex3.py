import zipfile
z = zipfile.ZipFile(r"D:\codeagent\build\out\AI-Coder-debug.apk")
blob = b""
for n in z.namelist():
    if n.startswith("classes") and n.endswith(".dex"):
        blob += z.read(n)
keys = [
    b"LFM3-Omni-2B-Q4_K_M",
    b"mmproj-LFM3-Omni-2B-Q8_0",
    b"gemma-4-E2B-it-Q4_0",
    b"mmproj-gemma-4-E2B-it-Q8_0",
    b"ggml-large-v3-turbo-q5_0",
    b"Qwen3-Embedding-0.6B-Q8_0",
    b"embed_model_path",
    b"\xe8\xae\xbe\xe4\xb8\xba\xe5\x90\x91\xe9\x87\x8f",
    b"LiquidAI/LFM3-Omni-2B-GGUF",
]
for k in keys:
    print(("HIT  " if k in blob else "MISS ") + k.decode("utf-8", "replace"))
print("dex bytes", len(blob))
