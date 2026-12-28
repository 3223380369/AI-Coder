package com.codeagent.local;

import java.io.File;
import java.io.RandomAccessFile;

/**
 * 读 gguf 的张量表，算出「权重到底堆在哪」：每层多少、词表/输出占多少。
 *
 * <p>为什么要它：加载前的内存预估以前只有一条路——拿文件总大小当权重。
 * 这条路对「满量化、无 MoE、无额外投影」的模型还行，但对现在的模型有三个盲区：
 * 词表占了多大、某几层是不是特别胖、Mixtral 类模型的专家张量集中在哪里。
 * 有了逐层数字，内存账本才能说清「这 3.9G 里 0.6G 是词表，真正每层只有 70MB」。</p>
 *
 * <p>只读张量头，不读张量数据：把 metadata 跳过去，再逐条读 name / dims / type / offset，
 * 按 ggml 的类型表算字节数。任何一步对不上就把 ok 置 false，上层走「读不到」的保守口径，
 * 不猜。</p>
 */
public final class GgufTensors {

    public boolean ok = false;
    public String note = "";
    /** 全部张量字节数之和（不含头部与对齐填充）。 */
    public long totalBytes = 0;
    public int count = 0;
    /** 逐层的权重字节数（下标 = 层号，长度 = 层数）。 */
    public long[] layerBytes = new long[0];
    /** 不属于任何层的张量：token_embd / output / output_norm / 位置编码等。 */
    public long nonLayerBytes = 0;
    /** 词表相关的两块单独拎出来，账本里要单独说。 */
    public long embedBytes = 0;
    public long outputBytes = 0;
    /** 点名的几层：最大/最小，方便一眼看出是不是均匀。 */
    public int fattestLayer = -1;
    public long fattestBytes = 0;

    /** 词表条数：metadata 里 tokenizer 词表数组的长度。很多模型不写 vocab_size，只有这个能拿到。 */
    public int vocabCount = 0;

    public long layerBytesOf(int i) {
        return i >= 0 && i < layerBytes.length ? layerBytes[i] : 0;
    }

    /** 每层平均多少字节（不含非层张量）。 */
    public long avgLayerBytes() {
        if (layerBytes.length == 0) return 0;
        long sum = 0;
        for (long v : layerBytes) sum += v;
        return sum / layerBytes.length;
    }

