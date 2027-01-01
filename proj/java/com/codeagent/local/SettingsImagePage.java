package com.codeagent.local;

import android.app.AlertDialog;
import android.content.Context;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import java.io.File;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 设置 · 出图页。
 * 引擎选择（自动 / 本地 / 在线）、尺寸、在线接口模板与令牌、
 * 本地扩散模型的模型/VAE/步数/线程/采样器/负面词/超时，外加一条「试一张」链路。
 */
public class SettingsImagePage {

    /** 只需要「保存完通知主界面」这一项。 */
    public interface Host {
        void onSaved();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private CheckBox imageCb;
    private CheckBox renderToolCb;
    private CheckBox sayToolCb;
    private CheckBox writeToolCb;
    private CheckBox musicCb;
    private CheckBox videoCb;
    private TextView musicTestOut;
    private volatile boolean musicTestBusy = false;
    private EditText imageWEt;
    private EditText imageHEt;
    private EditText imageApiEt;
    private EditText imageKeyEt;
    private TextView imageTestOut;
    private volatile boolean imageTestBusy = false;
    private RadioGroup imageEngineRg;
    private EditText imageLocalModelEt;
    private EditText imageLocalVaeEt;
    private EditText imageLocalLlmEt;
    private EditText imageLocalStepsEt;
    private EditText imageLocalThreadsEt;
    private EditText imageLocalSamplerEt;
    private EditText imageLocalNegativeEt;
    private EditText imageLocalSeedEt;
    private EditText imageLocalTimeoutEt;
    private TextView imageLocalState;
    private EditText musicLocalModelEt;
    private EditText musicLocalThreadsEt;
    private EditText musicLocalBackendEt;
    private EditText musicLocalStepsEt;
    private EditText musicLocalTimeoutEt;
    private TextView musicModelState;
    private TextView musicModelTestOut;
    private volatile boolean musicModelTestBusy = false;

    public SettingsImagePage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    private static String raw(EditText et) {
        return et.getText().toString().trim();
    }

