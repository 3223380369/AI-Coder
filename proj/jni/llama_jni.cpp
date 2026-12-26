#include <jni.h>
#include <android/log.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <string>
#include <vector>

#include "llama.h"
// 多模态：llama.cpp 官方的 mtmd（与 Ollama 视觉能力同一个底层）。
// 文本走原来的纯 token 路径，图片走「位图 → 视觉补丁 → 一次喂进 KV」的路径。
#include "mtmd.h"
#include "mtmd-helper.h"

#define TAG "llamajni"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO,  TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, TAG, __VA_ARGS__)

static std::mutex g_err_mu;
static std::string g_last_error;

// 把 llama.cpp / ggml 自己的日志接到 logcat。
// 为什么要接：KV 缓存到底分配了多少、每个缓冲多大、上下文被谁截断，这些只有底层自己
// 报的数字才算数。以前这些日志全丢进 /dev/null，所谓「内存预演」就只能靠公式推，
// 对不上也没法核。接出来之后，预估和真值能直接摆在一起比。
static void llama_log_to_logcat(enum ggml_log_level level, const char * text, void * /*user*/) {
    if (text == nullptr) return;
    int prio = (level == GGML_LOG_LEVEL_ERROR) ? ANDROID_LOG_ERROR
             : (level == GGML_LOG_LEVEL_WARN) ? ANDROID_LOG_WARN
             : ANDROID_LOG_INFO;
    __android_log_write(prio, "llamacpp", text);
}

static void install_llama_log() {
    static std::atomic<bool> done{false};
    bool want = false;
    if (!done.load()) {
        bool expected = false;
        if (done.compare_exchange_strong(expected, true)) want = true;
    }
    if (want) llama_log_set(llama_log_to_logcat, nullptr);
}

static void set_err(const std::string & s) {
    std::lock_guard<std::mutex> lk(g_err_mu);
    g_last_error = s;
    LOGE("%s", s.c_str());
}

// 把 token 片段里的换行/控制字符转义，日志才能一行看完（否则被截断，看不出分叉内容）
static std::string esc(const char * s) {
    std::string r;
    for (const char * p = s; *p; ++p) {
        unsigned char c = (unsigned char) *p;
        if (c == '\n') r += "\\n";
        else if (c == '\r') r += "\\r";
        else if (c == '\t') r += "\\t";
        else if (c < 32) { char b[8]; snprintf(b, sizeof(b), "\\x%02x", c); r += b; }
        else r += (char) c;
    }
    return r;
}

struct Engine {
    llama_model * model = nullptr;
    llama_context * ctx = nullptr;
    const llama_vocab * vocab = nullptr;

    // 视觉：mtmd 上下文（加载了 mmproj 才有）+ 上一轮图片占用的位置
    mtmd_context * mctx = nullptr;
    int32_t pos_base = 0;      // 生成阶段位置 = pos_base + cache.size()
    // 非空时表示这一轮是「接着已有缓存往后接一段」，不是把完整提示词重新喂一遍。
    // 这样可以完全避开重新分词历史带来的断词差异。
    std::string append_delta;
    bool cache_dirty = false;  // 上一轮含图片：KV 里是图 + token 混排，下一轮必须先清空

    std::mutex mu;
    std::string out;
    std::atomic<bool> stop{false};

    // 增量上下文：seq 0 的 KV 缓存当前对应的 token 序列。
    // 每轮只把「新加的那几十个 token」喂进去，不再重算整段历史。
    std::vector<llama_token> cache;
    std::string stats;
};

// 批大小：不再写死 512。大内存/多核机型可以一次喂更多 token，prefill 明显更快。
static std::atomic<int> g_batch{512};

extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nSetBatch(JNIEnv *, jclass, jint b) {
    if (b < 32) b = 32;
    if (b > 2048) b = 2048;
    g_batch.store(b);
    LOGI("batch set to %d", b);
}

static std::string jstr(JNIEnv * env, jstring s) {
    if (s == nullptr) return std::string();
    const char * c = env->GetStringUTFChars(s, nullptr);
    std::string r = c ? std::string(c) : std::string();
    if (c) env->ReleaseStringUTFChars(s, c);
    return r;
}

// 显式设置 position 的批量 decode：续写时必须指定 pos，不能用 llama_batch_get_one（它把 pos 从 0 排）
static bool decode_range(Engine * e, const llama_token * toks, int32_t n, int32_t pos0, bool logits_last) {
    if (n <= 0) return true;
    llama_batch b = llama_batch_init(n, 0, 1);
    for (int32_t i = 0; i < n; i++) {
        b.token[i]     = toks[i];
        b.pos[i]       = pos0 + i;
        b.n_seq_id[i]  = 1;
        b.seq_id[i][0] = 0;
        b.logits[i]    = (logits_last && i == n - 1) ? 1 : 0;
    }
    b.n_tokens = n;
    int rc = llama_decode(e->ctx, b);
    llama_batch_free(b);
    if (rc != 0) {
        LOGI("decode FAIL rc=%d pos0=%d n=%d cache=%zu ctx_used=%d", rc, pos0, n,
             e->cache.size(), (int) llama_n_ctx(e->ctx));
    }
    return rc == 0;
}

