import zipfile

p = r"D:\codeagent\build\out\AI-Coder-debug.apk"
z = zipfile.ZipFile(p)
data = b""
for n in z.namelist():
    if n.endswith(".dex"):
        data += z.read(n)
print("dex bytes:", len(data))
tests = [
    "<<KB: ",
    "<<MEM: ",
    "<<TOOLS: ",
    "查本地知识库",
    "查长期记忆",
    "取完整写法",
    "配额",
    "[知识库] 注入",
    "[记忆] 注入",
]
for s in tests:
    b = s.encode("utf-8")
    print(repr(s), "->", data.count(b))
