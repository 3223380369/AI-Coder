package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;

/**
 * 设置 · 音频与附件页。
 * 语音转写、朗读、免按键对话、全双工打断、附件开关、每日早报，外加音频投影器状态。
 * 这一页的保存只写自己管的键；记忆三层那几个键仍由知识库页负责，互不越界。
 */
public class SettingsAudioPage {

    /** 页面要用的几项宿主能力：选模型、下模型、试听、录音纪要、通知权限。 */
    public interface Host {
        void pickAsrModel();

        void downloadAsrModel();

        void ttsPreview();

        void pickAudioMmproj();

        void downloadAudioMmproj();

        void downloadModel(String url, String fileName);

        void makeDigest();

        void digestNotifications();

        boolean notifyAccess();

        void onSaved();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private CheckBox asrCb, ttsCb, voiceHandsFreeCb, duplexCb, attachCb;
    private CheckBox audioNativeCb, briefOnCb;
    private EditText asrLangEt, ttsRateEt, ttsMaxEt, voiceSilenceEt, voiceLevelEt;
    private EditText duplexMsEt, duplexBurstEt, briefHourEt, briefMinEt, briefTopicEt;
    private TextView asrView, audioMpView, audioInfo;
    private String ttsInfo = "";

    public SettingsAudioPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    /** 朗读引擎准备好之后由宿主回填一行状态。 */
    public void setTtsInfo(String info) {
        ttsInfo = info == null ? "" : info;
        refreshAudioInfo();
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
        if (asrCb != null) prefs.setB(Prefs.K_ASR_ON, asrCb.isChecked());
        if (asrLangEt != null) {
            String l = asrLangEt.getText().toString().trim();
            prefs.setStr(Prefs.K_ASR_LANG, l.length() == 0 ? "auto" : l);
        }
        if (ttsCb != null) prefs.setB(Prefs.K_TTS_ON, ttsCb.isChecked());
        if (ttsRateEt != null) {
            prefs.setF(Prefs.K_TTS_RATE, SettingRule.fl(raw(ttsRateEt), prefs.f(Prefs.K_TTS_RATE, 1.0f), 0.5f, 2.0f));
        }
        if (ttsMaxEt != null) {
            prefs.setI(Prefs.K_TTS_MAX_CHARS, SettingRule.in(raw(ttsMaxEt), prefs.i(Prefs.K_TTS_MAX_CHARS, 1200), 0, Integer.MAX_VALUE));
        }
        if (voiceHandsFreeCb != null) prefs.setB(Prefs.K_VOICE_HANDSFREE, voiceHandsFreeCb.isChecked());
        if (voiceSilenceEt != null) {
            prefs.setI(Prefs.K_VOICE_SILENCE_MS, SettingRule.in(raw(voiceSilenceEt), prefs.i(Prefs.K_VOICE_SILENCE_MS, 1200), 300, Integer.MAX_VALUE));
        }
        if (voiceLevelEt != null) {
            prefs.setI(Prefs.K_VOICE_LEVEL, SettingRule.in(raw(voiceLevelEt), prefs.i(Prefs.K_VOICE_LEVEL, 3), 1, 10));
        }
        // 全双工：倍数按「存整数、用小数」处理，避免输入框里出现 2.2000001 这种
        if (duplexCb != null) prefs.setB(Prefs.K_DUPLEX, duplexCb.isChecked());
        if (duplexMsEt != null) {
            prefs.setI(Prefs.K_DUPLEX_MS, SettingRule.in(raw(duplexMsEt), prefs.i(Prefs.K_DUPLEX_MS, 350), 120, 5000));
        }
        if (duplexBurstEt != null) {
            prefs.setI(Prefs.K_DUPLEX_BURST, SettingRule.in(raw(duplexBurstEt), prefs.i(Prefs.K_DUPLEX_BURST, 22), 12, 60));
        }
        // 每日早报：开关 + 时间 + 主题，保存后立刻重排闹钟
        boolean briefTouched = false;
        if (briefOnCb != null) {
            prefs.setB(WidgetBrief.K_ON, briefOnCb.isChecked());
            briefTouched = true;
        }
        if (briefHourEt != null) {
            prefs.setI(WidgetBrief.K_HOUR, SettingRule.in(raw(briefHourEt), 7, 0, 23));
            briefTouched = true;
        }
        if (briefMinEt != null) {
            prefs.setI(WidgetBrief.K_MIN, SettingRule.in(raw(briefMinEt), 30, 0, 59));
            briefTouched = true;
        }
        if (briefTopicEt != null) {
            prefs.setStr(WidgetBrief.K_TOPIC, briefTopicEt.getText().toString().trim());
            briefTouched = true;
        }
        // 以前是无条件重排：改个音量、改个转写开关都会把早报闹钟重设一遍。
        if (briefTouched) WidgetBrief.schedule(ctx);
        if (audioNativeCb != null) prefs.setB(Prefs.K_AUDIO_NATIVE, audioNativeCb.isChecked());
        if (attachCb != null) prefs.setB(Prefs.K_ALLOW_ATTACH, attachCb.isChecked());
    }
    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("语音转写（本地 whisper.cpp）"));
        asrCb = ui.check("启用语音转写（🎤 录音 / 音频文件 → 文字）", prefs.asrOn());
        body.addView(asrCb);
        asrView = ui.hint("未选择 whisper 模型");
        body.addView(asrView);
        LinearLayout asrRow = new LinearLayout(ctx);
        asrRow.setOrientation(LinearLayout.HORIZONTAL);
        asrRow.addView(ui.button("选择模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickAsrModel();
            }
        }));
        asrRow.addView(ui.button("下载推荐", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.downloadAsrModel();
            }
        }));
        asrRow.addView(ui.button("清除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_ASR_MODEL, "");
                refreshAudioInfo();
                Toast.makeText(ctx, "已清除语音模型", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(asrRow);
        asrLangEt = ui.fieldGroup(body, "识别语言（auto=自动 / zh / en / ja）",
                prefs.asrLang(), InputType.TYPE_CLASS_TEXT);
        body.addView(ui.hint("ggml-small-q5_1（190MB，中英日多语）或 ggml-base-q5_1（60MB，更快但中文弱）。"
                + "全部离线运行，音频不出手机。"));

        body.addView(ui.groupLabel("免按键语音对话"));
        voiceHandsFreeCb = ui.check("开启免按键对话（点一次就一直在听，说完自动发、答案自动念、念完继续听）",
                prefs.voiceHandsFree());
        body.addView(voiceHandsFreeCb);
        voiceSilenceEt = ui.fieldGroup(body, "停口多久算说完（毫秒，300 起）",
                String.valueOf(prefs.voiceSilenceMs()), InputType.TYPE_CLASS_NUMBER);
        voiceLevelEt = ui.fieldGroup(body, "噪音门限档位（1 最灵敏 – 10 最稳，嘈杂环境往大调）",
                String.valueOf(prefs.voiceLevel()), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("默认停口 1.2 秒算说完。屋里安静就用档位 2–3；有风扇、路边吵就往 6–8 调。"
                + "免按键模式要同时开着上面的「朗读回答」，念完才会自动接着听。"));

        body.addView(ui.groupLabel("全双工（朗读时也能插话）"));
        duplexCb = ui.check("朗读期间一直听，我一开口就停下朗读（需要系统回声消除）", prefs.duplexOn());
        body.addView(duplexCb);
        duplexMsEt = ui.fieldGroup(body, "连续说多久算「真的开口」（毫秒，太短会被咳嗽触发）",
                String.valueOf(prefs.duplexTriggerMs()), InputType.TYPE_CLASS_NUMBER);
        duplexBurstEt = ui.fieldGroup(body, "比底噪高多少倍才算「突然开口」（放大十倍填，22 = 2.2 倍）",
                String.valueOf(Math.round(prefs.duplexBurst() * 10)), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint("回声消除在部分机型上效果一般，会出现「没说话也被打断」——"
                + "那就把倍数调大（30 以上）、或者把这一项关掉，退回「念完再听」。"
                + "效果以你手机上实测为准，不是代码写了就一定灵。"));

        body.addView(ui.groupLabel("录音出纪要"));
        body.addView(ui.button("把最近一段录音整理成纪要（要点 / 待办 / 结论）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.makeDigest();
            }
        }));
        body.addView(ui.hint("先录一段（🎤 或把音频文件当附件发进来），转写完成后点这里。"
                + "长录音会先分段概括再汇总；全程本机，录音和文字都不出手机。"));

        body.addView(ui.groupLabel("朗读（系统 TTS）"));
        ttsCb = ui.check("朗读回答（用系统语音引擎，可离线）", prefs.ttsOn());
        body.addView(ttsCb);
        ttsRateEt = ui.fieldGroup(body, "朗读语速（0.5–2.0）", String.valueOf(prefs.ttsRate()),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        ttsMaxEt = ui.fieldGroup(body, "一次最多念多少字（0 = 全念，长答案建议 300–800）",
                String.valueOf(prefs.ttsMaxChars()), InputType.TYPE_CLASS_NUMBER);
        LinearLayout ttsRow = new LinearLayout(ctx);
        ttsRow.setOrientation(LinearLayout.HORIZONTAL);
        ttsRow.addView(ui.button("试听", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.ttsPreview();
            }
        }));
        body.addView(ttsRow);
        audioInfo = ui.hint("朗读引擎状态：初始化中…");
        body.addView(audioInfo);

        body.addView(ui.groupLabel("原生音频（直喂模型）"));
        audioNativeCb = ui.check("音频直接喂给模型（需 Qwen2.5-Omni 类模型）", prefs.audioNative());
        body.addView(audioNativeCb);
        body.addView(ui.hint("打开后音频不经过转写，原样交给模型音频编码器，能听语气和环境声。"
                + "要求主模型换 Qwen2.5-Omni-3B（约 2GB）+ 它的 mmproj（约 1.5GB），8G 可用会吃紧；"
                + "换 32G 机型就宽裕。关掉时只走 whisper 转文字，最稳。"));
        audioMpView = ui.hint("音频投影器：未选择");
        body.addView(audioMpView);
        LinearLayout ampRow = new LinearLayout(ctx);
        ampRow.setOrientation(LinearLayout.HORIZONTAL);
        ampRow.addView(ui.button("选择投影器", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.pickAudioMmproj();
            }
        }));
        ampRow.addView(ui.button("下载", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.downloadAudioMmproj();
            }
        }));
        ampRow.addView(ui.button("清除", new OnClickListener() {
            @Override
            public void onClick(View v) {
                prefs.setStr(Prefs.K_AUDIO_MMPROJ, "");
                refreshAudioInfo();
                Toast.makeText(ctx, "已清除音频投影器", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(ampRow);
        body.addView(ui.button("下载 Omni 3B 主模型（约 2GB，会切换主模型）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.downloadModel("https://modelscope.cn/api/v1/models/ggml-org/Qwen2.5-Omni-3B-GGUF/repo"
                        + "?Revision=master&FilePath=Qwen2.5-Omni-3B-Q4_K_M.gguf",
                        "Qwen2.5-Omni-3B-Q4_K_M.gguf");
            }
        }));

        body.addView(ui.groupLabel("附件"));
        attachCb = ui.check("允许把本地文件内容送进模型（📎 附件）", prefs.allowAttach());
        body.addView(attachCb);
        body.addView(ui.hint("关掉后 📎 直接拒绝，适合借手机给别人时。图片、语音各有自己的开关，互不影响。"));

        body.addView(ui.groupLabel("通知摘要（只读通知，不读屏幕、不点按）"));
        body.addView(ui.hint("系统只允许你在「设置 → 通知使用权」里手动开。开了以后本应用只收通知的标题和正文，存在本机，"
                + "不申请无障碍权限、不模拟点击、不改你的任何设置；随时可以在系统设置里收回。"
                + "这是主动放弃「读屏操作」换来的：那种做法在合规和反诈上风险太高。"));
        LinearLayout nrow = new LinearLayout(ctx);
        nrow.setOrientation(LinearLayout.HORIZONTAL);
        nrow.addView(ui.button("是否已授权", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Toast.makeText(ctx, host.notifyAccess()
                        ? "已授权，通知正在本机累积" : "还没授权：点右边那个按钮去开", Toast.LENGTH_LONG).show();
            }
        }));
        nrow.addView(ui.button("去授权页", new OnClickListener() {
            @Override
            public void onClick(View v) {
                try {
                    ctx.startActivity(new android.content.Intent(
                            "android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"));
                } catch (Throwable t) {
                    Toast.makeText(ctx, "这台手机没有这个设置页：" + t.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
        }));
        body.addView(nrow);
        body.addView(ui.button("把最近的通知做成摘要与待办", new OnClickListener() {
            @Override
            public void onClick(View v) {
                host.digestNotifications();
            }
        }));

        body.addView(ui.groupLabel("每日早报"));
        body.addView(ui.hint("到点只发一条通知，点开才用模型查——不在后台偷偷加载模型，省电也省内存。"
                + "桌面上「图纸」里的小组件也能直接点「早报」。"));
        briefOnCb = ui.check("开启每日早报提醒", prefs.b(WidgetBrief.K_ON, false));
        body.addView(briefOnCb);
        briefHourEt = ui.fieldGroup(body, "几点（0—23，24 小时制）",
                String.valueOf(prefs.i(WidgetBrief.K_HOUR, 7)), InputType.TYPE_CLASS_NUMBER);
        briefMinEt = ui.fieldGroup(body, "几分（0—59）",
                String.valueOf(prefs.i(WidgetBrief.K_MIN, 30)), InputType.TYPE_CLASS_NUMBER);
        briefTopicEt = ui.fieldGroup(body, "早报看什么（留空就用「今天值得关注的科技与 AI 消息」）",
                prefs.str(WidgetBrief.K_TOPIC, ""), InputType.TYPE_CLASS_TEXT);
        LinearLayout brow = new LinearLayout(ctx);
        brow.setOrientation(LinearLayout.HORIZONTAL);
        brow.addView(ui.button("现在试一次", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Intent it = new Intent(ctx, MainActivity.class);
                it.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                it.putExtra("widget", "brief");
                it.setData(android.net.Uri.parse("aicoder://brief/now" + System.currentTimeMillis()));
                ctx.startActivity(it);
            }
        }));
        brow.addView(ui.button("关掉提醒", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (briefOnCb != null) briefOnCb.setChecked(false);
                WidgetBrief.cancel(ctx);
                Toast.makeText(ctx, "已取消定时提醒（记得点下面的保存）", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(brow);
        body.addView(saveButton());
        return body;
    }

    public void refreshAudioInfo() {
        try {
            if (asrView != null) {
                String ap = prefs.asrModelAuto();
                if (ap == null || ap.length() == 0) {
                    asrView.setText("没找到 whisper 模型：把 ggml-*.bin 放进 models 目录，或点上面的按钮选一个");
                } else {
                    File f = new File(ap);
                    asrView.setText(f.getName() + " · "
                            + (f.exists() ? Util.humanSize(f.length()) : "文件不存在")
                            + " · 语言 " + prefs.asrLang());
                }
            }
            if (audioInfo != null) {
                String v;
                try {
                    v = "whisper.cpp " + WhisperEngine.version() + " · UI 线程 " + prefs.i(Prefs.K_THREADS, 4);
                } catch (Throwable t) {
                    v = "whisper 原生库未加载（" + t.getMessage() + "）";
                }
                audioInfo.setText(v + "\n朗读引擎：" + (ttsInfo.length() == 0 ? "初始化中…" : ttsInfo));
                if (audioMpView != null) {
                    String amp = prefs.audioMmproj();
                    audioMpView.setText(amp.length() == 0
                            ? "音频投影器：未选择（原生音频要 Omni 配套 mmproj，不能和视觉投影器混用）"
                            : "音频投影器：" + new File(amp).getName() + " · "
                            + Util.humanSize(new File(amp).length())
                            + (new File(amp).exists() ? "" : "（文件不见了）"));
                }
                if (audioNativeCb != null) audioNativeCb.setChecked(prefs.audioNative());
            }
            if (asrCb != null) asrCb.setChecked(prefs.asrOn());
            if (ttsCb != null) ttsCb.setChecked(prefs.ttsOn());
            if (voiceHandsFreeCb != null) voiceHandsFreeCb.setChecked(prefs.voiceHandsFree());
            if (duplexCb != null) duplexCb.setChecked(prefs.duplexOn());
            if (duplexMsEt != null) duplexMsEt.setText(String.valueOf(prefs.duplexTriggerMs()));
            if (duplexBurstEt != null) duplexBurstEt.setText(String.valueOf(Math.round(prefs.duplexBurst() * 10)));
            if (briefOnCb != null) briefOnCb.setChecked(prefs.b(WidgetBrief.K_ON, false));
            if (briefHourEt != null) briefHourEt.setText(String.valueOf(prefs.i(WidgetBrief.K_HOUR, 7)));
            if (briefMinEt != null) briefMinEt.setText(String.valueOf(prefs.i(WidgetBrief.K_MIN, 30)));
            if (briefTopicEt != null) briefTopicEt.setText(prefs.str(WidgetBrief.K_TOPIC, ""));
            if (ttsMaxEt != null) ttsMaxEt.setText(String.valueOf(prefs.ttsMaxChars()));
        } catch (Throwable ignored) {
        }
    }
}
