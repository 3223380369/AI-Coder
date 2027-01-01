package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;

/**
 * 设置 · 模型与推理页。
 * 本地模型与云端接口二选一、主模型与视觉投影器选择、上下文/线程/采样参数、
 * 种子与生成超时、空闲卸载，以及换模型后按设备回填推荐值。
 */
public class SettingsModelPage {

    /** 页面要的宿主能力：选文件、下模型、卸载、保存完成。 */
    public interface Host {
        void pickGgufFile();

        void pickMmprojFile();

        /** 选翻译专用模型（独立槽位，不顶替主模型）。 */
        void pickTranslateModel();

        void downloadModel(String url, String fileName);

        void unloadModel();

        void onSaved();

        /** 模式切换后让首页卡片跟着变。 */
        void refreshHub();

        /** 性能与内存的对照验收：固定输入、冷热两轮，四项指标（会真加载模型跑两轮）。 */
        void runPerfBench();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private TextView modelPathView;
    private TextView integrityView;
    private TextView mmprojView;
    private CheckBox visionCb;
    private TextView modeLocal;
    private TextView modeRemote;
    private EditText ctxEt;
    private EditText threadsEt;
    private EditText tempEt;
    private EditText topPEt;
    private EditText repeatEt;
    private EditText seedEt;
    private EditText maxTokEt;
    private EditText genTimeoutEt;
    private EditText baseEt;
    private EditText keyEt;
    private EditText rmodelEt;
    private CheckBox noThinkCb;
    private CheckBox idleCb;
    private EditText idleMinEt;
    private EditText vidFramesEt;
    private EditText visionTokEt;    private EditText extraEt;
    /** 翻译槽位：状态一行 + 本机候选（可以点一行直接绑，不用再翻文件管理器）。 */
    private TextView transView;
    private LinearLayout transCandBox;
    /** OCR 槽位：状态一行（权重 / 投影器各缺哪一半都写清楚） */
    private TextView ocrView;
    private CheckBox ocrOnCb;
    private EditText ocrTokEt;

    public SettingsModelPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    private static String raw(EditText et) {
        return et.getText().toString().trim();
    }

    private static String editStr(EditText et, String def) {
        if (et == null) return def;
        String s = et.getText().toString().trim();
        return s.length() == 0 ? def : s;
    }

    private static float parseFloat(EditText et, float def) {
        if (et == null) return def;
        try {
            String s = et.getText().toString().trim();
            return s.length() == 0 ? def : Float.parseFloat(s);
        } catch (Throwable t) {
            return def;
        }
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
        prefs.setI(Prefs.K_CTX, SettingRule.in(raw(ctxEt), prefs.i(Prefs.K_CTX, Prefs.DEF_CTX), 512, Integer.MAX_VALUE));
        prefs.setI(Prefs.K_THREADS, SettingRule.in(raw(threadsEt), prefs.i(Prefs.K_THREADS, 4), 1, Integer.MAX_VALUE));
        prefs.setF(Prefs.K_TEMP, parseFloat(tempEt, prefs.f(Prefs.K_TEMP, 0.7f)));
        prefs.setF(Prefs.K_TOPP, parseFloat(topPEt, prefs.f(Prefs.K_TOPP, 0.9f)));
        prefs.setF(Prefs.K_REPEAT, parseFloat(repeatEt, prefs.f(Prefs.K_REPEAT, 1.1f)));
        prefs.setI(Prefs.K_MAXTOK, SettingRule.in(raw(maxTokEt), prefs.i(Prefs.K_MAXTOK, 768), 1, Integer.MAX_VALUE));
        // 种子：0 表示每次随机，其余按填的值固定；负数一律当 0。
        prefs.setI(Prefs.K_SEED, Math.max(0, SettingRule.in(raw(seedEt), prefs.i(Prefs.K_SEED, 42), 0, Integer.MAX_VALUE)));
        // 生成超时只认用户填的值：0 = 不限制，不在保存时偷偷加回上限。
        prefs.setI(Prefs.K_GEN_TIMEOUT, SettingRule.in(raw(genTimeoutEt), prefs.i(Prefs.K_GEN_TIMEOUT, 0), 0, Integer.MAX_VALUE));
        prefs.setStr(Prefs.K_BASE, editStr(baseEt, prefs.str(Prefs.K_BASE, "")));
        prefs.setStr(Prefs.K_KEY, editStr(keyEt, prefs.str(Prefs.K_KEY, "")));
        prefs.setStr(Prefs.K_RMODEL, editStr(rmodelEt, prefs.str(Prefs.K_RMODEL, "")));
        if (visionCb != null) prefs.setB(Prefs.K_VISION, visionCb.isChecked());
        if (noThinkCb != null) prefs.setB(Prefs.K_NO_THINK, noThinkCb.isChecked());
        if (extraEt != null) prefs.setStr(Prefs.K_EXTRA, extraEt.getText().toString());
        if (idleCb != null) prefs.setB(Prefs.K_IDLE_UNLOAD, idleCb.isChecked());
        if (idleMinEt != null) prefs.setI(Prefs.K_IDLE_MIN, SettingRule.in(raw(idleMinEt), 30, 1, 120));
        // 视频抽帧上限：0 = 按时长和可用内存自动，填多少就真抽多少
        if (vidFramesEt != null) prefs.setI(Prefs.K_VID_FRAMES, SettingRule.in(raw(vidFramesEt), 0, 0, Integer.MAX_VALUE));
        // 视觉 token 上限：0 = 跟模型默认；有上限时越小越快（看图速度的直接旋钮）
        if (visionTokEt != null) prefs.setI(Prefs.K_VISION_TOKENS, SettingRule.in(raw(visionTokEt), 384, 0, 4096));
        // 子智能体池的角色分配不在这里，在设置 →「子智能体」页
        // 保存后按当前真实状态重算翻译那一格与候选（模型可能刚被拷进来，条目不能还是上次的）
        refreshTrans();
        refreshTransCandidates();
        if (ocrOnCb != null) prefs.setB(Prefs.K_OCR_ON, ocrOnCb.isChecked());
        // OCR 视觉 token：脑图慢就调它，改完下一次识别立刻按新值走
        if (ocrTokEt != null) prefs.setI(Prefs.K_OCR_VTOK, SettingRule.in(raw(ocrTokEt), 1024, 64, 4096));
        refreshOcr();
    }

