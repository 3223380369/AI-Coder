import re, sys, io
p = sys.argv[1]
kw = sys.argv[2:] if len(sys.argv) > 2 else []
d = io.open(p, encoding="utf-8").read()
for m in re.finditer(r'<node[^>]*/>', d):
    s = m.group(0)
    t = re.search(r'text="([^"]*)"', s)
    c = re.search(r'content-desc="([^"]*)"', s)
    b = re.search(r'bounds="([^"]*)"', s)
    t = t.group(1) if t else ""
    c = c.group(1) if c else ""
    b = b.group(1) if b else ""
    label = t or c
    if not label:
        continue
    if kw and not any(k in label for k in kw):
        continue
    print(label[:40], "|", b)
