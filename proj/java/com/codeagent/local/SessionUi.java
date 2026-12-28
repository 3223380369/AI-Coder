package com.codeagent.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;

import java.io.File;
import java.util.List;

/**
 * 会话界面：历史对话列表、切换、新建、单条删除，以及当前会话的存取。
 *
 * <p>会话数据本身在 {@link SessionStore}，历史在 {@link Agent}，界面在 {@link ChatView}；
 * 这里只负责把三者串起来，不含任何推理逻辑。</p>
 */
public class SessionUi {

    /** 界面要的宿主能力：会话仓库、智能体、聊天视图，以及当前会话号与「允许写空」开关。 */
    public interface Host {
        SessionStore store();

        Agent agent();

        ChatView chat();

        String currentId();

        /** 切换当前会话号（只改号，不落盘）。 */
        void useId(String id);

        /** 是否允许把空历史写进存档：只有用户主动新建/删除当前会话时才为真。 */
        boolean forceEmpty();

        void forceEmpty(boolean on);

        void toast(String s);
    }

    private final Activity a;
    private final Host host;

    public SessionUi(Activity a, Host host) {
        this.a = a;
        this.host = host;
    }

    /** 启动时恢复当前会话；会话文件为空就退回老的 chat.json，别让用户看到空对话。 */
    public void restore() {
        SessionStore sessions = host.store();
        Agent agent = host.agent();
        ChatView chat = host.chat();
        String sessionId = host.currentId();
        JSONArray arr = sessions.load(sessionId);
        if (arr.length() == 0) {
            try {
                File f = new File(a.getFilesDir(), "chat.json");
                File bak = new File(a.getFilesDir(), "chat.json.bak");
                if (!f.exists() && bak.exists()) f = bak;
                if (f.exists()) {
                    String s = Util.readText(f);
                    arr = new JSONArray(s.trim().length() == 0 ? "[]" : s);
                }
            } catch (Throwable ignored) {
            }
        }
        if (arr.length() == 0) return;
        agent.restore(arr);
        chat.restore(agent.history());
        App.append("debug_pipeline.txt", "[会话] 恢复会话 " + sessionId + "：" + arr.length() + " 条");
    }

    /** 当前会话存到自己的文件，同时同步一份 chat.json（备份与兼容用）。 */
    public void save() {
        SessionStore sessions = host.store();
        Agent agent = host.agent();
        String sessionId = host.currentId();
        try {
            File f = new File(a.getFilesDir(), "chat.json");
            File tmp = new File(a.getFilesDir(), "chat.json.tmp");
            // 坑：启动瞬间历史还没恢复完（或恢复失败）时历史是空的，一写就把真存档冲成 []，
            // 用户重启后看到「已开启新对话」。所以空历史默认不覆盖已有非空存档，
            // 只有用户主动点「新建」才允许写空（forceSaveEmpty）。
            if (agent.history().isEmpty() && !host.forceEmpty() && f.exists() && f.length() > 2) {
                // 空历史不覆盖 chat.json 是对的，但不能连当前会话自己的存档一起跳过：
                // 以前这里直接 return，切会话那一刻的最后一次改动就丢了。
                // 这里把该会话已存的内容原样再落一遍，保证文件内容是最新的。
                org.json.JSONArray keep = sessions.load(sessionId);
                if (keep != null && keep.length() > 0) sessions.save(sessionId, keep);
                return;
            }
            String json = agent.dump().toString();
            Util.writeText(tmp, json);
            // 写一半被杀会留下坏 JSON：先写临时文件再替换，旧文件另存一份备份
            if (f.exists() && f.length() > 2) {
                Util.writeText(new File(a.getFilesDir(), "chat.json.bak"), Util.readText(f));
            }
            if (!tmp.renameTo(f)) {
                Util.writeText(f, json);
                tmp.delete();
            }
            // 多会话：这份历史同时写进当前会话自己的文件
            sessions.save(sessionId, agent.dump());
        } catch (Throwable ignored) {
        }
    }

    public void newSession() {
        SessionStore sessions = host.store();
        Agent agent = host.agent();
        ChatView chat = host.chat();
        if (agent.isBusy()) {
            Toast.makeText(a, "任务进行中，先停止", Toast.LENGTH_SHORT).show();
            return;
        }
        save();
        // 当前会话本来就是空的：直接复用它，别把列表堆满「新对话」
        File cur = sessions.fileFor(host.currentId());
        boolean curEmpty = !cur.exists() || cur.length() <= 2 || sessions.load(host.currentId()).length() == 0;
        if (!curEmpty) {
            host.useId(sessions.create());
        }
        sessions.setCurrent(host.currentId());
        chat.clear();
        agent.clearHistory();
        host.forceEmpty(true);
        save();
        host.forceEmpty(false);
        chat.note("已开启新对话");
        App.append("debug_pipeline.txt", "[会话] 新建 " + host.currentId());
    }

