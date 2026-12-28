package com.codeagent.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.List;

/**
 * 日志与数据操作：看日志、清日志、清对话、清工作区、一键清空历史信息、数据概览。
 *
 * <p>模型文件与设置一律不动，只处理对话、日志、工作区这三类可再生的东西。</p>
 */
public class DataOps {

    /** 界面要的宿主能力：目录、工作区、编辑器、聊天、会话仓库与当前会话号。 */
    public interface Host {
        File filesDir();

        Workspace ws();

        EditorView editor();

        ChatView chat();

        Agent agent();

        SessionStore sessions();

        String currentId();

        void useId(String id);

        void saveChat();

        void forceEmpty(boolean on);

        void toast(String s);
    }

    /** 日志文件名清单：清空与统计共用一份，避免两处漏一项。 */
    private static final String[] LOGS = {"debug_pipeline.txt", "debug_search.txt", "debug_evidence.txt",
            "debug_audio.txt", "debug_video.txt", "debug_http.txt", "debug_backup.txt",
            "debug_kb.txt", "debug_dedup.txt", "debug_ledger.txt", "debug_guard.txt",
            "debug_selfcheck.txt", "boot.txt", "crash.txt", "netdiag.txt"};

    private final Activity a;
    private final Host host;

    public DataOps(Activity a, Host host) {
        this.a = a;
        this.host = host;
    }

