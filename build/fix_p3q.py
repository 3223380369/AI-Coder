# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
p = os.path.join(BASE, 'GgufMeta.java')
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()
def rep(s, old, new, tag):
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d' % (tag, c)); sys.exit(1)
    print('OK  [%s]' % tag)
    return s.replace(old, new)

# ---------- 58. 整型键按真实宽度读 ----------
s = rep(s, '''&& type == T_UINT32) {
                    m.layers = readU32(raf);''',
'''&& isIntType(type)) {
                    m.layers = readIntByType(raf, type);''', 'layers')
s = rep(s, '''&& type == T_UINT32) {
                    m.embd = readU32(raf);''',
'''&& isIntType(type)) {
                    m.embd = readIntByType(raf, type);''', 'embd')
s = rep(s, '''&& type == T_UINT32) {
                    m.ctxTrain = readU32(raf);''',
'''&& isIntType(type)) {
                    m.ctxTrain = readIntByType(raf, type);''', 'ctx')
s = rep(s, '''&& type == T_UINT32) {
                    m.headDim = readU32(raf);''',
'''&& isIntType(type)) {
                    m.headDim = readIntByType(raf, type);''', 'headdim')
s = rep(s, '''&& type == T_UINT32) {
                    m.vocab = readU32(raf);''',
'''&& isIntType(type)) {
                    m.vocab = readIntByType(raf, type);''', 'vocab')
s = rep(s, '''&& type == T_UINT32) {
                    m.quant = quantName(readU32(raf));''',
'''&& isIntType(type)) {
                    m.quant = quantName(readIntByType(raf, type));''', 'filetype')

# 插入两个辅助方法
s = rep(s, '''    private static String quantName(int ft) {''',
'''    /** 各种整型都能当元数据用。只认 uint32 会把写成 uint16/int32 的模型元数据整段丢掉。 */
    private static boolean isIntType(int t) {
        return t == T_UINT8 || t == T_INT8 || t == T_UINT16 || t == T_INT16
                || t == T_UINT32 || t == T_INT32 || t == T_UINT64 || t == T_INT64;
    }

    private static int readIntByType(java.io.RandomAccessFile raf, int type) throws java.io.IOException {
        if (type == T_UINT8) return raf.readUnsignedByte();
        if (type == T_INT8) return raf.readByte();
        if (type == T_UINT16) return raf.readUnsignedShort();
        if (type == T_INT16) return raf.readShort();
        if (type == T_INT32) return readI32(raf);
        if (type == T_UINT64 || type == T_INT64) return (int) readU64(raf);
        return readU32(raf);
    }

    private static String quantName(int ft) {''', 'helpers')

# ---------- 59. 量化编号按官方枚举重排 ----------
old_sw = '''        switch (ft) {
            case 0: return "F32";
            case 1: return "F16";
            case 2: return "Q4_0";
            case 3: return "Q4_1";
            case 7: return "Q8_0";
            case 8: return "Q5_0";
            case 9: return "Q5_1";
            case 10: return "Q2_K";
            case 11: return "Q3_K_S";
            case 12: return "Q3_K_M";
            case 13: return "Q3_K_L";
            case 14: return "Q4_K_S";
            case 15: return "Q4_K_M";
            case 16: return "Q5_K_S";
            case 17: return "Q5_K_M";
            case 18: return "Q6_K";
            default: return "type" + ft;
        }'''
new_sw = '''        // 原来这张表整体错位了几个位置（7 当 Q8_0、18 当 Q6_K），文件里写着 Q4_K_M 的模型
        // 会被读成 Q3_K_M，量化信息一看就不对。这里按 ggml 官方的 file_type 枚举重排。
        switch (ft) {
            case 0: return "F32";
            case 1: return "F16";
            case 2: return "Q4_0";
            case 3: return "Q4_1";
            case 4: return "Q4_1_SOME_F16";
            case 5: return "Q8_0";
            case 6: return "Q5_0";
            case 7: return "Q5_1";
            case 8: return "Q2_K";
            case 9: return "Q3_K_S";
            case 10: return "Q3_K_M";
            case 11: return "Q3_K_L";
            case 12: return "Q4_K_S";
            case 13: return "Q4_K_M";
            case 14: return "Q5_K_S";
            case 15: return "Q5_K_M";
            case 16: return "Q6_K";
            case 17: return "IQ2_XXS";
            case 18: return "IQ2_XS";
            case 19: return "Q2_K_S";
            case 20: return "IQ3_XS";
            case 21: return "IQ3_XXS";
            case 22: return "IQ1_S";
            case 23: return "IQ4_NL";
            case 24: return "IQ3_S";
            case 25: return "IQ3_M";
            case 26: return "IQ2_S";
            case 27: return "IQ2_M";
            case 28: return "IQ4_XS";
            case 29: return "IQ1_M";
            case 30: return "BF16";
            case 31: return "Q4_0_4_4";
            case 32: return "Q4_0_4_8";
            case 33: return "Q4_0_8_8";
            case 34: return "TQ1_0";
            case 35: return "TQ2_0";
            case 36: return "MXFP4";
            default: return "type" + ft;
        }'''
s = rep(s, old_sw, new_sw, 'quant-table')

# ---------- 60. 缓存写盘别握着锁做磁盘 IO ----------
s = rep(s, '''    private static void cachePut(String key, GgufMeta m) {
        synchronized (MEM) {
            MEM.put(key, m);
            if (!diskLoaded) loadDisk();
            saveDisk();
        }
    }''',
'''    private static void cachePut(String key, GgufMeta m) {
        synchronized (MEM) {
            MEM.put(key, m);
            if (!diskLoaded) loadDisk();
        }
        // 写盘挪到锁外：以前是握着 MEM 锁写文件，别的线程想读一条缓存的元数据，
        // 得先等这次磁盘写完。
        saveDisk();
    }''', 'cacheput-lock')

s = rep(s, '''    private static void saveDisk() {
        try {
            File f = cacheFile();
            java.io.PrintWriter w = new java.io.PrintWriter(new java.io.OutputStreamWriter(
                    new java.io.FileOutputStream(f), "UTF-8"));
            for (java.util.Map.Entry<String, GgufMeta> e : MEM.entrySet()) {
                w.println(e.getKey() + "\\t" + pack(e.getValue()));
            }
            w.close();
        } catch (Throwable ignored) {
        }
    }''',
'''    private static void saveDisk() {
        // 先在锁里把内容拼成一份快照，再出锁写文件：既不会边写边被别的线程改，
        // 也不让别人陪着等磁盘。
        StringBuilder sb = new StringBuilder();
        synchronized (MEM) {
            for (java.util.Map.Entry<String, GgufMeta> e : MEM.entrySet()) {
                sb.append(e.getKey()).append('\\t').append(pack(e.getValue())).append('\\n');
            }
        }
        try {
            File f = cacheFile();
            File tmp = new File(f.getAbsolutePath() + ".tmp");
            Util.writeText(tmp, sb.toString());
            if (!tmp.renameTo(f)) {
                Util.writeText(f, sb.toString());
                tmp.delete();
            }
        } catch (Throwable ignored) {
        }
    }''', 'savedisk-snapshot')

with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('done-part18')