    /** 历史对话列表：点一行切过去，点垃圾桶删掉（留回收站副本）。 */
    public void show() {
        SessionStore sessions = host.store();
        Agent agent = host.agent();
        if (agent.isBusy()) {
            Toast.makeText(a, "任务进行中，先停止", Toast.LENGTH_SHORT).show();
            return;
        }
        final List<SessionStore.Item> items = sessions.items();
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = Util.dp(a, 12);
        box.setPadding(p, Util.dp(a, 4), p, Util.dp(a, 4));

        ScrollView sv = new ScrollView(a);
        sv.addView(box);

        final AlertDialog dlg = new AlertDialog.Builder(a)
                .setTitle("历史对话（" + items.size() + "）")
                .setView(sv)
                .setNegativeButton("关闭", null)
                .create();

        if (items.isEmpty()) {
            TextView tv = new TextView(a);
            tv.setText("还没有会话。点右上角「新建」开一个。");
            tv.setTextColor(a.getResources().getColor(R.color.sub));
            tv.setPadding(p, p, p, p);
            box.addView(tv);
        }
        java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA);
        for (final SessionStore.Item it : items) {
            final String curId = host.currentId();
            LinearLayout row = new LinearLayout(a);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(Util.dp(a, 8), Util.dp(a, 10), Util.dp(a, 8), Util.dp(a, 10));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(a.getResources().getColor(it.id.equals(curId) ? R.color.cardAlt : R.color.card));
            bg.setCornerRadius(Util.dp(a, 10));
            row.setBackground(bg);
            LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            rlp.bottomMargin = Util.dp(a, 8);
            row.setLayoutParams(rlp);

            LinearLayout col = new LinearLayout(a);
            col.setOrientation(LinearLayout.VERTICAL);
            TextView t1 = new TextView(a);
            t1.setText((it.id.equals(curId) ? "● " : "") + it.title);
            t1.setTextColor(a.getResources().getColor(R.color.text));
            t1.setTextSize(14f);
            TextView t2 = new TextView(a);
            t2.setText(fmt.format(new java.util.Date(it.ts)) + " · " + it.count + " 条");
            t2.setTextColor(a.getResources().getColor(R.color.sub));
            t2.setTextSize(11f);
            col.addView(t1);
            col.addView(t2);
            row.addView(col, new LinearLayout.LayoutParams(0,
                    LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

            TextView del = new TextView(a);
            del.setText("🗑");
            del.setTextSize(17f);
            del.setPadding(Util.dp(a, 12), Util.dp(a, 6), Util.dp(a, 12), Util.dp(a, 6));
            del.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    delete(it, dlg);
                }
            });
            row.addView(del);

            row.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    dlg.dismiss();
                    switchTo(it.id);
                }
            });
            box.addView(row);
        }
        dlg.show();
    }

    public void switchTo(String id) {
        SessionStore sessions = host.store();
        Agent agent = host.agent();
        ChatView chat = host.chat();
        if (id.equals(host.currentId())) return;
        save();
        host.useId(id);
        sessions.setCurrent(id);
        JSONArray arr = sessions.load(id);
        agent.restore(arr);
        chat.restore(agent.history());
        String title = SessionStore.titleOf(arr);
        chat.note("已切换到「" + title + "」· " + arr.length() + " 条");
        App.append("debug_pipeline.txt", "[会话] 切到 " + id + " · " + arr.length() + " 条");
    }

    /** 删除单条会话：当前会话被删时自动切到第一条，或新建一个空会话。 */
    public void delete(final SessionStore.Item it, final AlertDialog parent) {
        SessionStore sessions = host.store();
        Agent agent = host.agent();
        ChatView chat = host.chat();
        new AlertDialog.Builder(a)
                .setTitle("删除这个对话？")
                .setMessage(it.title + "\n" + it.count + " 条消息。会话列表里会移除，"
                        + "同时往回收站留一份副本（最多保留 20 份，可在文件管理里找回）。")
                .setNegativeButton("取消", null)
                .setPositiveButton("删除", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        boolean cur = it.id.equals(host.currentId());
                        sessions.remove(it.id);
                        if (cur) {
                            List<SessionStore.Item> rest = sessions.items();
                            if (rest.isEmpty()) {
                                host.useId(sessions.create());
                                sessions.setCurrent(host.currentId());
                                agent.clearHistory();
                                chat.clear();
                            } else {
                                host.useId(rest.get(0).id);
                                sessions.setCurrent(host.currentId());
                                JSONArray arr = sessions.load(host.currentId());
                                agent.restore(arr);
                                chat.restore(agent.history());
                            }
                            App.append("debug_pipeline.txt", "[会话] 删除当前会话，已切到 " + host.currentId());
                        }
                        host.forceEmpty(true);
                        save();
                        host.forceEmpty(false);
                        Toast.makeText(a, "已删除「" + it.title + "」", Toast.LENGTH_SHORT).show();
                        if (parent != null) parent.dismiss();
                    }
                })
                .show();
    }
}
