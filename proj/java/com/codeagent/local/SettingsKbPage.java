package com.codeagent.local;

import android.content.Context;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;

/**
 * 设置 · 知识库页。
 * 三件事摆在一页：文档索引（切段 + 向量）、三层记忆的后两层（长期/短期）、以及一条检索测试。
 * 索引重建在后台线程跑，进度只回填这一页自己的状态行。
 */
public class SettingsKbPage {

    /** 页面要用的宿主能力：选文档、拍照取字、保存完成通知。 */
    public interface Host {
        void pickDocs();

        void ingestPhoto();

        void onSaved();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private CheckBox kbCb;
    private EditText kbTopEt;
    private TextView kbInfo;

    private CheckBox memOnCb;
    private EditText memTopEt;
    private EditText memCapEt;
    private EditText memDaysEt;
    private EditText memShortCapEt;
    private TextView memInfo;

    public SettingsKbPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    private static String raw(EditText et) {
        return et.getText().toString().trim();
    }

    private TextView saveButton() {
        return ui.saveButton(new Runnable() {
            public void run() {
                save();
                host.onSaved();
            }
        });
    }

    /** 只写这一页管的键；界面没建过就一个都不写。 */
    public void save() {
        if (kbCb != null) prefs.setB(Prefs.K_KB_ON, kbCb.isChecked());
        if (kbTopEt != null) prefs.setI(Prefs.K_KB_TOP, SettingRule.in(raw(kbTopEt), 4, 0, 999));
        if (memOnCb != null) prefs.setB(Prefs.K_MEM_ON, memOnCb.isChecked());
        if (memTopEt != null) prefs.setI(Prefs.K_MEM_TOP, SettingRule.in(raw(memTopEt), 4, 0, 50));
        if (memCapEt != null) prefs.setI(Prefs.K_MEM_LONG_CAP, SettingRule.in(raw(memCapEt), 300, 0, 100000));
        if (memDaysEt != null) prefs.setI(Prefs.K_MEM_SHORT_DAYS, SettingRule.in(raw(memDaysEt), 3, 0, 3650));
        if (memShortCapEt != null) prefs.setI(Prefs.K_MEM_SHORT_CAP, SettingRule.in(raw(memShortCapEt), 120, 0, 100000));
        if (memInfo != null) {
            // 摘要要读长期 + 短期两份记忆文件。放在保存路径上会卡输入响应，挪到后台再回填。
            final TextView tv = memInfo;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    final String s = Memory.summary(ctx);
                    tv.post(new Runnable() {
                        @Override
                        public void run() {
                            tv.setText(s);
                        }
                    });
                }
            }).start();
        }
    }

    public LinearLayout build() {
        LinearLayout body = ui.newBody();

        body.addView(ui.groupLabel("开关"));
        kbCb = ui.check("提问时自动检索知识库", prefs.b(Prefs.K_KB_ON, true));
        body.addView(kbCb);
        kbTopEt = ui.fieldGroup(body, "每次最多取几段（填 0 = 命中多少给多少）",
                String.valueOf(prefs.i(Prefs.K_KB_TOP, 4)), InputType.TYPE_CLASS_NUMBER);

        body.addView(ui.groupLabel("索引"));
        kbInfo = ui.hint(KnowledgeBase.summary(ctx));
        body.addView(kbInfo);

        LinearLayout r1 = new LinearLayout(ctx);
        r1.setOrientation(LinearLayout.HORIZONTAL);
        r1.addView(ui.button("重建索引", new OnClickListener() {
            @Override
            public void onClick(View v) {
                rebuildIndex();
            }
        }));
        r1.addView(ui.button("导入文档", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickDocs();
            }
        }));
        body.addView(r1);

        body.addView(ui.button("拍一张照，取字入库（用视觉模型抄字后自动建索引）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.ingestPhoto();
            }
        }));

        body.addView(ui.groupLabel("记忆（三层里的后两层）"));
        memInfo = ui.hint(Memory.summary(ctx));
        body.addView(memInfo);
        memOnCb = ui.check("自动记忆：每轮记短期；你交代「以后都这样」时升级成长期",
                prefs.b(Prefs.K_MEM_ON, true));
        body.addView(memOnCb);
        memTopEt = ui.fieldGroup(body, "每次最多带几条记忆进提示（0 = 不带）",
                String.valueOf(prefs.i(Prefs.K_MEM_TOP, 4)), InputType.TYPE_CLASS_NUMBER);
        memCapEt = ui.fieldGroup(body, "长期记忆最多存几条（0 = 不限，满了先淘汰最久没用的）",
                String.valueOf(prefs.i(Prefs.K_MEM_LONG_CAP, 300)), InputType.TYPE_CLASS_NUMBER);
        memDaysEt = ui.fieldGroup(body, "短期草稿保留几天（0 = 不过期）",
                String.valueOf(prefs.i(Prefs.K_MEM_SHORT_DAYS, 3)), InputType.TYPE_CLASS_NUMBER);
        memShortCapEt = ui.fieldGroup(body, "短期草稿最多存几条（0 = 不限，满了先淘汰最早的）",
                String.valueOf(prefs.i(Prefs.K_MEM_SHORT_CAP, 120)), InputType.TYPE_CLASS_NUMBER);

        LinearLayout memRow = new LinearLayout(ctx);
        memRow.setOrientation(LinearLayout.HORIZONTAL);
        memRow.addView(ui.button("清空长期记忆", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Memory.clear(ctx, Memory.KIND_LONG);
                if (memInfo != null) memInfo.setText(Memory.summary(ctx));
                Toast.makeText(ctx, "长期记忆已清空", Toast.LENGTH_SHORT).show();
            }
        }));
        memRow.addView(ui.button("清空短期草稿", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Memory.clear(ctx, Memory.KIND_SHORT);
                if (memInfo != null) memInfo.setText(Memory.summary(ctx));
                Toast.makeText(ctx, "短期草稿已清空", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(memRow);
        body.addView(ui.hint("三层分工：知识库放你的文档（要你自己导入）；长期记忆放你的偏好和结论（有上限，旧的会自动淘汰）；"
                + "短期草稿放最近几轮的问答（按天数过期）。检索时三路一起看，编号分别用 K / M 打头，"
                + "和联网材料的数字编号不混。"));

        body.addView(ui.groupLabel("检索测试"));
        final EditText qt = new EditText(ctx);
        qt.setHint("输入一句话，看能命中哪几段…");
        qt.setTextColor(ctx.getResources().getColor(R.color.text));
        qt.setTextSize(13f);
        body.addView(qt);
        final TextView out = ui.hint("");
        body.addView(ui.button("检索", new OnClickListener() {
            @Override
            public void onClick(View v) {
                final String q = qt.getText().toString().trim();
                if (q.length() == 0) {
                    out.setText("先写一句要查的话。");
                    return;
                }
                int k = prefs.i(Prefs.K_KB_TOP, 4);
                if (k <= 0) k = 8;
                final int kk = k;
                // 向量检索第一次要现场加载几百兆模型，放界面线程会直接冻住、甚至被判「无响应」。
                out.setText("正在检索…（首次要加载向量模型，可能要几秒）");
                new Thread(new Runnable() {
                    public void run() {
                        String result;
                        try {
                            List<KnowledgeBase.Chunk> hits = KnowledgeBase.search(ctx, q, kk, 0);
                            result = (hits == null || hits.isEmpty())
                                    ? "没命中。知识库可能还是空的，先导入文档再重建索引。"
                                    : ("命中 " + hits.size() + " 段：\n\n" + KnowledgeBase.block(hits));
                        } catch (Throwable t) {
                            result = "检索出错：" + t;
                        }
                        final String rr = result;
                        out.post(new Runnable() {
                            public void run() {
                                out.setText(rr);
                            }
                        });
                    }
                }, "kb-query").start();
            }
        }));
        body.addView(out);

        body.addView(ui.groupLabel("说明"));
        body.addView(ui.hint("· 索引文件 kb.bin 存在 App 私有目录，删 App 会一起没；\n"
                + "· 文档放进工作区或从「导入文档」挑，重建索引时按修改时间增量处理，没改的文件直接复用旧切段；\n"
                + "· 记忆和知识库是两套：文档归知识库，你交代的偏好与结论归长期记忆。"));

        body.addView(saveButton());
        return body;
    }

    /** 重建索引：后台跑，进度回填本页状态行，不阻塞界面。 */
    public void rebuildIndex() {
        final TextView tv = kbInfo;
        if (tv == null) return;
        tv.setText("正在切段 + 算向量…");
        new Thread(new Runnable() {
            @Override
            public void run() {
                KnowledgeBase.Result r;
                try {
                    r = KnowledgeBase.build(ctx, new KnowledgeBase.Progress() {
                        @Override
                        public void onStep(String name, int chunks, int segs) {
                            final String line = "已处理 " + name + " · 段 " + segs + " / 入索引 " + chunks;
                            tv.post(new Runnable() {
                                public void run() {
                                    tv.setText(line);
                                }
                            });
                        }
                    });
                } catch (Throwable t) {
                    final String msg = "重建失败：" + t;
                    tv.post(new Runnable() {
                        public void run() {
                            tv.setText(msg);
                        }
                    });
                    return;
                }
                final String done = r == null ? "重建结束（没有可读文档）"
                        : (r.ok ? ("索引完成 · 文件 " + r.files + " 个 / 段 " + r.chunks) : r.msg);
                tv.post(new Runnable() {
                    public void run() {
                        tv.setText(done);
                    }
                });
            }
        }, "kb-rebuild").start();
    }

    /** 索引有增删后刷新摘要那一行。 */
    public void refreshKb() {
        if (kbInfo != null) kbInfo.setText(KnowledgeBase.summary(ctx));
    }

    public void refreshMem() {
        if (memInfo != null) memInfo.setText(Memory.summary(ctx));
    }
}
