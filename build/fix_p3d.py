# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
p = os.path.join(BASE, 'HttpServer.java')
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
old = '''        int len = 0;
        String auth = "";
        String line;'''
new = '''        int len = 0;
        String auth = "";
        String origin = "";
        String fetchSite = "";
        boolean chunked = false;
        String line;'''
if s.count(old) != 1:
    print('FAIL count=%d' % s.count(old)); sys.exit(1)
s = s.replace(old, new)
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('OK declare')
