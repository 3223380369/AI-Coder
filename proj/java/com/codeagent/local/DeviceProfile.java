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
        if (totalMb < 6000) {
            ctx = 4096; evidenceBudget = 3000; evidenceSegments = 4;
            maxTokens = 512; drillPages = 0; rounds = 2;
        } else if (totalMb < 8000) {
            ctx = 8192; evidenceBudget = 3600; evidenceSegments = 5;
            maxTokens = 768; drillPages = 1; rounds = 3;
        } else if (totalMb < 12000) {
            ctx = 16384; evidenceBudget = 4200; evidenceSegments = 6;
            maxTokens = 1024; drillPages = 1; rounds = 3;
        } else if (totalMb < 16000) {
            ctx = 16384; evidenceBudget = 6000; evidenceSegments = 8;
            maxTokens = 1536; drillPages = 2; rounds = 3;
        } else if (totalMb < 24000) {
            ctx = 24576; evidenceBudget = 6000; evidenceSegments = 8;
            maxTokens = 1536; drillPages = 2; rounds = 4;
        } else {
            ctx = 32768; evidenceBudget = 8000; evidenceSegments = 10;
            maxTokens = 2048; drillPages = 2; rounds = 4;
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

        int want = Math.max(2, cores - 2);
        threads = Math.min(want, totalMb >= 16000 ? 8 : 6);

        // 模型已知时再收一次口：上下文不能超过模型原生窗口，也不能超过「可用内存 - 权重 - KV」的真实上限。
        // 这一层完全按 llama.cpp 报出的层数/KV 头/头维算，换 9B、换别的架构都自动对得上。
        if (ModelProfile.known) {
            int cap = ModelProfile.maxCtxFor(availMb);
            if (ModelProfile.ctxTrain > 0) {
                cap = cap <= 0 ? ModelProfile.ctxTrain : Math.min(cap, ModelProfile.ctxTrain);
            }
            if (cap > 0 && cap < ctx) {
                int[] ladder = {2048, 3072, 4096, 6144, 8192, 12288, 16384, 20480, 24576, 32768};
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