    /** 把这一页的输入写回设置；界面没建过就一个都不写，避免空值覆盖用户原配置。 */
    public void save() {
        if (renderToolCb != null) prefs.setB(Prefs.K_TOOL_RENDER, renderToolCb.isChecked());
        if (sayToolCb != null) prefs.setB(Prefs.K_TOOL_SAY, sayToolCb.isChecked());
        if (writeToolCb != null) prefs.setB(Prefs.K_ALLOW_WRITE, writeToolCb.isChecked());
        if (musicCb != null) prefs.setB(Prefs.K_TOOL_MUSIC, musicCb.isChecked());
        if (videoCb != null) prefs.setB(Prefs.K_TOOL_VIDEO, videoCb.isChecked());
        if (imageCb != null) prefs.setB(Prefs.K_IMAGE_GEN_ON, imageCb.isChecked());
        if (imageEngineRg != null) {
            View picked = imageEngineRg.findViewById(imageEngineRg.getCheckedRadioButtonId());
            Object tag = picked == null ? null : picked.getTag();
            prefs.setStr(Prefs.K_IMAGE_ENGINE, tag == null ? "auto" : String.valueOf(tag));
        }
        if (imageWEt != null) prefs.setI(Prefs.K_IMAGE_W, SettingRule.in(raw(imageWEt), prefs.i(Prefs.K_IMAGE_W, ImageLocal.defaultSize()), 1, Integer.MAX_VALUE));
        if (imageHEt != null) prefs.setI(Prefs.K_IMAGE_H, SettingRule.in(raw(imageHEt), prefs.i(Prefs.K_IMAGE_H, ImageLocal.defaultSize()), 1, Integer.MAX_VALUE));
        if (imageApiEt != null) prefs.setStr(Prefs.K_IMAGE_API_BASE, imageApiEt.getText().toString().trim());
        if (imageKeyEt != null) prefs.setStr(Prefs.K_IMAGE_API_KEY, imageKeyEt.getText().toString().trim());
        if (imageLocalModelEt != null) prefs.setStr(Prefs.K_IMAGE_LOCAL_MODEL, imageLocalModelEt.getText().toString().trim());
        if (imageLocalVaeEt != null) prefs.setStr(Prefs.K_IMAGE_LOCAL_VAE, imageLocalVaeEt.getText().toString().trim());
        if (imageLocalLlmEt != null) prefs.setStr(Prefs.K_IMAGE_LOCAL_LLM, imageLocalLlmEt.getText().toString().trim());
        if (imageLocalStepsEt != null) prefs.setI(Prefs.K_IMAGE_LOCAL_STEPS, SettingRule.in(raw(imageLocalStepsEt), 20, 1, Integer.MAX_VALUE));
        if (imageLocalThreadsEt != null) prefs.setI(Prefs.K_IMAGE_LOCAL_THREADS, SettingRule.in(raw(imageLocalThreadsEt), 0, 0, Integer.MAX_VALUE));
        if (imageLocalSamplerEt != null) prefs.setStr(Prefs.K_IMAGE_LOCAL_SAMPLER, imageLocalSamplerEt.getText().toString().trim());
        if (imageLocalNegativeEt != null) prefs.setStr(Prefs.K_IMAGE_LOCAL_NEGATIVE, imageLocalNegativeEt.getText().toString());
        if (imageLocalSeedEt != null) prefs.setI(Prefs.K_IMAGE_LOCAL_SEED, SettingRule.in(raw(imageLocalSeedEt), -1, -1, Integer.MAX_VALUE));
        if (imageLocalTimeoutEt != null) prefs.setI(Prefs.K_IMAGE_LOCAL_TIMEOUT, SettingRule.in(raw(imageLocalTimeoutEt), 0, 0, Integer.MAX_VALUE));
        if (musicLocalModelEt != null) prefs.setStr(Prefs.K_MUSIC_LOCAL_MODEL, musicLocalModelEt.getText().toString().trim());
        if (musicLocalThreadsEt != null) prefs.setI(Prefs.K_MUSIC_LOCAL_THREADS, SettingRule.in(raw(musicLocalThreadsEt), 0, 0, Integer.MAX_VALUE));
        if (musicLocalBackendEt != null) prefs.setStr(Prefs.K_MUSIC_LOCAL_BACKEND, musicLocalBackendEt.getText().toString().trim());
        if (musicLocalStepsEt != null) prefs.setI(Prefs.K_MUSIC_LOCAL_STEPS, SettingRule.in(raw(musicLocalStepsEt), 8, 1, 64));
        if (musicLocalTimeoutEt != null) prefs.setI(Prefs.K_MUSIC_LOCAL_TIMEOUT, SettingRule.in(raw(musicLocalTimeoutEt), 0, 0, Integer.MAX_VALUE));
    }

    private TextView saveButton() {
        return ui.saveButton(new Runnable() {
            public void run() {
                save();
                host.onSaved();
            }
        });
    }
    public LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("工具开关"));
        renderToolCb = ui.check("允许 AI 用内置浏览器渲染网页并截图（RENDER）", prefs.toolRenderOn());
        body.addView(renderToolCb);
        sayToolCb = ui.check("允许 AI 生成语音文件（SAY）", prefs.toolSayOn());
        body.addView(sayToolCb);
        writeToolCb = ui.check(Prefs.TXT_ALLOW_WRITE, prefs.allowWrite());
        body.addView(writeToolCb);
        body.addView(ui.hint("这几项关掉后，对应指令会被直接拒绝并说明原因，不会背着你执行。"
                + "只读类（列目录、读文件、按名找、按内容搜、看文件信息、文档取字）不受影响。"));

