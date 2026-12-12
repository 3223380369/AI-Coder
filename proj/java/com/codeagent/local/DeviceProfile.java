package com.codeagent.local;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;

/**
 * 本机能力探测：按内存 / 核心数给出推荐参数，换到 32G 内存的手机也能自动放大。
 * 计算口径：Qwen3-4B 这类模型 q8_0 KV 约 76.5KB/token，权重按 2.5GB 估。
 */
public class DeviceProfile {

    public final long totalMb;
    public final long availMb;
    public final int cores;

    public int ctx;
    public int threads;
    public int evidenceBudget;
    public int evidenceSegments;
    public int maxTokens;
    public int drillPages;
    public int rounds;

    public DeviceProfile(Context c) {
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        long total = 0, avail = 0;
        if (am != null) {
            am.getMemoryInfo(mi);
            total = mi.totalMem;
            avail = mi.availMem;
        }
        totalMb = total / (1024 * 1024);
        availMb = avail / (1024 * 1024);
        cores = Runtime.getRuntime().availableProcessors();
        tune();
    }

    private void tune() {
        // 上下文和输出额度一律往宽里给：小模型被 2K/1.5K 卡住时，
        // 证据题会只剩几十个 token 作答空间，表现就是「答到一半断掉」或干脆拒答。
        if (totalMb < 6000) {
            ctx = 8192; evidenceBudget = 4000; evidenceSegments = 6;
            maxTokens = 1024; drillPages = 1; rounds = 3;
        } else if (totalMb < 8000) {
            ctx = 16384; evidenceBudget = 7000; evidenceSegments = 8;
            maxTokens = 2048; drillPages = 1; rounds = 3;
        } else if (totalMb < 12000) {
            ctx = 16384; evidenceBudget = 9000; evidenceSegments = 10;
            maxTokens = 3072; drillPages = 2; rounds = 3;
        } else if (totalMb < 18000) {
            // 16G 机型：不再由代码写死 20K，直接给到 32K；内存不够时由加载前的真实内存检查决定是否拒绝。
            ctx = 32768; evidenceBudget = 16000; evidenceSegments = 14;
            maxTokens = 4096; drillPages = 3; rounds = 4;
        } else if (totalMb < 24000) {
            ctx = 32768; evidenceBudget = 16000; evidenceSegments = 14;
            maxTokens = 4096; drillPages = 3; rounds = 4;
        } else {
            ctx = 49152; evidenceBudget = 20000; evidenceSegments = 16;
            maxTokens = 4096; drillPages = 3; rounds = 4;
        }

        // 再用「当前可用内存」兜一次底：留 1.2GB 给系统和 App 自身
        long usable = Math.max(512, availMb - 1200);
        int ctxByMem = (int) (usable * 1024 / 78);          // 78KB/token（含 KV q8_0 + 计算缓冲）
        if (ctxByMem < ctx) {
            int[] ladder = {2048, 3072, 4096, 6144, 8192, 12288, 16384, 20480, 24576, 32768, 49152, 65536};
            int pick = 2048;
            for (int v : ladder) {
                if (v <= ctxByMem) pick = v;
            }
            ctx = pick;
        }

        // 不扣核：手机几个核就用几个核，热了由系统降频，不在代码里先砍两核。
        threads = Math.max(1, Math.min(cores, 8));

        // 模型已知时再收一次口：上下文不能超过模型原生窗口，也不能超过「内存池 - 权重 - KV」的真实上限。
        // 注意：这里按「可用内存」和「总内存的 55%」取大的那个当内存池。
        // 只看 availMem 会踩坑：模型已经加载时权重算在已用内存里，再扣一次权重就会把 16G 机误判成只能开 2K。
        if (ModelProfile.known) {
            int cap = ModelProfile.maxCtxFor(availMb, totalMb);
            if (ModelProfile.ctxTrain > 0) {
                cap = cap <= 0 ? ModelProfile.ctxTrain : Math.min(cap, ModelProfile.ctxTrain);
            }
            // 大内存机器给一个最低保障：4B 级模型在 12G 以上至少留 16K，
            // 否则 2K 上下文会让每轮回答只剩几十个 token，用户看到的就是「回答被截断」。
            if (cap > 0 && cap < 16384 && totalMb >= 12000 && ModelProfile.sizeBytes <= 6L * 1024 * 1024 * 1024) {
                cap = Math.min(16384, ModelProfile.ctxTrain > 0 ? ModelProfile.ctxTrain : 16384);
            }
            if (cap > 0 && cap < ctx) {
                int[] ladder = {2048, 3072, 4096, 6144, 8192, 12288, 16384, 20480, 24576, 32768, 49152, 65536};
                int pick = 2048;
                for (int v : ladder) {
                    if (v <= cap) pick = v;
                }
                ctx = pick;
            }
        }
    }

    /** 设置页展示用的一行说明。 */
    public String summary() {
        return "内存 " + totalMb + " MB（可用 " + availMb + " MB） · " + cores + " 核\n"
                + "推荐：上下文 " + ctx + " · 线程 " + threads + " · 证据 " + evidenceBudget + " 字 / "
                + evidenceSegments + " 段 · 单轮最多 " + maxTokens + " token · 下钻 " + drillPages + " 页 · 检索 "
                + rounds + " 轮";
    }

    public String deviceLine() {
        return (Build.MANUFACTURER == null ? "" : Build.MANUFACTURER) + " " + Build.MODEL
                + " · Android " + Build.VERSION.RELEASE;
    }
}