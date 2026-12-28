import struct, os, sys

def loads(path):
    d = open(path, 'rb').read()
    if d[:4] != b'\x7fELF':
        return None
    is64 = d[4] == 2
    if not is64:
        return None
    e_phoff = struct.unpack_from('<Q', d, 0x20)[0]
    e_phentsize = struct.unpack_from('<H', d, 0x36)[0]
    e_phnum = struct.unpack_from('<H', d, 0x38)[0]
    segs = []
    for i in range(e_phnum):
        off = e_phoff + i * e_phentsize
        p_type = struct.unpack_from('<I', d, off)[0]
        p_align = struct.unpack_from('<Q', d, off + 0x30)[0]
        if p_type == 1:
            segs.append(p_align)
    return segs

for p in sys.argv[1:]:
    s = loads(p)
    if s is None:
        print(os.path.basename(p), 'not ELF64')
        continue
    print(os.path.basename(p), 'aligns:', [hex(x) for x in s],
          'OK16K' if all(x >= 0x4000 for x in s if x) else 'NOT-16K')