import zipfile,sys
p=r"D:\codeagent\build\out\AI-Coder-debug.apk"
z=zipfile.ZipFile(p)
for i in z.infolist():
    print("%-45s %10d -> %8d  %s" % (i.filename, i.file_size, i.compress_size, i.compress_type))