    /** 按设备推荐值回填三个框，不覆盖用户已保存的其它项。 */
    public void applyTuned(int ctxSize, int threads, int maxTokens) {
        if (ctxEt != null) ctxEt.setText(String.valueOf(ctxSize));
        if (threadsEt != null) threadsEt.setText(String.valueOf(threads));
        if (maxTokEt != null) maxTokEt.setText(String.valueOf(maxTokens));
    }

    /** 主模型与视觉状态变化后刷新本页那几行文字。 */
    public void refreshInfo() {
        if (modelPathView != null) {
            String mp = prefs.modelPath();
            if (mp == null || mp.length() == 0) {
                modelPathView.setText("未选择模型");
            } else {
                File f = new File(mp);
                modelPathView.setText(f.getName() + " · " + (f.exists() ? Util.humanSize(f.length()) : "文件不存在"));
            }
        }
        if (visionCb != null) visionCb.setChecked(prefs.visionOn());
        refreshMmproj();
        refreshIntegrity();
        refreshTrans();
        if (ocrOnCb != null) ocrOnCb.setChecked(prefs.b(Prefs.K_OCR_ON, true));
        refreshOcr();
    }

    /** 翻译槽位那行状态：按绑定与文件是否真在现算，不写死。 */
    private void refreshTrans() {
        if (transView == null) return;
        transView.setText("翻译模型：" + TransLocal.status(prefs));
    }

    /**
     * 本机扫到的「适合拿来翻译」的小模型，直接列成可点的行。
     * 用户自己拷进来的 0.5B~1B 就在手机里，不该还要再去文件管理器翻一遍。
     */
    private void refreshTransCandidates() {
        final LinearLayout box = transCandBox;
        if (box == null) return;
        box.removeAllViews();
        box.addView(ui.hint("正在本机扫描适合翻译的小模型（0.1G~4G 的对话模型）…"));
        new Thread(new Runnable() {
            @Override
            public void run() {
                final java.util.List<File> cands = new java.util.ArrayList<File>();
                java.util.List<ModelPlan.DirStat> stats = null;
                try {
                    stats = ModelPlan.report(ctx);
                    final String mainAbs = prefs.modelPath();
                    final long mainLen = mainAbs == null || mainAbs.length() == 0
                            ? -1 : new File(mainAbs).length();
                    final String mainName = mainAbs == null || mainAbs.length() == 0
                            ? "" : new File(mainAbs).getName();
                    for (File f : ModelPlan.scan(ctx)) {
                        try {
                            if (ModelDetect.slotOf(f) != ModelDetect.MAIN) continue;
                        } catch (Throwable ignored) {
                            continue;
                        }
                        long mb = f.length() / (1024 * 1024);
                        if (mb < 100 || mb > 4096) continue;
                        // 主模型本身不重复列：绑自己等于没绑。
                        // 同名不同位置（用户把同一个模型复制到 Download 和 Download/gguf 各一份）
                        // 也一起排掉，否则列表里两行长得一模一样，绑上去还以为换了个模型。
                        if (f.getAbsolutePath().equals(mainAbs)) continue;
                        if (mainLen > 0 && f.length() == mainLen && f.getName().equals(mainName)) continue;
                        cands.add(f);
                    }
                    java.util.Collections.sort(cands, new java.util.Comparator<File>() {
                        public int compare(File a, File b) {
                            return Long.compare(a.length(), b.length());
                        }
                    });
                } catch (Throwable ignored) {
                }
                final String scanLine = describeScan(stats);
                box.post(new Runnable() {
                    @Override
                    public void run() {
                        if (box != transCandBox || box == null) return;
                        box.removeAllViews();
                        if (cands.isEmpty()) {
                            box.addView(ui.hint("本机没扫到可以当翻译用的小模型。\n" + scanLine
                                    + "\n把 0.5B~1B 的 gguf（例如 Qwen3.5-0.6B / Flash 系列）放到"
                                    + " Download 或 Download/gguf，回来点「保存」再进这一页就会出现。"));
                            return;
                        }
                        box.addView(ui.hint("本机扫到 " + cands.size() + " 个可以当翻译用的小模型，"
                                + "点名字直接绑上（不用再挑文件）："));
                        int shown = 0;
                        for (final File f : cands) {
                            if (shown >= 6) break;
                            shown++;
                            box.addView(ui.button(f.getName() + " · " + Util.humanSize(f.length()),
                                    new OnClickListener() {
                                        public void onClick(View v) {
                                            prefs.setStr(Prefs.K_TRANSLATE_MODEL, f.getAbsolutePath());
                                            refreshTrans();
                                            Toast.makeText(ctx, "已把「" + f.getName()
                                                    + "」设为翻译模型（只给「译」用，不顶替主模型）",
                                                    Toast.LENGTH_LONG).show();
                                        }
                                    }));
                        }
                        if (cands.size() > shown) {
                            box.addView(ui.hint("还有 " + (cands.size() - shown)
                                    + " 个没列出来，去「模型文件管理」按需挑。"));
                        }
                        box.addView(ui.hint(scanLine));
                    }
                });
            }
        }, "trans-scan").start();
    }

    /** 把扫描实况写成一句话：读到几个、哪些目录读不到（权限）。 */
    static String describeScan(java.util.List<ModelPlan.DirStat> stats) {
        if (stats == null || stats.isEmpty()) return "没有可扫的目录。";
        StringBuilder sb = new StringBuilder("扫描实况：");
        int denied = 0;
        int total = 0;
        for (ModelPlan.DirStat s : stats) {
            total += s.models;
            if ("denied".equals(s.state)) denied++;
        }
        sb.append("共 ").append(stats.size()).append(" 个目录，找到 ").append(total).append(" 个模型文件");
        if (denied > 0) {
            sb.append("；其中 ").append(denied)
                    .append(" 个目录读不进来（多半是没给「所有文件访问权限」，去「模型文件管理」顶部授权）");
        }
        sb.append("。\n");
        for (ModelPlan.DirStat s : stats) {
            sb.append("· ").append(s.path).append(" → ");
            if ("missing".equals(s.state)) sb.append("目录不存在");
            else if ("denied".equals(s.state)) sb.append("读不到（缺权限）");
            else sb.append(s.models).append(" 个").append(s.truncated ? "（超过扫描上限，已截断）" : "");
            sb.append('\n');
        }
        return sb.toString().trim();
    }

