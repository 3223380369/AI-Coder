import re
src = r"D:\codeagent\build\orc\unzip\assets\app.js"
dst = r"D:\codeagent\build\orc\app.pretty.js"
t = open(src, encoding='utf-8').read()
out = []
for ch in t:
    out.append(ch)
    if ch in ';{}':
        out.append('\n')
        if ch == '}':
            out.append('\n')
res = ''.join(out)
res = re.sub(r'\n{3,}', '\n\n', res)
open(dst, 'w', encoding='utf-8').write(res)
print("lines", len(res.split('\n')))
