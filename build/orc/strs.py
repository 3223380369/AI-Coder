# -*- coding: utf-8 -*-
import re, sys
from androguard.core.dex import DEX

src = r"D:\codeagent\build\orc\unzip\classes.dex"
d = DEX(open(src, 'rb').read())
strs = []
for s in d.get_strings():
    try:
        v = s.get()
    except Exception:
        continue
    if isinstance(v, str):
        strs.append(v)
print("总字符串:", len(strs))

cli = sorted(set(s for s in strs if s.startswith('--') or s.startswith('-') and len(s) < 40 and s[1:2].isalpha()))
print("\n=== 形似命令行的字符串 ===")
for s in cli:
    print(repr(s))
