import tarfile

p = r'D:\codeagent\dl\alpine\minirootfs.tar.gz'
t = tarfile.open(p, 'r:gz')
names = [m.name for m in t.getmembers()]
print('members', len(names))
for w in ('sbin/apk', 'bin/sh', 'bin/busybox', 'usr/bin/python3', 'lib/ld-musl-aarch64.so.1',
          'etc/apk/repositories', 'etc/resolv.conf', 'etc/apk/repositories.d'):
    hits = [n for n in names if n.lstrip('./') == w]
    print(w, '->', hits)
print('total size MB', round(sum(m.size for m in t.getmembers()) / 1048576, 1))
ms = [m for m in t.getmembers() if m.name.lstrip('./') == 'sbin/apk']
if ms:
    m = ms[0]
    print('apk type', m.type, 'mode', oct(m.mode), 'size', m.size, 'link', m.linkname)
