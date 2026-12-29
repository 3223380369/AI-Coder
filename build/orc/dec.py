# -*- coding: utf-8 -*-
import os, sys, traceback
from androguard.core.dex import DEX
from androguard.decompiler.decompiler import DecompilerDAD

src = r"D:\codeagent\build\orc\unzip\classes.dex"
out = r"D:\codeagent\build\orc\src"
os.makedirs(out, exist_ok=True)

d = DEX(open(src, 'rb').read())
d.set_decompiler(DecompilerDAD(d, None))
classes = list(d.get_classes())
print("classes:", len(classes))
ok = 0
fail = 0
for c in classes:
    name = c.get_name()
    if name.startswith('['):
        continue
    path = os.path.join(out, name[1:].replace('/', os.sep) + ".java")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    try:
        src_txt = c.get_source()
        if not src_txt:
            src_txt = "// EMPTY: " + name
        open(path, 'w', encoding='utf-8').write(src_txt)
        ok += 1
    except Exception as e:
        fail += 1
        open(path, 'w', encoding='utf-8').write("// FAIL " + name + "\n// " + repr(e))
print("ok", ok, "fail", fail)
