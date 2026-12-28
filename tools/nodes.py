import re, sys, io
p = sys.argv[1]
d = io.open(p, encoding="utf-8").read()
for m in re.finditer(r'<node[^>]*/>', d):
    s = m.group(0)
    cls = re.search(r'class="([^"]*)"', s)
    txt = re.search(r'text="([^"]*)"', s)
    bd = re.search(r'bounds="([^"]*)"', s)
    cls = cls.group(1) if cls else "?"
    txt = txt.group(1) if txt else ""
    bd = bd.group(1) if bd else ""
    if cls.endswith("EditText") or "问我" in txt or "发送" in txt or "发送" in s:
        print(cls, "|", txt[:40], "|", bd)
