import re

s = open(r'D:\codeagent\pocketorca\assets\app.js', encoding='utf-8', errors='ignore').read()
m = re.search(r'"zh-TW":\{', s)
i = m.end() - 1
depth = 0
j = i
while j < len(s):
    c = s[j]
    if c == '{':
        depth += 1
    elif c == '}':
        depth -= 1
        if depth == 0:
            break
    j += 1
blk = s[i:j + 1]
keys = re.findall(r'"((?:[^"\\]|\\.)*)":', blk)
print('keys', len(keys))
for k in keys:
    print(k)