// 把提示词喂进 KV：先找和缓存的最长公共前缀，只解码分歧的尾巴
static bool prefill(Engine * e, const std::vector<llama_token> & toks, int32_t * reused) {
    llama_memory_t mem = llama_get_memory(e->ctx);

    // 上一轮喂过图片：KV 里是「图向量 + token」混排，和文本 token 序列对不上，
    // 前缀匹配毫无意义，必须先整段清掉，否则这一轮会接着图片的位置继续算，输出直接乱。
    if (e->cache_dirty) {
        llama_memory_clear(mem, true);
        e->cache.clear();
        e->pos_base = 0;
        e->cache_dirty = false;
    }

    size_t common = 0;
    while (common < toks.size() && common < e->cache.size() && toks[common] == e->cache[common]) {
        common++;
    }
    if (common < e->cache.size() && common < toks.size()) {
        char b0[96] = {0}, b1[96] = {0}, b2[96] = {0};
        llama_token_to_piece(e->vocab, e->cache[common > 0 ? common - 1 : 0], b0, sizeof(b0), 0, false);
        llama_token_to_piece(e->vocab, e->cache[common], b1, sizeof(b1), 0, false);
        llama_token_to_piece(e->vocab, toks[common], b2, sizeof(b2), 0, false);
        LOGI("prefix split at %zu: prev=[%s] old=[%s] new=[%s]",
             common, esc(b0).c_str(), esc(b1).c_str(), esc(b2).c_str());
    }
    // 全部命中时也要把最后一个 token 重算一次，否则拿不到 logits
    if (common == toks.size() && common > 0) common--;

    // 只做「纯追加」复用：新提示词必须以旧缓存整段为前缀，才接着往下喂。
    // 以前是「删掉缓存中间一段再接着解码」，但在部分机上那次删除不生效，
    // 于是从已占用的位置再解码直接失败，整段退回重算（实测每轮 70 秒、复用永远是 0）。
    // 这里改成：前缀没完整覆盖旧缓存时一律整段清掉重来，宁可多算一次也不出错。
    // 新提示词在旧缓存中途就分叉时（最常见：上一轮结束的收尾 token 与本轮重新分词
    // 差一格），保留能对上的公共前缀，只砍掉后面的部分，不再整段清空。
    // 若这台机上「砍后半段」不生效，后面的 decode 会失败，由调用方兜底整段重来，
    // 行为不会比原来差。
    if (common != e->cache.size()) {
        if (common > 0) {
            bool rmok = llama_memory_seq_rm(mem, 0, (llama_pos) common, -1);
            LOGI("seq_rm(%zu) -> %d (cache was %zu)", common, (int) rmok, e->cache.size());
            e->cache.resize((size_t) common);
            // pos_base 是「缓存之外的前置占位」（只有媒体轮才非 0），纯文本恒为 0
            e->pos_base = 0;
        } else {
            llama_memory_seq_rm(mem, 0, 0, -1);
            llama_memory_clear(mem, true);
            e->cache.clear();
            e->pos_base = 0;
        }
    }
    if (reused) *reused = (int32_t) common;

    const int32_t n_batch = g_batch.load();
    int32_t i = (int32_t) common;
    while (i < (int32_t) toks.size()) {
        if (e->stop) return true;
        int32_t chunk = std::min(n_batch, (int32_t) toks.size() - i);
        bool last = (i + chunk == (int32_t) toks.size());
        if (!decode_range(e, toks.data() + i, chunk, i, last)) return false;
        // 关键：把已经进 KV 的 token 记进 cache，否则生成阶段算出来的 pos 会从 0 开始，
        // 和提示词占用的位置冲突，llama_decode 直接失败，表现就是「只吐一两个字符就停」。
        e->cache.insert(e->cache.end(), toks.begin() + i, toks.begin() + i + chunk);
        i += chunk;
    }
    return true;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_LlmEngine_nLastError(JNIEnv * env, jclass) {
    std::lock_guard<std::mutex> lk(g_err_mu);
    return env->NewStringUTF(g_last_error.c_str());
}

// 模型真实结构：层数 / KV 头数 / 头维 / 原生上下限 / 权重体积。
// 有了这些数字，Java 侧算 KV 缓存就不再按某个固定型号猜（原来写死 78KB/token 是按 Qwen3-4B 估的）。
extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_LlmEngine_nModelInfo(JNIEnv * env, jclass, jlong h) {
    Engine * e = (Engine *) h;
    if (e == nullptr || e->model == nullptr) return env->NewStringUTF("");
    int32_t nLayer = llama_model_n_layer(e->model);
    int32_t nHead = llama_model_n_head(e->model);
    int32_t nHeadKv = llama_model_n_head_kv(e->model);
    int32_t nEmbd = llama_model_n_embd(e->model);
    int32_t ctxTrain = llama_model_n_ctx_train(e->model);
    uint64_t size = llama_model_size(e->model);
    uint64_t params = llama_model_n_params(e->model);
    // 头维不能拿 embd/head 估：Qwen3.5 这类模型 key_length 与 attention 头数无关，
    // 用 embd/nHead 会算出 160，而真实 K/V 维是 256，KV 预算会低估约 37%。
    // 按 GGUF 元数据读 <arch>.attention.key_length / value_length，读不到才回退估算法。
    char arch[128] = {0};
    if (llama_model_meta_val_str(e->model, "general.architecture", arch, sizeof(arch)) < 0) {
        arch[0] = '\0';
    }
    int32_t kLen = 0, vLen = 0;
    if (arch[0]) {
        char key[192];
        char val[64];
        snprintf(key, sizeof(key), "%s.attention.key_length", arch);
        if (llama_model_meta_val_str(e->model, key, val, sizeof(val)) > 0) kLen = atoi(val);
        snprintf(key, sizeof(key), "%s.attention.value_length", arch);
        if (llama_model_meta_val_str(e->model, key, val, sizeof(val)) > 0) vLen = atoi(val);
    }
    // 单头维：K/V 相等时就是它本身；不等时取两者平均（Java 侧按 (K+V) 算总 KV）。
    int32_t headDim = 0;
    if (kLen > 0 && vLen > 0) headDim = (kLen + vLen) / 2;
    else if (kLen > 0) headDim = kLen;
    else if (vLen > 0) headDim = vLen;
    else if (nHead > 0) headDim = nEmbd / nHead;
    char buf[320];
    snprintf(buf, sizeof(buf), "%d|%d|%d|%d|%d|%llu|%llu|%d|%d|%d",
             (int) nLayer, (int) nHeadKv, (int) headDim, (int) nEmbd, (int) ctxTrain,
             (unsigned long long) size, (unsigned long long) params,
             (int) nHead, (int) kLen, (int) vLen);
    LOGI("model info: %s (arch=%s)", buf, arch[0] ? arch : "?");
    return env->NewStringUTF(buf);
}

// 模型自带的对话模板：长度 / 识别出的模板类型 / 原文前 600 字符（换行转义）。
// 换成没见过的 gguf 时，先看这一行就知道「是我们模板拼错了」还是「模型本身不行」。
extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_LlmEngine_nTemplateInfo(JNIEnv * env, jclass, jlong h) {
    Engine * e = (Engine *) h;
    if (e == nullptr || e->model == nullptr) return env->NewStringUTF("");
    const char * tmpl = llama_model_chat_template(e->model, nullptr);

    std::string raw = tmpl ? std::string(tmpl) : std::string();
    std::string kind = "none";
    if (!raw.empty()) {
        // 和 llama.cpp 自己的识别逻辑保持一致：先按名字，再按标记
        const char * markers[][2] = {
                {"<|im_start|>",  "chatml"},
                {"<|start_header_id|>", "llama3"},
                {"<start_of_turn>", "gemma"},
                {"[INST]",        "mistral"},
                {"<|begin_of_text|>", "llama3"},
                {"<|user|>",      "custom"},
                {"<|start|>",     "custom"},
                {"{%- if tools",  "tools-jinja"},
                {"tool_calls",    "tools-jinja"},
        };
        kind = "custom";
        for (auto & m : markers) {
            if (raw.find(m[0]) != std::string::npos) { kind = m[1]; break; }
        }
    }

    std::string head = raw.substr(0, 600);
    std::string esc;
    for (char c : head) {
        if (c == '\n') esc += "\\n";
        else if (c == '\r') esc += "\\r";
        else esc += c;
    }

    char buf[64];
    snprintf(buf, sizeof(buf), "%zu|", raw.size());
    std::string out = buf;
    out += kind + "|" + esc;
    LOGI("chat template: %s", out.c_str());
    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_LlmEngine_nStats(JNIEnv * env, jclass, jlong h) {    Engine * e = (Engine *) h;
    if (e == nullptr) return env->NewStringUTF("");
    std::string s;
    {
        std::lock_guard<std::mutex> lk(e->mu);
        s = e->stats;
    }
    return env->NewStringUTF(s.c_str());
}

extern "C" JNIEXPORT jlong JNICALL
Java_com_codeagent_local_LlmEngine_nLoad(JNIEnv * env, jclass, jstring path, jint n_ctx, jint n_threads) {
    std::string p = jstr(env, path);
    LOGI("load model: %s ctx=%d threads=%d", p.c_str(), n_ctx, n_threads);

    llama_backend_init();
    install_llama_log();

    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;

    llama_model * model = llama_model_load_from_file(p.c_str(), mp);
    if (model == nullptr) {
        set_err("无法加载模型文件：" + p);
        return 0;
    }

    llama_context_params cp = llama_context_default_params();
    cp.n_ctx           = (uint32_t) n_ctx;
    cp.n_batch         = (uint32_t) g_batch.load();
    cp.n_ubatch        = (uint32_t) std::min(g_batch.load(), 1024);
    // 参考公开项目的实测配置：flash attention + KV 量化到 q8_0，
    // KV 内存大约砍半，同样的内存可以开两倍上下文。
    cp.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_ENABLED;
    cp.type_k          = GGML_TYPE_Q8_0;
    cp.type_v          = GGML_TYPE_Q8_0;
    cp.n_threads       = n_threads;
    cp.n_threads_batch = n_threads;
    cp.no_perf         = true;

    llama_context * ctx = llama_init_from_model(model, cp);
    if (ctx == nullptr) {
        llama_model_free(model);
        set_err("创建上下文失败（内存不足？试试把 n_ctx 或模型调小）");
        return 0;
    }

    Engine * e = new Engine();
    e->model = model;
    e->ctx = ctx;
    e->vocab = llama_model_get_vocab(model);
    return (jlong) e;
}

extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nFree(JNIEnv *, jclass, jlong h) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return;
    if (e->mctx) {
        mtmd_free(e->mctx);
        e->mctx = nullptr;
    }
    if (e->ctx) llama_free(e->ctx);
    if (e->model) llama_model_free(e->model);
    delete e;
}

// 加载视觉投影器（mmproj）。它必须和主模型配套：架构不匹配会直接返回 nullptr。
// 返回 "ok|<marker>|<vision 0/1>|<audio 0/1>"，失败返回空串并写 last_error。
extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_LlmEngine_nLoadMmproj(JNIEnv * env, jclass, jlong h, jstring jpath,
                                              jint n_threads) {
    Engine * e = (Engine *) h;
    if (e == nullptr || e->model == nullptr) return env->NewStringUTF("");
    std::string path = jstr(env, jpath);
    if (path.empty()) return env->NewStringUTF("");
    if (e->mctx) {
        mtmd_free(e->mctx);
        e->mctx = nullptr;
    }
    mtmd_context_params p = mtmd_context_params_default();
    p.use_gpu = false;                 // 我们只编了 CPU backend
    p.print_timings = false;
    p.n_threads = n_threads > 0 ? (int) n_threads : 4;
    p.warmup = false;                  // 首次用图时再预热，别把加载时间拖长
    mtmd_context * m = mtmd_init_from_file(path.c_str(), e->model, p);
    if (m == nullptr) {
        set_err("mmproj 加载失败：文件损坏或与主模型架构不匹配（" + path + "）");
        return env->NewStringUTF("");
    }
    e->mctx = m;
    const char * mk = mtmd_get_marker(m);
    char buf[256];
    snprintf(buf, sizeof(buf), "ok|%s|%d|%d", mk ? mk : "",
             mtmd_support_vision(m) ? 1 : 0, mtmd_support_audio(m) ? 1 : 0);
    LOGI("mmproj loaded: %s", buf);
    return env->NewStringUTF(buf);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_LlmEngine_nFormatChat(JNIEnv * env, jclass, jlong h,
                                              jobjectArray roles, jobjectArray contents,
                                              jboolean add_assistant, jboolean no_think) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return env->NewStringUTF("");

    jsize n = env->GetArrayLength(roles);
    jsize nc = contents ? env->GetArrayLength(contents) : 0;
    if (nc < n) n = nc;

    std::vector<std::string> rs(n), cs(n);
    for (jsize i = 0; i < n; i++) {
        jstring jr = (jstring) env->GetObjectArrayElement(roles, i);
        jstring jc = (jstring) env->GetObjectArrayElement(contents, i);
        rs[i] = jstr(env, jr);
        cs[i] = jstr(env, jc);
        env->DeleteLocalRef(jr);
        env->DeleteLocalRef(jc);
    }

    std::vector<char> buf(8192);
    const char * tmpl = llama_model_chat_template(e->model, nullptr);

    // 关闭思考：一律不再往提示词尾部硬塞「空的思考块」。
    // 教训有两次：
    //   1) 早先看模型描述里有没有 Qwen3 就塞，非千问模型被塞进它不认识的标签，回答直接跑偏；
    //   2) 后来改成看模板里有没有 think 字样，可 Qwen3-4B-Instruct-2507 的模板里
    //      只是「历史助手消息要不要拆思考」的逻辑，生成口本身只有 <|im_start|>assistant，
    //      被我们塞了一个空的结束块，模型认为这轮已经答完，当场收尾——实测连续三轮一个字不出。
    // 现在按各家通用做法走软开关：模板自己声明了思考（含 enable_thinking / 思考标签）才在
    // 最后一条用户消息尾巴上加 /no_think，提示词结构完全交给模型自带的模板决定。
    bool think_model = false;
    {
        std::string t = tmpl ? std::string(tmpl) : std::string();
        // 只认「模板里带 enable_thinking 开关」这一类（千问 3 思考版、以及照着这套写法做的模型）。
        // 模板里出现思考标签只说明它在拼历史消息时怎么处理思考，不代表它生成口要预填东西。
        if (t.find("enable_thinking") != std::string::npos) {
            think_model = true;
        }
    }
    const bool no_think_on = (no_think == JNI_TRUE) && think_model;
    if (no_think_on) {
        for (jsize i = n - 1; i >= 0; i--) {
            if (rs[i] != "user") continue;
            if (cs[i].find("no_think") == std::string::npos) cs[i] += " /no_think";
            break;
        }
    }

    std::vector<llama_chat_message> msgs(n);
    for (jsize i = 0; i < n; i++) {
        msgs[i].role    = rs[i].c_str();
        msgs[i].content = cs[i].c_str();
    }

    int32_t need = llama_chat_apply_template(tmpl, msgs.data(), (size_t) n,
                                             add_assistant == JNI_TRUE, buf.data(), (int32_t) buf.size());
    bool fell_back = false;
    if (need < 0 && tmpl != nullptr) {
        // 模型自带模板不受支持时退回 chatml（Qwen 系列都是 chatml 兼容）
        tmpl = "chatml";
        fell_back = true;
        need = llama_chat_apply_template(tmpl, msgs.data(), (size_t) n,
                                         add_assistant == JNI_TRUE, buf.data(), (int32_t) buf.size());
    }
    if (need < 0) return env->NewStringUTF("");
    if (need > (int32_t) buf.size()) {
        buf.resize((size_t) need + 16);
        need = llama_chat_apply_template(tmpl, msgs.data(), (size_t) n,
                                         add_assistant == JNI_TRUE, buf.data(), (int32_t) buf.size());
        if (need < 0) return env->NewStringUTF("");
    }
    std::string out(buf.data(), (size_t) need);
    // 提示词尾部保持模板原样，不再追加任何标签（理由见上面的注释）。
    LOGI("formatChat: msgs=%d fellBack=%d thinkModel=%d noThink=%d outLen=%zu",
         (int) n, (int) fell_back, (int) think_model, (int) no_think_on, out.size());
    return env->NewStringUTF(out.c_str());
}

// 两个入口（纯文本 / 带图）共用同一段生成逻辑
static void run_generate(Engine * e, const std::string & p, const std::string & imagePath,
                         const float * audio, size_t n_audio,
                         int max_tokens, float temp, float top_p, int top_k,
                         float repeat, int seed);

// 把一段新增文本直接接在已有缓存后面（不重新分词历史）。
// 前提：缓存里已经是完整历史；只把“本轮新增加的那一小段”分词后追加。
static bool append_prefill(Engine * e, const std::string & d, int32_t * reused) {
    if (d.empty()) return false;
    if (e->cache.empty()) return false;          // 没有历史可接，必须走全量
    std::vector<llama_token> toks(d.size() + 64);
    int n = llama_tokenize(e->vocab, d.c_str(), (int32_t) d.size(), toks.data(),
                           (int32_t) toks.size(), false, false);
    if (n < 0) {
        toks.resize((size_t) (-n) + 8);
        n = llama_tokenize(e->vocab, d.c_str(), (int32_t) d.size(), toks.data(),
                           (int32_t) toks.size(), false, false);
    }
    if (n <= 0) return false;
    toks.resize(n);
    int32_t before = (int32_t) e->cache.size();
    const int32_t n_batch = g_batch.load();
    int32_t i = 0;
    while (i < n) {
        if (e->stop) break;
        int32_t chunk = std::min(n_batch, n - i);
        bool last = (i + chunk == n);
        int32_t p0 = e->pos_base + (int32_t) e->cache.size();
        if (!decode_range(e, toks.data() + i, chunk, p0, last)) {
            LOGI("append decode FAIL at %d (delta toks=%d, cache=%d)", i, n, before);
            return false;
        }
        e->cache.insert(e->cache.end(), toks.begin() + i, toks.begin() + i + chunk);
        i += chunk;
    }
    if (reused) *reused = before;
    LOGI("append ok: delta toks=%d, cache %d -> %zu", n, before, e->cache.size());
    return true;
}

// 接着已有缓存往后喂一段新内容：这里只登记“本轮要接哪段”，真正解码在生成入口里做。
extern "C" JNIEXPORT jboolean JNICALL
Java_com_codeagent_local_LlmEngine_nAppend(JNIEnv * env, jclass, jlong h, jstring jdelta) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return JNI_FALSE;
    std::string s = jstr(env, jdelta);
    // 只登记，不加锁：真正的解码在生成入口里、由它自己的锁保护
    e->append_delta = s;
    LOGI("append scheduled: %zu chars", s.size());
    return JNI_TRUE;
}

extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nGenerate(JNIEnv * env, jclass, jlong h, jstring prompt,
                                             jint max_tokens, jfloat temp, jfloat top_p,
                                             jint top_k, jfloat repeat, jint seed) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return;
    std::string p = jstr(env, prompt);
    run_generate(e, p, std::string(), nullptr, 0, (int) max_tokens, temp, top_p, (int) top_k,
                 repeat, (int) seed);
}

// 带图生成：prompt 里必须含图片占位符（mtmd 的 marker，默认 <__media__>），
// 其余参数与纯文本一致，生成阶段完全复用。
extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nGenerateImg(JNIEnv * env, jclass, jlong h, jstring prompt,
                                                jstring image,
                                                jint max_tokens, jfloat temp, jfloat top_p,
                                                jint top_k, jfloat repeat, jint seed) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return;
    std::string p = jstr(env, prompt);
    std::string ip = jstr(env, image);
    run_generate(e, p, ip, nullptr, 0, (int) max_tokens, temp, top_p, (int) top_k, repeat, (int) seed);
}

// 带音频生成：pcm 是模型采样率（Qwen2.5-Omni 是 16kHz）单声道 float。
// 音频走 mtmd 的音频编码器，模型直接“听”，不需要先转文字。
extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nGenerateAudio(JNIEnv * env, jclass, jlong h, jstring prompt,
                                                  jfloatArray jpcm,
                                                  jint max_tokens, jfloat temp, jfloat top_p,
                                                  jint top_k, jfloat repeat, jint seed) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return;
    std::string p = jstr(env, prompt);
    std::vector<float> pcm;
    if (jpcm != nullptr) {
        jsize n = env->GetArrayLength(jpcm);
        pcm.resize((size_t) n);
        if (n > 0) env->GetFloatArrayRegion(jpcm, 0, n, pcm.data());
    }
    run_generate(e, p, std::string(), pcm.empty() ? nullptr : pcm.data(), pcm.size(),
                 (int) max_tokens, temp, top_p, (int) top_k, repeat, (int) seed);
}