    public static GgufTensors read(File f, int expectLayers) {
        GgufTensors r = new GgufTensors();
        if (f == null || !f.isFile()) {
            r.note = "文件不存在";
            return r;
        }
        RandomAccessFile raf = null;
        try {
            raf = new RandomAccessFile(f, "r");
            byte[] magic = new byte[4];
            raf.readFully(magic);
            if (magic[0] != 'G' || magic[1] != 'G' || magic[2] != 'U' || magic[3] != 'F') {
                r.note = "文件头不是 GGUF";
                return r;
            }
            int ver = readU32(raf);
            if (ver < 2 || ver > 3) {
                r.note = "GGUF 版本 " + ver + " 不认识";
                return r;
            }
            long nTensor = readU64(raf);
            long nKv = readU64(raf);
            if (nTensor <= 0 || nTensor > 200000 || nKv < 0 || nKv > 100000) {
                r.note = "张量数或元数据数不合理";
                return r;
            }
            // 跳过 metadata：只按类型跳字节，不解码，词表那种十几万条字符串也能很快跳过。
            // 唯一顺手带走的是词表条数：很多模型没写 vocab_size，只有这个数组长度是真的。
            for (long i = 0; i < nKv; i++) {
                String key = readStr(raf);
                int type = readU32(raf);
                if (type == 9) {
                    int et = readU32(raf);
                    long n = readU64(raf);
                    if (key.endsWith("tokens") && et == 8 && n > 0 && n < 20000000L) {
                        r.vocabCount = (int) n;
                    }
                    if (et == 8) {
                        for (long k = 0; k < n; k++) skipStr(raf);
                    } else {
                        skip(raf, (long) fixedSize(et) * n);
                    }
                } else {
                    skipValue(raf, type);
                }
            }
            int nl = Math.max(0, expectLayers);
            long[] per = new long[nl];
            long nonLayer = 0, embed = 0, output = 0, total = 0;
            int cnt = 0;
            for (long i = 0; i < nTensor; i++) {
                String name = readStr(raf);
                int nDims = readU32(raf);
                if (nDims <= 0 || nDims > 8) {
                    r.note = "张量 " + name + " 维度数异常";
                    return r;
                }
                long elems = 1;
                for (int d = 0; d < nDims; d++) {
                    long dim = readU64(raf);
                    if (dim <= 0) dim = 1;
                    elems *= dim;
                    if (elems < 0) elems = Long.MAX_VALUE / 2;
                }
                int type = readU32(raf);
                readU64(raf); // offset：这里不用，按类型算即可
                long bytes = bytesOf(type, elems);
                if (bytes < 0) {
                    r.note = "张量 " + name + " 的量化类型 " + type + " 没有对应的字节口径";
                    return r;
                }
                total += bytes;
                cnt++;
                int layer = layerOf(name);
                String low = name.toLowerCase(java.util.Locale.US);
                // 词表矩阵 / 输出头要按名字精确认：各层的 attn_output.weight 里也带 "output.weight"，
                // 用 contains 会把它们一起算进「输出头」，账本里就出现两项加起来比层外总量还大的怪事。
                boolean isEmbed = low.contains("token_embd") || low.contains("embed_tokens")
                        || low.equals("embeddings.weight");
                boolean isOutput = low.equals("output.weight") || low.equals("lm_head.weight")
                        || low.endsWith(".lm_head.weight");
                if (isEmbed) embed += bytes;
                if (isOutput) output += bytes;
                if (layer >= 0 && layer < nl) per[layer] += bytes;
                else nonLayer += bytes;
            }
            r.totalBytes = total;
            r.count = cnt;
            r.layerBytes = per;
            r.nonLayerBytes = nonLayer;
            r.embedBytes = embed;
            r.outputBytes = output;
            for (int i = 0; i < per.length; i++) {
                if (per[i] > r.fattestBytes) {
                    r.fattestBytes = per[i];
                    r.fattestLayer = i;
                }
            }
            // 合理性校验：张量字节总和不可能超过文件本身（超了说明解析跑偏，宁可判失败）
            long fileLen = f.length();
            if (total <= 0 || total > fileLen) {
                r.note = "按张量表算出的权重 " + total + " 字节与文件大小 " + fileLen + " 不符";
                return r;
            }
            r.ok = true;
            r.note = "读 " + cnt + " 个张量，合计 " + (total / (1024 * 1024)) + "MB";
            return r;
        } catch (Throwable t) {
            r.ok = false;
            r.note = "读张量表失败：" + t.getMessage();
            return r;
        } finally {
            try {
                if (raf != null) raf.close();
            } catch (Throwable ignored) {
            }
        }
    }

    /** 名字形如 blk.12.attn_q.weight 的张量归到第 12 层；其余返回 -1。 */
    private static int layerOf(String name) {
        if (name == null) return -1;
        String s = name.toLowerCase(java.util.Locale.US);
        if (s.startsWith("blk.") || s.startsWith("blk_")) {
            int i = s.indexOf('.');
            if (i < 0) i = s.indexOf('_');
            int j = i + 1;
            int k = j;
            while (k < s.length() && Character.isDigit(s.charAt(k))) k++;
            if (k > j) {
                try {
                    return Integer.parseInt(s.substring(j, k));
                } catch (Throwable ignored) {
                    return -1;
                }
            }
        }
        return -1;
    }

