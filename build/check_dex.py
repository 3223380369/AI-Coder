import zipfile
z = zipfile.ZipFile(r"D:\codeagent\build\out\AI-Coder-debug.apk")
blob = b""
for n in z.namelist():
    if n.startswith("classes") and n.endswith(".dex"):
        blob += z.read(n)
for key in [b"Qwen3.5-9B-UD-Q4_K_XL", b"mmproj-Qwen3.5-9B-F16", b"bge-m3-Q8_0", b"sd_xl_turbo_1.0", b"modelFamily"]:
    print(("HIT " if key in blob else "MISS ") + key.decode())
print("dex bytes", len(blob))