// 图片 + 音频同一轮：只有 Omni 类投影器（同时支持视觉+音频）能用。提示词里两个 marker 按
// 「先图后音」顺序出现，位图数组也按这个顺序传下去。
extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nGenerateMulti(JNIEnv * env, jclass, jlong h, jstring prompt,
                                                  jstring image, jfloatArray jpcm,
                                                  jint max_tokens, jfloat temp, jfloat top_p,
                                                  jint top_k, jfloat repeat, jint seed) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return;
    std::string p = jstr(env, prompt);
    std::string ip = jstr(env, image);
    std::vector<float> pcm;
    if (jpcm != nullptr) {
        jsize n = env->GetArrayLength(jpcm);
        pcm.resize((size_t) n);
        if (n > 0) env->GetFloatArrayRegion(jpcm, 0, n, pcm.data());
    }
    run_generate(e, p, ip, pcm.empty() ? nullptr : pcm.data(), pcm.size(),
                 (int) max_tokens, temp, top_p, (int) top_k, repeat, (int) seed);
}

// 模型音频采样率（Qwen2.5-Omni = 16000）。拿不到就返回 0。
extern "C" JNIEXPORT jint JNICALL
Java_com_codeagent_local_LlmEngine_nAudioSampleRate(JNIEnv *, jclass, jlong h) {
    Engine * e = (Engine *) h;
    if (e == nullptr || e->mctx == nullptr) return 0;
    return (jint) mtmd_get_audio_sample_rate(e->mctx);
}

