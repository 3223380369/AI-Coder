import struct, sys

p = sys.argv[1]
f = open(p, 'rb')
f.read(4)
struct.unpack('<I', f.read(4))
struct.unpack('<Q', f.read(8))
nkv = struct.unpack('<Q', f.read(8))[0]


def rd_str():
    n = struct.unpack('<Q', f.read(8))[0]
    return f.read(n).decode('utf-8', 'replace')


sizes = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8}


def skip(t):
    if t in sizes:
        f.read(sizes[t])
    elif t == 8:
        rd_str()
    elif t == 9:
        et = struct.unpack('<I', f.read(4))[0]
        n = struct.unpack('<Q', f.read(8))[0]
        for _ in range(n):
            skip(et)


for _ in range(nkv):
    k = rd_str()
    t = struct.unpack('<I', f.read(4))[0]
    if t == 8:
        v = rd_str()
        if k in ('tokenizer.chat_template', 'general.name', 'general.architecture',
                 'general.basename', 'general.size_label'):
            print('=== ' + k + ' len=' + str(len(v)))
            print(v)
    else:
        skip(t)
