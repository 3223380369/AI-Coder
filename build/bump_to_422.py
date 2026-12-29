# -*- coding: utf-8 -*-
import io
p = r'D:\codeagent\proj\AndroidManifest.xml'
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
a = 'android:versionCode="421"'
b = 'android:versionName="0.5.10"'
assert s.count(a) == 1 and s.count(b) == 1
s = s.replace(a, 'android:versionCode="422"').replace(b, 'android:versionName="0.5.11"')
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('OK version 422 / 0.5.11')
