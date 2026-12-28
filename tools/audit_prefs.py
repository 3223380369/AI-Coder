import os
import re
from collections import defaultdict

jdir = r'D:\codeagent\proj\java\com\codeagent\local'
files = {}
for n in os.listdir(jdir):
    if n.endswith('.java'):
        files[n] = open(os.path.join(jdir, n), encoding='utf-8').read()

prefs = files['Prefs.java']
consts = dict(re.findall(r'public static final String (K_[A-Z0-9_]+) = "([^"]+)"', prefs))

# Prefs 内部：方法 -> 它读/写的键
methods = {}
for m in re.finditer(r'public [\w\[\]<>]+ (\w+)\(([^)]*)\)\s*\{', prefs):
    name = m.group(1)
    start = m.end()
    depth = 1
    i = start
    while i < len(prefs) and depth:
        if prefs[i] == '{':
            depth += 1
        elif prefs[i] == '}':
            depth -= 1
        i += 1
    body = prefs[start:i]
    keys = set()
    for k in re.findall(r'(?:K_[A-Z0-9_]+|"[a-z_0-9]+")', body):
        if k.startswith('K_'):
            keys.add(consts.get(k, k))
        elif re.fullmatch(r'"[a-z_0-9]+"', k):
            keys.add(k.strip('"'))
    methods[name] = (keys, 'set' if re.search(r'\bsp\.edit\(\)', body) else 'get')

reads = defaultdict(set)
writes = defaultdict(set)
for name, src in files.items():
    if name == 'Prefs.java':
        continue
    for m in re.finditer(r'\bprefs\.(\w+)\(', src):
        fn = m.group(1)
        if fn in methods:
            keys, kind = methods[fn]
            for k in keys:
                (writes if kind == 'set' else reads)[k].add(name)
    for m in re.finditer(r'(\w+)\.(str|i|f|b)\(\s*(Prefs\.(K_[A-Z0-9_]+)|"([^"]+)")', src):
        key = consts.get(m.group(4), m.group(5)) if m.group(4) else m.group(5)
        reads[key].add(name)
    for m in re.finditer(r'(\w+)\.(setStr|setI|setF|setB)\(\s*(Prefs\.(K_[A-Z0-9_]+)|"([^"]+)")', src):
        key = consts.get(m.group(4), m.group(5)) if m.group(4) else m.group(5)
        writes[key].add(name)

print('== 写入了但没有任何读取路径（死设置） ==')
dead = [k for k in sorted(writes) if k not in reads]
for k in dead:
    print(' ', k, '<-', sorted(writes[k]))
if not dead:
    print('  无')

print('== 读取了但没人写入（只用默认值） ==')
for k in sorted(reads):
    if k not in writes:
        print(' ', k, '<-', sorted(reads[k]))