    /** 完整性一行：只在有主模型时说话，说「跟清单一致 / 没登记过 / 变了」。 */
    private void refreshIntegrity() {
        if (integrityView == null) return;
        final String mp = prefs.modelPath();
        if (mp == null || mp.length() == 0) {
            integrityView.setText("");
            return;
        }
        // 体积或时间对不上时要真算一遍 SHA-256（GB 级文件几十秒），绝不能压在界面上算，
        // 否则「进设置页」直接卡住甚至 ANR。这里先给个占位，后台算完再回填。
        integrityView.setText("模型完整性：正在对清单…");
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        final String[] out = new String[1];
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    ModelIntegrity.Status s = ModelIntegrity.check(new File(mp));
                    out[0] = "模型完整性：" + ModelIntegrity.shortLine(s);
                } catch (Throwable t) {
                    out[0] = "模型完整性：查不了（" + t.getMessage() + "）";
                }
                h.post(new Runnable() {
                    @Override
                    public void run() {
                        if (integrityView != null) integrityView.setText(out[0]);
                    }
                });
            }
        }, "integrity-check").start();
    }

    /** 重新校验：整份算一遍 SHA-256，算的时候弹进度，算完给结论并可顺手登记。 */
    private void reverify() {
        String mp = prefs.modelPath();
        if (mp == null || mp.length() == 0) {
            Toast.makeText(ctx, "先选一个模型", Toast.LENGTH_SHORT).show();
            return;
        }
        final File f = new File(mp);
        if (!f.isFile()) {
            Toast.makeText(ctx, "模型文件不在了", Toast.LENGTH_SHORT).show();
            refreshIntegrity();
            return;
        }
        final AlertDialog dlg = new AlertDialog.Builder(ctx)
                .setTitle("正在校验 " + f.getName())
                .setMessage("0%")
                .setCancelable(false)
                .create();
        dlg.show();
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        new Thread(new Runnable() {
            @Override
            public void run() {
                final ModelIntegrity.Status s = ModelIntegrity.verifyDeep(f,
                        new ModelIntegrity.Progress() {
                            @Override
                            public void onProgress(long done, long total) {
                                final int pct = total > 0 ? (int) (done * 100 / total) : 0;
                                h.post(new Runnable() {
                                    @Override
                                    public void run() {
                                        try {
                                            dlg.setMessage(pct + "%  " + (pct >= 100 ? "算完了" : "正在算校验值"));
                                        } catch (Throwable ignored) {
                                        }
                                    }
                                });
                            }
                        });
                h.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            dlg.dismiss();
                        } catch (Throwable ignored) {
                        }
                        // 没有记录的文件（FIRST）当场登记，否则「以后每次加载都会对一遍」是句空话。
                        if (s.state == ModelIntegrity.FIRST) {
                            new Thread(new Runnable() {
                                @Override
                                public void run() {
                                    ModelIntegrity.record(f, "手动校验登记", null);
                                    h.post(new Runnable() {
                                        @Override
                                        public void run() {
                                            refreshIntegrity();
                                            new AlertDialog.Builder(ctx)
                                                    .setTitle("已登记")
                                                    .setMessage("这份文件以前没有记录，现在按这次算出的校验值登记好了。"
                                                            + "\n以后每次加载都会先对一遍，对不上会拒绝加载并写进加载诊断。")
                                                    .setPositiveButton("知道了", null)
                                                    .show();
                                        }
                                    });
                                }
                            }, "integrity-record").start();
                            return;
                        }
                        refreshIntegrity();
                        if (s.state == ModelIntegrity.OK) {
                            new AlertDialog.Builder(ctx)
                                    .setTitle("校验结果")
                                    .setMessage(ModelIntegrity.shortLine(s) + "\n\n这份文件跟清单一致，可以放心加载。")
                                    .setPositiveButton("知道了", null)
                                    .show();
                            return;
                        }
                        // 对不上：按现在这份重新登记得由用户点头，不能自己改清单。
                        new AlertDialog.Builder(ctx)
                                .setTitle("校验结果")
                                .setMessage(ModelIntegrity.shortLine(s)
                                        + "\n\n这份文件和清单对不上，按现有记录加载会被拦下。"
                                        + "\n如果这份文件是你自己换的、确认是好的，可以按现在这份重新登记；"
                                        + "不是的话建议重新下载或重新导入。")
                                .setPositiveButton("按现在这份登记", new android.content.DialogInterface.OnClickListener() {
                                    @Override
                                    public void onClick(android.content.DialogInterface d, int w) {
                                        new Thread(new Runnable() {
                                            @Override
                                            public void run() {
                                                ModelIntegrity.record(f, "手动重新登记", null);
                                                h.post(new Runnable() {
                                                    @Override
                                                    public void run() {
                                                        refreshIntegrity();
                                                        Toast.makeText(ctx, "已按现在这份重新登记", Toast.LENGTH_SHORT).show();
                                                    }
                                                });
                                            }
                                        }, "integrity-record").start();
                                    }
                                })
                                .setNegativeButton("保留原记录", null)
                                .show();
                    }
                });
            }
        }, "integrity-verify").start();
    }

    /** 内存账本：把权重/KV/缓冲逐项摊开，跟可用内存对一次账。算的时候要读大文件的头部，放到后台线程算。 */
    private void showLedger() {
        final AlertDialog wait = new AlertDialog.Builder(ctx)
                .setTitle("正在算内存账本")
                .setMessage("读模型结构…")
                .setCancelable(true)
                .create();
        wait.show();
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        new Thread(new Runnable() {
            @Override
            public void run() {
                final String text;
                String err = null;
                try {
                    text = MemLedger.report(ctx, prefs);
                } catch (final Throwable t) {
                    err = String.valueOf(t.getMessage());
                    h.post(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                wait.dismiss();
                            } catch (Throwable ignored) {
                            }
                            Toast.makeText(ctx, "账本算不出来：" + t.getMessage(), Toast.LENGTH_LONG).show();
                        }
                    });
                    return;
                }
                final String body = text;
                h.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            wait.dismiss();
                        } catch (Throwable ignored) {
                        }
                        TextView tv = new TextView(ctx);
                        tv.setText(body);
                        tv.setTextSize(12.5f);
                        tv.setTextIsSelectable(true);
                        int pad = (int) (16 * ctx.getResources().getDisplayMetrics().density);
                        tv.setPadding(pad, pad, pad, pad);
                        ScrollView sv = new ScrollView(ctx);
                        sv.addView(tv);
                        new AlertDialog.Builder(ctx)
                                .setTitle("内存账本")
                                .setView(sv)
                                .setPositiveButton("关闭", null)
                                .show();
                    }
                });
            }
        }, "mem-ledger").start();
    }

    /** 视觉投影器状态：路径、体积、是否和主模型同目录，都摆出来，省得加载失败还得猜。 */
    public void refreshMmproj() {
        if (mmprojView == null) return;
        // 视觉关着的时候只读不写：不能因为打开这一页就顺手把某个 mmproj 绑上，
        // 否则主模型换成文本模型后，设置里会一直挂着一个用不到（甚至系列不匹配）的投影器。
        if (!prefs.visionOn()) {
            String cur = prefs.str(Prefs.K_MMPROJ, "");
            if (cur.length() == 0) {
                mmprojView.setText("未绑定 · 视觉理解关着，不会加载投影器（需要看图时再勾选并选择 mmproj）");
            } else {
                File f = new File(cur);
                mmprojView.setText(f.getName() + " · " + (f.exists() ? Util.humanSize(f.length()) : "文件不存在")
                        + " · 已选择但视觉关着，不占用内存");
            }
            return;
        }
        String mp = prefs.mmprojPathAuto();
        if (mp == null || mp.length() == 0) {
            int[] c = countModelFiles();
            mmprojView.setText("没找到可用的 mmproj：models 目录里扫到 " + c[0] + " 个模型文件，"
                    + "其中名字带 mmproj 的 " + c[1] + " 个"
                    + (c[1] > 0 ? "（文件头不是真 GGUF，或者和主模型不同系列，所以没自动绑）" : "（一个都没放）")
                    + "。看图需要和主模型同系列的 mmproj。");
            return;
        }
        File f = new File(mp);
        mmprojView.setText(f.getName() + " · "
                + (f.exists() ? Util.humanSize(f.length()) : "文件不存在（可能被清理了，请重新选择）"));
    }

    /** 数一下 models 目录里到底有多少模型文件、其中多少名字带 mmproj，用于把提示写成实测数字。 */
    private int[] countModelFiles() {
        int total = 0, named = 0;
        try {
            for (File d : ModelDir.all(ctx)) {
                File[] fs = d.listFiles();
                if (fs == null) continue;
                for (File f : fs) {
                    if (!f.isFile()) continue;
                    String n = f.getName().toLowerCase(java.util.Locale.US);
                    if (!n.endsWith(".gguf") && !n.endsWith(".bin")) continue;
                    total++;
                    if (n.contains("mmproj")) named++;
                }
            }
        } catch (Throwable ignored) {
        }
        return new int[]{total, named};
    }

    public void syncMode() {
        boolean local = prefs.isLocal();
        if (modeLocal != null) ui.stylePill(modeLocal, local);
        if (modeRemote != null) ui.stylePill(modeRemote, !local);
    }

    /**
     * 按这台机器真实的物理内存和核数算推荐档位，再对照当前主模型的实际体积给结论。
     * 以前这里是写死的一句「16G 上 3B～4B」，换机型、换模型都不会变——就是用户说的“还是之前的文案”。
     */
    private String modelFitHint() {
        long totalMb = 0, availMb = 0;
        try {
            android.app.ActivityManager am = (android.app.ActivityManager)
                    ctx.getSystemService(android.content.Context.ACTIVITY_SERVICE);
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            totalMb = mi.totalMem / (1024 * 1024);
            availMb = mi.availMem / (1024 * 1024);
        } catch (Throwable ignored) {
        }
        int cores = Runtime.getRuntime().availableProcessors();
        // 按「此刻真能用的内存」算，不按物理总量算：物理 16G 的手机开着一堆后台时只剩 5G，
        // 照总量推 9B 会直接 OOM，所以两数都摆出来、建议按可用来定。
        long judge = availMb > 0 ? availMb : totalMb;
        String tier;
        if (judge >= 30000) {
            tier = "14B 以内 Q4（还能开长上下文）";
        } else if (judge >= 12000) {
            tier = "9B 以内 Q4；日常甜点是 4B";
        } else if (judge >= 8000) {
            tier = "4B Q4 封顶，开长上下文时降到 2B";
        } else if (judge >= 5000) {
            tier = "2B～4B Q4（4B 要关掉长上下文）";
        } else if (judge >= 3000) {
            tier = "2B Q4 封顶";
        } else {
            tier = "1B～1.5B Q4 封顶";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("这台机器：物理 ")
                .append(totalMb > 0 ? String.format(java.util.Locale.US, "%.1f GB", totalMb / 1024.0) : "读取失败")
                .append("，此刻可用 ")
                .append(availMb > 0 ? String.format(java.util.Locale.US, "%.1f GB", availMb / 1024.0) : "读取失败")
                .append("，").append(cores).append(" 核 → 现在这一档建议 ").append(tier).append("。");
        String cur = prefs.modelPath();
        if (cur == null || cur.length() == 0) {
            sb.append("\n还没有设主模型。");
            return sb.toString();
        }
        File f = new File(cur);
        if (!f.isFile()) {
            sb.append("\n当前主模型 ").append(f.getName()).append(" 文件不存在，去下面重新选一个。");
            return sb.toString();
        }
        long mb = f.length() / (1024 * 1024);
        sb.append("\n当前主模型 ").append(f.getName()).append("（").append(Util.humanSize(f.length())).append("）。");
        // 拿「此刻可用内存」比，不是拿物理总量比：物理 16G 但只剩 5G 时，装 4G 模型一样会被系统杀掉。
        long ref = availMb > 0 ? availMb : totalMb;
        if (mb > ref * 0.85) {
            sb.append("已经贴上可用内存上限，加载大概率失败，换小一档。");
        } else if (mb > ref * 0.5) {
            sb.append("占了可用内存一半以上，上下文别开太高，否则 KV 缓存会顶到上限。");
        } else {
            sb.append("体积和此刻可用内存匹配。");
        }
        return sb.toString();
    }

    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("推理模式"));
        LinearLayout modeRow = new LinearLayout(ctx);
        modeRow.setOrientation(LinearLayout.HORIZONTAL);
        modeLocal = ui.pill("本地 GGUF 模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MODE, "local");
                syncMode();
                host.refreshHub();
            }
        });
        modeRemote = ui.pill("云端 API", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MODE, "remote");
                syncMode();
                host.refreshHub();
            }
        });
        modeRow.addView(modeLocal);
        modeRow.addView(modeRemote);
        body.addView(modeRow);

        body.addView(ui.groupLabel("本地模型"));
        modelPathView = ui.hint("未选择模型");
        body.addView(modelPathView);
        LinearLayout modelBtns = new LinearLayout(ctx);
        modelBtns.setOrientation(LinearLayout.HORIZONTAL);
        modelBtns.addView(ui.button("选择 .gguf", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickGgufFile();
            }
        }));
        modelBtns.addView(ui.button("下载推荐", new OnClickListener() {
            @Override
            public void onClick(View v) {
                modelDialog();
            }
        }));
        modelBtns.addView(ui.button("卸载内存", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.unloadModel();
            }
        }));
        body.addView(modelBtns);
        body.addView(ui.hint(modelFitHint()));
        // 上次加载的结果就摆在模型这一页：成功也说、失败也说，并指到诊断日志，
        // 免得「加载失败」只有一闪而过的提示，回头没有依据。
        try {
            String last = LoadDiag.lastBlock(ctx);
            if (last.length() == 0) {
                body.addView(ui.hint("还没有加载记录。加载成功或失败都会写进「设置 → 日志与自检 → 加载诊断」。"));
            } else {
                String one = last.replace("\n", " · ").replace("=== ", "").trim();
                if (one.length() > 220) one = one.substring(0, 220) + "…";
                body.addView(ui.hint("上次加载： " + one + "\n完整记录在「设置 → 日志与自检 → 加载诊断」。"));
            }
        } catch (Throwable ignored) {
        }

        // 完整性 + 内存账本：一个回答「这份文件还是原来那份吗」，一个回答「它到底要吃多少内存」。
        // 两个都做成当场可点的按钮，不让人再去别处翻。
        integrityView = ui.hint("");
        body.addView(integrityView);
        LinearLayout chkRow = new LinearLayout(ctx);
        chkRow.setOrientation(LinearLayout.HORIZONTAL);
        chkRow.addView(ui.button("重新校验", new OnClickListener() {
            @Override
            public void onClick(View v) {
                reverify();
            }
        }));
        chkRow.addView(ui.button("内存账本", new OnClickListener() {
            @Override
            public void onClick(View v) {
                showLedger();
            }
        }));
        chkRow.addView(ui.button("性能实测", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.runPerfBench();
            }
        }));
        body.addView(chkRow);
        refreshIntegrity();

        // ---- 翻译模型：独立槽位 ----
        // 以前翻译只是主模型上的一个用法，想换翻译模型只能换主模型，等于翻译没有自己的配置位。
        // 现在它有独立路径键（trans_model_path 之外的 translate_model_path），状态按真实文件现算。
        body.addView(ui.groupLabel("翻译模型（独立槽位）"));
        body.addView(ui.hint("输入框旁「译」用的模型，和主模型分开：绑了小模型就只加载它，译完立刻释放，"
                + "不顶替主模型、不常驻内存。留空则沿用主模型（不多占一份内存）。"
                + "选 0.5B~1B 的指令模型最划算，翻译这种单步任务用不着主模型那么大的。"));
        transView = ui.hint("");
        body.addView(transView);
        LinearLayout transRow = new LinearLayout(ctx);
        transRow.setOrientation(LinearLayout.HORIZONTAL);
        transRow.addView(ui.button("选择翻译模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickTranslateModel();
            }
        }));
        transRow.addView(ui.button("清空（回退主模型）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_TRANSLATE_MODEL, "");
                refreshTrans();
                Toast.makeText(ctx, "已清空翻译模型，之后翻译走主模型", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(transRow);
        refreshTrans();
        // 本机扫描到的候选：用户已经拷进手机的对话小模型，可以直接点一行绑上，不用再挑文件
        transCandBox = new LinearLayout(ctx);
        transCandBox.setOrientation(LinearLayout.VERTICAL);
        body.addView(transCandBox);
        refreshTransCandidates();


        body.addView(ui.groupLabel("图片理解（本地视觉）"));
        visionCb = ui.check("启用图片理解（需要配套 mmproj 文件）", prefs.visionOn());
        body.addView(visionCb);
        mmprojView = ui.hint("未选择 mmproj（视觉投影器）");
        body.addView(mmprojView);
        LinearLayout mmRow = new LinearLayout(ctx);
        mmRow.setOrientation(LinearLayout.HORIZONTAL);
        mmRow.addView(ui.button("选择 mmproj", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickMmprojFile();
            }
        }));
        mmRow.addView(ui.button("清除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_MMPROJ, "");
                refreshMmproj();
                Toast.makeText(ctx, "已清除 mmproj", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(mmRow);
        // 看图慢的真正旋钮：视觉 token 越多越准但越慢。默认 384 是一张 1080p 截图
        // 在 4 线程 CPU 上的实用档位；要更准就调大，要更快就调小（0 = 跟模型自带默认值）。
        visionTokEt = ui.fieldGroup(body, "一张图最多编多少视觉 token（0 = 模型默认；默认 384，越小越快）",
                String.valueOf(prefs.visionTokens()), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("实测：模拟器 4 线程 CPU 上，一张 1080p 截图按模型默认值要编好几分钟；"
                + "384 大约快 3 倍，看界面/照片/图表够用。真机 GPU 后端可用时不需要调这里。"
                + "mmproj 必须和主模型同架构同规模（Qwen3.5-2B 主模型要配 mmproj-Qwen3.5-2B-*）。"));

        // ---- 文字识别（OCR）：独立槽位 ----
        // 以前这一类权重（PaddleOCR-VL 等）只能绑到主模型槽，绑上去对话能力就没了，
        // 用户被迫在「能聊天」和「能识字」之间二选一。现在给它自己的位置，两者并存。
        body.addView(ui.groupLabel("文字识别 OCR（独立槽位）"));
        body.addView(ui.hint("专用识别模型（PaddleOCR-VL 这一族，gguf 头 arch=paddleocr）单独一个槽："
                + "它不聊天——提示词是固定前缀（OCR: / Table Recognition: …）、温度 0，所以不能拿主模型顶，"
                + "绑了它也不影响主模型对话。必须「权重 + 它自己的投影器」成对（投影器不能跨族混用）。"
                + "识别时才加载、跑完立刻释放，不常驻内存。"));
        ocrOnCb = ui.check("启用文字识别槽位", prefs.b(Prefs.K_OCR_ON, true));
        body.addView(ocrOnCb);
        ocrView = ui.hint("");
        body.addView(ocrView);
        LinearLayout ocrRow = new LinearLayout(ctx);
        ocrRow.setOrientation(LinearLayout.HORIZONTAL);
        ocrRow.addView(ui.button("选识别权重", new OnClickListener() {
            @Override
            public void onClick(View v) {
                pickOcrFile(false);
            }
        }));
        ocrRow.addView(ui.button("选 OCR 投影器", new OnClickListener() {
            @Override
            public void onClick(View v) {
                pickOcrFile(true);
            }
        }));
        ocrRow.addView(ui.button("试识别", new OnClickListener() {
            @Override
            public void onClick(View v) {
                tryOcr();
            }
        }));
        body.addView(ocrRow);
        LinearLayout ocrRow2 = new LinearLayout(ctx);
        ocrRow2.setOrientation(LinearLayout.HORIZONTAL);
        ocrRow2.addView(ui.button("清空 OCR 槽位", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_OCR_MODEL, "");
                prefs.setStr(Prefs.K_OCR_MMPROJ, "");
                refreshOcr();
                Toast.makeText(ctx, "已清空 OCR 槽位（权重与投影器都解绑）", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(ocrRow2);
        // 识别速度的旋钮：视觉 token 越多越细（表格/小字），越少越快。手机 CPU 上 384 比 1024
        // 大约快一倍多；模拟器/无 GPU 后端时建议 384 以下。
        ocrTokEt = ui.fieldGroup(body, "OCR 一张图最多编多少视觉 token（越小越快；默认 1024，手机 CPU 建议 384）",
                String.valueOf(prefs.i(Prefs.K_OCR_VTOK, 1024)), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("识别超时按「单步最大输出 tokens × 1 秒」自动给（最少 300 秒），"
                + "超过就报「识别超时」并把已出的字留着。真机上把这里调到 384 一般 1 分钟内出结果；"
                + "要把表格/小字认全再往大调。"));
        refreshOcr();

        body.addView(ui.groupLabel("视频理解（本地）"));
        body.addView(ui.hint("流程：读时长/分辨率 → 按时间轴抽帧 → 视觉模型逐帧描述 + 音轨 → whisper 转写。"
                + "全程不依赖 ffmpeg，不用联网。它吃的是上面这套视觉能力，所以放在这一页。"));
        vidFramesEt = ui.fieldGroup(body, "每次最多抽帧（0 = 按时长和可用内存自动定）",
                String.valueOf(prefs.i(Prefs.K_VID_FRAMES, 0)), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("用法：对话里发「vid /sdcard/xxx.mp4」，或设置里跑一次自检。"
                + "结果同时写进 files/debug_video.txt，手机上可直接翻。"));

        body.addView(ui.groupLabel("生成参数"));
        ctxEt = ui.fieldGroup(body, "上下文长度 n_ctx", String.valueOf(prefs.i(Prefs.K_CTX, Prefs.DEF_CTX)),
                InputType.TYPE_CLASS_NUMBER);
        threadsEt = ui.fieldGroup(body, "线程数", String.valueOf(prefs.i(Prefs.K_THREADS, 4)),
                InputType.TYPE_CLASS_NUMBER);
        tempEt = ui.fieldGroup(body, "温度 temperature", String.valueOf(prefs.f(Prefs.K_TEMP, 0.7f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        topPEt = ui.fieldGroup(body, "top_p", String.valueOf(prefs.f(Prefs.K_TOPP, 0.9f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        repeatEt = ui.fieldGroup(body, "重复惩罚 repeat_penalty", String.valueOf(prefs.f(Prefs.K_REPEAT, 1.1f)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        maxTokEt = ui.fieldGroup(body, "单步最大输出 tokens", String.valueOf(prefs.i(Prefs.K_MAXTOK, 768)),
                InputType.TYPE_CLASS_NUMBER);
        seedEt = ui.fieldGroup(body, "随机种子（0 = 每次随机；固定值 = 同问题结果可复现）",
                String.valueOf(prefs.i(Prefs.K_SEED, 42)), InputType.TYPE_CLASS_NUMBER);
        genTimeoutEt = ui.fieldGroup(body, "生成超时毫秒（0 = 不限制，只能手动停止）",
                String.valueOf(prefs.i(Prefs.K_GEN_TIMEOUT, 0)), InputType.TYPE_CLASS_NUMBER);
        noThinkCb = ui.check("关闭 Qwen3 思考模式（更快、省 token）", prefs.noThink());
        body.addView(noThinkCb);
        extraEt = ui.fieldGroup(body, "附加系统提示（可选）", prefs.str(Prefs.K_EXTRA, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        extraEt.setMinLines(2);

        body.addView(ui.groupLabel("内存策略"));
        idleCb = ui.check("空闲自动卸载模型（下次提问自动重载）", prefs.b(Prefs.K_IDLE_UNLOAD, true));
        body.addView(idleCb);
        idleMinEt = ui.fieldGroup(body, "空闲多少分钟后卸载（1–60）",
                String.valueOf(prefs.i(Prefs.K_IDLE_MIN, 30)), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("8G 可用内存的机器建议开着：模型和 KV 缓存常驻会一直占 2～3G，"
                + "挂后台久了容易被系统杀掉；卸载后下一轮要重新加载（3B 模型约 3～8 秒）。"));

        body.addView(ui.groupLabel("云端 API（可选）"));
        baseEt = ui.fieldGroup(body, "Base URL", prefs.str(Prefs.K_BASE, "https://api.deepseek.com/v1"),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        keyEt = ui.fieldGroup(body, "API Key", prefs.str(Prefs.K_KEY, ""), InputType.TYPE_CLASS_TEXT);
        rmodelEt = ui.fieldGroup(body, "模型名", prefs.str(Prefs.K_RMODEL, "deepseek-chat"),
                InputType.TYPE_CLASS_TEXT);
        body.addView(saveButton());
        return body;
    }

    private void modelDialog() {
        final String[] labels = ModelCatalog.labels();
        new AlertDialog.Builder(ctx)
                .setTitle("下载 GGUF 模型（" + (labels.length - 1) + " 项）")
                .setItems(labels, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        if (which == labels.length - 1) {
                            customUrlDialog();
                            return;
                        }
                        if (host != null) host.downloadModel(ModelCatalog.url(which), ModelCatalog.file(which));
                    }
                })
                .setNeutralButton("口径说明", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        new AlertDialog.Builder(ctx)
                                .setTitle("口径说明")
                                .setMessage(ModelCatalog.evidenceNote())
                                .setPositiveButton("知道了", null)
                                .show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void customUrlDialog() {
        final EditText et = new EditText(ctx);
        et.setHint("https://.../model.gguf");
        et.setTextColor(ctx.getResources().getColor(R.color.text));
        et.setHintTextColor(ctx.getResources().getColor(R.color.sub));
        et.setSingleLine(true);
        new AlertDialog.Builder(ctx)
                .setTitle("模型下载地址")
                .setView(et)
                .setPositiveButton("下载", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int w) {
                        String u = et.getText().toString().trim();
                        if (u.length() == 0) return;
                        String name = u.substring(u.lastIndexOf('/') + 1);
                        if (!name.endsWith(".gguf")) name = "model.gguf";
                        if (host != null) host.downloadModel(u, name);
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    // ---------------------------------------------------------------- 文字识别（OCR）槽位

    /** OCR 那一行状态：按真实文件、真实体积、真实开关现算，缺哪一半就说缺哪一半。 */
    private void refreshOcr() {
        if (ocrView == null) return;
        ocrView.setText("识别槽位：" + OcrLocal.status(prefs));
    }

    /**
     * 给 OCR 槽位挑文件：扫本机所有模型目录，按「名字像不像 OCR 族」分两组列出来。
     * 一组是权重、一组是投影器，点一行就绑上，不用再去文件管理器翻。
     * 按族名过滤不出东西时不硬凑，直接把话说清（缺哪份、去哪下）。
     */
    private void pickOcrFile(final boolean wantProj) {
        final java.util.List<File> named = new java.util.ArrayList<File>();
        final java.util.List<File> other = new java.util.ArrayList<File>();
        try {
            for (File f : ModelPlan.scan(ctx)) {
                String n = f.getName().toLowerCase(java.util.Locale.US);
                if (!n.endsWith(".gguf")) continue;
                boolean isProj = n.contains("mmproj");
                if (isProj != wantProj) continue;
                if (ModelDetect.looksOcr(n)) named.add(f);
                else other.add(f);
            }
        } catch (Throwable ignored) {
        }
        final java.util.List<File> list = named.isEmpty() ? other : named;
        if (list.isEmpty()) {
            new AlertDialog.Builder(ctx)
                    .setTitle(wantProj ? "本机没有可以当 OCR 投影器的文件" : "本机没有 GGUF 权重")
                    .setMessage("设置 →「下载推荐」往下拉到 ⑨ 那两条，先下 PaddleOCR-VL 1.6 的权重和投影器；\n"
                            + "或者自己把 gguf 放进 Download/gguf，回来再点这个按钮。")
                    .setPositiveButton("知道了", null)
                    .show();
            return;
        }
        String[] items = new String[list.size()];
        for (int i = 0; i < list.size(); i++) {
            File f = list.get(i);
            // 名字后面标上识别判定，用户能一眼看出「它是不是真的像 OCR」
            String tag = ModelDetect.looksOcr(f.getName().toLowerCase(java.util.Locale.US))
                    ? "" : "（名字里没有 OCR 族名，绑之前确认一下）";
            items[i] = f.getName() + " · " + Util.humanSize(f.length()) + tag;
        }
        new AlertDialog.Builder(ctx)
                .setTitle(wantProj ? "选 OCR 投影器（*mmproj*.gguf）" : "选 OCR 识别权重")
                .setItems(items, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        File f = list.get(which);
                        prefs.setStr(wantProj ? Prefs.K_OCR_MMPROJ : Prefs.K_OCR_MODEL, f.getAbsolutePath());
                        // 绑了就把开关打开：否则路径有了、功能还是关的，用户会以为没生效
                        prefs.setB(Prefs.K_OCR_ON, true);
                        if (ocrOnCb != null) ocrOnCb.setChecked(true);
                        refreshOcr();
                        Toast.makeText(ctx, "已绑" + (wantProj ? " OCR 投影器：" : "识别权重：") + f.getName(),
                                Toast.LENGTH_LONG).show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    /**
     * 试识别：先挑图（本机常见图片目录，按修改时间新的在前），再挑元素级提示，然后真跑一次。
     * 结果原样弹出来，可以复制；跑失败就照实说原因（缺权重 / 缺投影器 / 超时 / 引擎报错）。
     */
    private void tryOcr() {
        if (!OcrLocal.available(prefs)) {
            new AlertDialog.Builder(ctx)
                    .setTitle("识别槽位还没配好")
                    .setMessage("现在状态：\n" + OcrLocal.status(prefs)
                            + "\n\n需要「识别权重 + 它自己的投影器」两份都真在。"
                            + "去「下载推荐」拉到底下 ⑨ 两条，或用本页「选识别权重 / 选 OCR 投影器」绑上已有文件。")
                    .setPositiveButton("知道了", null)
                    .show();
            return;
        }
        final java.util.List<File> imgs = ocrImages();
        if (imgs.isEmpty()) {
            Toast.makeText(ctx, "本机没找到图片：把 png/jpg 放到 Download 或 Pictures 再来", Toast.LENGTH_LONG).show();
            return;
        }
        String[] names = new String[imgs.size()];
        for (int i = 0; i < imgs.size(); i++) {
            File f = imgs.get(i);
            names[i] = f.getName() + " · " + Util.humanSize(f.length());
        }
        new AlertDialog.Builder(ctx)
                .setTitle("选一张图做识别（最多列 20 张，新的在前）")
                .setItems(names, new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        final File img = imgs.get(which);
                        // 再问一句「按哪种元素识别」：不同前缀等于不同任务，官方就是这么分的
                        new AlertDialog.Builder(ctx)
                                .setTitle("按哪种内容识别")
                                .setItems(OcrLocal.PROMPT_NAMES, new android.content.DialogInterface.OnClickListener() {
                                    @Override
                                    public void onClick(android.content.DialogInterface d2, int k) {
                                        runOcrOnce(img, k);
                                    }
                                })
                                .setNegativeButton("取消", null)
                                .show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    /** 跑一次识别：后台线程，跑完把结果（或真实失败原因）弹出来。 */
    private void runOcrOnce(final File img, final int kind) {
        Toast.makeText(ctx, "识别中：首次要加载 "
                + Util.humanSize((OcrLocal.model(prefs) == null ? 0 : OcrLocal.model(prefs).length())
                + (OcrLocal.mmproj(prefs) == null ? 0 : OcrLocal.mmproj(prefs).length()))
                + " 权重，慢的话要一两分钟", Toast.LENGTH_LONG).show();
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        new Thread(new Runnable() {
            @Override
            public void run() {
                final long t0 = System.currentTimeMillis();
                final String out = OcrLocal.recognize(ctx, prefs, img.getAbsolutePath(), kind);
                final String err = OcrLocal.lastError();
                final long ms = System.currentTimeMillis() - t0;
                h.post(new Runnable() {
                    @Override
                    public void run() {
                        if (ctx instanceof android.app.Activity
                                && ((android.app.Activity) ctx).isFinishing()) return;
                        String title = out.length() > 0
                                ? "识别结果 · " + OcrLocal.PROMPT_NAMES[kind] + " · " + (ms / 1000) + "." + ((ms % 1000) / 100)
                                + " 秒"
                                : "识别没成功";
                        String body = out.length() > 0 ? out
                                : ("原因：" + (err.length() > 0 ? err : "模型没有输出")
                                + "\n\n配置：" + OcrLocal.status(prefs));
                        new AlertDialog.Builder(ctx)
                                .setTitle(title)
                                .setMessage(body + (out.length() > 0
                                        ? "\n\n（" + img.getName() + " · " + ms + "ms · 已同时写进 debug_pipeline.txt）" : ""))
                                .setPositiveButton("复制结果", new android.content.DialogInterface.OnClickListener() {
                                    @Override
                                    public void onClick(android.content.DialogInterface d, int w) {
                                        if (out.length() == 0) return;
                                        try {
                                            android.content.ClipboardManager cm =
                                                    (android.content.ClipboardManager) ctx.getSystemService(
                                                            Context.CLIPBOARD_SERVICE);
                                            cm.setPrimaryClip(android.content.ClipData.newPlainText("OCR", out));
                                            Toast.makeText(ctx, "已复制 " + out.length() + " 字", Toast.LENGTH_SHORT).show();
                                        } catch (Throwable ignored) {
                                        }
                                    }
                                })
                                .setNegativeButton("关闭", null)
                                .show();
                    }
                });
            }
        }, "ocr-test").start();
    }

    /** 本机常见目录里的图片，新的在前，最多 20 张（够用又不至于把弹窗撑爆）。 */
    private java.util.List<File> ocrImages() {
        java.util.List<File> out = new java.util.ArrayList<File>();
        String[] dirs = {
                "/storage/emulated/0/Pictures/Screenshots",
                "/storage/emulated/0/Pictures",
                "/storage/emulated/0/DCIM/Camera",
                "/storage/emulated/0/DCIM/Screenshots",
                "/storage/emulated/0/Download",
                "/storage/emulated/0/Download/gguf",
                "/storage/emulated/0/Documents"
        };
        for (String d : dirs) {
            File dir = new File(d);
            File[] fs = dir.listFiles();
            if (fs == null) continue;
            for (File f : fs) {
                if (!f.isFile()) continue;
                String n = f.getName().toLowerCase(java.util.Locale.US);
                if (!(n.endsWith(".png") || n.endsWith(".jpg") || n.endsWith(".jpeg") || n.endsWith(".bmp"))) continue;
                if (f.length() > 30L * 1024 * 1024) continue;   // 30M 以上的大图先不列，解码会吃满内存
                if (!out.contains(f)) out.add(f);
            }
        }
        java.util.Collections.sort(out, new java.util.Comparator<File>() {
            public int compare(File a, File b) {
                return Long.compare(b.lastModified(), a.lastModified());
            }
        });
        if (out.size() > 20) return new java.util.ArrayList<File>(out.subList(0, 20));
        return out;
    }
}
