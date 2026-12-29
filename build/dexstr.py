# -*- coding: utf-8 -*-
"""解析 dex 字符串表：拿到类名、方法名、中文字面量，用于还原一个 APK 的功能面。"""
import struct, zipfile, io, sys, json, os, re


def uleb(buf, off):
    result = 0
    shift = 0
    while True:
        b = buf[off]
        off += 1
        result |= (b & 0x7f) << shift
        if not (b & 0x80):
            break
        shift += 7
    return result, off


def dex_strings(data):
    if data[:4] != b'dex\n':
        return []
    size, off = struct.unpack_from('<II', data, 56)
    out = []
    for i in range(size):
        (so,) = struct.unpack_from('<I', data, off + i * 4)
        n, p = uleb(data, so)
        end = data.index(b'\x00', p)
        raw = data[p:end]
        try:
            out.append(raw.decode('utf-8', 'replace'))
        except Exception:
            out.append(raw.decode('latin-1', 'replace'))
    return out


def analyze(apk_path, out_prefix):
    z = zipfile.ZipFile(apk_path)
    dexnames = sorted([n for n in z.namelist() if re.match(r'classes\d*\.dex$', n)])
    allstr = []
    for n in dexnames:
        allstr += dex_strings(z.read(n))
    allstr = list(dict.fromkeys(allstr))

    classes = sorted(set(s for s in allstr if s.startswith('Lcom/codeagent/') and ';' in s))
    cn = sorted(set(s for s in allstr if re.search(r'[\u4e00-\u9fff]', s)))
    print(f"== {os.path.basename(apk_path)} ==")
    print("dex 文件:", dexnames)
    print("字符串总数:", len(allstr))
    print("com.codeagent 类:", len(classes))
    print("含中文的字符串:", len(cn))

    with open(out_prefix + "_classes.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(classes))
    with open(out_prefix + "_cn.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(cn))
    with open(out_prefix + "_all.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(allstr))
    print("写出:", out_prefix + "_classes.txt", out_prefix + "_cn.txt", out_prefix + "_all.txt")


if __name__ == '__main__':
    analyze(sys.argv[1], sys.argv[2])
