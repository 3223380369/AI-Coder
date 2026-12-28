import tarfile
p = r'D:\codeagent\proj\assets\alpine.tar.gz'
t = tarfile.open(p, 'r:gz')
n = 0
want = ('etc/alpine-release', 'bin/sh', 'bin/busybox', 'usr/bin/apk', 'lib/ld-musl', 'etc/apk/repositories', 'etc/resolv.conf')
found = {}
for m in t:
    n += 1
    name = m.name.lstrip('./')
    for w in want:
        if name == w or name.startswith(w):
            found.setdefault(w, []).append((name, m.type, m.linkname, m.size, oct(m.mode)))
print('members', n)
for w in want:
    print('---', w)
    for x in found.get(w, [])[:4]:
        print('   ', x)
try:
    data = t.extractfile('etc/alpine-release').read()
    print('alpine-release =', data)
except Exception as e:
    print('no alpine-release', e)
