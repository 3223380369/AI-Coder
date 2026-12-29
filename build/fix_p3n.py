# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
p = os.path.join(BASE, 'Agent.java')
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
old = '''            StringBuilder deep = new StringBuilder();
            try {'''
new = '''            StringBuilder deep = new StringBuilder();
            int pages = 0;
            try {'''
assert s.count(old) == 1, s.count(old)
s = s.replace(old, new)
old2 = '''                int pages = 0;
                while (mu.find()'''
new2 = '''                while (mu.find()'''
assert s.count(old2) == 1, s.count(old2)
s = s.replace(old2, new2)
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('OK pages-scope')
