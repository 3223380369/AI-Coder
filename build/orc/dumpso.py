# -*- coding: utf-8 -*-
import re, sys

def dump(path, out, minlen=5):
    data = open(path, 'rb').read()
    pat = re.compile(rb'[\x20-\x7e]{%d,}' % minlen)
    seen = set()
    res = []
    for m in pat.finditer(data):
        try:
            s = m.group().decode('ascii')
        except Exception:
            continue
        if s in seen:
            continue
        seen.add(s)
        res.append(s)
    open(out, 'w', encoding='utf-8').write('\n'.join(res))
    print(out, len(res))

dump(r"D:\codeagent\build\orc\unzip\lib\arm64-v8a\libbmoecli.so", r"D:\codeagent\build\orc\str-bmoe.txt")
dump(r"D:\codeagent\build\orc\unzip\lib\arm64-v8a\libggml-hexagon.so", r"D:\codeagent\build\orc\str-hexagon.txt")
dump(r"D:\codeagent\build\orc\unzip\lib\arm64-v8a\libllama-server-impl.so", r"D:\codeagent\build\orc\str-server.txt")
