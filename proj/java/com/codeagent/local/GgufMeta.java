package com.codeagent.local;

import java.io.File;
import java.io.RandomAccessFile;

/**
 * 直接从 gguf 文件头读真实结构，不需要先把模型加载进内存。
 *
 * 为什么要有它：以前「适配评估」只有模型跑起来之后才有层数/模板，没加载时整页只能写
 * “结构未知 / 模板 none”，文案就退化成一堆凭印象写的句子。这里按 GGUF 规范把
 * metadata 里的 architecture / block_count / head_count_kv / key_length /
 * embedding_length / context_length / chat_template 全读出来，评估页在模型没加载时
 * 也能说准话，而且换任何模型都自动对得上。
 */
public final class GgufMeta {

    public String arch = "";
    public int layers = 0;
    public int kvHeads = 0;
    public int qHeads = 0;
    public int headDim = 0;
    public int embd = 0;
    public int ctxTrain = 0;
    public int vocab = 0;
    public String quant = "";
    public String templateKind = "none";
    public int templateChars = 0;
    public boolean multimodal = false;
    public long fileBytes = 0;
    public boolean ok = false;

    /** 每 token KV 字节（q8_0 KV：1.0625B/元素，和 llama_jni 里的 cp.type_k/v 一致）。 */
    public int kvBytesPerToken() {
        if (layers <= 0 || kvHeads <= 0 || headDim <= 0) return 0;
        long bytes = (long) layers * kvHeads * headDim * 2L * 17L / 16L;
        return (int) Math.min(Integer.MAX_VALUE, bytes);
    }

    public int sizeMb() {
        return (int) (fileBytes / (1024 * 1024));
    }

    public String desc() {
        if (!ok) return "结构未读到";
        return layers + " 层 · KV " + kvHeads + " 头 · 头维 " + headDim
                + " · " + embd + " 维 · 原生上限 " + ctxTrain
                + " · 词表 " + vocab
                + (quant.length() > 0 ? " · " + quant : "");
    }

    private static final int T_UINT8 = 0, T_INT8 = 1, T_UINT16 = 2, T_INT16 = 3, T_UINT32 = 4,
            T_INT32 = 5, T_FLOAT32 = 6, T_BOOL = 7, T_STRING = 8, T_ARRAY = 9, T_UINT64 = 10,
            T_INT64 = 11, T_FLOAT64 = 12;

