import zipfile,os
src=r"D:\codeagent\proj"
out=r"C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\AI码匠-源码.zip"
with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
    for root,dirs,files in os.walk(src):
        for f in files:
            if f.endswith(".class"): continue
            p=os.path.join(root,f)
            z.write(p, os.path.relpath(p, src))
print(out, os.path.getsize(out))
