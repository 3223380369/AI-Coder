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

    // ---- 内存预估要用的逐层结构（从参考实现移植过来的口径）----
    /** K/V 各自的维度；老模型没写 value_length 时按 headDim 算。 */
    public int kLen = 0, vLen = 0;
    /** 前馈中间维；没写就按 4×embd 估。 */
    public int nff = 0;
    /** 滑动窗口大小（0 表示没有滑动窗口）。 */
    public int slidingWindow = 0;
    /** 滑动窗口的周期写法（老式架构用整数，比如 gemma2=2、gemma3=6）。 */
    public int swaPeriod = 0;
    /** 逐层滑动窗口标记（1=这层是滑窗层），可空。 */
    public int[] swaPerLayer = null;
    /** 每几层来一层全注意力（混合线性注意力架构，比如 qwen3.5 是 4）。 */
    public int fullAttnInterval = 0;
    /** 逐层是否为循环/线性层（1=是，这类层不存 KV 缓存），可空。 */
    public int[] recurrentPerLayer = null;
    /** 末尾几层是投机解码的预测层，不参与主缓存。 */
    public int nextnPredict = 0;
    /** 末尾几层复用前一层 KV。 */
    public int sharedKvLayers = 0;
    /** 逐层 KV 头数（每层不一样时才有），可空。 */
    public int[] kvHeadsPerLayer = null;
    /** 状态空间/卷积状态参数，循环层用它算固定大小的状态内存。 */
    public int ssmConvKernel = 0, ssmStateSize = 0, ssmInnerSize = 0, ssmGroupCount = 0;
    public int shortconvLCache = 0;
    public String quant = "";
    public String templateKind = "none";
    /**
     * 模型自己声明的池化方式（{arch}.pooling_type 或 pooling_type）：-1 没声明。
     * 0 none / 1 mean / 2 cls / 3 last / 4 rank。有这一项就说明它是个向量/重排模型，
     * 而且该怎么取向量由它说了算——不再靠文件名猜、也不该被我们强制成均值池化。
     */
    public int poolingType = -1;
    /** MoE 专家总数（{arch}.expert_count），>0 说明这模型需要专家缓存/分层卸载。 */
    public int experts = 0;
    public int templateChars = 0;
    public boolean multimodal = false;
    public long fileBytes = 0;
    public boolean ok = false;

    /** 每 token KV 字节（q8_0 KV：1.0625B/元素，和 llama_jni 里的 cp.type_k/v 一致）。 */
    public int kvBytesPerToken() {
        if (MemPlan.canPlan(this)) {
            int v = MemPlan.perTokenKvBytes(this);
            if (v > 0) return v;
        }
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
                } else if (key.endsWith(".block_count") && isIntType(type)) {
                    m.layers = readIntByType(raf, type);
                } else if (key.endsWith(".embedding_length") && isIntType(type)) {
                    m.embd = readIntByType(raf, type);
                } else if (key.endsWith(".context_length") && isIntType(type)) {
                    m.ctxTrain = readIntByType(raf, type);
                } else if (key.endsWith(".attention.key_length") && isIntType(type)) {
                    m.headDim = readIntByType(raf, type);
                    m.kLen = m.headDim;
                } else if (key.endsWith(".attention.head_count_kv")) {
                    if (type == T_UINT32) {
                        m.kvHeads = readU32(raf);
                    } else if (type == T_ARRAY) {
                        int et = readU32(raf);
                        long n = readU64(raf);
                        int fix = fixedSize(et);
                        int[] per = (n > 0 && n <= 4096) ? new int[(int) n] : null;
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
                            if (per != null && j < per.length) per[(int) j] = v;
                            if (j == 0) m.kvHeads = v;
                        }
                        // 逐层头数不一样（混合线性注意力模型里，线性层给 0）：整条数组才是真相，
                        // 只取第一个会把 KV 预估放大好几倍，上下文就被白白压小。
                        if (per != null) {
                            m.kvHeadsPerLayer = per;
                            int mx = 0;
                            for (int v : per) if (v > mx) mx = v;
                            if (mx > 0) m.kvHeads = mx;
                        }
                    } else {
                        skipValue(raf, type);
                    }
                    kHeadKv = key;
                } else if (key.endsWith(".attention.value_length") && isIntType(type)) {
                    m.vLen = readIntByType(raf, type);
                } else if (key.endsWith(".attention.sliding_window") && isIntType(type)) {
                    m.slidingWindow = readIntByType(raf, type);
                } else if (key.endsWith(".attention.sliding_window_pattern")) {
                    if (type == T_ARRAY) {
                        int et = readU32(raf);
                        long n = readU64(raf);
                        m.swaPerLayer = readPattern(raf, et, n);
                        if (m.swaPerLayer != null) m.swaPeriod = 0;
                    } else if (isIntType(type)) {
                        m.swaPeriod = readIntByType(raf, type);
                    } else {
                        skipValue(raf, type);
                    }
                } else if (key.endsWith(".full_attention_interval") && isIntType(type)) {
                    m.fullAttnInterval = readIntByType(raf, type);
                } else if (key.endsWith(".attention.recurrent_layers")) {
                    if (type == T_ARRAY) {
                        int et = readU32(raf);
                        long n = readU64(raf);
                        m.recurrentPerLayer = readPattern(raf, et, n);
                    } else {
                        skipValue(raf, type);
                    }
                } else if (key.endsWith(".nextn_predict_layers") && isIntType(type)) {
                    m.nextnPredict = readIntByType(raf, type);
                } else if (key.endsWith(".attention.shared_kv_layers") && isIntType(type)) {
                    m.sharedKvLayers = readIntByType(raf, type);
                } else if (key.endsWith(".ssm.conv_kernel") && isIntType(type)) {
                    m.ssmConvKernel = readIntByType(raf, type);
                } else if (key.endsWith(".ssm.state_size") && isIntType(type)) {
                    m.ssmStateSize = readIntByType(raf, type);
                } else if (key.endsWith(".ssm.inner_size") && isIntType(type)) {
                    m.ssmInnerSize = readIntByType(raf, type);
                } else if (key.endsWith(".ssm.group_count") && isIntType(type)) {
                    m.ssmGroupCount = readIntByType(raf, type);
                } else if (key.endsWith(".shortconv.l_cache") && isIntType(type)) {
                    m.shortconvLCache = readIntByType(raf, type);
                } else if (key.endsWith(".feed_forward_length") && isIntType(type)) {
                    m.nff = readIntByType(raf, type);
                } else if (key.endsWith(".attention.head_count")) {
                    // 有些模型只给 head_count 不给 head_count_kv；而且 head_count 可能是
                    // 数组（逐层不同）也可能是单个整数，以前只处理数组，标量时 kvHeads 会一直是 0，
                    // KV 缓存估算整块失效。
                    int first = 0;
                    if (type == T_ARRAY) {
                        int et = readU32(raf);
                        long n = readU64(raf);
                        for (long j = 0; j < n; j++) {
                            int v;
                            if (et == T_UINT32) v = readU32(raf);
                            else if (et == T_INT32) v = readI32(raf);
                            else if (et == T_UINT16) v = readU16(raf);
                            else if (et == T_UINT8) v = (int) raf.readUnsignedByte();
                            else {
                                skip(raf, fixedSize(et));
                                v = 0;
                            }
                            if (j == 0) first = v;
                        }
                    } else if (isIntType(type)) {
                        first = readIntByType(raf, type);
                    } else {
                        skipValue(raf, type);
                    }
                    if (kHeadKv == null && first > 0) m.kvHeads = Math.max(m.kvHeads, first);
                    if (m.qHeads <= 0) m.qHeads = first;
                } else if (key.endsWith(".vocab_size") && isIntType(type)) {
                    m.vocab = readIntByType(raf, type);
                } else if (key.endsWith(".file_type") && isIntType(type)) {
                    m.quant = quantName(readIntByType(raf, type));
                } else if ((key.endsWith(".pooling_type") || "pooling_type".equals(key)) && isIntType(type)) {
                    m.poolingType = readIntByType(raf, type);
                } else if (key.endsWith(".expert_count") && isIntType(type)) {
                    m.experts = readIntByType(raf, type);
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
            if (m.kLen <= 0) m.kLen = m.headDim;
            if (m.vLen <= 0) m.vLen = m.headDim;
            if (m.nff <= 0) m.nff = 4 * m.embd;
            if (m.ssmGroupCount <= 0) m.ssmGroupCount = 1;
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
        }
        // 写盘挪到锁外：以前是握着 MEM 锁写文件，别的线程想读一条缓存的元数据，
        // 得先等这次磁盘写完。
        saveDisk();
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
        // 先在锁里把内容拼成一份快照，再出锁写文件：既不会边写边被别的线程改，
        // 也不让别人陪着等磁盘。
        StringBuilder sb = new StringBuilder();
        synchronized (MEM) {
            for (java.util.Map.Entry<String, GgufMeta> e : MEM.entrySet()) {
                sb.append(e.getKey()).append('\t').append(pack(e.getValue())).append('\n');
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
    }

    private static String pack(GgufMeta m) {
        return "3|" + (m.ok ? 1 : 0) + "|" + m.layers + "|" + m.kvHeads + "|" + m.qHeads + "|" + m.headDim
                + "|" + m.embd + "|" + m.ctxTrain + "|" + m.vocab + "|" + nz(m.quant) + "|"
                + nz(m.templateKind) + "|" + m.templateChars + "|" + (m.multimodal ? 1 : 0) + "|"
                + nz(m.arch) + "|" + m.kLen + "|" + m.vLen + "|" + m.nff + "|" + m.slidingWindow
                + "|" + m.swaPeriod + "|" + m.fullAttnInterval + "|" + m.nextnPredict
                + "|" + m.sharedKvLayers + "|" + m.ssmConvKernel + "|" + m.ssmStateSize
                + "|" + m.ssmInnerSize + "|" + m.ssmGroupCount + "|" + m.shortconvLCache
                + "|" + joinArr(m.kvHeadsPerLayer) + "|" + joinArr(m.swaPerLayer)
                + "|" + joinArr(m.recurrentPerLayer)
                + "|" + m.poolingType + "|" + m.experts;
    }

    private static String joinArr(int[] a) {
        if (a == null || a.length == 0) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < a.length; i++) {
            if (i > 0) sb.append(',');
            sb.append(a[i]);
        }
        return sb.toString();
    }

    /** 老版本缓存没带版本号，长度也短：直接当没命中，重新读一次文件头即可。 */
    private static int[] splitArr(String s) {
        if (s == null || s.length() == 0) return null;
        String[] p = s.split(",");
        int[] out = new int[p.length];
        try {
            for (int i = 0; i < p.length; i++) out[i] = Integer.parseInt(p[i].trim());
        } catch (Throwable t) {
            return null;
        }
        return out;
    }

    private static String nz(String s) {
        return s == null ? "" : s.replace("|", " ");
    }

    private static GgufMeta unpack(String s) {
        try {
            String[] p = s.split("\\|", -1);
            if (p.length < 13 || !("2".equals(p[0]) || "3".equals(p[0]))) return null;
            GgufMeta m = new GgufMeta();
            m.ok = "1".equals(p[1]);
            m.layers = Integer.parseInt(p[2]);
            m.kvHeads = Integer.parseInt(p[3]);
            m.qHeads = Integer.parseInt(p[4]);
            m.headDim = Integer.parseInt(p[5]);
            m.embd = Integer.parseInt(p[6]);
            m.ctxTrain = Integer.parseInt(p[7]);
            m.vocab = Integer.parseInt(p[8]);
            m.quant = p[9];
            m.templateKind = p[10];
            m.templateChars = Integer.parseInt(p[11]);
            m.multimodal = "1".equals(p[12]);
            m.arch = p[13];
            if (p.length >= 29) {
                m.kLen = Integer.parseInt(p[14]);
                m.vLen = Integer.parseInt(p[15]);
                m.nff = Integer.parseInt(p[16]);
                m.slidingWindow = Integer.parseInt(p[17]);
                m.swaPeriod = Integer.parseInt(p[18]);
                m.fullAttnInterval = Integer.parseInt(p[19]);
                m.nextnPredict = Integer.parseInt(p[20]);
                m.sharedKvLayers = Integer.parseInt(p[21]);
                m.ssmConvKernel = Integer.parseInt(p[22]);
                m.ssmStateSize = Integer.parseInt(p[23]);
                m.ssmInnerSize = Integer.parseInt(p[24]);
                m.ssmGroupCount = Integer.parseInt(p[25]);
                m.shortconvLCache = Integer.parseInt(p[26]);
                m.kvHeadsPerLayer = splitArr(p[27]);
                m.swaPerLayer = splitArr(p[28]);
                m.recurrentPerLayer = splitArr(p[29]);
            }
            if (p.length >= 32) {
                m.poolingType = Integer.parseInt(p[30]);
                m.experts = Integer.parseInt(p[31]);
            }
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

    /** 各种整型都能当元数据用。只认 uint32 会把写成 uint16/int32 的模型元数据整段丢掉。 */
    private static boolean isIntType(int t) {
        return t == T_UINT8 || t == T_INT8 || t == T_UINT16 || t == T_INT16
                || t == T_UINT32 || t == T_INT32 || t == T_UINT64 || t == T_INT64;
    }

    /** 读「逐层标记」数组：可能是 0/1 整数，也可能是 true/false。 */
    private static int[] readPattern(java.io.RandomAccessFile raf, int et, long n) throws java.io.IOException {
        if (n <= 0 || n > 4096) {
            skip(raf, fixedSize(et) * (int) Math.min(n, 1 << 20));
            return null;
        }
        int[] out = new int[(int) n];
        for (int i = 0; i < out.length; i++) {
            if (et == T_BOOL) out[i] = raf.readUnsignedByte() != 0 ? 1 : 0;
            else if (et == T_UINT8) out[i] = raf.readUnsignedByte();
            else if (et == T_INT8) out[i] = raf.readByte();
            else if (et == T_UINT16) out[i] = raf.readUnsignedShort();
            else if (et == T_INT16) out[i] = raf.readShort();
            else if (et == T_UINT32) out[i] = readU32(raf);
            else if (et == T_INT32) out[i] = readI32(raf);
            else if (et == T_UINT64 || et == T_INT64) out[i] = (int) readU64(raf);
            else {
                skip(raf, fixedSize(et));
                out[i] = 0;
            }
        }
        return out;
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

    private static String quantName(int ft) {
        // 原来这张表整体错位了几个位置（7 当 Q8_0、18 当 Q6_K），文件里写着 Q4_K_M 的模型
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