    /** 看一个日志：只读最后 60K，长日志也不会把界面卡住；可一键复制全文。 */
    public void showLog(String name) {
        final File f = new File(host.filesDir(), name);
        String text;
        if (!f.exists() || f.length() == 0) {
            text = "（还没有内容：" + name + "）\n\n发一条消息或运行自检命令后这里就会有记录。";
        } else {
            try {
                java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "r");
                long keep = 60L * 1024;
                long start = Math.max(0, raf.length() - keep);
                raf.seek(start);
                byte[] b = new byte[(int) (raf.length() - start)];
                raf.readFully(b);
                raf.close();
                text = new String(b, "UTF-8");
                if (start > 0) text = "…（只显示最后 60K）\n" + text;
            } catch (Throwable t) {
                text = "读取失败：" + t;
            }
        }
        final String shown = text;
        TextView tv = new TextView(a);
        tv.setText(shown);
        tv.setTextSize(11f);
        tv.setTextColor(a.getResources().getColor(R.color.text));
        tv.setPadding(Util.dp(a, 14), Util.dp(a, 10), Util.dp(a, 14), Util.dp(a, 10));
        ScrollView sv = new ScrollView(a);
        sv.addView(tv);
        new AlertDialog.Builder(a)
                .setTitle(name + " · " + Util.humanSize(f.length()))
                .setView(sv)
                .setPositiveButton("关闭", null)
                .setNeutralButton("复制全部", new AlertDialog.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        android.content.ClipboardManager cm = (android.content.ClipboardManager)
                                a.getSystemService(Activity.CLIPBOARD_SERVICE);
                        if (cm != null) cm.setPrimaryClip(
                                android.content.ClipData.newPlainText(name, shown));
                        Toast.makeText(a, "已复制，可粘贴到任何地方", Toast.LENGTH_SHORT).show();
                    }
                })
                .show();
    }

    public void clearLogs() {
        int n = 0;
        for (String s : LOGS) {
            File f = new File(host.filesDir(), s);
            if (f.exists() && f.delete()) n++;
        }
        Toast.makeText(a, "已清空 " + n + " 个日志文件", Toast.LENGTH_SHORT).show();
    }

    /** 只清对话：界面 + 内存历史 + chat.json。模型、设置、工作区都不动。 */
    public void clearChatHistory() {
        host.chat().clear();
        host.agent().clearHistory();
        host.forceEmpty(true);
        host.saveChat();
        host.forceEmpty(false);
        host.chat().note("已清空当前对话");
        Toast.makeText(a, "当前对话已清空（其他历史会话保留）", Toast.LENGTH_SHORT).show();
    }

    /** 清空工作区里的文件（README 会在下次进入工作区时自动重建）。 */
    public void clearWorkspace() {
        int n = 0;
        File[] fs = host.ws().dir().listFiles();
        if (fs != null) {
            for (File f : fs) {
                if (f.isDirectory()) {
                    Util.deleteTree(f);
                    n++;
                } else if (f.delete()) {
                    n++;
                }
            }
        }
        host.editor().refreshFilesOnly();
        Toast.makeText(a, "工作区已清空（" + n + " 项）", Toast.LENGTH_SHORT).show();
    }

    /** 一键清空历史信息：全部对话会话（含回收站副本） + 日志 + 工作区，模型与设置保留。 */
    public void factoryReset() {
        host.chat().clear();
        host.agent().clearHistory();
        // 只清当前会话是不够的：历史对话列表里还有别的会话，回收站里还留着已删的副本，
        // 用户点完「清空历史信息」还能把它们翻回来，等于没清干净。
        try {
            List<SessionStore.Item> all = host.sessions().items();
            for (SessionStore.Item it : all) host.sessions().remove(it.id);
            host.sessions().purgeAllTrash();
        } catch (Throwable ignored) {
        }
        try {
            host.useId(host.sessions().create());
            host.sessions().setCurrent(host.currentId());
        } catch (Throwable ignored) {
        }
        host.agent().clearHistory();
        host.forceEmpty(true);
        host.saveChat();
        host.forceEmpty(false);
        File chatJson = new File(host.filesDir(), "chat.json");
        if (chatJson.exists()) chatJson.delete();
        clearLogs();
        clearWorkspace();
        // 通知摘要、三层记忆、知识库索引同样属于「历史信息」，而且是隐私最敏感的三样。
        // 以前一键清空漏了它们：用户以为清干净了，其实通知内容和记忆还留在盘上。
        try {
            new File(host.filesDir(), "notify.txt").delete();
        } catch (Throwable ignored) {
        }
        try {
            android.content.Context ac = App.ctx();
            if (ac != null) {
                Memory.clear(ac, Memory.KIND_LONG);
                Memory.clear(ac, Memory.KIND_SHORT);
            }
        } catch (Throwable ignored) {
        }
        try {
            new File(host.filesDir(), "kb.bin").delete();
            new File(host.filesDir(), "kb_meta.txt").delete();
            // 索引文件删了、文件戳还留着的话，下次索引会以为「这些文件已经索引过」，知识库永远是空的
            new File(host.filesDir(), "kb_files.txt").delete();
        } catch (Throwable ignored) {
        }
        // 页面缓存与站点画像里存着用户查过什么，同样属于历史信息
        try {
            Util.deleteTree(new File(host.filesDir(), "pagecache"));
            new File(host.filesDir(), "siteprofile.txt").delete();
            new File(host.filesDir(), "gguf_meta.cache").delete();
        } catch (Throwable ignored) {
        }
        // 抓一遍 files 下所有 debug_*.txt：清单之外新加的调试文件也要清掉
        try {
            File[] fs = host.filesDir().listFiles();
            if (fs != null) {
                for (File f : fs) {
                    String n = f.getName();
                    if (f.isFile() && (n.startsWith("debug_") || n.endsWith(".log"))) f.delete();
                }
            }
        } catch (Throwable ignored) {
        }
        host.editor().refreshFilesOnly();
        host.chat().note("🧹 已清空：全部对话会话与回收站副本、各类日志、工作区文件、通知摘要、三层记忆、知识库索引（模型与设置保留）");
    }

    /**
     * 设置页「数据与清理」顶部那行概览。
     * 口径统一成「字节数 → humanSize」，并且把以前漏掉的模型、知识库、页面缓存、回收站都算进来：
     * 只报一个 debug 日志的体积，用户根本看不出这 App 到底占了多少地方。
     */
    public String summary() {
        File dir = host.filesDir();
        long logs = 0;
        int logCount = 0;
        // 不再只数固定清单：出现新的 debug_xxx.txt 也要算进去
        try {
            File[] fs = dir.listFiles();
            if (fs != null) {
                for (File f : fs) {
                    String n = f.getName();
                    if (f.isFile() && (n.startsWith("debug_") || n.endsWith(".log")
                            || "boot.txt".equals(n) || "crash.txt".equals(n) || "netdiag.txt".equals(n))) {
                        logs += f.length();
                        logCount++;
                    }
                }
            }
        } catch (Throwable ignored) {
        }

        long models = 0;
        for (File md : ModelDir.all(App.ctx())) models += dirSize(md);
        long kb = new File(dir, "kb.bin").length() + new File(dir, "kb_meta.txt").length()
                + new File(dir, "kb_files.txt").length();
        long cache = dirSize(new File(dir, "pagecache")) + new File(dir, "siteprofile.txt").length()
                + new File(dir, "gguf_meta.cache").length();
        long notify = new File(dir, "notify.txt").length();
        long mem = new File(dir, "mem_long.txt").length() + new File(dir, "mem_short.txt").length();
        long wsBytes = dirSize(host.ws().dir());

        int sessions = 0;
        int trash = 0;
        try {
            SessionStore st = new SessionStore(a);
            sessions = st.items().size();
            trash = st.trashItems().size();
        } catch (Throwable ignored) {
        }

        long total = models + kb + cache + logs + notify + mem + wsBytes;
        return "当前会话 " + host.agent().history().size() + " 条 · 历史会话 " + sessions + " 条"
                + (trash > 0 ? "（回收站 " + trash + "）" : "")
                + " · 工作区 " + host.ws().names().length + " 个文件（" + Util.humanSize(wsBytes) + "）"
                + "\n模型 " + Util.humanSize(models)
                + " · 知识库 " + Util.humanSize(kb)
                + " · 网页缓存 " + Util.humanSize(cache)
                + " · 记忆 " + Util.humanSize(mem)
                + " · 通知摘要 " + Util.humanSize(notify)
                + " · 日志 " + logCount + " 个 " + Util.humanSize(logs)
                + "\n合计 " + Util.humanSize(total);
    }

    /** 目录总字节数（递归，跳过符号链接），算不准就返回 0，不抛异常。 */
    private static long dirSize(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long sum = 0;
        File[] fs = f.listFiles();
        if (fs == null) return 0;
        for (File c : fs) {
            try {
                if (c.isDirectory()) sum += dirSize(c);
                else sum += c.length();
            } catch (Throwable ignored) {
            }
        }
        return sum;
    }
}
