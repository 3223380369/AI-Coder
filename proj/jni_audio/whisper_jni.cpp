// whisper.cpp 的 Java 桥：只做四件事——加载模型、整段转写、查信息、释放。
// 音频数据由 Java 侧解码成 16kHz 单声道 float 再传进来，避免在这里再搞各种容器格式。
#include <jni.h>
#include <android/log.h>
#include <string>
#include <vector>
#include <chrono>
#include <mutex>

#include "whisper.h"

#define LOG_TAG "whisper_jni"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)

static std::string g_err;
static std::mutex g_mu;

static std::string jstr(JNIEnv * env, jstring s) {
    if (s == nullptr) return std::string();
    const char * c = env->GetStringUTFChars(s, nullptr);
    std::string r = c ? c : "";
    if (c) env->ReleaseStringUTFChars(s, c);
    return r;
}

static jstring newstr(JNIEnv * env, const std::string & s) {
    return env->NewStringUTF(s.c_str());
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_WhisperEngine_nVersion(JNIEnv * env, jclass) {
    const char * v = whisper_version();
    return newstr(env, v ? v : "");
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_WhisperEngine_nLastError(JNIEnv * env, jclass) {
    std::lock_guard<std::mutex> lk(g_mu);
    return newstr(env, g_err);
}

extern "C" JNIEXPORT jlong JNICALL
Java_com_codeagent_local_WhisperEngine_nLoad(JNIEnv * env, jclass, jstring jpath, jint n_threads) {
    std::string path = jstr(env, jpath);
    if (path.empty()) {
        std::lock_guard<std::mutex> lk(g_mu);
        g_err = "语音模型路径为空";
        return 0;
    }
    whisper_context_params cp = whisper_context_default_params();
    cp.use_gpu = false;          // 只编了 CPU 后端
    cp.flash_attn = false;       // 小模型上收益不稳，先关掉省内存
    auto t0 = std::chrono::steady_clock::now();
    whisper_context * ctx = whisper_init_from_file_with_params(path.c_str(), cp);
    long long ms = (long long) std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - t0).count();
    if (ctx == nullptr) {
        std::lock_guard<std::mutex> lk(g_mu);
        g_err = "语音模型加载失败：文件损坏或不是 whisper ggml 格式（" + path + "）";
        LOGI("whisper load failed: %s", path.c_str());
        return 0;
    }
    LOGI("whisper loaded in %lld ms, threads=%d", ms, (int) n_threads);
    return (jlong) (intptr_t) ctx;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_WhisperEngine_nInfo(JNIEnv * env, jclass, jlong h) {
    whisper_context * ctx = (whisper_context *) (intptr_t) h;
    if (ctx == nullptr) return newstr(env, "");
    char buf[512];
    snprintf(buf, sizeof(buf),
             "whisper %s | 多语言=%d | 词表=%d | 文本上下文=%d | 音频上下文=%d | 型号=%s",
             whisper_version(),
             whisper_is_multilingual(ctx) ? 1 : 0,
             whisper_n_vocab(ctx),
             whisper_n_text_ctx(ctx), whisper_n_audio_ctx(ctx),
             whisper_model_type_readable(ctx));
    return newstr(env, buf);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_codeagent_local_WhisperEngine_nTranscribe(JNIEnv * env, jclass, jlong h,
                                                  jfloatArray jpcm, jstring jlang,
                                                  jint n_threads, jboolean translate,
                                                  jint n_processors) {
    whisper_context * ctx = (whisper_context *) (intptr_t) h;
    if (ctx == nullptr) return newstr(env, "");
    if (jpcm == nullptr) {
        std::lock_guard<std::mutex> lk(g_mu);
        g_err = "没有音频数据";
        return newstr(env, "");
    }
    jsize n = env->GetArrayLength(jpcm);
    if (n <= 0) {
        std::lock_guard<std::mutex> lk(g_mu);
        g_err = "音频长度为 0";
        return newstr(env, "");
    }
    std::vector<float> pcm((size_t) n);
    env->GetFloatArrayRegion(jpcm, 0, n, pcm.data());

    whisper_full_params wp = whisper_full_default_params(
            n_processors > 1 ? WHISPER_SAMPLING_GREEDY : WHISPER_SAMPLING_GREEDY);
    wp.n_threads = n_threads > 0 ? (int) n_threads : 4;
    wp.translate = translate == JNI_TRUE;
    wp.no_context = true;              // 每段独立，不要拿上一段当提示词
    wp.no_timestamps = true;
    wp.single_segment = false;
    wp.print_special = false;
    wp.print_progress = false;
    wp.print_realtime = false;
    wp.print_timestamps = false;
    wp.suppress_blank = true;
    wp.suppress_nst = true;
    wp.temperature = 0.0f;
    wp.temperature_inc = 0.4f;
    wp.audio_ctx = 0;
    std::string lang = jstr(env, jlang);
    wp.language = lang.empty() ? nullptr : lang.c_str();

    auto t0 = std::chrono::steady_clock::now();
    int rc;
    int nproc = n_processors > 1 ? (int) n_processors : (int) wp.n_threads;
    if (n > 30 * 16000 && nproc > 1) {
        rc = whisper_full_parallel(ctx, wp, pcm.data(), n, nproc);
    } else {
        rc = whisper_full(ctx, wp, pcm.data(), n);
    }
    long long ms = (long long) std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - t0).count();

    if (rc != 0) {
        std::lock_guard<std::mutex> lk(g_mu);
        g_err = "转写失败（whisper_full 返回 " + std::to_string(rc) + "）";
        LOGI("whisper_full rc=%d", rc);
        return newstr(env, "");
    }
    std::string text;
    int segs = whisper_full_n_segments(ctx);
    for (int i = 0; i < segs; i++) {
        const char * t = whisper_full_get_segment_text(ctx, i);
        if (t) text += t;
    }
    // 去掉前后空白
    size_t b = text.find_first_not_of(" \t\r\n");
    size_t e = text.find_last_not_of(" \t\r\n");
    text = (b == std::string::npos) ? std::string() : text.substr(b, e - b + 1);
    LOGI("transcribed %d samples (%.1fs) in %lld ms, %d segs, %zu chars",
         (int) n, n / 16000.0, ms, segs, text.size());
    return newstr(env, text);
}

extern "C" JNIEXPORT void JNICALL
Java_com_codeagent_local_WhisperEngine_nFree(JNIEnv *, jclass, jlong h) {
    whisper_context * ctx = (whisper_context *) (intptr_t) h;
    if (ctx) {
        whisper_free(ctx);
        LOGI("whisper freed");
    }
}