        body.addView(ui.groupLabel("音乐（手机本地）"));
        musicCb = ui.check("允许 AI 在手机本地合成音乐（MUSIC）", prefs.toolMusicOn());
        body.addView(musicCb);
        // 这段以前是写死的「规则合成、不占显存、任何机型都能跑」：用户明明已经绑了 stable-audio 真模型，
        // 页面上还在跟他讲规则合成，等于把真实路线说错了。现在按此刻真能找到的音乐模型现算。
        File boundMusic = MusicLocal.model(prefs);
        body.addView(ui.hint(boundMusic != null
                ? ("本机已经找到音乐模型 " + boundMusic.getName() + "（" + (boundMusic.length() / (1024 * 1024))
                   + " MB）：勾上下面这个开关后，一句「生成一段音乐」会优先让它真跑（按文件名认家族，"
                   + "认不出就交给引擎读 GGUF 内嵌 spec），产出 wav 落进 Music/AI码匠；"
                   + "只有模型加载失败或显存不够时才退回规则合成兜底。")
                : "本机目前没有可用的音乐模型：这条路不联网、不下模型、不占显存，"
                   + "按描述里的情绪、曲风、快慢选调式与和弦走向，现场合成 wav 存进工作区，任何机型都能跑。"
                   + "它是规则合成（乐理 + 合成器），不是神经网络作曲，所以风格上限由内置规则决定；"
                   + "同一个描述 + 同一个秒数得到同一首。想听真模型作曲，把 gguf 放到下面「真模型」那段填的目录里。"));
        LinearLayout mr = new LinearLayout(ctx);
        mr.setOrientation(LinearLayout.HORIZONTAL);
        mr.addView(ui.button("🎵 试一段（8 秒）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runMusicTest();
            }
        }));
        body.addView(mr);
        musicTestOut = ui.hint("还没试过。点上面的按钮会真的合成一段 8 秒音乐并存进工作区。");
        body.addView(musicTestOut);

        body.addView(ui.groupLabel("音乐（手机本地真模型 · Stable Audio 3 / ACE-Step / YuE2 / MiniMax-Music3）"));
        body.addView(ui.hint("装了模型就用真模型作曲，不联网、不要电脑：\n"
                + "· Stable Audio 3 Small Music（0.45B 扩散）：44.1kHz 立体声，单段最长 120 秒，本机实测 8 秒曲约 28 秒出；\n"
                + "· MusicGen Small（0.4B 自回归）：32kHz 单声道，单段最长 30 秒；\n"
                + "· ACE-Step 1.5 / YuE2 / MiniMax-Music3 / HeartMuLa：引擎同样带这四族后端，"
                + "但手机内存跑不动完整权重（最小也要 5.7G 起），实际能不能用看机型。\n"
                + "家族是按文件名认的，认不出来就交给引擎读 GGUF 里内嵌的 model spec，不再硬当 MusicGen 去加载。"
                + "路径留空时：要 30 秒以内挑 MusicGen（快），超过 30 秒挑其余能跑长曲的家族。"
                + "没装模型时才退回上面的规则合成。引擎随安装包进（libaudiocppcli.so），"
                + "把 .gguf 放进下面提示的目录，或直接填绝对路径。"));
        musicLocalModelEt = ui.fieldGroup(body, "模型文件绝对路径（.gguf；留空则自动在 models/music 里找音乐模型）",
                prefs.str(Prefs.K_MUSIC_LOCAL_MODEL, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        musicLocalThreadsEt = ui.fieldGroup(body, "线程数（0＝由引擎按机器自己定）",
                String.valueOf(prefs.i(Prefs.K_MUSIC_LOCAL_THREADS, 0)), InputType.TYPE_CLASS_NUMBER);
        musicLocalBackendEt = ui.fieldGroup(body, "后端（默认 cpu；填 cpu 最稳）",
                prefs.str(Prefs.K_MUSIC_LOCAL_BACKEND, "cpu"), InputType.TYPE_CLASS_TEXT);
        musicLocalStepsEt = ui.fieldGroup(body, "扩散步数（只对 Stable Audio 3 与 ACE-Step 生效；越小越快，默认 8）",
                String.valueOf(prefs.i(Prefs.K_MUSIC_LOCAL_STEPS, 8)), InputType.TYPE_CLASS_NUMBER);
        musicLocalTimeoutEt = ui.fieldGroup(body, "单段超时秒数（0＝不限，按机器慢慢跑）",
                String.valueOf(prefs.i(Prefs.K_MUSIC_LOCAL_TIMEOUT, 0)), InputType.TYPE_CLASS_NUMBER);
        LinearLayout mlr = new LinearLayout(ctx);
        mlr.setOrientation(LinearLayout.HORIZONTAL);
        mlr.addView(ui.button("🔍 检查引擎与模型", new OnClickListener() {
            @Override
            public void onClick(View v) {
                checkMusicEngine();
            }
        }));
        mlr.addView(ui.button("🎼 用模型试一段（8 秒）", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runMusicModelTest();
            }
        }));
        body.addView(mlr);
        musicModelState = ui.hint("点「检查引擎与模型」看引擎和模型认没认到。");
        body.addView(musicModelState);
        musicModelTestOut = ui.hint("还没用模型试过。点上面的按钮会真的跑一次推理。");
        body.addView(musicModelTestOut);

        body.addView(ui.groupLabel("视频（电脑执行）"));
        videoCb = ui.check("允许 AI 让电脑生成视频，成片回传到手机（VIDEO）", prefs.toolVideoOn());
        body.addView(videoCb);
        body.addView(ui.hint("手机本地不做视频：视频扩散要几个 G 的模型和持续算力，手机扛不住。"
                + "所以手机只负责下指令，电脑真跑，算完把 mp4 传回工作区。"
                + "电脑地址和令牌在「API 服务 → 电脑端」里填，那边要开着「启用 API 服务」。"));
        body.addView(ui.groupLabel("AI 能用的指令"));
        body.addView(ui.hint(com.codeagent.local.tool.Tools.catalog()));
        body.addView(ui.groupLabel("出图"));
        imageCb = ui.check("允许 AI 出图（对话里遇到「画一张…」会真的生成图片）",
                prefs.b(Prefs.K_IMAGE_GEN_ON, true));
        body.addView(imageCb);
        body.addView(ui.hint("生成结果保存在工作区。电脑版那条线这里都有：本地扩散引擎随安装包一起进，"
                + "模型自己放；在线通道留作备用。手机性能不设限——步数、线程、尺寸、超时全部按你填的来跑。"));
        body.addView(ui.groupLabel("走哪条路"));
        imageEngineRg = new RadioGroup(ctx);
        imageEngineRg.setOrientation(RadioGroup.HORIZONTAL);
        String[] labels = {"自动（本地优先）", "只走本地", "只走在线"};
        String[] vals = {"auto", "local", "online"};
        String cur = prefs.str(Prefs.K_IMAGE_ENGINE, "auto");
        for (int i = 0; i < labels.length; i++) {
            RadioButton rb = new RadioButton(ctx);
            rb.setText(labels[i]);
            rb.setId(7300 + i);
            rb.setTag(vals[i]);
            rb.setTextSize(12.5f);
            rb.setChecked(vals[i].equals(cur));
            imageEngineRg.addView(rb);
        }
        body.addView(imageEngineRg);

        body.addView(ui.groupLabel("本地扩散"));
        // 输入类型必须是「文本类 + 地址变形」两个标志相或；只写变形标志等于没指定类型，
        // 键盘会退化成普通文本，填长路径时也拿不到地址补全。
        imageLocalModelEt = ui.fieldGroup(body, "模型文件绝对路径（.safetensors / .ckpt / .gguf；留空则自动在 models 目录里找）",
                prefs.str(Prefs.K_IMAGE_LOCAL_MODEL, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        imageLocalVaeEt = ui.fieldGroup(body, "外挂 VAE 路径（可留空，模型自带就够）",
                prefs.str(Prefs.K_IMAGE_LOCAL_VAE, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        imageLocalLlmEt = ui.fieldGroup(body, "文本编码器路径（Z-Image / Qwen-Image 走 Qwen3-4B，SD/Flux 留空）",
                prefs.str(Prefs.K_IMAGE_LOCAL_LLM, ""),
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        imageLocalStepsEt = ui.fieldGroup(body, "步数（按需填，不设上限）",
                String.valueOf(prefs.i(Prefs.K_IMAGE_LOCAL_STEPS, 20)), InputType.TYPE_CLASS_NUMBER);
        imageLocalThreadsEt = ui.fieldGroup(body, "线程数（0＝由引擎按机器自己定）",
                String.valueOf(prefs.i(Prefs.K_IMAGE_LOCAL_THREADS, 0)), InputType.TYPE_CLASS_NUMBER);
        imageLocalSamplerEt = ui.fieldGroup(body, "采样器（留空用引擎默认，例如 euler_a / dpm++2m）",
                prefs.str(Prefs.K_IMAGE_LOCAL_SAMPLER, "euler_a"), InputType.TYPE_CLASS_TEXT);
        imageLocalNegativeEt = ui.fieldGroup(body, "负面提示词（可留空）",
                prefs.str(Prefs.K_IMAGE_LOCAL_NEGATIVE, ""), InputType.TYPE_CLASS_TEXT);
        imageLocalSeedEt = ui.fieldGroup(body, "种子（同提示词 + 同种子 = 同一张图；-1 每次随机）",
                String.valueOf(prefs.i(Prefs.K_IMAGE_LOCAL_SEED, -1)),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_SIGNED);
        imageLocalTimeoutEt = ui.fieldGroup(body, "单张超时秒数（0＝不限，按机器慢慢跑）",
                String.valueOf(prefs.i(Prefs.K_IMAGE_LOCAL_TIMEOUT, 0)), InputType.TYPE_CLASS_NUMBER);
        LinearLayout rl = new LinearLayout(ctx);
        rl.setOrientation(LinearLayout.HORIZONTAL);
        rl.addView(ui.button("🔍 检查本地引擎", new OnClickListener() {
            @Override
            public void onClick(View v) {
                checkLocal();
            }
        }));
        rl.addView(ui.button("⬇ 把模型放进界面可见目录", new OnClickListener() {
            @Override
            public void onClick(View v) {
                Toast.makeText(ctx, "把模型放到：" + localModelDir(), Toast.LENGTH_LONG).show();
            }
        }));
        body.addView(rl);
        imageLocalState = ui.hint("点上面的按钮查一下本地引擎在不在、模型认没认到。");
        body.addView(imageLocalState);

        body.addView(ui.groupLabel("尺寸"));
        imageWEt = ui.fieldGroup(body, "宽（本地按 64 对齐，在线 256–2048）",
                String.valueOf(prefs.i(Prefs.K_IMAGE_W, ImageLocal.defaultSize())), InputType.TYPE_CLASS_NUMBER);
        imageHEt = ui.fieldGroup(body, "高（同上）",
                String.valueOf(prefs.i(Prefs.K_IMAGE_H, ImageLocal.defaultSize())), InputType.TYPE_CLASS_NUMBER);
        body.addView(ui.hint(ImageLocal.sizeAdvice()));

        body.addView(ui.groupLabel("在线接口（走在线时才用）"));
        body.addView(ui.hint("留空用默认在线服务（免密，速度一般）。要换自己的服务，填一个带占位符的地址，"
                + "支持 {prompt} {width} {height} {seed} 四个占位符，例如：\n"
                + "https://你的服务/imagine?q={prompt}&w={width}&h={height}"));
        imageApiEt = ui.fieldGroup(body, "接口模板（留空＝默认在线服务）",
                prefs.str(Prefs.K_IMAGE_API_BASE, ""), InputType.TYPE_TEXT_VARIATION_URI);
        imageKeyEt = ui.fieldGroup(body, "访问令牌（没有就留空）",
                prefs.str(Prefs.K_IMAGE_API_KEY, ""), InputType.TYPE_CLASS_TEXT);

        body.addView(ui.groupLabel("试一张"));
        LinearLayout r = new LinearLayout(ctx);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.addView(ui.button("🎨 生成测试图", new OnClickListener() {
            @Override
            public void onClick(View v) {
                runImageTest();
            }
        }));
        body.addView(r);
        imageTestOut = ui.hint("还没试过。点上面的按钮会真的生成一张图，并告诉你存到哪、走的哪条路。");
        body.addView(imageTestOut);
        return body;
    }

    /** 现场合成一段音乐：成功后把文件名和大小报出来，失败就贴真实原因。 */
    private void runMusicTest() {
        if (musicTestBusy || musicTestOut == null) return;
        musicTestBusy = true;
        musicTestOut.setText("正在本地合成 8 秒音乐…");
        save();
        new Thread(new Runnable() {
            @Override
            public void run() {
                String out;
                try {
                    MusicSynth.Spec sp = MusicSynth.fromPrompt("轻快的流行音乐，鼓点清楚", 8, 20261227L);
                    MusicSynth.Render r = MusicSynth.render(sp);
                    byte[] wav = MusicSynth.wavOf(r, sp.sampleRate);
                    Workspace w = new Workspace(ctx);
                    File f = w.dir();
                    if (f != null && !f.exists()) f.mkdirs();
                    File target = new File(f, "试听_" + System.currentTimeMillis() + ".wav");
                    java.io.FileOutputStream os = new java.io.FileOutputStream(target);
                    try {
                        os.write(wav);
                        os.flush();
                    } finally {
                        os.close();
                    }
                    double sec = Math.max(0, wav.length - 44) / 4.0 / sp.sampleRate;
                    String pub = Util.exportPublic(target);
                    out = "合成成功：" + target.getName() + "（" + Math.max(1, target.length() / 1024)
                            + " KB，" + String.format(java.util.Locale.US, "%.1f", sec) + " 秒，"
                            + sp.bpm + " BPM，" + r.bars + " 小节）。在工作区里可以播放。"
                            + (pub.length() > 0 ? "\n已另存到 " + pub + "（文件管理器 / 音乐播放器直接能播）" : "");
                } catch (Throwable t) {
                    out = "合成失败：" + t;
                }
                final String text = out;
                musicTestOut.post(new Runnable() {
                    @Override
                    public void run() {
                        musicTestBusy = false;
                        musicTestOut.setText(text);
                    }
                });
            }
        }, "music-test").start();
    }

    private String localModelDir() {
        File d = ModelDir.dir(ctx);
        if (!d.exists()) d.mkdirs();
        return d.getAbsolutePath();
    }

    /** 音乐模型该放哪：files/models/music（应用私有，不用存储权限）。 */
    private String musicModelDir() {
        File d = new File(ctx.getFilesDir(), "models/music");
        if (!d.exists()) d.mkdirs();
        return d.getAbsolutePath();
    }

    /** 查手机本地音乐：引擎在不在、模型认没认到。 */
    private void checkMusicEngine() {
        if (musicModelState == null) return;
        save();
        String why = MusicLocal.ready(prefs);
        if (why.length() == 0) {
            File bin = MusicLocal.binary();
            File m = MusicLocal.model(prefs);
            musicModelState.setText("本地音乐引擎就绪。引擎：" + (bin == null ? "?" : bin.getName()
                    + "（" + Math.max(1, bin.length() / 1048576) + " MB）")
                    + "；模型：" + (m == null ? "?" : m.getName() + "（" + Math.max(1, m.length() / 1048576) + " MB）"));
        } else {
            musicModelState.setText("还不能用本地模型作曲：" + why + "\n模型可以放在：" + musicModelDir());
        }
    }

    /** 真跑一次推理（8 秒），把产物和耗时如实报出来。 */
    private void runMusicModelTest() {
        if (musicModelTestBusy || musicModelTestOut == null) return;
        musicModelTestBusy = true;
        musicModelTestOut.setText("正在用模型生成 8 秒音乐…（本机 CPU 推理，要跑一会儿）");
        save();
        final Prefs p = prefs;
        final Context c = ctx;
        new Thread(new Runnable() {
            @Override
            public void run() {
                String out;
                try {
                    Workspace w = new Workspace(c);
                    File d = w.dir();
                    if (d != null && !d.exists()) d.mkdirs();
                    MusicLocal.Result r = MusicLocal.generate(w, p, "轻快的电子舞曲，鼓点清楚，明亮合成器", 8);
                    if (r.ok) {
                        out = "模型生成成功：" + r.file + "（" + Math.max(1, r.bytes / 1024) + " KB，"
                                + r.seconds + " 秒，耗时 " + Math.round(r.elapsedMs / 100.0) / 10.0 + " 秒）"
                                + "\n引擎：" + r.engine + "。在工作区里可以播放。";
                    } else {
                        out = "模型没跑成：" + r.error;
                    }
                } catch (Throwable t) {
                    out = "模型没跑成：" + t;
                }
                final String text = out;
                musicModelTestOut.post(new Runnable() {
                    @Override
                    public void run() {
                        musicModelTestBusy = false;
                        musicModelTestOut.setText(text);
                    }
                });
            }
        }, "music-model-test").start();
    }

    /** 查本地引擎：引擎在不在、模型认没认到，一次说清。 */
    private void checkLocal() {
        if (imageLocalState == null) return;
        save();
        String why = ImageLocal.ready(prefs);
        if (why.length() == 0) {
            File bin = ImageLocal.binary();
            File m = ImageLocal.model(prefs);
            imageLocalState.setText("本地引擎就绪。引擎：" + (bin == null ? "?" : bin.getName())
                    + "；模型：" + (m == null ? "?" : m.getName() + "（" + Math.max(1, m.length() / 1048576) + " MB）"));
        } else {
            imageLocalState.setText("还不能跑本地：" + why + "\n模型可以放在：" + localModelDir());
        }
    }

    /** 现场出一张图：不是假装成功，失败会把接口原话贴出来。 */
    private void runImageTest() {
        if (imageTestBusy || imageTestOut == null) return;
        imageTestBusy = true;
        imageTestOut.setText("正在出图…（首次可能要十几秒）");
        save();
        final Prefs p = prefs;
        new Thread(new Runnable() {
            @Override
            public void run() {
                ImageGen.Result res = null;
                String err = null;
                try {
                    Workspace w = new Workspace(ctx);
                    res = ImageGen.generate(w, p, "a small red apple on a white desk, soft light");
                } catch (Throwable t) {
                    err = "出图过程出了异常：" + t;
                }
                final ImageGen.Result r = res;
                final String e2 = err;
                imageTestOut.post(new Runnable() {
                    @Override
                    public void run() {
                        // 不管成功、失败还是抛异常，这里都必须把闸门打开。
                        // 以前异常路径不复位，这一页的「生成测试图」会永久失灵，只能重启应用。
                        imageTestBusy = false;
                        if (e2 != null) {
                            imageTestOut.setText(e2);
                            return;
                        }
                        if (r != null && r.ok) {
                            String via = "local".equals(r.via) ? "本地扩散引擎" : "在线通道";
                            imageTestOut.setText("出图成功（走的是" + via + "）：" + r.file + "（"
                                    + Math.max(1, r.bytes / 1024) + " KB），已存到工作区。"
                                    + (r.note.length() > 0 ? "\n" + r.note : ""));
                        } else {
                            imageTestOut.setText("出图失败：" + r.error);
                        }
                    }
                });
            }
        }, "image-test").start();
    }
}
