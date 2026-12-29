# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
p = os.path.join(BASE, 'ModelCheck.java')
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
old = '''            boolean coder = low.contains("coder") || low.contains("code") || low.contains("deepseek");'''
new = '''            String low = f.getName().toLowerCase(java.util.Locale.US);
            boolean coder = low.contains("coder") || low.contains("code") || low.contains("deepseek");'''
if s.count(old) != 1:
    print('FAIL count=%d' % s.count(old)); sys.exit(1)
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s.replace(old, new))
print('OK lowvar')
