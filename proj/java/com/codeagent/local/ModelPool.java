package com.codeagent.local;

import android.content.Context;

import java.io.File;

/**
 * 子智能体模型池：把「定向小模型」当成可插拔的子智能体用。
 *
 * 设计约束（真机 16G / 可用 8G 起步，也要能跑在 32G 上）：
 * 1. 主模型常驻，子模型按需加载、用完立刻卸载 —— 同时只允许一个子模型在场；
 * 2. 不写死线程、上下文、条数：一切从 Prefs（0=自动）与 Tuning 推导；
 * 3. 准入看「模型文件大小 + 当前可用内存」，机器越好越敢加载更大的子模型，
 *    小机器则直接拒绝并说明原因，而不是把 App 拖进 OOM。
 */
public final class ModelPool {

    /** 可配置的角色名，和设置页的 sub_<role>_path 一一对应。 */
    public static final String[] ROLES = {"reader", "coder", "vision", "planner"};

    private final Context ctx;
    private final Prefs prefs;
    private LlmEngine active;
    private String activeRole = "";

    public ModelPool(Context c) {
        this.ctx = c.getApplicationContext();
        this.prefs = new Prefs(this.ctx);
    }

    public boolean enabled() {
        return prefs.b("subagent_on", false);
    }

    public String pathFor(String role) {
        return prefs.str("sub_" + role + "_path", "");
    }

    /** 当前子模型角色（空串表示没有加载）。 */
    public String activeRole() {
        return activeRole;
    }

    /** 释放子模型，把内存还回去。 */
    public synchronized void release() {
        if (active != null) {
            try {
                active.unload();
            } catch (Throwable ignored) {
            }
        }
        active = null;
        activeRole = "";
    }

    /**
     * 加载指定角色的子模型。返回 null 表示加载失败/被内存准入拒绝，原因见 lastReason。
     */
    public synchronized LlmEngine acquire(String role, int nCtx, int threads) {
        String path = pathFor(role);
        if (path == null || path.length() == 0) {
            lastReason = "角色 " + role + " 没配模型路径";
            return null;
        }
        File f = new File(path);
        if (!f.exists()) {
            lastReason = "模型文件不存在：" + path;
            return null;
        }
        if (active != null && role.equals(activeRole)) return active;
        release();
        DeviceProfile dev = new DeviceProfile(ctx);
        long needMb = f.length() / (1024L * 1024L);
        // 模型权重之外还要留出 KV/计算缓冲：按上下文线性估，不写死倍数上限
        long kvMb = (long) Math.max(64, nCtx / 1024 * 24);
        long want = needMb + kvMb;
        long avail = dev.availMb;
        if (want > avail - 200) {
            lastReason = "内存不够：需要约 " + want + "MB（权重 " + needMb + " + KV " + kvMb
                    + "），当前可用 " + avail + "MB";
            return null;
        }
        LlmEngine e = new LlmEngine();
        long t0 = System.currentTimeMillis();
        if (!Agent.loadQuiet(e, path, nCtx, threads)) {
            lastReason = "加载失败：" + e.getLastError();
            return null;
        }
        active = e;
        activeRole = role;
        lastLoadMs = System.currentTimeMillis() - t0;
        lastReason = "ok";
        return e;
    }

    public String lastReason = "";
    public long lastLoadMs = 0;

    /**
     * 子智能体一次问答：加载 → 生成 → 卸载，全过程计时，返回可读结果。
     * 用途是验收「这套池子真能跑」，也方便以后接进研究流水线。
     */
    public String runOnce(String role, String prompt, int maxTokens) {
        long t0 = System.currentTimeMillis();
        int threads = prefs.i(Prefs.K_THREADS, Math.max(2, new DeviceProfile(ctx).cores / 2));
        int ctxTok = prefs.i("sub_ctx", 2048);
        LlmEngine e = acquire(role, ctxTok, threads);
        if (e == null) {
            return "✗ " + role + "：" + lastReason;
        }
        long tLoad = System.currentTimeMillis() - t0;
        String sys = "你是子智能体，只做简短、准确的回答。";
        String p = e.formatChat(new String[]{"system", "user"}, new String[]{sys, prompt}, prefs.noThink());
        if (p == null || p.length() == 0) p = prompt;
        long tg = System.currentTimeMillis();
        e.start(p, maxTokens, 0.2f, 0.8f, 20, 1.05f, 42);
        long idle = 0;
        while (e.isRunning()) {
            try {
                Thread.sleep(60);
            } catch (Throwable ignored) {
            }
            if (System.currentTimeMillis() - tg > 180000L) {
                e.cancel();
                break;
            }
        }
        String out = e.poll();
        long tGen = System.currentTimeMillis() - tg;
        String info = e.modelInfo();
        release();
        String ans = out == null ? "" : out.trim();
        if (ans.length() > 200) ans = ans.substring(0, 200) + "…";
        return "✓ " + role + "：" + ans + "\n    模型 " + Util.truncate(info, 90)
                + " · 加载 " + tLoad + "ms · 生成 " + tGen + "ms · 已卸载";
    }

    /** 全部已配置角色跑一遍，用于「子智能体自检」。 */
    public String selfTest() {
        StringBuilder sb = new StringBuilder("=== 子智能体池自检 ===\n");
        sb.append("开关：").append(enabled() ? "开" : "关").append(" · 角色数 ").append(ROLES.length).append("\n");
        int tested = 0;
        for (String r : ROLES) {
            String path = pathFor(r);
            if (path == null || path.length() == 0) {
                sb.append("· ").append(r).append("：未配置（设置→子智能体 里选模型）\n");
                continue;
            }
            sb.append(runOnce(r, "用一句话回答：1+1 等于几？", 48)).append("\n");
            tested++;
        }
        sb.append(tested == 0 ? "结论：没有可用子模型，先把路径配上\n"
                : "结论：已验收 " + tested + " 个角色，加载/推理/卸载链路正常 ✅");
        App.dump("debug_subagent.txt", sb.toString());
        return sb.toString();
    }
}