    public static GgufMeta read(String path) {
        GgufMeta m = new GgufMeta();
        File f = new File(path);
        if (!f.isFile()) return m;
        long len = f.length();
        long mt = f.lastModified();
        // 同一个文件（路径+体积+修改时间都没变）结构不会变：先吃内存/磁盘缓存。
        // 4B Q8 的 metadata 里光 tokenizer 词表就有十几 MB，冷启动时逐个文件重读会让设置页卡十几秒。
        String ck = path + "|" + len + "|" + mt;
        GgufMeta hit = cacheGet(ck);
        if (hit != null) {
            hit.fileBytes = len;
            return hit;
        }
        long t0 = System.currentTimeMillis();
        m.fileBytes = len;
        RandomAccessFile raf = null;
        try {
            raf = new RandomAccessFile(f, "r");
            byte[] magic = new byte[4];
            raf.readFully(magic);
            if (magic[0] != 'G' || magic[1] != 'G' || magic[2] != 'U' || magic[3] != 'F') return m;
            int ver = readU32(raf);
            if (ver < 2 || ver > 3) return m;
            long nTensor = readU64(raf);
            long nKv = readU64(raf);
            if (nKv <= 0 || nKv > 100000) return m;
            String kHeadKv = null;
            for (long i = 0; i < nKv; i++) {
                String key = readStr(raf);
                int type = readU32(raf);
                if (key == null) return m;
                if ("general.architecture".equals(key) && type == T_STRING) {
                    m.arch = readStr(raf);
                } else if (key.endsWith(".block_count") && type == T_UINT32) {
                    m.layers = readU32(raf);
                } else if (key.endsWith(".embedding_length") && type == T_UINT32) {
                    m.embd = readU32(raf);
                } else if (key.endsWith(".context_length") && type == T_UINT32) {
                    m.ctxTrain = readU32(raf);
                } else if (key.endsWith(".attention.key_length") && type == T_UINT32) {
                    m.headDim = readU32(raf);
                } else if (key.endsWith(".attention.head_count_kv")) {
                    if (type == T_UINT32) {
                        m.kvHeads = readU32(raf);
                    } else if (type == T_ARRAY) {
                        int et = readU32(raf);
                        long n = readU64(raf);
                        int fix = fixedSize(et);
                        for (long j = 0; j < n; j++) {
                            int v;
                            if (et == T_UINT32) v = readU32(raf);
                            else if (et == T_INT32) v = readI32(raf);
                            else if (et == T_UINT16) v = readU16(raf);
                            else if (et == T_UINT8) v = (int) raf.readUnsignedByte();
                            else {
                                skip(raf, fix);
                                v = 0;
                            }
                            if (j == 0) m.kvHeads = v;
                        }
                    } else {
                        skipValue(raf, type);
                    }
                    kHeadKv = key;
                } else if (key.endsWith(".attention.head_count") && type == T_ARRAY) {
                    // 有些模型只给 head_count 不给 head_count_kv：MQA 时 kv=head，GQA 时按同比例估
                    int et = readU32(raf);
                    long n = readU64(raf);
                    int first = 0;
                    for (long j = 0; j < n; j++) {
                        int v = et == T_UINT32 ? readU32(raf) : 0;
                        if (et != T_UINT32) skip(raf, fixedSize(et));
                        if (j == 0) first = v;
                    }
                    if (kHeadKv == null && first >= 0) m.kvHeads = Math.max(m.kvHeads, first);
                    if (m.qHeads <= 0) m.qHeads = first;
                } else if (key.endsWith(".vocab_size") && type == T_UINT32) {
                    m.vocab = readU32(raf);
                } else if (key.endsWith(".file_type") && type == T_UINT32) {
                    m.quant = quantName(readU32(raf));
                } else if ("tokenizer.chat_template".equals(key) && type == T_STRING) {
                    String tpl = readStr(raf);
                    m.templateChars = tpl == null ? 0 : tpl.length();
                    m.templateKind = kindOf(tpl);
                    m.multimodal = tpl != null && (tpl.contains("image") || tpl.contains("video"));
                } else {
                    skipValue(raf, type);
                }
            }
            if (m.headDim <= 0 && m.embd > 0 && m.qHeads > 0) {
                // 老模型没有 key_length 键：头维 = embedding / 查询头数
                m.headDim = Math.max(1, m.embd / m.qHeads);
            }
            m.ok = m.layers > 0 && m.kvHeads > 0 && m.headDim > 0;
        } catch (Throwable t) {
            m.ok = false;
        } finally {
            try {
                if (raf != null) raf.close();
            } catch (Throwable ignored) {
            }
        }
        if (m.ok) cachePut(ck, m);
        long cost = System.currentTimeMillis() - t0;
        if (cost > 300) App.append("debug_pipeline.txt", "[gguf] " + f.getName() + " 头解析 " + cost + "ms");
        return m;
    }

    // ---------------------------------------------------------------- 结构缓存
    // 键：路径|体积|修改时间；值：解析出来的结构。内存 + 磁盘两级，
    // 磁盘缓存让「装完第一次打开」之后每次冷启动都不用再把 4G 文件的词表读一遍。

    private static final java.util.LinkedHashMap<String, GgufMeta> MEM =
            new java.util.LinkedHashMap<String, GgufMeta>(16, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(java.util.Map.Entry<String, GgufMeta> e) {
                    return size() > 12;
                }
            };
    private static boolean diskLoaded = false;

    private static File cacheFile() {
        return new File(App.dir(), "gguf_meta.cache");
    }

    private static GgufMeta cacheGet(String key) {
        synchronized (MEM) {
            GgufMeta m = MEM.get(key);
            if (m != null) return m;
        }
        if (!diskLoaded) loadDisk();
        synchronized (MEM) {
            return MEM.get(key);
        }
    }

    private static void cachePut(String key, GgufMeta m) {
        synchronized (MEM) {
            MEM.put(key, m);
            if (!diskLoaded) loadDisk();
            saveDisk();
        }
    }

    private static void loadDisk() {
        if (diskLoaded) return;
        diskLoaded = true;
        File f = cacheFile();
        if (!f.isFile()) return;
        try {
            java.io.BufferedReader r = new java.io.BufferedReader(
                    new java.io.InputStreamReader(new java.io.FileInputStream(f), "UTF-8"));
            String line;
            while ((line = r.readLine()) != null) {
                String[] p = line.split("\t", -1);
                if (p.length != 2) continue;
                GgufMeta m = unpack(p[1]);
                if (m != null) MEM.put(p[0], m);
            }
            r.close();
        } catch (Throwable ignored) {
        }
    }

    private static void saveDisk() {
        try {
            File f = cacheFile();
            java.io.PrintWriter w = new java.io.PrintWriter(new java.io.OutputStreamWriter(
                    new java.io.FileOutputStream(f), "UTF-8"));
            for (java.util.Map.Entry<String, GgufMeta> e : MEM.entrySet()) {
                w.println(e.getKey() + "\t" + pack(e.getValue()));
            }
            w.close();
        } catch (Throwable ignored) {
        }
    }

