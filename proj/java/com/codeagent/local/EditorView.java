package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Typeface;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

/** 代码页：工作区文件管理 + 等宽编辑器 + 一键让 AI 参与。 */
public class EditorView extends LinearLayout {

    public interface Host {
        void askAgent(String prompt);
    }

    private final Context ctx;
    private final Workspace ws;
    private final Host host;

    private final Spinner spinner;
    private final EditText editor;
    private final TextView info;
    private final ArrayAdapter<String> adapter;
    private String current = "";
    private boolean loading = false;
    /** 磁盘上那一版的内容；和编辑框不一致就算有未保存改动。 */
    private String savedText = "";
    /** 程序自己设定的选中位置。回调可能晚于 loading 复位才到，用它挡掉那次重复打开。 */
    private int expectPos = -1;

    public EditorView(Context c, Workspace ws, Host host) {
        super(c);
        this.ctx = c;
        this.ws = ws;
        this.host = host;
        setOrientation(VERTICAL);
        setBackgroundColor(getResources().getColor(R.color.bg));

        int p = Util.dp(ctx, 10);

        LinearLayout top = new LinearLayout(ctx);
        top.setOrientation(HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding(p, p, p, Util.dp(ctx, 4));

        spinner = new Spinner(ctx);
        adapter = new ArrayAdapter<String>(ctx, android.R.layout.simple_spinner_item,
                new java.util.ArrayList<String>()) {
            @Override
            public View getView(int position, View convertView, ViewGroup parent) {
                TextView tv = (TextView) super.getView(position, convertView, parent);
                tv.setTextColor(getResources().getColor(R.color.text));
                tv.setTextSize(13f);
                return tv;
            }

            @Override
            public View getDropDownView(int position, View convertView, ViewGroup parent) {
                TextView tv = (TextView) super.getDropDownView(position, convertView, parent);
                tv.setTextColor(getResources().getColor(R.color.text));
                tv.setBackgroundColor(getResources().getColor(R.color.card));
                tv.setTextSize(13f);
                return tv;
            }
        };
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);
        spinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (loading) return;
                // refresh() 里已经把文件名主动打开过了；Spinner 的回调有时是排在消息队列里
                // 稍后才执行的，等它到的时候 loading 已经复位，于是同一个文件被读第二遍，
                // 用户刚打的字会被磁盘上的旧内容盖掉。
                if (position == expectPos) {
                    expectPos = -1;
                    return;
                }
                String name = adapter.getItem(position);
                if (name != null) openFile(name);
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {
            }
        });
        top.addView(spinner, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        top.addView(btn("刷新", new OnClickListener() {
            @Override
            public void onClick(View v) {
                refresh(current);
                Toast.makeText(ctx, "已从磁盘重新载入", Toast.LENGTH_SHORT).show();
            }
        }));
        top.addView(btn("新建", new OnClickListener() {
            @Override
            public void onClick(View v) {
                newFileDialog();
            }
        }));
        top.addView(btn("保存", new OnClickListener() {
            @Override
            public void onClick(View v) {
                save();
            }
        }));
        top.addView(btn("删除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                deleteDialog();
            }
        }));
        addView(top, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        info = new TextView(ctx);
        info.setTextColor(getResources().getColor(R.color.sub));
        info.setTextSize(11f);
        info.setPadding(p, 0, p, Util.dp(ctx, 4));
        addView(info);

        editor = new EditText(ctx);
        editor.setTypeface(Typeface.MONOSPACE);
        editor.setTextSize(12.5f);
        editor.setTextColor(getResources().getColor(R.color.text));
        editor.setBackgroundColor(getResources().getColor(R.color.codeBg));
        editor.setGravity(Gravity.TOP | Gravity.START);
        editor.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE
                | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        editor.setHorizontallyScrolling(false);
        editor.setPadding(p, p, p, p);
        LinearLayout.LayoutParams elp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f);
        elp.leftMargin = p;
        elp.rightMargin = p;
        addView(editor, elp);

        LinearLayout actions = new LinearLayout(ctx);
        actions.setOrientation(HORIZONTAL);
        actions.setPadding(p, Util.dp(ctx, 6), p, p);
        actions.addView(actBtn("解释这个文件", new OnClickListener() {
            @Override
            public void onClick(View v) {
                ask("请解释这个文件整体在做什么、关键函数和潜在问题：\n\n");
            }
        }));
        actions.addView(actBtn("找 Bug", new OnClickListener() {
            @Override
            public void onClick(View v) {
                ask("请审查这个文件，找出 bug、边界问题和可以改进的地方，必要时联网查证 API 用法：\n\n");
            }
        }));
        actions.addView(actBtn("加注释", new OnClickListener() {
            @Override
            public void onClick(View v) {
                ask("请给这个文件补充清晰的注释，并用 WRITE 命令写回同名文件：\n\n");
            }
        }));
        actions.addView(actBtn("▶ 运行", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runCurrent();
            }
        }));
        addView(actions, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        refresh(null);
    }

    private TextView btn(String label, OnClickListener l) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(12.5f);
        tv.setTextColor(getResources().getColor(R.color.accent));
        tv.setPadding(Util.dp(ctx, 10), Util.dp(ctx, 8), Util.dp(ctx, 8), Util.dp(ctx, 8));
        tv.setOnClickListener(l);
        return tv;
    }

    private TextView actBtn(String label, OnClickListener l) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(11.5f);
        tv.setTextColor(getResources().getColor(R.color.text));
        tv.setPadding(Util.dp(ctx, 10), Util.dp(ctx, 7), Util.dp(ctx, 10), Util.dp(ctx, 7));
        android.graphics.drawable.GradientDrawable g = new android.graphics.drawable.GradientDrawable();
        g.setColor(getResources().getColor(R.color.card));
        g.setCornerRadius(Util.dp(ctx, 12));
        tv.setBackground(g);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = Util.dp(ctx, 6);
        tv.setLayoutParams(lp);
        tv.setOnClickListener(l);
        return tv;
    }

    public void refresh(String selectName) {
        loading = true;
        adapter.clear();
        String[] names = ws.names();
        for (String n : names) adapter.add(n);
        adapter.notifyDataSetChanged();
        loading = false;
        if (names.length == 0) {
            current = "";
            editor.setText("");
            info.setText("工作区还是空的，点「新建」写第一个文件");
            return;
        }
        int idx = 0;
        if (selectName != null) {
            for (int i = 0; i < names.length; i++) {
                if (names[i].equals(selectName)) {
                    idx = i;
                    break;
                }
            }
        } else if (current.length() > 0) {
            for (int i = 0; i < names.length; i++) {
                if (names[i].equals(current)) {
                    idx = i;
                    break;
                }
            }
        }
        expectPos = idx;
        loading = true;
        spinner.setSelection(idx);
        loading = false;
        openFile(names[idx]);
    }

    /** 只刷新文件列表，不动编辑器里未保存的内容（切页时用）。 */
    public void refreshFilesOnly() {
        loading = true;
        adapter.clear();
        for (String n : ws.names()) adapter.add(n);
        adapter.notifyDataSetChanged();
        loading = false;
        String keep = current;
        if (keep != null && keep.length() > 0) {
            for (int i = 0; i < adapter.getCount(); i++) {
                if (keep.equals(adapter.getItem(i))) {
                    expectPos = i;
                    loading = true;
                    spinner.setSelection(i);
                    loading = false;
                    break;
                }
            }
        }
    }

    /** 编辑框和磁盘内容不一致就是有未保存改动（不能叫 isDirty，那是 View 的既有方法）。 */
    private boolean isDirtyText() {
        if (current == null || current.length() == 0) return false;
        String now = editor.getText().toString();
        return savedText == null || !savedText.equals(now);
    }

    public void openFile(String name) {
        // 切文件前先把当前编辑内容存回去：以前直接换文本，没保存的改动就这么没了
        if (current != null && current.length() > 0 && !current.equals(name) && isDirtyText()) {
            boolean ok = ws.writeText(current, editor.getText().toString());
            Toast.makeText(ctx, ok ? "已自动保存 " + current : "自动保存失败，原文件未改动",
                    Toast.LENGTH_SHORT).show();
        }
        current = name;
        String text = ws.readText(name);
        editor.setText(text);
        savedText = text;
        try {
            editor.setSelection(0);
        } catch (Throwable ignored) {
        }
        info.setText(name + " · " + text.length() + " 字符 · " + Util.humanSize(text.getBytes().length));
    }

    public void save() {
        if (current == null || current.length() == 0) {
            newFileDialog();
            return;
        }
        boolean ok = ws.writeText(current, editor.getText().toString());
        Toast.makeText(ctx, ok ? "已保存 " + current : "保存失败", Toast.LENGTH_SHORT).show();
        if (ok) {
            savedText = editor.getText().toString();
            info.setText(current + " · 已保存 · " + editor.getText().length() + " 字符");
        }
    }

    /** 运行当前文件：先把编辑器里的内容落盘，再真跑，输出用可滚动弹窗展示。 */
    private void runCurrent() {
        if (current == null || current.length() == 0) {
            Toast.makeText(ctx, "先选一个文件（或新建）再运行", Toast.LENGTH_SHORT).show();
            return;
        }
        // 以前不检查写盘结果：写失败也照样去跑，跑的是磁盘上的旧版本，
        // 屏幕上的输出和编辑器里的代码对不上，看着像「程序没生效」。
        if (!ws.writeText(current, editor.getText().toString())) {
            Toast.makeText(ctx, "保存失败，这次不运行（先看工作区是否可写）", Toast.LENGTH_LONG).show();
            info.setText(current + " · 保存失败，未运行");
            return;
        }
        info.setText(current + " · 已保存并运行…");
        final CodeRunner runner = new CodeRunner(ctx, ws);
        final String name = current;
        new Thread(new Runnable() {
            @Override
            public void run() {
                final CodeRunner.Result r = runner.run(name, null);
                final String out = (r.output == null ? "" : r.output).trim();
                post(new Runnable() {
                    @Override
                    public void run() {
                        info.setText(name + " · " + (r.ok ? "运行成功" : "运行失败")
                                + " · " + out.length() + " 字符输出");
                        TextView tv = new TextView(ctx);
                        tv.setText(out.length() == 0 ? "（无输出）" : out);
                        tv.setTextSize(12f);
                        tv.setTypeface(Typeface.MONOSPACE);
                        tv.setTextColor(getResources().getColor(R.color.text));
                        tv.setTextIsSelectable(true);
                        android.widget.ScrollView sv = new android.widget.ScrollView(ctx);
                        int pad = Util.dp(ctx, 12);
                        sv.setPadding(pad, pad, pad, pad);
                        sv.addView(tv);
                        new AlertDialog.Builder(ctx)
                                .setTitle(r.ok ? "运行输出" : "运行失败")
                                .setView(sv)
                                .setPositiveButton("关闭", null)
                                .setNeutralButton("发给 AI 排查", new android.content.DialogInterface.OnClickListener() {
                                    @Override
                                    public void onClick(android.content.DialogInterface d, int w) {
                                        ask("运行 " + name + " 的结果如下，请帮我分析并修改：\n\n```\n"
                                                + Util.truncate(out, 3000) + "\n```\n\n");
                                    }
                                })
                                .show();
                    }
                });
            }
        }, "editor-run").start();
    }

    private void newFileDialog() {
        final EditText et = new EditText(ctx);
        et.setHint("例如 main.py");
        et.setTextColor(getResources().getColor(R.color.text));
        et.setHintTextColor(getResources().getColor(R.color.sub));
        et.setSingleLine(true);
        new AlertDialog.Builder(ctx)
                .setTitle("新建文件")
                .setView(et)
                .setPositiveButton("创建", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        String name = Util.safeName(et.getText().toString());
                        if (name.length() == 0) {
                            Toast.makeText(ctx, "文件名无效", Toast.LENGTH_SHORT).show();
                            return;
                        }
                        // 同名文件不许直接清空：以前「新建」一个已存在的名字，原内容当场就没了
                        if (ws.resolve(name) != null && ws.resolve(name).exists()) {
                            Toast.makeText(ctx, "已经有同名文件：" + name
                                    + "。要改它请直接打开；要另存请换个名字。", Toast.LENGTH_LONG).show();
                            refresh(name);
                            return;
                        }
                        if (!ws.writeText(name, "")) {
                            Toast.makeText(ctx, "创建失败（工作区不可写）", Toast.LENGTH_LONG).show();
                            return;
                        }
                        refresh(name);
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void deleteDialog() {
        if (current.length() == 0) return;
        new AlertDialog.Builder(ctx)
                .setTitle("删除 " + current + "？")
                .setMessage("删除后不可恢复。")
                .setPositiveButton("删除", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        ws.delete(current);
                        current = "";
                        refresh(null);
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void ask(String prefix) {
        if (current.length() == 0) {
            Toast.makeText(ctx, "先选一个文件", Toast.LENGTH_SHORT).show();
            return;
        }
        String body = editor.getText().toString();
        // 以前只发前 2600 字，超出的静默丢掉，用户以为 AI 看了整个文件。
        // 现在放到 12000 字，并在真的截断时明说截了多少。
        String sent = body.length() > 12000 ? body.substring(0, 12000) : body;
        String note = body.length() > 12000
                ? "\n\n（注意：这个文件共 " + body.length() + " 字，这里只附了前 12000 字，后面部分没有发给你；"
                  + "需要看完整内容请用 READ 自己读一次。）" : "";
        String prompt = prefix + "文件：" + current + "\n```" + langOf(current) + "\n"
                + sent + "\n```" + note;
        if (host != null) host.askAgent(prompt);
    }

    private static String langOf(String name) {
        int i = name.lastIndexOf('.');
        if (i < 0) return "";
        String ext = name.substring(i + 1).toLowerCase(java.util.Locale.US);
        if (ext.equals("py")) return "python";
        if (ext.equals("js")) return "javascript";
        if (ext.equals("ts")) return "typescript";
        if (ext.equals("java")) return "java";
        if (ext.equals("kt")) return "kotlin";
        if (ext.equals("c") || ext.equals("h")) return "c";
        if (ext.equals("cpp") || ext.equals("cc")) return "cpp";
        if (ext.equals("go")) return "go";
        if (ext.equals("rs")) return "rust";
        if (ext.equals("sh")) return "bash";
        if (ext.equals("json")) return "json";
        if (ext.equals("html")) return "html";
        if (ext.equals("css")) return "css";
        if (ext.equals("sql")) return "sql";
        return "";
    }
}