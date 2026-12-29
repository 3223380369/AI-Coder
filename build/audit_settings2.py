# -*- coding: utf-8 -*-
"""设置项可信度核对 v2：
   区分三条链路：键 → Prefs 封装方法 → 业务层是否调用该封装方法。
   只有「业务层真的调到」才算这个设置在起作用。"""
import io, os, re, collections

ROOT = r'D:\codeagent\proj\java\com\codeagent\local'

files = []
for dp, dn, fn in os.walk(ROOT):
    for f in fn:
        if f.endswith('.java'):
            files.append(os.path.join(dp, f))
src = {p: io.open(p, encoding='utf-8', errors='ignore').read() for p in files}

const2key = {}
for p, s in src.items():
    for m in re.finditer(r'static\s+final\s+String\s+(K_[A-Z0-9_]+)\s*=\s*"([^"]+)"', s):
        const2key[m.group(1)] = m.group(2)

def resolve(tok):
    if tok is None: return None
    tok = tok.strip()
    if tok.startswith('Prefs.'):
        return const2key.get(tok[6:], tok[6:])
    return tok.strip('"')

# --- 1. Prefs.java 里每个封装方法读了哪些键 ---
prefs_src = src.get(os.path.join(ROOT, 'Prefs.java'), '')
method_keys = collections.defaultdict(set)   # method -> keys
key_methods = collections.defaultdict(set)   # key -> methods
for m in re.finditer(r'public\s+(?:static\s+)?[\w<>\[\]]+\s+(\w+)\s*\([^)]*\)\s*\{', prefs_src):
    name = m.group(1)
    i = m.end() - 1
    depth = 0
    while i < len(prefs_src):
        if prefs_src[i] == '{': depth += 1
        elif prefs_src[i] == '}':
            depth -= 1
            if depth == 0: break
        i += 1
    body = prefs_src[m.end()-1:i+1]
    for km in re.finditer(r'(?:Prefs\.)?(K_[A-Z0-9_]+)|"([a-z0-9_]{3,})"', body):
        k = const2key.get(km.group(1), None) if km.group(1) else None
        if k is None and km.group(1): k = km.group(1)
        if k is None: k = km.group(2)
        if k:
            method_keys[name].add(k)
            key_methods[k].add(name)

# --- 2. 各文件对 prefs 的键直接读写 ---
direct_read = collections.defaultdict(set)
direct_write = collections.defaultdict(set)
pat = re.compile(r'prefs\.(setStr|setI|setB|setL)\s*\(\s*((?:Prefs\.)?K_[A-Z0-9_]+|"[^"]+")'
                 r'|prefs\.(str|i|b|l)\s*\(\s*((?:Prefs\.)?K_[A-Z0-9_]+|"[^"]+")')
for p, s in src.items():
    base = os.path.basename(p)
    for m in pat.finditer(s):
        if m.group(1):
            k = resolve(m.group(2))
            if k: direct_write[k].add(base)
        else:
            k = resolve(m.group(4))
            if k: direct_read[k].add(base)

# --- 3. 业务层对 Prefs 封装方法的调用 ---
SETTING = re.compile(r'^(Settings|MainActivity)')
method_calls = collections.defaultdict(set)
for p, s in src.items():
    base = os.path.basename(p)
    if base in ('Prefs.java',): continue
    for name in method_keys:
        if re.search(r'\.' + name + r'\s*\(', s):
            method_calls[name].add(base)

def consumers(key):
    out = set()
    for f in direct_read.get(key, set()):
        if not SETTING.match(f) and f != 'Prefs.java':
            out.add(f)
    for m in key_methods.get(key, set()):
        for f in method_calls.get(m, set()):
            if not SETTING.match(f) and f != 'Prefs.java':
                out.add(f + '.' + m)
    return out

keys = sorted(set(list(direct_write.keys()) + list(direct_read.keys()) + list(key_methods.keys())))
dead, live = [], []
for k in keys:
    c = consumers(k)
    (live if c else dead).append((k, c, direct_write.get(k, set()), key_methods.get(k, set())))

print('=== 配置键总数 %d：真被业务用到 %d，没有业务消费 %d ===' % (len(keys), len(live), len(dead)))
print()
print('=== 没有业务消费（改了设置也不生效）===')
for k, c, w, ms in dead:
    print('  %-26s 设置页写=%-40s Prefs方法=%s' % (k, ','.join(sorted(w)) or '-', ','.join(sorted(ms)) or '-'))
print()
print('=== 有业务消费（改了就生效）===')
for k, c, w, ms in live:
    print('  %-26s -> %s' % (k, ','.join(sorted(c))[:110]))
