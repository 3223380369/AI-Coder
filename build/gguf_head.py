import struct, sys, json, os

T_STR = 8
T_ARR = 9
SCALAR = {0:1, 1:1, 2:2, 3:2, 4:4, 5:4, 6:4, 7:1, 10:8, 11:8, 12:8}

def rd(buf, pos, n):
    if pos + n > len(buf):
        raise EOFError
    return buf[pos:pos+n], pos + n

def u64(buf, pos):
    b, p = rd(buf, pos, 8); return struct.unpack('<Q', b)[0], p

def u32(buf, pos):
    b, p = rd(buf, pos, 4); return struct.unpack('<I', b)[0], p

def read_str(buf, pos):
    n, pos = u64(buf, pos)
    b, pos = rd(buf, pos, n)
    return b.decode('utf-8', 'replace'), pos

def skip_value(buf, pos, vt):
    if vt == T_STR:
        n, pos = u64(buf, pos)
        b, pos = rd(buf, pos, n)
        return pos
    if vt in SCALAR:
        n = SCALAR[vt]
        b, pos = rd(buf, pos, n)
        return pos
    if vt == T_ARR:
        t, pos = u32(buf, pos)
        n, pos = u64(buf, pos)
        for _ in range(n):
            pos = skip_value(buf, pos, t)
        return pos
    raise ValueError('vt %d' % vt)

def value(buf, pos, vt):
    if vt == T_STR:
        return read_str(buf, pos)
    if vt in SCALAR:
        n = SCALAR[vt]
        b, pos = rd(buf, pos, n)
        fmt = {0:'<B',1:'<b',2:'<H',3:'<h',4:'<I',5:'<i',6:'<f',7:'<?',10:'<Q',11:'<q',12:'<d'}[vt]
        return struct.unpack(fmt, b)[0], pos
    return None, skip_value(buf, pos, vt)

def parse(path):
    buf = open(path, 'rb').read()
    if buf[:4] != b'GGUF':
        return {'err': 'not gguf', 'magic': buf[:4].decode('latin1')}
    ver, = struct.unpack('<I', buf[4:8])
    pos = 8
    tc, pos = u64(buf, pos)
    kc, pos = u64(buf, pos)
    out = {'version': ver, 'tensors': tc, 'kv_count': kc}
    seen = 0
    while seen < kc:
        try:
            k, pos = read_str(buf, pos)
            vt, pos = u32(buf, pos)
            if vt == T_ARR:
                t, pos = u32(buf, pos)
                n, pos = u64(buf, pos)
                out[k] = '<array %d>' % n
                for _ in range(n):
                    pos = skip_value(buf, pos, t)
            else:
                v, pos = value(buf, pos, vt)
                if isinstance(v, str) and len(v) > 60:
                    v = v[:60] + '...'
                out[k] = v
        except EOFError:
            out['_truncated_at_kv'] = seen
            break
        seen += 1
    return out

if __name__ == '__main__':
    for p in sys.argv[1:]:
        d = parse(p)
        keep = {}
        for k, v in d.items():
            if (k.startswith('general.') or k.endswith('.context_length')
                    or k.endswith('.block_count') or k.endswith('.embedding_length')
                    or k in ('version', 'tensors', 'kv_count', '_truncated_at_kv')):
                keep[k] = v
        print(os.path.basename(p))
        print(json.dumps(keep, ensure_ascii=False, indent=1))
        print('-' * 60)