// 图片最长边超过这个就缩：大多数视觉编码器内部还会再缩，原图直接喂纯属浪费内存。
// 手机可用内存只有几个 G，一张 4000x3000 的照片解码成 RGB 就是 36MB，加上预处理副本能吃掉上百兆。
static mtmd_bitmap * load_bitmap_fit(mtmd_context * mctx, const std::string & path, std::string & err) {
    mtmd_helper_init_opt opt = mtmd_helper_init_opt_default();
    struct mtmd_helper_bitmap_wrapper w =
            mtmd_helper_bitmap_init_from_file(mctx, path.c_str(), false, opt);
    if (w.bitmap == nullptr) {
        err = "图片解码失败（只支持 jpg/png/bmp 等常见格式）：" + path;
        return nullptr;
    }
    return w.bitmap;
}

static void run_generate(Engine * e, const std::string & p, const std::string & imagePath,
                         const float * audio, size_t n_audio,
                         int max_tokens, float temp, float top_p, int top_k,
                         float repeat, int seed) {
    if (e == nullptr) return;

    e->stop = false;
    {
        std::lock_guard<std::mutex> lk(e->mu);
        e->out.clear();
    }

    if (p.empty()) {
        set_err("提示词为空");
        return;
    }

    const int32_t n_ctx = (int32_t) llama_n_ctx(e->ctx);
    bool reset = false;
    int32_t reused = 0;
    int32_t diag_prompt_toks = 0;
    int32_t diag_cache_before = (int32_t) e->cache.size();
    int32_t diag_first_new = -1;
    int32_t diag_first_old = e->cache.empty() ? -1 : (int32_t) e->cache[0];
    double prefill_ms = 0;
    bool audio_turn = n_audio > 0 && e->mctx != nullptr;
    bool image_turn = !imagePath.empty() && e->mctx != nullptr;
    // 有音频数据但没有音频能力：明确报错，别静默退化成“模型没听见还硬答”
    if (n_audio > 0 && e->mctx == nullptr) {
        set_err("这轮带了音频，但没挂投影器（mmproj），无法听音频");
        return;
    }
    if (audio_turn && !mtmd_support_audio(e->mctx)) {
        set_err("当前投影器不支持音频输入（需要用 Qwen2.5-Omni 配套的 mmproj）");
        return;
    }
    if (image_turn && !mtmd_support_vision(e->mctx)) {
        set_err("这个 mmproj 不支持图片输入（可能是纯音频/纯文本投影器）");
        return;
    }
    // 图音同轮：只有 Omni 那种「一个投影器同时支持视觉和音频」才可能成立，
    // 这时两个 bitmap 一起 tokenize，提示词里要按「先图后音」的顺序放两个 marker。
    bool both = audio_turn && image_turn;
    bool vision_turn = (image_turn || audio_turn) && e->mctx != nullptr;

    auto t0 = std::chrono::steady_clock::now();
    if (vision_turn) {
        // ---------------- 多模态：位图/音频 + 含 marker 的提示词 → chunk 序列 → 一次性 eval
        std::string err;
        std::vector<mtmd_bitmap *> bmps;
        if (image_turn) {
            mtmd_bitmap * b = load_bitmap_fit(e->mctx, imagePath, err);
            if (b == nullptr) {
                set_err(err);
                return;
            }
            bmps.push_back(b);
        }
        if (audio_turn) {
            mtmd_bitmap * a = mtmd_bitmap_init_from_audio(n_audio, audio);
            if (a == nullptr) {
                for (size_t i = 0; i < bmps.size(); i++) mtmd_bitmap_free(bmps[i]);
                set_err("音频数据无效（0 采样或内存不足）");
                return;
            }
            bmps.push_back(a);
        }
        mtmd_input_text it;
        it.text = p.c_str();
        it.text_len = p.size();
        it.add_special = true;
        it.parse_special = true;

        mtmd_input_chunks * chunks = mtmd_input_chunks_init();
        std::vector<const mtmd_bitmap *> cptrs(bmps.size());
        for (size_t i = 0; i < bmps.size(); i++) cptrs[i] = bmps[i];
        int32_t tr = mtmd_tokenize(e->mctx, chunks, &it,
                                   bmps.empty() ? nullptr : cptrs.data(), cptrs.size());
        if (tr != 0) {
            mtmd_input_chunks_free(chunks);
            for (size_t i = 0; i < bmps.size(); i++) mtmd_bitmap_free(bmps[i]);
            set_err((both ? "图片+音频" : (audio_turn ? "音频" : "图片")) + std::string("分词失败（")
                    + std::to_string(tr) + "）：提示词里的占位符数量/顺序不对，需要 "
                    + std::to_string(bmps.size()) + " 个 " + mtmd_get_marker(e->mctx));
            return;
        }
        llama_memory_clear(llama_get_memory(e->ctx), true);
        e->cache.clear();

        uint32_t bx = bmps.empty() ? 0 : mtmd_bitmap_get_nx(bmps[0]);
        uint32_t by = bmps.empty() ? 0 : mtmd_bitmap_get_ny(bmps[0]);
        llama_pos np = 0;
        auto t_vis0 = std::chrono::steady_clock::now();
        int32_t er = mtmd_helper_eval_chunks(e->mctx, e->ctx, chunks, 0, 0,
                                            g_batch.load(), true, &np);
        long long vis_ms = (long long) std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now() - t_vis0).count();
        size_t nchunk = mtmd_input_chunks_size(chunks);
        mtmd_input_chunks_free(chunks);
        for (size_t i = 0; i < bmps.size(); i++) mtmd_bitmap_free(bmps[i]);
        if (er != 0) {
            set_err((audio_turn ? "音频编码失败（" : "图片编码失败（") + std::to_string(er)
                    + "），可能文件太大或内存不足");
            LOGI("media eval failed: err=%d audio=%d img=%d nx=%u ny=%u vis_ms=%lld n_ctx=%d",
                 er, (int) audio_turn, (int) image_turn, bx, by, vis_ms, n_ctx);
            return;
        }
        LOGI("media ok: audio=%d img=%d n_bmp=%zu nx=%u ny=%u chunks=%zu n_past=%d eval_ms=%lld prompt=%zuB",
             (int) audio_turn, (int) image_turn, bmps.size(), bx, by, nchunk, (int) np, vis_ms, p.size());
        if (np >= n_ctx - 32) {
            set_err(std::string("媒体+提示词占满上下文（用了 ") + std::to_string((int) np) + " / "
                    + std::to_string(n_ctx) + "），请调大上下文或换更短的音/图");
            return;
        }
        // 媒体 + 提示词已经进 KV，位置推进到 np；token 缓存作废（下一轮要整段重算）
        e->pos_base = (int32_t) np;
        e->cache.clear();
        e->cache_dirty = true;   // 媒体已进 KV：下一轮文本请求先清空
        reused = 0;
        reset = true;
        LOGI("media turn: chunks=%zu, n_past=%d, prompt=%zu bytes", nchunk, (int) np, p.size());
    } else {
        // ---------------- 纯文本：老路径
        std::vector<llama_token> toks(p.size() + 32);
        int32_t m = llama_tokenize(e->vocab, p.c_str(), (int32_t) p.size(),
                                   toks.data(), (int32_t) toks.size(), true, true);
        if (m < 0 && m != INT32_MIN) {
            toks.resize((size_t) (-m) + 8);
            m = llama_tokenize(e->vocab, p.c_str(), (int32_t) p.size(),
                               toks.data(), (int32_t) toks.size(), true, true);
        }
        if (m <= 0) {
            set_err("分词失败（" + std::to_string(m) + "）");
            return;
        }
        toks.resize((size_t) m);
        diag_prompt_toks = (int32_t) toks.size();
        diag_first_new = toks.empty() ? -1 : (int32_t) toks[0];

        if ((int32_t) toks.size() + 16 >= n_ctx) {
            llama_memory_clear(llama_get_memory(e->ctx), true);
            e->cache.clear();
            e->pos_base = 0;
            reset = true;
        }
        bool pf_ok;
        if (!e->append_delta.empty() && !e->cache.empty()) {
            std::string delta = e->append_delta;
            e->append_delta.clear();
            pf_ok = append_prefill(e, delta, &reused);
            if (!pf_ok) {
                // 接续没成功就整段重来，结果不会比原来差，只是慢
                LOGI("append failed, fallback to full prefill");
                llama_memory_clear(llama_get_memory(e->ctx), true);
                e->cache.clear();
                e->pos_base = 0;
                reused = 0;
                reset = true;
                pf_ok = prefill(e, toks, &reused);
            }
        } else {
            e->append_delta.clear();
            pf_ok = prefill(e, toks, &reused);
            if (!pf_ok) {
                LOGI("prefill failed: toks=%zu, will clear and retry", toks.size());
                llama_memory_clear(llama_get_memory(e->ctx), true);
                e->cache.clear();
                e->pos_base = 0;
                reused = 0;
                reset = true;
                pf_ok = prefill(e, toks, &reused);
            }
        }
        if (!pf_ok) {
            set_err("处理提示词失败，可能超出上下文长度（当前 n_ctx=" + std::to_string(n_ctx) + "）");
            return;
        }
    }
    auto t1 = std::chrono::steady_clock::now();
    prefill_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    // ---------------- 采样链
    llama_sampler_chain_params sp = llama_sampler_chain_default_params();
    sp.no_perf = true;
    llama_sampler * smpl = llama_sampler_chain_init(sp);
    if (top_k > 0) llama_sampler_chain_add(smpl, llama_sampler_init_top_k(top_k));
    if (top_p > 0.0f && top_p < 1.0f) llama_sampler_chain_add(smpl, llama_sampler_init_top_p(top_p, 1));
    // 与 llama.cpp 默认链一致：min_p 0.05，过滤掉长尾垃圾 token
    llama_sampler_chain_add(smpl, llama_sampler_init_min_p(0.05f, 1));
    if (repeat > 1.0f) {
        llama_sampler_chain_add(smpl,
            llama_sampler_init_penalties(llama_vocab_n_tokens(e->vocab), 64, repeat, 0.0f, 0.0f));
    }
    if (temp > 0.0f) llama_sampler_chain_add(smpl, llama_sampler_init_temp(temp));
    // seed<=0 走随机；固定 seed 才能让"同问题同材料"得到一致答案（可复现）
    llama_sampler_chain_add(smpl, llama_sampler_init_dist(seed <= 0 ? LLAMA_DEFAULT_SEED : (uint32_t) seed));

    // ---------------- 逐 token 生成
    std::vector<char> pbuf(512);
    int generated = 0;
    std::string first_ids;
    while (generated < max_tokens) {
        if (e->stop) break;
        if ((int32_t) e->cache.size() + 1 >= n_ctx) break;

        llama_token id = llama_sampler_sample(smpl, e->ctx, -1);
        if (generated < 12) {
            char dbg[64];
            int dl = llama_token_to_piece(e->vocab, id, dbg, (int32_t) sizeof(dbg) - 1, 0, true);
            std::string piece = dl > 0 ? std::string(dbg, (size_t) dl) : std::string("<empty>");
            for (char & ch : piece) if (ch == '\n' || ch == '\r') ch = ' ';
            first_ids += std::to_string((int) id) + "[" + piece + "] ";
        }
        if (llama_vocab_is_eog(e->vocab, id)) break;
        // 有些蒸馏/转换模型没有把 <|im_end|> 标成 EOG，会一直生成到 max_tokens。
        // 和 PC 版保持同一套兜底停止符，避免回答后面拖出一长串乱码。
        {
            char sbuf[64];
            int32_t slen = llama_token_to_piece(e->vocab, id, sbuf, (int32_t) sizeof(sbuf) - 1, 0, true);
            if (slen > 0) {
                std::string piece(sbuf, (size_t) slen);
                if (piece == "<|im_end|>" || piece == "<|endoftext|>"
                    || piece == "</s>" || piece == "<eos>" || piece == "</text>") break;
            }
        }

        int32_t len = llama_token_to_piece(e->vocab, id, pbuf.data(), (int32_t) pbuf.size(), 0, false);
        if (len < 0) {
            pbuf.resize((size_t) (-len) + 8);
            len = llama_token_to_piece(e->vocab, id, pbuf.data(), (int32_t) pbuf.size(), 0, false);
        }
        if (len > 0) {
            std::lock_guard<std::mutex> lk(e->mu);
            e->out.append(pbuf.data(), (size_t) len);
        }
        generated++;

        int32_t pos = e->pos_base + (int32_t) e->cache.size();
        e->cache.push_back(id);
        if (!decode_range(e, &id, 1, pos, true)) {
            set_err("生成中断：位置 " + std::to_string(pos) + " 解码失败（上下文可能已满）");
            break;
        }
    }

    auto t2 = std::chrono::steady_clock::now();
    double gen_ms = std::chrono::duration<double, std::milli>(t2 - t1).count();
    double tps = gen_ms > 0 ? (generated * 1000.0 / gen_ms) : 0.0;

    char sbuf[512];
    snprintf(sbuf, sizeof(sbuf), "复用 %d tok · 提示 %.0f ms · %d tok · %.1f tok/s%s · 钩子 提示%d 旧缓存%d 上限%d 引擎%x 首词%d/%d",
             reused, prefill_ms, generated, tps, reset ? " · 已重置上下文" : "",
             diag_prompt_toks, diag_cache_before, n_ctx,
             (unsigned) ((uintptr_t) e & 0xffff),
             diag_first_new, diag_first_old);
    std::string stat_line = std::string(sbuf) + " · ids " + first_ids + " · err " + g_last_error;
    {
        std::lock_guard<std::mutex> lk(e->mu);
        stat_line += " · outlen " + std::to_string(e->out.size());
    }
    {
        std::lock_guard<std::mutex> lk(e->mu);
        e->stats = stat_line;
    }
    LOGI("%s", sbuf);

    llama_sampler_free(smpl);
}

