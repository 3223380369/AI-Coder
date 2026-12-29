# -*- coding: utf-8 -*-
import re, sys
p = sys.argv[1]
t = open(p, encoding="utf-8").read()
for m in re.finditer(r'<node[^>]*>', t):
    s = m.group(0)
    txt = re.search(r'text="([^"]*)"', s)
    desc = re.search(r'content-desc="([^"]*)"', s)
    b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', s)
    if not b:
        continue
    x1, y1, x2, y2 = map(int, b.groups())
    label = (txt.group(1) if txt else "") or (desc.group(1) if desc else "")
    if not label:
        continue
    print(f"{label[:40]:42s} center=({(x1+x2)//2},{(y1+y2)//2})  box=({x1},{y1},{x2},{y2})")
