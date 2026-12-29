# -*- coding: utf-8 -*-
import io
p = r'D:\codeagent\proj\AndroidManifest.xml'
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
a = 'android:versionCode="419"'
b = 'android:versionName="0.5.8"'
assert s.count(a) == 1 and s.count(b) == 1
s = s.replace(a, 'android:versionCode="420"').replace(b, 'android:versionName="0.5.9"')
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('OK version 420 / 0.5.9')
