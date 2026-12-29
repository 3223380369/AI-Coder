# -*- coding: utf-8 -*-
"""解析 dexdump -d 输出，按类汇总：方法签名 + 方法内 const-string 常量。"""
import re, io, os

SRC = r"D:\codeagent\build\orc\dex-dump.txt"
OUT = r"D:\codeagent\build\orc\dex-summary.txt"
OUT_RAW = r"D:\codeagent\build\orc\dex-dawoer-raw.txt"

cls_re = re.compile(r"^Class #\d+\s+-\s*$")
desc_re = re.compile(r"^\s+Class descriptor\s+:\s+'(.+)'\s*$")
super_re = re.compile(r"^\s+Superclass\s+:\s+'(.+)'\s*$")
name_re = re.compile(r"^\s+name\s+:\s+'(.*)'\s*$")
type_re = re.compile(r"^\s+type\s+:\s+'(.*)'\s*$")
mstart_re = re.compile(r"^\s+#\d+\s+:\s+\(in (L[^)]+;)\)\s*$")
cstr_re = re.compile(r"const-string(?:/jumbo)?\s+v\d+,\s*(?://\s*)?'?(.*?)'?\s*$")

classes = []
cur = None
cur_method = None
in_code = False

def flush():
    global cur
    if cur:
        classes.append(cur)
    cur = None

with io.open(SRC, 'r', encoding='utf-8', errors='replace') as f:
    for line in f:
        if cls_re.match(line):
            flush()
            cur = {'desc': None, 'super': None, 'methods': [], 'strings': []}
            continue
        if cur is None:
            continue
        m = desc_re.match(line)
        if m and cur['desc'] is None:
            cur['desc'] = m.group(1)
            continue
        m = super_re.match(line)
        if m and cur['super'] is None:
            cur['super'] = m.group(1)
            continue
        if re.match(r"^\s+(Direct|Virtual) methods\s+-\s*$", line):
            cur['methods'].append('--- ' + line.strip())
            continue
        m = mstart_re.match(line)
        if m:
            cur['methods'].append('NEWMETHOD')
            continue
        m = name_re.match(line)
        if m and cur['methods'] and cur['methods'][-1] == 'NEWMETHOD':
            cur['methods'][-1] = m.group(1)
            continue
        m = type_re.match(line)
        if m and cur['methods']:
            cur['methods'][-1] = cur['methods'][-1] + m.group(1)
            continue
        m = cstr_re.search(line)
        if m:
            s = m.group(1).strip()
            if s and s not in cur['strings'] and not s.startswith('//'):
                cur['strings'].append(s)
flush()

print("classes:", len(classes))

# 只输出 com.dawoer 包 + 逐个类的 raw 段
target = [c for c in classes if c['desc'] and 'dawoer' in c['desc']]
print("dawoer classes:", len(target))

with io.open(OUT, 'w', encoding='utf-8') as w:
    for c in target:
        w.write("\n===== %s  (extends %s)\n" % (c['desc'], c['super']))
        ms = [x for x in c['methods'] if not x.startswith('---')]
        ms = [x.replace('NEWMETHOD', '?') for x in ms]
        for x in ms:
            w.write("  m: %s\n" % x)
        if c['strings']:
            w.write("  strings (%d):\n" % len(c['strings']))
            for s in c['strings']:
                w.write("    %s\n" % s)
print("written", OUT)
