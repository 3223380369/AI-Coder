import zipfile,re,sys
p=r"C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\AI码匠-v0.1.3.apk"
z=zipfile.ZipFile(p)
data=b""
for n in z.namelist():
    if n.endswith(".dex"): data+=z.read(n)
keys=["知识库命中","本地知识库","记忆注入","研究完成","命中","证据","工具结果","子智能体","Prompt.system"]
for k in keys:
    b=k.encode("utf-8")
    print(k, "->", data.count(b))
print("dex总字节", len(data))
