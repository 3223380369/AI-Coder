# -*- coding: utf-8 -*-
"""提取项目功能地图：每个类的主注释 + 行数，以及 Agent 里的命令字面量。"""
import io, os, re

ROOT = r'D:\codeagent\proj\java\com\codeagent\local'
out = []
for dp, dn, fn in os.walk(ROOT):
    for f in sorted(fn):
        if not f.endswith('.java'): continue
        p = os.path.join(dp, f)
        s = io.open(p, encoding='utf-8', errors='ignore').read()
        lines = s.count('\n') + 1
        m = re.search(r'/\*\*(.*?)\*/', s, re.S)
        doc = ''
        if m:
            doc = ' '.join(x.strip().lstrip('*').strip() for x in m.group(1).split('\n'))
            doc = re.sub(r'\s+', ' ', doc).strip()
            doc = doc[:260]
        rel = os.path.relpath(p, ROOT)
        out.append('### %s (%d 行)\n%s\n' % (rel, lines, doc))

txt = '\n'.join(out)
io.open(r'D:\codeagent\build\feature-map.txt', 'w', encoding='utf-8').write(txt)
print('files:', len(out))
print(txt[:6000])
