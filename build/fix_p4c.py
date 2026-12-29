# -*- coding: utf-8 -*-
import io, os, sys
BASE = r'D:\codeagent\proj\java\com\codeagent\local\tool'

def edit(fn, old, new, tag):
    p = os.path.join(BASE, fn)
    s = io.open(p, encoding='utf-8').read()
    if s.count(old) != 1:
        print('FAIL[%s] count=%d' % (tag, s.count(old)))
        sys.exit(1)
    io.open(p, 'w', encoding='utf-8', newline='\n').write(s.replace(old, new, 1))
    print('OK[%s] %s' % (tag, fn))

edit('Tools.java',
     '        add(new ToolShot());',
     '        add(new ToolShot());\n        add(new ToolSubAgent());',
     'register-subagent')
print('DONE')