// 结尾可能落在多字节 UTF-8 字符中间（分词是按字节切片的），先扣掉，
// 否则 NewStringUTF 拿到半个字符会直接返回空串，前端就表现为「模型没有产生输出」。
static std::string utf8_safe(const std::string & s) {
    size_t n = s.size();
    if (n == 0) return s;
    size_t i = n;
    while (i > 0 && ((unsigned char) s[i - 1] & 0xC0) == 0x80) i--;
    if (i == 0) return std::string();
    unsigned char c = (unsigned char) s[i - 1];
    size_t need = 1;
    if ((c & 0x80) == 0) need = 1;
    else if ((c & 0xE0) == 0xC0) need = 2;
    else if ((c & 0xF0) == 0xE0) need = 3;
    else if ((c & 0xF8) == 0xF0) need = 4;
    else return std::string();
    size_t have = n - (i - 1);
    if (have < need) return s.substr(0, i - 1);
    return s;
}

// 直接把原始字节交给 Java 侧按 UTF-8 解码：NewStringUTF 遇到半个多字节字符会返回空串，
// 表现就是「模型没有产生输出」，所以这里不再在 JNI 里转字符串。
extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_codeagent_local_LlmEngine_nSnapshot(JNIEnv * env, jclass, jlong h) {
    Engine * e = (Engine *) h;
    if (e == nullptr) return env->NewByteArray(0);
    std::string copy;
    {
        std::lock_guard<std::mutex> lk(e->mu);
        copy = e->out;
    }
    jbyteArray arr = env->NewByteArray((jsize) copy.size());
    if (arr != nullptr && !copy.empty()) {
        env->SetByteArrayRegion(arr, 0, (jsize) copy.size(), (const jbyte *) copy.data());
    }
    return arr;
}

extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nCancel(JNIEnv *, jclass, jlong h) {
    Engine * e = (Engine *) h;
    if (e) e->stop = true;
}

// === 向量模型（embedding）专用引擎 ===
// 与生成引擎完全分开：独立 model/ctx，n_ctx 只开 512（bge-small-zh 的窗口就是 512），
// 内存代价约几十 MB，不会挤占生成模型的 KV 空间。
struct EmbEngine {
    llama_model * model = nullptr;
    llama_context * ctx = nullptr;
    const llama_vocab * vocab = nullptr;
    int n_embd = 0;
    std::mutex mu;
};

extern "C" JNIEXPORT jlong JNICALL
Java_com_codeagent_local_LlmEngine_nLoadEmbed(JNIEnv * env, jclass, jstring path, jint n_ctx, jint n_threads) {
    std::string p = jstr(env, path);
    LOGI("load embed model: %s ctx=%d threads=%d", p.c_str(), n_ctx, n_threads);
    llama_backend_init();

    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;
    llama_model * model = llama_model_load_from_file(p.c_str(), mp);
    if (model == nullptr) {
        set_err("无法加载向量模型：" + p);
        return 0;
    }

    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = (uint32_t) (n_ctx <= 0 ? 512 : n_ctx);
    cp.n_batch = (uint32_t) cp.n_ctx;
    cp.n_ubatch = (uint32_t) std::min<uint32_t>(cp.n_ctx, 1024);
    cp.embeddings = true;
    // 池化方式不能指望模型元数据：bge 这类转换模型有的没写 general.pooling，
    // 写成 UNSPECIFIED 时 llama.cpp 可能按 NONE 处理，拿到的向量全 0（真机上余弦一度全是 0.00）。
    // 这里明确用 NONE，自己按 token 求均值池化——结果只取决于数值，不取决于元数据写没写。
    cp.pooling_type = LLAMA_POOLING_TYPE_NONE;
    cp.n_threads = n_threads;
    cp.n_threads_batch = n_threads;
    cp.no_perf = true;

    llama_context * ctx = llama_init_from_model(model, cp);
    if (ctx == nullptr) {
        llama_model_free(model);
        set_err("创建向量上下文失败（内存不足？）");
        return 0;
    }
    EmbEngine * e = new EmbEngine();
    e->model = model;
    e->ctx = ctx;
    e->vocab = llama_model_get_vocab(model);
    e->n_embd = llama_model_n_embd(model);
    LOGI("embed dim = %d", e->n_embd);
    return (jlong) e;
}

