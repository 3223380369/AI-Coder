# -*- coding: utf-8 -*-
import os, glob

OLD = r"D:\codeagent\build\old013_classes.txt"
SRC = r"D:\codeagent\proj\java\com\codeagent\local"


def top(classes):
    out = set()
    for c in classes:
        t = c.strip()
        if t.startswith('L') and ';' in t:
            t = t[1:t.index(';')]
        name = t.split('/')[-1]
        if '$' in name:
            continue
        out.add(name)
    return out


old = top([l for l in open(OLD, encoding="utf-8") if l.strip()])
cur = set()
for f in glob.glob(os.path.join(SRC, "**", "*.java"), recursive=True):
    cur.add(os.path.basename(f)[:-5])

print("0.1.3 顶层类:", len(old))
print("当前源码顶层类:", len(cur))
print()
gone = sorted(old - cur)
print("=== 0.1.3 有、当前源码没有 ({}) ===".format(len(gone)))
for x in gone:
    print("  ", x)
print()
new = sorted(cur - old)
print("=== 当前有、0.1.3 没有 ({}) ===".format(len(new)))
for x in new:
    print("  ", x)
