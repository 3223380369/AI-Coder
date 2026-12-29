import zipfile
z = zipfile.ZipFile(r"D:\codeagent\build\out\AI-Coder-debug.apk")
blob = b""
for n in z.namelist():
    if n.startswith("classes") and n.endswith(".dex"):
        blob += z.read(n)
for key in [b"SUBAGENT", b"ToolSubAgent", b"scanVisionMmproj", b"sub_vision_mmproj_path"]:
    print(("HIT " if key in blob else "MISS ") + key.decode())
