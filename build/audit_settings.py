# -*- coding: utf-8 -*-
"""设置项真实性核对：把项目里每一个配置键，按「读」和「写」分开统计，
   找出「只在设置页写、没有任何逻辑读」的空转项。"""
import io, os, re, collections

ROOT = r'D:\codeagent\proj\java\com\codeagent\local'
SETTING_PAGES = set()

files = []
for dp, dn, fn in os.walk(ROOT):
    for f in fn:
        if f.endswith('.java'):
            files.append(os.path.join(dp, f))

src = {}
for p in files:
    src[p] = io.open(p, encoding='utf-8', errors='ignore').read()

# 1) Prefs 里的常量名 -> 字面键
const2key = {}
for p, s in src.items():
    for m in re.finditer(r'static\s+final\s+String\s+(K_[A-Z0-9_]+)\s*=\s*"([^"]+)"', s):
        const2key[m.group(1)] = m.group(2)

reads = collections.defaultdict(set)
writes = collections.defaultdict(set)

# 2) prefs.xxx(Prefs.K_YYY 或 "literal"
pat = re.compile(r'prefs\.(setStr|setI|setB|setL)\s*\(\s*(?:Prefs\.(K_[A-Z0-9_]+)|"([^"]+)")'
                 r'|prefs\.(str|i|b|l)\s*\(\s*(?:Prefs\.(K_[A-Z0-9_]+)|"([^"]+)")')
for p, s in src.items():
    name = os.path.basename(p)
    for m in pat.finditer(s):
        if m.group(1):  # 写
            k = m.group(2) or None
            if k: k = const2key.get(k, k)
            if not k: k = m.group(3)
            writes[k].add(name)
        else:  # 读
            k = m.group(5) or None
            if k: k = const2key.get(k, k)
            if not k: k = m.group(6)
            reads[k].add(name)

# 3) 只看设置页写、没人读的
SETTING_LIKE = re.compile(r'^Settings')
only_settings = []
for k in sorted(set(list(writes.keys()) + list(reads.keys()))):
    w = writes.get(k, set())
    r = reads.get(k, set())
    real_read = {x for x in r if not SETTING_LIKE.match(x)}
    real_write = {x for x in w if not SETTING_LIKE.match(x)}
    if w and not real_read:
        only_settings.append((k, sorted(w), sorted(r)))

print('=== 键总数 %d ===' % len(set(list(writes.keys()) + list(reads.keys()))))
print('=== 只在设置页写、没有业务逻辑读的键 %d 个 ===' % len(only_settings))
for k, w, r in only_settings:
    print('  %-28s 写=%s 读=%s' % (k, ','.join(w), ','.join(r)))

print()
print('=== 有写也有真读的键（抽样前 40）===')
n = 0
for k in sorted(set(list(writes.keys()) + list(reads.keys()))):
    w = writes.get(k, set())
    r = reads.get(k, set())
    real_read = {x for x in r if not SETTING_LIKE.match(x)}
    if w and real_read:
        n += 1
        if n <= 40:
            print('  %-28s 读=%s' % (k, ','.join(sorted(real_read))))
print('... 共 %d 个' % n)
