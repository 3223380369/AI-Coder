# -*- coding: utf-8 -*-
"""设置项可信度核对 v3：
   候选键 = 项目里真正被 setStr/setI/setB 写入过的键；
   读点 = 任何对象上的 .str/.i/.b/.l 调用（不限变量名叫 prefs/p），
   再经 Prefs 封装方法回溯到业务层调用。"""
import io, os, re, collections

ROOT = r'D:\codeagent\proj\java\com\codeagent\local'
files = []
for dp, dn, fn in os.walk(ROOT):
    for f in fn:
        if f.endswith('.java'):
            files.append(os.path.join(dp, f))
src = {p: io.open(p, encoding='utf-8', errors='ignore').read() for p in files}
name_of = {p: os.path.basename(p) for p in files}

const2key = {}
for p, s in src.items():
    for m in re.finditer(r'static\s+final\s+String\s+(K_[A-Z0-9_]+)\s*=\s*"([^"]+)"', s):
        const2key[m.group(1)] = m.group(2)

def resolve(tok):
    tok = tok.strip()
    if tok.startswith('Prefs.'):
        return const2key.get(tok[6:], tok[6:])
    return tok.strip('"').strip("'")

LIT = r'((?:Prefs\.)?K_[A-Z0-9_]+|"[^"]+")'
write_pat = re.compile(r'\.\s*(?:setStr|setI|setB|setL)\s*\(\s*' + LIT)
read_pat  = re.compile(r'\.\s*(?:str|i|b|l)\s*\(\s*' + LIT)

writes = collections.defaultdict(set)
reads  = collections.defaultdict(set)
for p, s in src.items():
    b = name_of[p]
    for m in write_pat.finditer(s):
        k = resolve(m.group(1))
        if k: writes[k].add(b)
    for m in read_pat.finditer(s):
        k = resolve(m.group(1))
        if k: reads[k].add(b)

# Prefs 封装方法 -> 键
prefs_src = src.get(os.path.join(ROOT, 'Prefs.java'), '')
key_methods = collections.defaultdict(set)
method_keys = collections.defaultdict(set)
for m in re.finditer(r'public\s+(?:static\s+)?[\w<>\[\]]+\s+(\w+)\s*\([^)]*\)\s*\{', prefs_src):
    mn = m.group(1)
    i = m.end() - 1; depth = 0
    while i < len(prefs_src):
        if prefs_src[i] == '{': depth += 1
        elif prefs_src[i] == '}':
            depth -= 1
            if depth == 0: break
        i += 1
    body = prefs_src[m.end()-1:i+1]
    for km in write_pat.finditer(body):
        pass
    for km in re.finditer(r'\b(?:str|i|b|l)\s*\(\s*' + LIT, body):
        k = resolve(km.group(1))
        if k:
            key_methods[k].add(mn)
            method_keys[mn].add(k)

SETTING = re.compile(r'^(Settings|MainActivity)')
method_calls = collections.defaultdict(set)
for p, s in src.items():
    b = name_of[p]
    if b in ('Prefs.java',): continue
    for mn in method_keys:
        if mn.startswith('set') or mn in ('scanMmproj','scanWhisper','modelFamily','modelScale','fitsModel','kvPerToken'):
            continue
        if re.search(r'\.' + re.escape(mn) + r'\s*\(', s):
            method_calls[mn].add(b)

def consumers(key):
    out = set()
    for f in reads.get(key, set()) - {'Prefs.java'}:
        if not SETTING.match(f):
            out.add(f)
    for mn in key_methods.get(key, set()):
        for f in method_calls.get(mn, set()):
            if not SETTING.match(f):
                out.add(f)
    return out

cands = sorted(writes.keys())
live, dead = [], []
for k in cands:
    c = consumers(k)
    (live if c else dead).append(k)

print('=== 被写入过（=设置项）的键 %d 个：业务真用到 %d，无业务消费 %d ===' % (len(cands), len(live), len(dead)))
print()
print('=== 没有业务消费 ===')
for k in dead:
    print('  %-26s 写=%s' % (k, ','.join(sorted(writes[k]))))
print()
print('=== 有业务消费 ===')
for k in live:
    print('  %-26s -> %s' % (k, ','.join(sorted(consumers(k)))[:100]))