    private static String pack(GgufMeta m) {
        return (m.ok ? 1 : 0) + "|" + m.layers + "|" + m.kvHeads + "|" + m.qHeads + "|" + m.headDim
                + "|" + m.embd + "|" + m.ctxTrain + "|" + m.vocab + "|" + nz(m.quant) + "|"
                + nz(m.templateKind) + "|" + m.templateChars + "|" + (m.multimodal ? 1 : 0) + "|"
                + nz(m.arch);
    }

    private static String nz(String s) {
        return s == null ? "" : s.replace("|", " ");
    }

    private static GgufMeta unpack(String s) {
        try {
            String[] p = s.split("\\|", -1);
            if (p.length < 13) return null;
            GgufMeta m = new GgufMeta();
            m.ok = "1".equals(p[0]);
            m.layers = Integer.parseInt(p[1]);
            m.kvHeads = Integer.parseInt(p[2]);
            m.qHeads = Integer.parseInt(p[3]);
            m.headDim = Integer.parseInt(p[4]);
            m.embd = Integer.parseInt(p[5]);
            m.ctxTrain = Integer.parseInt(p[6]);
            m.vocab = Integer.parseInt(p[7]);
            m.quant = p[8];
            m.templateKind = p[9];
            m.templateChars = Integer.parseInt(p[10]);
            m.multimodal = "1".equals(p[11]);
            m.arch = p[12];
            return m;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static String kindOf(String tpl) {
        if (tpl == null || tpl.length() == 0) return "none";
        String t = tpl;
        if (t.contains("<|im_start|>")) return "chatml";
        if (t.contains("<|start_header_id|>")) return "llama3";
        if (t.contains("[INST]")) return "mistral";
        if (t.contains("<|turn>")) return "gemma";
        if (t.contains("<|user|>")) return "phi";
        if (t.contains("### Human")) return "alpaca";
        return "custom";
    }

    private static String quantName(int ft) {
        switch (ft) {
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
        }
    }

    private static int fixedSize(int t) {
        switch (t) {
            case T_UINT8: case T_INT8: case T_BOOL: return 1;
            case T_UINT16: case T_INT16: return 2;
            case T_UINT32: case T_INT32: case T_FLOAT32: return 4;
            case T_UINT64: case T_INT64: case T_FLOAT64: return 8;
            default: return 0;
        }
    }

    private static void skipValue(RandomAccessFile raf, int type) throws java.io.IOException {
        if (type == T_STRING) {
            skipStr(raf);
        } else if (type == T_ARRAY) {
            int et = readU32(raf);
            long n = readU64(raf);
            if (et == T_STRING) {
                // 词表可能有十几万条字符串：只跳过长度的字节，不逐条分配 String。
                for (long i = 0; i < n; i++) skipStr(raf);
            } else {
                skip(raf, fixedSize(et) * n);
            }
        } else {
            skip(raf, fixedSize(type));
        }
    }

    /** 跳过 UTF-8 字符串：只读长度并 seek，不分配大 byte[]。 */
    private static void skipStr(RandomAccessFile raf) throws java.io.IOException {
        long n = readU64(raf);
        if (n < 0 || n > 32L * 1024 * 1024) throw new java.io.IOException("bad string len " + n);
        skip(raf, n);
    }

    private static void skip(RandomAccessFile raf, long n) throws java.io.IOException {
        if (n <= 0) return;
        long pos = raf.getFilePointer();
        long len = raf.length();
        raf.seek(Math.min(len, pos + n));
    }

    private static String readStr(RandomAccessFile raf) throws java.io.IOException {
        long n = readU64(raf);
        if (n < 0 || n > 32 * 1024 * 1024) throw new java.io.IOException("bad string len " + n);
        byte[] b = new byte[(int) n];
        raf.readFully(b);
        return new String(b, "UTF-8");
    }

    private static int readU16(RandomAccessFile raf) throws java.io.IOException {
        return (raf.readUnsignedByte()) | (raf.readUnsignedByte() << 8);
    }

    private static int readU32(RandomAccessFile raf) throws java.io.IOException {
        long v = (long) raf.readUnsignedByte() | ((long) raf.readUnsignedByte() << 8)
                | ((long) raf.readUnsignedByte() << 16) | ((long) raf.readUnsignedByte() << 24);
        return (int) (v & 0xFFFFFFFFL);
    }

    private static int readI32(RandomAccessFile raf) throws java.io.IOException {
        return readU32(raf);
    }

    private static long readU64(RandomAccessFile raf) throws java.io.IOException {
        long v = 0;
        for (int i = 0; i < 8; i++) v |= ((long) raf.readUnsignedByte()) << (8 * i);
        return v;
    }
}