    /**
     * ggml 类型 → 字节数。每个类型只认两件事：多少个元素算一块、一块占多少字节。
     * 不认识的类型返回 -1，让上层明确说「读不到」，而不是按 F16 瞎估。
     */
    private static long bytesOf(int type, long elems) {
        int blk = 1, size = -1;
        switch (type) {
            case 0: size = 4; break;                 // F32
            case 1: size = 2; break;                 // F16
            case 2: blk = 32; size = 18; break;      // Q4_0
            case 3: blk = 32; size = 20; break;      // Q4_1
            case 6: blk = 32; size = 22; break;      // Q5_0
            case 7: blk = 32; size = 24; break;      // Q5_1
            case 8: blk = 32; size = 34; break;      // Q8_0
            case 9: blk = 32; size = 36; break;      // Q8_1
            case 10: blk = 256; size = 84; break;    // Q2_K
            case 11: blk = 256; size = 110; break;   // Q3_K
            case 12: blk = 256; size = 144; break;   // Q4_K
            case 13: blk = 256; size = 176; break;   // Q5_K
            case 14: blk = 256; size = 210; break;   // Q6_K
            case 15: blk = 256; size = 292; break;   // Q8_K
            case 16: blk = 256; size = 66; break;    // IQ2_XXS
            case 17: blk = 256; size = 74; break;    // IQ2_XS
            case 18: blk = 256; size = 98; break;    // IQ3_XXS
            case 19: blk = 256; size = 50; break;    // IQ1_S
            case 20: blk = 32; size = 18; break;     // IQ4_NL
            case 21: blk = 256; size = 110; break;   // IQ3_S
            case 22: blk = 256; size = 82; break;    // IQ2_S
            case 23: blk = 256; size = 136; break;   // IQ4_XS
            case 24: size = 1; break;                // I8
            case 25: size = 2; break;                // I16
            case 26: size = 4; break;                // I32
            case 27: size = 8; break;                // I64
            case 28: size = 8; break;                // F64
            case 29: blk = 256; size = 56; break;    // IQ1_M
            case 30: size = 2; break;                // BF16
            case 34: blk = 256; size = 54; break;    // TQ1_0
            case 35: blk = 256; size = 66; break;    // TQ2_0
            case 36: blk = 32; size = 17; break;     // MXFP4
            default: return -1;
        }
        long blocks = (elems + blk - 1) / blk;
        return blocks * (long) size;
    }

    private static int fixedSize(int t) {
        switch (t) {
            case 0: case 1: case 7: return 1;
            case 2: case 3: return 2;
            case 4: case 5: case 6: return 4;
            case 10: case 11: case 12: return 8;
            default: return 0;
        }
    }

    private static void skipValue(RandomAccessFile raf, int type) throws java.io.IOException {
        if (type == 8) {                       // string
            skipStr(raf);
        } else if (type == 9) {                // array
            int et = readU32(raf);
            long n = readU64(raf);
            if (et == 8) {
                for (long i = 0; i < n; i++) skipStr(raf);
            } else {
                skip(raf, fixedSize(et) * n);
            }
        } else {
            skip(raf, fixedSize(type));
        }
    }

    private static void skipStr(RandomAccessFile raf) throws java.io.IOException {
        long n = readU64(raf);
        if (n < 0 || n > 32L * 1024 * 1024) throw new java.io.IOException("字符串长度异常 " + n);
        skip(raf, n);
    }

    private static void skip(RandomAccessFile raf, long n) throws java.io.IOException {
        if (n <= 0) return;
        long pos = raf.getFilePointer();
        raf.seek(Math.min(raf.length(), pos + n));
    }

    private static String readStr(RandomAccessFile raf) throws java.io.IOException {
        long n = readU64(raf);
        if (n < 0 || n > 4L * 1024 * 1024) throw new java.io.IOException("名字长度异常 " + n);
        byte[] b = new byte[(int) n];
        raf.readFully(b);
        return new String(b, "UTF-8");
    }

    private static int readU32(RandomAccessFile raf) throws java.io.IOException {
        long v = (long) raf.readUnsignedByte() | ((long) raf.readUnsignedByte() << 8)
                | ((long) raf.readUnsignedByte() << 16) | ((long) raf.readUnsignedByte() << 24);
        return (int) (v & 0xFFFFFFFFL);
    }

    private static long readU64(RandomAccessFile raf) throws java.io.IOException {
        long v = 0;
        for (int i = 0; i < 8; i++) v |= ((long) raf.readUnsignedByte()) << (8 * i);
        return v;
    }
}
