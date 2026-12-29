# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
p = os.path.join(BASE, 'SessionUi.java')
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
old = '''                String keep = sessions.load(sessionId);
                if (keep != null && keep.length() > 2) sessions.save(sessionId, keep);'''
new = '''                org.json.JSONArray keep = sessions.load(sessionId);
                if (keep != null && keep.length() > 0) sessions.save(sessionId, keep);'''
if s.count(old) != 1:
    print('FAIL count=%d' % s.count(old)); sys.exit(1)
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s.replace(old, new))
print('OK sessionui-fix')
