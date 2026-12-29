# -*- coding: utf-8 -*-
import re, sys, os

def dump(path, out):
    data = open(path, 'rb').read()
    # 提取连续 ASCII 可打印序列
    pat = re.compile(rb'[\x20-\x7e]{4,}')
    res = []
    for m in pat.finditer(data):
        try:
            s = m.group().decode('ascii')
        except Exception:
            continue
        res.append(s)
    open(out, 'w', encoding='utf-8').write('\n'.join(res))
    print(path, "->", len(res), "strings")

dump(r"D:\codeagent\build\orc\unzip\classes.dex", r"D:\codeagent\build\orc\str-dex.txt")
