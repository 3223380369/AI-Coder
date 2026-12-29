# -*- coding: utf-8 -*-
import re

OLD = r"D:\codeagent\build\old013"
NEW = r"D:\codeagent\build\new539"


def load(p):
    return [l.rstrip("\n") for l in open(p, encoding="utf-8") if l.strip()]


oc = load(OLD + "_classes.txt")
nc = load(NEW + "_classes.txt")
ocn = load(OLD + "_cn.txt")
ncn = load(NEW + "_cn.txt")


def simple(s):
    # Lcom/codeagent/local/tool/ToolEdit;  ->  ToolEdit
    t = s.strip()
    if t.startswith('L') and ';' in t:
        t = t[1:t.index(';')]
    return t.split('/')[-1]


osim = {}
for c in oc:
    osim.setdefault(simple(c), c)
nsim = {}
for c in nc:
    nsim.setdefault(simple(c), c)

only_old = sorted(set(osim) - set(nsim))
print("=== 0.1.3 有、0.5.39 没有的类 ({}) ===".format(len(only_old)))
for x in only_old:
    print("  ", x)

print()
print("=== 0.1.3 的类名全貌（前 80） ===")
for c in sorted(osim)[:80]:
    print("  ", c)

# 中文文案对比：只比长度>=4 的，避免把单字噪音算进来
oset = set(x for x in ocn if len(x) >= 4)
nset = set(ncn if False else ncn)
lost = sorted([x for x in oset if x not in set(ncn)])
print()
print("=== 0.1.3 有、0.5.39 里找不到的文案 ({}) ===".format(len(lost)))
for x in lost[:60]:
    print("  ", x)
