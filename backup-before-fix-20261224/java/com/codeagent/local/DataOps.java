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
        host.editor().refreshFilesOnly();
        host.chat().note("🧹 已清空历史信息：全部对话会话、回收站副本、日志、工作区（模型与设置保留）");
    }

    /** 设置页「数据与清理」顶部那行概览。 */
    public String summary() {
        long logs = 0;
        for (String s : LOGS) {
            File f = new File(host.filesDir(), s);
            if (f.exists()) logs += f.length();
        }
        int files = host.ws().names().length;
        return "对话 " + host.agent().history().size() + " 条 · 日志 " + Util.humanSize(logs)
                + " · 工作区 " + files + " 个文件";
    }
}