extern "C" JNIEXPORT jfloatArray JNICALL
Java_com_codeagent_local_LlmEngine_nEmbed(JNIEnv * env, jclass, jlong h, jstring text) {
    EmbEngine * e = (EmbEngine *) h;
    if (e == nullptr || e->n_embd <= 0) return nullptr;
    std::string s = jstr(env, text);
    if (s.empty()) return nullptr;

    std::lock_guard<std::mutex> lk(e->mu);

    std::vector<llama_token> toks(s.size() + 16);
    // add_special=true：BERT 系需要 [CLS]/[SEP]，否则池化出来的向量质量明显变差
    int n = llama_tokenize(e->vocab, s.c_str(), (int32_t) s.size(),
                           toks.data(), (int32_t) toks.size(), true, false);
    if (n <= 0) {
        set_err("向量模型分词失败");
        return nullptr;
    }
    toks.resize(n);
    int32_t maxn = (int32_t) llama_n_ctx(e->ctx);
    if (n > maxn) {
        toks.resize(maxn);
        n = maxn;
    }

    llama_batch b = llama_batch_init(n, 0, 1);
    for (int32_t i = 0; i < n; i++) {
        b.token[i]     = toks[i];
        b.pos[i]       = i;
        b.n_seq_id[i]  = 1;
        b.seq_id[i][0] = 0;
        b.logits[i]    = 0;
    }
    b.n_tokens = n;

    jfloatArray out = nullptr;
    if (llama_decode(e->ctx, b) != 0) {
        set_err("向量模型推理失败");
    } else {
        // 先试整段池化向量；没有就自己把逐 token 向量做均值池化（NONE 模式一定是这种形态）
        const float * seq = llama_get_embeddings_seq(e->ctx, 0);
        const float * all = llama_get_embeddings(e->ctx);
        std::vector<float> acc((size_t) e->n_embd, 0.0f);
        bool have = false;
        if (seq != nullptr) {
            for (int j = 0; j < e->n_embd; j++) acc[(size_t) j] = seq[j];
            have = true;
        } else if (all != nullptr) {
            for (int32_t i = 0; i < n; i++) {
                const float * row = all + (size_t) i * (size_t) e->n_embd;
                for (int j = 0; j < e->n_embd; j++) acc[(size_t) j] += row[j];
            }
            if (n > 0) for (int j = 0; j < e->n_embd; j++) acc[(size_t) j] /= (float) n;
            have = true;
        }
        double n2 = 0.0;
        if (have) for (int j = 0; j < e->n_embd; j++) n2 += (double) acc[(size_t) j] * acc[(size_t) j];
        if (!have || n2 < 1e-12) {
            set_err("向量模型没有输出可用向量（池化结果全 0）");
        } else {
            out = env->NewFloatArray((jsize) e->n_embd);
            if (out != nullptr) env->SetFloatArrayRegion(out, 0, (jsize) e->n_embd, acc.data());
        }
    }
    llama_batch_free(b);
    return out;
}

extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_LlmEngine_nFreeEmbed(JNIEnv *, jclass, jlong h) {
    EmbEngine * e = (EmbEngine *) h;
    if (e == nullptr) return;
    if (e->ctx) llama_free(e->ctx);
    if (e->model) llama_model_free(e->model);
    delete e;
}